import type { Row } from '../types'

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
): string | undefined {
  if (w === undefined || w.resetsAt <= now) return undefined

  const be = Math.trunc(w.resetsAt - windowSeconds + (w.percentUsed * windowSeconds) / 100)
  const delta = be - now
  const granularity = withMinutes ? 60 : 3600
  const shown = delta > 0 ? delta : Math.min(-delta, w.resetsAt - now)

  if (shown < granularity) return '✅ on pace'

  return delta > 0
    ? `⚠️ deficit ${formatDuration(shown, withMinutes)}`
    : `✅ surplus ${formatDuration(shown, withMinutes)}`
}

function windowText(label: string, w: RateWindow | undefined, now: number, withMinutes: boolean): string | undefined {
  if (w === undefined) return undefined

  return `${label} ${Math.round(w.percentUsed)}% (${formatDuration(w.resetsAt - now, withMinutes)})`
}

export function render(s: Snapshot): Row[] {
  const place = [`📁 ${s.dir}`, s.worktree && `🌳 ${s.worktree}`, s.branch && `🌿 ${s.branch}`]
    .filter(Boolean)
    .join(' → ')
  // Off a subscription there are no rate-limit windows, so no ⏳ segment.
  const windows = [windowText('5h', s.fiveHour, s.now, true), windowText('7d', s.sevenDay, s.now, false)]
    .filter(Boolean)
    .join(' - ')
  const usage = [
    s.effort ? `🤖 ${s.model} - ${s.effort}` : `🤖 ${s.model}`,
    `🧠 ${Math.round(s.contextPercent ?? 0)}%`,
    windows && `⏳ ${windows}`,
    `💰 $${(s.costUsd ?? 0).toFixed(2)}`,
  ]
    .filter(Boolean)
    .join(' | ')

  const rows: Row[] = [
    [
      { text: `${place} ` },
      { text: `+${s.added}`, tone: 'added' },
      { text: ' ' },
      { text: `-${s.removed}`, tone: 'removed' },
    ],
    [{ text: usage }],
  ]
  const fiveBe = breakEven(s.fiveHour, FIVE_HOURS, s.now)
  const sevenBe = breakEven(s.sevenDay, SEVEN_DAYS, s.now, false)
  if (fiveBe || sevenBe) rows.push([{ text: `⚖️ 5h ${fiveBe ?? '–'} | 7d ${sevenBe ?? '–'}` }])

  return rows
}
