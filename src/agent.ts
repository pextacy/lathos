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

const answerSchema = {
  type: "object",
  properties: {
    canGetHome: { type: "boolean" },
    trains: { type: "array", items: { type: "string" } },
    arrival: { type: ["string", "null"] },
  },
  required: ["canGetHome", "trains", "arrival"],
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

export async function askAgent(t: Timetable, questionText: string, config: AgentConfig): Promise<AgentResult> {
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const steps: Step[] = [];
  const offered = toolsFor(config);
  const seen = new Set<string>();
  const messages: ChatMessage[] = [
    { role: "system", content: config.systemPrompt },
    { role: "user", content: questionText },
  ];

  async function chat(final: boolean): Promise<ChatStep> {
    const tools = final ? [] : offered;
    const step = await withChat({ config, messages: [...messages], tools }, async (): Promise<ChatStep> => {
      const startedMs = elapsed();
      const body = await requestChat(config, messages, final ? { format: answerSchema } : { tools });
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

  async function loop(): Promise<Answer> {
    for (let i = 0; i < config.maxSteps; i++) {
      const { toolCalls } = await chat(false);
      if (toolCalls.length === 0) {
        messages.push({ role: "user", content: "Give your final answer as JSON with the fields canGetHome, trains and arrival." });
        return parseAnswer((await chat(true)).content);
      }
      for (const call of toolCalls) await runTool(call);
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
