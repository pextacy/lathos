import type { Metadata } from "next";
import type { PageResult, QuestionType } from "../../src/types.ts";
import { Game } from "../components/game.tsx";
import type { Round } from "../components/game.tsx";
import { mainRun, questionPath } from "../runs.ts";
import { tripView } from "../trace.ts";

export const metadata: Metadata = { title: "Play" };

/** Fixed: five different trips, each a type and a place within it. Not chosen by how the agent did. */
const PICKS: [type: QuestionType, place: number][] = [["after_midnight", 1], ["change", 4], ["no", 0], ["sunday", 2], ["no", 4]];

function toRound(result: PageResult): Round {
  const { question: q, truth, answer } = result;
  const first = truth.legs[0];
  return {
    text: q.text,
    trip: `${q.from} to ${q.to}, ${q.time}`,
    possible: truth.canGetHome,
    agent: answer && !answer.unsure ? answer.canGetHome : null,
    outcome: first
      ? `There is a way: leave ${q.from} at ${first.depart}, arrive at ${truth.arrival}.`
      : `Nothing gets you from ${q.from} to ${q.to} any more.`,
    view: tripView(result),
    path: questionPath(mainRun, result),
  };
}

export default function PlayPage() {
  const { results } = mainRun;
  const quick = PICKS.flatMap(([type, place]) => {
    const pick = results.filter((r) => r.question.type === type)[place];
    return pick ? [results.indexOf(pick)] : [];
  });
  return <Game all={results.map(toRound)} quick={quick} />;
}
