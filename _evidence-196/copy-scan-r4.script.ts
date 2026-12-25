// #196 R4 lexical copy scan (design evidence only; changes no file under prototype/). R4 version of copy-scan.script.ts;
// the R3 script and its outputs are kept unchanged.
// Run from prototype/ as:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-196/copy-scan-r4.script.ts scan <srcDir> <allowlist.json>
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-196/copy-scan-r4.script.ts fixtures <fixtureDir> <allowlist.json>
// It prints one JSON document to stdout and reads files only.
//
// WHAT IT IS: a LEXICAL HEURISTIC. Comments and string/template contents are blanked first (newlines kept).
// It has NO type information and NO data-flow analysis. It cannot know that a variable "is an EventLog" unless the
// name is eventLog/decisionLog, the variable carries an explicit EventLog/DecisionLog/EventRecord[] annotation, or
// it was bound directly from such a name in the same named function. It does NOT see every way to copy an array:
// the fixtures mark known misses as @expect-miss so the limit is shown, not hidden.
//
// Changes from R3 (Reviewer R-196-R3):
//   R3-1  loops bounded by a cached length (const n = eventLog.length; for (...; i < n; ...)), any element read
//         log[...] inside a loop body (for/while/do and the callback of forEach/map/filter/reduce/...),
//         x.method.call/apply/bind on any receiver (tmp.push.apply(tmp, eventLog), Function.prototype.apply.call),
//         for...in, Object.entries/keys/getOwnPropertyNames/fromEntries and Reflect.ownKeys.
//   R3-3  an outsideRunOnly function is judged against the TRANSITIVE closure of perTickFunctions over a name-based
//         call graph (scan: all scanned files together; fixtures: each file alone).
//   R3-5  allowlist entries carry an occurrence count n (and, for logs.ts, whether the site must be inside a loop).
//         Occurrences beyond n FAIL; a site on the wrong side of a loop FAILs.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, basename } from "node:path";

type Finding = { file: string; line: number; fn: string; rule: string; receiver: string; key: string; inLoop: boolean; pos: number; verdict: string; reason?: string; via?: string };
type Range = { name: string; start: number; end: number };
type Body = { start: number; end: number };

const COPY_METHODS = ["concat", "slice", "splice", "toSpliced", "toSorted", "toReversed", "with", "map", "filter",
  "flatMap", "flat", "reduce", "reduceRight", "forEach", "push", "unshift", "copyWithin", "fill", "sort", "reverse"];
const CALLBACK_METHODS = ["forEach", "map", "filter", "flatMap", "reduce", "reduceRight", "some", "every", "find",
  "findIndex", "findLast", "findLastIndex"];
const LOG_NAMES = ["eventLog", "decisionLog"];
const LOG_TYPES = /(?:readonly\s+)?(?:\b(?:EventLog|DecisionLog)\b|\b(?:EventRecord|DecisionRecord)\s*\[\s*\]|\b(?:ReadonlyArray|Array)\s*<\s*(?:EventRecord|DecisionRecord)\s*>)/;
const KEYWORDS = new Set(["if", "for", "while", "switch", "return", "function", "catch", "typeof", "do", "else", "new", "await", "void", "delete", "in", "of", "case", "throw", "yield"]);

function mask(src: string): string {
  const out = src.split("");
  let i = 0;
  const blank = (a: number, b: number) => { for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = " "; };
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "/") { const e = src.indexOf("\n", i); const end = e < 0 ? src.length : e; blank(i, end); i = end; continue; }
    if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); const end = e < 0 ? src.length : e + 2; blank(i, end); i = end; continue; }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) { if (src[j] === "\\") j++; j++; }
      blank(i + 1, j); i = j + 1; continue;
    }
    i++;
  }
  return out.join("");
}

function lineOf(text: string, pos: number): number { let n = 1; for (let i = 0; i < pos; i++) if (text.charCodeAt(i) === 10) n++; return n; }
function matchBrace(t: string, open: number): number {
  let depth = 0;
  for (let i = open; i < t.length; i++) { if (t[i] === "{") depth++; else if (t[i] === "}") { depth--; if (depth === 0) return i; } }
  return t.length;
}
function matchParen(t: string, open: number): number {
  let depth = 0;
  for (let i = open; i < t.length; i++) { if (t[i] === "(") depth++; else if (t[i] === ")") { depth--; if (depth === 0) return i; } }
  return t.length;
}

