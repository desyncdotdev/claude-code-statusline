# claude-code-statusline

## Commits

Every commit message starts with a [Conventional Commits](https://www.conventionalcommits.org/) line:
`<type>(<optional scope>): <description>`, for example `feat(statusline): show the effort level`.
The types are `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style` and `test`.
Use the plugin's folder name as the scope, such as `statusline`.

The `commit-msg` hook in `.githooks/` rejects any other first line. Turn it on once after cloning:

```sh
git config core.hooksPath .githooks
```

## Releases

[release-please](https://github.com/googleapis/release-please) sets each plugin's version from the commits on `main` that change its folder:
`fix` raises the patch number, `feat` the minor number, and `!` or `BREAKING CHANGE` the major number.
After each push to `main`, the Release workflow opens or updates a release PR for each plugin with unreleased changes.
Merging that PR sets `version` in the plugin's `plugin.json`, writes its `CHANGELOG.md` and tags the release `<plugin>-vX.Y.Z`.
Never edit `version`, `CHANGELOG.md` or `.release-please-manifest.json` by hand.

For the workflow to open PRs, the repository setting "Allow GitHub Actions to create and approve pull requests" must be on.
