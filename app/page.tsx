import Link from "next/link";
import { firstTrouble } from "./analysis.ts";
import { RailMap } from "./components/rail-map.tsx";
import { Replay } from "./components/replay.tsx";
import { ScoreLines } from "./components/score-lines.tsx";
import { observations } from "./findings.ts";
import { WhichRun } from "./components/which-run.tsx";
import { REASONS } from "./format.ts";
import { bestRun, inOrder, mainRun, questionPath, rightIn, runName } from "./runs.ts";
import { traceRows } from "./trace.ts";

/** A confident mistake if there is one: the agent said yes, and its trains do not work. */
function example() {
  const results = inOrder(mainRun);
  return results.find((r) => !r.grade.right && r.answer?.canGetHome && r.truth.canGetHome) ?? results[0]!;
}

export default function Home() {
  const { results } = mainRun;
  const right = results.filter((r) => r.grade.right).length;
  const shown = example();
  const { reason } = shown.grade;
  return (
    <>
      <section className="opening hero">
        <div>
          <h1>Can I still get home tonight?</h1>
          <p className="lede">
            An AI agent answers that question for a small fictional railway. We know the timetable, so we know every
            time it is wrong.
          </p>
          <p className="actions">
            <Link className="button" href="/play/">Can you beat the agent?</Link>
            <Link href="/story/">One mistake in 60 seconds</Link>
            <Link href="/plan/">Plan your own trip</Link>
          </p>
        </div>
        <RailMap label="Map of the railway: the Coast, Valley and Hill lines meet at Crossgate, and Valley and Hill also at Fernhill" />
      </section>
      <section className="block">
        <h2 className="big">It got {right} of {results.length} right</h2>
        <p className="lede">Every stop is one question. A filled stop is a right answer. Pick any of them.</p>
        <WhichRun />
        {bestRun !== mainRun && (
          <p className="muted">With the best of the changes tried, {runName(bestRun)}, it got {rightIn(bestRun)}. <Link href="/compare/">Compare them</Link>, or see <Link href="/new/">how it did on questions it had never seen</Link>.</p>
        )}
        <ScoreLines run={mainRun} />
      </section>
      <section className="block">
        <h2 className="big">Watch it {reason === "ok" ? "find the way" : "go wrong"}</h2>
        <p className="lede">{shown.question.text}</p>
        <Replay rows={traceRows(shown)} trouble={firstTrouble(shown)} autoPlay />
        <p>
          {reason !== "ok" && <><strong className="wrong">Wrong.</strong> {REASONS[reason]}. </>}
          {observations(shown).join(" ")}{" "}
          <Link href={questionPath(mainRun, shown)}>Open this question</Link>
        </p>
      </section>
      <section className="block prose">
        <h2 className="big">Why a railway?</h2>
        <p>
          Lathos is Greek for mistake. To study mistakes you have to know when one happens, and with most questions people
          ask an AI, nobody checks.
        </p>
        <p>
          Here everything can be checked. We made up the railway, so a short program can work out every trip. When it
          and the agent disagree, the agent is wrong, and its steps are there to read.
        </p>
        <p><Link href="/how-it-works/">How it works</Link></p>
      </section>
    </>
  );
}
