import { QUESTION_TYPES } from "../../src/types.ts";
import type { PageRun } from "../../src/types.ts";
import { TYPES } from "../format.ts";
import { inOrder } from "../runs.ts";
import { Stops } from "./stops.tsx";

/** Every question of a run: one line per type. */
export function ScoreLines({ run }: { run: PageRun }) {
  const results = inOrder(run);
  return (
    <div className="score">
      {QUESTION_TYPES.map((type) => {
        const same = results.filter((r) => r.question.type === type);
        return (
          <div key={type}>
            <h3>{TYPES[type]}</h3>
            <Stops run={run} results={same} />
            <p>{same.filter((r) => r.grade.right).length} of {same.length}</p>
          </div>
        );
      })}
    </div>
  );
}
