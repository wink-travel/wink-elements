# Build Once, Promote Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build each `master` commit once in Bamboo plan `IN-EL`, publish it to npm `next` automatically, and promote that same release to `latest` by hand.

**Architecture:** The build compiles once, packs a candidate and a release package, and shares one `delivery-bundle.tgz` with the scripts that publish and record it. Decisions are pure functions in `scripts/*-lib.mjs`; the CLIs and shell scripts around them only do I/O. `release.bash` records a published release and publishes nothing.

**Tech Stack:** Node (ESM `.mjs`, no new dependencies), Vitest, bash, Bamboo YAML Specs v2.

**Spec:** `docs/superpowers/specs/2026-12-11-build-once-promote-design.md`

## Global Constraints

- Plan `IN-EL` (project `IN`, Integrations; plan key `EL`, name `Elements`); deployment project `Elements Delivery`; environments `Staging` (`build-success`) and `Production` (no `triggers` key).
- Package `@wink-travel/elements`. Candidate `X.Y.Z-rc.<build number>` publishes with tag `next`; release `X.Y.Z` with tag `latest`.
- `X.Y.Z` counts from the latest release **tag**, never from `package.json`.
- `NPM_TOKEN` is read as `$bamboo_NPM_TOKEN` and GitHub's as `$bamboo_GITHUB_PRIVATE_ACCESS_KEY_SECRET`; never `${bamboo.X}` for a secret.
- No new npm dependencies. No changes to `src/` or `.github/workflows`.
- Failure emails: `ankush@unicornh.com`, `bjorn+bamboo@wink.travel`. No `anonymous` permissions.
- Work on branch `feat/build-once-promote`. Conventional Commits with type `build`, `test` or `docs` (nothing in the library changes, so nothing should bump the version). End commit messages with the session's attribution trailer.
- Do not push, open a PR, or change anything in Bamboo, npm or GitHub: tests stub them.
- `npm run lint` and `npm run test:coverage` fail on `master` today; do not fix them here.

## Review Focus

- The npm registry cannot be read (network, 401): the deploy fails and publishes nothing, never treating it as "not published" (Task 3).
- Only `v`-prefixed tags exist besides new ones (`v1.0.3`): versions still count correctly (Task 1).
- Versions compare numerically: `1.0.9` is lower than `1.0.10` (Task 3).
- `release.bash` is given a commit that is not on `origin/master`: it refuses and creates no tag (Task 4).
- Recording fails after publishing and Production is redeployed: no second publish, the recording is retried (Tasks 3, 4).

## Bundle contract (used by Tasks 2 to 5)

`delivery-bundle.tgz` holds, flat:

| File | Content |
| --- | --- |
| `manifest.json` | `{ "name": string, "sha": 40-hex, "rcVersion": string, "version": string \| null }` |
| `rc.tgz` | the candidate package |
| `release.tgz` | the release package; absent when `version` is `null` |
| `publish.mjs`, `publish-lib.mjs`, `recordRelease.bash` | deploy scripts |

---

### Task 1: Versions from the release tag

**Files:**
- Modify: `scripts/release-lib.mjs`, `scripts/release-cli.mjs`
- Test: `scripts/release-lib.test.mjs`

**Interfaces:**
- Produces: `buildVersions(latestTag: string, commits, buildNumber: string): { rcVersion: string, version: string | null }`; CLI `changelog <version> <previousTag> <repoUrl> [head=HEAD]`.
- Removes: `rcVersion` and the CLI commands `rc-version` and `next-version`.

- [ ] **Step 1: Replace the `rcVersion` tests with**

```js
describe('buildVersions', () => {
  it('counts from the tag and uses the bump of the commits', () => {
    expect(buildVersions('1.0.4', [commit('feat: a')], '12')).toEqual({ rcVersion: '1.1.0-rc.12', version: '1.1.0' });
  });
  it('accepts a v-prefixed tag', () => {
    expect(buildVersions('v1.0.3', [commit('fix: a')], '2').version).toBe('1.0.4');
  });
  it('has a patch candidate and no release when nothing is releasable', () => {
    expect(buildVersions('1.0.4', [commit('docs: a')], '7')).toEqual({ rcVersion: '1.0.5-rc.7', version: null });
  });
  it('requires a release tag', () => {
    expect(() => buildVersions('', [], '1')).toThrow(/semver/);
  });
  it('requires a numeric build number', () => {
    expect(() => buildVersions('1.0.4', [], 'x')).toThrow(/build number/);
  });
});
```

- [ ] **Step 2:** Run `npx vitest run scripts/release-lib.test.mjs`. Expected: FAIL, `buildVersions` is not a function.
- [ ] **Step 3:** Implement `buildVersions` in `release-lib.mjs` (replacing `rcVersion`). In `release-cli.mjs` keep only `changelog`, add the optional `head` (range `previousTag..head`, or `head` alone), export `commitsSince(tag, head = 'HEAD')` from a new `scripts/git-commits.mjs`, and fix the header and usage text.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit: `build: count versions from the latest release tag`.

