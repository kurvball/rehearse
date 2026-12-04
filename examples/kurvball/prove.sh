#!/usr/bin/env bash
# Proves Rehearse on Kurvball from a fresh scratch clone, and never pushes anything:
#   1. copies this example into a scratch folder and clones Kurvball's main into it;
#   2. commits adopt/ on the clone's main, as Kurvball would to adopt Rehearse (the clone's remote is removed first);
#   3. makes a head with head.mjs, on a branch;
#   4. compares the head with main, with announce.yaml, and keeps the comparison here as compare.json;
#   5. opens the stage on the comparison (Ctrl-C stops it and everything it brought up).
#
#   KURVBALL_REPO=<url or path> ./prove.sh    # clones Kurvball from there (its repository is private)
#   REHEARSE_SCRATCH=<folder>                  # where to work (default: a new folder in /var/tmp, on disk)
#   REHEARSE_NO_STAGE=1                        # stop after the comparison
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
rehearse=(node "$here/../../dist/cli.js")
source="${KURVBALL_REPO:?Set KURVBALL_REPO to a clone of Kurvball you can read: its URL or path.}"
# Two installs and a worktree are large: work on disk, not in a RAM-backed /tmp.
scratch="${REHEARSE_SCRATCH:-$(mktemp -d "${TMPDIR_DISK:-/var/tmp}/rehearse-proof.XXXXXX")}"
mkdir -p "$scratch"
scratch="$(cd "$scratch" && pwd -P)"
work="$scratch/kurvball-example"
clone="$work/.scratch/kurvball"

rm -rf "$work"
mkdir -p "$work/.scratch"
cp "$here/rehearse.yaml" "$here/announce.yaml" "$here/head.mjs" "$work/"
cp -R "$here/adopt" "$work/adopt"

echo "Cloning $source into $clone"
git clone --quiet --branch main --single-branch "$source" "$clone"
git -C "$clone" remote remove origin
commit=(git -C "$clone" -c user.name=Rehearse -c user.email=rehearse@example.invalid -c commit.gpgsign=false commit --quiet)
cp -R "$work/adopt/." "$clone/"
git -C "$clone" add -A
"${commit[@]}" -m "Adopt Rehearse"
git -C "$clone" checkout --quiet -b rehearse-head
node "$work/head.mjs" "$clone"
git -C "$clone" add -A
"${commit[@]}" -m "A change to rehearse"
(cd "$clone" && pnpm install --frozen-lockfile)

cd "$work"
"${rehearse[@]}" check
# compare exits 0 (nothing to look at) or 1 (something changed without saying so, or fails): both are a comparison.
code=0
"${rehearse[@]}" compare --base main --announce announce.yaml --json > compare.json || code=$?
if [ "$code" -gt 1 ]; then
  echo "The comparison didn't happen (exit $code):" >&2
  cat compare.json >&2
  exit "$code"
fi
# Keep it with the scratch folder written as <scratch>, formatted as the repository formats JSON.
node -e '
  const fs = require("node:fs");
  const [from, to, work] = process.argv.slice(1);
  const c = JSON.parse(fs.readFileSync(from, "utf8"));
  console.log(c.line);
  for (const s of c.scenarios.filter((s) => s.verdict !== "same")) console.log(`  ${s.verdict.padEnd(6)} ${s.scenario.id}`);
  fs.writeFileSync(to, JSON.stringify(c, null, 2).split(work).join("<scratch>") + "\n");
' compare.json "$here/compare.json" "$work"
(cd "$here/../.." && pnpm exec prettier --log-level warn --write "$here/compare.json") || true
echo
echo "Kept the comparison in $here/compare.json."
if [ -n "${REHEARSE_NO_STAGE:-}" ]; then
  echo "Try it on the stage:  cd $work && ${rehearse[*]} stage"
  exit 0
fi
exec "${rehearse[@]}" stage
