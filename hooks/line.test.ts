import { expect, test } from 'claude-code/testing'

import type { Row } from '../types'
import { breakEven, formatDuration, missWords, modelName, render } from './line'

const plain = (rows: Row[]) => rows.map(row => row.map(s => s.text).join(''))

const NOW = 1_800_000_000
const FIVE_HOURS = 5 * 3600
const SEVEN_DAYS = 7 * 86400

test('durations read as days, hours and minutes', () => {
  expect(formatDuration(3 * 3600 + 32 * 60)).toBe('3h32m')
  expect(formatDuration(3 * 86400 + 5 * 3600 + 21 * 60)).toBe('3d5h21m')
  expect(formatDuration(3 * 86400 + 5 * 3600 + 21 * 60, false)).toBe('3d5h')
  expect(formatDuration(-60)).toBe('0h0m')
})

test('using the window faster than it elapses is a deficit', () => {
  const w = { percentUsed: 80, resetsAt: NOW + 2 * 3600 }

  expect(breakEven(w, FIVE_HOURS, NOW)).toEqual({ text: '▲ deficit 1h0m', tone: 'bad' })
})

test('using the window slower than it elapses is a surplus', () => {
  const w = { percentUsed: 40, resetsAt: NOW + 2 * 3600 }

  expect(breakEven(w, FIVE_HOURS, NOW)).toEqual({ text: '✓ surplus 1h0m', tone: 'good' })
})

test('a surplus never outlasts the reset', () => {
  const w = { percentUsed: 0, resetsAt: NOW + 3600 }

  expect(breakEven(w, FIVE_HOURS, NOW)).toEqual({ text: '✓ surplus 1h0m', tone: 'good' })
})

test('a gap smaller than the shown unit is on pace', () => {
  const fiveHour = { percentUsed: 60, resetsAt: NOW + 2 * 3600 - 30 }
  const sevenDay = { percentUsed: 50, resetsAt: NOW + 3.5 * 86400 + 1800 }

  expect(breakEven(fiveHour, FIVE_HOURS, NOW)).toEqual({ text: '✓ on pace', tone: 'good' })
  expect(breakEven(sevenDay, SEVEN_DAYS, NOW, false)).toEqual({ text: '✓ on pace', tone: 'good' })
})

test('a window that already reset has no break-even', () => {
  expect(breakEven({ percentUsed: 10, resetsAt: NOW - 1 }, FIVE_HOURS, NOW)).toBeUndefined()
  expect(breakEven(undefined, FIVE_HOURS, NOW)).toBeUndefined()
})

test('the line shows place, usage and pace', () => {
  const line = render({
    now: NOW,
    dir: '~/projects/my-app',
    worktree: 'fix-login',
    branch: 'fix/login-redirect',
    added: 12,
    removed: 3,
    model: 'Opus 5.5',
    effort: 'high',
    contextPercent: 41.6,
    limits: [
      { percentUsed: 80, resetsAt: NOW + 2 * 3600, seconds: FIVE_HOURS },
      { percentUsed: 40, resetsAt: NOW + 3 * 86400 + 5 * 3600, seconds: SEVEN_DAYS },
    ],
    costUsd: 1.234,
  })

  expect(plain(line)).toEqual([
    'where ~/projects/my-app › ⑂ fix-login › ⎇ fix/login-redirect  +12 −3',
    'model ✻ Opus 5.5 high   context 42%   cost $1.23',
    'limit 5h 80% · resets 2h0m · ▲ deficit 1h0m   7d 40% · resets 3d5h · ✓ surplus 23h',
  ])
  expect(line[0]?.filter(s => s.tone === 'added' || s.tone === 'removed')).toEqual([
    { text: '+12', tone: 'added' },
    { text: '−3', tone: 'removed' },
  ])
  expect(line[2]?.filter(s => s.text.startsWith('80') || s.text.startsWith('40'))).toEqual([
    { text: '80%', tone: 'bad' },
    { text: '40%', tone: undefined },
  ])
})

test('parts without a reading are left out', () => {
  const line = render({ now: NOW, dir: '~', model: 'Opus 5.5' })

  expect(plain(line)).toEqual(['where ~', 'model ✻ Opus 5.5   context 0%'])
})

test('a single rate-limit window shows alone', () => {
  const line = render({
    now: NOW,
    dir: '~',
    added: 0,
    removed: 0,
    model: 'Opus 5.5',
    limits: [{ percentUsed: 40, resetsAt: NOW + 3 * 86400 + 5 * 3600, seconds: SEVEN_DAYS }],
  })

  expect(plain(line)[2]).toBe('limit 7d 40% · resets 3d5h · ✓ surplus 23h')
})

