import type { ReactNode } from "react";

/** One section of a page: its title on the left, its content on the right. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  return <section className="part"><h2>{title}</h2><div>{children}</div></section>;
}
