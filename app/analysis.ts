/** Everything the site works out from saved steps, on the server. Nothing here is typed in by hand. */
import { callKey } from "../src/tools.ts";
import { toService } from "../src/time.ts";
import type { ChatStep, PageResult, PageRun, Step, Stop } from "../src/types.ts";
import { tableOf } from "./findings.ts";
import { timetable } from "./runs.ts";

export interface Trouble { row: number; text: string }

/** The first step that is visibly off in a wrong answer. A sign, not a proven cause. */
export function firstTrouble(r: PageResult): Trouble | null {
  if (r.grade.right) return null;
  const seen = new Set<string>();
  let row = -1;
  for (const s of r.steps) {
    if (s.kind === "chat") {
      if (s.content.trim()) row++;
      continue;
    }
    row++;
    if (s.error) return { row, text: "The tool refused this call." };
    if (s.name === "departures") {
      const table = tableOf(s);
      if (table && table !== r.question.serviceDay) return { row, text: `It opened the ${table} timetable. This trip runs on the ${r.question.serviceDay} one.` };
    }
    const key = callKey(s);
    if (seen.has(key)) return { row, text: "It made a call it had already made, and learned nothing new." };
    seen.add(key);
  }
  if (row < 0) return null;
  return { row, text: r.error ?? `No single lookup stands out. The answer does: ${r.grade.detail}` };
}

export interface ClaimedTrain { id: string; ok: boolean; text: string }

/** The agent's own route, checked train by train against the timetable. */
export function checkClaim(r: PageResult): ClaimedTrain[] {
  if (!r.answer?.canGetHome) return [];
  const { question: q } = r;
  const need = timetable.changeMinutes;
  let place = q.from, ready = toService(q.time), lost = false;
  const trains = r.answer.trains.map((id) => timetable.trains.find((t) => t.id === id.trim().toUpperCase()));
  return r.answer.trains.map((id, i): ClaimedTrain => {
    const train = trains[i];
    if (!train) return { id, ok: false, text: "There is no such train." };
    if (train.day !== q.serviceDay) { lost = true; return { id, ok: false, text: `Runs on the ${train.day} timetable, not on this day.` }; }
    if (lost) return { id, ok: false, text: "Cannot be judged, because the route broke before it." };
    const on = train.stops.findIndex((s) => s.station === place && s.depart);
    if (on < 0) { lost = true; return { id, ok: false, text: `Does not leave from ${place}.` }; }
    const depart = train.stops[on]!.depart!;
    const spare = toService(depart) - ready;
    if (spare < 0) {
      lost = true;
      return { id, ok: false, text: `Leaves ${place} at ${depart}, ${-spare} min too early to catch.` };
    }
    const rest = train.stops.slice(on + 1);
    const next = trains[i + 1];
    const after = trains[i + 2];
    // The best place to change: the next train goes the right way from there, and can be caught.
    const fit = (s: Stop): number => {
      const j = next!.stops.findIndex((x) => x.station === s.station && x.depart);
      if (j < 0) return 0;
      const leads = next!.stops.slice(j + 1).some((x) => after ? after.stops.some((y) => y.station === x.station && y.depart) : x.station === q.to);
      const caught = toService(next!.stops[j]!.depart!) >= toService(s.arrive!) + need[s.station]!;
      return 1 + (leads ? 2 : 0) + (caught ? 1 : 0);
    };
    const off = next ? rest.filter((s) => fit(s) > 0).sort((a, b) => fit(b) - fit(a))[0] : rest.find((s) => s.station === q.to);
    if (!off) { lost = true; return { id, ok: false, text: `Leaves ${place} at ${depart}, but never reaches ${next ? `a stop of ${next.id}` : q.to}.` }; }
    const text = `${place} ${depart} to ${off.station} ${off.arrive}.`;
    place = off.station;
    ready = toService(off.arrive!) + need[place]!;
    return { id, ok: true, text };
  });
}

export const chatsOf = (r: PageResult): ChatStep[] => r.steps.filter((s) => s.kind === "chat");

