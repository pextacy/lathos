/** The saved runs the site shows. Read once, on the server, while the pages are built. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseTimetable } from "../src/contracts.ts";
import { toService } from "../src/time.ts";
import type { PageData, PageResult, PageRun } from "../src/types.ts";

const read = (name: string): unknown => JSON.parse(readFileSync(join(process.cwd(), "data", name), "utf8"));

export const allRuns: PageRun[] = (read("page.json") as PageData).runs;
/** The first letter of the question ids says which set a run is on. */
const setOf = (run: PageRun) => run.results[0]?.question.id[0];
const SET_NAMES: Record<string, string> = { n: ", new questions", r: ", third set" };
/** Runs on the main 40 questions. */
export const runs = allRuns.filter((r) => setOf(r) === "q");
/** Runs on the 40 questions kept for the end. */
export const newRuns = allRuns.filter((r) => setOf(r) === "n");
/** Runs on the 40 questions drawn after the check was repaired. */
export const thirdRuns = allRuns.filter((r) => setOf(r) === "r");

/** The unchanged agent, which the pages about mistakes are about. */
export const mainRun = runs.findLast((r) => r.config.variant === "baseline") ?? runs.at(-1)!;

export const rightIn = (run: PageRun) => run.results.filter((r) => r.grade.right).length;
/** The most right answers. Chosen after the fact, so pages must say that it is the best of several. */
export const bestRun = runs.reduce((best, r) => (rightIn(r) > rightIn(best) ? r : best));

export const timetable = parseTimetable(read("timetable.json"));

const lines = new Map(timetable.trains.map((t) => [t.id, t.line]));
/** undefined when the timetable changed since the run. */
export const lineOf = (train: string): string | undefined => lines.get(train);

export function findRun(runId: string): PageRun {
  const run = allRuns.find((r) => r.runId === runId);
  if (!run) throw new Error(`No saved run ${runId}`);
  return run;
}

/** Unchanged repeats share a variant, so they are numbered, oldest first. */
export function runName(run: PageRun): string {
  const same = allRuns.filter((r) => r.config.variant === run.config.variant && setOf(r) === setOf(run));
  const name = same.length > 1 ? `${run.config.variant} ${same.indexOf(run) + 1}` : run.config.variant;
  return name + (SET_NAMES[setOf(run) ?? ""] ?? "");
}

/** Earliest in the evening first; 00:20 comes after 23:50. */
export const inOrder = (run: PageRun): PageResult[] =>
  run.results.toSorted((a, b) => toService(a.question.time) - toService(b.question.time));

export const runPath = (run: PageRun) => `/questions/${run.runId}/`;
export const questionPath = (run: PageRun, result: PageResult) => `${runPath(run)}${result.question.id}/`;
