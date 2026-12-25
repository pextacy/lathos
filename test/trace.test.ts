import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, hostname, userInfo } from "node:os";
import { after, before, test } from "node:test";
import { gunzipSync } from "node:zlib";
import { flushTracing, initTracing, withChat, withQuestion, withTool } from "../src/trace.ts";
import type { AgentConfig, AgentResult, ChatMessage, Grade } from "../src/types.ts";

interface Span {
  trace_id: string; span_id: string; parent_span_id?: string; name: string;
  status: string; is_segment: boolean; attributes: Record<string, { value: unknown }>;
}
interface Item { type: string; payload: string }

const config: AgentConfig = {
  variant: "baseline", model: "test-model:1b", systemPrompt: "Be brief.",
  temperature: 0, seed: 7, numCtx: 4096, think: false, maxSteps: 5, onwardStops: false, calendarDay: false, repeatNotice: false,
};
const tools = [{ type: "function", function: { name: "stops", description: "Stops of a train", parameters: {} } }];
const right: Grade = { right: true, reason: "ok", detail: "", arrivalMatches: true };
const wrong: Grade = { right: false, reason: "missed_connection", detail: "", arrivalMatches: false };

let bodies: string[] = [];
let status = 200;
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  // A slow server shows whether flush really waits.
  await new Promise((r) => setTimeout(r, 200));
  const raw = Buffer.concat(chunks);
  bodies.push((req.headers["content-encoding"] === "gzip" ? gunzipSync(raw) : raw).toString());
  res.statusCode = status;
  res.end("{}");
});
let dsn = "";

before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  dsn = `http://key@127.0.0.1:${(server.address() as AddressInfo).port}/1`;
});
after(() => { server.close(); });

function items(): Item[] {
  return bodies.flatMap((body) => {
    const lines = body.trimEnd().split("\n").slice(1);
    const out: Item[] = [];
    for (let i = 0; i < lines.length; i += 2) out.push({ type: JSON.parse(lines[i]!).type, payload: lines[i + 1]! });
    return out;
  });
}
function spans(): Span[] {
  return items().filter((i) => i.type === "span").flatMap((i) => JSON.parse(i.payload).items as Span[]);
}
const value = (s: Span, key: string) => s.attributes[key]?.value;
const json = (s: Span, key: string) => JSON.parse(String(value(s, key)));
const ofQuestion = (id: string) => spans().filter((s) => value(s, "lathos.question_id") === id);
const byName = (list: Span[], name: string) => list.filter((s) => s.name === name);

/** One question the way the agent runs it: chat, tool, chat, finish. */
function ask(id: string, grade: Grade | null, over: Partial<AgentResult> = {}, toolFails = false) {
  return withQuestion({
    questionId: id, questionType: "change", runId: "run-1", conversationId: `run-1-${id}`, config, input: `Text of ${id}`,
  }, async (h) => {
    const call = { name: "stops", arguments: { train_id: "H1" } };
    const messages: ChatMessage[] = [{ role: "system", content: "Be brief." }, { role: "user", content: `Text of ${id}` }];
    const base = { startedMs: 0, durationMs: 1 };
    const first = await withChat({ config, messages, tools }, async () => ({
      kind: "chat" as const, ...base, content: "", toolCalls: [call],
      inputTokens: 100, outputTokens: 10, finishReason: "stop",
    }));
    const toolOut = await withTool({ name: "stops", description: "Stops of a train", arguments: call.arguments },
      () => ({ result: `result for ${id}`, error: toolFails }));
    messages.push({ role: "assistant", content: "", toolCalls: [call] },
      { role: "tool", content: toolOut.result, toolName: "stops" });
    const second = await withChat({ config, messages, tools: [] }, async () => ({
      kind: "chat" as const, ...base, content: "Yes.", toolCalls: [call],
      inputTokens: 200, outputTokens: 20, finishReason: "stop",
    }));
    h.finish({
      answer: { canGetHome: true, trains: ["H1"], arrival: "23:50" }, error: null, steps: [first, second], durationMs: 3, ...over,
    }, grade);
    return id;
  });
}

test("without SENTRY_DSN everything still runs and nothing is sent", async () => {
  delete process.env.SENTRY_DSN;
  assert.equal(initTracing(), false);
  assert.deepEqual(await ask("off", right), { value: "off", traceId: null });
  await assert.rejects(withTool({ name: "x", description: "", arguments: {} }, () => { throw new Error("boom"); }), /boom/);
  await flushTracing();
  assert.equal(bodies.length, 0);
});

