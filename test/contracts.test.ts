import assert from "node:assert/strict";
import { test } from "node:test";
import { loadQuestions } from "../src/check-questions.ts";
import { VARIANTS } from "../src/config.ts";
import { parseQuestions, parseRun, parseTimetable } from "../src/contracts.ts";
import { loadTimetable } from "../src/solver.ts";
import type { QuestionResult, RunFile } from "../src/types.ts";

const questions = loadQuestions();

const result = (i: number): QuestionResult => ({
  question: questions[i]!,
  truth: { canGetHome: false, legs: [], arrival: null },
  grade: { right: true, reason: "ok", detail: "", arrivalMatches: null },
  answer: { canGetHome: false, trains: [], arrival: null },
  error: null,
  steps: [
    { kind: "chat", startedMs: 0, durationMs: 5, inputTokens: 10, outputTokens: 2, content: "", toolCalls: [], finishReason: "stop" },
    { kind: "tool", startedMs: 5, durationMs: 0, name: "stops", arguments: {}, result: "{}", error: false },
  ],
  durationMs: 5, traceId: null, conversationId: `r-${i}`,
});
const sample = (): RunFile => ({
  runId: "r", startedAt: "2026-01-01T00:00:00.000Z", finishedAt: "2026-01-01T00:01:00.000Z", note: "",
  code: "00000000", partial: true, planned: ["q01", "q02"], sentry: false, config: VARIANTS.baseline!,
  machine: { platform: "p", cpu: "c", memoryGb: 24, node: "n", ollama: "o" },
  results: [result(0), result(1)],
});
const broken = (edit: (r: any) => void) => () => {
  const r = structuredClone(sample());
  edit(r);
  parseRun(r);
};

test("a sound run is accepted unchanged", () => {
  assert.deepEqual(parseRun(sample()), sample());
});

test("a broken run is refused, naming the place", () => {
  assert.throws(broken((r) => { delete r.config.seed; }), /run\.config\.seed: expected a number, got nothing/);
  assert.throws(broken((r) => { r.results[1].grade.reason = "bad"; }), /run\.results\[1\]\.grade\.reason: expected one of/);
  assert.throws(broken((r) => { r.results[0].steps[0].inputTokens = null; }), /steps\[0\]\.inputTokens/);
  assert.throws(broken((r) => { r.results.pop(); }), /marked finished, but questions are missing/);
  assert.throws(broken((r) => { r.results.reverse(); }), /do not follow the planned questions/);
  assert.throws(broken((r) => { r.sentry = true; }), /trace ids do not fit/);
  assert.throws(() => parseRun(null), /run: expected an object/);
});

test("the first saved format is still read", () => {
  const { code: _c, partial: _p, planned: _q, config, ...rest } = sample();
  const { onwardStops: _o, calendarDay: _d, repeatNotice: _r, ...oldConfig } = config;
  const run = parseRun({ ...rest, config: oldConfig, note: "[partial: 2 of 40 questions: q01,q02] [code: d5b11afb] test" });
  assert.equal(run.code, "d5b11afb");
  assert.equal(run.partial, true);
  assert.deepEqual(run.planned, ["q01", "q02"]);
  assert.equal(run.config.onwardStops, false);
  const stopped = parseRun({ ...rest, config: oldConfig, finishedAt: null, note: "[code: d5b11afb] test" });
  assert.equal(stopped.planned.length, 40, "a full run that stopped early still planned 40");
});

test("broken data files are refused", () => {
  const t = loadTimetable();
  assert.throws(() => parseTimetable({ ...t, changeMinutes: {} }), /changeMinutes\.Harbour/);
  assert.throws(() => parseTimetable({ ...t, trains: [t.trains[0], t.trains[0]] }), /same id/);
  assert.throws(() => parseTimetable({ ...t, trains: [{ ...t.trains[0], stops: t.trains[0]!.stops.slice(1) }] }), /first stop has no arrival/);
  assert.throws(() => parseQuestions([{ ...questions[0], time: "24:10" }]), /questions\[0\]\.time: expected a clock time/);
});
