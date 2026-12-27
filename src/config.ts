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

/** A way to search, and nothing about the railway itself: no station, train or time is given away. */
const procedure = `

Work in this order:
1. Call departures for the station where they are, at the current time.
2. Call stops for a train from that list. If it reaches home, note the arrival time.
3. If no train goes all the way, pick a station on its route where other lines leave. Add the change time to your arrival there, and call departures for that station from that later time.
4. Call stops for those trains until one reaches home. Name the trains in the order they are taken.
5. Answer no only after you have checked the later trains and the places to change. Never make the same call twice, and answer as soon as you have a journey that works.`;

const combined: AgentConfig = {
  ...baseline, variant: "combined", systemPrompt: baselinePrompt + procedure,
  onwardStops: true, calendarDay: true, repeatNotice: true, selfCheck: true, lastCall: true,
};

// Each variant is the baseline plus one change, so a change that hurts cannot hide in the next one.
// "combined" is the exception: every change at once, to see whether they add up. "app-home" is combined plus the
// repair of its check: the stations come from the app, and a yes that still fails the check is not given.
export const VARIANTS: Record<string, AgentConfig> = {
  baseline,
  "onward-stops": { ...baseline, variant: "onward-stops", onwardStops: true },
  "calendar-day": { ...baseline, variant: "calendar-day", calendarDay: true },
  "repeat-notice": { ...baseline, variant: "repeat-notice", repeatNotice: true },
  procedure: { ...baseline, variant: "procedure", systemPrompt: baselinePrompt + procedure },
  "self-check": { ...baseline, variant: "self-check", selfCheck: true },
  "last-call": { ...baseline, variant: "last-call", lastCall: true },
  combined,
  "app-home": { ...combined, variant: "app-home", homeFromApp: true, admitDoubt: true },
};
