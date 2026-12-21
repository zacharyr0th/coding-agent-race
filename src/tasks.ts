// Twelve small coding tasks with hidden edge-case tests. Each is the kind of
// function an agent writes inside a bigger change: easy to start, easy to get
// subtly wrong. The model sees the spec, signature and examples; the tests stay hidden.

export type Case = { args: unknown[]; expect?: unknown; throws?: true };

export type Task = {
  id: string;
  fn: string;
  signature: string;
  spec: string;
  examples: string[];
  cases: Case[];
};

const ok = (args: unknown[], expect: unknown): Case => ({ args, expect });
const bad = (...args: unknown[]): Case => ({ args, throws: true });

export const TASKS: Task[] = [
  {
    id: "duration",
    fn: "parseDuration",
    signature: "export function parseDuration(input: string): number",
    spec: `Parse a duration string into seconds. A duration is one or more parts, each a number followed by a unit: d (86400), h (3600), m (60), s (1), ms (0.001). Numbers are digits with an optional decimal part ("1.5"). Parts may be separated by single spaces. Units must appear in descending size order and at most once. Throw an Error for anything else, including an empty string, a bare number, a negative number or an unknown unit.`,
    examples: [`parseDuration("1h30m") === 5400`, `parseDuration("250ms") === 0.25`, `parseDuration("30m1h") throws`],
    cases: [
      ok(["90s"], 90), ok(["1h30m"], 5400), ok(["2d4h"], 187200), ok(["1.5h"], 5400),
      ok(["1h 30m 15s"], 5415), ok(["250ms"], 0.25), ok(["1m30s500ms"], 90.5),
      bad(""), bad("10"), bad("5x"), bad("30m1h"), bad("1h1h"), bad("h"), bad("-5s"), bad("1.h"),
    ],
  },
  {
    id: "intervals",
    fn: "mergeIntervals",
    signature: "export function mergeIntervals(intervals: [number, number][]): [number, number][]",
    spec: `Merge overlapping or touching closed intervals. Input is unsorted; each interval has start <= end. Return the merged intervals sorted by start. Do not mutate the input.`,
    examples: [`mergeIntervals([[1,3],[2,6],[8,10]]) -> [[1,6],[8,10]]`, `mergeIntervals([[1,4],[4,5]]) -> [[1,5]]`],
    cases: [
      ok([[]], []), ok([[[1, 3], [2, 6], [8, 10], [15, 18]]], [[1, 6], [8, 10], [15, 18]]),
      ok([[[1, 4], [4, 5]]], [[1, 5]]), ok([[[5, 6], [1, 2]]], [[1, 2], [5, 6]]),
      ok([[[1, 10], [2, 3], [4, 5]]], [[1, 10]]), ok([[[-3, -1], [-2, 0]]], [[-3, 0]]),
      ok([[[1, 1], [1, 1]]], [[1, 1]]),
    ],
  },
  {
    id: "expr",
    fn: "evalExpr",
    signature: "export function evalExpr(src: string): number",
    spec: `Evaluate an arithmetic expression with numbers (optional decimal part), + - * /, parentheses and unary minus or plus. Usual precedence, left associative, any whitespace between tokens. Do not use eval or Function. Throw an Error on malformed input or division by zero.`,
    examples: [`evalExpr("1 + 2 * 3") === 7`, `evalExpr("-(2 + 3)") === -5`, `evalExpr("1 / 0") throws`],
    cases: [
      ok(["1 + 2 * 3"], 7), ok(["(1 + 2) * 3"], 9), ok(["10 / 4"], 2.5), ok(["8 - 3 - 2"], 3),
      ok(["2 * -3"], -6), ok(["-(2 + 3)"], -5), ok(["--4"], 4), ok(["1.5 * 4"], 6),
      ok(["100 / 10 / 5"], 2), ok(["  7  "], 7), ok(["3 - -3"], 6),
      bad("1 +"), bad("(1 + 2"), bad("1 / 0"), bad("2 3"), bad(""),
    ],
  },
  {
    id: "semver",
    fn: "compareSemver",
    signature: "export function compareSemver(a: string, b: string): -1 | 0 | 1",
    spec: `Compare two valid SemVer 2.0.0 versions by precedence. Return -1 if a < b, 0 if equal, 1 if a > b. Follow the spec exactly: major.minor.patch compare numerically; a version with a pre-release is lower than the same version without one; pre-release identifiers compare left to right, numeric ones numerically, alphanumeric ones in ASCII order, numeric lower than alphanumeric, and a shorter list is lower if all earlier identifiers are equal. Build metadata (after +) is ignored.`,
    examples: [`compareSemver("1.10.0", "1.9.0") === 1`, `compareSemver("1.0.0-alpha", "1.0.0") === -1`],
    cases: [
      ok(["1.0.0", "1.0.0"], 0), ok(["1.0.0", "2.0.0"], -1), ok(["1.10.0", "1.9.0"], 1),
      ok(["1.0.0-alpha", "1.0.0"], -1), ok(["1.0.0-alpha", "1.0.0-alpha.1"], -1),
      ok(["1.0.0-alpha.1", "1.0.0-alpha.beta"], -1), ok(["1.0.0-beta.2", "1.0.0-beta.11"], -1),
      ok(["1.0.0-rc.1", "1.0.0-beta.11"], 1), ok(["1.0.0+build.5", "1.0.0+build.9"], 0),
      ok(["2.0.0-alpha", "1.9.9"], 1), ok(["1.0.0-1", "1.0.0-alpha"], -1),
    ],
  },
  {
    id: "csv",
    fn: "parseCSV",
    signature: "export function parseCSV(text: string): string[][]",
    spec: `Parse CSV text (RFC 4180). Fields are separated by commas and records by \\n or \\r\\n. A quoted field may contain commas, newlines and doubled quotes ("" means one "). One trailing newline at the end of the text does not add a record. Empty text returns [].`,
    examples: [`parseCSV('a,"b,c"\\n1,2') -> [["a","b,c"],["1","2"]]`, `parseCSV('"say ""hi"""') -> [['say "hi"']]`],
    cases: [
      ok(["a,b,c\n1,2,3"], [["a", "b", "c"], ["1", "2", "3"]]), ok(['a,"b,c",d'], [["a", "b,c", "d"]]),
      ok(['"say ""hi""",x'], [['say "hi"', "x"]]), ok(['a,"line1\nline2"\nz,w\n'], [["a", "line1\nline2"], ["z", "w"]]),
      ok(["a,b\r\nc,d\r\n"], [["a", "b"], ["c", "d"]]), ok([""], []), ok(["a,,c\n,,"], [["a", "", "c"], ["", "", ""]]),
      ok(['""'], [[""]]),
    ],
  },
  {
    id: "glob",
    fn: "globMatch",
    signature: "export function globMatch(pattern: string, path: string): boolean",
    spec: `Match a '/'-separated relative path against a glob. '?' matches one character other than '/'. '*' matches zero or more characters other than '/'. A segment that is exactly '**' matches zero or more whole segments. Every other character, including '.', is literal. The whole path must match.`,
    examples: [`globMatch("src/**/*.ts", "src/a.ts") === true`, `globMatch("*.ts", "src/index.ts") === false`],
    cases: [
      ok(["*.ts", "index.ts"], true), ok(["*.ts", "src/index.ts"], false), ok(["src/*.ts", "src/a.ts"], true),
      ok(["src/**/*.ts", "src/a.ts"], true), ok(["src/**/*.ts", "src/x/y/a.ts"], true), ok(["**", "a/b/c"], true),
      ok(["**/test", "test"], true), ok(["a/?.js", "a/b.js"], true), ok(["a/?.js", "a/bc.js"], false),
      ok(["a/*/c", "a/b/x/c"], false), ok(["a.b", "axb"], false), ok(["**/*.md", "docs/x.md"], true),
    ],
  },
  {
    id: "toposort",
    fn: "topoSort",
    signature: "export function topoSort(deps: Record<string, string[]>): string[]",
    spec: `deps maps a node to the nodes it depends on. The nodes are every key plus every node named in a list. Return every node once, each after all of its dependencies. When several nodes are ready, take the alphabetically smallest first. Throw an Error if there is a cycle.`,
    examples: [`topoSort({ c: ["a", "b"], b: ["a"] }) -> ["a", "b", "c"]`, `topoSort({ a: ["b"], b: ["a"] }) throws`],
    cases: [
      ok([{}], []), ok([{ a: [] }], ["a"]), ok([{ b: ["a"] }], ["a", "b"]),
      ok([{ c: ["a", "b"], b: ["a"] }], ["a", "b", "c"]), ok([{ x: [], a: [] }], ["a", "x"]),
      ok([{ d: ["b", "c"], b: ["a"], c: ["a"] }], ["a", "b", "c", "d"]), ok([{ z: ["y"], b: [] }], ["b", "y", "z"]),
      bad({ a: ["b"], b: ["a"] }), bad({ a: ["a"] }),
    ],
  },
  {
    id: "wrap",
    fn: "wordWrap",
    signature: "export function wordWrap(text: string, width: number): string[]",
    spec: `Wrap text into lines of at most width characters. Words are separated by any whitespace; lines join words with single spaces. Fill each line greedily. A word longer than width starts on a new line (if the current line has words) and is cut into width-sized pieces; its last piece may be followed by more words on the same line. Text with no words returns [].`,
    examples: [`wordWrap("the quick brown fox", 10) -> ["the quick", "brown fox"]`, `wordWrap("abcdefghij", 4) -> ["abcd", "efgh", "ij"]`],
    cases: [
      ok(["the quick brown fox", 10], ["the quick", "brown fox"]), ok(["a b c", 1], ["a", "b", "c"]),
      ok(["  hello   world ", 20], ["hello world"]), ok(["", 5], []), ok(["abcdefghij", 4], ["abcd", "efgh", "ij"]),
      ok(["hi abcdefgh xy", 4], ["hi", "abcd", "efgh", "xy"]), ok(["ab abcdefg c", 5], ["ab", "abcde", "fg c"]),
      ok(["exactly ten", 11], ["exactly ten"]),
    ],
  },
  {
    id: "lru",
    fn: "simulateLRU",
    signature: `export function simulateLRU(capacity: number, ops: (["get", string] | ["put", string, number])[]): (number | null)[]`,
    spec: `Simulate an LRU cache of the given capacity (at least 1). "get" returns the value or null and marks the key most recently used. "put" inserts or updates the value and marks the key most recently used; if the cache is then over capacity, evict the least recently used key. Return the results of the gets, in order.`,
    examples: [`simulateLRU(1, [["put","x",1],["put","y",2],["get","x"],["get","y"]]) -> [null, 2]`],
    cases: [
      ok([2, [["put", "a", 1], ["put", "b", 2], ["get", "a"], ["put", "c", 3], ["get", "b"], ["get", "c"], ["put", "a", 9], ["put", "d", 4], ["get", "c"], ["get", "a"], ["get", "d"]]], [1, null, 3, null, 9, 4]),
      ok([1, [["put", "x", 1], ["put", "y", 2], ["get", "x"], ["get", "y"]]], [null, 2]),
      ok([2, [["put", "a", 1], ["put", "a", 2], ["put", "b", 3], ["get", "a"], ["put", "c", 4], ["get", "b"], ["get", "a"]]], [2, null, 2]),
    ],
  },
  {
    id: "roman",
    fn: "toRoman",
    signature: "export function toRoman(n: number): string",
    spec: `Convert an integer from 1 to 3999 to standard Roman numerals (subtractive forms IV, IX, XL, XC, CD, CM). Throw an Error for anything else, including non-integers.`,
    examples: [`toRoman(1994) === "MCMXCIV"`, `toRoman(0) throws`],
    cases: [
      ok([1], "I"), ok([4], "IV"), ok([9], "IX"), ok([14], "XIV"), ok([40], "XL"), ok([90], "XC"), ok([400], "CD"),
      ok([1994], "MCMXCIV"), ok([2024], "MMXXIV"), ok([3999], "MMMCMXCIX"), bad(0), bad(4000), bad(2.5),
    ],
  },
  {
    id: "bucket",
    fn: "tokenBucket",
    signature: "export function tokenBucket(capacity: number, refillPerSec: number, timestamps: number[]): boolean[]",
    spec: `Simulate a token-bucket rate limiter. timestamps are request times in milliseconds, non-decreasing. The bucket holds capacity tokens at the first request and refills continuously at refillPerSec tokens per second, never above capacity. A request is allowed if at least one token is available, and then uses one token; a rejected request uses none. Return whether each request was allowed.`,
    examples: [`tokenBucket(2, 1, [0, 0, 0, 1000]) -> [true, true, false, true]`],
    cases: [
      ok([2, 1, [0, 0, 0]], [true, true, false]), ok([2, 1, [0, 0, 0, 1000]], [true, true, false, true]),
      ok([1, 2, [0, 250, 500, 500]], [true, false, true, false]),
      ok([3, 0.5, [0, 0, 0, 0, 1000, 2000]], [true, true, true, false, false, true]), ok([5, 1, []], []),
    ],
  },
  {
    id: "flatten",
    fn: "flattenObject",
    signature: "export function flattenObject(obj: Record<string, unknown>): Record<string, unknown>",
    spec: `Flatten nested plain objects and arrays into one level. Object keys join with "."; array items add "[i]" (for example "a.b[0].c"). Primitives and null are leaves. An empty object or empty array is kept as a leaf value ({} or []).`,
    examples: [`flattenObject({ a: [1, { b: 2 }] }) -> { "a[0]": 1, "a[1].b": 2 }`],
    cases: [
      ok([{ a: 1 }], { a: 1 }), ok([{ a: { b: { c: 2 } } }], { "a.b.c": 2 }), ok([{ a: [1, { b: 2 }] }], { "a[0]": 1, "a[1].b": 2 }),
      ok([{ a: {}, b: [] }], { a: {}, b: [] }), ok([{ x: null, y: { z: [[1]] } }], { x: null, "y.z[0][0]": 1 }), ok([{}], {}),
    ],
  },
];

export function taskPrompt(t: Task): string {
  return [
    `Task: implement \`${t.fn}\` in TypeScript.`,
    "",
    t.spec,
    "",
    "Signature:",
    t.signature,
    "",
    "Examples:",
    ...t.examples.map((e) => `- ${e}`),
  ].join("\n");
}
