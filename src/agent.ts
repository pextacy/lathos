import { contradiction } from "./check.ts";
import type { Ends } from "./check.ts";
import { parseOllamaReply } from "./contracts.ts";
import type { OllamaReply } from "./contracts.ts";
import { isClock } from "./time.ts";
import { callKey, callTool, toolsFor } from "./tools.ts";
import { hideHome, withChat, withTool } from "./trace.ts";
import type { AgentConfig, AgentResult, Answer, ChatMessage, ChatStep, Step, Timetable, ToolCall, ToolStep } from "./types.ts";

// Below the 300 s after which Node's fetch gives up waiting for headers by itself.
const REQUEST_TIMEOUT_MS = 240_000;
// Stops a runaway reply. The longest one in the first runs was 782 tokens.
const MAX_OUTPUT_TOKENS = 1024;
/** How often one question may be sent back by the self-check. */
const MAX_CHECKS = 2;

const answerSchema = {
  type: "object",
  properties: {
    canGetHome: { type: "boolean" },
    trains: { type: "array", items: { type: "string" } },
    arrival: { type: ["string", "null"] },
  },
  required: ["canGetHome", "trains", "arrival"],
};

/** With the self-check, the agent also says how it understood the trip. */
const checkedSchema = {
  ...answerSchema,
  properties: { from: { type: "string" }, home: { type: "string" }, ...answerSchema.properties },
  required: ["from", "home", ...answerSchema.required],
};

export function ollamaUrl(path: string): string {
  const host = (process.env.OLLAMA_HOST || "127.0.0.1").replace(/\/+$/, "");
  if (host.includes("://")) return host + path;
  // Like Ollama itself: without a scheme, the port defaults to 11434.
  return `http://${host}${/:\d+$/.test(host) ? "" : ":11434"}${path}`;
}

function toOllama(m: ChatMessage) {
  return {
    role: m.role,
    content: m.content,
    ...(m.toolCalls?.length && { tool_calls: m.toolCalls.map((c) => ({ function: c })) }),
    ...(m.toolName && { tool_name: m.toolName }),
  };
}