test("a malformed SENTRY_DSN is refused", () => {
  // In its own process, so that this one still starts Sentry only once.
  const script = `import { initTracing } from ${JSON.stringify(new URL("../src/trace.ts", import.meta.url).href)}; initTracing();`;
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", script],
    { env: { ...process.env, SENTRY_DSN: "not-a-dsn" }, encoding: "utf8" });
  assert.notEqual(child.status, 0);
  assert.match(child.stderr, /SENTRY_DSN is not a valid DSN/);
});

test("a question becomes one trace: agent, chat, tool, chat", async () => {
  process.env.SENTRY_DSN = dsn;
  assert.equal(initTracing(), true);
  const { value: returned, traceId } = await ask("q01", right);
  await flushTracing();

  assert.equal(returned, "q01");
  assert.deepEqual([...new Set(items().map((i) => i.type))], ["span"]);
  const all = ofQuestion("q01");
  assert.equal(all.length, 4);
  assert.ok(all.every((s) => s.trace_id === traceId && s.status === "ok"));

  const agent = byName(all, "invoke_agent Lathos")[0]!;
  assert.equal(agent.parent_span_id, undefined);
  assert.equal(agent.is_segment, true);
  assert.ok(all.filter((s) => s !== agent).every((s) => s.parent_span_id === agent.span_id));
  for (const s of all) {
    assert.equal(value(s, "gen_ai.conversation.id"), "run-1-q01");
    assert.equal(value(s, "gen_ai.provider.name"), "ollama");
    assert.equal(value(s, "gen_ai.agent.name"), "Lathos");
    assert.equal(value(s, "lathos.question_type"), "change");
    assert.equal(value(s, "lathos.run_id"), "run-1");
    assert.equal(value(s, "lathos.variant"), "baseline");
  }

  assert.equal(value(agent, "sentry.op"), "gen_ai.invoke_agent");
  assert.equal(value(agent, "gen_ai.operation.name"), "invoke_agent");
  assert.equal(value(agent, "gen_ai.usage.input_tokens"), 300);
  assert.equal(value(agent, "gen_ai.usage.output_tokens"), 30);
  assert.equal(value(agent, "gen_ai.usage.total_tokens"), 330);
  assert.equal(value(agent, "lathos.right"), true);
  assert.equal(value(agent, "lathos.reason"), "ok");
  assert.equal(value(agent, "lathos.can_get_home"), true);
  assert.deepEqual(json(agent, "gen_ai.input.messages"), [{ role: "user", parts: [{ type: "text", content: "Text of q01" }] }]);

  assert.equal(json(agent, "gen_ai.tool.definitions")[0].name, "stops");

  const chats = byName(all, "chat test-model:1b");
  assert.equal(chats.length, 2);
  const second = chats.find((s) => value(s, "gen_ai.usage.input_tokens") === 200)!;
  const first = chats.find((s) => s !== second)!;
  assert.equal(value(first, "sentry.op"), "gen_ai.chat");
  assert.equal(value(first, "gen_ai.operation.name"), "chat");
  assert.equal(value(first, "gen_ai.request.model"), "test-model:1b");
  assert.equal(value(first, "gen_ai.response.model"), "test-model:1b");
  assert.equal(value(first, "gen_ai.request.temperature"), 0);
  assert.equal(value(first, "gen_ai.usage.total_tokens"), 110);
  assert.deepEqual(json(first, "gen_ai.response.finish_reasons"), ["stop"]);
  assert.deepEqual(json(first, "gen_ai.system_instructions"), [{ type: "text", content: "Be brief." }]);
  assert.deepEqual(json(first, "gen_ai.tool.definitions"),
    [{ type: "function", name: "stops", description: "Stops of a train", parameters: {} }]);
  const callPart = { type: "tool_call", id: "call_1", name: "stops", arguments: { train_id: "H1" } };
  assert.deepEqual(json(first, "gen_ai.output.messages"), [{ role: "assistant", parts: [callPart] }]);
  assert.deepEqual(json(second, "gen_ai.input.messages"), [
    { role: "user", parts: [{ type: "text", content: "Text of q01" }] },
    { role: "assistant", parts: [callPart] },
    { role: "tool", parts: [{ type: "tool_call_response", id: "call_1", name: "stops", content: "result for q01" }] },
  ]);
  assert.equal(json(second, "gen_ai.output.messages")[0].parts[1].id, "call_2");

  const tool = byName(all, "execute_tool stops")[0]!;
  assert.equal(value(tool, "sentry.op"), "gen_ai.execute_tool");
  assert.equal(value(tool, "gen_ai.operation.name"), "execute_tool");
  assert.equal(value(tool, "gen_ai.tool.name"), "stops");
  assert.equal(value(tool, "gen_ai.tool.description"), "Stops of a train");
  assert.deepEqual(json(tool, "gen_ai.tool.call.arguments"), { train_id: "H1" });
  assert.equal(value(tool, "gen_ai.tool.call.result"), "result for q01");
});

