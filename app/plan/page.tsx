import type { Metadata } from "next";
import { Planner } from "../components/planner.tsx";
import { inOrder, latestRun, questionPath } from "../runs.ts";

export const metadata: Metadata = { title: "Plan a trip" };

export default function PlanPage() {
  const asked = inOrder(latestRun).map((r) => ({
    from: r.question.from, to: r.question.to, time: r.question.time, day: r.question.calendarDay,
    path: questionPath(latestRun, r), right: r.grade.right,
  }));
  return (
    <>
      <h1>Can you get home?</h1>
      <p className="lede">Any trip, any time. These answers come from the program that checks the agent, not from the agent.</p>
      <Planner asked={asked} />
    </>
  );
}
