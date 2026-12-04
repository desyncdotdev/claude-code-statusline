# statusline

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

From the repository root:

```sh
claude plugin validate --strict .
claude plugin test statusline
claude --plugin-dir statusline
```
