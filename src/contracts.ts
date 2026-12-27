/** Checks data that comes from outside the code: files and Ollama. A type alone does not check anything at run time. */
import { isCalendarDay, isClock } from "./time.ts";
import { QUESTION_TYPES, REASONS } from "./types.ts";
import type {
  AgentConfig, Answer, ChatStep, Grade, Leg, Question, QuestionResult, RunFile, Stop, Timetable, ToolCall, ToolStep, Train, Truth,
} from "./types.ts";

type Check = (value: unknown, at: string) => void;

function fail(at: string, expected: string, value: unknown): never {
  throw new Error(`${at}: expected ${expected}, got ${(JSON.stringify(value) ?? "nothing").slice(0, 80)}`);
}

const is = (expected: string, test: (value: unknown) => boolean): Check => (value, at) => {
  if (!test(value)) fail(at, expected, value);
};
const isObject = (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value);

const text = is("text", (v) => typeof v === "string");
const flag = is("true or false", (v) => typeof v === "boolean");
const number = is("a number", (v) => Number.isFinite(v));
const count = is("a whole number from 0", (v) => Number.isInteger(v) && Number(v) >= 0);
const clock = is("a clock time HH:MM", isClock);
const calendarDay = is("a day of the week", isCalendarDay);
const record = is("an object", isObject);
const oneOf = (...allowed: string[]) => is(`one of ${allowed.join(", ")}`, (v) => (allowed as unknown[]).includes(v));
const orNull = (check: Check): Check => (value, at) => { if (value !== null) check(value, at); };
const optional = (check: Check): Check => (value, at) => { if (value !== undefined && value !== null) check(value, at); };

const listOf = (check: Check): Check => (value, at) => {
  if (!Array.isArray(value)) fail(at, "a list", value);
  value.forEach((item, i) => check(item, `${at}[${i}]`));
};
const object = (fields: Record<string, Check>): Check => (value, at) => {
  record(value, at);
  for (const [key, check] of Object.entries(fields)) check((value as Record<string, unknown>)[key], `${at}.${key}`);
};
/** Like object, but the compiler demands a check for every field of T and allows no others. */
const shape = <T>(fields: Record<keyof T, Check>): Check => object(fields as unknown as Record<string, Check>);

const serviceDay = oneOf("weekday", "sunday");
const stop = shape<Stop>({ station: text, arrive: orNull(clock), depart: orNull(clock) });
const train = shape<Train>({ id: text, line: text, day: serviceDay, stops: listOf(stop) });
const timetable = shape<Timetable>({
  stations: listOf(text),
  lines: listOf(object({ name: text, stations: listOf(text) })),
  changeMinutes: record,
  trains: listOf(train),
});
const question = shape<Question>({
  id: text, type: oneOf(...QUESTION_TYPES), text,
  from: text, to: text, time: clock, calendarDay, serviceDay,
});

const answer = shape<Answer>({ canGetHome: flag, trains: listOf(text), arrival: orNull(clock), unsure: optional(flag) });
const leg = shape<Leg>({ train: text, from: text, to: text, depart: clock, arrive: clock });
const truth = shape<Truth>({ canGetHome: flag, legs: listOf(leg), arrival: orNull(clock) });
const grade = shape<Grade>({
  right: flag,
  reason: oneOf(...REASONS),
  detail: text,
  arrivalMatches: orNull(flag),
});
const toolCall = shape<ToolCall>({ name: text, arguments: record });
const chatStep = shape<ChatStep>({
  kind: oneOf("chat"), startedMs: count, durationMs: count, inputTokens: count, outputTokens: count,
  content: text, toolCalls: listOf(toolCall), finishReason: text,
});
const toolStep = shape<ToolStep>({
  kind: oneOf("tool"), startedMs: count, durationMs: count, name: text, arguments: record, result: text, error: flag,
});
const step: Check = (value, at) => {
  record(value, at);
  ((value as { kind?: unknown }).kind === "tool" ? toolStep : chatStep)(value, at);
};
const config = shape<AgentConfig>({
  variant: text, model: text, systemPrompt: text, temperature: number, seed: number, numCtx: count,
  think: flag, maxSteps: count, onwardStops: flag, calendarDay: flag, repeatNotice: flag, selfCheck: optional(flag), lastCall: optional(flag),
  homeFromApp: optional(flag), admitDoubt: optional(flag),
});
const result = shape<QuestionResult>({
  question, truth, grade, answer: orNull(answer), error: orNull(text), steps: listOf(step),
  durationMs: count, traceId: orNull(text), conversationId: text,
});
const run = shape<RunFile>({
  runId: text, startedAt: text, finishedAt: orNull(text), note: text, code: text, partial: flag, planned: listOf(text),
  sentry: flag, config,
  machine: object({ platform: text, cpu: text, memoryGb: number, node: text, ollama: text }),
  results: listOf(result),
});

