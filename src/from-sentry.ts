/**
 * Repeats the check of src/check.ts with nothing but what Sentry stored, then compares Sentry with the saved run.
 * Needs the Sentry CLI, signed in: npm run from-sentry -- <org> runs/<run>.json
 */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import { contradiction } from "./check.ts";
import { parseRun } from "./contracts.ts";
import type { Answer, Step } from "./types.ts";

const run = promisify(execFile);
const PAGE = 100;
type Row = Record<string, string | number | boolean | null>;

const [org, file] = process.argv.slice(2);
if (!org || !file) throw new Error("Usage: npm run from-sentry -- <org> runs/<run>.json");
const saved = parseRun(JSON.parse(readFileSync(file, "utf8")));

async function rows(op: string, fields: string[]): Promise<Row[]> {
  const all: Row[] = [];
  for (;;) {
    const params = new URLSearchParams({
      dataset: "spans", project: "-1", statsPeriod: "14d", per_page: String(PAGE), cursor: `0:${all.length}:0`,
      sort: "timestamp", query: `span.op:${op} lathos.run_id:${saved.runId}`,
    });
    for (const f of ["trace", "timestamp", "lathos.question_id", ...fields]) params.append("field", f);
    const { stdout } = await run("sentry", ["api", `organizations/${org}/events/?${params}`], { maxBuffer: 1e8 });
    const { data } = JSON.parse(stdout) as { data: Row[] };
    all.push(...data);
    if (data.length < PAGE) return all;
  }
}

const RIGHT = "tags[lathos.right,boolean]";
const kept = new Set(saved.results.map((r) => r.traceId));
const found = await Promise.all([
  rows("gen_ai.invoke_agent", [RIGHT, "lathos.reason", "gen_ai.output.messages", "gen_ai.usage.total_tokens", "error.type"]),
  rows("gen_ai.chat", ["gen_ai.usage.total_tokens"]),
  rows("gen_ai.execute_tool", ["gen_ai.tool.name", "gen_ai.tool.call.arguments", "gen_ai.tool.call.result", "error.type"]),
]);
// A question asked again after a timeout has an older trace that the saved run no longer counts.
const [agents, chats, tools] = found.map((list) => list.filter((row) => kept.has(String(row.trace)))) as [Row[], Row[], Row[]];
const older = found[0].length - agents.length;
if (older) console.log(`${older} older traces of questions that were asked again are left out.\n`);

/** The final answer as the trace holds it, or null when the question ended without one. */
function answerOf(agent: Row): Answer | null {
  if (agent["error.type"]) return null;
  const [message] = JSON.parse(String(agent["gen_ai.output.messages"])) as { parts: { content?: string }[] }[];
  return JSON.parse(message?.parts[0]?.content ?? "null") as Answer | null;
}

const totals = { wrongYes: 0, caught: 0, falseAlarms: 0 };
for (const agent of agents) {
  const answer = answerOf(agent);
  // A yes that was held back was not given.
  if (!answer?.canGetHome || agent["lathos.reason"] === "not_sure") continue;
  // Only the two station names come from here, never the true answer.
  const { from, to } = saved.results.find((r) => r.question.id === agent["lathos.question_id"])!.question;
  const steps = tools.filter((t) => t.trace === agent.trace && t["gen_ai.tool.name"] !== "self_check").map((t): Step => ({
    kind: "tool", startedMs: 0, durationMs: 0, name: String(t["gen_ai.tool.name"]),
    arguments: JSON.parse(String(t["gen_ai.tool.call.arguments"])) as Record<string, unknown>,
    result: String(t["gen_ai.tool.call.result"]), error: Boolean(t["error.type"]),
  }));
  const problem = contradiction(answer, steps, { from, home: to });
  const right = String(agent[RIGHT]) === "true";
  if (!right) totals.wrongYes++;
  if (!problem) continue;
  totals[right ? "falseAlarms" : "caught"]++;
  console.log(`${agent["lathos.question_id"]}  ${right ? "false alarm" : "caught     "}  ${problem}  trace ${agent.trace}`);
}
console.log(`\nFrom Sentry alone: ${totals.caught} of ${totals.wrongYes} wrong yes answers caught, ${totals.falseAlarms} false alarms.`);

const sum = (list: Row[]) => list.reduce((n, r) => n + Number(r["gen_ai.usage.total_tokens"] ?? 0), 0);
const steps = saved.results.flatMap((r) => r.steps);
const table: [string, number, number][] = [
  ["questions", saved.results.length, agents.length],
  ["model calls", steps.filter((s) => s.kind === "chat").length, chats.length],
  ["tool calls", steps.filter((s) => s.kind === "tool").length, tools.length],
  ["tokens", steps.reduce((n, s) => n + (s.kind === "chat" ? s.inputTokens + s.outputTokens : 0), 0), sum(chats)],
  ["right answers", saved.results.filter((r) => r.grade.right).length, agents.filter((a) => String(a[RIGHT]) === "true").length],
];
for (const [name, here, there] of table) console.log(`${name.padEnd(14)} saved ${here}, Sentry ${there}${here === there ? "" : "  DIFFERS"}`);
if (table.some(([, here, there]) => here !== there)) process.exitCode = 1;
