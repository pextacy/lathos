import type { Metadata } from "next";
import Link from "next/link";
import { contradiction } from "../../src/check.ts";
import type { PageResult, PageRun } from "../../src/types.ts";
import { Part } from "../components/part.tsx";
import { inOrder, mainRun, questionPath, allRuns, runName } from "../runs.ts";

export const metadata: Metadata = { title: "Caught without the answer" };

/** A yes that was held back was not given. */
const saidYes = (r: PageResult) => Boolean(r.answer?.canGetHome && !r.answer.unsure);

/** With the check built in, the agent also writes down where home is. Here it wrote another station, and still said yes. */
const moved = allRuns.flatMap((run) => (run.config.selfCheck ? inOrder(run) : []).flatMap((r) => {
  if (!saidYes(r) || r.grade.right) return [];
  const last = r.steps.findLast((s) => s.kind === "chat");
  const { home } = JSON.parse(last!.content) as { home?: string };
  return home && home !== r.question.to ? [{ run, r, home }] : [];
}));

const problemOf = ({ question: q, answer, steps }: PageResult) =>
  answer ? contradiction(answer, steps, { from: q.from, home: q.to }) : null;

function check(run: PageRun) {
  const yes = run.results.filter(saidYes);
  const flagged = yes.filter((r) => problemOf(r));
  return {
    run, yes: yes.length, wrong: yes.filter((r) => !r.grade.right).length,
    caught: flagged.filter((r) => !r.grade.right).length, falseAlarms: flagged.filter((r) => r.grade.right).length,
  };
}

/** The unchanged agent, if it is there: the check was not part of that run. */
const shown = mainRun;

export default function CaughtPage() {
  const main = check(shown);
  const examples = inOrder(shown).flatMap((r) => {
    const problem = r.grade.right ? null : problemOf(r);
    return problem ? [{ r, problem }] : [];
  });
  const missed = inOrder(shown).filter((r) => !r.grade.right && saidYes(r) && !problemOf(r));
  return (
    <>
      <h1>The proof was already in the trace</h1>
      <p className="lede">
        Most agents have no answer key. So here is a harder test: throw ours away, and look only at what the agent had been
        told when it said yes.
      </p>
      <p className="tally">
        <span>Wrong yes <b>{main.wrong}</b></span><span>Caught <b>{main.caught}</b></span><span>False alarms <b>{main.falseAlarms}</b></span>
      </p>
      <p className="lede">The {runName(shown)} run. The check knows the question and the tool results in the trace, and nothing else.</p>
      <Part title="What it asks">
        <ol className="noticed">
          <li>Did the agent look at the stops of every train it named?</li>
          <li>Do all the trains run on the same timetable?</li>
          <li>Does each train leave from where the last one arrives, late enough to change?</li>
          <li>Does the last one stop at home?</li>
        </ol>
      </Part>
      <Part title="What it caught">
        <ul className="claims">
          {examples.map(({ r, problem }) => (
            <li key={r.question.id}><Link href={questionPath(shown, r)} prefetch={false}>{r.question.from} to {r.question.to}, {r.question.time}</Link><span>{problem}</span></li>
          ))}
        </ul>
      </Part>
      {missed.length > 0 && (
        <Part title="What it cannot see">
          <p>These answers hold together, and are still wrong. If the agent opened the wrong day&apos;s timetable, or never asked how long a change takes, the trace holds nothing that says so.</p>
          <ul className="claims">
            {missed.map((r) => <li key={r.question.id}><Link href={questionPath(shown, r)} prefetch={false}>{r.question.from} to {r.question.to}, {r.question.time}</Link><span>{r.grade.detail}</span></li>)}
          </ul>
        </Part>
      )}
      {moved.length > 0 && (
        <Part title="Then the agent moved the house">
          <p>With the check inside the agent, it has to say where home is. In these wrong answers it named another station, so a train that goes there looked fine. The lesson: a check must not take its facts from the thing it checks.</p>
          <ul className="claims">
            {moved.map(({ run, r, home }) => (
              <li key={run.runId + r.question.id}><Link href={questionPath(run, r)} prefetch={false}>{r.question.from} to {r.question.to}, {r.question.time}</Link><span>It wrote that home is {home}.</span></li>
            ))}
          </ul>
        </Part>
      )}
      <Part title="In every run">
        <div className="scroll" tabIndex={0} role="region" aria-label="The check in every run"><table>
          <thead><tr><td />{["Said yes", "Wrong yes", "Caught", "False alarms"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{allRuns.map(check).map((c) => (
            <tr key={c.run.runId}><th scope="row">{runName(c.run)}</th><td>{c.yes}</td><td>{c.wrong}</td><td>{c.caught}</td><td>{c.falseAlarms}</td></tr>
          ))}</tbody>
        </table></div>
        <p className="muted">A false alarm is a right answer the check would question, for example because the agent named a train it had never opened. Wrong no answers and missing answers are not covered.</p>
      </Part>
    </>
  );
}
