# Contributing

Issues and pull requests are welcome. A pull request needs a passing CI run and the maintainer's review before it is merged.

## Develop

You need Node 20 and npm. The Copilot SDK is not a dependency: Copilot supplies it to the extension at run time, and `types/copilot-sdk.d.ts` holds the part the code uses.

```sh
npm ci --prefix copilot
npm run check --prefix copilot    # tsc, oxlint, vitest and scripts/check_rules.py
npm run build --prefix copilot    # bundles copilot/src/ into copilot/extensions/aside/
```

The bundle in `copilot/extensions/aside/` is committed, because it is what a user installs. CI rebuilds it and fails when it differs from the one in the pull request, so run `npm run build --prefix copilot` before you commit a change to `copilot/src/`.

The tests run over a fake Copilot session (`tests/world.ts`) and need no account or network. The one thing they cannot show is how a real Copilot CLI behaves, so try a change by hand too:

```sh
npm run build --prefix copilot
mkdir -p /tmp/aside-try
copilot/scripts/install.sh --project /tmp/aside-try
cd /tmp/aside-try && ASIDE_HOME=/tmp/aside-try-home copilot --experimental
```

Copilot loads an extension once per session: after a new build, `/clear` in that session or start a new one. `ASIDE_HOME` keeps your real queue out of the experiment. Copilot asks whether it may trust a new folder the first time, and then whether `project:aside` may run: answer yes to both.

For the Python script, run `uvx ruff@0.17.1 check copilot/scripts` and `uvx mypy@2.4.0 --strict copilot/scripts/check_rules.py` from the repository root.

## Code

How the code is laid out, written, tested and released, with a checklist for reviews: [docs/guidelines.md](docs/guidelines.md).

## Release

Commit messages and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `docs:` and so on. CI checks both.

Note what changes for users under `## Unreleased` at the top of `CHANGELOG.md`. The version is the git tag: Commitizen works it out from the commits since the last tag (`fix:`, `refactor:` and `perf:` bump the patch version, `feat:` and breaking changes the minor one, and `docs:`, `test:` or `ci:` alone release nothing). CI fails a pull request that releases without a note under `Unreleased`.

The Copilot extension ships in the same release as the Claude Code plugin. The root `CHANGELOG.md`, `.claude-plugin/plugin.json`, and release workflow are authoritative; there is no separate Copilot version or release process. See the repository's [CONTRIBUTING.md](../CONTRIBUTING.md) for release steps.
