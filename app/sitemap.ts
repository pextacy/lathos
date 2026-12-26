import type { MetadataRoute } from "next";
import { questionPath, allRuns } from "./runs.ts";
import { PAGES, SITE } from "./site.ts";
export const dynamic = "force-static";
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", ...PAGES.map(([path]) => path), "/insights/", "/results/", ...allRuns.flatMap((run) => run.results.map((r) => questionPath(run, r)))]
    .map((path) => ({ url: SITE + path }));
}
