import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadQuestions } from "../src/check-questions.ts";
import { board, lastWay, slack, wayAt } from "../src/plan.ts";
import type { PlanData } from "../src/plan.ts";
import { loadTimetable, solve } from "../src/solver.ts";
import { toClock, toService } from "../src/time.ts";

const d = JSON.parse(readFileSync(new URL("../public/trips.json", import.meta.url), "utf8")) as PlanData;
const t = loadTimetable();
const at = (s: string) => d.stations.indexOf(s);

test("the planner gives the solver's answer to all 40 questions", () => {
  for (const q of loadQuestions()) {
    const legs = wayAt(d, at(q.from), at(q.to), q.serviceDay, toService(q.time));
    assert.deepEqual(legs?.map((l) => l[0]) ?? [], solve(t, q).legs.map((l) => l.train), q.id);
  }
});

test("the planner agrees with the solver between departures too", () => {
  let checked = 0;
  for (const from of t.stations) for (const to of t.stations) {
    if (from === to) continue;
    for (const serviceDay of ["weekday", "sunday"] as const) for (const time of [247, 1201, 1387, 1443, 1489, 1530]) {
      const legs = wayAt(d, at(from), at(to), serviceDay, time);
      const truth = solve(t, { from, to, time: toClock(time), serviceDay });
      assert.equal(legs ? toClock(legs.at(-1)![4]) : null, truth.arrival, `${from} ${to} ${toClock(time)}`);
      checked++;
    }
  }
  assert.equal(checked, 672);
});

test("nothing leaves after the last way home, and no change is too short", () => {
  for (const [key, ways] of Object.entries(d.trips)) {
    const [from, to] = key.split("-").map(Number) as [number, number];
    const day = key.endsWith("sunday") ? "sunday" : "weekday";
    assert.equal(wayAt(d, from, to, day, lastWay(d, from, to, day)![0] + 1), null);
    for (const [, legs] of ways) assert.ok(slack(d, legs).every((m) => m >= 0), key);
  }
});

test("the board lists the next trains in order", () => {
  const next = board(d, at("Harbour"), "weekday", toService("23:10"));
  assert.equal(next[0]!.train, "T805");
  assert.ok(next.every((x, i) => i === 0 || x.at >= next[i - 1]!.at));
});
