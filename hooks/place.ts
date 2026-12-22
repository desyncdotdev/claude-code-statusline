export type Place = { dir: string; worktree?: string; branch?: string }

export const gitCommand = (cwd: string): string[] => [
  'git',
  '-C',
  cwd,
  'rev-parse',
  '--path-format=absolute',
  '--git-dir',
  '--git-common-dir',
  '--show-toplevel',
  '--show-prefix',
  '--abbrev-ref',
  'HEAD',
]

function tildify(path: string, home: string | undefined): string {
  return home && (path === home || path.startsWith(`${home}/`)) ? `~${path.slice(home.length)}` : path
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function dirname(path: string): string {
  return path.slice(0, path.lastIndexOf('/'))
}

// Reads what `gitCommand` printed, or undefined when it failed. In a linked
// worktree the worktree gets its own segment, so the directory segment shows
// the main checkout instead of the worktree path.
export function parsePlace(stdout: string | undefined, cwd: string, home: string | undefined): Place {
  if (stdout === undefined) return { dir: tildify(cwd, home) }

  const [gitDir, commonDir, toplevel, prefix, branch] = stdout.replace(/\n$/, '').split('\n')
  if (!gitDir || !commonDir || !toplevel) return { dir: tildify(cwd, home), branch }

  const isLinked = gitDir !== commonDir
  const dir = isLinked ? `${dirname(commonDir)}${prefix ? `/${prefix.replace(/\/$/, '')}` : ''}` : cwd

  return {
    dir: tildify(dir, home),
    worktree: isLinked ? basename(toplevel) : undefined,
    branch,
  }
}
