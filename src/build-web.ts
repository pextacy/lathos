/** Collects complete runs into data/page.json, which the site is built from: the files named, or else every run in runs/. */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseRun } from "./contracts.ts";
import { loadTimetable, solve } from "./solver.ts";
import { toService } from "./time.ts";
import type { Leg, PageData, PageRun, Question, RunFile, Timetable } from "./types.ts";

const ROOT = join(import.meta.dirname, "..");
const RUNS = join(ROOT, "runs");

/** The last way home that evening, at whatever time it leaves. null when there never was one. */
function lastWayHome(t: Timetable, q: Question): Leg[] | null {
  const departures = t.trains
    .filter((train) => train.day === q.serviceDay)
    .flatMap((train) => train.stops)
    .flatMap((stop) => (stop.station === q.from && stop.depart ? [stop.depart] : []))
    .sort((a, b) => toService(b) - toService(a));
  for (const time of departures) {
    const truth = solve(t, { from: q.from, to: q.to, time, serviceDay: q.serviceDay });
    if (truth.canGetHome) return truth.legs;
  }
  return null;
}

function whySkipped(run: RunFile): string | null {
  if (run.finishedAt === null) return "not finished";
  if (run.partial) return `only ${run.planned.length} questions were chosen`;
  return null;
}

const named = [...new Set(process.argv.slice(2).map((f) => resolve(f)))];
const saved = existsSync(RUNS) ? readdirSync(RUNS).filter((f) => f.endsWith(".json")).sort() : [];
const files = named.length ? named : saved.map((f) => join(RUNS, f));

const runs: RunFile[] = [];
for (const file of files) {
  let skip: string | null;
  try {
    const run = parseRun(JSON.parse(readFileSync(file, "utf8")));
    skip = whySkipped(run);
    if (!skip) runs.push(run);
  } catch (error) {
    skip = `unreadable (${(error as Error).message})`;
  }
  if (skip && named.length) {
    console.error(`${file}: ${skip}. data/page.json was not changed.`);
    process.exit(1);
  }
  console.log(skip ? `skipped  ${basename(file)}: ${skip}` : `included ${basename(file)}`);
}
if (runs.length === 0) {
  console.error("No complete run to show. data/page.json was not changed.");
  process.exit(1);
}
runs.sort((a, b) => a.startedAt.localeCompare(b.startedAt));

const timetable = loadTimetable();
const pageRuns: PageRun[] = runs.map((run) => ({
  ...run,
  results: run.results.map((r) => {
    // If the timetable changed after the run was saved, the last train would not belong to it.
    const now = solve(timetable, r.question);
    const same = now.canGetHome === r.truth.canGetHome && now.arrival === r.truth.arrival;
    return same ? { ...r, lastWayHome: lastWayHome(timetable, r.question) } : r;
  }),
}));

const page: PageData = { runs: pageRuns };
writeFileSync(join(ROOT, "data/page.json"), JSON.stringify(page) + "\n");
console.log(`data/page.json: ${runs.length} complete run${runs.length === 1 ? "" : "s"}`);