function expect(ok: boolean, message: string): void {
  if (!ok) throw new Error(message);
}

export function parseTimetable(value: unknown): Timetable {
  timetable(value, "timetable");
  const t = value as Timetable;
  for (const s of t.stations) count(t.changeMinutes[s], `timetable.changeMinutes.${s}`);
  expect(new Set(t.trains.map((x) => x.id)).size === t.trains.length, "timetable: two trains have the same id");
  for (const { id, stops } of t.trains) {
    expect(stops.length >= 2, `train ${id}: fewer than two stops`);
    stops.forEach((s, i) => {
      expect(t.stations.includes(s.station), `train ${id}: unknown station ${s.station}`);
      expect((s.arrive === null) === (i === 0), `train ${id}: only the first stop has no arrival`);
      expect((s.depart === null) === (i === stops.length - 1), `train ${id}: only the last stop has no departure`);
    });
  }
  return t;
}

export function parseQuestions(value: unknown): Question[] {
  listOf(question)(value, "questions");
  return value as Question[];
}

/** The first two saved runs kept the code version and the partial mark in the note, and had no switches for the fixes. */
function upgrade(value: unknown): unknown {
  if (typeof value !== "object" || value === null || "code" in value) return value;
  const old = value as { note?: unknown; results?: unknown; config?: object };
  const note = String(old.note ?? "");
  const partial = note.startsWith("[partial:");
  const answered = Array.isArray(old.results) ? old.results.map((r) => r?.question?.id) : [];
  return {
    ...old,
    code: /\[code: ([0-9a-f]{8})\]/.exec(note)?.[1] ?? "unknown",
    partial,
    // A full run asked q01 to q40, also when it stopped early.
    planned: partial ? answered : Array.from({ length: 40 }, (_, i) => `q${String(i + 1).padStart(2, "0")}`),
    config: { onwardStops: false, calendarDay: false, repeatNotice: false, ...old.config },
  };
}

export function parseRun(value: unknown): RunFile {
  const upgraded = upgrade(value);
  run(upgraded, "run");
  const r = upgraded as RunFile;
  expect(r.results.every((x, i) => x.question.id === r.planned[i]), `run ${r.runId}: results do not follow the planned questions`);
  expect(r.finishedAt === null || r.results.length === r.planned.length, `run ${r.runId}: marked finished, but questions are missing`);
  expect(r.results.every((x) => (x.traceId !== null) === r.sentry), `run ${r.runId}: trace ids do not fit Sentry being ${r.sentry ? "on" : "off"}`);
  return r;
}

export interface OllamaReply {
  message: { content?: string; tool_calls?: { function: { name: string; arguments?: Record<string, unknown> } }[] };
  done_reason?: string;
  prompt_eval_count: number;
  eval_count: number;
}

/** Token counts are required: a missing count saved as 0 would make the published totals too low. */
export function parseOllamaReply(value: unknown): OllamaReply {
  object({
    message: object({
      content: optional(text),
      tool_calls: optional(listOf(object({ function: object({ name: text, arguments: optional(record) }) }))),
    }),
    done_reason: optional(text),
    prompt_eval_count: count,
    eval_count: count,
  })(value, "Ollama reply");
  return value as OllamaReply;
}
