import { readFileSync } from "node:fs";
import { parseRun } from "./contracts.ts";
import {
  changes, comparisonProblems, configDifferences, measure, sameAnswer, toolResultDifferences,
} from "./metrics.ts";
import type { Metrics, Share, Spread } from "./metrics.ts";
import { QUESTION_TYPES, REASONS } from "./types.ts";
import type { QuestionResult, RunFile } from "./types.ts";

function load(path: string): RunFile {
  try {
    return parseRun(JSON.parse(readFileSync(path, "utf8")));
  } catch (e) {
    throw new Error(`Cannot read ${path}: ${(e as Error).message}`);
  }
}

const cell = (s: string) => s.replaceAll("|", "\\|").replace(/\s*\n\s*/g, " ");
const row = (cells: string[]) => `| ${cells.map(cell).join(" | ")} |`;
const table = (head: string[], rows: string[][]) =>
  [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");

const seconds = (ms: number | null) => (ms === null ? "-" : `${(ms / 1000).toFixed(2)} s`);
const share = (s: Share) =>
  s.total === 0 ? "-" : `${s.right}/${s.total} (${((100 * s.right) / s.total).toFixed(1)}%)`;
const med = (s: Spread) => (s.median === null ? "-" : String(s.median));
const list = (ids: string[]) => (ids.length ? ids.join(", ") : "none");

function status(run: RunFile): string {
  const count = `${run.results.length} of ${run.planned.length} planned questions answered`;
  if (run.finishedAt === null) return `**INCOMPLETE**, ${count}`;
  return run.partial ? `**partial**, ${count}` : `finished, ${count}`;
}

function measures(runs: RunFile[]): string {
  const all = runs.map(measure);
  const line = (name: string, f: (m: Metrics) => string) => [name, ...all.map(f)];
  return table(["Measure", ...runs.map((r) => r.runId)], [
    ["Status", ...runs.map(status)],
    ["Variant", ...runs.map((r) => r.config.variant)],
    ["Model", ...runs.map((r) => r.config.model)],
    ["Sentry", ...runs.map((r) => (r.sentry ? "on" : "off"))],
    ["Code", ...runs.map((r) => r.code)],
    ["Note", ...runs.map((r) => r.note || "-")],
    line("Right, overall", (m) => share(m.right)),
    ...QUESTION_TYPES.map((t) => line(`Right, ${t}`, (m) => share(m.byType[t]))),
    ...REASONS.filter((r) => all.some((m) => m.byReason[r]))
      .map((r) => line(`Reason: ${r}`, (m) => String(m.byReason[r] ?? 0))),
    line("Failed loops", (m) => String(m.failedLoops)),
    line("Arrival matches / differs / not applicable",
      (m) => `${m.arrival.matches} / ${m.arrival.differs} / ${m.arrival.notApplicable}`),
    line("Median question time", (m) => seconds(m.medianMs)),
    line("Slowest question time", (m) => (m.slowest ? `${seconds(m.slowest.ms)} (${m.slowest.id})` : "-")),
    line("Tokens per question, median", (m) => med(m.tokens)),
    line("Input tokens per question, median", (m) => med(m.inputTokens)),
    line("Output tokens per question, median", (m) => med(m.outputTokens)),
    line("Tokens, total", (m) => String(m.tokens.total)),
    line("Input tokens, total", (m) => String(m.inputTokens.total)),
    line("Output tokens, total", (m) => String(m.outputTokens.total)),
    line("Tool calls per question, median", (m) => med(m.toolCalls)),
    line("Tool calls, total", (m) => String(m.toolCalls.total)),
    line("Repeated identical calls", (m) => `${m.repeatedCalls.calls} in ${m.repeatedCalls.questions} questions`),
  ]);
}

function comparePair(a: RunFile, b: RunFile): string {
  const c = changes(a, b);
  const diff = configDifferences(a, b);
  const lines = [
    `### ${a.runId} -> ${b.runId}`,
    "",
    `- Config fields that differ: ${list(diff)}`,
    `- Identical answers: ${c.identicalAnswers} of ${c.shared}`,
    `- Wrong -> right: ${list(c.wrongToRight)}`,
    `- Right -> wrong: ${list(c.rightToWrong)}`,
    `- Same grade, different answer: ${list(c.otherAnswerChanges)}`,
  ];
  if (diff.length > 1) {
    lines.push("- Warning: more than one config field changed, so a difference cannot be credited to one of them.");
  }
  if (a.code !== b.code) lines.push("- The agent, tools, solver or data changed between these runs; the note must say how.");
  const toolsMeantToDiffer = diff.some((k) => k === "onwardStops" || k === "calendarDay" || k === "repeatNotice");
  const tools = toolsMeantToDiffer ? [] : toolResultDifferences(a, b);
  if (tools.length) {
    lines.push(`- Warning: the same tool call returned a different result (${tools.join(", ")}). The tools or the timetable changed.`);
  }
  if (a.sentry !== b.sentry) lines.push("- Warning: Sentry was on in only one of the runs; this may affect times.");
  if (JSON.stringify(a.machine) !== JSON.stringify(b.machine)) {
    lines.push("- Warning: machine, Node or Ollama version differs; do not compare times.");
  }
  return lines.join("\n");
}

function changedQuestions(runs: RunFile[]): string {
  const find = (run: RunFile, id: string) => run.results.find((r) => r.question.id === id)!;
  const rows: string[][] = [];
  for (const first of runs[0]!.results) {
    const each: QuestionResult[] = runs.map((run) => find(run, first.question.id));
    if (each.every((r) => r.grade.right === first.grade.right)) continue;
    rows.push([
      first.question.id,
      first.question.type,
      ...each.map((r) => (r.grade.right ? "right" : `wrong: ${r.grade.reason}`)),
      each.every((r) => sameAnswer(first, r)) ? "yes" : "no",
    ]);
  }
  if (rows.length === 0) return "No question changed between right and wrong.";
  return table(["Question", "Type", ...runs.map((r) => r.runId), "Answers identical"], rows);
}

export function report(runs: RunFile[]): string {
  const parts = ["## Measures", measures(runs)];
  if (runs.length > 1) {
    const problems = runs.slice(1).flatMap((run) =>
      comparisonProblems(runs[0]!, run).map((p) => `- ${runs[0]!.runId} and ${run.runId}: ${p}`));
    if (problems.length) {
      parts.push("## NOT COMPARABLE", "Do not compare the columns above with each other.", problems.join("\n"));
    } else {
      parts.push("## Questions that changed between right and wrong", changedQuestions(runs));
      // Every variant is the baseline plus one change, so each run is compared with the first, not the one before it.
      parts.push("## Each run against the first", ...runs.slice(1).map((run) => comparePair(runs[0]!, run)));
    }
  }
  return parts.join("\n\n");
}

if (import.meta.main) {
  try {
    const paths = process.argv.slice(2);
    if (paths.length === 0) throw new Error("Usage: npm run report -- runs/a.json [runs/b.json ...]");
    const runs = paths.map(load);
    if (new Set(runs.map((r) => r.runId)).size !== runs.length) throw new Error("The same run was given twice.");
    console.log(report(runs));
  } catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
  }
}
