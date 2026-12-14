export type SessionTally = {
  added: number
  removed: number
  effort: string | null
}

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
    statusline: { session: SessionTally; rows: Row[] | null }
  }
}
