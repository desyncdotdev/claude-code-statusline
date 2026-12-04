# claude-code-statusline

This repository is a single Claude Code plugin, `statusline`, and its own marketplace.
The plugin lives at the root: `.claude-plugin/plugin.json`, `hooks/` and `types/`.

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
Merging that PR sets `version` in `.claude-plugin/plugin.json`, writes `CHANGELOG.md` and tags the release `vX.Y.Z`.
Never edit `version`, `CHANGELOG.md` or `.release-please-manifest.json` by hand.

For the job to open PRs, the repository setting "Allow GitHub Actions to create and approve pull requests" must be on.

## Pull requests

`main` is protected by a ruleset: every change goes through a PR, and PRs are squash-merged only.
The PR title becomes the commit message on `main`, so it must be a Conventional Commit too.
The `validate and test` job of the `ci` workflow (`.github/workflows/ci.yaml`) runs on each PR and push to `main`. The ruleset requires it to pass before a PR can merge, and auto-merge is on, so `gh pr merge --auto --squash` merges a PR once it passes.
Run the same checks locally with `mise run validate` and `mise run test`. mise installs the `claude` version pinned in `mise.toml`; update `mise.lock` with `mise lock` when you change it.

release-please opens its release PR with `GITHUB_TOKEN`, and GitHub starts no workflows for that, so the required check never runs on it.
Close and reopen the release PR to run the check, then merge it.
