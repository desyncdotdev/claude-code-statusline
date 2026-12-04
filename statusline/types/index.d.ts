export type SessionTally = {
  added: number
  removed: number
  effort: string | null
}

export type Segment = { text: string; tone?: 'added' | 'removed' }

export type Row = Segment[]

declare module 'claude-code' {
  interface PluginState {
    statusline: { session: SessionTally; rows: Row[] | null }
  }
}
