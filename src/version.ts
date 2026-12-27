import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FILES = [
  "src/agent.ts", "src/contracts.ts", "src/tools.ts", "src/check.ts", "src/solver.ts", "src/time.ts",
  "data/timetable.json", "data/questions.json", "data/questions-new.json", "data/questions-third.json",
];

/** Identifies everything besides the config that can change a result. */
export function codeVersion(): string {
  const hash = createHash("sha256");
  for (const f of FILES) hash.update(f).update(readFileSync(join(import.meta.dirname, "..", f)));
  return hash.digest("hex").slice(0, 8);
}
