"use client";
import Link from "next/link";
import { useState } from "react";
import { minutes, number } from "../format.ts";

export interface Cell { right: boolean; reason: string; path: string; ms: number; tokens: number }
export interface Side { id: string; name: string; code: string; variant: string; cells: Record<string, Cell> }
export interface Asked { id: string; trip: string }

const GROUPS = [
  ["Fixed", "Wrong before, right after", false, true], ["Broken", "Right before, wrong after", true, false],
  ["Still right", "Right in both", true, true], ["Still wrong", "Wrong in both", false, false],
] as const;

/** Two runs side by side, question by question. Losses are shown as plainly as gains. */
export function Compare({ sides, questions, first, second }: { sides: Side[]; questions: Asked[]; first: number; second: number }) {
  const [before, setBefore] = useState(first);
  const [after, setAfter] = useState(second);
  const a = sides[before]!, b = sides[after]!;
  const both = questions.filter((q) => a.cells[q.id] && b.cells[q.id]);
  const score = (s: Side) => both.filter((q) => s.cells[q.id]!.right).length;
  const total = (s: Side, key: "ms" | "tokens") => both.reduce((n, q) => n + s.cells[q.id]![key], 0);
  const pick = (label: string, value: number, set: (n: number) => void) => (
    <label>{label}<select value={value} onChange={(e) => set(Number(e.target.value))}>{sides.map((s, i) => <option key={s.id} value={i}>{s.name}</option>)}</select></label>
  );
  return (
    <>
      <div className="fields">{pick("Before", before, setBefore)}{pick("After", after, setAfter)}</div>
      {a.variant === b.variant && a.id !== b.id && <p className="notice">Both runs used the same settings, so any difference here is not the effect of a setting.</p>}
      {a.code !== b.code && (
        <p className="notice"><strong>Read this with care.</strong> The runs used different versions of the code ({a.code} and {b.code}), so differences may not come from the settings alone.</p>
      )}
      <p className="tally"><span>{a.name} <b>{score(a)}</b></span><span>{b.name} <b>{score(b)}</b></span></p>
      <p className="lede">Right answers of {both.length}. All questions together took {minutes(total(a, "ms"))} and {number(total(a, "tokens"))} tokens before, {minutes(total(b, "ms"))} and {number(total(b, "tokens"))} after.</p>
      {GROUPS.map(([title, text, was, is]) => {
        const group = both.filter((q) => a.cells[q.id]!.right === was && b.cells[q.id]!.right === is);
        return (
          <section className="part" key={title}>
            <h2>{title}: {group.length}<small>{text}</small></h2>
            <ul className="pairs">
              {group.map((q) => {
                const x = a.cells[q.id]!, y = b.cells[q.id]!;
                return (
                  <li key={q.id}>
                    <span>{q.trip}</span>
                    <Link href={x.path} prefetch={false} className={x.right ? "right" : "wrong"}>{x.reason}</Link>
                    <Link href={y.path} prefetch={false} className={y.right ? "right" : "wrong"}>{y.reason}</Link>
                  </li>
                );
              })}
              {group.length === 0 && <li className="muted">None.</li>}
            </ul>
          </section>
        );
      })}
    </>
  );
}