test("questions running at the same time do not leak into each other", async () => {
  const ids = ["q02", "q03", "q04"];
  const done = await Promise.all(ids.map((id) => ask(id, right)));
  await flushTracing();
  assert.equal(new Set(done.map((d) => d.traceId)).size, 3);
  for (const [i, id] of ids.entries()) {
    const list = ofQuestion(id);
    assert.equal(list.length, 4);
    assert.ok(list.every((s) => s.trace_id === done[i]!.traceId && value(s, "gen_ai.conversation.id") === `run-1-${id}`));
  }
});

test("a wrong answer is not a span error, a failed loop is", async () => {
  await ask("q05", wrong);
  await ask("q06", { ...wrong, reason: "no_answer" }, { answer: null, error: "Step limit of 5 reached" });
  await ask("q09", null, { answer: null, error: "Unparsable answer: the next step limit" });
  await ask("q10", null, { answer: null, error: `Ollama returned 500: cannot open ${homedir()}/model` });
  await flushTracing();

  const graded = byName(ofQuestion("q05"), "invoke_agent Lathos")[0]!;
  assert.equal(graded.status, "ok");
  assert.equal(value(graded, "error.type"), undefined);
  assert.equal(value(graded, "lathos.right"), false);
  assert.equal(value(graded, "lathos.reason"), "missed_connection");

  const failed = byName(ofQuestion("q06"), "invoke_agent Lathos")[0]!;
  assert.equal(failed.status, "error");
  assert.equal(value(failed, "error.type"), "step_limit");
  assert.equal(value(failed, "sentry.status.message"), "Step limit of 5 reached");
  assert.equal(value(failed, "lathos.can_get_home"), undefined);

  const unparsable = byName(ofQuestion("q09"), "invoke_agent Lathos")[0]!;
  assert.equal(value(unparsable, "error.type"), "unparsable_answer");
  assert.equal(value(unparsable, "lathos.right"), undefined);
  const ollama = byName(ofQuestion("q10"), "invoke_agent Lathos")[0]!;
  assert.equal(value(ollama, "error.type"), "ollama_error");
  assert.equal(value(ollama, "sentry.status.message"), "Ollama returned 500: cannot open ~/model");
});

test("a failing tool marks only the tool span, a throw marks its span and is passed on", async () => {
  await ask("q07", right, {}, true);
  await assert.rejects(withQuestion({
    questionId: "q08", questionType: "no", runId: "run-1", conversationId: "run-1-q08", config, input: "x",
  }, () => withChat({ config, messages: [], tools }, async () => { throw new TypeError("fetch failed"); })), /fetch failed/);
  await flushTracing();

  const failed = ofQuestion("q07").filter((s) => s.status === "error");
  assert.deepEqual(failed.map((s) => s.name), ["execute_tool stops"]);
  assert.equal(value(failed[0]!, "error.type"), "tool_error");
  const thrown = ofQuestion("q08");
  assert.equal(thrown.length, 2);
  assert.ok(thrown.every((s) => s.status === "error" && value(s, "error.type") === "TypeError"));
});

test("flushTracing warns when Sentry refuses traces, and stays quiet otherwise", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  await ask("q11", right);
  assert.equal(await flushTracing(), true);
  assert.equal(warn.mock.callCount(), 0);
  status = 401;
  await ask("q12", right);
  assert.equal(await flushTracing(), false);
  status = 200;
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0]!.arguments[0]), /1 deliveries failed/);
});

test("hostname, username and paths are not sent", () => {
  const everything = bodies.join("\n").toLowerCase();
  assert.ok(everything.includes("invoke_agent lathos"));
  for (const secret of [hostname(), hostname().split(".")[0]!, userInfo().username, process.cwd()]) {
    assert.ok(!everything.includes(secret.toLowerCase()), "machine detail found in an envelope");
  }
});

test("flushTracing delivers every trace before process.exit", async () => {
  bodies = [];
  const script = `
    import { flushTracing, initTracing, withQuestion, withTool } from ${JSON.stringify(new URL("../src/trace.ts", import.meta.url).href)};
    initTracing();
    const config = ${JSON.stringify(config)};
    for (let i = 0; i < 40; i++) {
      await withQuestion({ questionId: "x" + i, questionType: "no", runId: "r", conversationId: "c" + i, config, input: "" },
        () => withTool({ name: "stops", description: "", arguments: {} }, () => ({ result: "", error: false })));
    }
    await flushTracing();
    process.exit(0);`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", script],
    { env: { ...process.env, SENTRY_DSN: dsn }, stdio: "inherit" });
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
  assert.equal(spans().length, 80);
  assert.equal(new Set(spans().map((s) => s.trace_id)).size, 40);
});
