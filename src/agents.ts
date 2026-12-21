// Two ways to solve a task.
// Solo: one model writes the code and fixes it from test failures.
// Split: a planner writes a short plan once; a fast executor writes the code
// and does every fix. The planner never sees the failures: that is the bet,
// that thinking once up front is cheaper than thinking on every retry.

import type { Chat, Msg, Usage } from "./client";
import { extractCode, loc, runTests, type TestResult } from "./runner";
import { taskPrompt, type Task } from "./tasks";

export type ModelSpec = { model: string; reasoningEffort?: string };
export type Setup = { id: string; label: string; planner?: ModelSpec; executor: ModelSpec };

export const SETUPS: Setup[] = [
  { id: "glm-solo", label: "GLM-5.3", executor: { model: "GLM-5.3", reasoningEffort: "high" } },
  { id: "oss-solo", label: "gpt-oss-120b, reasoning high", executor: { model: "gpt-oss-120b", reasoningEffort: "high" } },
  { id: "oss-medium", label: "gpt-oss-120b, reasoning medium", executor: { model: "gpt-oss-120b", reasoningEffort: "medium" } },
  { id: "flash-solo", label: "M3.1-Flash", executor: { model: "MiniMax-M3.1-Flash" } },
  {
    id: "glm-plan-flash",
    label: "GLM-5.3 plans, Flash codes",
    planner: { model: "GLM-5.3", reasoningEffort: "high" },
    executor: { model: "MiniMax-M3.1-Flash" },
  },
  {
    id: "gemma-plan-flash",
    label: "gemma-4 plans, Flash codes",
    planner: { model: "gemma-4-31B-it" },
    executor: { model: "MiniMax-M3.1-Flash" },
  },
];

export const CODER_SYSTEM = `You are a coding agent. Write TypeScript for Bun.
Reply with exactly one \`\`\`ts code block holding the complete module, which exports the requested function.
No imports, no tests, no explanation outside the block.`;

export const PLANNER_SYSTEM = `You plan for a fast coding model that will write the code.
Read the task and reply with a short plan: the approach in one or two lines, then every edge case the hidden tests will likely check, as terse bullets.
At most 150 words. No code.`;

const CODE_TOKENS = Number(process.env.CODE_TOKENS ?? 16384);

export type Call = { role: "plan" | "code"; model: string; usage: Usage; wallMs: number };

export type TaskRun = {
  task: string;
  setup: string;
  run: number;
  passed: boolean;
  firstTry: boolean;
  attempts: number;
  wallMs: number;
  loc: number;
  calls: Call[];
  plan?: string;
  code: string;
  tests: TestResult;
  error?: string;
};

function feedback(r: TestResult): string {
  if (r.error) return `Your code did not run: ${r.error}\nFix it and reply with the full module again.`;
  const lines = r.failures.slice(0, 4).map(
    (f) => `- ${JSON.stringify(f.args)}: expected ${JSON.stringify(f.expected)}, got ${JSON.stringify(f.got)}`,
  );
  return `Your code passed ${r.passed} of ${r.total} hidden tests. Failing inputs:\n${lines.join("\n")}\nFix it and reply with the full module again.`;
}

export async function runTask(chat: Chat, setup: Setup, task: Task, opts: { attempts?: number; run?: number } = {}): Promise<TaskRun> {
  const maxAttempts = opts.attempts ?? 3;
  const started = performance.now();
  const calls: Call[] = [];
  const out: TaskRun = {
    task: task.id, setup: setup.id, run: opts.run ?? 0, passed: false, firstTry: false, attempts: 0,
    wallMs: 0, loc: 0, calls, code: "", tests: { passed: 0, total: task.cases.length, failures: [] },
  };
  const ask = async (role: Call["role"], spec: ModelSpec, messages: Msg[], maxTokens: number) => {
    const opt = spec.reasoningEffort ? { maxTokens, reasoningEffort: spec.reasoningEffort } : { maxTokens };
    const r = await chat(spec.model, messages, opt);
    calls.push({ role, model: spec.model, usage: r.usage, wallMs: r.wallMs });
    return r;
  };
  try {
    let prompt = taskPrompt(task);
    if (setup.planner) {
      out.plan = (await ask("plan", setup.planner, [
        { role: "system", content: PLANNER_SYSTEM },
        { role: "user", content: prompt },
      ], 8192)).text.trim();
      prompt += `\n\nPlan:\n${out.plan}`;
    }
    const messages: Msg[] = [{ role: "system", content: CODER_SYSTEM }, { role: "user", content: prompt }];
    for (let a = 1; a <= maxAttempts; a++) {
      const reply = await ask("code", setup.executor, messages, CODE_TOKENS);
      out.code = extractCode(reply.text);
      out.tests = out.code.trim()
        ? await runTests(task, out.code)
        : {
            passed: 0, total: task.cases.length, failures: [],
            error: reply.finish === "length" ? `used all ${CODE_TOKENS} tokens before writing any code` : "the reply had no code",
          };
      out.attempts = a;
      if (!out.tests.error && out.tests.passed === out.tests.total) {
        out.passed = true;
        out.firstTry = a === 1;
        break;
      }
      messages.push({ role: "assistant", content: "```ts\n" + out.code + "```" }, { role: "user", content: feedback(out.tests) });
    }
  } catch (e) {
    out.error = String((e as Error).message ?? e);
  }
  out.loc = loc(out.code);
  out.wallMs = performance.now() - started;
  return out;
}
