import Link from "next/link";
import type { PageResult, PageRun } from "../../src/types.ts";
import { questionPath } from "../runs.ts";

/** Questions as stops on a line, filled when the agent was right. */
export function Stops({ run, results }: { run: PageRun; results: PageResult[] }) {
  return (
    <ol className="stops">
      {results.map((r) => {
        const { id, from, to, time } = r.question;
        const text = `${from} to ${to}, ${time}: ${r.grade.right ? "right" : "wrong"}`;
        return (
          <li key={id}>
            <Link className={r.grade.right ? "stop hit" : "stop"} href={questionPath(run, r)} prefetch={false} title={text} aria-label={text} />
          </li>
        );
      })}
    </ol>
  );
}
