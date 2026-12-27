/**
 * Writes data/questions-new.json, or with "third" data/questions-third.json: 40 random trips, drawn once from a fixed seed.
 * The solver decides which kind each one is.
 */
import { writeFileSync } from "node:fs";
import { FILES, PREFIX, hasDirectTrain, isNearMiss, loadQuestions } from "./check-questions.ts";
import { loadTimetable, solve } from "./solver.ts";
import { WEEK, serviceDayOf, toClock, toService } from "./time.ts";
import type { CalendarDay, Question, QuestionType } from "./types.ts";

const set = process.argv[2] === "third" ? "third" : "new";
let state = set === "third" ? 20261227 : 20261226;
/** mulberry32: small, and the same on every machine. */
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let x = Math.imul(state ^ (state >>> 15), 1 | state);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
}
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

type Trip = Pick<Question, "from" | "to" | "time" | "calendarDay" | "serviceDay">;
const PHRASES: ((q: Trip) => string)[] = [
  (q) => `I'm stuck at ${q.from} and it's ${q.time} on ${q.calendarDay}. Any chance of a train home to ${q.to}?`,
  (q) => `${q.calendarDay}, ${q.time}. I'm at ${q.from}, I live in ${q.to}. Do I need a taxi or is there a train?`,
  (q) => `Is it too late to get from ${q.from} home to ${q.to}? It's ${q.calendarDay} and ${q.time}.`,
  (q) => `My shift at ${q.from} just ended. It's ${q.time}, ${q.calendarDay}. Can I get back to ${q.to} by train?`,
  (q) => `Party in ${q.from} went on for a while, it's ${q.time} on ${q.calendarDay} now. Will I still make it home to ${q.to}?`,
  (q) => `It's ${q.calendarDay}, ${q.time}. How do I get home to ${q.to} from ${q.from}, if I still can?`,
  (q) => `Home is ${q.to}, but right now I'm at ${q.from}. It's ${q.time} on ${q.calendarDay}. Can I get there tonight?`,
  (q) => `I'd like to go home to ${q.to} now. I'm at ${q.from}, it's ${q.calendarDay}, ${q.time}. Is that possible?`,
];

const t = loadTimetable();
const key = (q: Trip) => [q.from, q.to, q.time, q.serviceDay].join();
const used = new Set([...loadQuestions(), ...(set === "third" ? loadQuestions("new") : [])].map(key));

function draw(type: QuestionType, nearMiss: boolean | null, early: boolean | null, day?: CalendarDay): Question {
  for (;;) {
    const from = pick(t.stations), to = pick(t.stations), calendarDay = day ?? pick(WEEK);
    const time = toClock(1320 + Math.floor(random() * 190)); // 22:00 to 01:09
    if (from === to) continue;
    const trip: Trip = { from, to, time, calendarDay, serviceDay: serviceDayOf(calendarDay, time) };
    const truth = solve(t, trip);
    const past = truth.arrival !== null && toService(truth.arrival) >= 1440;
    const direct = truth.legs.length === 1;
    const q: Question = { id: "", type, text: "", ...trip };
    const fits = {
      direct: trip.serviceDay === "weekday" && direct && !past,
      change: trip.serviceDay === "weekday" && truth.legs.length > 1 && !past && !hasDirectTrain(t, q),
      after_midnight: past, sunday: trip.serviceDay === "sunday" && truth.canGetHome, no: !truth.canGetHome,
    }[type];
    if (!fits || used.has(key(trip))) continue;
    if (nearMiss !== null && isNearMiss(t, q) !== nearMiss) continue;
    if (early !== null && toService(time) >= 1440 !== early) continue;
    used.add(key(trip));
    return q;
  }
}

const questions = [
  ...Array.from({ length: 10 }, () => draw("direct", null, null)),
  ...Array.from({ length: 10 }, () => draw("change", null, null)),
  ...Array.from({ length: 10 }, (_, i) => draw("after_midnight", null, i % 2 === 1, i === 1 ? "Monday" : i === 3 ? "Sunday" : undefined)),
  ...Array.from({ length: 5 }, () => draw("sunday", null, null)),
  ...Array.from({ length: 5 }, (_, i) => draw("no", i < 2, null)),
].map((q, i): Question => ({ ...q, id: `${PREFIX[set]}${String(i + 1).padStart(2, "0")}`, text: PHRASES[i % PHRASES.length]!(q) }));
writeFileSync(new URL(`../data/${FILES[set]}`, import.meta.url), JSON.stringify(questions, null, 2) + "\n");
console.log(`data/${FILES[set]}: ${questions.length} questions`);
