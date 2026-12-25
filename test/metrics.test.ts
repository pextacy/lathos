import assert from "node:assert/strict";
import { test } from "node:test";
import { changes, comparisonProblems, configDifferences, measure, median, toolResultDifferences } from "../src/metrics.ts";
import { report } from "../src/report.ts";
import type { Answer, Grade, QuestionResult, QuestionType, RunFile, Step } from "../src/types.ts";

const chat = (inputTokens: number, outputTokens: number): Step => ({
  kind: "chat", startedMs: 0, durationMs: 1, inputTokens, outputTokens,
  content: "", toolCalls: [], finishReason: "stop",
});
const tool = (args: Record<string, unknown>, result = "x"): Step => ({
  kind: "tool", startedMs: 0, durationMs: 1, name: "departures", arguments: args, result, error: false,
});

function result(
  id: string, type: QuestionType, reason: Grade["reason"], durationMs: number, steps: Step[],
  arrivalMatches: boolean | null = null, error: string | null = null,
): QuestionResult {
  const answer: Answer | null = error ? null : { canGetHome: true, trains: ["T1"], arrival: "23:30" };
  return {
    question: { id, type, text: id, from: "A", to: "B", time: "23:00", calendarDay: "Monday", serviceDay: "weekday" },
    truth: { canGetHome: true, legs: [], arrival: "23:30" },
    grade: { right: reason === "ok", reason, detail: "", arrivalMatches },
    answer, error, steps, durationMs, traceId: null, conversationId: id,
  };
}

function run(runId: string, results: QuestionResult[]): RunFile {
  return {
    runId, startedAt: "2026-01-01T00:00:00.000Z", finishedAt: "2026-01-01T00:01:00.000Z", note: "", sentry: false,
    code: "00000000", partial: false, planned: results.map((r) => r.question.id),
    config: { variant: "baseline", model: "m", systemPrompt: "p", temperature: 0, seed: 1, numCtx: 1, think: false, maxSteps: 5, onwardStops: false, calendarDay: false, repeatNotice: false },
    machine: { platform: "p", cpu: "c", memoryGb: 1, node: "n", ollama: "o" },
    results,
  };
}

const sample = () => run("a", [
  result("q01", "direct", "ok", 1000, [
    chat(100, 10), tool({ station: "A", after: "23:00" }), tool({ after: "23:00", station: "A" }),
    tool({ station: "B", after: "23:00" }), chat(200, 20),
  ], true),
  result("q02", "direct", "already_left", 4000, [chat(50, 5), tool({ station: "A", after: "23:00" })]),
  result("q03", "sunday", "no_answer", 2000, [chat(40, 1)], null, "step limit"),
  result("q04", "change", "ok", 3000, [], false),
]);

