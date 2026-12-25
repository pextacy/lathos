/** Where the stations and lines are drawn on the map. Station and line names match data/timetable.json. */
export const COLORS: Record<string, string> = { Coast: "#1257d0", Valley: "#f0a202", Hill: "#12a0a8" };

interface Station { x: number; y: number; label: [dx: number, dy: number, anchor: "start" | "middle" | "end"] }
const above: Station["label"] = [0, -24, "middle"];

export const STATIONS: Record<string, Station> = {
  Harbour: { x: 50, y: 60, label: above },
  Saltmarsh: { x: 190, y: 60, label: above },
  Crossgate: { x: 330, y: 60, label: above },
  Eastwick: { x: 570, y: 60, label: above },
  Oldtown: { x: 330, y: 180, label: [-24, 6, "end"] },
  Fernhill: { x: 450, y: 290, label: [22, 32, "start"] },
  Millbrook: { x: 580, y: 290, label: above },
  Ashby: { x: 450, y: 400, label: [24, 6, "start"] },
};

/** Tracks between neighbouring stations, in line order. */
export const TRACKS = [
  { line: "Coast", from: "Harbour", to: "Saltmarsh", d: "M50 60H190" },
  { line: "Coast", from: "Saltmarsh", to: "Crossgate", d: "M190 60H330" },
  { line: "Coast", from: "Crossgate", to: "Eastwick", d: "M330 60H570" },
  { line: "Valley", from: "Crossgate", to: "Oldtown", d: "M330 60V180" },
  { line: "Valley", from: "Oldtown", to: "Fernhill", d: "M330 180V234L386 290H450" },
  { line: "Valley", from: "Fernhill", to: "Millbrook", d: "M450 290H580" },
  { line: "Hill", from: "Crossgate", to: "Fernhill", d: "M330 60L450 180V290" },
  { line: "Hill", from: "Fernhill", to: "Ashby", d: "M450 290V400" },
];

/** What a map shows: coloured tracks (indexes into TRACKS), and stations that stand out. */
export interface MapView { tracks: number[]; strong: string[]; seen?: string[]; active?: string }

/** Tracks of one line between two of its stations, in either direction. */
export function tracksBetween(line: string | undefined, from: string, to: string): number[] {
  const own = TRACKS.flatMap((t, i) => (t.line === line ? [i] : []));
  const stops = own.length ? [TRACKS[own[0]!]!.from, ...own.map((i) => TRACKS[i]!.to)] : [];
  const a = stops.indexOf(from), b = stops.indexOf(to);
  return a < 0 || b < 0 ? [] : own.slice(Math.min(a, b), Math.max(a, b));
}
