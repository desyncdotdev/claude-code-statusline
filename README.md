# claude-code-statusline

A Claude Code plugin that pins a status line under the prompt: the directory, the git branch, the lines changed, the model, the context use, the rate-limit pace and the session cost. See [statusline/README.md](statusline/README.md).

The repository is also the plugin's marketplace. To install, enter this at the prompt of a Claude Code terminal session:

```text
/plugin install statusline --marketplace desyncdotdev/claude-code-statusline
```

## Commits

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). After cloning, run `git config core.hooksPath .githooks` to have the `commit-msg` hook check each message.

## Releases

[release-please](https://github.com/googleapis/release-please) reads the commits on `main` and opens a release PR. Merging that PR raises the version, writes the changelog and tags the release. [AGENTS.md](AGENTS.md) has the details.
