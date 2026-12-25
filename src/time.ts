import type { CalendarDay, Clock, ServiceDay } from "./types.ts";

const DAY = 24 * 60;
const DAY_START = 4 * 60;
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const WEEK: CalendarDay[] = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const isClock = (value: unknown): value is Clock => typeof value === "string" && CLOCK.test(value);
export const isCalendarDay = (value: unknown): value is CalendarDay => (WEEK as unknown[]).includes(value);

/** Minutes since 00:00 of the service day: 04:00 -> 240, 23:59 -> 1439, 00:20 -> 1460. */
export function toService(clock: Clock): number {
  const match = CLOCK.exec(clock);
  if (!match) throw new RangeError(`Not a clock time (HH:MM): ${clock}`);
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes < DAY_START ? minutes + DAY : minutes;
}

export function toClock(minutes: number): Clock {
  const m = ((minutes % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Before 04:00 the trains still belong to the evening before. */
export function serviceDayOf(day: CalendarDay, time: Clock): ServiceDay {
  const index = WEEK.indexOf(day) - (toService(time) >= DAY ? 1 : 0);
  return WEEK.at(index) === "Sunday" ? "sunday" : "weekday";
}
