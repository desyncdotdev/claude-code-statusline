import type { Row, Segment } from '../types'

export type RateWindow = { percentUsed: number; resetsAt: number }

// A rate-limit window and how long it lasts, in seconds.
export type Limit = RateWindow & { seconds: number }

// The main conversation's prompt cache. Times are in seconds: `expiresAt` is
// absent when nothing is cached, and `ttl` is how long an entry lives.
// `recacheUsd` is what a cold cache adds to the next request, and `missed`
// says why the last request that missed did, until the next prompt.
export type PromptCache = {
  isWarm: boolean
  expiresAt?: number
  ttl: number
  recacheUsd?: number
  missed?: string[]
}

export type Snapshot = {
  now: number
  dir: string
  worktree?: string
  branch?: string
  // Lines changed this session, and the cost: left out where the CLI does not say.
  added?: number
  removed?: number
  model: string
  effort?: string
  contextPercent?: number
  limits?: Limit[]
  costUsd?: number
  cache?: PromptCache
}

export const FIVE_HOURS = 5 * 3600
export const SEVEN_DAYS = 7 * 86400
// The cache row turns amber for the last sixth of the cache's lifetime:
// 10 minutes of an hour, 50 seconds of five minutes.
export const coolingFor = (ttl: number) => ttl / 6

export function modelName(id: string): string {
  const found = /^claude-([a-z]+)-(\d+)(?:-(\d+))?(?:-\d{8})?(\[1m\])?$/.exec(id)
  if (!found) return id

  const [, family = '', major, minor, isLong] = found
  const name = `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ''}`

  return isLong ? `${name} (1M context)` : name
}

export function formatDuration(seconds: number, withMinutes = true): string {
  const s = Math.max(0, Math.trunc(seconds))
  const d = Math.trunc(s / 86400)
  const h = Math.trunc((s % 86400) / 3600)
  const m = Math.trunc((s % 3600) / 60)

  return `${d > 0 ? `${d}d` : ''}${h}h${withMinutes ? `${m}m` : ''}`
}

// Break-even is the moment the elapsed share of the window equals the used
// share. Ahead of now means a deficit (idle until then to get back on pace);
// behind now means banked slack, which expires at reset.
export function breakEven(
  w: RateWindow | undefined,
  windowSeconds: number,
  now: number,
  withMinutes = true,
): Segment | undefined {
  if (w === undefined || w.resetsAt <= now) return undefined

  const be = Math.trunc(w.resetsAt - windowSeconds + (w.percentUsed * windowSeconds) / 100)
  const delta = be - now
  const granularity = withMinutes ? 60 : 3600
  const shown = delta > 0 ? delta : Math.min(-delta, w.resetsAt - now)

  if (shown < granularity) return { text: '✓ on pace', tone: 'good' }

  return delta > 0
    ? { text: `▲ deficit ${formatDuration(shown, withMinutes)}`, tone: 'bad' }
    : { text: `✓ surplus ${formatDuration(shown, withMinutes)}`, tone: 'good' }
}

// Meters turn amber from half full and red from 80%.
function level(percent: number): Segment['tone'] {
  if (percent >= 80) return 'bad'
  if (percent >= 50) return 'warn'

  return undefined
}

const GAP: Segment = { text: '   ' }
const DOT: Segment = { text: ' · ', tone: 'faint' }

// Each row starts with a grey label padded to one width, so the values line up.
const label = (text: string): Segment => ({ text: `${text.padEnd(5)} `, tone: 'label' })

function percent(value: number): Segment {
  const rounded = Math.round(value)

  return { text: `${rounded}%`, tone: level(rounded) }
}

// Named by its length, as in `5h` or `30d`.
function windowName(seconds: number): string {
  const hours = Math.round(seconds / 3600)

  return hours % 24 === 0 ? `${hours / 24}d` : `${hours}h`
}

// Minutes only matter in a window shorter than a day.
function windowSegments(w: Limit, now: number): Segment[] {
  const withMinutes = w.seconds < 86400
  const pace = breakEven(w, w.seconds, now, withMinutes)

  return [
    { text: `${windowName(w.seconds)} `, tone: 'muted' },
    percent(w.percentUsed),
    { text: ' · resets ', tone: 'muted' },
    { text: formatDuration(w.resetsAt - now, withMinutes) },
    ...(pace ? [DOT, pace] : []),
  ]
}

