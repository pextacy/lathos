import { AsyncLocalStorage } from "node:async_hooks";
import { homedir } from "node:os";
import * as Sentry from "@sentry/node";
import type { AgentConfig, AgentResult, ChatMessage, ChatStep, Grade, QuestionType, ToolCall, ToolResult } from "./types.ts";

export interface QuestionMeta {
  questionId: string;
  /** "ask" is a free question from the command line. */
  questionType: QuestionType | "ask";
  runId: string;
  conversationId: string;
  config: AgentConfig;
  input: string;
}

export interface QuestionHandle { finish(r: AgentResult, g: Grade | null): void }

export interface ChatInfo { config: AgentConfig; messages: ChatMessage[]; tools: readonly unknown[] }

/** What a withChat callback must return. */
export type ChatOutput = Pick<ChatStep, "content" | "toolCalls" | "inputTokens" | "outputTokens" | "finishReason">;

export interface ToolInfo extends ToolCall { description: string }

type Attributes = Record<string, string | number | boolean>;

type Part =
  | { type: "text"; content: string }
  | { type: "tool_call"; id: string; name: string; arguments: Record<string, unknown> }
  | { type: "tool_call_response"; id: string; name: string; content: string };

const AGENT = "Lathos";
const SPAN_ERROR = 2;
const FLUSH_TIMEOUT_MS = 15_000;
const SEND_TIMEOUT_MS = 20_000;
/** Waits before trying again when the network fails. A refusal by Sentry is final and is not repeated. */
const RETRY_AFTER_MS = [1_000, 5_000, 15_000];

let enabled = false;
/** Told about every tool call as it ends, with tracing on or off. ask.ts prints from it. */
let onTool: ((call: ToolCall, result: ToolResult) => void) | null = null;
export function watchTools(listener: typeof onTool): void {
  onTool = listener;
}

let undelivered = 0;
const sending = new Set<Promise<unknown>>();
const current = new AsyncLocalStorage<{ attributes: Attributes; agentSpan: Sentry.Span }>();

export function initTracing(): boolean {
  if (enabled) return true;
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return false;
  Sentry.init({
    dsn,
    tracesSampleRate: 1.0,
    // Without this the SDK sends the machine's hostname.
    serverName: "lathos",
    // Inputs and outputs are sent, including whatever is typed into ask.ts. No IP address is inferred.
    dataCollection: { userInfo: false, genAI: { inputs: true, outputs: true } },
    // Only our own spans. The other defaults add HTTP spans, device details and stack traces with home paths.
    integrations: (defaults) => defaults.filter((i) => i.name === "ConversationId"),
    enableRuntimeChannelInjection: false,
    transport: countingTransport,
  });
  // On a malformed DSN the SDK only logs and sends nothing, and a run would save trace ids that lead nowhere.
  if (!Sentry.getClient()?.getDsn()) throw new Error("SENTRY_DSN is not a valid DSN.");
  enabled = true;
  return true;
}

/** The SDK drops refused or unreachable deliveries silently, so count them for flushTracing. */
function countingTransport(options: Parameters<typeof Sentry.makeNodeTransport>[0]) {
  const transport = Sentry.makeNodeTransport(options);
  return {
    ...transport,
    send(envelope: Parameters<typeof transport.send>[0]) {
      const sent = deliver(() => transport.send(envelope));
      sending.add(sent);
      const done = () => sending.delete(sent);
      sent.then(done, done);
      return sent;
    },
  };
}

