/** Where two runs of the same question stop doing the same thing. */
import { callKey } from "../src/tools.ts";
import type { PageResult, ToolStep } from "../src/types.ts";

const calls = (r: PageResult) => r.steps.filter((s): s is ToolStep => s.kind === "tool");
const say = (s: ToolStep | undefined, r: PageResult) =>
  s ? `${s.name}(${Object.values(s.arguments).flat().join(", ")})` : r.answer ? "its answer" : "no answer";

export interface Parting { call: number; here: string; there: string; sameCall: boolean }

/** null when both made the same calls and got the same replies. */
export function parting(a: PageResult, b: PageResult): Parting | null {
  const x = calls(a), y = calls(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i], q = y[i];
    if (p && q && callKey(p) === callKey(q)) {
      if (p.result === q.result) continue;
      return { call: i + 1, here: say(p, a), there: say(q, b), sameCall: true };
    }
    return { call: i + 1, here: say(p, a), there: say(q, b), sameCall: false };
  }
  return null;
}
