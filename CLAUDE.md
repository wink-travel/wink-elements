# wink-elements

`@wink-travel/elements`: a TypeScript wrapper that loads the Wink CDN bundle and types the custom
elements. Source in `src/`, tests alongside as `*.test.ts` (Vitest + jsdom, coverage ≥ 80%).

## Git Workflow

Trunk-based development: `master` is the only long-lived branch.

- **Pull requests**: always target `master`. Never commit or push directly to it.
- **Commits**: Conventional Commits, lowercase subject (commitlint runs in a Husky hook). The type
  decides the release version: `feat` minor, `fix`/`perf`/`revert` patch, `!` or `BREAKING CHANGE:` major.
- **Release**: build once, promote. Plan `IN-EL` builds every merge to `master` once; releasing is
  deploying that Bamboo release to `Production` of "Elements Delivery" by hand. That publishes to npm as
  `latest`, then tags the commit, creates the GitHub release and opens a changelog pull request. See
  [bamboo-specs/README.md](./bamboo-specs/README.md).
- **Release candidates**: every merge to `master` publishes `X.Y.Z-rc.N` to npm as `next` (no git tag).
  `latest` only moves on a `Production` deployment.
- **Hotfixes**: fix forward on `master` and promote the new build.
- **IMPORTANT**: never push a bare-semver tag (`MAJOR.MINOR.PATCH`) by hand: versions are counted from these
  tags. `./release.bash` only records a release that is already on npm.
- **Claude settings**: commit `.claude/` settings files as part of PRs, except `settings.local.json`.

## Verifying a change

`npm run typecheck && npm run lint && npm run test:coverage && npm run build`
