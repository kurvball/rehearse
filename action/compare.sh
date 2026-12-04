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

{
  echo "code=$code"
  echo "answer=$answer"
  if [ "$code" -eq 0 ]; then echo "ok=true"; else echo "ok=false"; fi
} >> "${GITHUB_OUTPUT:-/dev/null}"