### Task 2: Pack once, twice named

**Files:**
- Create: `scripts/package-compare.mjs`, `scripts/pack.mjs`
- Test: `scripts/package-compare.test.mjs`

**Interfaces:**
- Consumes: `buildVersions`, `latestReleaseTag`, `commitsSince`.
- Produces: `packageDifferences(rcDir: string, releaseDir: string): string[]` (relative paths that differ; for `package.json` the `version` field is ignored); CLI `node scripts/pack.mjs <buildNumber>` writing `target/delivery/delivery-bundle.tgz` per the bundle contract.

- [ ] **Step 1: Write the failing tests** (`// @vitest-environment node`; build two directories under `mkdtemp`)

```js
it('ignores a different version', () => expect(packageDifferences(a, b)).toEqual([]));
it('reports a changed file', () => expect(packageDifferences(a, changedDist)).toEqual(['dist/index.js']));
it('reports a file present on one side only', () => expect(packageDifferences(a, extraFile)).toEqual(['dist/extra.js']));
it('reports any other package.json change', () => expect(packageDifferences(a, otherMain)).toEqual(['package.json']));
```

- [ ] **Step 2:** Run `npx vitest run scripts/package-compare.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `packageDifferences`, then `pack.mjs`: for each version run `npm version <v> --no-git-tag-version` and `npm pack --ignore-scripts`, restore `package.json` and `package-lock.json` afterwards (also on failure), unpack both and exit 1 listing any differences. With `version: null` pack only `rc.tgz`. `sha` is `git rev-parse HEAD`. Copy the three deploy scripts into the bundle (created in Tasks 3 and 5, so this step's end-to-end check runs in Task 5).
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `build: pack the candidate and the release from one build`.

### Task 3: Publish decisions

**Files:**
- Create: `scripts/publish-lib.mjs`, `scripts/publish.mjs`
- Test: `scripts/publish-lib.test.mjs`, `scripts/publish.test.mjs`

**Interfaces:**
- Produces: `decidePublish({ environment: 'staging' | 'production', version: string | null, integrity: string | null, published: { integrity: string | null, latest: string } }): { action: 'publish' | 'skip' | 'retag' | 'fail', reason: string }`, where `published.integrity` is the registry's for `version`, `null` when that version does not exist. CLI `node publish.mjs staging|production`, run in the unpacked bundle.

- [ ] **Step 1: Write the failing tests** for the spec's table

| environment | version | registry | action |
| --- | --- | --- | --- |
| staging | `1.1.0-rc.7` | absent | `publish` |
| staging | `1.1.0-rc.7` | same integrity | `skip` |
| staging | `1.1.0-rc.7` | other integrity | `fail` |
| production | `1.1.0` | absent, latest `1.0.4` | `publish` |
| production | `1.0.10` | absent, latest `1.0.9` | `publish` |
| production | `1.0.9` | absent, latest `1.0.10` | `fail` |
| production | `1.0.5` | same integrity, latest `1.1.0` | `retag` |
| production | `1.1.0` | other integrity | `fail`, reason matches `/build again/` |
| production | `null` | any | `fail`, reason matches `/nothing to release/` |

In `publish.test.mjs` (node environment), put a stub `npm` first on `PATH` that logs its arguments, and assert:
- `view` exits 1: the CLI exits non-zero and the log has no `publish` and no `dist-tag`.
- production, new version: the log has `publish ./release.tgz --access public --tag latest`.
- production, same integrity: the log has `dist-tag add @wink-travel/elements@1.0.5 latest` and no `publish`.
- staging: the log has `publish ./rc.tgz --access public --tag next`.

- [ ] **Step 2:** Run `npx vitest run scripts/publish`. Expected: FAIL, modules not found.
- [ ] **Step 3:** Implement. The CLI reads `manifest.json`, computes `sha512-<base64>` of the tarball, reads `npm view <name> versions dist-tags --json`, and only if the version is listed `npm view <name>@<version> dist.integrity`. Both files import nothing outside Node and each other (the bundle has no `node_modules`).
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `build: decide what each deployment publishes`.

### Task 4: `release.bash` records, it does not publish

**Files:**
- Rewrite: `release.bash`
- Test: `scripts/release.test.mjs`

**Interfaces:**
- Consumes: `release-cli.mjs changelog <version> <previousTag> <repoUrl> <head>`.
- Produces: `./release.bash --commit <sha> --version <X.Y.Z> [--dry-run] [--yes]`; exit 0 on success or already recorded, 1 on refusal, 2 on bad arguments.

Behaviour, in order:
1. `git fetch --tags origin`. Refuse a commit that is not an ancestor of `origin/master`.
2. Tag `X.Y.Z` exists on that commit: create the GitHub release if `gh release view` says `release not found`, otherwise do nothing; exit 0. Any other `gh` error is fatal. Tag exists elsewhere: refuse.
3. Previous tag is the latest release tag. Refuse a commit already contained in it.
4. Changelog entry for `previous..commit`; annotated tag on the commit; push the tag; `gh release create X.Y.Z -F <entry> --verify-tag --latest`.
5. In a temporary worktree on new branch `release/X.Y.Z` off `origin/master`: set the version, prepend the entry to `CHANGELOG.md`, commit `chore(release): X.Y.Z` (no `[no ci]`: the PR needs its checks), push, `gh pr create --base master`.

It never changes the caller's checkout or pushes to `master`. A failure before the tag push removes the local tag; after it, print the commands that finish the job.

- [ ] **Step 1: Write the failing tests** (node environment; a temp repo with a bare `origin`, tag `1.0.4`, one `feat:` commit, copies of `release.bash` and `scripts/`; stub `gh` on `PATH` logging its arguments)
  - records: origin has tag `1.1.0` on the given commit and branch `release/1.1.0` whose `package.json` version is `1.1.0`; `gh` log has `release create 1.1.0` and `pr create`; origin `master` is unchanged.
  - releases the named commit when `master` is ahead: the changelog omits the newer commit.
  - `--dry-run`: no tag, no branch, no `gh release create`.
  - commit not on `origin/master`: exit 1, no tag.
  - second run: exit 0, no second `pr create`.
  - missing `--version`: exit 2.
- [ ] **Step 2:** Run `npx vitest run scripts/release.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Rewrite `release.bash` (keep it bash 3.2 compatible: the agent is macOS).
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `build: make release.bash record a published release`.

