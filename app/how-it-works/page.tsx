import type { Metadata } from "next";
import { QUESTION_TYPES } from "../../src/types.ts";
import type { QuestionType } from "../../src/types.ts";
import { Part } from "../components/part.tsx";
import { TYPES } from "../format.ts";
import { latestRun, timetable } from "../runs.ts";

export const metadata: Metadata = { title: "How it works" };

const TESTS: Record<QuestionType, string> = {
  direct: "One train goes all the way.",
  change: "Two trains, with time to change between them.",
  after_midnight: "The trip runs past midnight. At 00:20 the timetable of the evening before still applies.",
  sunday: "Sunday has its own, thinner timetable.",
  no: "The last train has gone, and the agent has to say so.",
};

const { config, results } = latestRun;
const trainsOn = (day: string) => timetable.trains.filter((t) => t.day === day).length;

export default function HowItWorksPage() {
  return (
    <>
      <h1>How it works</h1>
      <p className="lede">The agent has to look things up. A plain program that reads the same timetable checks it.</p>
      <Part title="The railway">
        <p>
          {timetable.stations.length} stations on {timetable.lines.length} lines. {trainsOn("weekday")} trains run from Monday to
          Saturday and {trainsOn("sunday")} on Sunday. Changing trains takes {timetable.changeMinutes.Crossgate} minutes, so a
          train that leaves 3 minutes after you arrive is gone.
        </p>
      </Part>
      <Part title="The questions">
        <p>{results.length} questions of five kinds, written the way a person would ask.</p>
        <dl>
          {QUESTION_TYPES.map((type) => (
            <div key={type}>
              <dt>{TYPES[type]}</dt>
              <dd>{TESTS[type]} <span className="muted">{results.filter((r) => r.question.type === type).length} questions.</span></dd>
            </div>
          ))}
        </dl>
      </Part>
      <Part title="The agent">
        <p>{config.model}, an open-weight model, runs on a laptop. It has three tools and at most {config.maxSteps} turns
          to look things up. If it stops in time, it answers yes or no and names the trains. If not, there is no answer.</p>
        <dl>
          <div><dt><code>departures</code></dt><dd>The next trains from a station</dd></div>
          <div><dt><code>stops</code></dt><dd>Where one train stops, and when</dd></div>
          <div><dt><code>change_time</code></dt><dd>Minutes needed to change trains</dd></div>
        </dl>
        <details>
          <summary>Read its instructions</summary>
          <p>{config.systemPrompt}</p>
        </details>
      </Part>
      <Part title="The check">
        <p>
          An answer is right when the yes or no is correct and the named trains really lead home. Any route that works
          counts, not only the fastest.
        </p>
      </Part>
      <Part title="The traces">
        <p>
          With Sentry on, each question is recorded as one trace: every model call, every tool call, and the grade. That
          makes it possible to list only the wrong answers and see where each one began.
        </p>
      </Part>
      <Part title="The limits">
        <p>
          This is one small model, forty questions and a fictional railway with eight stations. A trace shows what the
          model did, not why.
        </p>
      </Part>
    </>
  );
}
