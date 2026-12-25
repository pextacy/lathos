import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import Link from "next/link";
import type { ReactNode } from "react";
import { Nav } from "./components/nav.tsx";
import { Search } from "./components/search.tsx";
import type { Target } from "./components/search.tsx";
import { Theme } from "./components/theme.tsx";
import { REASONS } from "./format.ts";
import { inOrder, mainRun, questionPath } from "./runs.ts";
import { PAGES, REPO, SITE } from "./site.ts";
import "./globals.css";

const font = Figtree({ subsets: ["latin"] });
const title = "Lathos: can I still get home tonight?";
const description = "An AI agent answers questions about the last train home. A timetable shows when it is wrong.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: title, template: "%s | Lathos" },
  description,
  openGraph: { title, description, type: "website", siteName: "Lathos" },
  twitter: { card: "summary_large_image" },
};

const targets: Target[] = [
  ...PAGES.map(([path, name]) => ({ path, name, hint: "Page" })),
  { path: "/results/", name: "Results", hint: "Page" },
  { path: "/insights/", name: "Patterns in the steps", hint: "Page" },
  ...inOrder(mainRun).map((r) => ({
    path: questionPath(mainRun, r),
    name: `${r.question.from} to ${r.question.to}, ${r.question.time}`,
    hint: `${r.question.calendarDay}. ${r.grade.reason === "ok" ? "Right answer" : REASONS[r.grade.reason]}`,
  })),
];

const THEME = `try{document.documentElement.dataset.theme=localStorage.getItem("theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch{}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={font.className} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: THEME }} />
        <a className="skip" href="#content">Skip to content</a>
        <header className="site">
          <Link className="name" href="/"><img src="/logo.svg" alt="" width="36" height="32" />Lathos</Link>
          <Nav />
          <div className="tools"><Search targets={targets} /><Theme /></div>
        </header>
        <main id="content">{children}</main>
        <footer className="site">
          <p>A fictional railway, a real agent. Every number comes from a saved run.</p>
          <p><Link href="/results/">Results</Link> <Link href="/insights/">Patterns</Link> <a href={REPO}>Code</a></p>
        </footer>
      </body>
    </html>
  );
}
