/** Turns the saved steps of one question into rows for the replay. */
import { callKey } from "../src/tools.ts";
import type { Leg, PageResult, Step } from "../src/types.ts";
import { tracksBetween } from "./components/network.ts";
import type { MapView } from "./components/network.ts";
import { lineOf } from "./runs.ts";

export interface TraceRow {
  title: string;
  detail: string;
  note: string | null;
  /** From the start of the model's turn, as shares of the whole question in percent. */
  left: number;
  width: number;
  ms: number;
  /** What came back, one line each. */
  lines: string[];
  view: MapView;
}

const legTracks = (leg: Leg) => tracksBetween(lineOf(leg.train), leg.from, leg.to);

export const tripView = ({ question: { from, to }, truth }: PageResult): MapView =>
  ({ tracks: truth.legs.flatMap(legTracks), strong: [from, to] });

interface Stop { station: string; arrive: string | null; depart: string | null }
interface Reply {
  error?: string; notice?: string; message?: string; minutes?: number; line?: string; stops?: Stop[];
  departures?: { train: string; destination: string; departs: string }[];
  canGetHome?: boolean; trains?: string[]; arrival?: string | null;
}

function parse(text: string): Reply | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? value : null;
  } catch {
    return null;
  }
}

function describe(text: string): string[] {
  const r = parse(text);
  if (!r) return [text];
  if (r.error ?? r.notice) return [(r.error ?? r.notice)!];
  if (r.departures?.length) return r.departures.map((d) => `${d.departs}  ${d.train} to ${d.destination}`);
  if (r.stops) return r.stops.map((s) => `${s.depart ?? s.arrive}  ${s.station}`);
  if (r.message && !r.departures) return [r.message];
  if (r.minutes !== undefined) return [`${r.minutes} minutes to change`];
  if (r.canGetHome === true) return [`Yes: ${r.trains?.join(", then ") || "no trains named"}`, ...(r.arrival ? [`Home at ${r.arrival}`] : [])];
  if (r.canGetHome === false) return ["No, not tonight"];
  return [r.message ?? text];
}

const TITLES: Record<string, string> = { departures: "Trains from", stops: "Stops of", change_time: "Time to change at", self_check: "Self-check" };

/** Tool calls, and what the model wrote. The model's thinking time is counted with the call it led to. */
export function traceRows(result: PageResult): TraceRow[] {
  const total = Math.max(result.durationMs, 1);
  const { from, to } = result.question;
  const rows: TraceRow[] = [];
  const firstRow = new Map<string, number>();
  const seen: string[] = [];
  let turn: Step | null = null;

  for (const step of result.steps) {
    if (step.kind === "chat") turn = step;
    if (step.kind === "chat" && !step.content.trim()) continue;
    const start = turn?.startedMs ?? step.startedMs;
    const ms = step.startedMs + step.durationMs - start;
    const timing = { left: (100 * start) / total, width: (100 * ms) / total, ms };
    const strong = [from, to];

    if (step.kind === "chat") {
      const cut = step.finishReason === "length" ? "Cut off" : null;
      const answer = parse(step.content)?.canGetHome !== undefined;
      rows.push({
        title: answer ? "Answer" : "Model writes", detail: "", note: cut, ...timing,
        lines: describe(step.content), view: { tracks: [], strong, seen: [...seen] },
      });
    } else {
      const key = callKey(step);
      const first = firstRow.get(key);
      if (first === undefined) firstRow.set(key, rows.length + 1);
      const { station, train_id: train, after, day } = step.arguments;
      const place = typeof station === "string" ? station : undefined;
      const reply = parse(step.result);
      const ends = reply?.stops;
      rows.push({
        title: TITLES[step.name] ?? step.name,
        detail: [station ?? train, after, day].filter((x) => x !== undefined).map(String).join(", "),
        note: step.error ? "Error" : first !== undefined ? `Same as step ${first}` : null,
        ...timing,
        lines: describe(step.result),
        view: {
          tracks: ends?.length ? tracksBetween(reply?.line, ends[0]!.station, ends.at(-1)!.station) : [],
          strong, seen: [...seen], active: place,
        },
      });
      if (place) seen.push(place);
    }
    turn = null;
  }
  return rows;
}
