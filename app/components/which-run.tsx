import Link from "next/link";
import { latestRun, runName, runs } from "../runs.ts";

/** Says which of the saved runs a page is about. */
export const WhichRun = () => (
  <p className="muted which">Run: {runName(latestRun)}{runs.length > 1 && <>, the latest of {runs.length}. <Link href="/results/">See all runs</Link></>}</p>
);
