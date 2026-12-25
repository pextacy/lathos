import type { Metadata } from "next";
import { RunQuestions } from "../components/run-questions.tsx";
import { latestRun } from "../runs.ts";

export const metadata: Metadata = { title: "Questions" };

export default function QuestionsPage() {
  return <RunQuestions run={latestRun} />;
}
