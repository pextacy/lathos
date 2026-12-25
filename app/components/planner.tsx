"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { board, lastWay, reachable, slack, wayAt } from "../../src/plan.ts";
import type { PlanData } from "../../src/plan.ts";
import { WEEK, isCalendarDay, isClock, serviceDayOf, toClock, toService } from "../../src/time.ts";
import type { CalendarDay } from "../../src/types.ts";
import { Copy } from "./copy.tsx";
import { COLORS, tracksBetween } from "./network.ts";
import { RailMap } from "./rail-map.tsx";

export interface Asked { from: string; to: string; time: string; day: string; path: string; right: boolean }
interface Trip { from: string; to: string; day: CalendarDay; time: string }

const START: Trip = { from: "Harbour", to: "Millbrook", day: "Monday", time: "23:10" };
/** The strip below the answer: every ten minutes from 20:00 to 02:00. */
const STRIP = Array.from({ length: 37 }, (_, i) => 1200 + i * 10);
const wait = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

export function Planner({ asked }: { asked: Asked[] }) {
  const [data, setData] = useState<PlanData | "failed" | null>(null);
  const [trip, setTrip] = useState(START);
  const [link, setLink] = useState("");

  useEffect(() => {
    fetch("/trips.json").then((r) => (r.ok ? r.json() : Promise.reject())).then((d: PlanData) => {
      const q = new URLSearchParams(location.search);
      const from = q.get("from") ?? "", to = q.get("to") ?? "", day = q.get("day"), time = q.get("time");
      if (d.stations.includes(from) && d.stations.includes(to) && from !== to && isCalendarDay(day) && isClock(time)) setTrip({ from, to, day, time });
      setData(d);
    }).catch(() => setData("failed"));
  }, []);
  useEffect(() => {
    if (!data || data === "failed") return;
    const url = `${location.pathname}?${new URLSearchParams({ ...trip })}`;
    history.replaceState(history.state, "", url);
    setLink(location.origin + url);
  }, [trip, data]);

  if (data === "failed") return <p>The timetable did not load. Reload the page to try again.</p>;
  if (!data) return <p className="muted">Loading the timetable.</p>;

  const { stations } = data;
  const set = (change: Partial<Trip>) => setTrip({ ...trip, ...change });
  const from = stations.indexOf(trip.from), to = stations.indexOf(trip.to);
  const day = serviceDayOf(trip.day, trip.time), now = toService(trip.time);
  const legs = wayAt(data, from, to, day, now);
  const last = lastWay(data, from, to, day);
  const spare = legs ? slack(data, legs) : [];
  const lineOf = (id: string) => data.trains.find((t) => t[0] === id)?.[2];
  const reach = reachable(data, from, day, now);
  const next = board(data, from, day, now);
  const same = asked.filter((a) => a.from === trip.from && a.to === trip.to);
  const question = `It's ${trip.day}, ${trip.time}, I'm at ${trip.from}. Can I still get home to ${trip.to}?`;

  function useNow() {
    const d = new Date();
    set({ day: WEEK[(d.getDay() + 6) % 7]!, time: `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` });
  }

  return (
    <>
      <form className="fields" onSubmit={(e) => e.preventDefault()}>
        <label>I am at
          <select value={trip.from} onChange={(e) => set(e.target.value === trip.to ? { from: e.target.value, to: trip.from } : { from: e.target.value })}>
            {stations.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>Home is
          <select value={trip.to} onChange={(e) => set(e.target.value === trip.from ? { to: e.target.value, from: trip.to } : { to: e.target.value })}>
            {stations.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>Day
          <select value={trip.day} onChange={(e) => set({ day: e.target.value as CalendarDay })}>{WEEK.map((d) => <option key={d}>{d}</option>)}</select>
        </label>
        <label>Time<input type="time" value={trip.time} onChange={(e) => { if (isClock(e.target.value)) set({ time: e.target.value }); }} /></label>
        <div>
          <button className="small" type="button" onClick={() => set({ from: trip.to, to: trip.from })}>Swap</button>
          <button className="small" type="button" onClick={useNow}>Use the time now</button>
        </div>
      </form>

      <div className="opening plan">
        <div aria-live="polite">
          <p className="says">{legs ? `Yes, home at ${toClock(legs.at(-1)![4])}` : "No, not tonight"}</p>
          {legs ? (
            <ol className="route">
              {legs.map((l, i) => (
                <li key={l[0]} style={{ "--line-color": COLORS[lineOf(l[0]) ?? ""] } as React.CSSProperties}>
                  <time>{toClock(l[3])}</time>
                  <span>{stations[l[1]]}<small>Train {l[0]}{i > 0 && `. ${spare[i - 1] === 0 ? "Not a minute to spare at this change" : `${spare[i - 1]} min to spare at this change`}`}</small></span>
                </li>
              ))}
              <li><time>{toClock(legs.at(-1)![4])}</time><span>{trip.to}</span></li>
            </ol>
          ) : <p>{last ? `The last way home left ${trip.from} at ${toClock(last[1][0]![3])}.` : "No trains make this trip on this day."}</p>}
          {legs && last && <p className="deadline">Last way home: {toClock(last[1][0]![3])}, in <b>{wait(last[1][0]![3] - now)}</b></p>}
        </div>
        <RailMap
          label={`Map: ${reach.length} of ${stations.length - 1} other stations can still be reached from ${trip.from}`}
          view={{
            tracks: (legs ?? []).flatMap((l) => tracksBetween(lineOf(l[0]), stations[l[1]]!, stations[l[2]]!)),
            strong: [trip.from, trip.to], seen: reach.map((s) => stations[s]!),
          }}
        />
      </div>
      <p className="muted">Filled stations can still be reached: {reach.length} of {stations.length - 1}.</p>

      <section className="part">
        <h2>The evening</h2>
        <div>
          <div className="strip">
            {STRIP.map((m) => {
              const yes = wayAt(data, from, to, serviceDayOf(trip.day, trip.time), m) !== null;
              const text = `${toClock(m)}: ${yes ? "there is a way" : "too late"}`;
              return <button key={m} type="button" className={yes ? "yes" : undefined} aria-pressed={m <= now && now < m + 10} aria-label={text} title={text}
                onClick={() => set({ time: toClock(m), day: shiftDay(trip, m) })} />;
            })}
          </div>
          <p className="axis"><span>20:00</span><span>22:00</span><span>00:00</span><span>02:00</span></p>
          <p className="muted">Each block is ten minutes. Solid blocks still have a way home. Pick one to go to that time.</p>
        </div>
      </section>
      <section className="part">
        <h2>Next from {trip.from}</h2>
        {next.length ? (
          <ul className="board">
            {next.map((t) => (
              <li key={t.train}><time>{toClock(t.at)}</time><span>{stations[t.to]}</span><span><i style={{ background: COLORS[t.line] }} />{t.line}</span><span className="muted">{t.train}</span></li>
            ))}
          </ul>
        ) : <p>No more trains leave {trip.from} on this service day.</p>}
      </section>
      <section className="part">
        <h2>Ask the agent</h2>
        <div>
          {same.length > 0 && (
            <ul className="noticed">
              {same.map((a) => <li key={a.path}><Link href={a.path}>It was asked this trip on {a.day} at {a.time}</Link>, and was <span className={a.right ? "right" : "wrong"}>{a.right ? "right" : "wrong"}</span>.</li>)}
            </ul>
          )}
          <p>The agent runs on a laptop, not on this site. With the code and Ollama installed, this asks it about your trip:</p>
          <pre>{`npm run ask -- "${question}"`}</pre>
          <p className="row"><Copy text={`npm run ask -- "${question}"`} label="Copy the command" /><Copy text={link} label="Copy a link to this trip" /></p>
        </div>
      </section>
    </>
  );
}

/** Moving across midnight inside one evening moves the calendar day with it. */
function shiftDay(trip: Trip, minute: number): CalendarDay {
  const before = toService(trip.time) >= 1440 ? 1 : 0, after = minute >= 1440 ? 1 : 0;
  return WEEK[(WEEK.indexOf(trip.day) + after - before + 7) % 7]!;
}
