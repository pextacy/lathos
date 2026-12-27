import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { basename, join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { askAgent, ollamaUrl, warmModel } from "./agent.ts";
import { QUESTION_SETS, loadQuestions } from "./check-questions.ts";
import type { QuestionSet } from "./check-questions.ts";
import { VARIANTS } from "./config.ts";
import { parseRun } from "./contracts.ts";
import { measure, repeatedCallsOf, tokensOf, toolCallsOf } from "./metrics.ts";
import { grade, loadTimetable, solve } from "./solver.ts";
import { flushTracing, initTracing, withQuestion } from "./trace.ts";
import { codeVersion } from "./version.ts";
import type { Question, QuestionResult, RunFile, Timetable } from "./types.ts";

const ROOT = join(import.meta.dirname, "..");
const RUNS = join(ROOT, "runs");
const USAGE =
  'Usage: npm run run:all -- --variant baseline --note "..." [--set new|third] [--limit n] [--only q01,q02]\n' +
  "       npm run run:all -- --resume runs/x.json";

async function ollamaVersion(): Promise<string | null> {
  try {
    const response = await fetch(ollamaUrl("/api/version"), { signal: AbortSignal.timeout(5000) });
    return ((await response.json()) as { version?: string }).version ?? null;
  } catch {
    return null;
  }
}

function save(path: string, run: RunFile): void {
  const temp = `${path}.tmp`;
  writeFileSync(temp, JSON.stringify(run, null, 2) + "\n");
  renameSync(temp, path);
}

function select(all: Question[], limit?: string, only?: string): Question[] {
  let chosen = all;
  if (only !== undefined) {
    const ids = only.split(",").map((s) => s.trim());
    const unknown = ids.filter((id) => !all.some((q) => q.id === id));
    if (unknown.length) throw new Error(`Unknown question: ${unknown.join(", ")}`);
    chosen = all.filter((q) => ids.includes(q.id));
  }
  if (limit !== undefined) {
    if (!/^[1-9]\d*$/.test(limit)) throw new Error("--limit must be a whole number above 0");
    chosen = chosen.slice(0, Number(limit));
  }
  return chosen;
}

function loadRun(path: string, all: Question[], t: Timetable): { run: RunFile; questions: Question[] } {
  const run = parseRun(JSON.parse(readFileSync(path, "utf8")));
  if (basename(path) !== `${run.runId}.json`) throw new Error(`${path} does not hold run ${run.runId}.`);
  if (run.code !== codeVersion()) throw new Error("Cannot resume: the agent, tools, solver or data changed since the run started.");
  if (run.finishedAt !== null) throw new Error(`Run ${run.runId} is already finished.`);
  // In the order of the plan, which drop-timeouts.ts may have changed.
  const questions = select(all, undefined, run.planned.join(","))
    .sort((a, b) => run.planned.indexOf(a.id) - run.planned.indexOf(b.id));
  run.results.forEach((r, i) => {
    if (!isDeepStrictEqual(r.question, questions[i]) || !isDeepStrictEqual(r.truth, solve(t, r.question))) {
      throw new Error(`Cannot resume: ${r.question.id} or its true answer has changed since the run started.`);
    }
  });
  return { run, questions };
}

async function answer(t: Timetable, run: RunFile, question: Question): Promise<QuestionResult> {
  const conversationId = `${run.runId}-${question.id}`;
  const { config, runId } = run;
  const truth = solve(t, question);
  const { value, traceId } = await withQuestion(
    { questionId: question.id, questionType: question.type, runId, conversationId, config, input: question.text },
    async (h) => {
      const result = await askAgent(t, question.text, config, { from: question.from, home: question.to });
      const graded = grade(t, question, result.answer);
      h.finish(result, graded);
      return { result, graded };
    },
  );
  return { ...value.result, question, truth, grade: value.graded, traceId, conversationId };
}

function printResult(r: QuestionResult): void {
  const { input, output } = tokensOf(r);
  const repeats = repeatedCallsOf(r);
  console.log([
    r.question.id,
    r.question.type.padEnd(14),
    r.grade.right ? "right" : "WRONG",
    `${(r.durationMs / 1000).toFixed(1)} s`.padStart(8),
    `${toolCallsOf(r)} tool calls${repeats ? ` (${repeats} repeated)` : ""}`,
    `${input}+${output} tokens`,
    r.grade.right ? "" : `${r.grade.reason}: ${r.error ?? r.grade.detail}`,
  ].join("  ").trimEnd());
}

function printSummary(run: RunFile, planned: number): void {
  const m = measure(run);
  if (m.questions === 0) return;
  console.log(`\n${m.right.right} of ${m.right.total} right, ${m.failedLoops} failed loops`);
  console.log(`Median ${((m.medianMs ?? 0) / 1000).toFixed(1)} s, slowest ${(m.slowest!.ms / 1000).toFixed(1)} s (${m.slowest!.id})`);
  console.log(`${m.tokens.total} tokens, ${m.toolCalls.total} tool calls, ${m.repeatedCalls.calls} repeated`);
  if (m.questions < planned) console.log(`INCOMPLETE: ${m.questions} of ${planned} questions answered.`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      variant: { type: "string" }, note: { type: "string" }, limit: { type: "string" },
      only: { type: "string" }, set: { type: "string" }, resume: { type: "string" }, help: { type: "boolean" },
    },
  });
  if (values.help) return console.log(USAGE);

  const t = loadTimetable();
  const set = (values.set ?? "main") as QuestionSet;
  if (!QUESTION_SETS.includes(set)) throw new Error(`--set must be one of ${QUESTION_SETS.join(", ")}`);
  // A resumed run says itself which set it is from.
  const all = values.resume === undefined ? loadQuestions(set) : QUESTION_SETS.flatMap((s) => loadQuestions(s));
  const version = await ollamaVersion();
  if (!version) throw new Error(`Ollama does not answer at ${ollamaUrl("")}.`);
  const machine: RunFile["machine"] = {
    platform: `${process.platform} ${process.arch}`,
    cpu: cpus()[0]?.model ?? "unknown",
    memoryGb: totalmem() / 2 ** 30,
    node: process.version,
    ollama: version,
  };
  const sentry = Boolean(process.env.SENTRY_DSN);

  let run: RunFile, questions: Question[], path: string;
  if (values.resume !== undefined) {
    if (Object.keys(values).length > 1) throw new Error("--resume keeps the run's own settings; give no other option.");
    path = values.resume;
    ({ run, questions } = loadRun(path, all, t));
    if (!isDeepStrictEqual(run.machine, machine)) throw new Error("Cannot resume: machine, Node or Ollama version differs.");
    if (run.sentry !== sentry) {
      throw new Error(`Cannot resume: the run was made with Sentry ${run.sentry ? "on; set" : "off; unset"} SENTRY_DSN.`);
    }
    run.note = `${run.note} [resumed after ${run.results.length} questions]`.trim();
  } else {
    const variant = values.variant ?? "baseline";
    if (!Object.hasOwn(VARIANTS, variant)) {
      throw new Error(`Unknown variant ${variant}. Known: ${Object.keys(VARIANTS).join(", ")}`);
    }
    questions = select(all, values.limit, values.only);
    const startedAt = new Date().toISOString();
    const partial = questions.length < all.length;
    const runId = `${startedAt.slice(0, 19).replaceAll(":", "-")}-${variant}${set === "main" ? "" : `-${set}`}${partial ? "-partial" : ""}`;
    path = join(RUNS, `${runId}.json`);
    run = {
      runId, startedAt, finishedAt: null, note: values.note ?? "",
      code: codeVersion(), partial, planned: questions.map((q) => q.id),
      sentry, config: VARIANTS[variant]!, machine, results: [],
    };
  }

  console.log(`Run ${run.runId}: ${questions.length - run.results.length} questions to ask, model ${run.config.model}`);
  console.log("Warming the model (not traced) ...");
  await warmModel(run.config); // before Sentry starts, so it leaves no trace

  if (initTracing() !== sentry) throw new Error("Sentry did not start as SENTRY_DSN suggests.");
  console.log(sentry
    ? "Sentry is ON: each question is sent as a trace."
    : "Sentry is OFF: nothing is traced. Set SENTRY_DSN to turn it on.");

  let stop = false;
  let stoppedAt = 0;
  process.on("SIGINT", () => {
    // npm forwards the signal the terminal already sent, so one Ctrl-C can arrive twice.
    if (stop && Date.now() - stoppedAt < 500) return;
    if (stop) process.exit(130);
    stop = true;
    stoppedAt = Date.now();
    console.log("\nStopping after this question. Press Ctrl-C again to stop now.");
  });

  mkdirSync(RUNS, { recursive: true });
  // "wx" refuses to overwrite an existing run.
  if (values.resume === undefined) writeFileSync(path, JSON.stringify(run, null, 2) + "\n", { flag: "wx" });
  let checked = !sentry;
  try {
    for (const question of questions.slice(run.results.length)) {
      if (stop) break;
      const result = await answer(t, run, question);
      if (result.error && !(await ollamaVersion())) {
        throw new Error(`Ollama stopped answering during ${question.id}. That question was not saved; its trace may already be in Sentry.`);
      }
      // Checked once, on the first question: a refused DSN must not cost a whole run.
      if (!checked && !(await flushTracing())) {
        throw new Error(`Sentry did not accept the trace of ${question.id}, so the run stopped and that question was not saved.`);
      }
      checked = true;
      run.results.push(result);
      if (run.results.length === questions.length) run.finishedAt = new Date().toISOString();
      save(path, run);
      printResult(result);
    }
  } finally {
    if (!(await flushTracing())) {
      run.note += " [some traces were not delivered]";
      save(path, run);
    }
    printSummary(run, questions.length);
    console.log(`Saved ${path}`);
    if (run.finishedAt === null) console.log(`Continue with: npm run run:all -- --resume ${path}`);
  }
  if (run.finishedAt === null) process.exitCode = 1;
}

try {
  await main();
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
// A Sentry connection that never closes must not keep the next run waiting.
process.exit();
