# Lathos: technical notes

## 1. Stack
Node.js and TypeScript, `@sentry/node`, a tool-calling open-weight model through Ollama. The demo is a static Next.js site showing saved runs.

## 2. Structure
```
data/timetable.json     fictional network
data/questions.json     40 questions
data/questions-new.json 40 more, kept for the end
data/questions-third.json  another 40, drawn before app-home was run
src/solver.ts           the right answer, no model
src/tools.ts            what the agent may call
src/agent.ts            the loop
src/check.ts            compares a yes with what the agent has already seen
src/final.sh            the final measurement
src/final-2.sh          the second one: app-home, the third set, each change alone
src/make-questions.ts   writes data/questions-new.json and data/questions-third.json
src/config.ts           the baseline and its variants
src/trace.ts            Sentry setup and spans
src/run.ts              runs all questions, saves results
src/metrics.ts          the numbers behind the report
src/types.ts            the shapes of all data
src/contracts.ts        checks data from files and Ollama
src/time.ts             clock times and service days
src/version.ts          the code hash saved with each run
src/ask.ts              asks one question of your own
src/report.ts           measures runs and compares each with the first
src/check-questions.ts  checks the questions against the solver
src/make-timetable.ts   writes data/timetable.json
src/build-web.ts        writes data/page.json from the runs named, or all finished ones
src/build-trips.ts      solves every trip ahead of time into public/trips.json
src/plan.ts             looks those trips up in the browser
runs/                   one JSON file per full run
app/                    demo site, one page per run and question
app/analysis.ts         what the site works out from saved steps
```

## 3. The network
Eight stations, three lines, two places to change. Weekday and Sunday tables. A service day runs from 04:00 to 03:59, so 00:20 belongs to the evening before. A change needs four minutes.

## 4. Tools
| Tool | Returns |
|---|---|
| `departures(station, after, day)` | next departures |
| `stops(train_id)` | stops and times |
| `change_time(station)` | minutes needed |

The final answer is structured: `{ canGetHome, trains[], arrival }`. A question counts as right when `canGetHome` matches the solver and the listed trains really work.

Question mix: 10 direct, 10 with a change, 10 after midnight, 5 on Sunday, 5 where the answer is no.

## 5. Tracing
Enable tracing at a sample rate of 1.0. Follow the current guide:
`https://docs.sentry.io/platforms/javascript/guides/node/agent-tracing/`

Expected shape:
```
invoke_agent Lathos
  chat <model>
  execute_tool departures
  chat <model>
  ...
```
If a helper does not cover the setup, create spans by hand with the attribute names in that guide: operation name, model, input and output messages, input and output tokens.

Give each question one conversation id. Add our own attributes: question id, question type, run id, right or wrong. That makes it possible to filter Sentry to wrong answers only.

A run stops at its first question if Sentry does not accept the trace, so a bad DSN does not cost a whole run.

## 6. What to compare between runs
Share answered correctly, by question type. Median and slowest time. Tokens per question. Tool calls per question. Repeated identical calls.

Same questions, same order, same model, temperature 0. Repeat a run once unchanged first, to see how much the results move by themselves.

A local model has no bill. Report tokens, and give no invented price.

## 7. Demo site
An introduction, a game (guess yes or no, then compare with the agent), the questions (one page each, with a replay of the agent's steps on the map), findings and patterns computed from the steps (`app/findings.ts`, `app/analysis.ts`), a before and after comparison of two runs, the Sentry searches, the results of all runs, and how it works. Each question page also shows the spans the code records, rebuilt from the saved run.

The trip planner answers any trip. It has no solver of its own: `src/build-trips.ts` asks the real one for every trip at every departure time and saves the answers. Run `npm run web:trips` after changing the timetable; `test/plan.test.ts` fails if the two disagree.

## 8. Contracts
`src/types.ts` says what the data looks like. `src/contracts.ts` checks it at run time wherever data comes from outside the code, and the error names the exact place.

| Data | Checked when | Beyond the field types |
|---|---|---|
| `data/timetable.json` | loaded | unique train ids, known stations, a change time for every station, no missing times |
| `data/questions.json` | loaded | the full question rules are in `src/check-questions.ts` |
| Ollama's reply | every model call | token counts must be present; a missing one is an error, never 0 |
| The final answer | end of each question | an arrival that is not HH:MM becomes null and does not decide right or wrong |
| `runs/*.json` | report, resume, page build | results follow `planned`; a finished run has every question; trace ids exist only with Sentry on |

A run file also records `code` (a hash of the agent, contracts, tools, solver and data), `partial`, and `planned`. A run made with other code cannot be resumed, and the report says when two runs used different code.
