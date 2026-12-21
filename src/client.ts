// A minimal SambaCloud client: OpenAI-compatible chat completions, with the
// speed fields SambaCloud adds to usage (time to first token, decode tokens/s).

export type Msg = { role: "system" | "user" | "assistant"; content: string };
export type ChatOpts = { maxTokens?: number; reasoningEffort?: string };

export type Usage = {
  prompt: number;
  cached: number;
  completion: number;
  reasoning: number;
  /** Server-side seconds to first token. */
  ttft: number | null;
  /** Server-side decode speed, tokens per second after the first. */
  tps: number | null;
};

export type Reply = { text: string; usage: Usage; wallMs: number; finish?: string };
export type Chat = (model: string, messages: Msg[], opts?: ChatOpts) => Promise<Reply>;

export type Price = { input: number; output: number; cachedInput: number };
export type Prices = Record<string, Price>;

export const BASE_URL = "https://api.sambanova.ai/v1";
const RETRY = new Set([408, 429, 500, 502, 503, 504]);

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function sambaCloud(apiKey: string, base = BASE_URL): Chat {
  return async (model, messages, opts = {}) => {
    const body: Record<string, unknown> = { model, messages, temperature: 0, max_tokens: opts.maxTokens ?? 8192 };
    if (opts.reasoningEffort) body.reasoning_effort = opts.reasoningEffort;
    for (let attempt = 0; ; attempt++) {
      const started = performance.now();
      let res: Response;
      try {
        res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(300_000),
        });
      } catch (e) {
        if (attempt < 5) { await Bun.sleep(1000 * 2 ** attempt); continue; }
        throw e;
      }
      if (res.ok) {
        const j = (await res.json()) as any;
        const u = j.usage ?? {};
        return {
          text: j.choices?.[0]?.message?.content ?? "",
          finish: j.choices?.[0]?.finish_reason ?? "",
          wallMs: performance.now() - started,
          usage: {
            prompt: u.prompt_tokens ?? 0,
            cached: u.prompt_tokens_details?.cached_tokens ?? 0,
            completion: u.completion_tokens ?? 0,
            reasoning: u.completion_tokens_details?.reasoning_tokens ?? 0,
            ttft: u.time_to_first_token ?? null,
            tps: u.completion_tokens_after_first_per_sec ?? null,
          },
        };
      }
      const text = (await res.text()).slice(0, 300);
      if (res.status === 402) throw new ApiError(402, `SambaCloud says payment required (402): add credits. ${text}`);
      if (RETRY.has(res.status) && attempt < 5) {
        const wait = Number(res.headers.get("retry-after")) * 1000 || 1000 * 2 ** attempt;
        await Bun.sleep(Math.min(wait, 30_000));
        continue;
      }
      throw new ApiError(res.status, `${model}: HTTP ${res.status} ${text}`);
    }
  };
}

/** Live per-token prices from the public model list. */
export async function fetchPrices(base = BASE_URL): Promise<Prices> {
  const res = await fetch(`${base}/models`);
  if (!res.ok) throw new Error(`model list: HTTP ${res.status}`);
  const j = (await res.json()) as { data: { id: string; pricing?: Record<string, string> }[] };
  const out: Prices = {};
  for (const m of j.data) {
    const p = m.pricing ?? {};
    const input = Number(p.prompt ?? 0);
    out[m.id] = { input, output: Number(p.completion ?? 0), cachedInput: Number(p.input_cache_read ?? input) };
  }
  return out;
}

export function cost(u: Usage, p: Price | undefined): number {
  if (!p) return 0;
  return (u.prompt - u.cached) * p.input + u.cached * p.cachedInput + u.completion * p.output;
}
