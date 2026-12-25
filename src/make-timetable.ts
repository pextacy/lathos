/** Writes data/timetable.json. Same seed, same file: node src/make-timetable.ts */
import { writeFileSync } from "node:fs";
import { toClock, toService } from "./time.ts";
import type { ServiceDay, Stop, Timetable, Train } from "./types.ts";

let state = 2;
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let x = Math.imul(state ^ (state >>> 15), 1 | state);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
}
const between = (low: number, high: number) => low + Math.floor(random() * (high - low + 1));

const lines = [
  { name: "Coast", stations: ["Harbour", "Saltmarsh", "Crossgate", "Eastwick"], minutes: [7, 9, 8] },
  { name: "Valley", stations: ["Crossgate", "Oldtown", "Fernhill", "Millbrook"], minutes: [6, 8, 11] },
  { name: "Hill", stations: ["Crossgate", "Fernhill", "Ashby"], minutes: [10, 12] },
];

/** First departure, then the late trains by hand. "00:52 Crossgate" ends early, at Crossgate. */
interface Service { line: string; from: string; day: ServiceDay; first: string; late: string[] }
const services: Service[] = [
  { day: "weekday", line: "Coast", from: "Harbour", first: "05:02", late: ["23:04", "23:29", "23:56", "00:24", "00:52 Crossgate"] },
  { day: "weekday", line: "Coast", from: "Eastwick", first: "05:11", late: ["23:08", "23:34", "00:03", "00:33", "01:00 Crossgate"] },
  { day: "weekday", line: "Valley", from: "Crossgate", first: "05:06", late: ["22:58", "23:26", "23:51", "00:18", "00:46", "01:14 Fernhill"] },
  { day: "weekday", line: "Valley", from: "Millbrook", first: "04:58", late: ["23:02", "23:31", "23:59", "00:27", "00:55 Fernhill"] },
  { day: "weekday", line: "Hill", from: "Crossgate", first: "05:19", late: ["23:10", "23:38", "00:08", "00:36", "01:09"] },
  { day: "weekday", line: "Hill", from: "Ashby", first: "05:08", late: ["23:12", "23:41", "00:13", "00:44"] },
  { day: "sunday", line: "Coast", from: "Harbour", first: "06:07", late: ["23:02", "23:37", "00:11 Crossgate"] },
  { day: "sunday", line: "Coast", from: "Eastwick", first: "06:21", late: ["23:05", "23:39", "00:14 Crossgate"] },
  { day: "sunday", line: "Valley", from: "Crossgate", first: "06:14", late: ["23:22", "23:58", "00:31 Fernhill"] },
  { day: "sunday", line: "Valley", from: "Millbrook", first: "06:03", late: ["22:57", "23:33", "00:05 Fernhill"] },
  { day: "sunday", line: "Hill", from: "Crossgate", first: "06:33", late: ["23:12", "23:48", "00:24"] },
  { day: "sunday", line: "Hill", from: "Ashby", first: "06:16", late: ["23:08", "23:44", "00:16"] },
];

function headway(minute: number, day: ServiceDay): number {
  if (day === "sunday") return minute < 19 * 60 ? between(24, 32) : between(28, 37);
  return minute < 19 * 60 ? between(15, 20) : between(20, 29);
}

/** Generated departures up to the first late train, keeping every gap between 15 and 40 minutes. */
function departures(service: Service): { at: number; end?: string }[] {
  const late = service.late.map((entry) => {
    const [clock, end] = entry.split(" ");
    return { at: toService(clock!), end };
  });
  const lateStart = late[0]!.at;
  const early: { at: number }[] = [];
  let at = toService(service.first);
  while (lateStart - at >= 15) {
    early.push({ at });
    const left = lateStart - at;
    if (left <= 40) break;
    const gap = headway(at, service.day);
    at += left - gap < 15 ? Math.floor(left / 2) : gap;
  }
  return [...early, ...late];
}

// Ids are dealt from a shuffled pool so that they say nothing about day, line or time.
const ids = Array.from({ length: 900 }, (_, i) => `T${100 + i}`);
for (let i = ids.length - 1; i > 0; i--) {
  const j = between(0, i);
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
}

const trains: Train[] = [];
for (const service of services) {
  const line = lines.find((l) => l.name === service.line)!;
  const back = line.stations[0] !== service.from;
  const stations = back ? line.stations.toReversed() : line.stations;
  const minutes = back ? line.minutes.toReversed() : line.minutes;
  for (const { at, end } of departures(service)) {
    const calls = end ? stations.slice(0, stations.indexOf(end) + 1) : stations;
    const stops: Stop[] = [];
    let now = at;
    calls.forEach((station, i) => {
      if (i > 0) now += minutes[i - 1]! + between(0, 2);
      const arrive = i === 0 ? null : toClock(now);
      if (i > 0) now += between(1, 2);
      stops.push({ station, arrive, depart: i === calls.length - 1 ? null : toClock(i === 0 ? at : now) });
    });
    trains.push({ id: ids.pop()!, line: line.name, day: service.day, stops });
  }
}

const stations = [...new Set(lines.flatMap((l) => l.stations))];
const table: Timetable = {
  stations,
  lines: lines.map(({ name, stations }) => ({ name, stations })),
  changeMinutes: Object.fromEntries(stations.map((s) => [s, 4])),
  trains,
};

const { trains: _, ...head } = table;
const json = JSON.stringify(head, null, 2).replace(/\n}$/, `,\n  "trains": [\n${trains.map((t) => "    " + JSON.stringify(t)).join(",\n")}\n  ]\n}\n`);
writeFileSync(new URL("../data/timetable.json", import.meta.url), json);
console.log(`${trains.length} trains written`);
