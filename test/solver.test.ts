import assert from "node:assert/strict";
import { test } from "node:test";
import { grade, loadTimetable, solve } from "../src/solver.ts";
import { toClock, toService } from "../src/time.ts";
import type { Answer, ServiceDay, Stop, Timetable, Train } from "../src/types.ts";

/** train("T1", "weekday", "A 23:00", "B 23:10/23:11", "C 23:20") */
function train(id: string, day: ServiceDay, ...calls: string[]): Train {
  const stops = calls.map((call, i): Stop => {
    const [station, times] = call.split(" ") as [string, string];
    const [arrive, depart = arrive] = times.split("/") as [string, string?];
    return { station, arrive: i === 0 ? null : arrive, depart: i === calls.length - 1 ? null : depart! };
  });
  return { id, line: "test", day, stops };
}

function network(...trains: Train[]): Timetable {
  const stations = ["A", "B", "C", "D", "E"];
  return { stations, lines: [], changeMinutes: Object.fromEntries(stations.map((s) => [s, 4])), trains };
}

const trip = (from: string, to: string, time: string, serviceDay: ServiceDay = "weekday") => ({ from, to, time, serviceDay });
const yes = (arrival: string | null, ...trains: string[]): Answer => ({ canGetHome: true, trains, arrival });
const no: Answer = { canGetHome: false, trains: [], arrival: null };
const ids = (t: Timetable, ...q: Parameters<typeof trip>) => solve(t, trip(...q)).legs.map((l) => l.train);

test("service minutes run from 04:00 to 03:59", () => {
  assert.equal(toService("04:00"), 240);
  assert.equal(toService("23:59"), 1439);
  assert.equal(toService("00:00"), 1440);
  assert.equal(toService("00:20"), 1460);
  assert.equal(toService("03:59"), 1679);
  for (let m = 240; m < 1680; m++) assert.equal(toService(toClock(m)), m);
  for (const bad of ["24:10", "7:05", "12:60", "", "12:00 "]) assert.throws(() => toService(bad), RangeError);
});

test("a departure exactly at the asked time counts, a minute earlier does not", () => {
  const t = network(train("T1", "weekday", "A 23:10", "B 23:20"));
  assert.deepEqual(solve(t, trip("A", "B", "23:10")), {
    canGetHome: true, arrival: "23:20", legs: [{ train: "T1", from: "A", to: "B", depart: "23:10", arrive: "23:20" }],
  });
  assert.equal(grade(t, trip("A", "B", "23:10"), yes("23:20", "T1")).reason, "ok");
  assert.deepEqual(solve(t, trip("A", "B", "23:11")), { canGetHome: false, legs: [], arrival: null });
});

test("journeys and changes cross midnight", () => {
  const t = network(
    train("T1", "weekday", "A 23:45", "B 23:58"),
    train("T2", "weekday", "B 00:02", "C 00:15"),
    train("T3", "weekday", "B 05:00", "C 05:10"),
  );
  assert.deepEqual(ids(t, "A", "C", "23:40"), ["T1", "T2"]);
  assert.equal(solve(t, trip("A", "C", "23:40")).arrival, "00:15");
  assert.deepEqual(ids(t, "B", "C", "00:01"), ["T2"]);
  assert.equal(solve(t, trip("A", "C", "00:01")).canGetHome, false);
  assert.equal(solve(t, trip("B", "C", "00:03")).canGetHome, false, "05:00 belongs to the next service day");
});

test("a change of 4 minutes works, 3 does not", () => {
  const first = train("T1", "weekday", "A 23:00", "B 23:10");
  const four = network(first, train("T2", "weekday", "B 23:14", "C 23:20"));
  const three = network(first, train("T2", "weekday", "B 23:13", "C 23:20"), train("T3", "weekday", "B 23:40", "C 23:50"));
  assert.equal(solve(four, trip("A", "C", "23:00")).arrival, "23:20");
  assert.equal(grade(four, trip("A", "C", "23:00"), yes("23:20", "T1", "T2")).right, true);
  assert.deepEqual(ids(three, "A", "C", "23:00"), ["T1", "T3"]);
  assert.equal(grade(three, trip("A", "C", "23:00"), yes("23:20", "T1", "T2")).reason, "missed_connection");
});

test("staying on a train needs no change time", () => {
  const t = network(train("T1", "weekday", "A 23:00", "B 23:10/23:11", "C 23:20"));
  assert.equal(solve(t, trip("A", "C", "23:00")).legs.length, 1);
  assert.equal(grade(t, trip("A", "C", "23:00"), yes("23:20", "T1", "T1")).reason, "ok");
});

