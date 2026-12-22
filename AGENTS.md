# statusline

This repository is a single plugin, `statusline`, for Claude Code, the Antigravity CLI (`agy`) and the Codex CLI, and its own marketplace.
The plugin lives at the root. Each CLI reads its own manifest: `.claude-plugin/plugin.json`, `.antigravity-plugin/plugin.json` and `.codex-plugin/plugin.json`.
Codex also reads `.claude-plugin/marketplace.json`, so there is one marketplace file.
The marketplace is named `claude-code-statusline`. Keep that name: installed copies refer to the plugin as `statusline@claude-code-statusline`.
`hooks/` holds the Claude Code hooks module and the rows all three share. `adapters/` holds the agy command and the Codex MCP server, which Node runs without a build step.
The Codex MCP server is declared inside its manifest, because Claude Code would load a `.mcp.json` at the root. The empty `hooks` there keeps Codex from reading the Claude Code `hooks/hooks.json`.

## Commits

Every commit message starts with a [Conventional Commits](https://www.conventionalcommits.org/) line:
`<type>(<optional scope>): <description>`, for example `feat: show the effort level`.
The types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and `test`.

The `commit-msg` hook in `.githooks/` rejects any other first line. Turn it on once after cloning:

```sh
git config core.hooksPath .githooks
```

## Releases

[release-please](https://github.com/googleapis/release-please) sets the plugin's version from the commits on `main`:
`fix` raises the patch number, `feat` the minor number, and `!` or `BREAKING CHANGE` the major number.
After each push to `main` that passes the checks, the `release` job of the `ci` workflow opens or updates a release PR when there are unreleased changes.
Merging that PR sets `version` in the three `plugin.json` manifests, writes `CHANGELOG.md` and tags the release `vX.Y.Z`.
Never edit `version`, `CHANGELOG.md` or `.github/.release-please-manifest.json` by hand.

The job runs release-please as `desyncdotdev`, the GitHub App for bot actions in the `desyncdotdev` org, so the app opens the release PRs. Its client ID is the `BOT_CLIENT_ID` variable and its private key the `BOT_PRIVATE_KEY` secret, both set on the org.

## Pull requests

`main` is protected by a ruleset: every change goes through a PR, and PRs are squash-merged only.
The PR title becomes the commit message on `main`, so it must be a Conventional Commit too.
The `validate and test` job of the `ci` workflow (`.github/workflows/ci.yaml`) runs on each PR and push to `main`. The ruleset requires it to pass before a PR can merge, and auto-merge is on, so `gh pr merge --auto --squash` merges a PR once it passes.
Run the same checks locally with `mise run validate` and `mise run test`. mise installs the `claude` version pinned in `mise.toml`; update `mise.lock` with `mise lock` when you change it.
