#!/usr/bin/env bash
# Runs every gate from docs/dm-overhaul-goal.md and prints one line per gate.
# Usage: SCENE_LIBRARY=... bash scripts/dm-check-all.sh
set -u
cd "$(dirname "$0")/.."
run() { local name="$1"; shift; if out=$("$@" 2>&1); then echo "PASS $name"; else echo "FAIL $name"; echo "$out" | tail -25; fi; }
echo "unchecked parity items: $(grep -c '^- \[ \]' docs/dm-parity.md)"
run "npm run build" npm run build
run "npm run test" npm run test
run "npx tsc -b" npx tsc -b
run "npm run lint" npm run lint
for s in eye-view-smoke eye-view-creatures-smoke token-groups-smoke; do
  out=$(node scripts/$s.mjs 2>&1); echo "$s: $(echo "$out" | tail -1)"
done
for s in dm-shell dm-combat dm-inspector dm-map dm-sheet dm-tools; do
  out=$(node scripts/$s.mjs 2>&1); echo "$(echo "$out" | tail -1)"
done
rm -rf tmp/visual/after
node scripts/visual-baseline.mjs after >/dev/null 2>&1 || echo "visual capture failed"
npm run visual:compare 2>&1 | grep -E "same|DIFF|MISSING|SIZE|differ" 