test("equal arrivals are settled by fewer changes", () => {
  const t = network(
    train("T1", "weekday", "A 23:00", "B 23:05"),
    train("T2", "weekday", "B 23:09", "C 23:30"),
    train("T3", "weekday", "A 23:01", "C 23:30"),
  );
  assert.deepEqual(ids(t, "A", "C", "23:00"), ["T3"]);
});

test("the table of the other day is not used", () => {
  const t = network(
    train("T1", "weekday", "A 00:20", "B 00:30"),
    train("T2", "sunday", "A 23:00", "B 23:10"),
  );
  assert.equal(solve(t, trip("A", "B", "23:30", "sunday")).canGetHome, false);
  assert.equal(grade(t, trip("A", "B", "23:30", "sunday"), yes("00:30", "T1")).reason, "said_yes_but_impossible");
  assert.equal(grade(t, trip("A", "B", "22:30", "sunday"), yes("00:30", "T1")).reason, "wrong_day");
});

test("any itinerary that works is accepted, not only the earliest", () => {
  const t = network(
    train("T1", "weekday", "A 23:00", "B 23:10"),
    train("T2", "weekday", "A 23:30", "B 23:40"),
  );
  const q = trip("A", "B", "22:50");
  assert.deepEqual(grade(t, q, yes("23:40", "T2")), { right: true, reason: "ok", detail: "T2 works, arriving 23:40.", arrivalMatches: true });
  const wrongArrival = grade(t, q, yes("23:10", "T2"));
  assert.equal(wrongArrival.right, true);
  assert.equal(wrongArrival.arrivalMatches, false);
  assert.equal(grade(t, q, yes("23:40", " t2 ")).right, true, "case and spaces in an id do not matter");
});

test("every station where two trains meet is tried for the change", () => {
  const first = train("T1", "weekday", "A 23:00", "B 23:10/23:11", "C 23:20/23:21", "E 23:30");
  const q = trip("A", "D", "23:00");
  const late = network(first, train("T2", "weekday", "B 23:12", "C 23:24", "D 23:40"));
  assert.equal(grade(late, q, yes("23:40", "T1", "T2")).reason, "ok", "missed at B, caught at C");
  const early = network(first, train("T2", "weekday", "B 23:14", "C 23:18", "D 23:40"));
  assert.equal(grade(early, q, yes("23:40", "T1", "T2")).reason, "ok", "caught at B, missed at C");
  const neither = network(first, train("T2", "weekday", "B 23:13", "C 23:23", "D 23:40"), train("T3", "weekday", "B 23:50", "D 23:59"));
  assert.equal(grade(neither, q, yes("23:40", "T1", "T2")).reason, "missed_connection");
});

test("wrong lists of trains get the right reason", () => {
  const t = network(
    train("T1", "weekday", "A 22:00", "B 22:10"),
    train("T2", "weekday", "A 23:00", "B 23:10"),
    train("T3", "weekday", "B 23:20", "C 23:30"),
    train("T4", "weekday", "C 23:00", "B 23:10"),
    train("T5", "weekday", "D 23:00", "E 23:10"),
  );
  const reason = (...trains: string[]) => grade(t, trip("A", "C", "22:30"), yes("23:30", ...trains)).reason;
  assert.equal(reason("T2", "T3"), "ok");
  assert.equal(reason("T999"), "unknown_train");
  assert.equal(reason("T1", "T3"), "already_left");
  assert.equal(reason("T2"), "does_not_connect");
  assert.equal(reason("T3"), "does_not_connect");
  assert.equal(reason("T3", "T2"), "does_not_connect");
  assert.equal(reason("T2", "T4"), "does_not_connect");
  assert.equal(reason("T2", "T5"), "does_not_connect");
  assert.equal(reason(), "does_not_connect");
  assert.equal(grade(t, trip("A", "C", "22:30"), yes("23:30", "T999")).arrivalMatches, null);
});

test("no answer, and answers of no", () => {
  const t = network(train("T1", "weekday", "A 23:00", "B 23:10"));
  assert.equal(grade(t, trip("A", "B", "22:00"), null).reason, "no_answer");
  assert.equal(grade(t, trip("A", "B", "22:00"), no).reason, "said_no_but_possible");
  assert.equal(grade(t, trip("A", "B", "23:30"), no).right, true);
  assert.equal(grade(t, trip("A", "B", "23:30"), { ...no, trains: ["T1"] }).right, true);
  assert.equal(grade(t, trip("A", "D", "22:00"), yes("23:10", "T1")).reason, "said_yes_but_impossible");
});

