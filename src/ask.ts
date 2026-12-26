/** Asks one question of your own and shows the agent at work. */
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { askAgent } from "./agent.ts";
import { VARIANTS } from "./config.ts";
import { loadTimetable } from "./solver.ts";
import { flushTracing, initTracing, watchTools, withQuestion } from "./trace.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { variant: { type: "string", default: "baseline" } } });
const question = positionals.join(" ").trim();
if (!question || !Object.hasOwn(VARIANTS, values.variant)) {
  console.error(`Usage: npm run ask -- [--variant name] "It's Monday, 23:10, I'm at Harbour. Can I still get home to Millbrook?"\nVariants: ${Object.keys(VARIANTS).join(", ")}`);
  process.exit(2);
}

const tracing = initTracing();
const timetable = loadTimetable();
const config = VARIANTS[values.variant]!;
console.log(`${question}\n`);

/** One line per tool result; the full text is in the trace. */
watchTools(({ name, arguments: args }, { result, error }) => {
  const reply = JSON.parse(result) as {
    departures?: { train: string; departs: string }[]; stops?: { station: string; arrive: string | null; depart: string | null }[];
    minutes?: number; message?: string; notice?: string;
  };
  const short = reply.departures?.map((d) => `${d.departs} ${d.train}`).join("  ").padEnd(1, "-")
    ?? reply.stops?.map((s) => `${s.station} ${s.arrive ?? s.depart}`).join("  ")
    ?? (reply.minutes !== undefined ? `${reply.minutes} minutes` : reply.message ?? reply.notice?.split(". ")[0] ?? result);
  console.log(`  ${name}(${Object.values(args).flat().join(", ")})${error ? "  error" : ""}\n      ${short}`);
});

// "ask" is not one of the 40 questions' types; it keeps these traces apart from the runs.
const { value: result, traceId } = await withQuestion(
  { questionId: "ask", questionType: "ask", runId: "ask", conversationId: randomUUID(), config, input: question },
  async (h) => {
    const r = await askAgent(timetable, question, config);
    h.finish(r, null);
    return r;
  },
);

if (result.answer) {
  const { canGetHome, trains, arrival } = result.answer;
  console.log(canGetHome
    ? `\nYes: ${trains.join(", ") || "no trains named"}, arriving ${arrival ?? "at an unknown time"}`
    : "\nNo, not tonight.");
} else {
  console.log(`\nNo answer: ${result.error}`);
  process.exitCode = 1;
}
console.log(`${(result.durationMs / 1000).toFixed(1)} s${tracing ? `, Sentry trace ${traceId}` : ", tracing off (SENTRY_DSN not set)"}`);
await flushTracing();
