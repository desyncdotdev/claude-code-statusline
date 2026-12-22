import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { stripVTControlCharacters } from 'node:util'

const ADAPTER = join(import.meta.dirname, '../agy.ts')
const HOUR = 3600
const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000 + 30_000).toISOString()

function run(input: string) {
  const { status, stdout } = spawnSync(process.execPath, [ADAPTER], { input, encoding: 'utf8' })

  return { status, stdout, rows: stripVTControlCharacters(stdout).trimEnd().split('\n') }
}

const PAYLOAD = {
  cwd: homedir(),
  model: { display_name: 'Gemini 4 Argon (Medium)', effort: 'medium' },
  context_window: { used_percentage: 41.6 },
  quota: {
    'gemini-5h': { remaining_fraction: 0.2, reset_time: inSeconds(2 * HOUR) },
    'gemini-weekly': { remaining_fraction: 0.6, reset_time: inSeconds(77 * HOUR) },
    '3p-weekly': { remaining_fraction: 0.9, reset_time: inSeconds(77 * HOUR) },
  },
  cost: { total_usd: 1.234 },
  terminal_width: 120,
}

test('a session shows as the shared rows, in colour', () => {
  const { stdout, rows } = run(JSON.stringify(PAYLOAD))

  assert.match(rows[0] ?? '', /^where ~/)
  assert.deepEqual(rows.slice(1), [
    'model ✻ Gemini 4 Argon medium   context 42%   cost $1.23',
    'limit 5h 80% · resets 2h0m · ▲ deficit 1h0m   7d 40% · resets 3d5h · ✓ surplus 23h',
  ])
  assert.ok(stdout.includes('\x1b[31m80%\x1b[0m'))
})

test('other models show the third-party quota', () => {
  const { rows } = run(JSON.stringify({ ...PAYLOAD, model: { display_name: 'Claude Opus 4.6 (Thinking)' } }))

  assert.equal(rows[1], 'model ✻ Claude Opus 4.6 (Thinking)   context 42%   cost $1.23')
  assert.match(rows[2] ?? '', /^limit 7d 10% /)
})

test('at startup, before there is a model, the line still draws', () => {
  const { rows } = run(JSON.stringify({ cwd: '/', model: null, context_window: {}, terminal_width: 80 }))

  assert.deepEqual(rows, ['where /', 'model ✻ no model   context 0%'])
})

test('rows are cut to the width of the terminal', () => {
  const { rows } = run(JSON.stringify({ ...PAYLOAD, terminal_width: 20 }))

  assert.equal(rows[1], 'model ✻ Gemini 4 Ar…')
})

test('a directory name cannot send escape codes', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'a\x1b[2Jb'))
  const { stdout } = run(JSON.stringify({ ...PAYLOAD, cwd }))

  assert.ok(!stdout.includes('\x1b[2J'))
})

test('a payload that cannot be read leaves the line empty without failing', () => {
  const { status, stdout } = run('not json')

  assert.equal(status, 0)
  assert.equal(stdout, '')
})
