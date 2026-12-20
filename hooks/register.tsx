import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionPromptCache, SessionRateLimit, TextProps, Timer } from 'claude-code'

import type { CacheMiss, Row, Segment, SessionTally, Tone } from '../types'
import { coolingFor, modelName, type PromptCache, type RateWindow, render } from './line'
import { recacheCost } from './price'

const REFRESH_MS = 30_000
const SHARED_LIMITS = 'rateLimits'
// Theme keys, so the line follows the person's theme.
const TONE: Record<Tone, TextProps> = {
  label: { dimColor: true },
  place: { bold: true },
  worktree: { color: 'warning' },
  branch: { color: 'claude' },
  model: { color: 'claude', bold: true },
  muted: { dimColor: true },
  faint: { color: 'subtle' },
  added: { color: 'success' },
  removed: { color: 'error' },
  good: { color: 'success' },
  warn: { color: 'warning' },
  bad: { color: 'error' },
}

const EMPTY_TALLY: SessionTally = { added: 0, removed: 0, effort: null }
const tally = atom({ plugin: 'statusline', key: 'session' } as const, EMPTY_TALLY)
const shown = atom({ plugin: 'statusline', key: 'rows' } as const, null as Row[] | null)
const lastMiss = atom({ plugin: 'statusline', key: 'miss' } as const, null as CacheMiss | null)

const TTL_SECONDS = { '5m': 300, '1h': 3600 } as const

type Place = { dir: string; worktree?: string; branch?: string }

