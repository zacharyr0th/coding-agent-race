// Records a real run of each lane, streamed from SambaCloud with a timestamp on
// every chunk, so the site can replay it at the speed it happened.
//   SAMBANOVA_API_KEY=... bun src/record.ts --task wrap --rounds 3

import { BASE_URL, type Msg } from "./client";
import { CODER_SYSTEM, PLANNER_SYSTEM, SETUPS, type ModelSpec, type Setup } from "./agents";
import { extractCode, runTests, type TestResult } from "./runner";
import { TASKS, taskPrompt, type Task } from "./tasks";

export type ReplayEvent =
  | { t: number; type: "call"; role: "plan" | "code"; model: string; effort?: string; attempt: number }
  | { t: number; type: "think" | "text"; s: string }
  | { t: number; type: "done"; finish: string; completion: number; reasoning: number; tps: number | null; ttft: number | null }
  | { t: number; type: "test"; passed: number; total: number; error?: string };

export type Lane = { id: string; label: string; events: ReplayEvent[]; passed: boolean; ms: number; tokens: number };
export type Replay = { recorded: string; task: { id: string; fn: string; title: string; signature: string }; rounds: Lane[][] };

const CODE_TOKENS = 16384;

async function stream(
  key: string, spec: ModelSpec, messages: Msg[], maxTokens: number, t0: number, events: ReplayEvent[],
): Promise<{ text: string; completion: number }> {
  const body: Record<string, unknown> = {
    model: spec.model, messages, temperature: 0, max_tokens: maxTokens, stream: true, stream_options: { include_usage: true },
  };
  if (spec.reasoningEffort) body.reasoning_effort = spec.reasoningEffort;
  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(300_000),
  });
  if (!res.ok || !res.body) throw new Error(`${spec.model}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  const now = () => Math.round(performance.now() - t0);
  let text = "", finish = "", buf = "";
  let usage: any = {};
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      const j = JSON.parse(data);
      if (j.usage) usage = j.usage;
      const c = j.choices?.[0];
      if (!c) continue;
      if (c.finish_reason) finish = c.finish_reason;
      const think = c.delta?.reasoning ?? c.delta?.reasoning_content;
      if (think) events.push({ t: now(), type: "think", s: think });
      if (c.delta?.content) { text += c.delta.content; events.push({ t: now(), type: "text", s: c.delta.content }); }
    }
  }
  const completion = usage.completion_tokens ?? 0;
  events.push({
    t: now(), type: "done", finish, completion, reasoning: usage.completion_tokens_details?.reasoning_tokens ?? 0,
    tps: usage.completion_tokens_after_first_per_sec ?? null, ttft: usage.time_to_first_token ?? null,
  });
  return { text, completion };
}

function feedback(r: TestResult): string {
  if (r.error) return `Your code did not run: ${r.error}\nFix it and reply with the full module again.`;
  const lines = r.failures.slice(0, 4).map(
    (f) => `- ${JSON.stringify(f.args)}: expected ${JSON.stringify(f.expected)}, got ${JSON.stringify(f.got)}`,
  );
  return `Your code passed ${r.passed} of ${r.total} hidden tests. Failing inputs:\n${lines.join("\n")}\nFix it and reply with the full module again.`;
}

export async function recordLane(key: string, setup: Setup, task: Task, attempts = 3): Promise<Lane> {
  const events: ReplayEvent[] = [];
  const t0 = performance.now();
  const now = () => Math.round(performance.now() - t0);
  let tokens = 0;
  let prompt = taskPrompt(task);
  if (setup.planner) {
    const p = setup.planner;
    events.push({ t: now(), type: "call", role: "plan", model: p.model, ...(p.reasoningEffort ? { effort: p.reasoningEffort } : {}), attempt: 1 });
    const plan = await stream(key, p, [{ role: "system", content: PLANNER_SYSTEM }, { role: "user", content: prompt }], 8192, t0, events);
    tokens += plan.completion;
    prompt += `\n\nPlan:\n${plan.text.trim()}`;
  }
  const messages: Msg[] = [{ role: "system", content: CODER_SYSTEM }, { role: "user", content: prompt }];
  const e = setup.executor;
  let passed = false;
  for (let attempt = 1; attempt <= attempts && !passed; attempt++) {
    events.push({ t: now(), type: "call", role: "code", model: e.model, ...(e.reasoningEffort ? { effort: e.reasoningEffort } : {}), attempt });
    const r = await stream(key, e, messages, CODE_TOKENS, t0, events);
    tokens += r.completion;
    const code = extractCode(r.text);
    const tr: TestResult = code.trim()
      ? await runTests(task, code)
      : { passed: 0, total: task.cases.length, failures: [], error: `used all ${CODE_TOKENS} tokens before writing any code` };
    events.push({ t: now(), type: "test", passed: tr.passed, total: tr.total, ...(tr.error ? { error: tr.error } : {}) });
    passed = !tr.error && tr.passed === tr.total;
    messages.push({ role: "assistant", content: r.text || "(no reply)" }, { role: "user", content: feedback(tr) });
  }
  return { id: setup.id, label: setup.label, events, passed, ms: now(), tokens };
}

if (import.meta.main) {
  const key = process.env.SAMBANOVA_API_KEY;
  if (!key) throw new Error("Set SAMBANOVA_API_KEY");
  const arg = (name: string, def: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] ?? def : def;
  };
  const task = TASKS.find((t) => t.id === arg("task", "wrap"));
  if (!task) throw new Error("unknown task");
  const ids = arg("lanes", "oss-medium,oss-solo,glm-plan-flash").split(",");
  const setups = ids.map((id) => {
    const s = SETUPS.find((x) => x.id === id);
    if (!s) throw new Error(`unknown setup ${id}`);
    return s;
  });
  // One lane at a time, so no lane's timing includes waiting on another's
  // stream. The page plays a round's lanes side by side from a shared start.
  const rounds: Lane[][] = [];
  for (let r = 0; r < Number(arg("rounds", "3")); r++) {
    const lanes: Lane[] = [];
    for (const s of setups) lanes.push(await recordLane(key, s, task));
    rounds.push(lanes);
    console.log(`round ${r + 1}`);
    for (const l of lanes) console.log(`  ${l.label.padEnd(32)} ${l.passed ? "PASS" : "FAIL"} ${(l.ms / 1000).toFixed(1)}s ${l.tokens} tokens`);
  }
  const replay: Replay = {
    recorded: new Date().toISOString(),
    task: { id: task.id, title: task.spec, fn: task.fn, signature: task.signature },
    rounds,
  };
  const out = arg("out", "docs/replay.json");
  await Bun.write(out, JSON.stringify(replay));
  console.log(`wrote ${out}`);
}