test("median", () => {
  assert.equal(median([]), null);
  assert.equal(median([10, 9, 100]), 10);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("measures of one run", () => {
  const m = measure(sample());
  assert.deepEqual(m.right, { right: 2, total: 4 });
  assert.deepEqual(m.byType, {
    direct: { right: 1, total: 2 }, change: { right: 1, total: 1 }, after_midnight: { right: 0, total: 0 },
    sunday: { right: 0, total: 1 }, no: { right: 0, total: 0 },
  });
  assert.deepEqual(m.byReason, { ok: 2, already_left: 1, no_answer: 1 });
  assert.equal(m.medianMs, 2500);
  assert.deepEqual(m.slowest, { id: "q02", ms: 4000 });
  assert.deepEqual(m.tokens, { median: 48, total: 426 });
  assert.deepEqual(m.inputTokens, { median: 45, total: 390 });
  assert.deepEqual(m.outputTokens, { median: 3, total: 36 });
  assert.deepEqual(m.toolCalls, { median: 0.5, total: 4 });
  assert.deepEqual(m.arrival, { matches: 1, differs: 1, notApplicable: 2 });
  assert.equal(m.failedLoops, 1);
});

test("a repeat is the same call within one question, whatever the argument order", () => {
  assert.deepEqual(measure(sample()).repeatedCalls, { calls: 1, questions: 1 });
});

test("an empty run has no medians", () => {
  const m = measure(run("empty", []));
  assert.equal(m.medianMs, null);
  assert.equal(m.slowest, null);
  assert.deepEqual(m.tokens, { median: null, total: 0 });
});

test("identical runs are comparable and unchanged", () => {
  const a = sample(), b = { ...sample(), runId: "b" };
  assert.deepEqual(comparisonProblems(a, b), []);
  assert.deepEqual(configDifferences(a, b), []);
  assert.deepEqual(changes(a, b), {
    shared: 4, identicalAnswers: 4, wrongToRight: [], rightToWrong: [], otherAnswerChanges: [],
  });
});

test("changed grades and answers", () => {
  const a = sample(), b = sample();
  b.runId = "b";
  b.results[0]!.grade = { right: false, reason: "wrong_day", detail: "", arrivalMatches: null };
  b.results[1]!.grade = { right: true, reason: "ok", detail: "", arrivalMatches: true };
  b.results[1]!.answer = { canGetHome: true, trains: ["T2"], arrival: "23:40" };
  b.results[3]!.answer = { canGetHome: true, trains: ["T3"], arrival: "23:30" };
  assert.deepEqual(changes(a, b), {
    shared: 4, identicalAnswers: 2, wrongToRight: ["q02"], rightToWrong: ["q01"], otherAnswerChanges: ["q04"],
  });
  const text = report([a, b]);
  assert.match(text, /\| q01 \| direct \| right \| wrong: wrong_day \| yes \|/);
  assert.match(text, /\| q02 \| direct \| wrong: already_left \| right \| no \|/);
});

test("every run is compared with the first, not with the one before it", () => {
  const text = report(["a", "b", "c"].map((runId) => ({ ...sample(), runId })));
  assert.match(text, /### a -> b/);
  assert.match(text, /### a -> c/);
  assert.doesNotMatch(text, /### b -> c/);
});

test("runs that must not be compared", () => {
  const problem = (edit: (r: RunFile) => void) => {
    const b = sample();
    b.runId = "b";
    edit(b);
    assert.match(report([sample(), b]), /NOT COMPARABLE/);
    return comparisonProblems(sample(), b).join("; ");
  };
  assert.match(problem((r) => { r.config.model = "other"; }), /different model/);
  assert.match(problem((r) => { r.config.temperature = 1; }), /different temperature/);
  assert.match(problem((r) => { r.finishedAt = null; }), /b is incomplete/);
  assert.match(problem((r) => { r.results.pop(); }), /different questions/);
  assert.match(problem((r) => { r.results.reverse(); }), /different order/);
  assert.match(problem((r) => { r.results[0]!.question.text = "new"; }), /content differs: q01/);
  assert.match(problem((r) => { r.results[0]!.truth.arrival = "23:31"; }), /timetable or solver changed: q01/);
});

test("other differences are reported without refusing", () => {
  const b = sample();
  b.runId = "b";
  b.config.variant = "prompt";
  b.config.systemPrompt = "new";
  b.results[1]!.steps[1] = tool({ station: "A", after: "23:00" }, "y");
  assert.deepEqual(comparisonProblems(sample(), b), []);
  assert.deepEqual(configDifferences(sample(), b), ["systemPrompt"]);
  assert.deepEqual(toolResultDifferences(sample(), b), ["q02"]);
});

test("a repeat notice does not count as a changed tool result", () => {
  const repeated = (runId: string) => {
    const r = sample();
    r.runId = runId;
    r.results[0]!.steps[2] = tool({ after: "23:00", station: "A" }, "notice");
    return r;
  };
  assert.deepEqual(toolResultDifferences(repeated("a"), repeated("b")), []);
});

test("an incomplete run is shown as incomplete", () => {
  assert.match(report([{ ...sample(), finishedAt: null }]), /INCOMPLETE\*\*, 4 of 4 planned questions answered/);
});
