#!/bin/sh
# The final measurement, most important runs first. Continues the baseline and self-check runs of 2026-12-25T23:17.
# Changed on 26 December, before any run on the new questions: the setting for them is now picked from self-check and
# combined only, so that they can be asked hours earlier. The one with more right answers on the main questions wins;
# at a tie, the one with fewer tokens. The second baseline was dropped: three runs had already done the same work.
set -e
cd "$(dirname "$0")/.."
mark="final 2026-12-25T23:17"
first=$(ls runs/*-self-check.json)
while pgrep -f 'src/run.ts --variant self-check' >/dev/null; do sleep 2; done
if grep -q '"finishedAt": null' "$first"; then node src/run.ts --resume "$first"; fi
node src/run.ts --variant combined --note "$mark"
best=$(node -e '
  const { readdirSync, readFileSync } = require("node:fs");
  const runs = readdirSync("runs").map((f) => JSON.parse(readFileSync("runs/" + f, "utf8")))
    .filter((r) => r.note.startsWith(process.argv[1]) && ["self-check", "combined"].includes(r.config.variant))
    .map((r) => ({ v: r.config.variant, right: r.results.filter((x) => x.grade.right).length,
      tokens: r.results.flatMap((x) => x.steps).reduce((n, s) => n + (s.inputTokens ?? 0) + (s.outputTokens ?? 0), 0) }));
  runs.sort((a, b) => b.right - a.right || a.tokens - b.tokens);
  console.log(runs[0].v);' "$mark")
echo "Best on the main questions: $best"
for v in "$best" baseline; do node src/run.ts --set new --variant "$v" --note "$mark"; done
echo "ESSENTIAL RUNS DONE"
for v in last-call calendar-day procedure onward-stops repeat-notice; do node src/run.ts --variant "$v" --note "$mark"; done
