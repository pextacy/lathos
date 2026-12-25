/** What the recorded steps say about an answer, beyond right and wrong. */
import { repeatedCallsOf } from "../src/metrics.ts";
import type { PageResult, ToolStep } from "../src/types.ts";
import { count } from "./format.ts";

export const repeatedItself = (r: PageResult): boolean => repeatedCallsOf(r) > 0;

const departureCalls = (r: PageResult): ToolStep[] =>
  r.steps.filter((s) => s.kind === "tool" && s.name === "departures" && !s.error) as ToolStep[];

/** The timetable a departures call really read; with calendar days, the tool names it itself. */
export function tableOf(step: ToolStep): string {
  const { timetable, day } = JSON.parse(step.result) as { timetable?: string; day?: string };
  return timetable ?? day ?? "";
}

export const ranOutOfSteps = (r: PageResult): boolean => r.error?.startsWith("Step limit") ?? false;

export const usedWrongTable = (r: PageResult): boolean =>
  departureCalls(r).some((s) => {
    const table = tableOf(s);
    return table !== "" && table !== r.question.serviceDay;
  });

/** A wrong answer to a trip with a change, without ever asking what leaves the station where the change is. */
export function skippedTheChange(r: PageResult): boolean {
  const changes = r.truth.legs.slice(1).map((leg) => leg.from);
  if (r.grade.right || changes.length === 0) return false;
  return !departureCalls(r).some((s) => changes.includes(String(s.arguments.station)));
}

const TABLES = { weekday: "Monday to Saturday", sunday: "Sunday" };

/** Plain sentences for one question. */
export function observations(r: PageResult): string[] {
  const { serviceDay } = r.question;
  const repeats = repeatedCallsOf(r);
  const found: string[] = [];
  if (usedWrongTable(r)) {
    const other = serviceDay === "sunday" ? "weekday" : "sunday";
    found.push(`It looked in the ${TABLES[other]} timetable. This trip runs on the ${TABLES[serviceDay]} one.`);
    if (r.grade.right) found.push("The answer was still right, so only the steps show the mistake.");
  }
  if (skippedTheChange(r)) found.push(`It never asked which trains leave ${r.truth.legs[1]!.from}, where the change is.`);
  if (repeats) found.push(`It made ${count(repeats, "call")} it had already made.`);
  if (ranOutOfSteps(r)) found.push("It was still looking things up when it reached the step limit.");
  return found;
}
