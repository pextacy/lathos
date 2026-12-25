import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { test } from "node:test";
import { askAgent, ollamaUrl } from "../src/agent.ts";
import { VARIANTS } from "../src/config.ts";
import { loadTimetable } from "../src/solver.ts";

/** Runs one question against a stub Ollama that gives the same reply every time. */
async function ask(status: number, body: string, variant = "baseline") {
  const server = createServer((_, res) => res.writeHead(status).end(body)).listen(0, "127.0.0.1");
  await new Promise((done) => server.once("listening", done));
  process.env.OLLAMA_HOST = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    return await askAgent(loadTimetable(), "?", VARIANTS[variant]!);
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
