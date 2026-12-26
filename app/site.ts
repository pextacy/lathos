const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
export const SITE = host ? `https://${host}` : "http://localhost:3000";
export const REPO = "https://github.com/pextacy/lathos";
/** The site's pages, in the order of the menu. */
export const PAGES = [
  ["/story/", "Story"], ["/play/", "Play"], ["/plan/", "Plan a trip"], ["/questions/", "Questions"], ["/findings/", "Findings"],
  ["/compare/", "Compare"], ["/caught/", "Self-check"], ["/new/", "New questions"], ["/sentry/", "Sentry"], ["/how-it-works/", "How it works"],
] as const;
