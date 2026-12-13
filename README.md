# claude-code-statusline

A Claude Code plugin that pins a status line under the prompt. It shows:

- The directory, the git worktree and the branch.
- The lines added and removed this session.
- The model, the effort level, the context window use and the session cost.
- The 5-hour and 7-day rate-limit use, with the time until each resets.
- The pace for each rate-limit window. A deficit is how long to stay idle to get back on pace. A surplus is how much slack you have before the reset.

```text
📁 ~/projects/my-app → 🌳 fix-login → 🌿 fix/login-redirect +12 -3
🤖 Opus 5.5 - high | 🧠 42% | ⏳ 5h 80% (2h0m) - 7d 40% (3d5h) | 💰 $1.23
⚖️ 5h ⚠️ deficit 1h0m | 7d ✅ surplus 23h
```

The line refreshes after each model request and tool call, and every 30 seconds.

## Install

At the prompt of a Claude Code terminal session:

```text
/plugin install statusline --marketplace desyncdotdev/claude-code-statusline
```

The plugin draws its own line. If you also have a `statusLine` command in `~/.claude/settings.json`, remove it to see only one.

## Develop

[mise](https://mise.jdx.dev) installs the `claude` version that CI uses, as pinned in [`mise.toml`](mise.toml) and checked against [`mise.lock`](mise.lock).

```sh
mise install
mise run validate   # validate the marketplace and the plugin
mise run test       # run the plugin's tests
claude --plugin-dir .
```

Every change goes through a squash-merged PR, and the PR title becomes the commit message. Commits and PR titles follow [Conventional Commits](https://www.conventionalcommits.org/). After cloning, run `git config core.hooksPath .githooks` to have the `commit-msg` hook check each message.

## CI

The [`ci`](.github/workflows/ci.yaml) workflow runs `mise run validate` and `mise run test` on every PR and push to `main`. On `main`, it then runs release-please.

## Releases

[release-please](https://github.com/googleapis/release-please) reads the commits on `main` and opens a release PR. Merging that PR raises the version, writes the changelog and tags the release. [AGENTS.md](AGENTS.md) has the details.

## Dependency updates

[Renovate](https://docs.renovatebot.com) keeps the dependencies up to date with the org-wide preset in [`desyncdotdev/shared`](https://github.com/desyncdotdev/shared), as set in [`.github/renovate.json`](.github/renovate.json). Claude Code updates skip the 7-day wait and merge on their own once the checks pass. The other tools in `mise.toml` go in one PR together. CI uses the newest mise release that is at least 24 hours old, the mise-action default, so there is no mise version to update.
