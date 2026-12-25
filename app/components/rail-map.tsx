import { COLORS, STATIONS, TRACKS } from "./network.ts";
import type { MapView } from "./network.ts";

/** Without a view, the whole railway in colour, with trains running on it. */
export function RailMap({ view, label }: { view?: MapView; label: string }) {
  const used = new Set(view ? view.tracks : TRACKS.keys());
  // Coloured tracks last, so they lie on top.
  const order = [...TRACKS.keys()].sort((a, b) => Number(used.has(a)) - Number(used.has(b)));
  return (
    <svg className={view ? "map" : "map draw"} viewBox="0 0 650 440" role="img" aria-label={label}>
      {order.map((i) => (
        <path key={i} d={TRACKS[i]!.d} pathLength={1} stroke={used.has(i) ? COLORS[TRACKS[i]!.line] : undefined} />
      ))}
      {!view && Object.keys(COLORS).map((line) => <circle key={line} className={`train ${line.toLowerCase()}`} r={5} />)}
      {Object.entries(STATIONS).map(([name, { x, y, label: [dx, dy, anchor] }]) => {
        const active = view?.active === name;
        const strong = !view || active || view.strong.includes(name);
        const kind = [strong ? "" : "quiet", view?.seen?.includes(name) ? "seen" : "", active ? "active" : ""].filter(Boolean);
        return (
          <g key={name} className={kind.join(" ") || undefined}>
            {active && <circle className="pulse" cx={x} cy={y} r={11} />}
            <circle className="dot" cx={x} cy={y} r={strong ? 11 : 7} />
            <text x={x + dx} y={y + dy} textAnchor={anchor}>{name}</text>
          </g>
        );
      })}
    </svg>
  );
}
