import type { On, SessionPromptCache, TurnUsage } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine, MockClock } from 'claude-code/testing'

const NOW = 1_800_000_000_000
const HINT = {
  plugin: 'statusline',
  component: 'PromptHint',
  surface: 'terminal',
  props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
} as const
const START = { cwd: '/work', surface: 'terminal', isInteractive: true } as const
const STEP = { turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 3 } as const

const MISSED: TurnUsage = {
  model: 'claude-opus-5-5',
  input_tokens: 10,
  output_tokens: 500,
  cache_read_input_tokens: 20_000,
  cache_creation_input_tokens: 400_000,
}
const HIT: TurnUsage = { ...MISSED, cache_read_input_tokens: 400_000, cache_creation_input_tokens: 2_000 }

// `cache` is what the engine reports as the session's prompt cache; a test
// changes it between calls.
function engine(on: On, cache: () => SessionPromptCache): MockClock {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, {})
  on('session.cwd', () => ({ value: '/work' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 1_000_000, percent: 42 }, rateLimits: [], promptCache: cache() },
  }))
  on('process.run', () => ({
    value: { exitCode: 128, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>? for shortcuts</Text>
  })

  return clock
}

function answer(on: On, usage: TurnUsage): void {
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn', usage }
  })
}

// A step's result settles once its stream has been read to the end.
async function step($: Engine): Promise<void> {
  const stream = $.turn.step(STEP)
  for await (const _ of stream);
  await stream.result
}

async function cacheLine($: Engine): Promise<string | undefined> {
  const ui = await $.ui.mount(HINT)
  const text = (await ui.find({ type: 'Text', text: /^cache/ }))?.text
  await ui.unmount()

  return text
}

const WARM: SessionPromptCache = { isWarm: true, expiresAt: NOW + 59 * 60_000, ttl: '1h', recacheTokens: 420_000 }

test('a request that missed the cache shows why until the next prompt', async ($, on) => {
  const clock = engine(on, () => ({ ...WARM, lastMissCauses: ['model_changed'] }))
  answer(on, MISSED)

  await $.session.start(START)
  await step($)

  expect(await cacheLine($)).toBe('cache ✓ warm · expires 59m · cold costs +$3.28 · missed: model changed')

  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } })
  await clock.settle()

  expect(await cacheLine($)).toBe('cache ✓ warm · expires 59m · cold costs +$3.28')
})

test('a request the cache served shows no miss, whatever missed before', async ($, on) => {
  engine(on, () => ({ ...WARM, lastMissCauses: ['model_changed'] }))
  answer(on, HIT)

  await $.session.start(START)
  await step($)

  expect(await cacheLine($)).toBe('cache ✓ warm · expires 59m · cold costs +$3.28')
})

test('the row goes cold the moment the cache expires', async ($, on) => {
  const clock = engine(on, () => ({ ...WARM, expiresAt: NOW + 45_000 }))

  await $.session.start(START)
  expect(await cacheLine($)).toBe('cache ▲ expires <1m · cold costs +$3.28')

  // The 30-second refresh runs next at 60 seconds, so only the expiry timer
  // redraws at 45.
  await clock.advance(45_000)

  expect(await cacheLine($)).toBe('cache ✕ cold · next request +$3.28')
})
