#!/bin/sh
# The second measurement, written before any of its runs. Needs Ollama; most important runs first.
# 1. app-home, the repaired check, on both sets the post already shows.
# 2. 40 questions nobody has seen (data/questions-third.json), asked of the baseline, combined and app-home.
# 3. Each of the five smaller changes on its own, on the main questions. The self-check alone was measured before.
# Every run is kept and reported, whatever comes out.
set -e
cd "$(dirname "$0")/.."
mark="final-2 2026-12-27"
for s in main new; do node src/run.ts --set "$s" --variant app-home --note "$mark"; done
for v in app-home combined baseline; do node src/run.ts --set third --variant "$v" --note "$mark"; done
for v in onward-stops calendar-day repeat-notice procedure last-call; do node src/run.ts --variant "$v" --note "$mark"; done
echo "ALL RUNS DONE"
