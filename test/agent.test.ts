import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { test } from "node:test";
import { askAgent, ollamaUrl } from "../src/agent.ts";
import { contradiction } from "../src/check.ts";
import type { Ends } from "../src/check.ts";
import { VARIANTS } from "../src/config.ts";
import { grade, loadTimetable } from "../src/solver.ts";
import { callTool } from "../src/tools.ts";
import type { Step } from "../src/types.ts";

/** Runs one question against a stub Ollama that gives the same reply every time. */
async function ask(status: number, body: string, variant = "baseline", trip: Ends | null = null) {
  const server = createServer((_, res) => res.writeHead(status).end(body)).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  process.env.OLLAMA_HOST = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    return await askAgent(loadTimetable(), "?", VARIANTS[variant]!, trip);
  } finally {
    server.close();
  }
}
const counts = { prompt_eval_count: 10, eval_count: 5 };
const reply = (answer: unknown) => JSON.stringify({ message: { content: JSON.stringify(answer) }, ...counts });

test("OLLAMA_HOST is read the way Ollama reads it", () => {
  for (const [host, url] of [
    ["", "http://127.0.0.1:11434/x"], ["localhost", "http://localhost:11434/x"], ["localhost:99", "http://localhost:99/x"],
    ["[::1]", "http://[::1]:11434/x"], ["https://example.com/", "https://example.com/x"],
  ] as const) {
    process.env.OLLAMA_HOST = host;
    assert.equal(ollamaUrl("/x"), url);
  }
});

test("a badly written arrival keeps the answer", async () => {
  for (const arrival of ["", "N/A", "00:45 (Monday)", null]) {
    const r = await ask(200, reply({ canGetHome: true, trains: ["T1"], arrival }));
    assert.deepEqual(r.answer, { canGetHome: true, trains: ["T1"], arrival: null });
  }
});

test("an answer without trains is unparsable", async () => {
  const r = await ask(200, reply({ canGetHome: true, arrival: null }));
  assert.equal(r.answer, null);
  assert.match(r.error!, /^Unparsable answer/);
});

test("errors do not carry the home path", async () => {
  const r = await ask(500, `cannot open ${homedir()}/model`);
  assert.ok(r.error && !r.error.includes(homedir()), String(r.error));
});

test("only the repeat-notice variant answers a repeated call with a notice", async () => {
  const again = JSON.stringify({
    message: { content: "", tool_calls: [{ function: { name: "change_time", arguments: { station: "Harbour" } } }] }, ...counts,
  });
  for (const [variant, notice] of [["baseline", false], ["repeat-notice", true]] as const) {
    const r = await ask(200, again, variant);
    const results = r.steps.flatMap((s) => (s.kind === "tool" ? [s.result] : []));
    assert.equal(results[0], '{"station":"Harbour","minutes":4}');
    assert.equal(results[1]!.includes("already made this exact call"), notice);
    assert.match(r.error!, /^Step limit reached/);
  }
});

test("a reply without token counts is an error, not a count of 0", async () => {
  const r = await ask(200, JSON.stringify({ message: { content: "Yes" } }));
  assert.equal(r.answer, null);
  assert.match(r.error!, /^Ollama reply\.prompt_eval_count: expected a whole number/);
});

test("only last-call answers at the step limit", async () => {
  const both = JSON.stringify({
    message: { content: JSON.stringify({ canGetHome: false, trains: [], arrival: null }), tool_calls: [{ function: { name: "change_time", arguments: { station: "Harbour" } } }] }, ...counts,
  });
  assert.equal((await ask(200, both)).answer, null);
  const r = await ask(200, both, "last-call");
  assert.deepEqual([r.answer?.canGetHome, r.error], [false, null]);
  assert.equal(r.steps.filter((s) => s.kind === "chat").length, 13);
});

test("the self-check sends an unsupported yes back, twice at most, and never touches a no", async () => {
  const checks = (r: Awaited<ReturnType<typeof ask>>) => r.steps.filter((s) => s.kind === "tool" && s.name === "self_check").length;
  const yes = reply({ canGetHome: true, trains: ["T362"], arrival: null });
  assert.equal(checks(await ask(200, yes)), 0);
  const r = await ask(200, yes, "self-check");
  assert.equal(checks(r), 2);
  assert.deepEqual(r.answer?.trains, ["T362"]);
  const no = await ask(200, reply({ canGetHome: false, trains: [], arrival: null }), "self-check");
  assert.equal(no.steps.filter((s) => s.kind === "chat").length, 2);
});

test("a contradiction is found only in what the agent has seen", () => {
  const t = loadTimetable();
  const see = (name: string, args: Record<string, unknown>): Step =>
    ({ kind: "tool", startedMs: 0, durationMs: 0, name, arguments: args, ...callTool(t, name, args) });
  const yes = (...trains: string[]) => ({ canGetHome: true, trains, arrival: null });
  const opened = (...ids: string[]) => ids.map((id) => see("stops", { train_id: id }));
  assert.match(contradiction(yes("T401", "T362"), opened("T362"))!, /T401, but never looked/);
  assert.equal(contradiction(yes("T401", "T362"), opened("T401", "T362")),
    "T401 reaches Crossgate at 00:57, but T362 leaves there at 00:44.");
  assert.equal(contradiction(yes("T463", "T362"), opened("T463", "T362")), null);
  assert.equal(contradiction(yes("T964", "T379"), opened("T964", "T379")), null, "2 minutes look fine until the change time is known");
  const trip = { from: "Millbrook", home: "Eastwick" };
  assert.equal(contradiction(yes("T463", "T362"), opened("T463", "T362"), trip), null);
  assert.equal(contradiction(yes("T463"), opened("T463"), trip), "T463 does not take you to Eastwick.");
  assert.equal(contradiction(yes("T362"), opened("T362"), trip), "T362 does not leave from Millbrook.");
  assert.match(contradiction(yes("T964", "T379"), [...opened("T964", "T379"), see("change_time", { station: "Crossgate" })])!, /changing takes 4 minutes/);
});

test("app-home checks against the stations from the app, and holds back a yes it cannot support", async () => {
  const yes = reply({ from: "Ashby", home: "Crossgate", canGetHome: true, trains: ["T362"], arrival: null });
  const trip = { from: "Ashby", home: "Millbrook" };
  const r = await ask(200, yes, "app-home", trip);
  assert.deepEqual(r.answer, { canGetHome: true, trains: ["T362"], arrival: null, unsure: true });
  assert.equal(r.steps.filter((s) => s.kind === "tool" && s.name === "self_check").length, 3);
  const verdict = grade(loadTimetable(), { ...trip, to: trip.home, time: "22:00", serviceDay: "weekday" }, r.answer);
  assert.deepEqual([verdict.right, verdict.reason], [false, "not_sure"]);
  const no = await ask(200, reply({ canGetHome: false, trains: [], arrival: null }), "app-home", trip);
  assert.deepEqual(no.answer, { canGetHome: false, trains: [], arrival: null });
  await assert.rejects(ask(200, yes, "app-home"), /needs the two stations/);
});
