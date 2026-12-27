import type { CSSProperties } from "react";
import type { Leg, PageResult } from "../../src/types.ts";
import { lineOf } from "../runs.ts";
import { COLORS } from "./network.ts";

const yesOrNo = (canGetHome: boolean) => (canGetHome ? "Yes" : "No");

export const Verdict = ({ right }: { right: boolean }) => (
  <span className={right ? "verdict right" : "verdict wrong"}>{right ? "Right" : "Wrong"}</span>
);

const lineColor = (leg: Leg) => ({ "--line-color": COLORS[lineOf(leg.train) ?? ""] }) as CSSProperties;

/** The way home, drawn as stops on a line, in the colours of the map. */
function Route({ legs }: { legs: Leg[] }) {
  return (
    <ol className="route">
      {legs.map((leg) => (
        <li key={leg.train} style={lineColor(leg)}><time>{leg.depart}</time><span>{leg.from}<small>Train {leg.train}</small></span></li>
      ))}
      <li><time>{legs.at(-1)!.arrive}</time><span>{legs.at(-1)!.to}</span></li>
    </ol>
  );
}

/** How late it could have been. Nothing when the run and the timetable no longer match. */
function LastWay({ result: { truth, lastWayHome } }: { result: PageResult }) {
  const last = lastWayHome?.[0];
  if (!last) return null;
  if (!truth.canGetHome) return <p>The last way home left {last.from} at {last.depart}.</p>;
  if (last.train === truth.legs[0]?.train) return <p className="last">This is the last way home that evening.</p>;
  return <p className="last">The last way home leaves {last.from} at {last.depart}.</p>;
}

/** What the agent said next to what is true. */
export function Answers({ result }: { result: PageResult }) {
  const { answer, truth } = result;
  return (
    <div className="answers">
      <section>
        <h2>The agent said</h2>
        <p className="says">{answer?.unsure ? "I am not sure" : answer ? yesOrNo(answer.canGetHome) : "No answer"}</p>
        {answer?.unsure && <p>It had a route, {answer.trains.join(", then ") || "without a train"}, but its own lookups did not support it.</p>}
        {answer?.canGetHome && !answer.unsure && (
          <p>
            {answer.trains.length ? `Take ${answer.trains.join(", then ")}` : "No trains named"}
            {answer.arrival && `, home at ${answer.arrival}`}.
          </p>
        )}
      </section>
      <section>
        <h2>The timetable says</h2>
        <p className="says">{yesOrNo(truth.canGetHome)}</p>
        {truth.canGetHome ? <Route legs={truth.legs} /> : <p>There is no way home at this time.</p>}
        <LastWay result={result} />
      </section>
    </div>
  );
}
