import { expect, test } from 'claude-code/testing'

const HINT = {
  plugin: 'statusline',
  component: 'PromptHint',
  props: { isDraft: false, isWorking: false, hint: '? for shortcuts' },
} as const

test('the hint row draws the status rows above the engine hint', async ($, on) => {
  on('state.get', (_, e) =>
    e.key === 'rows'
      ? { value: { value: [[{ text: '📁 ~ ' }, { text: '+3', tone: 'added' }]], version: 1 } }
      : { value: { value: undefined, version: 0 } },
  )
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>? for shortcuts</Text>
  })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...HINT, surface })

    expect((await ui.find({ type: 'Text', text: /📁 ~ \+3/ }))?.text).toBe('📁 ~ +3')
    expect(await ui.find({ type: 'Text', text: /for shortcuts/ })).toBeDefined()
    await ui.unmount()
  }
})

test('before the first refresh the engine hint is left alone', async ($, on) => {
  on('state.get', () => ({ value: { value: undefined, version: 0 } }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>? for shortcuts</Text>
  })

  const ui = await $.ui.mount({ ...HINT, surface: 'terminal' })

  expect(await ui.find({ type: 'Text', text: /📁/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /for shortcuts/ })).toBeDefined()
  await ui.unmount()
})
