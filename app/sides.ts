import { tokensOf } from "../src/metrics.ts";
import type { PageRun } from "../src/types.ts";
import type { Asked, Side } from "./components/compare.tsx";
import { REASONS } from "./format.ts";
import { inOrder, questionPath, runName } from "./runs.ts";

export const sideOf = (run: PageRun): Side => ({
  id: run.runId, name: runName(run), code: run.code, variant: run.config.variant,
  cells: Object.fromEntries(run.results.map((r) => {
    const { input, output } = tokensOf(r);
    return [r.question.id, {
      right: r.grade.right, reason: r.grade.reason === "ok" ? "Right answer" : REASONS[r.grade.reason],
      path: questionPath(run, r), ms: r.durationMs, tokens: input + output,
    }];
  })),
});

export const askedIn = (run: PageRun): Asked[] =>
  inOrder(run).map(({ question: q }) => ({ id: q.id, trip: `${q.from} to ${q.to}, ${q.time}` }));
