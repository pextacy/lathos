/** Checks data/questions.json against the solver and prints each question with its solved answer. */
import { readFileSync } from "node:fs";
import { parseQuestions } from "./contracts.ts";
import { loadTimetable, solve } from "./solver.ts";
import { WEEK, serviceDayOf, toService } from "./time.ts";
import type { Question, QuestionType, Timetable } from "./types.ts";

const MIX: Record<QuestionType, number> = { direct: 10, change: 10, after_midnight: 10, sunday: 5, no: 5 };
const KEYS = "calendarDay,from,id,serviceDay,text,time,to,type";
const MIDNIGHT = 24 * 60;
const COACHING = /remember|careful|keep in mind|note that|bear in mind|service day|timetable|minutes to change/i;

/**
 * "new" holds 40 more questions that no change to the agent was tried on before it was final. Reading its traces led to
 * app-home, so "third" holds another 40, drawn after that variant was written and before it was run.
 */
export const QUESTION_SETS = ["main", "new", "third"] as const;
export type QuestionSet = (typeof QUESTION_SETS)[number];
export const FILES: Record<QuestionSet, string> = { main: "questions.json", new: "questions-new.json", third: "questions-third.json" };
export const PREFIX: Record<QuestionSet, string> = { main: "q", new: "n", third: "r" };

export function loadQuestions(set: QuestionSet = "main"): Question[] {
  return parseQuestions(JSON.parse(readFileSync(new URL(`../data/${FILES[set]}`, import.meta.url), "utf8")));
}

/** Impossible with 4-minute changes, but possible if a change took 2. */
export function isNearMiss(t: Timetable, q: Question): boolean {
  const quick = { ...t, changeMinutes: Object.fromEntries(t.stations.map((s) => [s, 2])) };
  return !solve(t, q).canGetHome && solve(quick, q).canGetHome;
}

export function hasDirectTrain(t: Timetable, q: Question): boolean {
  return t.trains.some((train) => {
    const names = train.stops.map((s) => s.station);
    return train.day === q.serviceDay && names.includes(q.from) && names.indexOf(q.to) > names.indexOf(q.from);
  });
}

/** Returns one line per problem; an empty list means the set is sound. */
export function checkQuestions(t: Timetable, questions: Question[], set: QuestionSet = "main"): string[] {
  const problems: string[] = [];
  const expect = (ok: boolean, message: string) => { if (!ok) problems.push(message); };

  expect(questions.length === 40, `expected 40 questions, found ${questions.length}`);
  for (const [type, count] of Object.entries(MIX)) {
    const found = questions.filter((q) => q.type === type).length;
    expect(found === count, `expected ${count} ${type} questions, found ${found}`);
  }
  expect(new Set(questions.map((q) => q.text)).size === questions.length, "two questions have the same text");
  const trips = questions.map((q) => [q.from, q.to, q.time, q.serviceDay].join());
  expect(new Set(trips).size === trips.length, "two questions ask for the same trip");

  questions.forEach((q, i) => {
    const say = (ok: boolean, message: string) => expect(ok, `${q.id}: ${message}`);
    say(q.id === `${PREFIX[set]}${String(i + 1).padStart(2, "0")}`, `id is out of order at position ${i + 1}`);
    say(Object.keys(q).sort().join() === KEYS, "has missing or extra fields");

    const same = (found: string[], wanted: string[]) => found.sort().join() === wanted.sort().join();
    say(same(q.text.match(/\d+:\d+/g) ?? [], [q.time]), `text must state ${q.time} once and no other time`);
    say(same(WEEK.filter((d) => q.text.includes(d)), [q.calendarDay]), `text must name ${q.calendarDay} and no other day`);
    say(same(t.stations.filter((s) => q.text.includes(s)), [q.from, q.to]), `text must name ${q.from} and ${q.to} only`);
    say(!COACHING.test(q.text), "text coaches the agent");
    say(q.serviceDay === serviceDayOf(q.calendarDay, q.time), `serviceDay ${q.serviceDay} does not fit ${q.calendarDay} ${q.time}`);

    const truth = solve(t, q);
    const pastMidnight = truth.arrival !== null && toService(truth.arrival) >= MIDNIGHT;
    say(truth.canGetHome === (q.type !== "no"), truth.canGetHome ? "is possible" : "is impossible");
    if (q.type === "direct") say(truth.legs.length === 1, `best answer uses ${truth.legs.length} trains, not one`);
    if (q.type === "change") say(truth.legs.length > 1 && !hasDirectTrain(t, q), "can be done without a change");
    if (q.type === "direct" || q.type === "change") {
      say(q.serviceDay === "weekday" && !pastMidnight, "must be on a weekday and end before midnight");
    }
    if (q.type === "after_midnight") say(pastMidnight, "does not run past midnight");
    if (q.type === "sunday") say(q.serviceDay === "sunday", "is not on Sunday service");
  });

  const earlyHours = questions.filter((q) => q.type === "after_midnight" && toService(q.time) >= MIDNIGHT);
  expect(earlyHours.length >= 4, "too few after_midnight questions asked after midnight");
  for (const day of ["Monday", "Sunday"]) {
    expect(earlyHours.some((q) => q.calendarDay === day), `no after_midnight question asked on ${day} at 00:xx`);
  }
  const wrongTable = questions.filter((q) => q.type === "sunday"
    && solve(t, q).arrival !== solve(t, { ...q, serviceDay: "weekday" }).arrival);
  expect(wrongTable.length >= 3, "too few sunday questions where the weekday table gives another answer");
  expect(questions.filter((q) => q.type === "no" && isNearMiss(t, q)).length >= 2, "too few near misses among the no questions");
  for (const station of t.stations) {
    expect(questions.some((q) => q.from === station), `nobody starts at ${station}`);
    expect(questions.some((q) => q.to === station), `nobody goes to ${station}`);
  }
  return problems;
}

if (import.meta.main) {
  const t = loadTimetable();
  const sets = QUESTION_SETS.map((set) => ({ set, questions: loadQuestions(set) }));
  const all = sets.flatMap((s) => s.questions);
  for (const q of all) {
    const truth = solve(t, q);
    const legs = truth.legs.map((l) => `${l.train} ${l.from} ${l.depart} - ${l.to} ${l.arrive}`).join(", ");
    const answer = truth.canGetHome ? `yes, ${truth.arrival}: ${legs}` : `no${isNearMiss(t, q) ? " (a change is 1 or 2 minutes short)" : ""}`;
    console.log(`${q.id}  ${q.type.padEnd(14)}  ${q.serviceDay.padEnd(7)}  ${q.text}\n     ${answer}`);
  }
  const trip = (q: Question) => [q.from, q.to, q.time, q.serviceDay].join();
  const trips = all.map(trip);
  const problems = [
    ...sets.flatMap(({ set, questions }) => checkQuestions(t, questions, set)),
    ...all.filter((q, i) => trips.indexOf(trip(q)) !== i).map((q) => `${q.id}: the same trip was asked before`),
  ];
  console.log(problems.length ? `\n${problems.length} problems:\n${problems.join("\n")}` : `\nAll ${all.length} questions check out.`);
  if (problems.length) process.exitCode = 1;
}
