#!/bin/sh
# The final measurement. Every setting on the 40 main questions, then the baseline and the best setting on 40 new ones.
# The best is the one with the most right answers on the main questions; at a tie, the one with fewer tokens.
# Written and committed before any of these runs, so the new questions cannot influence the choice.
set -e
cd "$(dirname "$0")/.."
mark="final $(date -u +%Y-%m-%dT%H:%M)"
for v in baseline self-check combined last-call calendar-day procedure onward-stops repeat-notice baseline; do
  node src/run.ts --variant "$v" --note "$mark"
done
best=$(node -e '
  const { readdirSync, readFileSync } = require("node:fs");
  const runs = readdirSync("runs").map((f) => JSON.parse(readFileSync("runs/" + f, "utf8")))
    .filter((r) => r.note === process.argv[1] && r.config.variant !== "baseline")
    .map((r) => ({ v: r.config.variant, right: r.results.filter((x) => x.grade.right).length,
      tokens: r.results.flatMap((x) => x.steps).reduce((n, s) => n + (s.inputTokens ?? 0) + (s.outputTokens ?? 0), 0) }));
  runs.sort((a, b) => b.right - a.right || a.tokens - b.tokens);
  console.log(runs[0].v);' "$mark")
echo "Best on the main questions: $best"
for v in baseline "$best"; do node src/run.ts --set new --variant "$v" --note "$mark"; done
