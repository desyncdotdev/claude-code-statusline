import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionRateLimit, TextProps } from 'claude-code'

import type { Row, Segment, SessionTally, Tone } from '../types'
import { modelName, type RateWindow, render } from './line'

const REFRESH_MS = 30_000
// Theme keys, so the line follows the person's theme.
const TONE: Record<Tone, TextProps> = {
  label: { color: 'subtle' },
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
  const [cwd, home, model, usage, now, counts] = await Promise.all([
    $.session.cwd(),
    $.env.get('HOME'),
    $.session.model(),
    $.session.usage(),
    $.clock.now(),
    read($, tally),
  ])
  const place = await locate($, cwd, home)

  const rows = render({
    ...place,
    now: now / 1000,
    added: counts.added,
    removed: counts.removed,
    model: modelName(model),
    effort: counts.effort ?? undefined,
    contextPercent: usage.context.percent,
    fiveHour: rateWindow(usage.rateLimits, 'five_hour'),
    sevenDay: rateWindow(usage.rateLimits, 'seven_day'),
    costUsd: usage.cost?.usd,
  })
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
      await refresh($)
    }

    return ended
  })

  on('turn.step', async function* ($, e, next) {
    const isMain = e.agentId === undefined
    if (isMain && e.effort !== undefined) {
      const effort = String(e.effort)
      await update($, tally, t => ({ ...t, effort }))
    }
    const answered = yield* next(e)
    if (isMain) void refresh($)

    return answered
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