test('a window is named by its length', () => {
  const name = (seconds: number) =>
    render({ now: NOW, dir: '~', model: 'Opus 5.5', limits: [{ percentUsed: 1, resetsAt: NOW + 3600, seconds }] })[2]?.[1]
      ?.text

  expect([1, 5, 24, 36, 7 * 24, 30 * 24].map(hours => name(hours * 3600))).toEqual([
    '1h ',
    '5h ',
    '1d ',
    '36h ',
    '7d ',
    '30d ',
  ])
})

test('model ids read as their display names', () => {
  expect(modelName('claude-opus-5-5')).toBe('Opus 5.5')
  expect(modelName('claude-sonnet-4-5-20250929')).toBe('Sonnet 4.5')
  expect(modelName('claude-fable-5-1[1m]')).toBe('Fable 5.1 (1M context)')
  expect(modelName('some-gateway-model')).toBe('some-gateway-model')
})

const HOUR = 3600
const BASE = { now: NOW, dir: '~', added: 0, removed: 0, model: 'Opus 5.5' }

test('a warm cache shows when it expires and what going cold costs', () => {
  const line = render({ ...BASE, cache: { ttl: HOUR, isWarm: true, expiresAt: NOW + 52 * 60, recacheUsd: 3.276 } })

  expect(plain(line)[2]).toBe('cache ✓ warm · expires 52m · cold costs +$3.28')
})

test('a cache in its last ten minutes turns amber', () => {
  const line = render({ ...BASE, cache: { ttl: HOUR, isWarm: true, expiresAt: NOW + 8 * 60, recacheUsd: 3.276 } })

  expect(plain(line)[2]).toBe('cache ▲ expires 8m · cold costs +$3.28')
  expect(line[2]?.filter(s => s.tone === 'warn').map(s => s.text)).toEqual(['▲ expires ', '8m'])
})

test('a cache past its expiry is cold, with the cost of the next request in red', () => {
  const line = render({ ...BASE, cache: { ttl: HOUR, isWarm: true, expiresAt: NOW - 60, recacheUsd: 3.276 } })

  expect(plain(line)[2]).toBe('cache ✕ cold · next request +$3.28')
  expect(line[2]?.filter(s => s.tone === 'bad').map(s => s.text)).toEqual(['✕ cold', '+$3.28'])
})

test('without a price the cache row leaves the cost out', () => {
  const warm = render({ ...BASE, cache: { ttl: HOUR, isWarm: true, expiresAt: NOW + 3600 } })
  const cold = render({ ...BASE, cache: { ttl: HOUR, isWarm: false } })

  expect(plain(warm)[2]).toBe('cache ✓ warm · expires 1h0m')
  expect(plain(cold)[2]).toBe('cache ✕ cold')
})

test('before anything is cached there is no cache row', () => {
  expect(render({ ...BASE, cache: { ttl: HOUR, isWarm: true } })).toHaveLength(2)
  expect(render(BASE)).toHaveLength(2)
})

test('a five-minute cache turns amber for its last 50 seconds', () => {
  const cooling = render({ ...BASE, cache: { ttl: 300, isWarm: true, expiresAt: NOW + 45 } })
  const warm = render({ ...BASE, cache: { ttl: 300, isWarm: true, expiresAt: NOW + 4 * 60 } })

  expect(plain(cooling)[2]).toBe('cache ▲ expires <1m')
  expect(plain(warm)[2]).toBe('cache ✓ warm · expires 4m')
})

test('the row says why the last request missed the cache', () => {
  const warm = render({
    ...BASE,
    cache: { ttl: HOUR, isWarm: true, expiresAt: NOW + 59 * 60, recacheUsd: 3.276, missed: ['model_changed'] },
  })
  const cold = render({ ...BASE, cache: { ttl: HOUR, isWarm: false, missed: ['ttl_expired_1h'] } })

  expect(plain(warm)[2]).toBe('cache ✓ warm · expires 59m · cold costs +$3.28 · missed: model changed')
  expect(plain(cold)[2]).toBe('cache ✕ cold · missed: expired')
})

test('miss causes read in plain words, each once', () => {
  expect(missWords(['effort_changed', 'thinking_mode_changed'])).toBe('effort changed, thinking changed')
  expect(missWords(['ttl_expired_5m', 'ttl_expired_1h'])).toBe('expired')
  expect(missWords(['unknown'])).toBe('unknown cause')
  expect(missWords([])).toBe('unknown cause')
})
