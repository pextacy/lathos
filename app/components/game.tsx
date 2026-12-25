"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Copy } from "./copy.tsx";
import type { MapView } from "./network.ts";
import { RailMap } from "./rail-map.tsx";

export interface Round {
  text: string;
  trip: string;
  possible: boolean;
  /** null when the agent gave no answer. */
  agent: boolean | null;
  outcome: string;
  view: MapView;
  path: string;
}

type Mode = "five" | "today" | "all";
const MODES: Record<Mode, string> = { five: "Quick five", today: "Today's five", all: "All forty" };
const word = (yes: boolean | null) => (yes === null ? "No answer" : yes ? "Yes" : "No");
const Mark = ({ right }: { right: boolean }) => <span className={right ? "right" : "wrong"}>{right ? "right" : "wrong"}</span>;

/** The same five for everybody on one UTC day. */
function todays(count: number): number[] {
  let seed = Math.floor(Date.now() / 86_400_000);
  const left = Array.from({ length: count }, (_, i) => i), picked: number[] = [];
  while (picked.length < 5 && left.length) {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    picked.push(...left.splice(seed % left.length, 1));
  }
  return picked;
}

function streakOf(rounds: Round[], guesses: boolean[]): number {
  let n = 0;
  for (let i = guesses.length - 1; i >= 0 && guesses[i] === rounds[i]!.possible; i--) n++;
  return n;
}

function Score({ rounds, guesses, mode, again }: { rounds: Round[]; guesses: boolean[]; mode: Mode; again: () => void }) {
  const you = rounds.filter((r, i) => guesses[i] === r.possible).length;
  const agent = rounds.filter((r) => r.agent === r.possible).length;
  const title = you > agent ? "You beat the agent" : you < agent ? "The agent beat you" : "It is a draw";
  const [best, setBest] = useState(you);
  const [url, setUrl] = useState("");
  useEffect(() => {
    setUrl(location.href);
    try {
      const top = Math.max(you, Number(localStorage.getItem(`best-${mode}`)) || 0);
      localStorage.setItem(`best-${mode}`, String(top));
      setBest(top);
    } catch {}
  }, [you, mode]);
  const share = `Can I still get home tonight? ${MODES[mode]}: me ${you}, the AI agent ${agent}, of ${rounds.length}.\n${rounds.map((r, i) => (guesses[i] === r.possible ? "🟢" : "⚪")).join("")}\n${url}`;
  return (
    <div className="final">
      <h1>{title}</h1>
      <p className="tally"><span>You <b>{you}</b></span><span>Agent <b>{agent}</b></span><span>Your best <b>{best}</b></span></p>
      <p className="lede">Only yes and no count here. The agent also has to name trains that work, which is harder.</p>
      <p className="actions">
        <button className="button" type="button" onClick={again}>Play again</button>
        <Copy text={share} label="Copy your result" />
        <Link href="/findings/">See where it goes wrong</Link>
      </p>
      <ul className="list">
        {rounds.map((r, i) => (
          <li key={r.path}>
            <Link href={r.path} prefetch={false}>
              <span>{r.trip}</span>
              <span>You <Mark right={guesses[i] === r.possible} />, agent <Mark right={r.agent === r.possible} /></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Guess first, then see the timetable's answer and the agent's. Y, N and Enter work too. */
export function Game({ all, quick }: { all: Round[]; quick: number[] }) {
  const [mode, setMode] = useState<Mode>("five");
  const [order, setOrder] = useState(quick);
  const [guesses, setGuesses] = useState<boolean[]>([]);
  const [index, setIndex] = useState(0);
  const rounds = order.map((i) => all[i]!);
  const round = rounds[index];
  const guess = guesses[index];
  const answered = guess !== undefined;

  function start(next: Mode) {
    setMode(next);
    setOrder(next === "five" ? quick : next === "today" ? todays(all.length) : all.map((_, i) => i));
    setGuesses([]);
    setIndex(0);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!round || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]") || (e.target as HTMLElement).closest?.("input")) return;
      if (!answered && (e.key === "y" || e.key === "n")) setGuesses([...guesses, e.key === "y"]);
      if (answered && e.key === "Enter" && !(e.target as HTMLElement).closest?.("a, button")) setIndex(index + 1);
    }
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  if (!round) return <Score rounds={rounds} guesses={guesses} mode={mode} again={() => start(mode)} />;
  const view = answered ? round.view : { ...round.view, tracks: [] };
  const streak = streakOf(rounds, guesses);
  return (
    <>
      <div className="runs modes" role="group" aria-label="Kind of game">
        {(Object.keys(MODES) as Mode[]).map((m) => <button key={m} type="button" aria-pressed={m === mode} onClick={() => start(m)}>{MODES[m]}</button>)}
      </div>
      <div className="opening game">
        <div>
          <p className="muted">Question {index + 1} of {rounds.length}{streak > 1 && `. ${streak} right in a row`}</p>
          <h1 className="question">{round.text}</h1>
          <div role="status">
            {answered && (
              <>
                <p className="says">{guess === round.possible ? "You are right" : "You are wrong"}</p>
                <p>{round.outcome}</p>
                <p>The agent said: {word(round.agent)}. That is <Mark right={round.agent === round.possible} />.</p>
              </>
            )}
          </div>
          {answered ? (
            <p className="actions">
              <button className="button" type="button" autoFocus onClick={() => setIndex(index + 1)}>
                {index + 1 < rounds.length ? "Next question" : "See the score"}
              </button>
            </p>
          ) : (
            <p className="actions">
              <button className="button" type="button" onClick={() => setGuesses([...guesses, true])}>Yes, there is a way</button>
              <button className="button plain" type="button" onClick={() => setGuesses([...guesses, false])}>No, too late</button>
            </p>
          )}
        </div>
        <RailMap view={view} label={`Map of the trip: ${round.trip}`} />
      </div>
    </>
  );
}