async function deliver<T extends { statusCode?: number }>(send: () => PromiseLike<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await withTimeout(send(), SEND_TIMEOUT_MS);
      if (response.statusCode !== 200) undelivered++;
      return response;
    } catch (e) {
      const wait = RETRY_AFTER_MS[attempt];
      if (wait === undefined) {
        undelivered++;
        throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Sentry did not reply in time")), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

export async function withQuestion<T>(
  meta: QuestionMeta,
  fn: (h: QuestionHandle) => Promise<T>,
): Promise<{ value: T; traceId: string | null }> {
  if (!enabled) return { value: await fn({ finish() {} }), traceId: null };

  const attributes: Attributes = {
    "lathos.question_id": meta.questionId,
    "lathos.question_type": meta.questionType,
    "lathos.run_id": meta.runId,
    "lathos.variant": meta.config.variant,
  };
  return Sentry.withIsolationScope(() => {
    Sentry.setConversationId(meta.conversationId);
    return Sentry.startNewTrace(() =>
      Sentry.startSpan({
        op: "gen_ai.invoke_agent",
        name: `invoke_agent ${AGENT}`,
        attributes: {
          ...attributes,
          ...requestAttributes("invoke_agent", meta.config),
          "gen_ai.system_instructions": systemInstructions(meta.config.systemPrompt),
          "gen_ai.input.messages": toMessages([{ role: "user", content: meta.input }]),
        },
      }, (span) => current.run({ attributes, agentSpan: span }, async () => {
        const value = await recordThrow(span, () => fn({ finish: (r, g) => finish(span, r, g) }));
        return { value, traceId: span.spanContext().traceId };
      })));
  });
}

function finish(span: Sentry.Span, r: AgentResult, g: Grade | null): void {
  const chats = r.steps.filter((s) => s.kind === "chat");
  span.setAttributes(usage(
    chats.reduce((n, s) => n + s.inputTokens, 0),
    chats.reduce((n, s) => n + s.outputTokens, 0),
  ));
  const last = chats.at(-1);
  if (last) {
    span.setAttribute("gen_ai.output.messages",
      toMessages([{ role: "assistant", content: last.content, toolCalls: last.toolCalls }],
        chats.slice(0, -1).reduce((n, s) => n + s.toolCalls.length, 0)));
  }
  if (r.answer) span.setAttributes({ "lathos.can_get_home": r.answer.canGetHome, "lathos.unsure": Boolean(r.answer.unsure) });
  if (g) span.setAttributes({ "lathos.right": g.right, "lathos.reason": g.reason });
  if (g && g.arrivalMatches !== null) span.setAttribute("lathos.arrival_matches", g.arrivalMatches);
  if (r.error !== null) markError(span, loopErrorType(r.error), r.error);
}

export async function withChat<T extends ChatOutput>(info: ChatInfo, fn: () => T | Promise<T>): Promise<T> {
  if (!enabled) return fn();
  const { config, messages } = info;
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  const rest = messages.filter((m) => m.role !== "system");
  const tools = JSON.stringify(info.tools.map(flattenTool));
  const question = current.getStore();
  // The final answer turn offers no tools and must not hide the ones the agent had.
  if (info.tools.length) question?.agentSpan.setAttribute("gen_ai.tool.definitions", tools);

  return Sentry.startSpan({
    op: "gen_ai.chat",
    name: `chat ${config.model}`,
    attributes: {
      ...question?.attributes,
      ...requestAttributes("chat", config),
      "gen_ai.system_instructions": systemInstructions(system),
      "gen_ai.tool.definitions": tools,
      "gen_ai.input.messages": toMessages(rest),
    },
  }, (span) => recordThrow(span, async () => {
    const out = await fn();
    // Tool call ids count up over the conversation, so this turn continues after the earlier ones.
    const earlierCalls = rest.reduce((n, m) => n + (m.toolCalls?.length ?? 0), 0);
    span.setAttributes({
      "gen_ai.output.messages":
        toMessages([{ role: "assistant", content: out.content, toolCalls: out.toolCalls }], earlierCalls),
      "gen_ai.response.finish_reasons": JSON.stringify([out.finishReason]),
      "gen_ai.response.model": config.model,
      ...usage(out.inputTokens, out.outputTokens),
    });
    return out;
  }));
}

export async function withTool<T extends ToolResult>(info: ToolInfo, fn: () => T | Promise<T>): Promise<T> {
  const out = await tracedTool(info, fn);
  onTool?.(info, out);
  return out;
}

async function tracedTool<T extends ToolResult>(info: ToolInfo, fn: () => T | Promise<T>): Promise<T> {
  if (!enabled) return fn();
  return Sentry.startSpan({
    op: "gen_ai.execute_tool",
    name: `execute_tool ${info.name}`,
    attributes: {
      ...current.getStore()?.attributes,
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.provider.name": "ollama",
      "gen_ai.agent.name": AGENT,
      "gen_ai.tool.name": info.name,
      "gen_ai.tool.description": info.description,
      "gen_ai.tool.call.arguments": JSON.stringify(info.arguments),
    },
  }, (span) => recordThrow(span, async () => {
    const out = await fn();
    span.setAttribute("gen_ai.tool.call.result", out.result);
    if (out.error) markError(span, "tool_error", out.result);
    return out;
  }));
}

/** Call before the process exits. Never throws: losing a trace must not lose a run. False when traces were lost. */
export async function flushTracing(): Promise<boolean> {
  if (!enabled) return true;
  let sent = await Sentry.flush(FLUSH_TIMEOUT_MS).catch(() => false);
  // A delivery that is being tried again is no longer known to the SDK, so wait for those here.
  if (sending.size) {
    await Promise.allSettled(sending);
    sent = true;
  }
  if (!sent) console.warn("Sentry: not every trace was sent before the timeout.");
  if (undelivered) console.warn(`Sentry: ${undelivered} deliveries failed; traces are missing. Check SENTRY_DSN.`);
  const complete = sent && undelivered === 0;
  undelivered = 0;
  return complete;
}

function requestAttributes(operation: string, config: AgentConfig): Attributes {
  return {
    "gen_ai.operation.name": operation,
    "gen_ai.provider.name": "ollama",
    "gen_ai.agent.name": AGENT,
    "gen_ai.request.model": config.model,
    "gen_ai.request.temperature": config.temperature,
    "gen_ai.request.seed": String(config.seed),
  };
}

function usage(input: number, output: number): Attributes {
  return {
    "gen_ai.usage.input_tokens": input,
    "gen_ai.usage.output_tokens": output,
    "gen_ai.usage.total_tokens": input + output,
  };
}

function systemInstructions(text: string): string {
  return JSON.stringify([{ type: "text", content: text }]);
}

/** Ollama nests a tool under "function"; Sentry documents name, description and parameters at the top. */
function flattenTool(tool: unknown): unknown {
  if (typeof tool !== "object" || tool === null || !("function" in tool)) return tool;
  return { type: "function", ...(tool.function as object) };
}

/** ChatMessage has no tool call ids, so number the calls and match results to them in order. */
function toMessages(messages: ChatMessage[], firstCall = 0): string {
  let nextCall = firstCall;
  let nextResult = firstCall;
  return JSON.stringify(messages.map((m) => {
    if (m.role === "tool") {
      const part: Part = {
        type: "tool_call_response", id: `call_${++nextResult}`, name: m.toolName ?? "", content: m.content,
      };
      return { role: m.role, parts: [part] };
    }
    const parts: Part[] = m.content ? [{ type: "text", content: m.content }] : [];
    for (const call of m.toolCalls ?? []) {
      parts.push({ type: "tool_call", id: `call_${++nextCall}`, name: call.name, arguments: call.arguments });
    }
    return { role: m.role, parts };
  }));
}

/** Ollama errors can quote file paths, and the home path holds the username. */
export const hideHome = (message: string): string => message.replaceAll(homedir(), "~");

function markError(span: Sentry.Span, type: string, message: string): void {
  span.setStatus({ code: SPAN_ERROR, message: hideHome(message) });
  span.setAttribute("error.type", type);
}

async function recordThrow<T>(span: Sentry.Span, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    markError(span, e instanceof Error ? e.name : "unknown", e instanceof Error ? e.message : String(e));
    throw e;
  }
}

/** Keeps error.type to a few values so Sentry can group on it; the full text is the span status message. */
function loopErrorType(error: string): string {
  if (/^step limit/i.test(error)) return "step_limit";
  if (/^unparsable answer/i.test(error)) return "unparsable_answer";
  // Tools report their errors as results, so only the request to Ollama is left.
  return "ollama_error";
}
