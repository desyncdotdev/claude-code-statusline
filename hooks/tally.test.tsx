import type { On, ProcessRunResult } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine, MockClock } from 'claude-code/testing'

const HINT = {
  plugin: 'statusline',
  component: 'PromptHint',
  surface: 'terminal',
  props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
} as const

const START = { cwd: '/work', surface: 'terminal', isInteractive: true } as const
const EDIT = { tool: 'Edit', file_path: '/work/a.ts', old_string: 'a', new_string: 'b' } as const

const EDITED = {
  filePath: '/work/a.ts',
  oldString: 'a',
  newString: 'b',
  originalFile: 'a\n',
  structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-a', '+b'] }],
  userModified: false,
  replaceAll: false,
}

const NOT_A_REPO: ProcessRunResult = {
  exitCode: 128,
  stdout: '',
  stderr: 'fatal: not a git repository',
  isStdoutTruncated: false,
  isStderrTruncated: false,
}

// Each hook stands for the engine beneath the plugin. `git` answers the
// plugin's git call, outside a repository unless a test says otherwise.
function engine(on: On, git: (clock: MockClock) => Promise<ProcessRunResult> = async () => NOT_A_REPO): MockClock {
  const clock = mock.clock(on, { now: 1_800_000_000_000 })
  mock.env(on, {})
  on('session.cwd', () => ({ value: '/work' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000, percent: 10 }, rateLimits: [] } }))
  on('process.run', async () => ({ value: await git(clock) }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>? for shortcuts</Text>
  })

  return clock
}

async function placeLine($: Engine): Promise<string | undefined> {
  const ui = await $.ui.mount(HINT)
  const text = (await ui.find({ type: 'Text', text: /^where/ }))?.text
  await ui.unmount()

  return text
}

test('a new file counts one added line per line it holds', async ($, on) => {
  engine(on)
  on('tool.call', () => ({
    result: { type: 'create', filePath: '/work/a.ts', content: 'one\ntwo\n', structuredPatch: [], originalFile: null },
  }))

  await $.session.start(START)
  await $.tool.call({ tool: 'Write', file_path: '/work/a.ts', content: 'one\ntwo\n' })

  expect(await placeLine($)).toBe('where  /work  +2 −0')
})

test('an edit held for review changes no lines', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: { ...EDITED, staged: true } }))

  await $.session.start(START)
  await $.tool.call(EDIT)

  expect(await placeLine($)).toBe('where  /work  +0 −0')
})

test('a /clear starts the line count over', async ($, on) => {
  engine(on)
  on('tool.call', () => ({ result: EDITED }))

  await $.session.start(START)
  await $.tool.call(EDIT)
  expect(await placeLine($)).toBe('where  /work  +1 −1')

  await $.session.end({ reason: 'clear', sessionId: 'one', resume: { sessionId: 'one' } } as never)

  expect(await placeLine($)).toBe('where  /work  +0 −0')
})

test('a slow refresh never draws over a newer one', async ($, on) => {
  let isFirstGitCall = true
  const clock = engine(on, async clock => {
    if (isFirstGitCall) {
      isFirstGitCall = false
      await clock.sleep(1000)
    }

    return NOT_A_REPO
  })
  on('tool.call', () => ({ result: EDITED }))

  const started = $.session.start(START)
  await clock.settle()
  const edited = $.tool.call(EDIT)
  await clock.settle()
  await clock.advance(1000)
  await Promise.all([started, edited])

  expect(await placeLine($)).toBe('where  /work  +1 −1')
})
