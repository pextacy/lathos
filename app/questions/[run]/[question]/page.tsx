import type { Metadata } from "next";
import Link from "next/link";
import { tokensOf, toolCallsOf } from "../../../../src/metrics.ts";
import { checkClaim, firstTrouble, spansOf } from "../../../analysis.ts";
import type { PageResult } from "../../../../src/types.ts";
import { Answers, Verdict } from "../../../components/answers.tsx";
import { Part } from "../../../components/part.tsx";
import { RailMap } from "../../../components/rail-map.tsx";
import { Replay } from "../../../components/replay.tsx";
import { Spans } from "../../../components/spans.tsx";
import { observations } from "../../../findings.ts";
import { parting } from "../../../parting.ts";
import { REASONS, count, number, seconds } from "../../../format.ts";
import { findRun, inOrder, questionPath, runName, runPath, allRuns } from "../../../runs.ts";
import { traceRows, tripView } from "../../../trace.ts";

export const dynamicParams = false;
export const generateStaticParams = () =>
  allRuns.flatMap((run) => run.results.map((r) => ({ run: run.runId, question: r.question.id })));

interface Props { params: Promise<{ run: string; question: string }> }

async function load(params: Props["params"]) {
  const { run: runId, question } = await params;
  const run = findRun(runId);
  const results = inOrder(run);
  const index = results.findIndex((r) => r.question.id === question);
  return { run, result: results[index]!, previous: results[index - 1], next: results[index + 1] };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { question: q } = (await load(params)).result;
  return { title: `${q.from} to ${q.to}, ${q.time}` };
}

/** The first step at which two runs differ: everything after it can only follow from there. */
function partingText(here: PageResult, there: PageResult): string {
  const p = parting(here, there);
  if (!p) return "Same calls and replies as here.";
  return p.sameCall ? `Call ${p.call} is the same, but the tool replies differently.` : `They part at call ${p.call}: here ${p.here}, there ${p.there}.`;
}

export default async function QuestionPage({ params }: Props) {
  const { run, result, previous, next } = await load(params);
  const { question, grade, error, durationMs, traceId } = result;
  const { input, output } = tokensOf(result);
  const noticed = observations(result);
  const claim = grade.right ? [] : checkClaim(result);
  const others = allRuns.flatMap((other) => {
    const same = other === run ? undefined : other.results.find((r) => r.question.id === question.id);
    return same ? [{ run: other, result: same }] : [];
  });
  return (
    <>
      <div className="opening">
        <div>
          <Link href={runPath(run)}>All questions</Link>
          <h1 className="question">{question.text}</h1>
          <Verdict right={grade.right} />
        </div>
        <RailMap view={tripView(result)} label={`Map of the trip from ${question.from} to ${question.to}`} />
      </div>
      <Answers result={result} />
      {grade.reason !== "ok" && (
        <Part title="What went wrong">
          <p>{REASONS[grade.reason]}.</p>
          <p className="muted">{error ?? grade.detail}</p>
        </Part>
      )}
      {claim.length > 0 && (
        <Part title="Its route, checked">
          <ol className="claim">
            {claim.map((c, i) => <li key={i}><b>{c.id}</b><span className={c.ok ? "right" : "wrong"}>{c.ok ? "Works" : "Fails"}</span><span>{c.text}</span></li>)}
          </ol>
        </Part>
      )}
      {noticed.length > 0 && (
        <Part title="What the steps show">
          <ul className="noticed">{noticed.map((text) => <li key={text}>{text}</li>)}</ul>
        </Part>
      )}
      <section className="block">
        <h2 className="big">How it got there</h2>
        <p className="lede">
          {count(toolCallsOf(result), "tool call")}, {seconds(durationMs)}, {number(input + output)} tokens.
        </p>
        <Replay rows={traceRows(result)} trouble={firstTrouble(result)} linked />
      </section>
      <section className="block">
        <h2 className="big">The same thing as a trace</h2>
        <p className="lede">
          The spans the agent&apos;s code records, rebuilt from the saved run. {traceId ? `Sentry trace ${traceId}.` : "Sentry was off during this run."}
        </p>
        <Spans spans={spansOf(run, result)} name={`${question.id}_${run.config.variant}`} />
      </section>
      {others.length > 0 && (
        <Part title="The same question in other runs">
          <ul className="noticed">
            {others.map((o) => (
              <li key={o.run.runId}>
                <Link href={questionPath(o.run, o.result)}>{runName(o.run)}</Link>: <Verdict right={o.result.grade.right} />{" "}
                <span className="muted">{o.result.grade.reason !== "ok" && `${REASONS[o.result.grade.reason]}. `}{count(toolCallsOf(o.result), "tool call")}, {seconds(o.result.durationMs)}. {partingText(result, o.result)}</span>
              </li>
            ))}
          </ul>
        </Part>
      )}
      <nav className="pager" aria-label="Other questions">
        {previous && <Link href={questionPath(run, previous)}>Previous question</Link>}
        {next && <Link className="next" href={questionPath(run, next)}>Next question</Link>}
      </nav>
    </>
  );
}
