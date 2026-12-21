# coding-agent-race

Does a strong planner plus a fast executor beat one model working alone? Measured on SambaCloud.

**Site with a replay of live runs: https://zacharyr0th.github.io/coding-agent-race/**

Coding-agent guides recommend splitting the work: a frontier model plans, a fast cheap model writes the code. This repo checks that claim with numbers: tasks solved, time, tokens and cost, on the same tasks, same API, same day.

## Run it

```bash
bun install
export SAMBANOVA_API_KEY=...   # https://cloud.sambanova.ai/apis
bun run bench                  # 6 setups x 12 tasks
bun run bench --runs 3         # repeat to see variance
bun run bench --setups glm-solo,glm-plan-flash --tasks csv,glob
```

`CODE_TOKENS=65536 bun src/cap.ts` reruns high reasoning on the tasks it missed with a bigger output budget.

`--merge` keeps the other setups from the last run and replaces only the ones you name. Results go to `results/latest.md`, `results/latest.json` and `results/report.html`. `bun run report` redraws them without calling the API. A full 3-run pass of all 6 setups costs about $1.40.

## Results (Dec 20, 2026, 3 runs)

- **The split did not pay off.** GLM-5.3 planning for M3.1-Flash solved 35/36 against 36/36 for GLM-5.3 alone, at 1.3x the cost and 3.7x the time. With gemma-4 planning it solved 36/36 but cost 3x more than Flash alone.
- **gpt-oss-120b on medium reasoning won everything:** 36/36, 3.4 s median, $0.0007 per task, 735 tokens/s.
- **The same model on high reasoning solved 23/36 under a 16,384-token output cap per attempt.** That cap is this benchmark's setting, not a SambaCloud limit. 10 of the 13 misses used all of it thinking and never wrote code; the other 3 were wrong answers (csv, 7/8 tests). High used 22x the output tokens and 30x the cost per solved task. Its 39 s median includes those capped attempts; on the runs it solved, its median was 8.4 s.
- **With a 64k cap, high solved 4 of the 5 tasks it had missed, three of them in about 4 minutes each** (one run each, Dec 21, `results/cap/65536.json`). A bigger cap makes high slower, so the 11x gap is conservative. More thinking can get there; it costs the agent loop its speed.
- `max_tokens` counts reasoning tokens too: a capped call returns `finish_reason: "length"` with no code.
- On small tasks with clear specs, the planning step is overhead. Speed is best spent making one model answer fast, not adding a model in front of it.

Full numbers: [results/latest.md](results/latest.md). Chart: `results/report.html`.

## The race replay

`bun run record` streams one task through three setups from SambaCloud, with a timestamp on every chunk, three times, and writes `docs/replay.json`. `bun run site` builds `docs/index.html` from `site/template.html` with that replay and the benchmark summary inlined, so the page needs no server. Lanes are recorded one at a time so no lane waits on another; the page plays them side by side. The replay was recorded about 5 hours after the benchmark, and runs vary: in it, high solved wordWrap in 13,033 tokens every time, while in the benchmark it hit the 16k cap on wordWrap in all 3 runs.

## Setups

| id | Planner | Writes the code |
| --- | --- | --- |
| `glm-solo` | none | GLM-5.3 (reasoning high) |
| `oss-solo` | none | gpt-oss-120b (reasoning high) |
| `oss-medium` | none | gpt-oss-120b (reasoning medium) |
| `flash-solo` | none | MiniMax-M3.1-Flash |
| `glm-plan-flash` | GLM-5.3 | MiniMax-M3.1-Flash |
| `gemma-plan-flash` | gemma-4-31B | MiniMax-M3.1-Flash |

## How it works

- 12 tasks (`src/tasks.ts`): duration parsing, interval merging, an expression evaluator, SemVer precedence, CSV, globs, topological sort, word wrap, LRU, Roman numerals, a token bucket, object flattening. Each has hidden edge-case tests; the model sees only the spec and a few examples.
- The coder gets up to 3 tries. After a failure it sees the failing inputs, expected and actual values, like a developer reading test output.
- In a split setup the planner writes one short plan (at most 150 words, no code). The executor does every try and every fix; the planner never sees failures.
- Every reference solution in `tasks/reference.ts` passes its hidden tests (`bun test`), so a failure is the model's, not the test's.
- Cost uses live prices from `GET /v1/models`. Speed fields (time to first token, decode tokens/s) come from SambaCloud's usage block.
- Generated code runs in a separate Bun process in a temp folder, with a 10 s limit and no environment beyond `PATH`, so it cannot read your key. It still runs on your machine: read the tasks before pointing this at other models.

## Limits

Small single-function tasks, no tool calls, temperature 0, one region, one day. Output is capped at 16,384 tokens per attempt, which limits high reasoning most. Agent work on a real codebase has longer context and more files, where a plan may matter more. Add tasks in `src/tasks.ts` with a reference solution in `tasks/reference.ts`.
