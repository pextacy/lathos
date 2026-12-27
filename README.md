# Lathos

> "Can I still get home tonight?" An agent that answers, and the traces that show when it is wrong.

**[lathos.vercel.app](https://lathos.vercel.app)**: play against the agent, plan a trip, and open every answer span by span.

An entry for the Sentry Agent Tracing Challenge on DEV. A small agent answers questions about the last trains home on a fictional railway. The timetable is ours, so a plain solver knows the right answer to all 40 questions. Every mistake is certain, and its Sentry trace shows where it began.

## What you need
- Node.js 24.2 or newer
- [Ollama](https://ollama.com) with the model: `ollama pull qwen3:8b`
- A Sentry project, for the traces. Without `SENTRY_DSN` everything runs, but nothing is traced.

```sh
npm install
npm run check                 # types, tests, and all three sets of 40 questions
npm run verify                # recomputes every saved answer, grade and tool result; needs no model and no key
npm run from-sentry -- <org> runs/<run>.json   # the same check with only what Sentry stored; needs the Sentry CLI
export SENTRY_DSN="..."       # in the shell, never in a file
```

## Ask one question
```sh
npm run ask -- "It's Monday, 23:10, I'm at Harbour. Can I still get home to Millbrook?"
```
It prints every step, the answer, and the trace id. What you type is sent to your Sentry project.

## Run all 40
```sh
npm run run:all -- --variant baseline --note "first"
```

| Variant | The one change from the baseline |
|---|---|
| `baseline` | none |
| `onward-stops` | `departures` also lists the later stops of each train |
| `calendar-day` | `departures` takes the day by name and picks the timetable itself |
| `repeat-notice` | a repeated identical tool call gets a notice, not the same result again |
| `procedure` | the instructions also describe an order in which to search |
| `self-check` | a yes is compared with the tool results already seen, and a contradiction is handed back |
| `last-call` | at the step limit the agent is asked for its answer, not cut off |
| `combined` | all six changes at once |
| `app-home` | `combined`, but the self-check gets the two stations from the app, not from the model, and a yes that still fails it becomes "I am not sure" |

Each run is saved in `runs/` after every question. Ctrl-C stops after the current question, and `--resume runs/<file>.json` continues.

The final measurement, most important runs first:
```sh
caffeinate -i sh src/final.sh
```
It ends with `data/questions-new.json`: 40 random trips that no change to the agent was tried on. The rule that picks the setting for them is in the script and was committed before the runs.

`src/final-2.sh` came later and has not been run to the end yet: it measures `app-home`, asks 40 more unseen questions (`data/questions-third.json`), and runs each change on its own.

`caffeinate -i` keeps a Mac awake; leave it out on other systems, and turn sleep off there. A computer that falls asleep makes requests time out, and those count as wrong answers.

## Compare and show
```sh
npm run report -- runs/<baseline>.json runs/<other>.json    # Markdown tables
npm run web:data -- runs/<baseline>.json runs/<other>.json  # data/page.json, which the site shows
npm run web:trips                                           # public/trips.json, for the trip planner
npm run web:dev                                             # the site on http://localhost:3000
npm run web:build                                           # the finished site in out/
```
The site is a Next.js app in `app/`. The build is fully static, so any host can serve `out/` from the root of a domain.

## Find the wrong answers in Sentry
Each question is one trace: `invoke_agent Lathos`, with a `chat` span per model call and an `execute_tool` span per tool call. The `invoke_agent` span carries the grade:

| Attribute | Example |
|---|---|
| `lathos.right` | `false` |
| `lathos.reason` | `missed_connection` |
| `lathos.question_id`, `lathos.question_type` | `q22`, `after_midnight` |
| `lathos.run_id`, `lathos.variant` | which run, which change |

To list only the wrong answers, search the spans for `tags[lathos.right,boolean]:false`. The plain form `lathos.right:false` finds nothing, because the attribute is a boolean.

How it works inside: [docs/DOCS.md](docs/DOCS.md).
