import type { Metadata } from "next";
import { RunQuestions } from "../../components/run-questions.tsx";
import { findRun, runs } from "../../runs.ts";

export const metadata: Metadata = { title: "Questions" };
export const dynamicParams = false;
export const generateStaticParams = () => runs.map((r) => ({ run: r.runId }));

export default async function RunPage({ params }: { params: Promise<{ run: string }> }) {
  return <RunQuestions run={findRun((await params).run)} />;
}
