import { isDeepStrictEqual } from "node:util";
import { callKey } from "./tools.ts";
import { QUESTION_TYPES } from "./types.ts";
import type { AgentConfig, Grade, QuestionResult, QuestionType, RunFile } from "./types.ts";

export interface Share { right: number; total: number }
export interface Spread { median: number | null; total: number }

export interface Metrics {
  questions: number;
  right: Share;
  byType: Record<QuestionType, Share>;
  /** Only reasons that occur, "ok" included. */
  byReason: Partial<Record<Grade["reason"], number>>;
  medianMs: number | null;
  slowest: { id: string; ms: number } | null;
  tokens: Spread;
  inputTokens: Spread;
  outputTokens: Spread;
  toolCalls: Spread;
  /** Executed calls with the same name and arguments as an earlier call in the same question. */
  repeatedCalls: { calls: number; questions: number };
  arrival: { matches: number; differs: number; notApplicable: number };
  failedLoops: number;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

function spread(values: number[]): Spread {
  return { median: median(values), total: sum(values) };
}

function toolSteps(r: QuestionResult) {
  return r.steps.filter((s) => s.kind === "tool");
}

export function tokensOf(r: QuestionResult): { input: number; output: number } {
  const chats = r.steps.filter((s) => s.kind === "chat");
  return { input: sum(chats.map((s) => s.inputTokens)), output: sum(chats.map((s) => s.outputTokens)) };
}

export function toolCallsOf(r: QuestionResult): number {
  return toolSteps(r).length;
}

export function repeatedCallsOf(r: QuestionResult): number {
  const keys = toolSteps(r).map(callKey);
  return keys.length - new Set(keys).size;
}

function share(results: QuestionResult[]): Share {
  return { right: results.filter((r) => r.grade.right).length, total: results.length };
}

export function measure(run: RunFile): Metrics {
  const results = run.results;
  const byReason: Metrics["byReason"] = {};
  for (const { grade } of results) byReason[grade.reason] = (byReason[grade.reason] ?? 0) + 1;

  let slowest: Metrics["slowest"] = null;
  for (const r of results) {
    if (!slowest || r.durationMs > slowest.ms) slowest = { id: r.question.id, ms: r.durationMs };
  }

  const tokens = results.map(tokensOf);
  const repeats = results.map(repeatedCallsOf);
  const arrivals = results.map((r) => r.grade.arrivalMatches);
  return {
    questions: results.length,
    right: share(results),
    byType: Object.fromEntries(
      QUESTION_TYPES.map((t) => [t, share(results.filter((r) => r.question.type === t))]),
    ) as Metrics["byType"],
    byReason,
    medianMs: median(results.map((r) => r.durationMs)),
    slowest,
    tokens: spread(tokens.map((t) => t.input + t.output)),
    inputTokens: spread(tokens.map((t) => t.input)),
    outputTokens: spread(tokens.map((t) => t.output)),
    toolCalls: spread(results.map(toolCallsOf)),
    repeatedCalls: { calls: sum(repeats), questions: repeats.filter((n) => n > 0).length },
    arrival: {
      matches: arrivals.filter((a) => a === true).length,
      differs: arrivals.filter((a) => a === false).length,
      notApplicable: arrivals.filter((a) => a === null).length,
    },
    failedLoops: results.filter((r) => r.error !== null).length,
  };
}

/** Reasons why two runs must not be compared; empty when they may be. */
export function comparisonProblems(a: RunFile, b: RunFile): string[] {
  const problems: string[] = [];
  for (const run of [a, b]) {
    if (run.finishedAt === null) problems.push(`${run.runId} is incomplete`);
  }
  if (a.config.model !== b.config.model) {
    problems.push(`different model: ${a.config.model} and ${b.config.model}`);
  }
  if (a.config.temperature !== b.config.temperature) {
    problems.push(`different temperature: ${a.config.temperature} and ${b.config.temperature}`);
  }
  const idsA = a.results.map((r) => r.question.id);
  const idsB = b.results.map((r) => r.question.id);
  if (!isDeepStrictEqual([...idsA].sort(), [...idsB].sort())) {
    problems.push(`different questions: ${idsA.length} and ${idsB.length} answered, not the same set`);
  } else if (!isDeepStrictEqual(idsA, idsB)) {
    problems.push("questions asked in a different order");
  }
  const changedText: string[] = [];
  const changedTruth: string[] = [];
  for (const [ra, rb] of pairs(a, b)) {
    if (!isDeepStrictEqual(ra.question, rb.question)) changedText.push(ra.question.id);
    else if (!isDeepStrictEqual(ra.truth, rb.truth)) changedTruth.push(ra.question.id);
  }
  if (changedText.length) problems.push(`question content differs: ${changedText.join(", ")}`);
  if (changedTruth.length) {
    problems.push(`true answer differs, so the timetable or solver changed: ${changedTruth.join(", ")}`);
  }
  return problems;
}

function pairs(a: RunFile, b: RunFile): [QuestionResult, QuestionResult][] {
  const byId = new Map(b.results.map((r) => [r.question.id, r]));
  return a.results.flatMap((r) => {
    const other = byId.get(r.question.id);
    return other ? [[r, other] as [QuestionResult, QuestionResult]] : [];
  });
}

/** Config fields that differ, apart from the variant's name. */
export function configDifferences(a: RunFile, b: RunFile): (keyof AgentConfig)[] {
  const keys = new Set([...Object.keys(a.config), ...Object.keys(b.config)]) as Set<keyof AgentConfig>;
  return [...keys].filter((k) => k !== "variant" && !isDeepStrictEqual(a.config[k], b.config[k]));
}

/** Result of each different call. Only the first of identical calls counts: a repeat may get a notice instead. */
function firstResults(r: QuestionResult): Map<string, string> {
  const results = new Map<string, string>();
  for (const s of toolSteps(r)) {
    const key = callKey(s);
    if (!results.has(key)) results.set(key, s.result);
  }
  return results;
}

/** Questions where the same tool call returned something else: the tools or the timetable changed. */
export function toolResultDifferences(a: RunFile, b: RunFile): string[] {
  const before = new Map(a.results.flatMap((r) => [...firstResults(r)]));
  return b.results
    .filter((r) => [...firstResults(r)].some(([key, result]) => (before.get(key) ?? result) !== result))
    .map((r) => r.question.id);
}

export interface Changes {
  shared: number;
  identicalAnswers: number;
  wrongToRight: string[];
  rightToWrong: string[];
  /** Same grade, different answer. */
  otherAnswerChanges: string[];
}

export function sameAnswer(a: QuestionResult, b: QuestionResult): boolean {
  return isDeepStrictEqual(a.answer, b.answer);
}

export function changes(a: RunFile, b: RunFile): Changes {
  const out: Changes = {
    shared: 0, identicalAnswers: 0, wrongToRight: [], rightToWrong: [], otherAnswerChanges: [],
  };
  for (const [ra, rb] of pairs(a, b)) {
    const same = sameAnswer(ra, rb);
    out.shared++;
    if (same) out.identicalAnswers++;
    if (!ra.grade.right && rb.grade.right) out.wrongToRight.push(ra.question.id);
    else if (ra.grade.right && !rb.grade.right) out.rightToWrong.push(ra.question.id);
    else if (!same) out.otherAnswerChanges.push(ra.question.id);
  }
  return out;
}
