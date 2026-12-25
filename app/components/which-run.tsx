import Link from "next/link";
import { mainRun, runName, runs } from "../runs.ts";

/** Says which of the saved runs a page is about. */
export const WhichRun = () => (
  <p className="muted which">Run: {runName(mainRun)}{runs.length > 1 && <>, the agent before any change. <Link href="/results/">See all {runs.length} runs</Link></>}</p>
);
