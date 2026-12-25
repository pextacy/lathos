/** Solves every trip ahead of time into public/trips.json, so the site can plan any trip without a second solver. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadTimetable, solve } from "./solver.ts";
import { toClock, toService } from "./time.ts";
import type { PlanData, PlanLeg, PlanWay } from "./plan.ts";
import { tripKey } from "./plan.ts";

const t = loadTimetable();
const at = (station: string) => t.stations.indexOf(station);
const trips: PlanData["trips"] = {};
for (const serviceDay of ["weekday", "sunday"] as const) {
  for (const from of t.stations) {
    // The answer can only change when a train leaves, so those are the only times to solve.
    const leaves = [...new Set(t.trains.filter((x) => x.day === serviceDay).flatMap((x) => x.stops)
      .flatMap((s) => (s.station === from && s.depart ? [toService(s.depart)] : [])))].sort((a, b) => a - b);
    for (const to of t.stations) {
      if (from === to) continue;
      const ways: PlanWay[] = [];
      for (const time of leaves) {
        const truth = solve(t, { from, to, time: toClock(time), serviceDay });
        if (!truth.canGetHome) break;
        const legs = truth.legs.map((l): PlanLeg => [l.train, at(l.from), at(l.to), toService(l.depart), toService(l.arrive)]);
        const last = ways.at(-1);
        if (last && JSON.stringify(last[1]) === JSON.stringify(legs)) last[0] = time;
        else ways.push([time, legs]);
      }
      trips[tripKey(at(from), at(to), serviceDay)] = ways;
    }
  }
}
const data: PlanData = {
  stations: t.stations,
  change: t.stations.map((s) => t.changeMinutes[s]!),
  trains: t.trains.map((x) => [x.id, x.day, x.line, x.stops.map((s) => [at(s.station), s.arrive && toService(s.arrive), s.depart && toService(s.depart)])]) as PlanData["trains"],
  trips,
};
const dir = join(import.meta.dirname, "../public");
mkdirSync(dir, { recursive: true });
const text = JSON.stringify(data);
writeFileSync(join(dir, "trips.json"), text);
console.log(`public/trips.json: ${Object.keys(trips).length} trips, ${Math.round(text.length / 1024)} kB`);
