// Reference solutions. Never shown to a model: the test suite runs them through
// the same harness to prove every hidden test is right.

export function parseDuration(input: string): number {
  const size: Record<string, number> = { d: 86400, h: 3600, m: 60, s: 1, ms: 0.001 };
  const rank: Record<string, number> = { d: 0, h: 1, m: 2, s: 3, ms: 4 };
  const part = /(\d+(?:\.\d+)?)(ms|d|h|m|s)/y;
  let i = 0, last = -1, total = 0, parts = 0;
  while (i < input.length) {
    if (parts > 0 && input[i] === " ") i++;
    part.lastIndex = i;
    const m = part.exec(input);
    if (!m) throw new Error(`bad duration: ${input}`);
    const unit = m[2]!;
    if (rank[unit]! <= last) throw new Error("units out of order");
    last = rank[unit]!;
    total += Number(m[1]) * size[unit]!;
    parts++;
    i = part.lastIndex;
  }
  if (!parts) throw new Error("empty duration");
  return total;
}

export function mergeIntervals(intervals: [number, number][]): [number, number][] {
  const sorted = intervals.map(([a, b]) => [a, b] as [number, number]).sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const top = out[out.length - 1];
    if (top && a <= top[1]) top[1] = Math.max(top[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function evalExpr(src: string): number {
  const tokens = src.match(/\d+(?:\.\d+)?|[-+*/()]|\S/g) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const next = () => tokens[i++];
  const expr = (): number => {
    let v = term();
    while (peek() === "+" || peek() === "-") v = next() === "+" ? v + term() : v - term();
    return v;
  };
  const term = (): number => {
    let v = unary();
    while (peek() === "*" || peek() === "/") {
      if (next() === "*") v *= unary();
      else {
        const d = unary();
        if (d === 0) throw new Error("division by zero");
        v /= d;
      }
    }
    return v;
  };
  const unary = (): number => {
    if (peek() === "-") { next(); return -unary(); }
    if (peek() === "+") { next(); return unary(); }
    return atom();
  };
  const atom = (): number => {
    const t = next();
    if (t === "(") {
      const v = expr();
      if (next() !== ")") throw new Error("expected )");
      return v;
    }
    if (t !== undefined && /^\d/.test(t)) return Number(t);
    throw new Error(`unexpected ${t}`);
  };
  const v = expr();
  if (i !== tokens.length) throw new Error("trailing input");
  return v;
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const parse = (v: string) => {
    const [core, pre] = v.split("+")[0]!.split(/-(.*)/s) as [string, string | undefined];
    return { nums: core.split(".").map(Number), pre: pre ? pre.split(".") : [] };
  };
  const sign = (n: number) => (n < 0 ? -1 : n > 0 ? 1 : 0) as -1 | 0 | 1;
  const x = parse(a), y = parse(b);
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return sign(x.nums[i]! - y.nums[i]!);
  if (!x.pre.length || !y.pre.length) return sign(y.pre.length - x.pre.length);
  for (let i = 0; i < Math.min(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]!, q = y.pre[i]!;
    if (p === q) continue;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) return sign(Number(p) - Number(q));
    if (pn) return -1;
    if (qn) return 1;
    return p < q ? -1 : 1;
  }
  return sign(x.pre.length - y.pre.length);
}

export function parseCSV(text: string): string[][] {
  if (text === "") return [];
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false, i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i++; continue; }
      field += c; i++; continue;
    }
    if (c === '"') { quoted = true; i++; continue; }
    if (c === ",") { row.push(field); field = ""; i++; continue; }
    if (c === "\r" && text[i + 1] === "\n") i++;
    if (text[i] === "\n") {
      row.push(field); rows.push(row); row = []; field = ""; i++;
      if (i === text.length) return rows;
      continue;
    }
    field += c; i++;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

export function globMatch(pattern: string, path: string): boolean {
  const segRe = (s: string) =>
    new RegExp("^" + s.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]") + "$");
  const ps = pattern.split("/"), xs = path.split("/");
  const go = (i: number, j: number): boolean => {
    if (i === ps.length) return j === xs.length;
    if (ps[i] === "**") {
      for (let k = j; k <= xs.length; k++) if (go(i + 1, k)) return true;
      return false;
    }
    return j < xs.length && segRe(ps[i]!).test(xs[j]!) && go(i + 1, j + 1);
  };
  return go(0, 0);
}

export function topoSort(deps: Record<string, string[]>): string[] {
  const nodes = new Set<string>();
  for (const [k, vs] of Object.entries(deps)) { nodes.add(k); vs.forEach((v) => nodes.add(v)); }
  const pending = new Map<string, Set<string>>();
  for (const n of nodes) pending.set(n, new Set(deps[n] ?? []));
  const out: string[] = [];
  while (pending.size) {
    const ready = [...pending].filter(([, d]) => d.size === 0).map(([n]) => n).sort();
    const n = ready[0];
    if (n === undefined) throw new Error("cycle");
    out.push(n);
    pending.delete(n);
    for (const d of pending.values()) d.delete(n);
  }
  return out;
}

export function wordWrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (word.length > width) {
      if (line) out.push(line);
      let w = word;
      while (w.length > width) { out.push(w.slice(0, width)); w = w.slice(width); }
      line = w;
    } else if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += " " + word;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out;
}

export function simulateLRU(capacity: number, ops: (["get", string] | ["put", string, number])[]): (number | null)[] {
  const m = new Map<string, number>();
  const out: (number | null)[] = [];
  for (const op of ops) {
    if (op[0] === "get") {
      const v = m.get(op[1]);
      if (v === undefined) out.push(null);
      else { m.delete(op[1]); m.set(op[1], v); out.push(v); }
    } else {
      m.delete(op[1]);
      m.set(op[1], op[2]);
      if (m.size > capacity) m.delete(m.keys().next().value!);
    }
  }
  return out;
}

export function toRoman(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 3999) throw new Error("out of range");
  const table: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let s = "";
  for (const [v, r] of table) while (n >= v) { s += r; n -= v; }
  return s;
}

export function tokenBucket(capacity: number, refillPerSec: number, timestamps: number[]): boolean[] {
  let tokens = capacity;
  let last = timestamps[0] ?? 0;
  return timestamps.map((t) => {
    tokens = Math.min(capacity, tokens + ((t - last) / 1000) * refillPerSec);
    last = t;
    if (tokens >= 1) { tokens -= 1; return true; }
    return false;
  });
}

export function flattenObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const walk = (v: unknown, path: string) => {
    if (Array.isArray(v)) {
      if (!v.length) out[path] = [];
      else v.forEach((x, i) => walk(x, `${path}[${i}]`));
    } else if (v !== null && typeof v === "object") {
      const entries = Object.entries(v);
      if (!entries.length) out[path] = {};
      else for (const [k, x] of entries) walk(x, path ? `${path}.${k}` : k);
    } else out[path] = v;
  };
  for (const [k, v] of Object.entries(obj)) walk(v, k);
  return out;
}