function functionRanges(t: string): Range[] {
  const out: Range[] = [];
  const decl = /\bfunction\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = decl.exec(t))) {
    const close = matchParen(t, m.index + m[0].length - 1);
    let k = close + 1;
    while (/\s/.test(t[k] ?? "")) k++;
    if (t[k] === ":") { k++; while (/\s/.test(t[k] ?? "")) k++; if (t[k] === "{") k = matchBrace(t, k) + 1; }
    const body = t.indexOf("{", k);
    if (body < 0) continue;
    out.push({ name: m[1], start: m.index, end: matchBrace(t, body) });
  }
  const arrow = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?\(/g;
  while ((m = arrow.exec(t))) {
    const close = matchParen(t, m.index + m[0].length - 1);
    const rest = t.slice(close + 1, close + 200);
    const a = rest.match(/^\s*(?::[^=]*)?=>\s*/);
    if (!a) continue;
    const bodyStart = close + 1 + a[0].length;
    const end = t[bodyStart] === "{" ? matchBrace(t, bodyStart) : t.indexOf(";", bodyStart);
    out.push({ name: m[1], start: m.index, end: end < 0 ? t.length : end });
  }
  return out;
}
// Outermost named function (same rule as R3, so allowlist keys keep their meaning).
function enclosing(ranges: Range[], pos: number): string {
  let best: Range | null = null;
  for (const r of ranges) if (r.start <= pos && pos <= r.end && (best === null || r.end - r.start > best.end - best.start)) best = r;
  return best ? best.name : "<module>";
}

