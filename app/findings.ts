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

/** A wrong answer to a trip with a change, without ever asking what leaves any station between the two ends. */
export function skippedTheChange(r: PageResult): boolean {
  if (r.grade.right || r.truth.legs.length < 2) return false;
  const { from, to } = r.question;
  return departureCalls(r).every((s) => [from, to].includes(String(s.arguments.station)));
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
  if (skippedTheChange(r)) found.push("This trip needs a change, and it never asked which trains leave any station on the way.");
  if (repeats) found.push(`It made ${count(repeats, "call")} it had already made.`);
  if (ranOutOfSteps(r)) found.push("It was still looking things up when it reached the step limit.");
  return found;
}