function tildify(path: string, home: string | undefined): string {
  return home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function dirname(path: string): string {
  return path.slice(0, path.lastIndexOf('/'))
}

// In a linked worktree the worktree gets its own segment, so the directory
// segment shows the main checkout instead of the worktree path.
async function locate($: EngineInterface, cwd: string, home: string | undefined): Promise<Place> {
  const ran = await $.process
    .run([
      'git',
      '-C',
      cwd,
      'rev-parse',
      '--path-format=absolute',
      '--git-dir',
      '--git-common-dir',
      '--show-toplevel',
      '--show-prefix',
      '--abbrev-ref',
      'HEAD',
    ])
    .catch(() => undefined)
  if (ran?.exitCode !== 0) return { dir: tildify(cwd, home) }

  const [gitDir, commonDir, toplevel, prefix, branch] = ran.stdout.replace(/\n$/, '').split('\n')
  if (!gitDir || !commonDir || !toplevel) return { dir: tildify(cwd, home), branch }

  const isLinked = gitDir !== commonDir
  const dir = isLinked ? `${dirname(commonDir)}${prefix ? `/${prefix.replace(/\/$/, '')}` : ''}` : cwd

  return {
    dir: tildify(dir, home),
    worktree: isLinked ? basename(toplevel) : undefined,
    branch,
  }
}

function rateWindow(limits: readonly SessionRateLimit[], kind: string): RateWindow | undefined {
  const found = limits.find(limit => limit.kind === kind)
  if (found === undefined) return undefined

  const resetsAt = found.resetsAt ? Date.parse(found.resetsAt) / 1000 : 0

  return { percentUsed: found.percentUsed, resetsAt: Number.isNaN(resetsAt) ? 0 : resetsAt }
}

function promptCache(
  cache: SessionPromptCache | undefined,
  modelId: string,
  miss: CacheMiss | null,
): PromptCache | undefined {
  if (cache === undefined) return undefined

  return {
    isWarm: cache.isWarm,
    expiresAt: cache.expiresAt === undefined ? undefined : cache.expiresAt / 1000,
    ttl: TTL_SECONDS[cache.ttl],
    recacheUsd: cache.recacheTokens === undefined ? undefined : recacheCost(modelId, cache.recacheTokens, cache.ttl),
    missed: miss?.causes,
  }
}

// The row changes when the cache turns amber and when it goes cold, so a
// timer redraws at the next of those moments instead of up to 30 seconds late.
let expiryTimer: Timer | undefined

function armExpiry($: EngineInterface, cache: SessionPromptCache | undefined, now: number): void {
  expiryTimer?.cancel()
  expiryTimer = undefined
  if (cache?.expiresAt === undefined) return

  const coolsAt = cache.expiresAt - coolingFor(TTL_SECONDS[cache.ttl]) * 1000
  const nextAt = [coolsAt, cache.expiresAt].find(at => at > now)
  if (nextAt !== undefined) expiryTimer = $.clock.after(nextAt - now, () => void refresh($))
}

// A session reads the rate limits only from its own API responses, so an idle
// one would keep its last reading while other sessions use up the same limits.
// Each session saves the readings it measures to the store that all sessions
// share. A new session draws that reading before its own first request.
function isRateLimits(value: unknown): value is SessionRateLimit[] {
  return (
    Array.isArray(value) &&
    value.every(
      limit =>
        typeof limit === 'object' &&
        limit !== null &&
        typeof limit.kind === 'string' &&
        typeof limit.percentUsed === 'number',
    )
  )
}

// A window past its reset no longer says how much is used, so each kind
// takes the shared reading while it is current, else the session's own.
async function currentLimits(
  $: EngineInterface,
  own: readonly SessionRateLimit[],
  now: number,
): Promise<SessionRateLimit[]> {
  const stored = await $.store.get(SHARED_LIMITS).catch(() => undefined)
  const shared = isRateLimits(stored) ? stored : []
  const isCurrent = (limit: SessionRateLimit) => limit.resetsAt === undefined || Date.parse(limit.resetsAt) > now
  const kinds = new Set([...shared, ...own].map(limit => limit.kind))

  return [...kinds].flatMap(kind => {
    const found = [...shared, ...own].find(limit => limit.kind === kind && isCurrent(limit))

    return found ? [found] : []
  })
}

// Refreshes come from the timer, each step and each tool call, often several
// at once. They run one at a time, and one that a newer request supersedes
// is skipped, so a slow git call never writes stale rows over newer ones.
let tail: Promise<void> = Promise.resolve()
let latest = 0

function refresh($: EngineInterface): Promise<void> {
  const ticket = ++latest
  const run = tail.then(() => (ticket === latest ? draw($) : undefined))
  tail = run.catch(() => undefined)

  return run
}

async function draw($: EngineInterface): Promise<void> {
  const [cwd, home, model, usage, now, counts, miss] = await Promise.all([
    $.session.cwd(),
    $.env.get('HOME'),
    $.session.model(),
    $.session.usage(),
    $.clock.now(),
    read($, tally),
    read($, lastMiss),
  ])
  const [place, limits] = await Promise.all([locate($, cwd, home), currentLimits($, usage.rateLimits, now)])

  const rows = render({
    ...place,
    now: now / 1000,
    added: counts.added,
    removed: counts.removed,
    model: modelName(model),
    effort: counts.effort ?? undefined,
    contextPercent: usage.context.percent,
    fiveHour: rateWindow(limits, 'five_hour'),
    sevenDay: rateWindow(limits, 'seven_day'),
    costUsd: usage.cost?.usd,
    cache: promptCache(usage.promptCache, model, miss),
  })
  armExpiry($, usage.promptCache, now)
  await update($, shown, () => rows)
}

type Hunk = { readonly lines: readonly string[] }
type Delta = { added: number; removed: number }

function countLines(content: string): number {
  if (content === '') return 0

  return content.split('\n').length - (content.endsWith('\n') ? 1 : 0)
}

function countHunks(hunks: readonly Hunk[]): Delta {
  let added = 0
  let removed = 0
  for (const line of hunks.flatMap(hunk => hunk.lines)) {
    if (line.startsWith('+')) added++
    else if (line.startsWith('-')) removed++
  }

  return { added, removed }
}

export const register: Register = on => {
  on('ui.render', { component: 'PromptHint' }, async ($, e, next) => {
    const rows = await read($, shown)
    if (rows === null) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const segment = (s: Segment) => (s.tone ? <Text {...TONE[s.tone]}>{s.text}</Text> : s.text)

    return (
      <Box flexDirection="column">
        {rows.map(row => (
          <Text wrap="truncate-end">{row.map(segment)}</Text>
        ))}
        {await next(e)}
      </Box>
    )
  })

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    $.clock.every(REFRESH_MS, () => void refresh($))
    await refresh($)

    return started
  })

  // A /clear ends the session without a session.start for the next one, and
  // the host keeps $.state, so the tally starts over here.
  on('session.end', async ($, e, next) => {
    const ended = await next(e)
    if (e.reason === 'clear') {
      await update($, tally, t => ({ ...t, added: 0, removed: 0 }))
      await update($, lastMiss, () => null)
      await refresh($)
    }

    return ended
  })

  on('session.measure', { changed: 'rateLimits' }, async ($, e, next) => {
    const measured = await next(e)
    if (e.rateLimits.length > 0) await $.store.set(SHARED_LIMITS, e.rateLimits).catch(() => undefined)
    await refresh($)

    return measured
  })

  on('session.measure', { changed: 'promptCache' }, async ($, e, next) => {
    const measured = await next(e)
    await refresh($)

    return measured
  })

  on('turn.step', async function* ($, e, next) {
    const isMain = e.agentId === undefined
    if (isMain && e.effort !== undefined) {
      const effort = String(e.effort)
      await update($, tally, t => ({ ...t, effort }))
    }
    const answered = yield* next(e)
    if (isMain && answered.usage && isMiss(answered.usage)) await noteMiss($)
    if (isMain) void refresh($)

    return answered
  })

  // The miss shown belongs to the last turn, so a new prompt clears it.
  on('prompt.submit', async ($, e, next) => {
    await update($, lastMiss, () => null)
    void refresh($)

    return next(e)
  })

  on('tool.call', { tool: 'Edit' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.result !== undefined && ran.isError !== true && ran.result.staged !== true) {
      await addLines($, countHunks(ran.result.structuredPatch))
    }

    return ran
  })

  on('tool.call', { tool: 'Write' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.result !== undefined && ran.isError !== true && ran.result.staged !== true) {
      const { type, content, structuredPatch } = ran.result
      const isNewFile = type === 'create' && structuredPatch.length === 0
      await addLines($, isNewFile ? { added: countLines(content), removed: 0 } : countHunks(structuredPatch))
    }

    return ran
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    void refresh($)

    return ran
  })
}

async function addLines($: EngineInterface, delta: Delta): Promise<void> {
  await update($, tally, t => ({ ...t, added: t.added + delta.added, removed: t.removed + delta.removed }))
  await refresh($)
}

// A request that wrote more to the cache than it read from it missed. The
// first request of a session writes everything too, but has no miss causes.
function isMiss(usage: { cache_read_input_tokens: number; cache_creation_input_tokens: number }): boolean {
  return usage.cache_creation_input_tokens > usage.cache_read_input_tokens
}

async function noteMiss($: EngineInterface): Promise<void> {
  const causes = (await $.session.usage()).promptCache?.lastMissCauses
  if (causes === undefined) return

  await update($, lastMiss, () => ({ causes: [...causes] }))
  await refresh($)
}
