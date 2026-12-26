/**
 * Takes the questions out of a run whose request to Ollama timed out, so that --resume asks them again.
 * A timeout says nothing about the agent: here the laptop was asleep. The rule looks at the error only, never at the grade.
 * Commit the file first: this overwrites it.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseRun } from "./contracts.ts";

for (const file of process.argv.slice(2)) {
  const run = parseRun(JSON.parse(readFileSync(file, "utf8")));
  const gone = run.results.filter((r) => r.error !== null && /aborted due to timeout/.test(r.error)).map((r) => r.question.id);
  if (gone.length === 0) { console.log(`${file}: no timeouts`); continue; }
  run.results = run.results.filter((r) => !gone.includes(r.question.id));
  // --resume continues at the end of the plan, so these questions move there.
  run.planned = [...run.planned.filter((id) => !gone.includes(id)), ...gone];
  run.finishedAt = null;
  run.note += ` [asked again after a timeout while the laptop slept: ${gone.join(", ")}]`;
  writeFileSync(file, JSON.stringify(run, null, 2) + "\n");
  console.log(`${file}: ${gone.join(", ")} will be asked again`);
}
