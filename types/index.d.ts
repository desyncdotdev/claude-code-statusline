export type SessionTally = {
  added: number
  removed: number
  effort: string | null
}

// Why the last request that missed the prompt cache missed, in the engine's
// words (`model_changed`, `ttl_expired_1h`, ...).
export type CacheMiss = { causes: string[] }

export type Tone =
  | 'label'
  | 'place'
  | 'worktree'
  | 'branch'
  | 'model'
  | 'muted'
  | 'faint'
  | 'added'
  | 'removed'
  | 'good'
  | 'warn'
  | 'bad'

export type Segment = { text: string; tone?: Tone }

export type Row = Segment[]

declare module 'claude-code' {
  interface PluginState {
    statusline: { session: SessionTally; rows: Row[] | null; miss: CacheMiss | null }
  }
}
