import { WEEK, isCalendarDay, isClock, serviceDayOf, toService } from "./time.ts";
import type { AgentConfig, ServiceDay, Timetable, ToolCall, ToolResult } from "./types.ts";

export type ToolOptions = Pick<AgentConfig, "onwardStops" | "calendarDay">;
const PLAIN: ToolOptions = { onwardStops: false, calendarDay: false };

const MAX_DEPARTURES = 5;

interface Parameter { type: "string"; enum?: string[]; description: string }

/** A tool in the form Ollama expects. */
interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: { type: "object"; properties: Record<string, Parameter>; required: string[] };
  };
}

const serviceDayParameter: Parameter = {
  type: "string", enum: ["weekday", "sunday"],
  description:
    "Which timetable applies: 'weekday' is Monday to Saturday, 'sunday' is Sunday. " +
    "A service day runs from 04:00 to 03:59 the next morning, so times from 00:00 to 03:59 belong to the service day that began the evening before.",
};
const calendarDayParameter: Parameter = {
  type: "string", enum: WEEK,
  description: "The calendar day at the time given in 'after'. It changes at midnight: on a journey that began on Saturday evening, a departure after 00:00 is on Sunday. The tool picks the right timetable.",
};

/** The tools as one variant offers them. */
export const toolsFor = ({ onwardStops, calendarDay }: ToolOptions): ToolDefinition[] => [
  {
    type: "function",
    function: {
      name: "departures",
      description:
        `List trains leaving a station at or after a given time, within one service day, in order of departure. Returns at most the next ${MAX_DEPARTURES}. ` +
        (onwardStops
          ? "Each has the train id, line, final destination, departure time from this station, and the later stops with arrival times. "
          : "Each has the train id, line, final destination and departure time from this station. ") +
        "A service day runs from 04:00 to 03:59, so trains after midnight are listed after the evening trains of the same service day.",
      parameters: {
        type: "object",
        properties: {
          station: { type: "string", description: "Station name, for example as it appears in the question." },
          after: { type: "string", description: "Earliest departure time, 24-hour HH:MM from 00:00 to 23:59." },
          day: calendarDay ? calendarDayParameter : serviceDayParameter,
        },
        required: ["station", "after", "day"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "stops",
      description:
        "List every stop of one train in travel order, with arrival and departure times (HH:MM), its line, and the timetable it runs on ('weekday' is Monday to Saturday, or 'sunday'). " +
        "The arrival is null at the first stop and the departure is null at the last stop.",
      parameters: {
        type: "object",
        properties: {
          train_id: { type: "string", description: "Train id, as returned by departures." },
        },
        required: ["train_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "change_time",
      description: "Get the minimum number of minutes needed between arriving on one train and departing on another at a station.",
      parameters: {
        type: "object",
        properties: {
          station: { type: "string", description: "Station name." },
        },
        required: ["station"],
      },
    },
  },
];

/** The baseline's tools. */
export const toolDefinitions = toolsFor(PLAIN);

/** The same for two calls with the same name and arguments, whatever the argument order. */
export const callKey = (call: ToolCall): string =>
  JSON.stringify([call.name, Object.entries(call.arguments).sort()]);

const ok = (value: unknown): ToolResult => ({ result: JSON.stringify(value), error: false });
const fail = (message: string): ToolResult => ({ result: JSON.stringify({ error: message }), error: true });
const show = (value: unknown) => value === undefined ? "nothing" : JSON.stringify(value);

function departures(t: Timetable, station: string, after: unknown, day: unknown, options: ToolOptions): ToolResult {
  if (!isClock(after))
    return fail(`after must be a 24-hour time HH:MM from 00:00 to 23:59, got ${show(after)}.`);
  let table: ServiceDay;
  if (options.calendarDay) {
    if (!isCalendarDay(day)) return fail(`day must be one of ${WEEK.join(", ")}, got ${show(day)}.`);
    table = serviceDayOf(day, after);
  } else {
    if (day !== "weekday" && day !== "sunday")
      return fail(`day must be "weekday" (Monday to Saturday) or "sunday", got ${show(day)}.`);
    table = day;
  }

  // The day comes back as it was asked, so the model can reuse it in its next call.
  const head = { station, day, ...(options.calendarDay && { timetable: table }) };
  const earliest = toService(after);
  const found = t.trains
    .filter((train) => train.day === table)
    .flatMap((train) => train.stops
      .filter((stop) => stop.station === station)
      .flatMap((stop) => stop.depart === null ? [] : [{
        train: train.id,
        line: train.line,
        destination: train.stops.at(-1)!.station,
        departs: stop.depart,
        ...(options.onwardStops && {
          then: train.stops.slice(train.stops.indexOf(stop) + 1).map((s) => ({ station: s.station, arrives: s.arrive })),
        }),
      }]))
    .filter((d) => toService(d.departs) >= earliest)
    .sort((a, b) => toService(a.departs) - toService(b.departs))
    .slice(0, MAX_DEPARTURES);

  if (found.length === 0)
    return ok({ ...head, departures: [],
      message: `No trains leave ${station} from ${after} until the ${table} service day ends at 03:59.` });
  return ok({ ...head, departures: found });
}

export function callTool(t: Timetable, name: string, args: Record<string, unknown>, options: ToolOptions = PLAIN): ToolResult {
  try {
    if (name === "stops") {
      const train = t.trains.find((x) => x.id === args.train_id);
      if (!train) return fail(`Unknown train_id ${show(args.train_id)}. Use a train id returned by departures.`);
      return ok({ train: train.id, line: train.line, day: train.day, stops: train.stops });
    }

    if (name === "departures" || name === "change_time") {
      const { station } = args;
      if (typeof station !== "string" || !t.stations.includes(station))
        return fail(`Unknown station ${show(station)}. Stations: ${t.stations.join(", ")}.`);
      if (name === "departures") return departures(t, station, args.after, args.day, options);
      return ok({ station, minutes: t.changeMinutes[station] });
    }

    return fail(`Unknown tool ${show(name)}. Tools: ${toolDefinitions.map((d) => d.function.name).join(", ")}.`);
  } catch (e) {
    return fail(`The tool failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
