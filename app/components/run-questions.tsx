import Link from "next/link";
import { tokensOf, toolCallsOf } from "../../src/metrics.ts";
import { inOrder, questionPath, runName, runPath, allRuns } from "../runs.ts";
import type { PageRun } from "../../src/types.ts";
import { REASONS, TYPES } from "../format.ts";
import { QuestionList } from "./question-list.tsx";

export function RunQuestions({ run }: { run: PageRun }) {
  const rows = inOrder(run).map((r) => {
    const { input, output } = tokensOf(r);
    return {
      id: r.question.id,
      path: questionPath(run, r),
      time: r.question.time,
      day: r.question.calendarDay,
      trip: `${r.question.from} to ${r.question.to}`,
      right: r.grade.right,
      type: TYPES[r.question.type],
      reason: r.grade.reason === "ok" ? "Right answer" : REASONS[r.grade.reason],
      ms: r.durationMs, tokens: input + output, calls: toolCallsOf(r),
    };
  });
  return (
    <>
      <h1>Forty people want to get home</h1>
      <p className="lede">Open a question to see what the agent told them, and what the timetable says.</p>
      {allRuns.length > 1 && (
        <nav className="runs" aria-label="Run">
          {allRuns.map((r) => (
            <Link key={r.runId} href={runPath(r)} aria-current={r === run ? "page" : undefined}>{runName(r)}</Link>
          ))}
        </nav>
      )}
      <QuestionList rows={rows} name={run.runId} />
    </>
  );
}
