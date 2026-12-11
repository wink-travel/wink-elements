#!/usr/bin/env bash
#
# Records what the Production deployment just published. It travels in the delivery bundle next to
# manifest.json, clones master and runs the release.bash found there, so a fix to release.bash also
# applies to releases built before it. It builds and publishes nothing.
#
# GH_TOKEN (required): contents and pull requests write on the repository, owned by an organisation
# admin (only admins may create release tags). Bamboo sets it from GITHUB_PRIVATE_ACCESS_KEY_SECRET.
# Needs: git, gh, node, npm. RECORD_REPO_URL overrides the clone URL (tests).
set -euo pipefail

REPO=wink-travel/wink-elements
URL="${RECORD_REPO_URL:-https://github.com/$REPO.git}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RETRY="the package is published, but the release was not recorded. Fix the cause and, if no newer release has been promoted since (redeploying would move latest back), deploy the same release to Production again."

fail() {
  echo "FAIL: $*" >&2
  echo "FAIL: $RETRY" >&2
  exit 1
}

[[ -n "${GH_TOKEN:-}" ]] || fail "GH_TOKEN is not set (Bamboo variable GITHUB_PRIVATE_ACCESS_KEY_SECRET)."
export GH_TOKEN
for tool in git gh node npm; do
  command -v "$tool" > /dev/null 2>&1 || fail "'$tool' is not installed on this machine."
done

manifest() { node -p "require(process.argv[1])[process.argv[2]] || ''" "$SCRIPT_DIR/manifest.json" "$1"; }
SHA="$(manifest sha)" || fail "could not read manifest.json."
VERSION="$(manifest version)" || fail "could not read manifest.json."
[[ -n "$SHA" && -n "$VERSION" ]] || fail "manifest.json names no commit and version."
RETRY="$RETRY Or run ./release.bash --commit $SHA --version $VERSION from a checkout."

# The release commit and the tag are made as the token's owner, who then also authors the pull request.
OWNER="$(gh api user --jq '[.id, .login] | @tsv')" || fail "GitHub rejected the token."
IFS=$'\t' read -r OWNER_ID OWNER_LOGIN <<< "$OWNER"
[[ -n "$OWNER_ID" && -n "$OWNER_LOGIN" ]] || fail "could not tell who owns the token."

WORK="$(mktemp -d "${TMPDIR:-/tmp}/record.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
CLONE="$WORK/repo"
# The helper reads the token from the environment: it is in no URL, argv or config file.
HELPER='!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'
EMAIL="${OWNER_ID}+${OWNER_LOGIN}@users.noreply.github.com"
git clone --quiet -c credential.helper= -c "credential.helper=$HELPER" \
  -c commit.gpgsign=false -c tag.gpgsign=false "$URL" "$CLONE" || fail "could not clone $REPO."
export GIT_AUTHOR_NAME="$OWNER_LOGIN" GIT_AUTHOR_EMAIL="$EMAIL"
export GIT_COMMITTER_NAME="$OWNER_LOGIN" GIT_COMMITTER_EMAIL="$EMAIL"

echo "==> Recording release $VERSION for $SHA"
(cd "$CLONE" && ./release.bash --commit "$SHA" --version "$VERSION" --yes) || fail "release.bash failed; see above."
