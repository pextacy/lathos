"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { PAGES } from "../site.ts";

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main">
      {PAGES.map(([href, name]) => (
        <Link key={href} href={href} aria-current={path.startsWith(href.slice(0, -1)) ? "page" : undefined}>{name}</Link>
      ))}
    </nav>
  );
}
