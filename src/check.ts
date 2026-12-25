/** Compares a yes with the tool results of the same question. Knows no more than the agent has already been told. */
import { toClock, toService } from "./time.ts";
import type { Answer, Step, Stop } from "./types.ts";

/** Where the person is and lives, as the agent itself understood it. */
export interface Ends { from: string; home: string }

interface Seen { train: string; day: string; stops: Stop[] }

/** The first contradiction in plain words, or null when what the agent saw supports its route. */
export function contradiction(answer: Answer, steps: Step[], ends: Ends | null = null): string | null {
  if (!answer.canGetHome) return null;
  if (answer.trains.length === 0) return "You said yes, but named no train.";

  const opened = new Map<string, Seen>();
  const change = new Map<string, number>();
  for (const s of steps) {
    if (s.kind !== "tool" || s.error) continue;
    const reply = JSON.parse(s.result) as Partial<Seen> & { station?: string; minutes?: number };
    if (s.name === "stops" && reply.train && reply.stops) opened.set(reply.train, reply as Seen);
    if (s.name === "change_time" && reply.station && reply.minutes !== undefined) change.set(reply.station, reply.minutes);
  }

  const route: Seen[] = [];
  for (const named of answer.trains) {
    const id = named.trim().toUpperCase();
    const seen = opened.get(id);
    if (!seen) return `You named ${id}, but never looked at its stops.`;
    if (route.at(-1) !== seen) route.push(seen);
  }
  const other = route.find((r) => r.day !== route[0]!.day);
  if (other) return `${route[0]!.train} runs on the ${route[0]!.day} timetable and ${other.train} on the ${other.day} one.`;

  // Where the person can be, and since when. Unknown at the start when the agent did not say.
  let places: Map<string, number> | null = ends && new Map([[ends.from, -Infinity]]);
  for (const [i, train] of route.entries()) {
    const reached = ride(train, places, change);
    if (!reached) return whyNot(train, route[i - 1], places!, change);
    places = reached;
  }
  const last = route.at(-1)!;
  return ends && !places!.has(ends.home) ? `${last.train} does not take you to ${ends.home}.` : null;
}

const minutes = (change: Map<string, number>, station: string) => change.get(station) ?? 0;

/** The stations a train leads to from any of these places, or null when it cannot be boarded. */
function ride(train: Seen, places: Map<string, number> | null, change: Map<string, number>): Map<string, number> | null {
  const reached = new Map<string, number>();
  let aboard = false;
  for (const stop of train.stops) {
    if (aboard && stop.arrive) reached.set(stop.station, toService(stop.arrive));
    const since = places ? places.get(stop.station) : -Infinity;
    if (since !== undefined && stop.depart && toService(stop.depart) >= since + minutes(change, stop.station)) aboard = true;
  }
  return aboard ? reached : null;
}

function whyNot(train: Seen, before: Seen | undefined, places: Map<string, number>, change: Map<string, number>): string {
  if (!before) return `${train.train} does not leave from ${[...places.keys()][0]}.`;
  const late = train.stops
    .flatMap((s) => (s.depart && places.has(s.station) ? [{ station: s.station, depart: s.depart, arrive: places.get(s.station)! }] : []))
    .sort((a, b) => toService(b.depart) - b.arrive - (toService(a.depart) - a.arrive))[0];
  if (!late) return `${before.train} does not take you anywhere that ${train.train} leaves from.`;
  const need = change.get(late.station);
  return `${before.train} reaches ${late.station} at ${toClock(late.arrive)}, but ${train.train} leaves there at ${late.depart}${need ? `, and changing takes ${need} minutes` : ""}.`;
}
