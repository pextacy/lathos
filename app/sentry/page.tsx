import type { Metadata } from "next";
import Link from "next/link";
import { Copy } from "../components/copy.tsx";
import { Part } from "../components/part.tsx";
import { inOrder, mainRun, questionPath, allRuns } from "../runs.ts";

export const metadata: Metadata = { title: "Sentry" };

const SEARCHES: [ask: string, search: string][] = [
  ["Every wrong answer", "span.op:gen_ai.invoke_agent tags[lathos.right,boolean]:false"],
  ["Trains from the other day's timetable", "lathos.reason:wrong_day"],
  ["Connections that cannot be made", "lathos.reason:missed_connection"],
  ["Questions with no answer at all", "lathos.reason:no_answer"],
  ["Told to stay, though there was a way home", "lathos.reason:said_no_but_possible"],
  ["Sent out, though there was no way home", "lathos.reason:said_yes_but_impossible"],
  ["Everything about trips after midnight", "lathos.question_type:after_midnight"],
  ["Tool calls that were refused", "span.op:gen_ai.execute_tool error.type:tool_error"],
  ["Model calls of one variant", "span.op:gen_ai.chat lathos.variant:calendar-day"],
];
const ATTRIBUTES: [name: string, on: string, says: string][] = [
  ["lathos.right", "agent", "The grade. A boolean, so a search has to name its type."],
  ["lathos.reason", "agent", "What kind of wrong it was, or ok."],
  ["lathos.question_id", "all", "The same trip can be followed across runs."],
  ["lathos.question_type", "all", "Direct, change, after midnight, Sunday, or no way home."],
  ["lathos.run_id", "all", "Which of the saved runs."],
  ["lathos.variant", "all", "Which change to the agent was on."],
  ["gen_ai.usage.*", "agent, model", "Tokens as Ollama counts them. A missing count is an error, never a zero."],
  ["gen_ai.tool.*", "tool", "The tool, its arguments and its result."],
];

export default function SentryPage() {
  const example = inOrder(mainRun).find((r) => !r.grade.right && r.answer)!;
  const traced = allRuns.filter((r) => r.sentry).length;
  return (
    <>
      <h1>A wrong answer is not an error</h1>
      <p className="lede">Nothing crashes when the agent sends you to a train that has left. In an error list, that looks healthy. So the grade travels with the trace.</p>
      <Part title="One question, one trace">
        <pre>{`invoke_agent Lathos          lathos.right = false
  chat ${mainRun.config.model}
  execute_tool departures
  chat ${mainRun.config.model}
  execute_tool stops
  ...`}</pre>
        <p><Link href={questionPath(mainRun, example)}>Open a real one, span by span</Link></p>
      </Part>
      <Part title="Searches that find the mistakes">
        <ul className="searches">
          {SEARCHES.map(([ask, search]) => <li key={search}><span>{ask}<code>{search}</code></span><Copy text={search} /></li>)}
        </ul>
      </Part>
      <Part title="What each span carries">
        <div className="scroll"><table className="words">
          <thead><tr><th scope="col">Attribute</th><th scope="col">On spans</th><th scope="col">What it says</th></tr></thead>
          <tbody>{ATTRIBUTES.map(([name, on, says]) => <tr key={name}><th scope="row"><code>{name}</code></th><td>{on}</td><td>{says}</td></tr>)}</tbody>
        </table></div>
      </Part>
      <Part title="Grading inside the trace">
        <p>When a question ends, a program with no model in it works out the true answer and puts the result on the agent span:</p>
        <pre>{`span.setAttributes({
  "lathos.right": g.right,
  "lathos.reason": g.reason,
});`}</pre>
      </Part>
      <Part title="Read back from Sentry">
        <p>One command takes a run out of Sentry again, looks for answers that contradict their own tool results, and compares every count with the saved file. If a span went missing, it says so.</p>
        <pre>{`npm run from-sentry -- <org> runs/${mainRun.runId}.json`}</pre>
        <p><Link href="/caught/">What the check finds</Link></p>
      </Part>
      <Part title="On this site">
        <p>{traced === 0
          ? "The runs shown here were recorded with Sentry off. Their steps were saved to a file, and the span view is rebuilt from it."
          : `${traced} of the ${allRuns.length} runs shown here were recorded with Sentry on. The span view is rebuilt from the saved file of each run.`}</p>
      </Part>
    </>
  );
}
