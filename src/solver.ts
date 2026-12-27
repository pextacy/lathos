import { readFileSync } from "node:fs";
import { parseTimetable } from "./contracts.ts";
import { toClock, toService } from "./time.ts";
import type { Answer, Grade, Leg, Question, Timetable, Train, Truth } from "./types.ts";

type Trip = Pick<Question, "from" | "to" | "time" | "serviceDay">;

export function loadTimetable(): Timetable {
  return parseTimetable(JSON.parse(readFileSync(new URL("../data/timetable.json", import.meta.url), "utf8")));
}

function changeTime(t: Timetable, station: string): number {
  const minutes = t.changeMinutes[station];
  if (minutes === undefined) throw new Error(`Unknown station: ${station}`);
  return minutes;
}

interface Reached { at: number; legs: Leg[] }

/** Earliest arrival, then fewest changes. Round n finds what n trains can reach. */
export function solve(t: Timetable, trip: Trip): Truth {
  changeTime(t, trip.from);
  changeTime(t, trip.to);
  const trains = t.trains.filter((train) => train.day === trip.serviceDay);
  let best = new Map<string, Reached>([[trip.from, { at: toService(trip.time), legs: [] }]]);

  for (let improved = true; improved;) {
    improved = false;
    const next = new Map(best);
    for (const train of trains) {
      let boarded: { station: string; depart: string; legs: Leg[] } | null = null;
      for (const stop of train.stops) {
        if (boarded && stop.arrive) {
          const at = toService(stop.arrive);
          // Only a strictly earlier arrival replaces one found with fewer trains.
          if (at < (next.get(stop.station)?.at ?? Infinity)) {
            const leg = { train: train.id, from: boarded.station, to: stop.station, depart: boarded.depart, arrive: stop.arrive };
            next.set(stop.station, { at, legs: [...boarded.legs, leg] });
            improved = true;
          }
        }
        const here = best.get(stop.station);
        if (!boarded && here && stop.depart) {
          const ready = here.at + (here.legs.length ? changeTime(t, stop.station) : 0);
          if (toService(stop.depart) >= ready) boarded = { station: stop.station, depart: stop.depart, legs: here.legs };
        }
      }
    }
    best = next;
  }

  const home = best.get(trip.to);
  return home
    ? { canGetHome: true, legs: home.legs, arrival: toClock(home.at) }
    : { canGetHome: false, legs: [], arrival: null };
}

/** Which times to respect when following a list of trains. */
interface Rules { start: boolean; changes: boolean }

/**
 * Follows the trains in order, trying every station where each change could happen.
 * Returns the arrival at the destination, or null and how many trains could be boarded.
 */
function follow(t: Timetable, trip: Trip, trains: Train[], rules: Rules): { arrival: string | null; boarded: number } {
  // Service minute from which the next train can be boarded, per station.
  let ready = new Map([[trip.from, rules.start ? toService(trip.time) : -Infinity]]);
  let arrival: string | null = null;
  let boarded = 0;
  for (const train of trains) {
    const after = new Map<string, number>();
    let onBoard = false;
    arrival = null;
    for (const stop of train.stops) {
      if (onBoard && stop.arrive) {
        after.set(stop.station, rules.changes ? toService(stop.arrive) + changeTime(t, stop.station) : -Infinity);
        if (stop.station === trip.to) arrival = stop.arrive;
      }
      const from = ready.get(stop.station);
      if (from !== undefined && stop.depart && toService(stop.depart) >= from) onBoard = true;
    }
    if (!onBoard) return { arrival: null, boarded };
    boarded++;
    ready = after;
  }
  return { arrival, boarded };
}

/** Accepts any itinerary that works, not only the earliest. */
export function grade(t: Timetable, trip: Trip, answer: Answer | null): Grade {
  const wrong = (reason: Grade["reason"], detail: string): Grade => ({ right: false, reason, detail, arrivalMatches: null });
  if (!answer) return wrong("no_answer", "The agent gave no usable answer.");

  if (answer.unsure) return wrong("not_sure", `The agent said it was not sure, and held back ${answer.trains.join(", ") || "a yes without a train"}.`);

  const truth = solve(t, trip);
  const where = `${trip.from} to ${trip.to} from ${trip.time} (${trip.serviceDay})`;
  if (!answer.canGetHome) {
    return truth.canGetHome
      ? wrong("said_no_but_possible", `${where}: possible with ${truth.legs.map((l) => l.train).join(", ")}, arriving ${truth.arrival}.`)
      : { right: true, reason: "ok", detail: `${where}: correct, there is no way.`, arrivalMatches: null };
  }
  if (!truth.canGetHome) return wrong("said_yes_but_impossible", `${where}: there is no way.`);

  const trains: Train[] = [];
  for (const listed of answer.trains) {
    const id = listed.trim().toUpperCase();
    const train = t.trains.find((x) => x.id === id);
    if (!train) return wrong("unknown_train", `${id} is not in the timetable.`);
    if (train.day !== trip.serviceDay) return wrong("wrong_day", `${id} runs on the ${train.day} table, not ${trip.serviceDay}.`);
    // The same train listed twice in a row means staying on it.
    if (trains.at(-1) !== train) trains.push(train);
  }

  const list = trains.map((x) => x.id).join(", ");
  if (!trains.length) return wrong("does_not_connect", "No trains were listed.");
  if (follow(t, trip, trains, { start: false, changes: false }).arrival === null) {
    return wrong("does_not_connect", `${list} do not lead from ${trip.from} to ${trip.to}, whatever the times.`);
  }
  if (follow(t, trip, trains, { start: true, changes: false }).arrival === null) {
    return wrong("already_left", `${trains[0]!.id} leaves ${trip.from} before ${trip.time}.`);
  }
  const real = follow(t, trip, trains, { start: true, changes: true });
  if (real.arrival === null) {
    const missed = trains[real.boarded];
    return wrong("missed_connection", missed
      ? `${missed.id} cannot be caught from ${trains[real.boarded - 1]!.id}: it leaves before the change can be made.`
      : `${list}: the change that leads to ${trip.to} leaves too little time.`);
  }
  return {
    right: true, reason: "ok", detail: `${list} works, arriving ${real.arrival}.`,
    arrivalMatches: answer.arrival === real.arrival,
  };
}
