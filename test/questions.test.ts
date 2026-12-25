import assert from "node:assert/strict";
import { test } from "node:test";
import { checkQuestions, isNearMiss, loadQuestions } from "../src/check-questions.ts";
import { grade, loadTimetable, solve } from "../src/solver.ts";
import { serviceDayOf } from "../src/time.ts";
import type { Question } from "../src/types.ts";

const t = loadTimetable();
const questions = loadQuestions();
const byId = (id: string) => questions.find((q) => q.id === id)!;
const withChange = (id: string, change: Partial<Question>) =>
  checkQuestions(t, questions.map((q) => (q.id === id ? { ...q, ...change } : q))).join("\n");

test("all 40 questions check out", () => {
  assert.deepEqual(checkQuestions(t, questions), []);
});

test("the solver agrees with ten answers written down from the timetable rows", () => {
  const fromRows: Record<string, [string | null, ...string[]]> = {
    q01: ["23:58", "T805"],
    q10: ["23:56", "T446"],
    q16: ["23:35", "T522", "T559"],
    q17: ["23:10", "T197", "T522"],
    q21: ["00:49", "T805", "T164"],
    q24: ["01:02", "T847", "T957"],
    q31: ["00:28", "T964", "T359"],
    q33: ["00:04", "T188", "T359"],
    q36: [null],
    q37: [null],
  };
  for (const [id, [arrival, ...trains]] of Object.entries(fromRows)) {
    // Two routes can tie (q16), so the itinerary is graded, not compared train by train.
    assert.equal(solve(t, byId(id)).arrival, arrival, id);
    const verdict = grade(t, byId(id), { canGetHome: arrival !== null, trains, arrival });
    assert.equal(verdict.right, true, `${id}: ${verdict.detail}`);
    if (arrival) assert.equal(verdict.arrivalMatches, true, id);
  }
});

test("the early hours belong to the evening before", () => {
  assert.equal(serviceDayOf("Monday", "00:20"), "sunday");
  assert.equal(serviceDayOf("Monday", "03:59"), "sunday");
  assert.equal(serviceDayOf("Monday", "04:00"), "weekday");
  assert.equal(serviceDayOf("Sunday", "00:20"), "weekday");
  assert.equal(serviceDayOf("Sunday", "23:00"), "sunday");
});

test("near misses are told apart from plain impossible trips", () => {
  assert.equal(isNearMiss(t, byId("q36")), true);
  assert.equal(isNearMiss(t, byId("q40")), false);
  assert.equal(isNearMiss(t, byId("q01")), false);
});

test("the checker notices a broken question", () => {
  assert.match(withChange("q01", { type: "no" }), /q01: is possible/);
  assert.match(withChange("q36", { type: "after_midnight" }), /q36: is impossible/);
  assert.match(withChange("q11", { type: "direct" }), /q11: best answer uses 2 trains/);
  assert.match(withChange("q01", { type: "change" }), /q01: can be done without a change/);
  assert.match(withChange("q26", { serviceDay: "weekday" }), /q26: serviceDay weekday does not fit/);
  assert.match(withChange("q01", { time: "23:11" }), /q01: text must state 23:11/);
  assert.match(withChange("q01", { calendarDay: "Monday" }), /q01: text must name Monday/);
  assert.match(withChange("q01", { to: "Ashby" }), /q01: text must name Harbour and Ashby/);
  assert.match(withChange("q01", { text: `${byId("q01").text} Remember that trains are rare.` }), /q01: text coaches/);
  assert.match(withChange("q01", { answer: "yes" } as Partial<Question>), /q01: has missing or extra fields/);
});
