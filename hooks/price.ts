// List prices from https://platform.claude.com/docs/en/about-claude/pricing,
// in US dollars per million tokens. `input` is the base input price, `hit` the
// cache read price as a share of it. Update the table when the prices change.
type Price = { input: number; hit: number }

const PRICES: Record<string, Price> = {
  'fable-5-2': { input: 8, hit: 0.025 },
  'mythos-5-2': { input: 8, hit: 0.025 },
  'fable-5-1': { input: 10, hit: 0.025 },
  'mythos-5-1': { input: 10, hit: 0.025 },
  'fable-5': { input: 10, hit: 0.1 },
  'mythos-5': { input: 10, hit: 0.1 },
  'opus-5-6': { input: 4, hit: 0.05 },
  'opus-5-5': { input: 4, hit: 0.05 },
  'opus-5': { input: 5, hit: 0.1 },
  'opus-4-8': { input: 5, hit: 0.1 },
  'opus-4-7': { input: 5, hit: 0.1 },
  'opus-4-6': { input: 5, hit: 0.1 },
  'opus-4-5': { input: 5, hit: 0.1 },
  'opus-4-1': { input: 15, hit: 0.1 },
  'opus-4': { input: 15, hit: 0.1 },
  'sonnet-5-6': { input: 2, hit: 0.05 },
  'sonnet-5-5': { input: 2, hit: 0.05 },
  'sonnet-5': { input: 2, hit: 0.1 },
  'sonnet-4-6': { input: 3, hit: 0.1 },
  'sonnet-4-5': { input: 3, hit: 0.1 },
  'sonnet-4': { input: 3, hit: 0.1 },
  'haiku-4-5': { input: 1, hit: 0.1 },
}

// Haiku 5.5 is priced by prompt length: a prompt over 100k tokens costs more.
function haiku55(tokens: number): Price {
  return { input: tokens > 100_000 ? 0.5 : 0.1, hit: 0.1 }
}

// A 5-minute cache write costs 1.25 times the input price, a 1-hour one 2 times.
const WRITE = { '5m': 1.25, '1h': 2 } as const

function price(modelId: string, tokens: number): Price | undefined {
  const found = /^claude-([a-z]+-\d+(?:-\d)?)(?:-\d{8})?(?:\[1m\])?$/.exec(modelId)
  const key = found?.[1]
  if (key === undefined) return undefined
  if (key === 'haiku-5-5') return haiku55(tokens)

  return PRICES[key]
}

// What a cold cache adds to the next request: its context is written to the
// cache again instead of read from it. Undefined for a model without a price.
export function recacheCost(modelId: string, tokens: number, ttl: '5m' | '1h'): number | undefined {
  const p = price(modelId, tokens)
  if (p === undefined) return undefined

  return (tokens * p.input * (WRITE[ttl] - p.hit)) / 1_000_000
}
