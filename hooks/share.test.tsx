import type { On, SessionRateLimit } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const HINT = {
  plugin: 'statusline',
  component: 'PromptHint',
  surface: 'terminal',
  props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
} as const

const START = { cwd: '/work', surface: 'terminal', isInteractive: true } as const
const NOW = 1_800_000_000_000
const RESETS_AT = new Date(NOW + 2 * 3600_000).toISOString()

function limits(percentUsed: number): SessionRateLimit[] {
  return [{ kind: 'five_hour', percentUsed, resetsAt: RESETS_AT }]
}

// Each hook stands for the engine beneath the plugin. The session's own
// responses reported `own`; `store` is the store all sessions share.
function engine(on: On, own: SessionRateLimit[], store = new Map<string, unknown>()): Map<string, unknown> {
  mock.clock(on, { now: NOW })
  mock.env(on, {})
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)

    return { value: undefined }
  })
  on('session.cwd', () => ({ value: '/work' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 200_000, percent: 10 }, rateLimits: own },
  }))
  on('process.run', () => ({
    value: { exitCode: 128, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>? for shortcuts</Text>
  })

  return store
}

async function limitsLine($: Engine): Promise<string | undefined> {
  const ui = await $.ui.mount(HINT)
  const text = (await ui.find({ type: 'Text', text: /^limits / }))?.text
  await ui.unmount()

  return text
}

test('an idle session draws the reading another session saved', async ($, on) => {
  engine(on, limits(10), new Map([['rateLimits', limits(60)]]))

  await $.session.start(START)

  expect(await limitsLine($)).toContain('5h 60% · resets 2h0m')
})

test('a session draws its own reading while none is saved', async ($, on) => {
  engine(on, limits(10))

  await $.session.start(START)

  expect(await limitsLine($)).toContain('5h 10% · resets 2h0m')
})

test('a measured reading is saved for the other sessions', async ($, on) => {
  const store = engine(on, limits(10), new Map([['rateLimits', limits(60)]]))

  await $.session.start(START)
  await $.session.measure({ context: { window: 200_000, percent: 10 }, rateLimits: limits(75), changed: ['rateLimits'] })

  expect(store.get('rateLimits')).toEqual(limits(75))
  expect(await limitsLine($)).toContain('5h 75% · resets 2h0m')
})

test('a new session draws the saved reading before its first request', async ($, on) => {
  engine(on, [], new Map([['rateLimits', limits(60)]]))

  await $.session.start(START)

  expect(await limitsLine($)).toContain('5h 60% · resets 2h0m')
})

test('a saved window past its reset gives way to the session\'s own', async ($, on) => {
  const past = [{ kind: 'five_hour', percentUsed: 90, resetsAt: new Date(NOW - 60_000).toISOString() }]
  engine(on, limits(10), new Map([['rateLimits', past]]))

  await $.session.start(START)

  expect(await limitsLine($)).toContain('5h 10% · resets 2h0m')
})

test('a window past its reset is not drawn', async ($, on) => {
  const past = [{ kind: 'five_hour', percentUsed: 90, resetsAt: new Date(NOW - 60_000).toISOString() }]
  engine(on, [], new Map([['rateLimits', past]]))

  await $.session.start(START)

  expect(await limitsLine($)).toBeUndefined()
})