async function requestChat(
  config: AgentConfig, messages: ChatMessage[], extra: object, maxTokens = MAX_OUTPUT_TOKENS,
): Promise<OllamaReply> {
  const response = await fetch(ollamaUrl("/api/chat"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: config.model,
      messages: messages.map(toOllama),
      stream: false,
      think: config.think,
      options: { temperature: config.temperature, seed: config.seed, num_ctx: config.numCtx, num_predict: maxTokens },
      ...extra,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Ollama returned ${response.status}: ${(await response.text()).slice(0, 500)}`);
  return parseOllamaReply(await response.json());
}

/** Loads the model with the run's settings, so the first question is not timed with the loading. */
export async function warmModel(config: AgentConfig): Promise<void> {
  const messages: ChatMessage[] = [{ role: "system", content: config.systemPrompt }, { role: "user", content: "Hello" }];
  await requestChat(config, messages, { tools: toolsFor(config) }, 1);
}

function parseAnswer(content: string): Answer {
  let value: Partial<Answer> | null = null;
  try {
    value = JSON.parse(content);
  } catch {}
  const { canGetHome, trains, arrival } = value ?? {};
  if (
    typeof canGetHome !== "boolean" ||
    !Array.isArray(trains) || !trains.every((id) => typeof id === "string")
  ) throw new Error("Unparsable answer: the final message does not match the answer schema");
  // The arrival does not decide right or wrong, so a badly written one must not discard the answer.
  return { canGetHome, trains, arrival: isClock(arrival) ? arrival : null };
}

/** null when the agent did not name two different stations. */
function parseEnds(t: Timetable, content: string): Ends | null {
  try {
    const { from, home } = JSON.parse(content) as Partial<Ends>;
    return from !== home && t.stations.includes(from!) && t.stations.includes(home!) ? { from: from!, home: home! } : null;
  } catch {
    return null;
  }
}

/** trip holds the two stations as the person entered them in the app. Only homeFromApp uses it, and the model never sees it. */
export async function askAgent(t: Timetable, questionText: string, config: AgentConfig, trip: Ends | null = null): Promise<AgentResult> {
  if (config.homeFromApp && !trip) throw new Error(`${config.variant} needs the two stations from the app.`);
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const steps: Step[] = [];
  const offered = toolsFor(config);
  const seen = new Set<string>();
  /** The model writes down the two stations only when the app does not supply them. */
  const asksEnds = Boolean(config.selfCheck && !config.homeFromApp);
  let ends: Ends | null = config.homeFromApp ? trip : null;
  const messages: ChatMessage[] = [
    { role: "system", content: config.systemPrompt },
    { role: "user", content: questionText },
  ];

  async function chat(final: boolean): Promise<ChatStep> {
    const tools = final ? [] : offered;
    const step = await withChat({ config, messages: [...messages], tools }, async (): Promise<ChatStep> => {
      const startedMs = elapsed();
      const body = await requestChat(config, messages, final ? { format: asksEnds ? checkedSchema : answerSchema } : { tools });
      return {
        kind: "chat",
        startedMs,
        durationMs: elapsed() - startedMs,
        inputTokens: body.prompt_eval_count,
        outputTokens: body.eval_count,
        content: body.message.content ?? "",
        toolCalls: (body.message.tool_calls ?? []).map((c) => ({
          name: c.function.name,
          arguments: c.function.arguments ?? {},
        })),
        finishReason: body.done_reason ?? "unknown",
      };
    });
    steps.push(step);
    messages.push({ role: "assistant", content: step.content, toolCalls: step.toolCalls });
    return step;
  }

  async function runTool(call: ToolCall): Promise<void> {
    const description = offered.find((d) => d.function.name === call.name)?.function.description ?? "";
    const step = await withTool({ ...call, description }, async (): Promise<ToolStep> => {
      const startedMs = elapsed();
      const key = callKey(call);
      const { result, error } = config.repeatNotice && seen.has(key)
        ? { result: JSON.stringify({ notice: "You already made this exact call. Its result is above and has not changed. Make a different call, or stop calling tools and answer." }), error: false }
        : callTool(t, call.name, call.arguments, config);
      seen.add(key);
      return { kind: "tool", startedMs, durationMs: elapsed() - startedMs, ...call, result, error };
    });
    steps.push(step);
    messages.push({ role: "tool", content: step.result, toolName: call.name });
  }

  async function finalAnswer(): Promise<Answer> {
    messages.push({
      role: "user",
      content: asksEnds
        ? "Give your final answer as JSON with the fields from (the station where they are), home (their home station), canGetHome, trains and arrival."
        : "Give your final answer as JSON with the fields canGetHome, trains and arrival.",
    });
    const { content } = await chat(true);
    if (asksEnds) ends = parseEnds(t, content);
    return parseAnswer(content);
  }

  /** Made by the loop, not by the model, but recorded like a tool so that the trace shows it. */
  async function selfCheck(answer: Answer): Promise<string | null> {
    const call = { name: "self_check", arguments: { trains: answer.trains } };
    const description = "Compares the answer with the tool results already seen. Called by the loop, not by the model.";
    let problem: string | null = null;
    const step = await withTool({ ...call, description }, async (): Promise<ToolStep> => {
      const startedMs = elapsed();
      problem = contradiction(answer, steps, ends);
      const result = JSON.stringify({ message: problem ?? "The answer fits what the tools returned." });
      return { kind: "tool", startedMs, durationMs: elapsed() - startedMs, ...call, result, error: false };
    });
    steps.push(step);
    return problem;
  }

  /** The last word: a yes that fails the check even now is held back. */
  async function settle(answer: Answer): Promise<Answer> {
    return config.admitDoubt && answer.canGetHome && (await selfCheck(answer)) ? { ...answer, unsure: true } : answer;
  }

  async function loop(): Promise<Answer> {
    let checks = 0;
    for (let i = 0; i < config.maxSteps; i++) {
      const { toolCalls } = await chat(false);
      if (toolCalls.length === 0) {
        const answer = await finalAnswer();
        // With no turn or no check left, the answer cannot be sent back any more.
        if (!config.selfCheck || checks >= MAX_CHECKS || i + 1 >= config.maxSteps) return settle(answer);
        const problem = await selfCheck(answer);
        if (!problem) return answer;
        checks++;
        messages.push({ role: "user", content: `Your answer does not fit what the tools returned. ${problem} Use the tools to find a journey that works, then answer again.` });
      }
      for (const call of toolCalls) await runTool(call);
    }
    if (config.lastCall) {
      messages.push({ role: "user", content: "You cannot look anything up any more. Decide with what the tools have returned." });
      return settle(await finalAnswer());
    }
    throw new Error(`Step limit reached: still calling tools after ${config.maxSteps} chat calls`);
  }

  try {
    return { answer: await loop(), error: null, steps, durationMs: elapsed() };
  } catch (e) {
    const cause = e instanceof Error && e.cause instanceof Error && e.cause.message ? ` (${e.cause.message})` : "";
    const error = hideHome((e instanceof Error ? e.message : String(e)) + cause);
    return { answer: null, error, steps, durationMs: elapsed() };
  }
}