// From here on, the real timetable.
const real = loadTimetable();
const days: ServiceDay[] = ["weekday", "sunday"];

test("network: eight stations, three lines, two interchanges, 4 minutes everywhere", () => {
  assert.equal(new Set(real.stations).size, 8);
  assert.equal(real.lines.length, 3);
  const interchanges = real.stations.filter((s) => real.lines.filter((l) => l.stations.includes(s)).length > 1);
  assert.equal(interchanges.length, 2);
  assert.ok(!real.lines.some((l) => l.stations.includes("Harbour") && l.stations.includes("Millbrook")));
  assert.deepEqual(real.changeMinutes, Object.fromEntries(real.stations.map((s) => [s, 4])));
});

test("trains: unique ids, stops in line order, times strictly increasing", () => {
  assert.equal(new Set(real.trains.map((x) => x.id)).size, real.trains.length);
  for (const { id, line, stops } of real.trains) {
    const order = real.lines.find((l) => l.name === line)!.stations;
    const places = stops.map((s) => order.indexOf(s.station));
    const step = places[1]! - places[0]!;
    assert.ok(!places.includes(-1) && Math.abs(step) === 1, id);
    assert.ok(places.every((p, i) => i === 0 || p - places[i - 1]! === step), id);
    const last = stops.length - 1;
    assert.ok(stops.every((s, i) => (s.arrive === null) === (i === 0) && (s.depart === null) === (i === last)), id);
    const times = stops.flatMap((s) => [s.arrive, s.depart]).filter((x) => x !== null).map(toService);
    assert.ok(times.every((x, i) => i === 0 || x > times[i - 1]!), id);
  }
});

test("service: both ways on every line and day, trains 15 to 40 minutes apart", () => {
  for (const day of days) for (const line of real.lines) for (const from of [line.stations[0], line.stations.at(-1)]) {
    const leaves = real.trains
      .filter((x) => x.day === day && x.line === line.name && x.stops[0]!.station === from)
      .map((x) => toService(x.stops[0]!.depart!)).sort((a, b) => a - b);
    assert.ok(leaves.length > 0, `${day} ${line.name} from ${from}`);
    for (let i = 1; i < leaves.length; i++) {
      const gap = leaves[i]! - leaves[i - 1]!;
      assert.ok(gap >= 15 && gap <= 40, `${day} ${line.name} from ${from}: ${gap} minutes before ${toClock(leaves[i]!)}`);
    }
  }
});

/** Slow and separate check: earliest arrival by moving minute by minute through the day. */
function byMinute(day: ServiceDay, from: string, start: number): Map<string, number> {
  const ready = new Map([[from, start]]);
  const arrived = new Map<string, number>();
  const riding = new Set<string>();
  const events = real.trains.filter((x) => x.day === day).flatMap((x) => x.stops.flatMap((s) => [
    ...(s.arrive ? [{ at: toService(s.arrive), kind: "arrive", id: x.id, station: s.station }] : []),
    ...(s.depart ? [{ at: toService(s.depart), kind: "depart", id: x.id, station: s.station }] : []),
  ])).sort((a, b) => a.at - b.at);
  for (const e of events) {
    if (e.kind === "depart") {
      if ((ready.get(e.station) ?? Infinity) <= e.at) riding.add(e.id);
    } else if (riding.has(e.id)) {
      if (!arrived.has(e.station)) arrived.set(e.station, e.at);
      ready.set(e.station, Math.min(ready.get(e.station) ?? Infinity, e.at + 4));
    }
  }
  return arrived;
}

test("solver agrees with the separate check, and its own answers are graded right", () => {
  for (const day of days) for (const from of real.stations) for (let m = 300; m < 1560; m += 13) {
    const expected = byMinute(day, from, m);
    for (const to of real.stations) {
      if (to === from) continue;
      const q = trip(from, to, toClock(m), day);
      const truth = solve(real, q);
      const at = expected.get(to);
      assert.equal(truth.arrival, at === undefined ? null : toClock(at), JSON.stringify(q));
      const g = grade(real, q, { canGetHome: truth.canGetHome, trains: truth.legs.map((l) => l.train), arrival: truth.arrival });
      assert.ok(g.right && g.arrivalMatches !== false, JSON.stringify({ q, g }));
    }
  }
});
