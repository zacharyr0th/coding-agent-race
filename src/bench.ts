// bun run bench [--setups glm-solo,flash-solo] [--tasks csv,glob] [--runs 3] [--concurrency 4] [--attempts 3] [--merge]

import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { SETUPS, runTask, type TaskRun } from "./agents";
import { fetchPrices, sambaCloud } from "./client";
import { renderHtml, renderMarkdown, renderTable, type Results } from "./report";
import { summarize } from "./summary";
import { TASKS } from "./tasks";

const { values } = parseArgs({
  options: {
    setups: { type: "string" },
    tasks: { type: "string" },
    runs: { type: "string", default: "1" },
    concurrency: { type: "string", default: "4" },
    attempts: { type: "string", default: "3" },
    out: { type: "string", default: "results" },
    merge: { type: "boolean", default: false },
  },
});

const key = process.env.SAMBANOVA_API_KEY;
if (!key) {
  console.error("Set SAMBANOVA_API_KEY (get one at https://cloud.sambanova.ai/apis).");
  process.exit(1);
}

const pick = <T extends { id: string }>(all: T[], list: string | undefined, what: string): T[] => {
  if (!list) return all;
  return list.split(",").map((id) => {
    const found = all.find((x) => x.id === id.trim());
    if (!found) throw new Error(`unknown ${what} "${id}". Choose from: ${all.map((x) => x.id).join(", ")}`);
    return found;
  });
};

const setups = pick(SETUPS, values.setups, "setup");
const tasks = pick(TASKS, values.tasks, "task");
const runs = Number(values.runs);
const attempts = Number(values.attempts);
const concurrency = Number(values.concurrency);
const chat = sambaCloud(key);
const prices = await fetchPrices();

// Interleave setups so each one sees the same load on the API.
const jobs: { run: number; task: (typeof tasks)[number]; setup: (typeof setups)[number] }[] = [];
for (let run = 0; run < runs; run++) for (const task of tasks) for (const setup of setups) jobs.push({ run, task, setup });

console.log(`${setups.length} setups x ${tasks.length} tasks x ${runs} run(s) = ${jobs.length} jobs, ${concurrency} at a time\n`);
const started = performance.now();
const results: TaskRun[] = [];
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(concurrency, jobs.length) }, async () => {
    while (next < jobs.length) {
      const { run, task, setup } = jobs[next++]!;
      const r = await runTask(chat, setup, task, { attempts, run });
      results.push(r);
      const mark = r.passed ? "PASS" : r.error ? "ERR " : "FAIL";
      const detail = r.error ? r.error.slice(0, 80) : `${r.tests.passed}/${r.tests.total} tests, ${r.attempts} tr${r.attempts === 1 ? "y" : "ies"}`;
      console.log(`${mark}  ${setup.id.padEnd(17)} ${task.id.padEnd(10)} ${(r.wallMs / 1000).toFixed(1).padStart(6)}s  ${detail}`);
      if (r.error?.includes("402")) {
        console.error("\nOut of credits. Stopping.");
        process.exit(2);
      }
    }
  }),
);

// --merge: keep the other setups' runs from the last results, replace these.
let allSetups = setups;
let allRuns = results;
if (values.merge) {
  const prev = (await Bun.file(`${values.out}/latest.json`).json()) as Results;
  const ids = new Set([...prev.meta.setups.map((s) => s.id), ...setups.map((s) => s.id)]);
  allSetups = SETUPS.filter((s) => ids.has(s.id));
  allRuns = [...prev.runs.filter((r) => !setups.some((s) => s.id === r.setup)), ...results];
}

const out: Results = {
  meta: {
    date: new Date().toISOString(),
    tasks: tasks.length,
    runs,
    attempts,
    wallSec: (performance.now() - started) / 1000,
    prices: Object.fromEntries(
      [...new Set(allSetups.flatMap((s) => [s.executor.model, s.planner?.model].filter((m): m is string => !!m)))].map((m) => [m, prices[m]!]),
    ),
    setups: allSetups,
  },
  summary: summarize(allSetups, allRuns, prices),
  runs: allRuns,
};

await mkdir(`${values.out}/runs`, { recursive: true });
const stamp = out.meta.date.replace(/[:.]/g, "-");
await writeFile(`${values.out}/runs/${stamp}.json`, JSON.stringify(out, null, 2));
await writeFile(`${values.out}/latest.json`, JSON.stringify(out, null, 2));
await writeFile(`${values.out}/latest.md`, renderMarkdown(out));
await writeFile(`${values.out}/report.html`, renderHtml(out));
console.log("\n" + renderTable(out));
console.log(`\nWrote ${values.out}/latest.json, latest.md and report.html`);
