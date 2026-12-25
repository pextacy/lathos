"use client";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import type { TraceRow } from "../trace.ts";
import { seconds } from "../format.ts";
import { RailMap } from "./rail-map.tsx";

const STEP_MS = 1300;
const SPEEDS = [1, 2, 4];

interface Props { rows: TraceRow[]; autoPlay?: boolean; trouble?: { row: number; text: string } | null; linked?: boolean }

/** The agent's steps on the map and on a time line. autoPlay starts it once it is in view; linked keeps the step in the address. */
export function Replay({ rows, autoPlay = false, trouble = null, linked = false }: Props) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const last = rows.length - 1;

  useEffect(() => {
    if (!linked) return;
    const step = Number(/^#step-(\d+)$/.exec(location.hash)?.[1]);
    if (step >= 1 && step <= rows.length) {
      setAt(step - 1);
      box.current?.scrollIntoView();
    }
  }, [linked, rows.length]);

  useEffect(() => {
    if (!autoPlay || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const inView = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      setPlaying(true);
      inView.disconnect();
    }, { threshold: 0.4 });
    inView.observe(box.current!);
    return () => inView.disconnect();
  }, [autoPlay]);

  useEffect(() => {
    if (!playing) return;
    if (at >= last) return setPlaying(false);
    const timer = setTimeout(() => setAt(at + 1), STEP_MS / speed);
    return () => clearTimeout(timer);
  }, [playing, at, last, speed]);

  const row = rows[at];
  if (!row) return <p className="muted">The model failed before its first step.</p>;

  function toggle() {
    if (!playing && at >= last) setAt(0);
    setPlaying(!playing);
  }
  function pick(index: number) {
    const step = Math.max(0, Math.min(last, index));
    setPlaying(false);
    setAt(step);
    if (linked) history.replaceState(history.state, "", `#step-${step + 1}`);
  }
  function keys(e: KeyboardEvent) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    pick(at + (e.key === "ArrowRight" ? 1 : -1));
  }

  return (
    <div className="replay" ref={box} onKeyDown={keys}>
      <div className="stage">
        <RailMap view={row.view} label={`Step ${at + 1}: ${row.title} ${row.detail}`} />
        <div className="reply">
          <h3>{row.title} {row.detail}</h3>
          {trouble?.row === at && <p className="trouble">First sign of trouble. {trouble.text}</p>}
          <ul>{row.lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
        </div>
      </div>
      <div className="track">
        <div className="controls">
          <button type="button" onClick={toggle}>{playing ? "Pause" : at >= last && last > 0 ? "Play again" : "Play"}</button>
          <button type="button" className="ghost" onClick={() => pick(at - 1)} disabled={at === 0} aria-label="Step back">←</button>
          <button type="button" className="ghost" onClick={() => pick(at + 1)} disabled={at === last} aria-label="Step forward">→</button>
          <button type="button" className="ghost" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!)} aria-label={`Speed ${speed}, change it`}>{speed}×</button>
          <span>Step {at + 1} of {rows.length}</span>
        </div>
        {trouble && <button type="button" className="jump" onClick={() => pick(trouble.row)}>Go to the first sign of trouble</button>}
        <ol>
          {rows.map((r, i) => (
            <li key={i}>
              <button type="button" className={i < at ? "done" : undefined} aria-current={i === at ? "step" : undefined} onClick={() => pick(i)}>
                <span>{r.title} {r.detail}</span>
                <small className={r.note || trouble?.row === i ? "note" : undefined}>{r.note ?? (trouble?.row === i ? "Trouble" : seconds(r.ms))}</small>
                <i style={{ marginLeft: `${r.left}%`, width: `${r.width}%` }} />
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