### Task 5: Bamboo specs and the recording step

**Files:**
- Create: `scripts/recordRelease.bash`
- Rewrite: `bamboo-specs/bamboo.yml`
- Test: `scripts/recordRelease.test.mjs`

**Interfaces:**
- Consumes: the bundle contract, `pack.mjs <buildNumber>`, `publish.mjs <environment>`, `release.bash --commit --version --yes`.
- Produces: `recordRelease.bash` (needs `GH_TOKEN`; `RECORD_REPO_URL` overrides the clone URL for tests).

- [ ] **Step 1: Write the failing tests**: no `GH_TOKEN` exits 1 mentioning `published, but the release was not recorded`; with a temp origin whose `release.bash` stub logs its arguments, it receives `--commit <manifest sha> --version <manifest version> --yes`.
- [ ] **Step 2:** Run `npx vitest run scripts/recordRelease.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Write `recordRelease.bash` after `~/git/supplier-gateway/scripts/recordRelease.bash`: same token-owner identity and credential helper (token in no URL, argv or file), clone `wink-travel/wink-elements`, needs `git`, `gh`, `node`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Rewrite `bamboo.yml` as four documents (plan, plan permissions, deployment, deployment permissions), taking structure and permissions from `~/git/supplier-gateway/bamboo-specs/bamboo.yml`:
  - Plan: linked repository `wink-elements`, polling `180`, no tag trigger. One job: checkout; fail unless `bamboo_planRepository_branchName` is `master`; `npm ci` (the existing npm task); typecheck, test, build; unshallow and fetch tags from `https://github.com/wink-travel/wink-elements.git` as the current spec does; `node scripts/pack.mjs "${bamboo.buildNumber}"`. Artifact `delivery-bundle`, location `target/delivery`, pattern `delivery-bundle.tgz`, shared, required.
  - Deployment: `release-naming.next-version-name: release-${bamboo.buildNumber}`. Both environments: `clean`, bare `artifact-download`, `tar -xzf delivery-bundle.tgz`, the existing per-run `.npmrc` block with its `trap`, `node publish.mjs staging|production`. Production then runs `GH_TOKEN="${bamboo_GITHUB_PRIVATE_ACCESS_KEY_SECRET:-}" /bin/bash recordRelease.bash`.
- [ ] **Step 6:** Verify. `ruby -ryaml -e 'd=YAML.load_stream(File.read("bamboo-specs/bamboo.yml")); p d.size'` prints `4`. Then `npm ci && npm run build && node scripts/pack.mjs 999 && tar -tzf target/delivery/delivery-bundle.tgz` lists `manifest.json`, `rc.tgz` and the three scripts (`release.tgz` only if there is something to release), and `git status --short package.json package-lock.json` is empty. Add `target/` to `.gitignore`.
- [ ] **Step 7:** Commit: `build: build once in IN-EL and promote the same release`.

### Task 6: Docs

**Files:**
- Modify: `bamboo-specs/README.md`, `CLAUDE.md` (Git Workflow), `README.md` (Releasing)

- [ ] **Step 1:** Describe the new flow from the spec: promotion, rollback, recording and its failure, the "older builds cannot be promoted" consequence. The Bamboo README carries the five cutover steps verbatim from the spec, including disabling `WP-EL` first. Remove every claim that a tag publishes.
- [ ] **Step 2:** Verify: `rg -n "WS-EL|WP-EL|tag trigger|publishes to npm" README.md CLAUDE.md bamboo-specs` matches only the cutover steps. Then `npm run typecheck && npm test && npm run build` all pass.
- [ ] **Step 3:** Commit: `docs: describe build once, promote`.
