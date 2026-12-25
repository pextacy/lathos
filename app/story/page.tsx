import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { RailMap } from "../components/rail-map.tsx";
import { inOrder, mainRun, questionPath, timetable } from "../runs.ts";
import type { MapView } from "../components/network.ts";
import { traceRows, tripView } from "../trace.ts";

export const metadata: Metadata = { title: "One mistake, start to end" };

const run = mainRun;
const result = inOrder(run).find((r) => r.question.id === "q22")!;
const rows = traceRows(result);
const asked = result.steps.filter((s) => s.kind === "tool");
const stop = (train: string, station: string) => timetable.trains.find((t) => t.id === train)!.stops.find((s) => s.station === station)!;
const [first, second] = ["T401", "T362"];
const leaves = stop(first!, "Millbrook").depart, arrives = stop(first!, "Crossgate").arrive, gone = stop(second!, "Crossgate").depart;

// The words below describe this one trace. If a new run answers differently, the build must stop, not tell an old story.
const told = asked[2];
if (result.answer?.trains.join() !== `${first},${second}` || told?.name !== "departures" || told.arguments.station !== "Crossgate"
  || told.arguments.after !== leaves || asked.some((s) => s.arguments.train_id === first)) {
  throw new Error("app/story: q22 no longer goes the way the story tells it.");
}

function Scene({ title, view, children }: { title: string; view: MapView; children: ReactNode }) {
  return (
    <section className="scene">
      <div><h2 className="big">{title}</h2>{children}</div>
      <RailMap view={view} label={title} />
    </section>
  );
}

export default function StoryPage() {
  const { from, to } = result.question;
  return (
    <>
      <h1>One mistake, start to end</h1>
      <p className="lede">A minute of reading. Every time below is from the recorded trace or the timetable.</p>
      <Scene title={result.question.text} view={{ tracks: [], strong: [from, to] }}>
        <p>There is a way, with one change at Crossgate. The agent has to find it.</p>
      </Scene>
      <Scene title="It finds the trains" view={rows[0]!.view}>
        <p>Its first call lists what leaves Millbrook. {first} goes at {leaves}. So far, so good.</p>
        <pre>{`departures(Millbrook, ${asked[0]!.arguments.after})\n${rows[0]!.lines.join("\n")}`}</pre>
      </Scene>
      <Scene title="Then one wrong number" view={rows[2]!.view}>
        <p>
          It asks what leaves Crossgate after {leaves}. But {leaves} is when {first} <em>leaves</em> Millbrook. It reaches
          Crossgate at {arrives}. The agent never looked that up.
        </p>
        <pre>{`departures(Crossgate, ${told!.arguments.after})\n${rows[2]!.lines.join("\n")}`}</pre>
      </Scene>
      <Scene title={`"Yes. Take ${first}, then ${second}."`} view={{ tracks: [], strong: [from, to], active: "Crossgate" }}>
        <p>{second} leaves Crossgate at {gone}. You get there at {arrives}. It is one in the morning, and you are on the platform.</p>
        <p>Every span in the trace is green. No tool failed. Nothing in an error list would tell you.</p>
      </Scene>
      <Scene title="There was a way" view={tripView(result)}>
        <p>{result.truth.legs.map((l) => `${l.train} from ${l.from} at ${l.depart}`).join(", then ")}. Home at {result.truth.arrival}.</p>
        <p className="actions"><Link className="button" href={questionPath(run, result)}>Open the trace</Link><Link href="/caught/">Could it have caught itself?</Link></p>
      </Scene>
    </>
  );
}
