// The status line command for the Antigravity CLI (agy). agy pipes the session
// as JSON to stdin and shows what this prints:
// https://antigravity.google/docs/cli/statusline
import { text } from 'node:stream/consumers'

import { FIVE_HOURS, type Limit, render, SEVEN_DAYS } from '../hooks/line.ts'
import type { Row, Tone } from '../types/index.d.ts'
import { currentLimits, locate } from './snapshot.ts'

type Quota = { remaining_fraction?: number; reset_time?: string; disabled?: boolean }

type Payload = {
  cwd: string
  workspace?: { current_dir?: string }
  model?: { display_name: string; effort?: string } | null
  context_window?: { used_percentage?: number }
  quota?: Record<string, Quota>
  cost?: { total_usd?: number }
  terminal_width?: number
}

const ANSI: Record<Tone, string> = {
  label: '2',
  place: '1',
  worktree: '33',
  branch: '36',
  model: '1;35',
  muted: '2',
  faint: '2',
  added: '32',
  removed: '31',
  good: '32',
  warn: '33',
  bad: '31',
}

// Some model names end in the effort, as in `Gemini 4 Argon (Medium)`, which
// the row shows on its own.
function modelName(name: string, effort: string | undefined): string {
  const suffix = ` (${effort})`

  return name.toLowerCase().endsWith(suffix.toLowerCase()) ? name.slice(0, -suffix.length) : name
}

function limit(quota: Quota | undefined, seconds: number): Limit[] {
  if (quota?.remaining_fraction === undefined || quota.reset_time === undefined || quota.disabled) return []

  return [{ percentUsed: (1 - quota.remaining_fraction) * 100, resetsAt: Date.parse(quota.reset_time) / 1000, seconds }]
}

// Rows are cut to the terminal's width, since agy does not cut them. Control
// characters go too, so a directory name cannot send its own escape codes.
function paint(row: Row, width: number): string {
  const length = row.reduce((sum, segment) => sum + [...segment.text].length, 0)
  let left = length > width ? width - 1 : length
  let line = ''
  for (const { text, tone } of row) {
    const shown = [...text.replace(/\p{Cc}/gu, '')].slice(0, left).join('')
    left -= [...shown].length
    if (shown) line += tone ? `\x1b[${ANSI[tone]}m${shown}\x1b[0m` : shown
  }

  return length > width ? `${line}…` : line
}

function draw(payload: Payload): string {
  const { model, quota = {} } = payload
  const now = Date.now() / 1000
  // Gemini models have their own quota. All other models share `3p`.
  const pool = model?.display_name.startsWith('Gemini') ? 'gemini' : '3p'
  const limits = model ? [...limit(quota[`${pool}-5h`], FIVE_HOURS), ...limit(quota[`${pool}-weekly`], SEVEN_DAYS)] : []

  const rows = render({
    ...locate(payload.workspace?.current_dir ?? payload.cwd),
    now,
    model: model ? modelName(model.display_name, model.effort) : 'no model',
    effort: model?.effort,
    contextPercent: payload.context_window?.used_percentage,
    limits: currentLimits(limits, now),
    costUsd: payload.cost?.total_usd,
  })

  return rows.map(row => paint(row, payload.terminal_width || Infinity)).join('\n')
}

// agy shows an error in the chat when the command fails, so a payload this
// cannot read leaves the line empty instead.
try {
  console.log(draw(JSON.parse(await text(process.stdin))))
} catch (error) {
  console.error(error)
}
