#!/usr/bin/env bash
set -u

base="${REHEARSE_BASE:-}"
if [ -z "$base" ]; then base="origin/${REHEARSE_BASE_BRANCH:-main}"; fi

args=(compare --gate --base "$base")
if [ "${REHEARSE_AFFECTED:-true}" = "true" ]; then args+=(--affected); fi
if [ -n "${REHEARSE_ANNOUNCE_FROM:-}" ]; then args+=(--announce-from "$REHEARSE_ANNOUNCE_FROM"); fi
if [ -n "${REHEARSE_PREVIEW_URL:-}" ]; then
  args+=(--preview "${REHEARSE_PREVIEW_URL//\{number\}/${REHEARSE_PULL_REQUEST:-}}")
fi
read -r -a scenarios <<< "$(printf '%s' "${REHEARSE_SCENARIOS:-}" | tr '\n' ' ')"
if [ "${#scenarios[@]}" -gt 0 ]; then args+=(-- "${scenarios[@]}"); fi

answer="${RUNNER_TEMP:-.}/rehearse-gate.json"
set -f
$REHEARSE "${args[@]}" > "$answer"
code=$?
set +f

valid='const a = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); process.exit(a && a.v === 1 && typeof a.ok === "boolean" && typeof a.summary === "string" ? 0 : 1)'
if { [ "$code" -eq 0 ] || [ "$code" -eq 1 ]; } && ! node -e "$valid" "$answer" 2> /dev/null; then
  echo "::error::Rehearse answered with something other than one gate answer on stdout: a wrapper that prints more can't be read."
  code=2
fi

{
  echo "code=$code"
  echo "base=$base"
  echo "answer=$answer"
  if [ "$code" -eq 0 ]; then echo "ok=true"; else echo "ok=false"; fi
} >> "${GITHUB_OUTPUT:-/dev/null}"
