/** Recomputes every saved answer without a model: the true answer, the grade, and each tool result. Needs no Ollama and no key. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { QUESTION_SETS, loadQuestions } from "./check-questions.ts";
import { parseRun } from "./contracts.ts";
import { grade, loadTimetable, solve } from "./solver.ts";
import { callTool } from "./tools.ts";

const t = loadTimetable();
const known = new Map(QUESTION_SETS.flatMap((set) => loadQuestions(set)).map((q) => [q.id, q]));
const RUNS = join(import.meta.dirname, "../runs");
let bad = 0;
for (const file of readdirSync(RUNS).filter((f) => f.endsWith(".json")).sort()) {
  const run = parseRun(JSON.parse(readFileSync(join(RUNS, file), "utf8")));
  const problems: string[] = [];
  let tools = 0;
  for (const r of run.results) {
    const { id } = r.question;
    if (!isDeepStrictEqual(r.question, known.get(id))) problems.push(`${id}: the question differs from data/`);
    if (!isDeepStrictEqual(r.truth, solve(t, r.question))) problems.push(`${id}: the true answer differs`);
    if (!isDeepStrictEqual(r.grade, grade(t, r.question, r.answer))) problems.push(`${id}: the grade differs`);
    for (const s of r.steps) {
      // These two are written by the loop, not by a timetable tool.
      if (s.kind !== "tool" || s.name === "self_check" || s.result.startsWith('{"notice"')) continue;
      tools++;
      if (callTool(t, s.name, s.arguments, run.config).result !== s.result) problems.push(`${id}: the result of ${s.name} differs`);
    }
  }
  bad += problems.length;
  const right = run.results.filter((r) => r.grade.right).length;
  console.log(`${problems.length ? "DIFFERS" : "ok     "} ${run.runId}: ${right} of ${run.results.length} right, ${tools} tool results`);
  for (const p of problems) console.log(`        ${p}`);
}
console.log(bad ? `\n${bad} differences.` : "\nEvery saved answer, grade and tool result can be reproduced.");
if (bad) process.exitCode = 1;
