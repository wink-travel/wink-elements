#!/bin/bash

#
# Copyright (c) wink.travel 2026
#
# Records a release that is already on npm. It builds and publishes nothing: Bamboo plan IN-EL builds
# every master commit once, and the "Elements Delivery" deployment publishes it.
#
#   ./release.bash --commit <sha> --version <X.Y.Z>             # shows what it will do, asks
#   ./release.bash --commit <sha> --version <X.Y.Z> --dry-run   # change nothing
#   ./release.bash --commit <sha> --version <X.Y.Z> --yes       # no confirmation prompt
#
# The Bamboo Production deployment runs this by itself (scripts/recordRelease.bash). Run it by hand
# only when that failed; the deployment log shows the commit and the version.
#
# It tags <sha> with the version, creates the GitHub release, and opens a pull request from
# release/<version> with package.json and CHANGELOG.md. It never pushes to master and never changes
# your checkout. Running it again for a recorded release only creates a missing GitHub release.
# Pushing a release tag needs the right to bypass the tag ruleset (organisation admin).
#
# Needs: git, gh, node, npm.

set -euo pipefail

REPO_URL="https://github.com/wink-travel/wink-elements"
COMMIT=""
VERSION=""
DRY_RUN=false
ASSUME_YES=false

die() {
  echo "ERROR: $*" >&2
  exit 1
}
usage_error() {
  echo "ERROR: $* (try --help)." >&2
  exit 2
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --commit)
      [[ $# -ge 2 ]] || usage_error "--commit needs a sha"
      COMMIT="$2"
      shift
      ;;
    --version)
      [[ $# -ge 2 ]] || usage_error "--version needs a version"
      VERSION="$2"
      shift
      ;;
    --dry-run) DRY_RUN=true ;;
    --yes | -y) ASSUME_YES=true ;;
    -h | --help)
      sed -n '4,20p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) usage_error "unknown argument '$1'" ;;
  esac
  shift
done
[[ "$COMMIT" =~ ^[0-9a-f]{7,40}$ ]] || usage_error "--commit <sha> is required"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || usage_error "--version <X.Y.Z> is required"
command -v gh > /dev/null || die "the GitHub CLI (gh) is required."

cd "$(dirname "${BASH_SOURCE[0]}")"
git fetch --quiet --tags origin
SHA=$(git rev-parse --verify --quiet "${COMMIT}^{commit}") || die "commit '$COMMIT' is not in this repository."
git merge-base --is-ancestor "$SHA" origin/master || die "commit $COMMIT is not on origin/master."

# --- Already recorded? ---

if tagged=$(git rev-parse --verify --quiet "refs/tags/${VERSION}^{commit}"); then
  [[ "$tagged" == "$SHA" ]] || die "tag $VERSION already exists on another commit (${tagged:0:10})."
  if view=$(gh release view "$VERSION" 2>&1); then
    echo "Release $VERSION is already recorded; nothing to do."
    exit 0
  fi
  [[ "$view" == *"release not found"* ]] || die "could not look up release $VERSION: $view"
  if [[ "$DRY_RUN" == true ]]; then
    echo "==> Dry run: would create the missing GitHub release $VERSION."
    exit 0
  fi
  gh release create "$VERSION" --verify-tag --generate-notes
  echo "==> Created the missing GitHub release $VERSION. Check that its changelog pull request exists."
  exit 0
fi

# --- What would be recorded ---

PREVIOUS=$(git tag --list --sort=-v:refname | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1 || true)
[[ -n "$PREVIOUS" ]] || die "no previous release tag found."
if git merge-base --is-ancestor "$SHA" "$PREVIOUS"; then
  die "commit ${SHA:0:10} is already part of release $PREVIOUS."
fi

echo "Release $VERSION: commit ${SHA:0:10}, previous release $PREVIOUS"
git --no-pager log --oneline "${PREVIOUS}..${SHA}" | sed 's/^/  /'

if [[ "$DRY_RUN" == true ]]; then
  echo "==> Dry run: would tag ${SHA:0:10} as $VERSION, create the GitHub release and open a changelog pull request."
  exit 0
fi
if [[ "$ASSUME_YES" != true ]]; then
  confirm=""
  read -rp "Record release ${VERSION}? [y/N] " confirm || confirm=""
  [[ "$confirm" == "y" || "$confirm" == "Y" ]] || {
    echo "Aborted."
    exit 0
  }
fi

# --- Record it ---

BRANCH="release/${VERSION}"
TMP=$(mktemp -d)
TREE="$TMP/tree"
phase=local

finish() {
  local code=$?
  git worktree remove --force "$TREE" > /dev/null 2>&1 || true
  rm -rf "$TMP"
  [[ "$code" -ne 0 ]] || return 0
  if [[ "$phase" == local ]]; then
    git tag -d "$VERSION" > /dev/null 2>&1 || true
    echo "RELEASE FAILED before anything was pushed." >&2
  else
    echo "RELEASE FAILED with tag $VERSION on origin. Run this again to create a missing GitHub release." >&2
    echo "For the pull request, if $BRANCH is on origin: gh pr create --base master --head $BRANCH --fill" >&2
    echo "If it is not, add the $VERSION entry to CHANGELOG.md and package.json in a pull request by hand." >&2
  fi
}
trap finish EXIT

node scripts/release-cli.mjs changelog "$VERSION" "$PREVIOUS" "$REPO_URL" "$SHA" > "$TMP/entry.md"
git tag -a "$VERSION" -m "$VERSION" "$SHA"
git push origin "refs/tags/${VERSION}"
phase=tagged

gh release create "$VERSION" -F "$TMP/entry.md" --verify-tag --latest

git worktree add --quiet -B "$BRANCH" "$TREE" origin/master
(
  cd "$TREE"
  npm version "$VERSION" --no-git-tag-version --allow-same-version --ignore-scripts > /dev/null
  { cat "$TMP/entry.md"; echo; cat CHANGELOG.md; } > "$TMP/CHANGELOG.md"
  cp "$TMP/CHANGELOG.md" CHANGELOG.md
  git add -u
  git commit --quiet -m "chore(release): ${VERSION}"
  git push --quiet -u origin "$BRANCH"
)
gh pr create --base master --head "$BRANCH" --title "chore(release): ${VERSION}" \
  --body "Changelog and version for release ${VERSION}, which is already tagged."

echo "==> Release $VERSION recorded. Merge the pull request above."
