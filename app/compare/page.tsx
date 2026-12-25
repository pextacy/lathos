import type { Metadata } from "next";
import { tokensOf } from "../../src/metrics.ts";
import { Compare } from "../components/compare.tsx";
import { REASONS } from "../format.ts";
import { bestRun, inOrder, mainRun, questionPath, runName, runs } from "../runs.ts";

export const metadata: Metadata = { title: "Compare" };

export default function ComparePage() {
  const sides = runs.map((run) => ({
    id: run.runId, name: runName(run), code: run.code, variant: run.config.variant,
    cells: Object.fromEntries(run.results.map((r) => {
      const { input, output } = tokensOf(r);
      return [r.question.id, {
        right: r.grade.right, reason: r.grade.reason === "ok" ? "Right answer" : REASONS[r.grade.reason],
        path: questionPath(run, r), ms: r.durationMs, tokens: input + output,
      }];
    })),
  }));
  const questions = inOrder(mainRun).map(({ question: q }) => ({ id: q.id, trip: `${q.from} to ${q.to}, ${q.time}` }));
  return (
    <>
      <h1>Did the change help?</h1>
      <p className="lede">A better score can hide answers that got worse. Here is every question, before and after.</p>
      <Compare sides={sides} questions={questions} first={runs.indexOf(mainRun)} second={runs.indexOf(bestRun)} />
    </>
  );
}