// R3-1/R3-5: loop bodies (for/while/do, and callbacks of iterating methods). A single-statement body ends at the next ";".
function loopHeadersAndBodies(t: string): { headers: { pos: number; text: string }[]; bodies: Body[] } {
  const headers: { pos: number; text: string }[] = [];
  const bodies: Body[] = [];
  let m: RegExpExecArray | null;
  const re = /\b(for|while)\s*\(/g;
  while ((m = re.exec(t))) {
    const open = m.index + m[0].length - 1;
    const close = matchParen(t, open);
    headers.push({ pos: m.index, text: t.slice(open + 1, close) });
    let k = close + 1;
    while (/\s/.test(t[k] ?? "")) k++;
    if (t[k] === "{") bodies.push({ start: k, end: matchBrace(t, k) });
    else if (t[k] !== ";") { const e = t.indexOf(";", k); bodies.push({ start: k, end: e < 0 ? t.length : e }); }
  }
  const d = /\bdo\s*\{/g;
  while ((m = d.exec(t))) { const k = m.index + m[0].length - 1; bodies.push({ start: k, end: matchBrace(t, k) }); }
  const cb = new RegExp(`\\.\\s*(?:${CALLBACK_METHODS.join("|")})\\s*\\(`, "g");
  while ((m = cb.exec(t))) { const open = m.index + m[0].length - 1; bodies.push({ start: open, end: matchParen(t, open) }); }
  return { headers, bodies };
}

function receiverBefore(t: string, dot: number): string {
  let i = dot - 1;
  while (i >= 0 && /\s/.test(t[i])) i--;
  let depth = 0; const end = i + 1;
  for (; i >= 0; i--) {
    const c = t[i];
    if (c === ")" || c === "]") { depth++; continue; }
    if (c === "(" || c === "[") { if (depth === 0) break; depth--; continue; }
    if (depth > 0) continue;
    if (!/[\w$.?!]/.test(c)) break;
  }
  return t.slice(i + 1, end).replace(/\s+/g, "");
}
function rootOf(expr: string, names: Set<string>): string {
  const ids = expr.match(/[A-Za-z_$][\w$]*/g) ?? [];
  for (let k = ids.length - 1; k >= 0; k--) if (names.has(ids[k])) return ids[k];
  return ids[0] ?? "?";
}
function namesLog(expr: string, names: Set<string>): boolean {
  return (expr.match(/[A-Za-z_$][\w$]*/g) ?? []).some((id) => names.has(id));
}

function scanFile(path: string, rel: string, logsContext: boolean): Finding[] {
  const t = mask(readFileSync(path, "utf8"));
  const ranges = functionRanges(t);
  const { headers, bodies } = loopHeadersAndBodies(t);
  const inLoop = (pos: number) => bodies.some((b) => b.start < pos && pos < b.end);
  const scoped: { name: string; start: number; end: number }[] = [];
  const scopeOf = (pos: number) => {
    let best = { start: 0, end: t.length };
    for (const r of ranges) if (r.start <= pos && pos <= r.end && r.end - r.start < best.end - best.start) best = r;
    return best;
  };
  const namesAt = (pos: number) => {
    const s = new Set(LOG_NAMES);
    for (const n of scoped) if (n.start <= pos && pos <= n.end) s.add(n.name);
    return s;
  };
  const learn = (name: string, pos: number) => { const s = scopeOf(pos); scoped.push({ name, start: s.start, end: s.end }); };
  const findings: Finding[] = [];
  const add = (pos: number, rule: string, receiver: string) => {
    const root = rootOf(receiver, namesAt(pos));
    findings.push({ file: rel, line: lineOf(t, pos), fn: enclosing(ranges, pos), rule, receiver, key: `${rule}:${root}`, inLoop: inLoop(pos), pos, verdict: "?" });
  };
  let m: RegExpExecArray | null;
  const ann = /([A-Za-z_$][\w$]*)\s*\??\s*:\s*/g;
  while ((m = ann.exec(t))) { if (LOG_TYPES.test(t.slice(m.index + m[0].length, m.index + m[0].length + 60).match(/^[^,;=){]*/)?.[0] ?? "")) learn(m[1], m.index); }
  const alias = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*([\w$.?!]+)\s*(?=[;,\n)])/g;
  while ((m = alias.exec(t))) { const rhs = m[2]; const last = (rhs.match(/[A-Za-z_$][\w$]*/g) ?? []).pop() ?? ""; if (namesAt(m.index).has(last)) { learn(m[1], m.index); add(m.index, "alias", rhs); } }
  const destr = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=/g;
  while ((m = destr.exec(t))) { for (const n of LOG_NAMES) if (new RegExp(`\\b${n}\\b`).test(m[1])) add(m.index, "alias-destructure", n); }
  const consider = (receiver: string, pos: number) => logsContext || namesLog(receiver, namesAt(pos));
  // R3-1: cached-length names: `n = <expr>.length` (const/let/var or plain assignment), scoped like learned names.
  const lenAlias: { name: string; receiver: string; start: number; end: number }[] = [];
  const lenRe = /\b([A-Za-z_$][\w$]*)\s*(?::[^=;,(){}\n]+)?=(?![=>])\s*([\w$.?!]+)\.length\b/g;
  while ((m = lenRe.exec(t))) { const s = scopeOf(m.index); lenAlias.push({ name: m[1], receiver: m[2], start: s.start, end: s.end }); }

  const meth = new RegExp(`\\.\\s*(${COPY_METHODS.join("|")})\\s*\\(`, "g");
  while ((m = meth.exec(t))) { const r = receiverBefore(t, m.index); if (consider(r, m.index)) add(m.index, m[1], r); }
  const stat = /\b(Array\.from|Array\.of|Object\.assign|Object\.values|Object\.entries|Object\.keys|Object\.getOwnPropertyNames|Object\.fromEntries|Reflect\.ownKeys|structuredClone|JSON\.parse\s*\(\s*JSON\.stringify)\s*\(/g;
  while ((m = stat.exec(t))) { const open = m.index + m[0].length - 1; const arg = t.slice(open + 1, matchParen(t, open)); if (consider(arg, m.index)) add(m.index, m[1].replace(/\s+/g, "").replace("JSON.parse(JSON.stringify", "JSON.parse(JSON.stringify)"), arg.replace(/\s+/g, "")); }
  const spread = /\.\.\.\s*([\w$.?!]+(?:\([^)]*\))?)/g;
  while ((m = spread.exec(t))) { if (consider(m[1], m.index)) add(m.index, "spread", m[1].replace(/\s+/g, "")); }
  // Loops: for-of, for-in, and for/while headers bounded by X.length or by a cached length of X.
  const forOf = /\bfor\s*\(\s*(?:const|let|var)\s+[^;]*?\bof\s+([^)]+)\)/g;
  while ((m = forOf.exec(t))) { if (consider(m[1], m.index)) add(m.index, "loop", m[1].replace(/\s+/g, "")); }
  const forIn = /\bfor\s*\(\s*(?:const|let|var)\s+[A-Za-z_$][\w$]*\s+in\s+([^)]+)\)/g;
  while ((m = forIn.exec(t))) { if (consider(m[1], m.index)) add(m.index, "loop", m[1].replace(/\s+/g, "")); }
  for (const h of headers) {
    const recs = new Set<string>();
    const lenInHeader = /([\w$.?!]+)\.length\b/g;
    let x: RegExpExecArray | null;
    while ((x = lenInHeader.exec(h.text))) recs.add(x[1]);
    for (const a of lenAlias) if (a.start <= h.pos && h.pos <= a.end && new RegExp(`(?<![\\w$.])${a.name.replace(/\$/g, "\\$")}(?![\\w$])`).test(h.text)) recs.add(a.receiver);
    for (const r of recs) if (consider(r, h.pos)) add(h.pos, "loop", r);
  }
  // R3-1: element read of a log inside a loop body (catches index loops whatever their bound).
  const idxSeen = new Set<number>();
  for (const b of bodies) {
    const body = t.slice(b.start, b.end);
    const idx = /([A-Za-z_$][\w$]*)\s*\[/g;
    let x: RegExpExecArray | null;
    while ((x = idx.exec(body))) {
      const pos = b.start + x.index;
      if (idxSeen.has(pos)) continue;
      if (namesAt(pos).has(x[1])) { idxSeen.add(pos); add(pos, "loop-index", x[1]); }
    }
  }
  // Indirect calls: Array.prototype.x.call/apply/bind, Reflect.apply, [].x.call (R3), and R4: <expr>.<name>.call/apply/bind.
  const ind = /(\bArray\.prototype\.[\w$]+\.(?:call|apply|bind)|\bReflect\.apply|\[\s*\]\s*\.\s*[\w$]+\s*\.\s*(?:call|apply|bind))\s*\(/g;
  while ((m = ind.exec(t))) { const open = m.index + m[0].length - 1; add(m.index, "indirect-call", t.slice(open + 1, matchParen(t, open)).replace(/\s+/g, "")); }
  const ind2 = /\.\s*([\w$]+)\s*\.\s*(?:call|apply|bind)\s*\(/g;
  while ((m = ind2.exec(t))) {
    const recv = receiverBefore(t, m.index);
    if (/^(?:Array\.prototype|\[\])$/.test(recv)) continue;
    const open = m.index + m[0].length - 1;
    const rawArgs = t.slice(open + 1, matchParen(t, open));
    // judge on the raw text: removing spaces first would glue `eventLog as T` into one word and hide the log name
    if (consider(rawArgs, m.index)) add(m.index, "indirect-call", rawArgs.replace(/\s+/g, ""));
  }
  const comp = /\[\s*(["'`])\s*\1\s*\]\s*\(/g;
  while ((m = comp.exec(t))) add(m.index, "computed-call", receiverBefore(t, m.index) + "[<string>]");
  if (!logsContext) {
    const allNames = new Set([...LOG_NAMES, ...scoped.map((s) => s.name)]);
    const arg = new RegExp(`(?:[\\w$]+\\.)*\\b(${[...allNames].join("|")})\\b(?=\\s*[,)])`, "g");
    while ((m = arg.exec(t))) {
      if (!namesAt(m.index).has(m[1])) continue;
      let depth = 0, k = m.index - 1;
      for (; k >= 0; k--) { const c = t[k]; if (c === ")") depth++; else if (c === "(") { if (depth === 0) break; depth--; } else if ((c === ";" || c === "{" || c === "}") && depth === 0) { k = -1; break; } }
      if (k < 0) continue;
      const callee = (t.slice(Math.max(0, k - 80), k).match(/([\w$.]+)\s*$/) ?? [])[1];
      if (!callee || /^(if|for|while|switch|return|function)$/.test(callee)) continue;
      add(m.index, "arg-pass", `${callee}(${m[0]})`);
    }
  }
  return findings;
}

type AllowEntry = { n: number; inLoop?: boolean; why: string };
type Allow = {
  logsFunctions: Record<string, { allow: Record<string, AllowEntry>; class: string; outsideRunOnly?: boolean }>;
  otherFiles: Record<string, Record<string, Record<string, AllowEntry>>>;
  perTickFunctions: string[];
};

// R3-5: occurrences are counted per file/function/key in source order; occurrence c > n FAILs; inLoop must match when set.
function judge(fs: Finding[], allow: Allow, logsContext: boolean, used: Map<string, number>): Finding[] {
  const sorted = [...fs].sort((a, b) => a.pos - b.pos);
  for (const f of sorted) {
    let e: AllowEntry | undefined; let cls = "";
    const fileKey = Object.keys(allow.otherFiles).find((k) => f.file.endsWith(k));
    if (logsContext) { const entry = allow.logsFunctions[f.fn]; e = entry?.allow[f.key]; cls = entry ? `:${entry.class}` : ""; }
    else e = fileKey ? allow.otherFiles[fileKey][f.fn]?.[f.key] : undefined;
    if (!e) { f.verdict = "FAIL"; f.reason = "not listed for this function"; continue; }
    const k = `${f.file}|${f.fn}|${f.key}`;
    const c = (used.get(k) ?? 0) + 1;
    used.set(k, c);
    if (c > e.n) { f.verdict = "FAIL"; f.reason = `over-count: occurrence ${c} > allowed n=${e.n}`; }
    else if (e.inLoop !== undefined && e.inLoop !== f.inLoop) { f.verdict = "FAIL"; f.reason = `loop-position: inLoop=${f.inLoop}, allowed inLoop=${e.inLoop}`; }
    else { f.verdict = `allowed${cls}`; f.reason = e.why; }
  }
  return sorted;
}

// R3-3: name-based call graph. Edges: outermost enclosing named function -> identifier called as name( or .name(.
function callEdges(t: string, ranges: Range[], graph: Map<string, Set<string>>): void {
  const re = /(?:\.\s*)?\b([A-Za-z_$][\w$]*)\s*(?:<[^<>()]*>)?\s*\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const name = m[1];
    if (KEYWORDS.has(name)) continue;
    if (/function\s+$/.test(t.slice(Math.max(0, m.index - 12), m.index))) continue;
    const from = enclosing(ranges, m.index);
    if (from === name) continue;
    if (!graph.has(from)) graph.set(from, new Set());
    graph.get(from)!.add(name);
  }
}
function closure(graph: Map<string, Set<string>>, roots: string[]): Map<string, string> {
  const via = new Map<string, string>();
  const queue: string[] = [];
  for (const r of roots) { via.set(r, r); queue.push(r); }
  while (queue.length) {
    const f = queue.shift()!;
    for (const g of graph.get(f) ?? []) if (!via.has(g)) { via.set(g, `${via.get(f)} -> ${g}`); queue.push(g); }
  }
  return via;
}
function perTickCalls(path: string, rel: string, outsideRunOnly: string[], perTick: Map<string, string>): Finding[] {
  const t = mask(readFileSync(path, "utf8"));
  const ranges = functionRanges(t);
  const out: Finding[] = [];
  for (const name of outsideRunOnly) {
    const re = new RegExp(`\\b${name}\\s*\\(`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      if (/function\s+$/.test(t.slice(Math.max(0, m.index - 12), m.index))) continue;
      const fn = enclosing(ranges, m.index);
      const path = perTick.get(fn);
      const f: Finding = { file: rel, line: lineOf(t, m.index), fn, rule: "call-outside-run-only", receiver: name, key: `call:${name}`, inLoop: false, pos: m.index, verdict: path ? "FAIL" : "reported:F3-d" };
      if (path) f.via = `${path} -> ${name}`;
      out.push(f);
    }
  }
  return out;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir).sort()) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (e.endsWith(".ts") && !e.endsWith(".test.ts")) out.push(p);
  }
  return out;
}
const strip = (f: Finding) => { const { pos: _p, ...rest } = f; void _p; return rest; };

const argv = process.argv;
const mi = argv.findIndex((a) => a === "scan" || a === "fixtures");
const [mode, dir, allowPath] = argv.slice(mi, mi + 3);
const allow: Allow = JSON.parse(readFileSync(allowPath, "utf8"));
const outsideRunOnly = Object.entries(allow.logsFunctions).filter(([, v]) => v.outsideRunOnly).map(([k]) => k);
const isLogs = (file: string) => basename(file) === "logs.ts" || /^logs\..*\.fixture\.ts$/.test(basename(file));

if (mode === "scan") {
  const files = walk(dir);
  const graph = new Map<string, Set<string>>();
  for (const f of files) { const t = mask(readFileSync(f, "utf8")); callEdges(t, functionRanges(t), graph); }
  const perTick = closure(graph, allow.perTickFunctions);
  const all: Finding[] = [];
  const used = new Map<string, number>();
  for (const f of files) {
    const rel = relative(dir, f).replace(/\\/g, "/");
    all.push(...judge(scanFile(f, rel, isLogs(f)), allow, isLogs(f), used));
    all.push(...perTickCalls(f, rel, outsideRunOnly, perTick));
  }
  // Allowlist entries whose count was not reached (stale or over-generous entries): reported, not a FAIL.
  const underCount: string[] = [];
  for (const [fn, v] of Object.entries(allow.logsFunctions)) for (const [key, e] of Object.entries(v.allow)) {
    const c = used.get(`records/logs.ts|${fn}|${key}`) ?? 0; if (c !== e.n) underCount.push(`records/logs.ts|${fn}|${key}: seen ${c}, n=${e.n}`);
  }
  for (const [file, fns] of Object.entries(allow.otherFiles)) {
    const rel = files.map((f) => relative(dir, f).replace(/\\/g, "/")).find((r) => r.endsWith(file));
    if (!rel) continue;
    for (const [fn, keys] of Object.entries(fns)) for (const [key, e] of Object.entries(keys)) {
      const c = used.get(`${rel}|${fn}|${key}`) ?? 0; if (c !== e.n) underCount.push(`${rel}|${fn}|${key}: seen ${c}, n=${e.n}`);
    }
  }
  const fail = all.filter((x) => x.verdict === "FAIL");
  console.log(JSON.stringify({ mode, scanner: "copy-scan-r4", scanned: files.length, findings: all.length, fail: fail.length,
    result: fail.length === 0 ? "PASS" : "FAIL", perTickClosureSize: perTick.size, perTickClosure: [...perTick.keys()].sort(),
    underCount, items: all.map(strip) }, null, 1));
} else if (mode === "fixtures") {
  const files = readdirSync(dir).filter((e) => e.endsWith(".fixture.ts")).sort();
  const results: unknown[] = [];
  let ok = 0, bad = 0;
  for (const e of files) {
    const p = join(dir, e);
    const raw = readFileSync(p, "utf8").split("\n");
    const graph = new Map<string, Set<string>>();
    { const t = mask(readFileSync(p, "utf8")); callEdges(t, functionRanges(t), graph); }
    const perTick = closure(graph, allow.perTickFunctions);
    const fs = judge(scanFile(p, e, isLogs(e)), allow, isLogs(e), new Map()).concat(perTickCalls(p, e, outsideRunOnly, perTick));
    for (let i = 0; i < raw.length; i++) {
      const mk = raw[i].match(/\/\/\s*@(expect-allowed|expect-none|expect-miss|expect)\b\s*(\S*)/);
      if (!mk) continue;
      const line = i + 2;
      const here = fs.filter((f) => f.line === line);
      let pass: boolean;
      if (mk[1] === "expect") pass = here.some((f) => f.verdict === "FAIL" && f.rule === mk[2]);
      else if (mk[1] === "expect-allowed") pass = here.length > 0 && here.every((f) => f.verdict !== "FAIL") && here.some((f) => f.rule === mk[2]);
      else pass = here.length === 0;
      pass ? ok++ : bad++;
      results.push({ file: e, line, expect: `${mk[1]} ${mk[2]}`.trim(), got: here.map((f) => `${f.rule}:${f.verdict}${f.reason && f.verdict === "FAIL" ? ` (${f.reason})` : ""}${f.via ? ` via ${f.via}` : ""}`), pass });
    }
    const fileFail = fs.filter((f) => f.verdict === "FAIL").length;
    results.push({ file: e, summary: true, findings: fs.length, fail: fileFail, scanResult: fileFail === 0 ? "PASS" : "FAIL" });
  }
  console.log(JSON.stringify({ mode, scanner: "copy-scan-r4", dir: basename(dir), expectations: ok + bad, met: ok, unmet: bad,
    result: bad === 0 ? "ALL EXPECTATIONS MET" : "EXPECTATIONS UNMET", results }, null, 1));
} else {
  throw new Error("mode must be scan or fixtures");
}