/** Turns in which every call had been made before: what they cost in tokens and time. */
export function wasted(run: PageRun): { turns: number; tokens: number; ms: number; share: number } {
  let turns = 0, tokens = 0, ms = 0, all = 0;
  for (const r of run.results) {
    const seen = new Set<string>();
    for (const c of chatsOf(r)) {
      const cost = c.inputTokens + c.outputTokens;
      all += cost;
      if (c.toolCalls.length && c.toolCalls.every((x) => seen.has(callKey(x)))) { turns++; tokens += cost; ms += c.durationMs; }
      for (const x of c.toolCalls) seen.add(callKey(x));
    }
  }
  return { turns, tokens, ms, share: all ? tokens / all : 0 };
}

export const MOVES = ["departures", "stops", "change_time"] as const;

/** How often each kind of step followed each other one. */
export function transitions(run: PageRun): { rows: string[]; columns: string[]; counts: number[][] } {
  const rows = ["start", ...MOVES], columns = [...MOVES, "answer", "limit"];
  const counts = rows.map(() => columns.map(() => 0));
  for (const r of run.results) {
    let last = 0;
    const move = (name: string) => {
      const c = columns.indexOf(name);
      if (c < 0) return;
      counts[last]![c]!++;
      last = rows.indexOf(name);
    };
    for (const s of r.steps) if (s.kind === "tool") move(s.name);
    move(r.answer ? "answer" : "limit");
  }
  return { rows, columns, counts };
}

export interface Span {
  name: string; op: string; depth: number; start: number; ms: number; error: string | null;
  attributes: [string, string][]; input: string; output: string; tokens: number | null;
}

/** The spans src/trace.ts sends for a question, rebuilt from the saved run with the same names. */
export function spansOf(run: PageRun, r: PageResult): Span[] {
  const { config } = run;
  const chats = chatsOf(r);
  const own: [string, string][] = [
    ["lathos.question_id", r.question.id], ["lathos.question_type", r.question.type],
    ["lathos.run_id", run.runId], ["lathos.variant", config.variant],
  ];
  const usage = (input: number, output: number): [string, string][] => [
    ["gen_ai.usage.input_tokens", String(input)], ["gen_ai.usage.output_tokens", String(output)],
  ];
  const sum = (f: (c: ChatStep) => number) => chats.reduce((n, c) => n + f(c), 0);
  let messages = 2;
  const child = (s: Step): Span => {
    if (s.kind === "tool") {
      messages++;
      return {
        name: `execute_tool ${s.name}`, op: "gen_ai.execute_tool", depth: 1, start: s.startedMs, ms: s.durationMs,
        error: s.error ? "tool_error" : null, attributes: [["gen_ai.tool.name", s.name], ...own],
        input: JSON.stringify(s.arguments), output: s.result, tokens: null,
      };
    }
    const input = `${messages} messages so far`;
    messages++;
    // After the last lookup, the loop adds a message that asks for the final answer.
    if (!s.toolCalls.length) messages++;
    return {
      name: `chat ${config.model}`, op: "gen_ai.chat", depth: 1, start: s.startedMs, ms: s.durationMs, error: null,
      attributes: [["gen_ai.request.model", config.model], ["gen_ai.request.temperature", String(config.temperature)], ["gen_ai.response.finish_reasons", s.finishReason], ...usage(s.inputTokens, s.outputTokens), ...own],
      input, output: [s.content.trim(), ...s.toolCalls.map((c) => `${c.name}(${JSON.stringify(c.arguments)})`)].filter(Boolean).join("\n"),
      tokens: s.inputTokens + s.outputTokens,
    };
  };
  return [{
    name: "invoke_agent Lathos", op: "gen_ai.invoke_agent", depth: 0, start: 0, ms: r.durationMs, error: r.error,
    attributes: [["lathos.right", String(r.grade.right)], ["lathos.reason", r.grade.reason], ...own, ...usage(sum((c) => c.inputTokens), sum((c) => c.outputTokens))],
    input: r.question.text, output: r.answer ? JSON.stringify(r.answer) : r.error ?? "", tokens: sum((c) => c.inputTokens + c.outputTokens),
  }, ...r.steps.map(child)];
}
