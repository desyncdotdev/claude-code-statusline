import { expect, test } from 'claude-code/testing'

import { recacheCost } from './price'

// Dollars to a tenth of a cent, so float error does not fail a test.
const cents = (usd: number | undefined) => (usd === undefined ? undefined : Math.round(usd * 1000) / 1000)

test('a cold cache costs the cache write less the cache read', () => {
  // Opus 5.5: $8 per million to write for an hour, $0.20 to read.
  expect(cents(recacheCost('claude-opus-5-5', 420_000, '1h'))).toBe(3.276)
  // Five minutes: $5 to write.
  expect(cents(recacheCost('claude-opus-5-5', 420_000, '5m'))).toBe(2.016)
})

test('Opus 5.6 and Sonnet 5.6 have a price', () => {
  expect(cents(recacheCost('claude-opus-5-6', 1_000_000, '1h'))).toBe(7.8)
  expect(cents(recacheCost('claude-sonnet-5-6', 1_000_000, '1h'))).toBe(3.9)
})

test('dated and 1M-context ids take their model price', () => {
  expect(cents(recacheCost('claude-sonnet-4-5-20250929', 1_000_000, '1h'))).toBe(5.7)
  expect(cents(recacheCost('claude-fable-5-1[1m]', 1_000_000, '1h'))).toBe(19.75)
})

test('Haiku 5.5 costs more past 100k tokens', () => {
  expect(cents(recacheCost('claude-haiku-5-5', 100_000, '1h'))).toBe(0.019)
  expect(cents(recacheCost('claude-haiku-5-5', 200_000, '1h'))).toBe(0.19)
})

test('a model without a price has no cost', () => {
  expect(recacheCost('some-gateway-model', 100_000, '1h')).toBeUndefined()
  expect(recacheCost('claude-opus-9-9', 100_000, '1h')).toBeUndefined()
})
