/** Looks up solved trips. Runs in the browser, so it must not import Node modules. Times are service minutes. */
import type { ServiceDay } from "./types.ts";

export type PlanLeg = [train: string, from: number, to: number, depart: number, arrive: number];
/** The best way for anyone who is at the station by `until`. */
export type PlanWay = [until: number, legs: PlanLeg[]];
type PlanStop = [station: number, arrive: number | null, depart: number | null];

/** public/trips.json */
export interface PlanData {
  stations: string[];
  change: number[];
  trains: [id: string, day: ServiceDay, line: string, stops: PlanStop[]][];
  trips: Record<string, PlanWay[]>;
}

export const tripKey = (from: number, to: number, day: ServiceDay) => `${from}-${to}-${day}`;

export const wayAt = (d: PlanData, from: number, to: number, day: ServiceDay, time: number): PlanLeg[] | null =>
  d.trips[tripKey(from, to, day)]?.find(([until]) => until >= time)?.[1] ?? null;

export const lastWay = (d: PlanData, from: number, to: number, day: ServiceDay): PlanWay | null =>
  d.trips[tripKey(from, to, day)]?.at(-1) ?? null;

/** Spare minutes at each change, beyond what the change needs. */
export const slack = (d: PlanData, legs: PlanLeg[]): number[] =>
  legs.slice(1).map((leg, i) => leg[3] - legs[i]![4] - d.change[leg[1]]!);

export const reachable = (d: PlanData, from: number, day: ServiceDay, time: number): number[] =>
  d.stations.flatMap((_, to) => (to !== from && wayAt(d, from, to, day, time) ? [to] : []));

export interface Departure { train: string; line: string; to: number; at: number }
export function board(d: PlanData, station: number, day: ServiceDay, time: number, most = 6): Departure[] {
  return d.trains.filter((x) => x[1] === day)
    .flatMap(([train, , line, stops]) => stops.flatMap(([s, , at]) =>
      s === station && at !== null && at >= time ? [{ train, line, to: stops.at(-1)![0], at }] : []))
    .sort((a, b) => a.at - b.at).slice(0, most);
}
