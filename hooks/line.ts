import type { Row, Segment } from '../types'

export type RateWindow = { percentUsed: number; resetsAt: number }

export type Snapshot = {
  now: number
  dir: string
  worktree?: string
  branch?: string
  added: number
  removed: number
  model: string
  effort?: string
  contextPercent?: number
  fiveHour?: RateWindow
  sevenDay?: RateWindow
  costUsd?: number
}

const FIVE_HOURS = 5 * 3600
const SEVEN_DAYS = 7 * 86400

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
const label = (text: string): Segment => ({ text: `${text.padEnd(6)} `, tone: 'label' })

function percent(value: number): Segment {
  const rounded = Math.round(value)

  return { text: `${rounded}%`, tone: level(rounded) }
}

function windowSegments(
  name: string,
  w: RateWindow,
  windowSeconds: number,
  now: number,
  withMinutes: boolean,
): Segment[] {
  const pace = breakEven(w, windowSeconds, now, withMinutes)

  return [
    { text: `${name} `, tone: 'muted' },
    percent(w.percentUsed),
    { text: ' · resets ', tone: 'muted' },
    { text: formatDuration(w.resetsAt - now, withMinutes) },
    ...(pace ? [DOT, pace] : []),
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
      { text: '  ' },
      { text: `+${s.added}`, tone: 'added' },
      { text: ' ' },
      { text: `−${s.removed}`, tone: 'removed' },
    ],
    [
      label('model'),
      { text: `✻ ${s.model}`, tone: 'model' },
      ...(s.effort ? [{ text: ` ${s.effort}`, tone: 'muted' } as const] : []),
      GAP,
      { text: 'context ', tone: 'muted' },
      percent(s.contextPercent ?? 0),
      GAP,
      { text: 'cost ', tone: 'muted' },
      { text: `$${(s.costUsd ?? 0).toFixed(2)}` },
    ],
  ]

  // Off a subscription there are no rate-limit windows, so no limits row.
  const windows = [
    s.fiveHour && windowSegments('5h', s.fiveHour, FIVE_HOURS, s.now, true),
    s.sevenDay && windowSegments('7d', s.sevenDay, SEVEN_DAYS, s.now, false),
  ].filter((w): w is Segment[] => w !== undefined)
  if (windows.length > 0) rows.push([label('limits'), ...windows.flatMap((w, i) => (i > 0 ? [GAP, ...w] : w))])

  return rows
}
