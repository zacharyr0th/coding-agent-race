// Renders results as a console table, Markdown and a one-page HTML report.
// `bun run report` re-renders from results/latest.json without calling the API.

import { SETUPS, type Setup, type TaskRun } from "./agents";
import type { Price } from "./client";
import type { SetupSummary } from "./summary";

export type Results = {
  meta: { date: string; tasks: number; runs: number; attempts: number; wallSec: number; prices: Record<string, Price>; setups: Setup[] };
  summary: SetupSummary[];
  runs: TaskRun[];
};

const usd = (x: number | null) => (x == null ? "n/a" : x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(3)}`);
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "n/a");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function rows(r: Results) {
  return r.summary.map((s) => ({
    Setup: s.label,
    Solved: `${s.solved}/${s.attempts} (${pct(s.solved, s.attempts)})`,
    "First try": pct(s.firstTry, s.attempts),
    "Median time": `${s.medianSec.toFixed(1)}s`,
    "Cost / solved": usd(s.costPerSolved),
    "Total cost": usd(s.cost),
    "Output tokens": s.completionTokens.toLocaleString("en-US"),
    "Lines of code": s.avgLoc.toFixed(0),
    "Decode tok/s": s.decodeTps ? s.decodeTps.toFixed(0) : "n/a",
  }));
}

const ratio = (x: number, more: string, less: string) => (x >= 1 ? `${x.toFixed(1)}x ${more}` : `${(1 / x).toFixed(1)}x ${less}`);
const rate = (s: SetupSummary) => (s.attempts ? s.solved / s.attempts : 0);

/** The answer in two sentences: who wins, and how the split did against its planner alone. */
export function verdict(r: Results): string | null {
  const out: string[] = [];
  const top = Math.max(...r.summary.map(rate));
  const best = r.summary.filter((s) => rate(s) === top && s.costPerSolved).sort((a, b) => a.costPerSolved! - b.costPerSolved!)[0];
  if (best) out.push(`Best: ${best.label}, ${best.solved}/${best.attempts} solved at ${usd(best.costPerSolved)} and ${best.medianSec.toFixed(1)}s per task.`);
  const split = r.summary.find((s) => s.setup === "glm-plan-flash");
  const solo = r.summary.find((s) => s.setup === "glm-solo");
  if (split?.costPerSolved && solo?.costPerSolved) {
    out.push(`The split (GLM-5.3 plans, Flash codes) solved ${split.solved}/${split.attempts} against ${solo.solved}/${solo.attempts} for GLM-5.3 alone, ${ratio(solo.costPerSolved / split.costPerSolved, "cheaper", "more expensive")} and ${ratio(solo.medianSec / split.medianSec, "faster", "slower")}.`);
  }
  return out.length ? out.join(" ") : null;
}

export function renderTable(r: Results): string {
  const rs = rows(r);
  const cols = Object.keys(rs[0] ?? {}) as (keyof (typeof rs)[number])[];
  const w = cols.map((c) => Math.max(c.length, ...rs.map((x) => x[c].length)));
  const line = (cells: string[]) => cells.map((c, i) => (i ? c.padStart(w[i]!) : c.padEnd(w[i]!))).join("  ");
  const v = verdict(r);
  return [line(cols), ...rs.map((x) => line(cols.map((c) => x[c]))), ...(v ? ["", v] : [])].join("\n");
}

export function renderMarkdown(r: Results): string {
  const rs = rows(r);
  const cols = Object.keys(rs[0] ?? {}) as (keyof (typeof rs)[number])[];
  const v = verdict(r);
  return [
    `# Results, ${r.meta.date.slice(0, 10)}`,
    "",
    `${r.meta.tasks} tasks x ${r.meta.runs} run(s), up to ${r.meta.attempts} tries each, live SambaCloud prices.`,
    ...(v ? ["", `**${v}**`] : []),
    "",
    `| ${cols.join(" | ")} |`,
    `|${cols.map((_, i) => (i ? " ---: " : " --- ")).join("|")}|`,
    ...rs.map((x) => `| ${cols.map((c) => x[c]).join(" | ")} |`),
    "",
  ].join("\n");
}

function bars(r: Results, title: string, unit: (n: number) => string, value: (s: SetupSummary) => number | null, better: "high" | "low") {
  const vals = r.summary.map(value);
  const max = Math.max(...vals.map((v) => v ?? 0), 1e-12);
  const pick = better === "high" ? Math.max(...vals.map((v) => v ?? -Infinity)) : Math.min(...vals.map((v) => v ?? Infinity));
  return `<section class="chart"><h3>${title}</h3>${r.summary
    .map((s, i) => {
      const v = vals[i];
      const best = v === pick ? " best" : "";
      const split = s.setup.includes("plan") ? " split" : "";
      return `<div class="row"><span class="name">${esc(s.label)}</span><span class="track"><span class="bar${best}${split}" style="width:${v == null ? 0 : Math.max(1.5, (100 * v) / max)}%"></span></span><span class="val">${v == null ? "n/a" : unit(v)}</span></div>`;
    })
    .join("")}</section>`;
}

