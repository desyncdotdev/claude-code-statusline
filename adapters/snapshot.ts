import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'

import type { RateWindow } from '../hooks/line.ts'
import { gitCommand, parsePlace, type Place } from '../hooks/place.ts'

export function locate(cwd: string): Place {
  const [git = 'git', ...args] = gitCommand(cwd)
  let stdout: string | undefined
  try {
    stdout = execFileSync(git, args, { encoding: 'utf8', timeout: 1000, stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    stdout = undefined
  }

  return parsePlace(stdout, cwd, homedir())
}

// A window past its reset does not say how much is used, so it is left out.
export function currentWindow(percentUsed: number, resetsAt: number, now: number): RateWindow | undefined {
  return resetsAt > now ? { percentUsed, resetsAt } : undefined
}
