import type { Metadata } from "next";
import type { ReactNode } from "react";
import { measure } from "../../src/metrics.ts";
import type { Metrics, Share } from "../../src/metrics.ts";
import { QUESTION_TYPES } from "../../src/types.ts";
import type { Grade } from "../../src/types.ts";
import { Part } from "../components/part.tsx";
import { REASONS, TYPES, number, seconds } from "../format.ts";
import { latestRun, runName, runs } from "../runs.ts";

export const metadata: Metadata = { title: "Results" };

const measured = runs.map((run) => ({ id: run.runId, name: runName(run), m: measure(run) }));
const share = (s: Share) => (
  <>
    {s.right} of {s.total}
    <span className="bar" aria-hidden="true"><i style={{ width: `${(100 * s.right) / s.total}%` }} /></span>
  </>
);

type Line = [label: string, value: (m: Metrics) => ReactNode];

/** One column per run, so changes can be read across. */
function Table({ title, lines }: { title: string; lines: Line[] }) {
  return (
    <Part title={title}>
      <div className="scroll" tabIndex={0} role="region" aria-label={title}>
        <table>
          {measured.length > 1 && (
            <thead><tr><td />{measured.map((r) => <th key={r.id} scope="col">{r.name}</th>)}</tr></thead>
          )}
          <tbody>
            {lines.map(([label, value]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {measured.map((r) => <td key={r.id}>{value(r.m)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Part>
  );
}

const reasons = (Object.keys(REASONS) as Exclude<Grade["reason"], "ok">[])
  .filter((reason) => measured.some((r) => r.m.byReason[reason]));

export default function ResultsPage() {
  const { config, note, results } = latestRun;
  return (
    <>
      <h1>Results</h1>
      <p className="lede">{config.model} on a laptop, {results.length} questions, each asked once per run. Every number comes from a saved run.</p>
      <Table title="Right answers" lines={[
        ["All questions", (m) => share(m.right)],
        ...QUESTION_TYPES.map((type): Line => [TYPES[type], (m) => share(m.byType[type])]),
      ]} />
      <Table title="What went wrong" lines={
        reasons.map((reason): Line => [REASONS[reason], (m) => String(m.byReason[reason] ?? 0)])
      } />
      <Table title="Time and effort per question" lines={[
        ["Median time", (m) => seconds(m.medianMs!)],
        ["Slowest", (m) => seconds(m.slowest!.ms)],
        ["Median tokens", (m) => number(m.tokens.median!)],
        ["Median tool calls", (m) => number(m.toolCalls.median!)],
      ]} />
      {new Set(runs.map((r) => r.code)).size > 1 && (
        <p className="remark">These runs used different versions of the code, so differences between columns may not come from the settings alone.</p>
      )}
      {note && <p className="muted remark">Note on the latest run: {note}</p>}
    </>
  );
}
