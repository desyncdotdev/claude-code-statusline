import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { test } from 'node:test'

const ROOT = join(import.meta.dirname, '../..')
const URI = 'ui://statusline/footer'
const HOUR = 3600
const inSeconds = (seconds: number) => Math.trunc(Date.now() / 1000) + seconds + 30

function ask(...requests: object[]) {
  const input = requests.map(request => `${JSON.stringify({ jsonrpc: '2.0', ...request })}\n`).join('')
  const { stdout } = spawnSync(process.execPath, ['./adapters/codex.ts'], { cwd: ROOT, input, encoding: 'utf8' })

  return stdout.trimEnd().split('\n').map(line => JSON.parse(line))
}

const plain = (node: any): string => (typeof node === 'string' ? node : node.children.map(plain).join(''))

const STATE = {
  account: {
    rate_limits: [
      {
        limit_id: 'codex',
        primary_limit: { used_percent: 80, window_minutes: 300, resets_at: inSeconds(2 * HOUR) },
        secondary_limit: { used_percent: 40, window_minutes: 10_080, resets_at: inSeconds(77 * HOUR) },
      },
    ],
  },
  thread: {
    model: { display_name: 'GPT-5.5', reasoning_level: 'high' },
    workspace: { cwd: '/' },
    usage: { context: { used_percentage: 41.6 }, cost: { total_cost_usd: 1.234 } },
  },
}

const read = (state?: object) => ({
  id: 1,
  method: 'resources/read',
  params: { uri: URI, _meta: state && { 'com.openai/codex-statusline-state': state } },
})

test('the server offers one status line and does not answer notifications', () => {
  const replies = ask(
    { id: 1, method: 'initialize', params: {} },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
  )

  assert.deepEqual(replies.map(reply => reply.id), [1, 2])
  assert.deepEqual(replies[1].result.tools[0]._meta['openai/ui'].entrypoints, [{ type: 'statusline', resourceUri: URI }])
})

test('a session shows as the shared rows', () => {
  const [reply] = ask(read(STATE))
  const tree = JSON.parse(reply.result.contents[0].text)

  assert.deepEqual(tree.children.map(plain), [
    'where /',
    'model ✻ GPT-5.5 high   context 42%   cost $1.23',
    'limit 5h 80% · resets 2h0m · ▲ deficit 1h0m   7d 40% · resets 3d5h · ✓ surplus 23h',
  ])
})

test('a plan with one 30-day limit shows that limit', () => {
  const monthly = { used_percent: 1, window_minutes: 43_200, resets_at: inSeconds(366 * HOUR) }
  const rate_limits = [{ limit_id: 'codex', primary_limit: monthly, secondary_limit: null }]
  const [reply] = ask(read({ ...STATE, account: { rate_limits } }))
  const tree = JSON.parse(reply.result.contents[0].text)

  assert.equal(plain(tree.children[2]), 'limit 30d 1% · resets 15d6h · ✓ surplus 14d10h')
})

test('a window without a length or a reset time, or past its reset, is left out', () => {
  const window = { used_percent: 1, window_minutes: 300, resets_at: inSeconds(HOUR) }
  for (const broken of [{ window_minutes: null }, { resets_at: null }, { resets_at: inSeconds(-HOUR) }]) {
    const rate_limits = [{ limit_id: 'codex', primary_limit: { ...window, ...broken }, secondary_limit: null }]
    const [reply] = ask(read({ ...STATE, account: { rate_limits } }))

    assert.equal(JSON.parse(reply.result.contents[0].text).children.length, 2)
  }
})

test('without rate limits or a cost those parts are left out', () => {
  const { model, workspace } = STATE.thread
  const [reply] = ask(read({ account: { rate_limits: [] }, thread: { model, workspace, usage: { context: {} } } }))
  const tree = JSON.parse(reply.result.contents[0].text)

  assert.deepEqual(tree.children.map(plain), ['where /', 'model ✻ GPT-5.5 high   context 0%'])
})

test('a read without a session clears the footer', () => {
  const [reply] = ask(read())

  assert.equal(reply.result.contents[0].text, 'null')
})

test('an unknown method or resource is an error and the server keeps going', () => {
  const replies = ask({ id: 1, method: 'nope' }, { id: 2, method: 'resources/read', params: { uri: 'x' } }, read(STATE))

  assert.deepEqual(replies.map(reply => reply.error?.code), [-32601, -32602, undefined])
})