export function renderHtml(r: Results): string {
  const v = verdict(r);
  const rs = rows(r);
  const cols = Object.keys(rs[0] ?? {}) as (keyof (typeof rs)[number])[];
  const taskIds = [...new Set(r.runs.map((x) => x.task))];
  const grid = `<table class="grid"><tr><th></th>${taskIds.map((t) => `<th>${esc(t)}</th>`).join("")}</tr>${r.summary
    .map((s) => `<tr><td class="name">${esc(s.label)}</td>${taskIds
      .map((t) => {
        const xs = r.runs.filter((x) => x.setup === s.setup && x.task === t);
        const ok = xs.filter((x) => x.passed).length;
        const cls = ok === xs.length ? "ok" : ok ? "some" : "no";
        const tries = xs.map((x) => x.attempts).join(",");
        return `<td class="${cls}" title="${ok}/${xs.length} solved, tries: ${tries}">${ok}/${xs.length}</td>`;
      })
      .join("")}</tr>`)
    .join("")}</table>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Planner + executor on SambaCloud</title>
<style>
:root{--ink:#16181d;--mute:#6b7280;--line:#e5e7eb;--bg:#fafaf9;--acc:#ee7624;--acc2:#2563eb}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 ui-sans-serif,system-ui,-apple-system,sans-serif}
main{max-width:1040px;margin:0 auto;padding:48px 28px 64px}
h1{font-size:30px;letter-spacing:-.02em;margin:0 0 6px}.sub{color:var(--mute);margin:0 0 28px}
.verdict{background:#fff;border:1px solid var(--line);border-left:4px solid var(--acc);border-radius:10px;padding:16px 20px;font-size:17px;margin:0 0 32px}
.charts{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:32px}
.chart{background:#fff;border:1px solid var(--line);border-radius:10px;padding:16px 18px}
.chart h3{margin:0 0 12px;font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute)}
.row{display:grid;grid-template-columns:210px 1fr 70px;align-items:center;gap:10px;margin:7px 0;font-size:13px}
.name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.val{text-align:right;font-variant-numeric:tabular-nums}
.track{background:#f3f4f6;border-radius:4px;height:12px;overflow:hidden}.bar{display:block;height:100%;background:#cbd5e1;border-radius:4px}
.bar.split{background:#93c5fd}.bar.best{background:var(--acc)}
table{border-collapse:collapse;width:100%;background:#fff;border:1px solid var(--line);border-radius:10px;overflow:hidden;font-size:13px;margin-bottom:28px}
th,td{white-space:nowrap;padding:8px 10px;border-bottom:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums}th{background:#f9fafb;font-weight:600}
th:first-child,td:first-child{text-align:left}
.grid td{text-align:center}.grid td.name{text-align:left}.ok{background:#dcfce7}.some{background:#fef9c3}.no{background:#fee2e2}
h2{font-size:18px;margin:8px 0 12px}.foot{color:var(--mute);font-size:13px}
@media(max-width:800px){.charts{grid-template-columns:1fr}.row{grid-template-columns:130px 1fr 60px}}
</style></head><body><main>
<h1>Does a planner + fast executor beat one model?</h1>
<p class="sub">${r.meta.tasks} coding tasks with hidden tests, ${r.meta.runs} run(s), up to ${r.meta.attempts} tries each. Live SambaCloud, ${esc(r.meta.date.slice(0, 10))}.</p>
${v ? `<p class="verdict">${esc(v)}</p>` : ""}
<div class="charts">
${bars(r, "Tasks solved", (n) => `${Math.round(n)}%`, (s) => (s.attempts ? (100 * s.solved) / s.attempts : null), "high")}
${bars(r, "Median time per task", (n) => `${n.toFixed(1)}s`, (s) => s.medianSec, "low")}
${bars(r, "Cost per solved task", (n) => usd(n), (s) => s.costPerSolved, "low")}
${bars(r, "Output tokens", (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`), (s) => s.completionTokens, "low")}
</div>
<h2>All numbers</h2>
<table><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr>${rs.map((x) => `<tr>${cols.map((c) => `<td>${esc(x[c])}</td>`).join("")}</tr>`).join("")}</table>
<h2>Per task</h2>
${grid}
<p class="foot">Orange is best in each chart; blue bars are planner + executor setups. Time is wall clock per task, including retries. Cost uses SambaCloud's published per-token prices.</p>
</main></body></html>`;
}

if (import.meta.main) {
  const { writeFile } = await import("node:fs/promises");
  const r = (await Bun.file("results/latest.json").json()) as Results;
  for (const s of r.summary) s.label = SETUPS.find((x) => x.id === s.setup)?.label ?? s.label;
  await writeFile("results/latest.md", renderMarkdown(r));
  await writeFile("results/report.html", renderHtml(r));
  console.log(renderTable(r));
}
