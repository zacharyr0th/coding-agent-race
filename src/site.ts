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

const json = JSON.stringify(data).replaceAll("</", "<\\/");
const html = (await Bun.file("site/template.html").text()).replace("/*DATA*/", `const DATA = ${json};`);
await Bun.write("docs/index.html", html);
console.log(`wrote docs/index.html (${(html.length / 1024).toFixed(0)} KB)`);
