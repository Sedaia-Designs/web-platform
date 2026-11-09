#!/usr/bin/env bash
# Vercel Ignored Build Step shared by the Business, Portfolio, and Docs projects. Each project's
# vercel.json passes the repository paths its deployment is built from:
#
#   bash ../../scripts/vercel-ignore-build.sh apps/business-svelte packages/ui-svelte ...
#
# Exit 1 tells Vercel to build; exit 0 skips the deployment. The project builds when, since its
# last successful deployment on this branch:
#   - any listed path changed, or
#   - a listed workspace's entry under `importers:` in pnpm-lock.yaml changed, meaning its
#     dependencies were added, removed, or updated.
# Lockfile changes that only touch other workspaces, or only transitive packages, do not build;
# use Redeploy in the Vercel dashboard to ship those.
#
# When there is no previous deployment, or its commit is not in Vercel's shallow clone, the
# project builds. VERCEL_GIT_PREVIOUS_SHA and VERCEL_GIT_COMMIT_SHA are set by Vercel; set them
# by hand to try the script locally.
set -u

if [ "$#" -eq 0 ]; then
    echo "usage: vercel-ignore-build.sh <path>..." >&2
    exit 1
fi

cd "$(git rev-parse --show-toplevel)" || exit 1

base="${VERCEL_GIT_PREVIOUS_SHA:-}"
head="${VERCEL_GIT_COMMIT_SHA:-HEAD}"

if [ -z "$base" ] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
    echo "No previous deployment to compare with; building."
    exit 1
fi

if ! git diff --quiet "$base" "$head" -- "$@"; then
    echo "Changed since $base:"
    git diff --name-only "$base" "$head" -- "$@"
    exit 1
fi

# Prints a workspace's block under `importers:` in pnpm-lock.yaml at a commit.
importer() {
    git show "$1:pnpm-lock.yaml" 2>/dev/null | awk -v key="  $2:" '
        $0 == key { inside = 1; next }
        inside && /^ {0,2}[^ ]/ { exit }
        inside { print }
    '
}

for path in "$@"; do
    [ -f "$path/package.json" ] || continue
    if [ "$(importer "$base" "$path")" != "$(importer "$head" "$path")" ]; then
        echo "Dependencies of $path changed in pnpm-lock.yaml since $base; building."
        exit 1
    fi
done

echo "Nothing this project is built from changed since $base; skipping the deployment."
exit 0
