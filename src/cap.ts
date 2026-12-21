// Rerun gpt-oss-120b high on the tasks it failed under the 16k cap, with a bigger output budget.
// CODE_TOKENS=65536 SAMBANOVA_API_KEY=... bun src/cap.ts
import { sambaCloud } from "./client";
import { runTask, SETUPS } from "./agents";
import { TASKS } from "./tasks";

const key = process.env.SAMBANOVA_API_KEY;
if (!key) throw new Error("SAMBANOVA_API_KEY is not set");
const chat = sambaCloud(key);
const setup = SETUPS.find((s) => s.id === "oss-solo")!;
const ids = (process.env.TASKS ?? "duration,csv,glob,wrap,flatten").split(",");
const runs = await Promise.all(TASKS.filter((t) => ids.includes(t.id)).map((t) => runTask(chat, setup, t)));
for (const r of runs) {
  console.log(`${r.task}: ${r.passed ? "passed" : "failed"} in ${(r.wallMs / 1000).toFixed(1)} s, ${r.attempts} attempt(s), output ${r.calls.map((c) => c.usage.completion).join("/")}${r.passed ? "" : ` | ${r.error ?? r.tests.error ?? `${r.tests.passed}/${r.tests.total}`}`}`);
}
await Bun.write(`results/cap/${process.env.CODE_TOKENS ?? 16384}.json`, JSON.stringify(runs, null, 2));
