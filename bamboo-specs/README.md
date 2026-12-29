# Bamboo Specs

Build once, promote: plan `IN-EL` (project `IN`, Integrations) builds each `master` commit once, and the
"Elements Delivery" deployment publishes that same build to npmjs.com as `next` and later as `latest`. Same
approach as `supplier-gateway`; the design is in
[docs/superpowers/specs](../docs/superpowers/specs/2026-12-11-build-once-promote-design.md).

[`bamboo.yml`](./bamboo.yml) is the only spec file: Bamboo reads a root `bamboo.yml` in `bamboo-specs/`. It
holds six YAML documents: the plan, its permissions, the deployment, its permissions, and the pull request plan and
its permissions.

## Flow

1. A merge to `master` starts `IN-EL` (polling): typecheck, lint, tests with coverage, one `npm run build`, then
   `scripts/pack.mjs` packs that `dist/` as `X.Y.Z-rc.<build number>` and as `X.Y.Z`, and fails unless the two
   differ only in the version. `X.Y.Z` counts from the latest release tag.
2. `Staging` deploys automatically: the candidate goes to npm as `next`
   (`npm i @wink-travel/elements@next`).
3. To release, deploy that same Bamboo release to `Production` by hand: `X.Y.Z` goes to npm as `latest`.
4. The same task then records it: `recordRelease.bash` clones `master` and runs `release.bash`, which tags the
   commit, creates the GitHub release and opens the changelog pull request. **Merge that pull request.**

What `Production` does with a release:

| The release | Result |
| --- | --- |
| `X.Y.Z` not on npm, higher than `latest` | published as `latest`, recorded |
| `X.Y.Z` already published by this build | `latest` points at it (retry, rollback) |
| `X.Y.Z` already published by another build | fails |
| `X.Y.Z` not on npm and lower than any published release | fails |
| No releasable commit since the last release | fails: nothing to release |

- **Rollback:** deploy an earlier release to `Production`. It only moves `latest`. It cannot reach 1.0.4 or
  older, which this deployment did not make.
- **Older builds:** once `X.Y.Z` is released, other builds made before its tag also carry `X.Y.Z` and cannot be
  promoted. Merge something, or run the plan again, to get a promotable build.
- **If recording fails**, the deployment is marked failed but **the package is already published**. Fix the
  cause and deploy the same release again, or run `./release.bash --commit <sha> --version <X.Y.Z>`; either
  creates only what is missing. Redeploy only if no newer release has been promoted since, or `latest` moves
  back.
- A deployment runs the scripts bundled in its release, so a fix to `publish.mjs` reaches only later builds.
  `release.bash` is the exception: it always comes from `master`.
- Candidates are public and permanent: an npm version cannot be reused.

## Pull requests

Plan `IN-ELPR` tests a pull request that is ready for review, in a container. See
[`ci/pull-request`](../ci/pull-request/README.md).

## Secrets and agent

| Needed | Where |
| --- | --- |
| `NPM_TOKEN_SECRET` | variable on "Elements Delivery" (publish scope for `@wink-travel/elements`) |
| `GITHUB_PRIVATE_ACCESS_KEY_SECRET` | contents and pull requests write on this repository, owned by an organisation admin (only admins may create release tags) |
| `node`, `npm`, `git`, `gh` | on every agent: no job or environment names a requirement |

Secrets are read from the environment (`$bamboo_NAME`), never inline: Bamboo prints `${bamboo.X}`
substitutions in the build log. If a publish fails with `401` / `EINVALIDNPMTOKEN`, the npm token is expired
or revoked: create a new granular token, update the variable and redeploy.

## Cutover (by a person, in this order)

1. Disable `WS-EL` and `WP-EL`. **`WP-EL` publishes on any new release tag**, so it must be off before the
   first promotion.
2. Create Bamboo project `IN` (Integrations), and allow the `wink-elements` linked repository to publish
   specs into it.
3. Merge, then scan the specs.
4. Set `NPM_TOKEN_SECRET` on "Elements Delivery". Check `GITHUB_PRIVATE_ACCESS_KEY_SECRET` can write contents and
   pull requests on this repository and belongs to an organisation admin. Check `gh` is on the agent.
5. After the first promotion, delete the old plans and deployment projects in the UI.

The first `IN-EL` build starts its build number at 1. Candidates `1.0.5-rc.N` could collide with ones
`WS-EL` already published: check `npm view @wink-travel/elements versions`, and if so, set the plan's next
build number above them.

## Scanning

A commit does not trigger a scan: scan by hand after every merge that touches `bamboo.yml`. Validate it first
under **Specs** in Bamboo. A local parse check:
`ruby -ryaml -e 'YAML.load_stream(File.read("bamboo-specs/bamboo.yml"))'`.
