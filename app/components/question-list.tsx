"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { save } from "./copy.tsx";

export interface Row {
  id: string; path: string; time: string; day: string; trip: string; right: boolean; type: string; reason: string;
  ms: number; tokens: number; calls: number;
}
const SORTS = { "By time of evening": null, "Slowest first": "ms", "Most tokens first": "tokens", "Most tool calls first": "calls" } as const;
const cell = (v: unknown) => `"${String(v).replaceAll('"', '""')}"`;

export function QuestionList({ rows, name }: { rows: Row[]; name: string }) {
  const [show, setShow] = useState("All");
  const [text, setText] = useState("");
  const [type, setType] = useState("");
  const [reason, setReason] = useState("");
  const [sort, setSort] = useState<keyof typeof SORTS>("By time of evening");
  const types = [...new Set(rows.map((r) => r.type))], reasons = [...new Set(rows.map((r) => r.reason))].sort();

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    setType(q.get("type") ?? "");
    setReason(q.get("reason") ?? "");
  }, []);

  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const match = rows.filter((r) => (!type || r.type === type) && (!reason || r.reason === reason)
    && words.every((w) => `${r.trip} ${r.time} ${r.day} ${r.reason}`.toLowerCase().includes(w)));
  const groups: Record<string, Row[]> = { All: match, Right: match.filter((r) => r.right), Wrong: match.filter((r) => !r.right) };
  const key = SORTS[sort];
  const shown = key ? groups[show]!.toSorted((a, b) => b[key] - a[key]) : groups[show]!;
  const csv = () => save(`${name}.csv`, [
    ["id", "day", "time", "trip", "type", "right", "reason", "ms", "tokens", "tool_calls"],
    ...shown.map((r) => [r.id, r.day, r.time, r.trip, r.type, r.right, r.reason, r.ms, r.tokens, r.calls]),
  ].map((line) => line.map(cell).join(",")).join("\n") + "\n", "text/csv");

  return (
    <div className="part">
      <div>
        <div className="tabs" role="group" aria-label="Filter by result">
          {Object.entries(groups).map(([label, group]) => (
            <button key={label} type="button" aria-pressed={show === label} onClick={() => setShow(label)}>
              {label} <span>{group.length}</span>
            </button>
          ))}
        </div>
        <div className="fields stacked">
          <label>Search<input type="search" value={text} placeholder="Ashby, 23:05" onChange={(e) => setText(e.target.value)} /></label>
          <label>Kind<select value={type} onChange={(e) => setType(e.target.value)}><option value="">All kinds</option>{types.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>Result<select value={reason} onChange={(e) => setReason(e.target.value)}><option value="">All results</option>{reasons.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>Order<select value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>{Object.keys(SORTS).map((t) => <option key={t}>{t}</option>)}</select></label>
          <button className="small" type="button" onClick={csv}>Download as CSV</button>
        </div>
      </div>
      <ul className="list">
        {shown.map((r) => (
          <li key={r.path}>
            <Link href={r.path} prefetch={false}>
              <time>{r.time}</time>
              <span>{r.trip}<small>{r.day}. {r.reason}{key && `. ${key === "ms" ? `${(r.ms / 1000).toFixed(1)} s` : key === "tokens" ? `${r.tokens.toLocaleString("en")} tokens` : `${r.calls} tool calls`}`}</small></span>
              <span className={r.right ? "verdict right" : "verdict wrong"}>{r.right ? "Right" : "Wrong"}</span>
            </Link>
          </li>
        ))}
        {shown.length === 0 && <li className="muted">No question matches these filters.</li>}
      </ul>
    </div>
  );
}
