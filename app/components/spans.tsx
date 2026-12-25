"use client";
import { useState } from "react";
import type { Span } from "../analysis.ts";
import { number, seconds } from "../format.ts";
import { Copy, save } from "./copy.tsx";

const pretty = (text: string) => {
  try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; }
};

/** One question as a tree of spans on a shared time axis, with the details of the span you pick. */
export function Spans({ spans, name }: { spans: Span[]; name: string }) {
  const [at, setAt] = useState(0);
  const total = Math.max(spans[0]!.ms, 1);
  const most = Math.max(...spans.slice(1).map((s) => s.tokens ?? 0), 1);
  const span = spans[at]!;
  return (
    <div className="spans">
      <ol>
        <li className="head" aria-hidden="true"><span>Span</span><span>0 s to {seconds(total)}</span><span>Tokens</span></li>
        {spans.map((s, i) => (
          <li key={i}>
            <button type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={s.error ? "failed" : undefined}>
              <span style={{ paddingLeft: s.depth * 18 }}>{s.name}</span>
              <span className="lane"><i className={s.op.split(".")[1]} style={{ left: `${(100 * s.start) / total}%`, width: `${(100 * s.ms) / total}%` }} /></span>
              <span className="tokens">{s.tokens !== null && <>{s.depth > 0 && <i style={{ width: `${(44 * s.tokens) / most}px` }} />}{number(s.tokens)}</>}</span>
            </button>
          </li>
        ))}
      </ol>
      <div className="detail" aria-live="polite">
        <h3>{span.name}</h3>
        <p className="muted">{span.op}, {span.ms < 10 ? `${span.ms} ms` : seconds(span.ms)}{span.error && `, ${span.error}`}</p>
        <h4>In</h4><pre>{pretty(span.input)}</pre>
        <h4>Out</h4><pre>{pretty(span.output)}</pre>
        <h4>Attributes</h4>
        <dl>{span.attributes.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <p className="row">
          <Copy text={`lathos.question_id:${name.split("_")[0]} span.op:gen_ai.invoke_agent`} label="Copy the Sentry search" />
          <button className="small" type="button" onClick={() => save(`${name}.json`, JSON.stringify(spans, null, 2), "application/json")}>Download the spans</button>
        </p>
      </div>
    </div>
  );
}
