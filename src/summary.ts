import { cost, type Prices } from "./client";
import type { Setup, TaskRun } from "./agents";

export type SetupSummary = {
  setup: string;
  label: string;
  attempts: number;
  solved: number;
  firstTry: number;
  medianSec: number;
  totalSec: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  cost: number;
  costPerSolved: number | null;
  avgLoc: number;
  calls: number;
  planShare: number;
  decodeTps: number | null;
  ttft: number | null;
  errors: number;
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export function summarize(setups: Setup[], runs: TaskRun[], prices: Prices): SetupSummary[] {
  return setups.map((s) => {
    const rs = runs.filter((r) => r.setup === s.id);
    const calls = rs.flatMap((r) => r.calls);
    const priced = calls.map((c) => ({ role: c.role, usd: cost(c.usage, prices[c.model]) }));
    const usd = priced.reduce((a, c) => a + c.usd, 0);
    const planUsd = priced.filter((c) => c.role === "plan").reduce((a, c) => a + c.usd, 0);
    const solved = rs.filter((r) => r.passed);
    const sum = (f: (c: (typeof calls)[number]) => number) => calls.reduce((a, c) => a + f(c), 0);
    const code = calls.filter((c) => c.role === "code");
    return {
      setup: s.id,
      label: s.label,
      attempts: rs.length,
      solved: solved.length,
      firstTry: rs.filter((r) => r.firstTry).length,
      medianSec: (median(rs.map((r) => r.wallMs)) ?? 0) / 1000,
      totalSec: rs.reduce((a, r) => a + r.wallMs, 0) / 1000,
      promptTokens: sum((c) => c.usage.prompt),
      completionTokens: sum((c) => c.usage.completion),
      reasoningTokens: sum((c) => c.usage.reasoning),
      cost: usd,
      costPerSolved: solved.length ? usd / solved.length : null,
      avgLoc: solved.length ? solved.reduce((a, r) => a + r.loc, 0) / solved.length : 0,
      calls: calls.length,
      planShare: usd ? planUsd / usd : 0,
      decodeTps: median(code.map((c) => c.usage.tps).filter((x): x is number => x != null)),
      ttft: median(code.map((c) => c.usage.ttft).filter((x): x is number => x != null)),
      errors: rs.filter((r) => r.error).length,
    };
  });
}
