/** Types shared by every module, and the two lists some of them come from. */

/** Clock time "HH:MM", 00:00-23:59. Never "24:10". */
export type Clock = string;

/** Which timetable applies. "weekday" is Monday to Saturday. A service day runs 04:00-03:59. */
export type ServiceDay = "weekday" | "sunday";

export type CalendarDay =
  | "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday";

/** arrive is null at the first stop, depart is null at the last stop. */
export interface Stop { station: string; arrive: Clock | null; depart: Clock | null }

export interface Train { id: string; line: string; day: ServiceDay; stops: Stop[] }

/** data/timetable.json. Train ids are unique across both days. */
export interface Timetable {
  stations: string[];
  lines: { name: string; stations: string[] }[];
  /** Minutes needed to change trains; an entry for every station. */
  changeMinutes: Record<string, number>;
  trains: Train[];
}

export const QUESTION_TYPES = ["direct", "change", "after_midnight", "sunday", "no"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** One entry in data/questions.json (an array). The solver is the only source of the true answer. */
export interface Question {
  id: string;            // "q01".."q40"
  type: QuestionType;
  text: string;          // exactly what the agent is asked
  from: string;
  to: string;
  time: Clock;           // the clock time in the text
  calendarDay: CalendarDay; // the calendar day in the text (00:20 on Monday is calendar Monday)
  serviceDay: ServiceDay;   // the table that applies (00:20 on Monday is "sunday")
}

/** The agent's structured final answer. trains is in travel order, [] when canGetHome is false. */
export interface Answer {
  canGetHome: boolean;
  trains: string[];
  arrival: Clock | null;
  /** The loop held this yes back: the check still found a contradiction. The person is told "I am not sure". */
  unsure?: true;
}

export interface Leg { train: string; from: string; to: string; depart: Clock; arrive: Clock }

/** The solver's answer: the earliest arrival. */
export interface Truth { canGetHome: boolean; legs: Leg[]; arrival: Clock | null }

export const REASONS = [
  "ok", "no_answer", "not_sure", "said_no_but_possible", "said_yes_but_impossible",
  "unknown_train", "wrong_day", "already_left", "missed_connection", "does_not_connect",
] as const;

/** right = canGetHome matches the solver AND, when yes, the listed trains really work. */
export interface Grade {
  right: boolean;
  /** Short machine-readable reason, "ok" when right. */
  reason: (typeof REASONS)[number];
  detail: string;
  /** Reported separately, does not affect right. null when not applicable. */
  arrivalMatches: boolean | null;
}

export interface ToolCall { name: string; arguments: Record<string, unknown> }

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCalls?: ToolCall[];
  toolName?: string;
}

/** One request to the model. startedMs is relative to the start of the question. */
export interface ChatStep {
  kind: "chat";
  startedMs: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  content: string;
  toolCalls: ToolCall[];
  finishReason: string;
}

/** What a tool gives back. result is JSON text; error means the call itself was refused. */
export interface ToolResult { result: string; error: boolean }

export interface ToolStep extends ToolCall, ToolResult { kind: "tool"; startedMs: number; durationMs: number }

export type Step = ChatStep | ToolStep;

export interface AgentConfig {
  /** Names the variant, e.g. "baseline". */
  variant: string;
  model: string;
  systemPrompt: string;
  temperature: number;
  seed: number;
  numCtx: number;
  think: boolean;
  maxSteps: number;
  /** departures also lists where each train calls afterwards, and when. */
  onwardStops: boolean;
  /** departures takes the calendar day by name and works out the timetable itself. */
  calendarDay: boolean;
  /** A repeated identical tool call gets a notice in place of the same result. */
  repeatNotice: boolean;
  /** A yes is compared with the tool results the agent has already seen, and a contradiction is handed back. */
  selfCheck?: boolean;
  /** At the step limit the agent is asked for its answer, where the baseline gives none. */
  lastCall?: boolean;
  /** The self-check gets the two stations from the app, where the person entered them, and not from the model. */
  homeFromApp?: boolean;
  /** A yes that still fails the self-check at the end is not given: the agent says it is not sure. */
  admitDoubt?: boolean;
}

export interface AgentResult {
  answer: Answer | null;
  /** Set when the loop failed (step limit, Ollama error, unparsable answer). */
  error: string | null;
  steps: Step[];
  durationMs: number;
}

export interface QuestionResult extends AgentResult {
  question: Question;
  truth: Truth;
  grade: Grade;
  /** Sentry trace id, null when Sentry is off. */
  traceId: string | null;
  conversationId: string;
}

/** runs/<runId>.json */
export interface RunFile {
  runId: string;
  startedAt: string;     // ISO
  finishedAt: string | null; // null while incomplete
  /** Free text by the person who started the run. */
  note: string;
  /** Hash of the agent, tools, solver and data; see version.ts. */
  code: string;
  /** True when only some of the questions were chosen. */
  partial: boolean;
  /** Ids of the questions to ask, in order. results follows this order. */
  planned: string[];
  sentry: boolean;
  config: AgentConfig;
  machine: { platform: string; cpu: string; memoryGb: number; node: string; ollama: string };
  results: QuestionResult[];
}

/** data/page.json: finished full runs, oldest first. */
export interface PageData { runs: PageRun[] }
export interface PageRun extends Omit<RunFile, "results"> { results: PageResult[] }
/** lastWayHome: null when there was none that evening, absent when the timetable changed since the run. */
export interface PageResult extends QuestionResult { lastWayHome?: Leg[] | null }
