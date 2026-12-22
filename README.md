# statusline

A status line under the prompt of three coding CLIs:

- [Claude Code](#claude-code)
- [Antigravity CLI (`agy`)](#antigravity-cli)
- [Codex CLI](#codex-cli)

It shows:

- The directory, the git worktree and the branch.
- The lines added and removed this session.
- The model, the effort level, the context window use and the session cost.
- The rate-limit use, with the time until each limit resets. Most plans have a 5-hour and a 7-day limit. Codex can send others, such as a 30-day one, and each shows under its own length.
- The pace for each rate-limit window. A deficit is how long to stay idle to get back on pace. A surplus is how much slack you have before the reset.
- The prompt cache: how long until it expires, and the estimated extra cost of the next request once it has.

```text
where ~/projects/my-app › ⑂ fix-login › ⎇ fix/login-redirect  +12 −3
model ✻ Opus 5.5 high   context 42%   cost $1.23
limit 5h 80% · resets 2h0m · ▲ deficit 1h0m   7d 40% · resets 3d5h · ✓ surplus 23h
cache ✓ warm · expires 52m · cold costs +$3.28
```

The lines added and removed and the `cache` row are only in Claude Code, because the other two do not report them.

The labels are grey and only the values carry colour. Claude Code and Codex use your theme's colours, and agy uses your terminal's. The context and limit percentages turn amber from 50% and red from 80%. A limit the CLI does not report is left out, and so is the `limit` row when there are none, for example without a subscription.

The `cache` row turns amber for the last sixth of the cache's lifetime, which is 10 minutes of a 1-hour cache or 50 seconds of a 5-minute one (`▲ expires 8m`), and red once it has expired (`✕ cold · next request +$3.28`). After a request that missed the cache, the row says why until your next prompt, for example `missed: model changed` or `missed: expired`. When the cache expires, the next request writes the whole context to the cache again instead of reading it from there. The extra cost is the difference between the two, at the list prices for the model in [`hooks/price.ts`](hooks/price.ts). It is an estimate, and on a subscription it is what the API would charge, not what you pay. A model missing from that table gets no cost. The row appears after the first response, once something is cached.

How often the line refreshes depends on the CLI:

- **Claude Code:** after each model request and tool call, and every 30 seconds.
- **agy:** when the agent's state changes. While agy is idle, the times stand still.
- **Codex:** about every second.

In agy, the `limit` row shows the quota that the current model uses: one for Gemini models, and one that all other models share.

Claude Code reads the rate-limit use from each session's own API responses. Your sessions share their latest reading with each other, so a session you are not using shows the use from your other sessions within 30 seconds, and a new session shows it before its first request. A window whose reset time has passed is left out until a session reads it again.

## Install

### Claude Code

At the prompt of a Claude Code terminal session:

```text
/plugin install statusline --marketplace desyncdotdev/statusline
```

The plugin draws its own line. If you also have a `statusLine` command in `~/.claude/settings.json`, remove it to see only one.

### Antigravity CLI

This needs [Node.js](https://nodejs.org) 24 or newer. In a terminal:

```sh
agy plugin install https://github.com/desyncdotdev/statusline
```

Then, at the prompt of `agy`:

```text
/statusline node ~/.gemini/config/plugins/statusline/adapters/agy.ts
```

To go back to the built-in line, run `/statusline delete`.

### Codex CLI

This needs Codex 0.178.0 or newer and [Node.js](https://nodejs.org) 24 or newer. In a terminal:

```sh
codex plugin marketplace add desyncdotdev/statusline
codex plugin add statusline@statusline
```

Then start a new conversation with `/new`, or start `codex` again. A conversation that was already open cannot find the plugin and shows "Status line unavailable". In the new one, run `/statusline`, select **Choose a status line provider** and pick `statusline`. To go back to the built-in line, select **Default status line** there.

### Update

- **Claude Code:** run `claude plugin marketplace update statusline` and `claude plugin update statusline@statusline`, then restart Claude Code. To have it update on its own, turn on auto-update for the marketplace in `/plugin`.
- **Antigravity CLI:** run the `agy plugin install` command again. Your `/statusline` setting stays.
- **Codex CLI:** it updates on its own when it starts. To update right away, run `codex plugin marketplace upgrade statusline`. Then start a new conversation.

## Develop

[mise](https://mise.jdx.dev) installs the `claude` and `node` versions that CI uses, as pinned in [`mise.toml`](mise.toml) and checked against [`mise.lock`](mise.lock).

```sh
mise install
mise run validate   # validate the marketplace and the plugin
mise run test       # run the tests of the plugin and the adapters
claude --plugin-dir .
```

[`hooks/line.ts`](hooks/line.ts) builds the rows for all three CLIs. Each CLI has its own file that collects the values and draws the rows:

- **Claude Code:** [`hooks/register.tsx`](hooks/register.tsx), a hooks module.
- **agy:** [`adapters/agy.ts`](adapters/agy.ts), a command that reads JSON from stdin and prints the rows in colour.
- **Codex:** [`adapters/codex.ts`](adapters/codex.ts), an MCP server that returns the rows as a UI tree.

Node runs the adapters without a build step, so their imports, and those of the `hooks/` files they use, need the file extension. Only type imports can go without it.

Every change goes through a squash-merged PR, and the PR title becomes the commit message. Commits and PR titles follow [Conventional Commits](https://www.conventionalcommits.org/). After cloning, run `git config core.hooksPath .githooks` to have the `commit-msg` hook check each message.

## CI

The [`ci`](.github/workflows/ci.yaml) workflow runs `mise run validate` and `mise run test` on every PR and push to `main`. On `main`, it then runs release-please.

## Releases

[release-please](https://github.com/googleapis/release-please) reads the commits on `main` and opens a release PR. Merging that PR raises the version, writes the changelog and tags the release. [AGENTS.md](AGENTS.md) has the details.

## Dependency updates

[Renovate](https://docs.renovatebot.com) keeps the dependencies up to date with the org-wide preset in [`desyncdotdev/shared`](https://github.com/desyncdotdev/shared), as set in [`.github/renovate.json`](.github/renovate.json). Claude Code updates skip the 7-day wait and merge on their own once the checks pass. The other tools in `mise.toml` go in one PR together. CI uses the newest mise release that is at least 24 hours old, the mise-action default, so there is no mise version to update.
