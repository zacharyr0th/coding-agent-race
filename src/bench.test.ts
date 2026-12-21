import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { SETUPS, runTask } from "./agents";
import { cost, type Chat } from "./client";
import { extractCode, loc, runTests } from "./runner";
import { summarize } from "./summary";
import { TASKS, type Task } from "./tasks";

const reference = `export * from ${JSON.stringify(join(import.meta.dir, "../tasks/reference.ts"))};\n`;

describe("hidden tests", () => {
  for (const task of TASKS) {
    test(`reference solution passes ${task.id}`, async () => {
      const r = await runTests(task, reference);
      expect(r.failures).toEqual([]);
      expect(r.error).toBeUndefined();
      expect(r.passed).toBe(task.cases.length);
    });
  }

  test("task ids and function names are unique", () => {
    expect(new Set(TASKS.map((t) => t.id)).size).toBe(TASKS.length);
    expect(new Set(TASKS.map((t) => t.fn)).size).toBe(TASKS.length);
  });
});

describe("runner", () => {
  const roman = TASKS.find((t) => t.id === "roman")!;

  test("reports failing cases", async () => {
    const r = await runTests(roman, `export function toRoman(n: number) { return "I".repeat(n); }`);
    expect(r.passed).toBe(1);
    expect(r.failures.length).toBe(roman.cases.length - 1);
  });

  test("reports code that does not compile", async () => {
    const r = await runTests(roman, "export function toRoman(n: number) { return ");
    expect(r.passed).toBe(0);
    expect(r.error).toBeTruthy();
  });

  test("reports a missing export", async () => {
    const r = await runTests(roman, "export const nope = 1;");
    expect(r.error).toContain("no exported function");
  });

  test("kills code that never returns", async () => {
    const r = await runTests(roman, "export function toRoman() { while (true) {} }", 1000);
    expect(r.error).toContain("timed out");
  });

  test("generated code cannot read the API key", async () => {
    process.env.SAMBANOVA_API_KEY = "secret-for-test";
    const probe: Task = { id: "env", fn: "k", signature: "", spec: "", examples: [], cases: [{ args: [], expect: "none" }] };
    const r = await runTests(probe, `export const k = () => process.env.SAMBANOVA_API_KEY ?? "none";`);
    expect(r.passed).toBe(1);
  });

  test("extractCode takes the last fenced block", () => {
    expect(extractCode("plan\n```ts\nconst a = 1;\n```\nfix:\n```typescript\nconst b = 2;\n```")).toBe("const b = 2;\n");
    expect(extractCode("export const x = 1;")).toBe("export const x = 1;\n");
  });

  test("loc skips blanks and comments", () => {
    expect(loc("// a\n\nconst x = 1;\n/* b */\n * c\nreturn x;\n")).toBe(2);
  });
});

describe("agents", () => {
  const task = TASKS.find((t) => t.id === "roman")!;
  const wrong = "```ts\nexport function toRoman(n: number) { return String(n); }\n```";
  const right = "```ts\n" + `export * from ${JSON.stringify(join(import.meta.dir, "../tasks/reference.ts"))};` + "\n```";
  const usage = { prompt: 100, cached: 0, completion: 50, reasoning: 0, ttft: 0.1, tps: 500 };

  test("split: plans once, executor fixes from failures", async () => {
    const seen: string[] = [];
    let codeCalls = 0;
    const chat: Chat = async (model, messages) => {
      seen.push(model);
      if (messages[0]!.content.startsWith("You plan")) return { text: "Use a value table. Edge: 0, 4000, 2.5 throw.", usage, wallMs: 5 };
      codeCalls++;
      if (codeCalls === 2) expect(messages.at(-1)!.content).toContain("hidden tests");
      return { text: codeCalls === 1 ? wrong : right, usage, wallMs: 5 };
    };
    const r = await runTask(chat, SETUPS.find((s) => s.id === "glm-plan-flash")!, task);
    expect(r.passed).toBe(true);
    expect(r.firstTry).toBe(false);
    expect(r.attempts).toBe(2);
    expect(seen).toEqual(["GLM-5.3", "MiniMax-M3.1-Flash", "MiniMax-M3.1-Flash"]);
    expect(r.calls.map((c) => c.role)).toEqual(["plan", "code", "code"]);
    expect(r.plan).toContain("value table");
  });

  test("solo gives up after the allowed tries", async () => {
    const chat: Chat = async () => ({ text: wrong, usage, wallMs: 5 });
    const r = await runTask(chat, SETUPS.find((s) => s.id === "flash-solo")!, task, { attempts: 2 });
    expect(r.passed).toBe(false);
    expect(r.attempts).toBe(2);
    expect(r.calls.length).toBe(2);
  });

  test("an API error is recorded, not thrown", async () => {
    const chat: Chat = async () => { throw new Error("HTTP 402"); };
    const r = await runTask(chat, SETUPS[0]!, task);
    expect(r.error).toContain("402");
    expect(r.passed).toBe(false);
  });
});

describe("cost", () => {
  test("cached input is billed at the cache price", () => {
    const u = { prompt: 1000, cached: 400, completion: 100, reasoning: 0, ttft: null, tps: null };
    expect(cost(u, { input: 1e-6, output: 2e-6, cachedInput: 1e-7 })).toBeCloseTo(600e-6 + 40e-6 + 200e-6, 12);
  });

  test("summary adds up calls and splits planner share", () => {
    const usage = { prompt: 1000, cached: 0, completion: 1000, reasoning: 0, ttft: 0.2, tps: 400 };
    const base = { task: "roman", run: 0, attempts: 1, loc: 10, code: "", tests: { passed: 1, total: 1, failures: [] } };
    const s = summarize(SETUPS.filter((x) => x.id === "glm-plan-flash"), [
      { ...base, setup: "glm-plan-flash", passed: true, firstTry: true, wallMs: 2000, calls: [
        { role: "plan", model: "A", usage, wallMs: 1 }, { role: "code", model: "B", usage, wallMs: 1 }] },
      { ...base, setup: "glm-plan-flash", passed: false, firstTry: false, wallMs: 4000, calls: [
        { role: "code", model: "B", usage, wallMs: 1 }] },
    ], { A: { input: 3e-6, output: 3e-6, cachedInput: 3e-6 }, B: { input: 1e-6, output: 1e-6, cachedInput: 1e-6 } })[0]!;
    expect(s.solved).toBe(1);
    expect(s.cost).toBeCloseTo(0.006 + 0.002 + 0.002, 9);
    expect(s.costPerSolved).toBeCloseTo(0.01, 9);
    expect(s.planShare).toBeCloseTo(0.6, 9);
    expect(s.medianSec).toBe(3);
    expect(s.calls).toBe(3);
  });
});
