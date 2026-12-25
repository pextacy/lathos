"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export interface Target { path: string; name: string; hint: string }

/** Jump to any page or question: Cmd+K, Ctrl+K or "/". */
export function Search({ targets }: { targets: Target[] }) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = targets.filter((t) => words.every((w) => `${t.name} ${t.hint}`.toLowerCase().includes(w))).slice(0, 8);

  function open() {
    setText("");
    setAt(0);
    box.current?.showModal();
  }
  function go(target: Target | undefined) {
    if (!target) return;
    box.current?.close();
    router.push(target.path);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const typing = (e.target as HTMLElement).closest?.("input, select, textarea");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey)) {
        e.preventDefault();
        if (!box.current?.open) open();
      }
    }
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  return (
    <>
      <button className="icon" type="button" onClick={open} aria-label="Search">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m16.5 16.5 4 4" /></svg>
      </button>
      <dialog ref={box} className="search" aria-label="Search" onClick={(e) => { if (e.target === box.current) box.current.close(); }}>
        <form onSubmit={(e) => { e.preventDefault(); go(found[at]); }}>
          <input
            autoFocus type="search" value={text} placeholder="Station, time, mistake or page" aria-label="Search for"
            onChange={(e) => { setText(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
              e.preventDefault();
              setAt(Math.max(0, Math.min(found.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))));
            }}
          />
          <ul>
            {found.map((t, i) => (
              <li key={t.path}><button type="button" className={i === at ? "on" : undefined} onClick={() => go(t)}>{t.name}<small>{t.hint}</small></button></li>
            ))}
          </ul>
          <p role="status" className="muted">{found[at] ? `${found[at].name}, ${at + 1} of ${found.length}` : "Nothing matches."}</p>
        </form>
      </dialog>
    </>
  );
}
