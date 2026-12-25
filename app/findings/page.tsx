import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { repeatedCallsOf } from "../../src/metrics.ts";
import type { PageResult } from "../../src/types.ts";
import { WhichRun } from "../components/which-run.tsx";
import { Stops } from "../components/stops.tsx";
import { ranOutOfSteps, repeatedItself, skippedTheChange, usedWrongTable } from "../findings.ts";
import { count } from "../format.ts";
import { inOrder, latestRun, questionPath } from "../runs.ts";

export const metadata: Metadata = { title: "Findings" };

const results = inOrder(latestRun);

interface Props { title: string; found: PageResult[]; example?: PageResult; children: ReactNode }

function Finding({ title, found, example, children }: Props) {
  if (found.length === 0) return null;
  return (
    <section className="finding">
      <p className="figure">{found.length}<small>of {results.length} questions</small></p>
      <div>
        <h2 className="big">{title}</h2>
        {children}
        {example && (
          <p className="example">
            <Link href={questionPath(latestRun, example)}>{example.question.from} to {example.question.to}, {example.question.time}</Link>:{" "}
            {example.grade.detail}
          </p>
        )}
        <Stops run={latestRun} results={found} />
      </div>
    </section>
  );
}

function timeOf(kind: "chat" | "tool"): number {
  return results.flatMap((r) => r.steps).reduce((sum, s) => sum + (s.kind === kind ? s.durationMs : 0), 0);
}

export default function FindingsPage() {
  const skipped = results.filter(skippedTheChange);
  const repeated = results.filter(repeatedItself);
  const repeats = repeated.reduce((sum, r) => sum + repeatedCallsOf(r), 0);
  const wrongTable = results.filter(usedWrongTable);
  const luckyRight = wrongTable.filter((r) => r.grade.right).length;
  const model = timeOf("chat"), tools = timeOf("tool");
  return (
    <>
      <h1>Where it goes wrong</h1>
      <p className="lede">
        The answer only says right or wrong. The steps before it show where it went off. One question can appear under more than one finding.
      </p>
      <WhichRun />
      <Finding title="It forgets the second train" found={skipped} example={skipped.find((r) => r.grade.reason === "does_not_connect")}>
        <p>
          These trips need a change. The agent never asked which trains leave any station on the way. It worked without
          the list it needed for the second train.
        </p>
      </Finding>
      <Finding title="It never stops looking" found={results.filter(ranOutOfSteps)}>
        <p>
          The agent may take {latestRun.config.maxSteps} turns. Here it was still looking up trains when they ran out, and
          the person got no answer at all.
        </p>
      </Finding>
      <Finding title="It asks the same thing again" found={repeated}>
        <p>
          In these questions the agent repeated a lookup word for word, {count(repeats, "time")} in total.{" "}
          {latestRun.config.repeatNotice
            ? "The tool replied that the call had already been made, and a turn was gone."
            : "The timetable does not change during a question, so the second reply is the same as the first and a turn is gone."}
        </p>
      </Finding>
      <Finding title="It opens the wrong timetable" found={wrongTable} example={wrongTable.find((r) => r.grade.reason === "wrong_day")}>
        <p>
          Trains after midnight belong to the evening before, and Sunday has its own table. In these questions the agent
          read the other day&apos;s table at least once.
          {luckyRight > 0 && ` ${count(luckyRight, "answer")} still came out right. A score alone would never show that.`}
        </p>
      </Finding>
      <section className="finding">
        <p className="figure">{(model / 60_000).toFixed(0)}<small>minutes of model time</small></p>
        <div>
          <h2 className="big">The time goes into deciding</h2>
          <p>
            Over all {results.length} questions the tools needed {(tools / 1000).toFixed(2)} seconds together. Faster tools
            would change nothing. Fewer turns would.
          </p>
        </div>
      </section>
      <p className="actions"><Link href="/insights/">See the patterns over all questions</Link></p>
    </>
  );
}
