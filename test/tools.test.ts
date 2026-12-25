import assert from "node:assert/strict";
import { test } from "node:test";
import { loadTimetable } from "../src/solver.ts";
import { callTool, toolDefinitions, toolsFor } from "../src/tools.ts";
import type { ServiceDay, Timetable, Train } from "../src/types.ts";

const train = (id: string, day: ServiceDay, depart: string, arrive: string): Train => ({
  id, line: "Red", day,
  stops: [
    { station: "A", arrive: null, depart },
    { station: "B", arrive, depart: null },
  ],
});

// Deliberately out of order.
const t: Timetable = {
  stations: ["A", "B"],
  lines: [{ name: "Red", stations: ["A", "B"] }],
  changeMinutes: { A: 4, B: 6 },
  trains: [
    train("R7", "weekday", "00:20", "00:40"),
    train("R1", "weekday", "04:00", "04:20"),
    train("R6", "weekday", "23:50", "00:10"),
    train("R5", "weekday", "23:00", "23:20"),
    train("R4", "weekday", "22:00", "22:20"),
    train("R3", "weekday", "21:00", "21:20"),
    train("R2", "weekday", "20:00", "20:20"),
    train("S1", "sunday", "22:30", "22:50"),
  ],
};

const call = (name: string, args: Record<string, unknown>) => {
  const { result, error } = callTool(t, name, args);
  return { error, value: JSON.parse(result) };
};
const ids = (after: string, day: string) =>
  call("departures", { station: "A", after, day }).value.departures.map((d: { train: string }) => d.train);

test("departures are in service order, at most five, and include the exact minute", () => {
  assert.deepEqual(ids("04:00", "weekday"), ["R1", "R2", "R3", "R4", "R5"]);
  assert.deepEqual(ids("22:00", "weekday"), ["R4", "R5", "R6", "R7"]);
  assert.deepEqual(ids("22:01", "weekday"), ["R5", "R6", "R7"]);
});

test("departures after midnight belong to the evening's service day", () => {
  assert.deepEqual(ids("00:20", "weekday"), ["R7"]);
  assert.deepEqual(ids("00:20", "sunday"), []);
});

test("departures show train, line, destination and time", () => {
  assert.deepEqual(call("departures", { station: "A", after: "22:00", day: "sunday" }), {
    error: false,
    value: { station: "A", day: "sunday", departures: [{ train: "S1", line: "Red", destination: "B", departs: "22:30" }] },
  });
});

test("no departures is a message, not an error; a terminus has none", () => {
  for (const args of [
    { station: "A", after: "00:21", day: "weekday" },
    { station: "B", after: "04:00", day: "weekday" },
  ]) {
    const { error, value } = call("departures", args);
    assert.equal(error, false);
    assert.deepEqual(value.departures, []);
    assert.match(value.message, /No trains leave/);
  }
});

test("stops and change_time", () => {
  assert.deepEqual(call("stops", { train_id: "R7" }).value,
    { train: "R7", line: "Red", day: "weekday", stops: t.trains[0]!.stops });
  assert.deepEqual(call("change_time", { station: "B" }).value, { station: "B", minutes: 6 });
});

test("bad arguments return an error that says what is allowed", () => {
  const good = { station: "A", after: "22:00", day: "weekday" };
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ["departures", { ...good, station: "Nowhere" }, /Stations: A, B/],
    ["departures", { ...good, after: "24:10" }, /HH:MM/],
    ["departures", { ...good, after: 2200 }, /HH:MM/],
    ["departures", { ...good, day: "Monday" }, /weekday/],
    ["departures", {}, /Unknown station/],
    ["stops", { train_id: "X9" }, /X9/],
    ["stops", {}, /train_id/],
    ["change_time", { station: "constructor" }, /Unknown station/],
    ["nope", {}, /Tools: departures, stops, change_time/],
  ];
  for (const [name, args, pattern] of cases) {
    const { error, value } = call(name, args);
    assert.equal(error, true);
    assert.match(value.error, pattern);
  }
});

test("definitions cover the three tools and the day enum", () => {
  assert.deepEqual(toolDefinitions.map((d) => d.function.name), ["departures", "stops", "change_time"]);
  assert.deepEqual(toolDefinitions[0]!.function.parameters.properties.day?.enum, ["weekday", "sunday"]);
});

test("variants: baseline tools are untouched, fixes change only departures", () => {
  assert.deepEqual(toolsFor({ onwardStops: false, calendarDay: false }), toolDefinitions);
  const onward = toolsFor({ onwardStops: true, calendarDay: false });
  assert.match(onward[0]!.function.description, /later stops/);
  const fixed = toolsFor({ onwardStops: false, calendarDay: true });
  assert.notDeepEqual(fixed[0], toolDefinitions[0]);
  assert.deepEqual(fixed.slice(1), toolDefinitions.slice(1));
});

test("calendar days map to the right table, onward stops are later stops only", () => {
  const t = loadTimetable();
  const table = (day: string, after: string) => JSON.parse(
    callTool(t, "departures", { station: "Crossgate", after, day }, { onwardStops: true, calendarDay: true }).result);
  assert.equal(table("Sunday", "00:20").timetable, "weekday");
  assert.equal(table("Sunday", "00:20").day, "Sunday");
  assert.equal(table("Monday", "00:20").timetable, "sunday");
  assert.equal(table("Sunday", "23:00").timetable, "sunday");
  assert.equal(table("Monday", "04:00").timetable, "weekday");
  for (const d of table("Tuesday", "22:00").departures) {
    const stops = t.trains.find((x) => x.id === d.train)!.stops;
    const at = stops.findIndex((s) => s.station === "Crossgate");
    assert.deepEqual(d.then, stops.slice(at + 1).map((s) => ({ station: s.station, arrives: s.arrive })));
  }
});