// Under an hour the cache's time left reads as minutes alone, as in `52m`.
function minutes(seconds: number): string {
  if (seconds < 60) return '<1m'

  return formatDuration(seconds).replace(/^0h/, '')
}

const MISS_WORDS: Record<string, string> = {
  system_prompt_changed: 'system prompt changed',
  tools_changed: 'tools changed',
  model_changed: 'model changed',
  fast_mode_changed: 'fast mode changed',
  cache_scope_or_ttl_changed: 'cache settings changed',
  betas_changed: 'API features changed',
  effort_changed: 'effort changed',
  thinking_mode_changed: 'thinking changed',
  thinking_display_changed: 'thinking display changed',
  auto_mode_changed: 'auto mode changed',
  overage_changed: 'overage changed',
  extra_body_changed: 'request settings changed',
  defer_loading_changed: 'tool loading changed',
  messages_rewritten: 'conversation rewritten',
  ttl_expired_5m: 'expired',
  ttl_expired_1h: 'expired',
  likely_server_side: 'server side',
}

export function missWords(causes: readonly string[]): string {
  const words = [...new Set(causes.map(cause => MISS_WORDS[cause] ?? 'unknown cause'))]

  return words.length > 0 ? words.join(', ') : 'unknown cause'
}

function money(usd: number): string {
  return `+$${usd.toFixed(2)}`
}

export function cacheSegments(cache: PromptCache, now: number): Segment[] | undefined {
  const left = cache.expiresAt === undefined ? undefined : cache.expiresAt - now
  const isWarm = left === undefined ? cache.isWarm : left > 0
  const cost = cache.recacheUsd
  const missed: Segment[] = cache.missed
    ? [DOT, { text: 'missed: ', tone: 'muted' }, { text: missWords(cache.missed), tone: 'warn' }]
    : []

  if (!isWarm) {
    const next: Segment[] =
      cost === undefined ? [] : [DOT, { text: 'next request ', tone: 'muted' }, { text: money(cost), tone: 'bad' }]

    return [{ text: '✕ cold', tone: 'bad' }, ...next, ...missed]
  }
  if (left === undefined) return undefined

  const isCooling = left <= coolingFor(cache.ttl)
  const tone = isCooling ? 'warn' : undefined

  return [
    isCooling ? { text: '▲ expires ', tone: 'warn' } : { text: '✓ warm', tone: 'good' },
    ...(isCooling ? [] : [DOT, { text: 'expires ', tone: 'muted' } as const]),
    { text: minutes(left), tone },
    ...(cost === undefined ? [] : [DOT, { text: 'cold costs ', tone: 'muted' } as const, { text: money(cost) }]),
    ...missed,
  ]
}

export function render(s: Snapshot): Row[] {
  const place: Segment[] = [{ text: s.dir, tone: 'place' }]
  if (s.worktree) place.push({ text: ' › ', tone: 'faint' }, { text: `⑂ ${s.worktree}`, tone: 'worktree' })
  if (s.branch) place.push({ text: ' › ', tone: 'faint' }, { text: `⎇ ${s.branch}`, tone: 'branch' })

  const rows: Row[] = [
    [
      label('where'),
      ...place,
      ...(s.added === undefined || s.removed === undefined
        ? []
        : [
            { text: '  ' },
            { text: `+${s.added}`, tone: 'added' } as const,
            { text: ' ' },
            { text: `−${s.removed}`, tone: 'removed' } as const,
          ]),
    ],
    [
      label('model'),
      { text: `✻ ${s.model}`, tone: 'model' },
      ...(s.effort ? [{ text: ` ${s.effort}`, tone: 'muted' } as const] : []),
      GAP,
      { text: 'context ', tone: 'muted' },
      percent(s.contextPercent ?? 0),
      ...(s.costUsd === undefined
        ? []
        : [GAP, { text: 'cost ', tone: 'muted' } as const, { text: `$${s.costUsd.toFixed(2)}` }]),
    ],
  ]

  // Off a subscription there are no rate-limit windows, so no limit row.
  const windows = (s.limits ?? []).map(limit => windowSegments(limit, s.now))
  if (windows.length > 0) rows.push([label('limit'), ...windows.flatMap((w, i) => (i > 0 ? [GAP, ...w] : w))])

  // Before the first response nothing is cached, so no cache row.
  const cache = s.cache && cacheSegments(s.cache, s.now)
  if (cache) rows.push([label('cache'), ...cache])

  return rows
}
