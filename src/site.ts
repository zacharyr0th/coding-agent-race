// Builds docs/index.html (the GitHub Pages site) from site/template.html, with
// the benchmark summary and the recorded replay inlined, so the page works
// from any static host or straight from disk.
//   bun src/site.ts

import { SETUPS } from "./agents";

const results = await Bun.file("results/latest.json").json();
const replay = await Bun.file("docs/replay.json").json();
const label = (id: string) => SETUPS.find((s) => s.id === id)?.label ?? id;

const data = {
  summary: results.summary.map((s: any) => ({ ...s, label: label(s.setup) })),
  runs: results.meta?.runs ?? 3,
  tasks: results.meta?.tasks ?? 12,
  replay,
};

// Figures and the results table go into the HTML itself, so they read without JavaScript.
const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const S = data.summary.slice().sort((a: any, b: any) => a.medianSec - b.medianSec);
const w = S[0];
const max = Math.max(...S.map((x: any) => x.medianSec));
const split = (l: string) => { const m = l.match(/^(.*?), (.*)$/); return m ? [m[1], m[2]] : [l, ""]; };
const rows = `<div class="rrow head"><div>Setup</div><div class="bw">Median time</div><div class="r">Solved</div><div class="r">Per solved</div><div class="r tok">Output tokens</div></div>` +
  S.map((x: any) => { const [a, b] = split(x.label); return `
      <div class="rrow${x === w ? " best" : ""}">
        <div class="n">${esc(a)}${b ? `<small>${esc(b)}</small>` : ""}</div>
        <div class="bw"><div class="b" style="width:${((x.medianSec / max) * 82).toFixed(1)}%"></div><span class="v">${x.medianSec.toFixed(1)} s</span></div>
        <div class="r${x.solved < x.attempts ? " miss" : ""}">${x.solved}/${x.attempts}</div>
        <div class="r">$${x.costPerSolved.toFixed(4)}</div>
        <div class="r tok">${x.completionTokens.toLocaleString("en-US")}</div>
      </div>`; }).join("");
const fill: Record<string, string> = {
  "f-cost": `$${w.costPerSolved.toFixed(4)}`,
  "f-time": `${w.medianSec.toFixed(1)} s`,
  "f-solved": `${w.solved}/${w.attempts}`,
  "f-tps": Math.round(w.decodeTps).toLocaleString("en-US"),
};

const json = JSON.stringify(data).replaceAll("</", "<\\/");
let html = (await Bun.file("site/template.html").text()).replace("/*DATA*/", `const DATA = ${json};`);
for (const [id, v] of Object.entries(fill)) html = html.replace(`<b id="${id}"></b>`, () => `<b id="${id}">${esc(v)}</b>`);
html = html.replace(`<div class="res" id="res"></div>`, () => `<div class="res" id="res">${rows}</div>`);
await Bun.write("docs/index.html", html);
console.log(`wrote docs/index.html (${(html.length / 1024).toFixed(0)} KB)`);
