import type { AgentConfig } from "./types.ts";

const baselinePrompt = `You help people find out whether they can still get home by train tonight.

The user tells you where they are, where home is, and the current day and time. Work out whether they can still reach home by train within the current service day, either directly or by changing trains. If they can, choose the journey that arrives earliest.

You have three tools:
- departures: the next trains leaving a station
- stops: all stops and times of one train
- change_time: the minutes needed to change trains at a station

Use only what the tools return. Do not guess or invent trains, stations or times.

Your final answer has these fields:
- canGetHome: true if they can reach home, false if not
- trains: the ids of the trains to take, in travel order; an empty list if they cannot get home
- arrival: the arrival time at the home station as HH:MM; null if they cannot get home`;

const baseline: AgentConfig = {
  variant: "baseline",
  model: "qwen3:8b",
  systemPrompt: baselinePrompt,
  temperature: 0,
  seed: 7,
  numCtx: 8192,
  think: false,
  maxSteps: 12,
  onwardStops: false,
  calendarDay: false,
  repeatNotice: false,
};

// Each variant is the baseline plus one change, so a change that hurts cannot hide in the next one.
export const VARIANTS: Record<string, AgentConfig> = {
  baseline,
  "onward-stops": { ...baseline, variant: "onward-stops", onwardStops: true },
  "calendar-day": { ...baseline, variant: "calendar-day", calendarDay: true },
  "repeat-notice": { ...baseline, variant: "repeat-notice", repeatNotice: true },
};
