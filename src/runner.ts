// Runs a model's solution against a task's hidden tests in a separate Bun
// process: a temp folder, a 10 s limit, and no environment beyond PATH, so
// generated code never sees your API key.

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Task } from "./tasks";

export type Failure = { args: unknown[]; expected: unknown; got: unknown };
export type TestResult = { passed: number; total: number; failures: Failure[]; error?: string };

const HARNESS = `
import * as sol from "./solution.ts";
const { fn, cases } = await Bun.file(new URL("./cases.json", import.meta.url)).json();
const f = (sol as any)[fn] ?? (sol as any).default;
const same = (a: unknown, b: unknown) =>
  typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-9 : Bun.deepEquals(a, b);
const show = (v: unknown) => v === undefined ? "undefined" : v;
let passed = 0;
const failures: unknown[] = [];
if (typeof f !== "function") {
  console.log("@@RESULT@@" + JSON.stringify({ passed: 0, total: cases.length, failures, error: "no exported function named " + fn }));
} else {
  for (const c of cases) {
    try {
      const got = await f(...structuredClone(c.args));
      if (c.throws) failures.push({ args: c.args, expected: "an Error", got: show(got) });
      else if (same(got, c.expect)) passed++;
      else failures.push({ args: c.args, expected: c.expect, got: show(got) });
    } catch (e) {
      if (c.throws) passed++;
      else failures.push({ args: c.args, expected: c.expect, got: "threw " + String((e as Error)?.message ?? e).slice(0, 120) });
    }
  }
  console.log("@@RESULT@@" + JSON.stringify({ passed, total: cases.length, failures }));
}
`;

export async function runTests(task: Task, code: string, timeoutMs = 10_000): Promise<TestResult> {
  const dir = await mkdtemp(join(tmpdir(), "peb-"));
  const total = task.cases.length;
  try {
    await writeFile(join(dir, "solution.ts"), code);
    await writeFile(join(dir, "cases.json"), JSON.stringify({ fn: task.fn, cases: task.cases }));
    await writeFile(join(dir, "harness.ts"), HARNESS);
    const proc = Bun.spawn([process.execPath, "harness.ts"], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
      env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
    });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; proc.kill(); }, timeoutMs);
    const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
    await proc.exited;
    clearTimeout(timer);
    if (timedOut) return { passed: 0, total, failures: [], error: `timed out after ${timeoutMs / 1000}s` };
    const line = out.split("\n").find((l) => l.startsWith("@@RESULT@@"));
    if (!line) return { passed: 0, total, failures: [], error: (err || out).trim().slice(0, 800) || "no output" };
    return JSON.parse(line.slice("@@RESULT@@".length)) as TestResult;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** The last fenced code block, or the whole reply if it has no fence. */
export function extractCode(reply: string): string {
  const blocks = [...reply.matchAll(/```[a-zA-Z]*\n([\s\S]*?)```/g)];
  const last = blocks[blocks.length - 1];
  return (last ? last[1]! : reply).trim() + "\n";
}

/** Lines of code: non-blank, non-comment. */
export function loc(code: string): number {
  return code.split("\n").filter((l) => {
    const t = l.trim();
    return t && !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
  }).length;
}
