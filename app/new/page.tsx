import type { Metadata } from "next";
import Link from "next/link";
import { Compare } from "../components/compare.tsx";
import { ScoreLines } from "../components/score-lines.tsx";
import { bestRun, mainRun, newRuns, rightIn } from "../runs.ts";
import { REPO } from "../site.ts";
import { askedIn, sideOf } from "../sides.ts";

export const metadata: Metadata = { title: "New questions" };

const before = newRuns.findLast((r) => r.config.variant === "baseline")!;
const after = newRuns.findLast((r) => r.config.variant !== "baseline")!;

export default function NewPage() {
  return (
    <>
      <h1>Did it only learn the test?</h1>
      <p className="lede">
        The changes were made while looking at 40 questions. A better score on those proves little. So here are 40 others,
        drawn at random and never tried before the agent was final.
      </p>
      <p className="tally">
        <span>Before <b>{rightIn(before)}</b></span><span>After <b>{rightIn(after)}</b></span><span>of <b>{after.results.length}</b></span>
      </p>
      <p className="lede">On the first 40 it went from {rightIn(mainRun)} to {rightIn(bestRun)}.</p>
      <p className="muted">
        The questions and the rule that picked the setting were <a href={`${REPO}/commits/main/src/final.sh`}>public before these runs</a>.{" "}
        Questions that timed out because the laptop was asleep were asked again, whatever the setting. No other question was.
      </p>
      <p className="lede">Watch it answer one of them live, before and after.</p>
      <video controls preload="metadata" src="/demo.mp4" aria-label="Terminal recording: the agent answers the same question before and after the changes" />
      <section className="block"><h2 className="big">After the changes</h2><ScoreLines run={after} /></section>
      <section className="block"><h2 className="big">Before and after</h2><Compare sides={[before, after].map(sideOf)} questions={askedIn(before)} first={0} second={1} /></section>
      <p><Link href="/compare/">The same view for the first 40</Link></p>
    </>
  );
}
