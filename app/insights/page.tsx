import type { Metadata } from "next";
import Link from "next/link";
import { tokensOf } from "../../src/metrics.ts";
import { QUESTION_TYPES } from "../../src/types.ts";
import type { Grade } from "../../src/types.ts";
import { chatsOf, transitions, wasted } from "../analysis.ts";
import { Part } from "../components/part.tsx";
import { REASONS, TYPES, count, number, seconds } from "../format.ts";
import { inOrder, latestRun, questionPath, runName, runPath } from "../runs.ts";

export const metadata: Metadata = { title: "Patterns in the steps" };

const results = inOrder(latestRun);
const NAMES: Record<string, string> = { start: "Start", departures: "departures", stops: "stops", change_time: "change_time", answer: "Answer", limit: "No answer" };
const shade = (n: number, most: number) => ({ "--heat": `${n ? 10 + (40 * n) / most : 0}%` }) as React.CSSProperties;

/** Rounds up to a tidy axis end. */
function top(n: number): number {
  const unit = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 3, 4, 5, 10].map((k) => k * unit).find((x) => x >= n)!;
}

function Scatter() {
  const points = results.map((r) => ({ r, x: tokensOf(r).input + tokensOf(r).output, y: r.durationMs / 1000 }));
  const maxX = top(Math.max(...points.map((p) => p.x))), maxY = top(Math.max(...points.map((p) => p.y)));
  const px = (x: number) => 60 + (620 * x) / maxX, py = (y: number) => 320 - (290 * y) / maxY;
  return (
    <svg className="scatter" viewBox="0 0 700 370" role="group" aria-label="Seconds against tokens, one mark per question">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line x1="60" x2="680" y1={py(f * maxY)} y2={py(f * maxY)} />
          <text x="50" y={py(f * maxY) + 5} textAnchor="end">{f * maxY} s</text>
          <text x={px(f * maxX)} y="344" textAnchor={f === 1 ? "end" : "middle"}>{number(f * maxX)}{f === 1 && " tokens"}</text>
        </g>
      ))}
      {points.map(({ r, x, y }) => (
        <a key={r.question.id} href={questionPath(latestRun, r)}>
          <title>{`${r.question.from} to ${r.question.to}, ${r.question.time}: ${r.grade.right ? "right" : "wrong"}, ${y.toFixed(1)} s, ${number(x)} tokens`}</title>
          <circle className="hit" cx={px(x)} cy={py(y)} r="14" />
          <circle className={r.grade.right ? "good" : "bad"} cx={px(x)} cy={py(y)} r="6" />
        </a>
      ))}
    </svg>
  );
}

export default function InsightsPage() {
  const waste = wasted(latestRun);
  const moves = transitions(latestRun);
  const mostMoves = Math.max(...moves.counts.flat());
  const reasons = (Object.keys(REASONS) as Exclude<Grade["reason"], "ok">[]).filter((x) => results.some((r) => r.grade.reason === x));
  const cells = reasons.map((reason) => QUESTION_TYPES.map((type) => results.filter((r) => r.grade.reason === reason && r.question.type === type).length));
  const mostCells = Math.max(...cells.flat(), 1);
  const turns = results.map((r) => ({ n: chatsOf(r).length, right: r.grade.right }));
  const longest = Math.max(...turns.map((t) => t.n));
  const bins = Array.from({ length: longest }, (_, i) => ({
    n: i + 1, right: turns.filter((t) => t.n === i + 1 && t.right).length, wrong: turns.filter((t) => t.n === i + 1 && !t.right).length,
  }));
  const tallest = Math.max(...bins.map((b) => b.right + b.wrong));
  return (
    <>
      <h1>Patterns in the steps</h1>
      <p className="lede">All {results.length} questions of the {runName(latestRun)} run at once. Pick a mark or a number to open what is behind it.</p>
      <Part title="Which mistake, on which trip">
        <div className="scroll"><table className="heat">
          <thead><tr><td />{QUESTION_TYPES.map((t) => <th key={t} scope="col">{TYPES[t]}</th>)}</tr></thead>
          <tbody>{reasons.map((reason, i) => (
            <tr key={reason}><th scope="row">{REASONS[reason]}</th>{QUESTION_TYPES.map((type, j) => {
              const n = cells[i]![j]!;
              return <td key={type} style={shade(n, mostCells)}>{n > 0 ? <Link href={`${runPath(latestRun)}?${new URLSearchParams({ type: TYPES[type], reason: REASONS[reason] })}`}>{n}</Link> : ""}</td>;
            })}</tr>
          ))}</tbody>
        </table></div>
      </Part>
      <Part title="Time and tokens">
        <p className="key"><span><i className="good" />Right</span><span><i className="bad" />Wrong</span></p>
        <Scatter />
      </Part>
      <Part title="Model turns per question">
        <p className="key"><span><i className="good" />Right</span><span><i className="bad" />Wrong</span></p>
        <ol className="bins">
          {bins.map((b) => (
            <li key={b.n} title={`${count(b.n, "turn")}: ${b.right} right, ${b.wrong} wrong`}>
              <span>{b.right + b.wrong || ""}</span>
              {b.wrong > 0 && <i className="bad" style={{ height: (150 * b.wrong) / tallest }} />}
              {b.right > 0 && <i className="good" style={{ height: (150 * b.right) / tallest }} />}
              <small>{b.n}</small>
            </li>
          ))}
        </ol>
        <p className="muted">The final answer is a turn of its own. After {latestRun.config.maxSteps} turns of looking things up, the agent is stopped.</p>
      </Part>
      <Part title="What it does next">
        <div className="scroll"><table className="heat">
          <thead><tr><td />{moves.columns.map((c) => <th key={c} scope="col">{NAMES[c]}</th>)}</tr></thead>
          <tbody>{moves.rows.map((row, i) => (
            <tr key={row}><th scope="row">After {NAMES[row]}</th>{moves.columns.map((c, j) => <td key={c} style={shade(moves.counts[i]![j]!, mostMoves)}>{moves.counts[i]![j] || ""}</td>)}</tr>
          ))}</tbody>
        </table></div>
      </Part>
      <Part title="The price of asking twice">
        <p className="says">{number(waste.tokens)} tokens</p>
        <p>
          {count(waste.turns, "turn")} only repeated calls made earlier in the same question. They took {seconds(waste.ms)} and{" "}
          {(100 * waste.share).toFixed(0)}% of all tokens in the run, and brought back nothing new.
        </p>
      </Part>
    </>
  );
}
