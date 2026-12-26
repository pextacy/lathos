import type { Metadata } from "next";
import { Compare } from "../components/compare.tsx";
import { bestRun, mainRun, runs } from "../runs.ts";
import { askedIn, sideOf } from "../sides.ts";

export const metadata: Metadata = { title: "Compare" };

export default function ComparePage() {
  return (
    <>
      <h1>Did the change help?</h1>
      <p className="lede">A better score can hide answers that got worse. Here is every question, before and after.</p>
      <Compare sides={runs.map(sideOf)} questions={askedIn(mainRun)} first={runs.indexOf(mainRun)} second={runs.indexOf(bestRun)} />
    </>
  );
}
