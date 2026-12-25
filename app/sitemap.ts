import type { MetadataRoute } from "next";
import { questionPath, runs } from "./runs.ts";
import { PAGES, SITE } from "./site.ts";
export const dynamic = "force-static";
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", ...PAGES.map(([path]) => path), "/insights/", "/results/", ...runs.flatMap((run) => run.results.map((r) => questionPath(run, r)))]
    .map((path) => ({ url: SITE + path }));
}
