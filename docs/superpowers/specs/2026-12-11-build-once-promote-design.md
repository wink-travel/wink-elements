# Build once, promote: design

Status: draft, awaiting approval (2026-12-11)

## Intent

Today `WS-EL` builds every merge and `WP-EL` rebuilds the release tag, so what reaches npm `latest` is not
what was tried as `next`. Do what `supplier-gateway` does (its ADR 0015): build each `master` commit once,
publish it to Staging automatically, and let a person promote that same Bamboo release to Production.

## Goals

- One build per `master` commit. Production compiles nothing.
- One plan, `IN-EL`, in Bamboo project `IN` (Integrations), and one deployment project, "Elements Delivery",
  with `Staging` (on every successful build) and `Production` (manual, no trigger).
- A Production deploy records the release: git tag, GitHub release, changelog pull request.

Non-goals: changing the library, GitHub Actions, or the lint and coverage gaps the current plans skip.

Anti-goals: anything reaching `latest` without a person deploying it; `latest` moving backwards by accident.

## Constraints

- npm versions are inside the package and can never be reused.
- `master` and release tags are protected by rulesets; only an organisation admin may create release tags.
- A Bamboo deployment runs the files bundled in its release, not those on `master`.

## Approaches

1. **One build, two packages (chosen).** Compile once, pack as `X.Y.Z-rc.N` and as `X.Y.Z`. Version numbers
   stay clean; the two packages differ only in the version.
2. **One package, move the tag.** Publish `X.Y.Z` as `next`, promote with `npm dist-tag`. Byte-identical,
   but every merge uses up a version and unpromoted versions look like releases.

## Build (`IN-EL`)

Polls `master`; fails on any other branch. Checkout, `npm ci`, typecheck, test, build (once), then:

- `X.Y.Z` = the next version from the conventional commits since the latest release tag, counted from the
  **tag**, not `package.json` (the changelog pull request may not be merged yet).
- Pack `X.Y.Z-rc.<build number>` and `X.Y.Z` from the same `dist/`.
- Fail unless the two packages are identical apart from the `version` field.
- With no releasable commit since the last tag, pack only the candidate (patch bump, as today).
- Share one artifact: a tarball holding both packages, the commit sha, the version and the deploy scripts.

## Deploy

| | Staging | Production |
| --- | --- | --- |
| Publishes | the candidate, tag `next` | `X.Y.Z`, tag `latest` |
| Version already on npm, same contents | succeeds, publishes nothing | points `latest` at it, then records (retry and rollback) |
| Version already on npm, different contents | fails | fails: build again after the last release was recorded |
| New version lower than any published release | n/a | fails |
| No `X.Y.Z` package in the release | n/a | fails: nothing to release |

Rollback is deploying an earlier release to `Production`: it only moves `latest`. It reaches releases made by
this deployment, not 1.0.4 or older.

## Recording the release

As in `supplier-gateway`: after publishing, a bundled `recordRelease.bash` clones `master` and runs its
`release.bash --commit <sha> --version <X.Y.Z> --yes`. `release.bash` no longer publishes anything. It tags
that commit `X.Y.Z`, creates the GitHub release and opens a pull request with `package.json` and
`CHANGELOG.md`. Running it again creates only what is missing (the GitHub release, the pull request), or nothing.
A person can run it by hand, with `--dry-run` first. If recording fails, the deployment is marked failed but
the package is already published: fix and redeploy.

Consequence: once `X.Y.Z` is released, builds made before its tag also carry `X.Y.Z` and cannot be promoted.
Merge something, or run the plan again, to get a promotable build.

## Setup and cutover (by a person, in this order)

1. Disable `WS-EL` and `WP-EL`. **`WP-EL` publishes on any new release tag**, so it must be off before the
   first promotion.
2. Create Bamboo project `IN` (Integrations).
3. Merge, then scan the specs.
4. Set `NPM_TOKEN` on "Elements Delivery". Check `GITHUB_PRIVATE_ACCESS_KEY_SECRET` can write contents and
   pull requests on this repository and belongs to an organisation admin. Check `gh` is on the agent.
5. After the first promotion, delete the old plans and deployment projects in the UI.

## Also changes

`bamboo-specs/README.md`, `CLAUDE.md` (git workflow section) and `README.md` if it describes releasing.
Permissions follow `supplier-gateway` (no anonymous view); failure emails keep today's two recipients.

## Left to the builder

Script layout and names. Decision logic goes in `scripts/*.mjs` with Vitest tests; shell scripts stay thin.
