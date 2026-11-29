#!/usr/bin/env bash
# Copies the built extension where Copilot CLI finds it: the user's extensions folder, or the
# folder of one project with --project DIR. It never edits Copilot's settings.
set -euo pipefail

usage() {
  printf '%s\n' 'usage: scripts/install.sh [--project DIR]' >&2
  exit 2
}

project=''
case "${1:-}" in
  '') ;;
  --project)
    [[ $# -eq 2 ]] || usage
    project="$2"
    ;;
  *) usage ;;
esac

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source_dir="$here/extensions/aside"
if [[ ! -f "$source_dir/extension.mjs" ]]; then
  printf '%s\n' "error: $source_dir/extension.mjs is missing; run 'npm run build' first" >&2
  exit 1
fi

if [[ -n "$project" ]]; then
  if [[ ! -d "$project" ]]; then
    printf '%s\n' "error: $project is not a folder" >&2
    exit 1
  fi
  target="$project/.github/extensions/aside"
else
  target="${COPILOT_HOME:-$HOME/.copilot}/extensions/aside"
fi

printf '%s\n' "Copying the extension to $target"
mkdir -p "$target"
cp -f "$source_dir/extension.mjs" "$source_dir/statusline.mjs" "$target/"

cat <<EOF
Done. Start Copilot with extensions on:

  copilot --experimental

Optional: show the queue in the status bar by adding this to ${COPILOT_HOME:-$HOME/.copilot}/settings.json,
then enabling it in /statusline:

  "statusLine": { "command": "node $target/statusline.mjs" }
EOF
