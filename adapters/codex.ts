// The status line provider for the Codex CLI: an MCP server over stdio. Codex
// reads the footer resource about once a second, with the session in `_meta`,
// and draws the UI tree it returns:
// https://github.com/openai/codex/tree/main/codex-rs/skills/src/assets/samples/create-statusline
import { createInterface } from 'node:readline'

import manifest from '../.codex-plugin/plugin.json' with { type: 'json' }
import { type RateWindow, render } from '../hooks/line.ts'
import type { Row, Segment, Tone } from '../types/index.d.ts'
import { currentWindow, locate } from './snapshot.ts'

type Limit = { used_percent: number; window_minutes: number | null; resets_at: number | null }

type State = {
  account: { rate_limits: { limit_id: string; primary_limit: Limit | null; secondary_limit: Limit | null }[] }
  thread: {
    model: { display_name: string; reasoning_level?: string }
    workspace: { cwd: string }
    usage: { context: { used_percentage?: number }; cost?: { total_cost_usd?: number } }
  }
}

type Request = { id?: string | number; method: string; params?: Record<string, any> }

const URI = 'ui://statusline/footer'
const FIVE_HOURS = 300
const SEVEN_DAYS = 10_080

const TOOL = {
  name: 'statusline',
  title: 'statusline',
  description: 'Draws the status line in the Codex footer. Not for the model to call.',
  inputSchema: { type: 'object', properties: {} },
  _meta: { 'openai/ui': { entrypoints: [{ type: 'statusline', resourceUri: URI }] } },
}

const TONE: Record<Tone, { color: string; weight?: 'bold' }> = {
  label: { color: 'status-metadata' },
  place: { color: 'status-path', weight: 'bold' },
  worktree: { color: 'yellow' },
  branch: { color: 'status-branch' },
  model: { color: 'status-model', weight: 'bold' },
  muted: { color: 'status-metadata' },
  faint: { color: 'status-metadata' },
  added: { color: 'green' },
  removed: { color: 'red' },
  good: { color: 'green' },
  warn: { color: 'yellow' },
  bad: { color: 'red' },
}

const segment = ({ text, tone }: Segment) => (tone ? { type: 'text', props: TONE[tone], children: [text] } : text)

// Codex ignores `preserveWhitespace` on an element that also has `maxLines`,
// so the spaces are kept by an element of their own.
const line = (row: Row) => ({
  type: 'text',
  props: { maxLines: 1 },
  children: [{ type: 'text', props: { preserveWhitespace: true }, children: row.map(segment) }],
})

// The plan's own limits are `codex`. Some models add limits of their own.
function rateWindow({ account }: State, minutes: number, now: number): RateWindow | undefined {
  const limits = account.rate_limits.find(limit => limit.limit_id === 'codex') ?? account.rate_limits[0]
  const found = [limits?.primary_limit, limits?.secondary_limit].find(limit => limit?.window_minutes === minutes)

  return found?.resets_at ? currentWindow(found.used_percent, found.resets_at, now) : undefined
}

function draw(state: State) {
  const { model, workspace, usage } = state.thread
  const now = Date.now() / 1000

  const rows = render({
    ...locate(workspace.cwd),
    now,
    model: model.display_name,
    effort: model.reasoning_level,
    contextPercent: usage.context.used_percentage,
    fiveHour: rateWindow(state, FIVE_HOURS, now),
    sevenDay: rateWindow(state, SEVEN_DAYS, now),
    costUsd: usage.cost?.total_cost_usd,
  })

  return { type: 'col', props: { gap: 0 }, children: rows.map(line) }
}

function read(params: Request['params']) {
  if (params?.uri !== URI) throw new Error(`Unknown resource: ${params?.uri}`)

  // Without a session to show, a null tree leaves the footer empty.
  const state: State | undefined = params._meta?.['com.openai/codex-statusline-state']

  return { contents: [{ uri: URI, mimeType: 'application/json', text: JSON.stringify(state ? draw(state) : null) }] }
}

const METHODS: Record<string, (params: Request['params']) => unknown> = {
  initialize: () => ({
    protocolVersion: '2025-06-18',
    capabilities: { tools: {}, resources: {} },
    serverInfo: { name: manifest.name, version: manifest.version },
  }),
  ping: () => ({}),
  'tools/list': () => ({ tools: [TOOL] }),
  'tools/call': () => ({ content: [{ type: 'text', text: 'Choose this status line with /statusline.' }] }),
  'resources/list': () => ({ resources: [{ name: 'footer', uri: URI, mimeType: 'application/json' }] }),
  'resources/templates/list': () => ({ resourceTemplates: [] }),
  'resources/read': read,
}

function answer({ method, params }: Request) {
  const run = METHODS[method]
  if (!run) return { error: { code: -32601, message: `Unknown method: ${method}` } }

  try {
    return { result: run(params) }
  } catch (error) {
    return { error: { code: -32602, message: String(error) } }
  }
}

for await (const message of createInterface({ input: process.stdin })) {
  const request: Request = JSON.parse(message)
  // A message without an id is a notification, which gets no answer.
  if (request.id !== undefined) console.log(JSON.stringify({ jsonrpc: '2.0', id: request.id, ...answer(request) }))
}
