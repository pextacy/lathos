import type { Grade, QuestionType } from "../src/types.ts";

export const TYPES: Record<QuestionType, string> = {
  direct: "Direct", change: "With a change", after_midnight: "After midnight", sunday: "Sunday", no: "Answer is no",
};

export const REASONS: Record<Exclude<Grade["reason"], "ok">, string> = {
  no_answer: "Gave no usable answer",
  not_sure: "Said it was not sure",
  said_no_but_possible: "Said no, but there was a way home",
  said_yes_but_impossible: "Said yes, but there was no way home",
  unknown_train: "Named a train that does not exist",
  wrong_day: "Used a train that does not run that day",
  already_left: "Used a train that had already left",
  missed_connection: "Missed a connection",
  does_not_connect: "Named trains that do not lead home",
};

export const number = (n: number) => n.toLocaleString("en", { maximumFractionDigits: 0 });
export const count = (n: number, one: string) => `${number(n)} ${one}${n === 1 ? "" : "s"}`;
export const minutes = (ms: number) => `${(ms / 60_000).toFixed(0)} min`;
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
