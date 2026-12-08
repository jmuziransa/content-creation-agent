#!/usr/bin/env bash
# update-support.sh — refresh vendored support repos to their upstream HEAD.
#
# The `support` branch keeps full source snapshots of the research/engine
# repos (see README.md in this folder). This script refreshes them to the
# latest upstream commit: it shallow-clones the fresh tip, replaces the
# folder's contents, re-applies the large-file rules (GitHub limits) and
# records the new commit in manifest.json.
#
# Usage:
#   ./update-support.sh                    # refresh every vendored repo
#   ./update-support.sh MoneyPrinterTurbo  # refresh just these folders…
#   ./update-support.sh -n                 # dry run: show what would update
#
# Notes
# - Folders are never deleted from the branch: an update REPLACES the
#   contents of an existing folder with its upstream HEAD (skip if unchanged).
# - Files outside the vendored repo folders (e.g. support/uploads/) are never
#   touched by this script.
# - Requires: git, python3, du.
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"   # repo root
DEST="$ROOT/support"
cd "$DEST"

DRY=0
FOLDERS=()
for arg in "$@"; do
  case "$arg" in
    -n|--dry-run) DRY=1 ;;
    *) FOLDERS+=("$arg") ;;
  esac
done

log() { printf '[update-support %s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
fail() { log "ERROR: $*"; exit 1; }

command -v git >/dev/null || fail "git is required"
command -v python3 >/dev/null || fail "python3 is required"
[ -f manifest.json ] || fail "manifest.json not found next to this script"

# All vendored folders (manifest order), unless the caller narrowed it.
if [ "${#FOLDERS[@]}" -eq 0 ]; then
  mapfile -t FOLDERS < <(python3 -c "
import json
for r in json.load(open('manifest.json'))['repos']:
    print(r['folder'])")
fi

field() { # field <folder> <manifest key>
  python3 -c "
import json, sys
r = next(r for r in json.load(open('manifest.json'))['repos'] if r['folder'] == sys.argv[1])
print(r.get(sys.argv[2]) or '')" "$1" "$2"
}

refresh() {
  local folder="$1" upstream old_sha tmp sha date slug
  upstream="$(field "$folder" upstream)"
  old_sha="$(field "$folder" upstream_commit)"
  slug="${upstream#https://github.com/}"
  log "refreshing $folder <- $slug"
  if [ "$DRY" -eq 1 ]; then return 0; fi

  tmp="$(mktemp -d)/x"
  if ! git clone --quiet --depth 1 --single-branch "$upstream" "$tmp"; then
    log "  SKIP $folder: clone failed (repo gone or network)"
    rm -rf "$(dirname "$tmp")"
    return 0
  fi
  sha="$(git -C "$tmp" rev-parse HEAD)"
  if [ "$sha" = "$old_sha" ]; then
    log "  $folder already at upstream HEAD (${sha:0:9})"
    rm -rf "$(dirname "$tmp")"
    return 0
  fi
  date="$(git -C "$tmp" log -1 --format=%cs)"
  rm -rf "$tmp/.git"
  rm -rf "$DEST/$folder"
  mv "$tmp" "$DEST/$folder"
  # record the new provenance row immediately (state file is the source of
  # truth for the manifest regeneration below)
  python3 - "$folder" "$slug" "$sha" "$date" "$DEST/.clone-state.tsv" <<'PY'
import os, sys
folder, slug, sha, date, state_file = sys.argv[1:6]
rows = {}
if os.path.exists(state_file):
    for line in open(state_file):
        p = line.rstrip('\n').split('\t')
        if len(p) >= 6:
            rows[p[0]] = p
rows[folder] = [folder, slug, sha, date, '0', 'ok']
with open(state_file, 'w') as fh:
    for k in sorted(rows):
        fh.write('\t'.join(rows[k]) + '\n')
PY
  log "  $folder updated to ${sha:0:9} ($date)"
}

for folder in "${FOLDERS[@]}"; do
  [ -d "$DEST/$folder" ] || { log "SKIP $folder: not a vendored folder here"; continue; }
  refresh "$folder"
done
if [ "$DRY" -eq 1 ]; then log "dry run done"; exit 0; fi

# Re-apply the GitHub-limit trim rules over the refreshed trees.
log "re-applying large-file rules (see LARGE-FILES.md)"
python3 "$DEST/trim-large-files.py" "$DEST"

# Regenerate manifest.json from the state file (sha/date/size/vendored_on).
log "regenerating manifest.json"
python3 - "$DEST" <<'PY'
import json, os, subprocess, sys, datetime
dest = sys.argv[1]
manifest = json.load(open(os.path.join(dest, 'manifest.json')))
state = {}
state_file = os.path.join(dest, '.clone-state.tsv')
if os.path.exists(state_file):
    for line in open(state_file):
        p = line.rstrip('\n').split('\t')
        if len(p) >= 6 and p[5] == 'ok':
            state[p[0]] = (p[1], p[2], p[3])
today = datetime.date.today().isoformat()
for r in manifest['repos']:
    f = r['folder']
    d = os.path.join(dest, f)
    if not os.path.isdir(d):
        continue
    slug, sha, date = state.get(f, ('', r.get('upstream_commit'), r.get('upstream_commit_date')))
    if sha:
        r['upstream'] = f'https://github.com/{slug}' if slug else r['upstream']
        r['upstream_commit'] = sha
        r['upstream_commit_date'] = date
    try:
        r['size_mb'] = int(subprocess.run(['du', '-sm', d], capture_output=True,
                                          text=True).stdout.split()[0])
    except Exception:
        pass
    r['vendored_on'] = today
manifest['generated'] = today
with open(os.path.join(dest, 'manifest.json'), 'w') as fh:
    json.dump(manifest, fh, indent=2, ensure_ascii=False)
print(f"manifest.json refreshed ({len(manifest['repos'])} repos)")
PY

log "done — review with 'git status', then commit the updates:"
log "  git add support/ && git commit -m 'support: refresh vendored repos'"
