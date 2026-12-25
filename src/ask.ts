import { randomUUID } from "node:crypto";
import { askAgent } from "./agent.ts";
import { VARIANTS } from "./config.ts";
import { loadTimetable } from "./solver.ts";
import { flushTracing, initTracing, withQuestion } from "./trace.ts";

const question = process.argv.slice(2).join(" ").trim();
if (!question) {
  console.error('Usage: npm run ask -- "It\'s Monday, 23:10, I\'m at Harbour. Can I still get home to Millbrook?"');
  process.exit(2);
}

const tracing = initTracing();
const timetable = loadTimetable();
const config = VARIANTS.baseline!;

// "ask" is not one of the 40 questions' types; it keeps these traces apart from the runs.
const { value: result, traceId } = await withQuestion(
  { questionId: "ask", questionType: "ask", runId: "ask", conversationId: randomUUID(), config, input: question },
  async (h) => {
    const r = await askAgent(timetable, question, config);
    h.finish(r, null);
    return r;
  },
);

for (const step of result.steps) {
  if (step.kind === "chat") {
    console.log(`chat  ${step.durationMs} ms, ${step.inputTokens} tokens in, ${step.outputTokens} out${step.content ? `\n      ${step.content}` : ""}`);
  } else {
    console.log(`tool  ${step.name}(${JSON.stringify(step.arguments)})${step.error ? " error" : ""}\n      ${step.result}`);
  }
}

if (result.answer) {
  const { canGetHome, trains, arrival } = result.answer;
  console.log(canGetHome
    ? `\nYes: ${trains.join(", ") || "no trains named"}, arriving ${arrival ?? "at an unknown time"}`
    : "\nNo, not tonight.");
} else {
  console.log(`\nNo answer: ${result.error}`);
  process.exitCode = 1;
}
console.log(`${result.durationMs} ms${tracing ? `, trace ${traceId}` : ", tracing off (SENTRY_DSN not set)"}`);
await flushTracing();
