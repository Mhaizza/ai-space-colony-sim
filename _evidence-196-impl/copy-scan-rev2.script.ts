// D-196-IMPL-R2 (fix round): this file is copy-scan-impl.script.ts with ONLY three changes: the log is
// run-log-rev2.txt (so the committed run-log-impl.txt is never appended to), the scanner name in the output is
// "copy-scan-rev2", and this note. Detection, judging, allowlist format and output rules are byte-identical.
// #196 IMPLEMENTATION lexical copy scan (m3 evidence for D-196-IMPLEMENT-A). A copy of
// _evidence-196/copy-scan-r5.script.ts (kept unchanged there) that writes ONLY into _evidence-196-impl/.
// Run from prototype/ (foreground, one command per process, BUN_RUNTIME_TRANSPILER_CACHE_PATH=0):
//   bun ../_evidence-196-impl/copy-scan-impl.script.ts scan src ../_evidence-196-impl/copy-scan-allowlist-impl.json <out-impl.json>
//   bun ../_evidence-196-impl/copy-scan-impl.script.ts fixtures <../_evidence-196/scan-fixtures[-r4|-r5] | ../_evidence-196-impl/scan-fixtures-impl> ../_evidence-196-impl/copy-scan-allowlist-impl.json <out-impl.json>
// The old fixture directories under _evidence-196/ are READ only. Output rules (same as R5):
//   - <out-impl.json> is a plain file name inside _evidence-196-impl/ that contains "-impl" and ends in .json;
//   - an existing output name is refused (exit 2) and nothing is written;
//   - the JSON is built in memory and written once, after success, with flag "wx" (never overwrites);
//   - every invocation appends its command, start/end time and exit status to _evidence-196-impl/run-log-impl.txt.
//
// WHAT IT IS: a LEXICAL HEURISTIC, as in R3/R4/R5. No type information, no data-flow analysis, and it does NOT see
// every way to copy an array. Known misses are kept as @expect-miss fixtures.
//
// Changes from R5 (Reviewer R-196-R5, implementation round):
//   R5-1  the per-tick guard and the call graph now also match a generic call `name<T>(` and an optional call
//         `name?.(` / `name?.<T>(` (R5 matched only `name(` in the guard).
//   R5-2  jsonValueEqual (core/serialization.ts, an O(value) helper of the save-time check) is in forbiddenInPerTick.
//   impl  function expressions (`const f = function (...) {}`) and one-parameter arrows (`const f = x => ...`) are
//         function ranges, so a closure built that way is a node of the call graph.
//
// Changes from R4 (Reviewer R-196-R4, kept):
//   R4-1  per-tick guard for F3-d and replay/inspector helpers: every name in allowlist.forbiddenInPerTick (plus the
//         R4 outsideRunOnly functions) FAILs when it is called from any function in the transitive per-tick closure.
//         An H1 boundary exception is DEFINED in allowlist.perTickBoundaryExceptions; it is applied only when its
//         entry says enabled: true. The src entry is enabled: false (H1 is not chosen), so at src it changes nothing.
//   R4-3  every allowlist entry, in otherFiles too, must pin inLoop; an entry without it FAILs ("unpinned").
//   fixtures: a marker may name a reason prefix, "@expect <rule>#<reason-prefix>"; R3/R4 markers are unchanged.
import { readFileSync, readdirSync, statSync, writeFileSync, appendFileSync, existsSync } from "node:fs";
import { join, relative, basename, resolve, dirname } from "node:path";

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
  // impl: function expressions bound to a name.
  const fexpr = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?function\b\s*\*?\s*[\w$]*\s*(?:<[^>]*>)?\s*\(/g;
  while ((m = fexpr.exec(t))) {
    const close = matchParen(t, m.index + m[0].length - 1);
    const body = t.indexOf("{", close);
    if (body < 0) continue;
    out.push({ name: m[1], start: m.index, end: matchBrace(t, body) });
  }
  // impl: one-parameter arrows without parentheses.
  const arrow1 = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?[A-Za-z_$][\w$]*\s*=>\s*/g;
  while ((m = arrow1.exec(t))) {
    const bodyStart = m.index + m[0].length;
    const end = t[bodyStart] === "{" ? matchBrace(t, bodyStart) : t.indexOf(";", bodyStart);
    out.push({ name: m[1], start: m.index, end: end < 0 ? t.length : end });
  }
  return out;
}
// Outermost named function (same rule as R3/R4, so allowlist keys keep their meaning).
function enclosing(ranges: Range[], pos: number): string {
  let best: Range | null = null;
  for (const r of ranges) if (r.start <= pos && pos <= r.end && (best === null || r.end - r.start > best.end - best.start)) best = r;
  return best ? best.name : "<module>";
}

// Loop bodies (for/while/do, and callbacks of iterating methods). A single-statement body ends at the next ";".
// Unchanged from R4: a do WITHOUT braces is not a loop body here (R4-2 limit, kept as a marked miss).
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

// Copy-form rules: unchanged from R4 (R5 changes the allowlist checks and the per-tick call guard, not these forms).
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
  const lenAlias: { name: string; receiver: string; start: number; end: number }[] = [];
  const lenRe = /\b([A-Za-z_$][\w$]*)\s*(?::[^=;,(){}\n]+)?=(?![=>])\s*([\w$.?!]+)\.length\b/g;
  while ((m = lenRe.exec(t))) { const s = scopeOf(m.index); lenAlias.push({ name: m[1], receiver: m[2], start: s.start, end: s.end }); }

  const meth = new RegExp(`\\.\\s*(${COPY_METHODS.join("|")})\\s*\\(`, "g");
  while ((m = meth.exec(t))) { const r = receiverBefore(t, m.index); if (consider(r, m.index)) add(m.index, m[1], r); }
  const stat = /\b(Array\.from|Array\.of|Object\.assign|Object\.values|Object\.entries|Object\.keys|Object\.getOwnPropertyNames|Object\.fromEntries|Reflect\.ownKeys|structuredClone|JSON\.parse\s*\(\s*JSON\.stringify)\s*\(/g;
  while ((m = stat.exec(t))) { const open = m.index + m[0].length - 1; const arg = t.slice(open + 1, matchParen(t, open)); if (consider(arg, m.index)) add(m.index, m[1].replace(/\s+/g, "").replace("JSON.parse(JSON.stringify", "JSON.parse(JSON.stringify)"), arg.replace(/\s+/g, "")); }
  const spread = /\.\.\.\s*([\w$.?!]+(?:\([^)]*\))?)/g;
  while ((m = spread.exec(t))) { if (consider(m[1], m.index)) add(m.index, "spread", m[1].replace(/\s+/g, "")); }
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
  const ind = /(\bArray\.prototype\.[\w$]+\.(?:call|apply|bind)|\bReflect\.apply|\[\s*\]\s*\.\s*[\w$]+\s*\.\s*(?:call|apply|bind))\s*\(/g;
  while ((m = ind.exec(t))) { const open = m.index + m[0].length - 1; add(m.index, "indirect-call", t.slice(open + 1, matchParen(t, open)).replace(/\s+/g, "")); }
  const ind2 = /\.\s*([\w$]+)\s*\.\s*(?:call|apply|bind)\s*\(/g;
  while ((m = ind2.exec(t))) {
    const recv = receiverBefore(t, m.index);
    if (/^(?:Array\.prototype|\[\])$/.test(recv)) continue;
    const open = m.index + m[0].length - 1;
    const rawArgs = t.slice(open + 1, matchParen(t, open));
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
type BoundaryException = { enabled: boolean; fixtureOnly?: boolean; file: string; caller: string; callee: string; n: number; inLoop: boolean; status: string; why: string };
type Allow = {
  logsFunctions: Record<string, { allow: Record<string, AllowEntry>; class: string; outsideRunOnly?: boolean }>;
  otherFiles: Record<string, Record<string, Record<string, AllowEntry>>>;
  perTickFunctions: string[];
  forbiddenInPerTick: Record<string, string>;
  perTickBoundaryExceptions: Record<string, BoundaryException>;
};

// R3-5 counting as R4; R4-3: every entry must pin inLoop (logs.ts and other files alike).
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
    if (e.inLoop === undefined) { f.verdict = "FAIL"; f.reason = "unpinned: allowlist entry has no inLoop (R4-3 requires it for every entry)"; }
    else if (c > e.n) { f.verdict = "FAIL"; f.reason = `over-count: occurrence ${c} > allowed n=${e.n}`; }
    else if (e.inLoop !== f.inLoop) { f.verdict = "FAIL"; f.reason = `loop-position: inLoop=${f.inLoop}, allowed inLoop=${e.inLoop}`; }
    else { f.verdict = `allowed${cls}`; f.reason = e.why; }
  }
  return sorted;
}

// Exceptions that apply to a file in this mode: scan mode ignores fixtureOnly entries.
function exceptionsFor(allow: Allow, rel: string, mode: string): [string, BoundaryException][] {
  return Object.entries(allow.perTickBoundaryExceptions ?? {}).filter(([, x]) => rel.endsWith(x.file) && !(mode === "scan" && x.fixtureOnly));
}

// Name-based call graph (as R4). R4-1: an ENABLED boundary exception removes exactly its caller -> callee edge in
// its own file, so the callee is not pulled into the per-tick closure through that one edge. A disabled one removes nothing.
function callEdges(t: string, ranges: Range[], graph: Map<string, Set<string>>, skip: [string, BoundaryException][]): void {
  // R5-1: also `name?.(` and `name?.<T>(`.
  const re = /(?:\.\s*)?\b([A-Za-z_$][\w$]*)\s*(?:\?\.\s*)?(?:<[^<>()]*>)?\s*(?:\?\.\s*)?\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const name = m[1];
    if (KEYWORDS.has(name)) continue;
    if (/function\s+$/.test(t.slice(Math.max(0, m.index - 12), m.index))) continue;
    const from = enclosing(ranges, m.index);
    if (from === name) continue;
    if (skip.some(([, x]) => x.enabled && x.caller === from && x.callee === name)) continue;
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
// R4-1: every call site of a guarded name. Caller in the per-tick closure -> FAIL, unless an enabled boundary exception
// for (file, caller, callee) admits it within its count n and loop position. Caller outside the closure -> reported:F3-d.
function perTickCalls(path: string, rel: string, guarded: string[], perTick: Map<string, string>, exc: [string, BoundaryException][], excUsed: Map<string, number>): Finding[] {
  const t = mask(readFileSync(path, "utf8"));
  const ranges = functionRanges(t);
  const { bodies } = loopHeadersAndBodies(t);
  const inLoop = (pos: number) => bodies.some((b) => b.start < pos && pos < b.end);
  const out: Finding[] = [];
  for (const name of guarded) {
    // R5-1: `name(`, `name<T>(`, `name?.(`, `name?.<T>(` (R5 matched only the first).
    const re = new RegExp(`(?<![\\w$])${name}\\s*(?:\\?\\.\\s*)?(?:<[^<>()]*>)?\\s*(?:\\?\\.\\s*)?\\(`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      if (/function\s+$/.test(t.slice(Math.max(0, m.index - 12), m.index))) continue;
      const fn = enclosing(ranges, m.index);
      const path = perTick.get(fn);
      const f: Finding = { file: rel, line: lineOf(t, m.index), fn, rule: "call-outside-run-only", receiver: name, key: `call:${name}`, inLoop: inLoop(m.index), pos: m.index, verdict: "reported:F3-d" };
      if (path) {
        f.via = `${path} -> ${name}`;
        const hit = exc.find(([, x]) => x.caller === fn && x.callee === name);
        if (!hit) { f.verdict = "FAIL"; f.reason = "guarded F3-d/replay/inspector call reachable from the per-tick closure"; }
        else if (!hit[1].enabled) { f.verdict = "FAIL"; f.reason = `boundary-exception ${hit[0]} is defined but NOT enabled (H1 not chosen)`; }
        else {
          const k = `${rel}|${hit[0]}`; const c = (excUsed.get(k) ?? 0) + 1; excUsed.set(k, c);
          if (c > hit[1].n) { f.verdict = "FAIL"; f.reason = `over-count: boundary call ${c} > allowed n=${hit[1].n} (${hit[0]})`; }
          else if (hit[1].inLoop !== f.inLoop) { f.verdict = "FAIL"; f.reason = `loop-position: inLoop=${f.inLoop}, allowed inLoop=${hit[1].inLoop} (${hit[0]})`; }
          else { f.verdict = `allowed:boundary-exception:${hit[0]}`; f.reason = hit[1].why; }
        }
      }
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
function stamp(): string {
  const d = new Date(); const p = (n: number) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset(); const s = off >= 0 ? "+" : "-"; const a = Math.abs(off);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${s}${p(Math.floor(a / 60))}${p(a % 60)}`;
}

const here = dirname(resolve(process.argv[1]));
const logPath = join(here, "run-log-rev2.txt");
const argv = process.argv;
const mi = argv.findIndex((a) => a === "scan" || a === "fixtures");
const [mode, dir, allowPath, outName] = mi < 0 ? [] : argv.slice(mi, mi + 4);
const cmd = `bun ${relative(resolve("."), resolve(argv[1])).replace(/\\/g, "/")} ${argv.slice(2).join(" ")}`;
appendFileSync(logPath, `${stamp()} start (cwd prototype/, BUN_RUNTIME_TRANSPILER_CACHE_PATH=${process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH ?? "<unset>"}, bun ${process.versions.bun ?? "?"}): ${cmd}\n`);
const stop = (code: number, why: string): never => { appendFileSync(logPath, `${stamp()} refused (exit ${code}): ${why}; no output written\n`); console.error(why); process.exit(code); };
if (!mode || !dir || !allowPath || !outName) stop(2, "usage: <scan|fixtures> <dir> <allowlist> <out-impl.json>");
if (!/^[\w.-]*-impl[\w.-]*\.json$/.test(outName) || basename(outName) !== outName) stop(2, `bad output name ${outName}`);
if (mode === "fixtures" && !/^(?:scan-fixtures|scan-fixtures-r4|scan-fixtures-r5|scan-fixtures-impl)$/.test(basename(dir))) stop(2, `bad fixture dir ${dir}`);
const outPath = join(here, outName);
if (existsSync(outPath)) stop(2, `${outName} exists`);

const allow: Allow = JSON.parse(readFileSync(allowPath, "utf8"));
const outsideRunOnly = Object.entries(allow.logsFunctions).filter(([, v]) => v.outsideRunOnly).map(([k]) => k);
const guarded = [...new Set([...outsideRunOnly, ...Object.keys(allow.forbiddenInPerTick ?? {})])];
const isLogs = (file: string) => basename(file) === "logs.ts" || /^logs\..*\.fixture\.ts$/.test(basename(file));
// R4-3: allowlist entries that do not pin inLoop (reported; a finding matched to one FAILs in judge).
const unpinned: string[] = [];
for (const [fn, v] of Object.entries(allow.logsFunctions)) for (const [key, e] of Object.entries(v.allow)) if (e.inLoop === undefined) unpinned.push(`records/logs.ts|${fn}|${key}`);
for (const [file, fns] of Object.entries(allow.otherFiles)) for (const [fn, keys] of Object.entries(fns)) for (const [key, e] of Object.entries(keys)) if (e.inLoop === undefined) unpinned.push(`${file}|${fn}|${key}`);

let doc: unknown; let summary = "";
if (mode === "scan") {
  const files = walk(dir);
  const rels = files.map((f) => relative(dir, f).replace(/\\/g, "/"));
  const graph = new Map<string, Set<string>>();
  files.forEach((f, i) => { const t = mask(readFileSync(f, "utf8")); callEdges(t, functionRanges(t), graph, exceptionsFor(allow, rels[i], mode)); });
  const perTick = closure(graph, allow.perTickFunctions);
  const all: Finding[] = [];
  const used = new Map<string, number>();
  const excUsed = new Map<string, number>();
  files.forEach((f, i) => {
    all.push(...judge(scanFile(f, rels[i], isLogs(f)), allow, isLogs(f), used));
    all.push(...perTickCalls(f, rels[i], guarded, perTick, exceptionsFor(allow, rels[i], mode), excUsed));
  });
  const underCount: string[] = [];
  for (const [fn, v] of Object.entries(allow.logsFunctions)) for (const [key, e] of Object.entries(v.allow)) {
    const c = used.get(`records/logs.ts|${fn}|${key}`) ?? 0; if (c !== e.n) underCount.push(`records/logs.ts|${fn}|${key}: seen ${c}, n=${e.n}`);
  }
  for (const [file, fns] of Object.entries(allow.otherFiles)) {
    const rel = rels.find((r) => r.endsWith(file));
    if (!rel) continue;
    for (const [fn, keys] of Object.entries(fns)) for (const [key, e] of Object.entries(keys)) {
      const c = used.get(`${rel}|${fn}|${key}`) ?? 0; if (c !== e.n) underCount.push(`${rel}|${fn}|${key}: seen ${c}, n=${e.n}`);
    }
  }
  const unpinnedForSrc = unpinned.filter((u) => rels.some((r) => u.startsWith(`${r}|`)));
  const guardedInClosure = guarded.filter((g) => perTick.has(g));
  const exceptionState = Object.fromEntries(Object.entries(allow.perTickBoundaryExceptions ?? {}).map(([k, x]) => [k, { enabled: x.enabled, fixtureOnly: !!x.fixtureOnly, appliesInScan: rels.some((r) => r.endsWith(x.file)) && !x.fixtureOnly, file: x.file, caller: x.caller, callee: x.callee, sitesSeen: [...excUsed.entries()].filter(([u]) => u.endsWith(`|${k}`)).reduce((s, [, c]) => s + c, 0) }]));
  const fail = all.filter((x) => x.verdict === "FAIL");
  const ok = fail.length === 0 && unpinnedForSrc.length === 0;
  doc = { mode, scanner: "copy-scan-rev2", scanned: files.length, findings: all.length, fail: fail.length, result: ok ? "PASS" : "FAIL",
    guardedNames: guarded, guardedInClosure, guardCallSites: all.filter((x) => x.rule === "call-outside-run-only").length,
    boundaryExceptions: exceptionState, unpinnedForSrc, unpinnedAll: unpinned,
    perTickClosureSize: perTick.size, perTickClosure: [...perTick.keys()].sort(), underCount, items: all.map(strip) };
  summary = `scan ${files.length} files, ${all.length} findings, ${fail.length} FAIL, closure ${perTick.size}, guarded in closure ${guardedInClosure.length}, result ${ok ? "PASS" : "FAIL"}`;
} else if (mode === "fixtures") {
  const files = readdirSync(dir).filter((e) => e.endsWith(".fixture.ts")).sort();
  const results: unknown[] = [];
  let ok = 0, bad = 0;
  for (const e of files) {
    const p = join(dir, e);
    const raw = readFileSync(p, "utf8").split("\n");
    const exc = exceptionsFor(allow, e, mode);
    const graph = new Map<string, Set<string>>();
    { const t = mask(readFileSync(p, "utf8")); callEdges(t, functionRanges(t), graph, exc); }
    const perTick = closure(graph, allow.perTickFunctions);
    const fs = judge(scanFile(p, e, isLogs(e)), allow, isLogs(e), new Map()).concat(perTickCalls(p, e, guarded, perTick, exc, new Map()));
    for (let i = 0; i < raw.length; i++) {
      const mk = raw[i].match(/\/\/\s*@(expect-allowed|expect-none|expect-miss|expect)\b\s*(\S*)/);
      if (!mk) continue;
      const line = i + 2;
      const here2 = fs.filter((f) => f.line === line);
      const [rule, reasonPrefix] = mk[2].split("#");
      let pass: boolean;
      if (mk[1] === "expect") pass = here2.some((f) => f.verdict === "FAIL" && f.rule === rule && (reasonPrefix === undefined || (f.reason ?? "").startsWith(reasonPrefix)));
      else if (mk[1] === "expect-allowed") pass = here2.length > 0 && here2.every((f) => f.verdict !== "FAIL") && here2.some((f) => f.rule === rule);
      else pass = here2.length === 0;
      pass ? ok++ : bad++;
      results.push({ file: e, line, expect: `${mk[1]} ${mk[2]}`.trim(), got: here2.map((f) => `${f.rule}:${f.verdict}${f.reason && f.verdict === "FAIL" ? ` (${f.reason})` : ""}${f.via ? ` via ${f.via}` : ""}`), pass });
    }
    const fileFail = fs.filter((f) => f.verdict === "FAIL").length;
    results.push({ file: e, summary: true, findings: fs.length, fail: fileFail, scanResult: fileFail === 0 ? "PASS" : "FAIL" });
  }
  doc = { mode, scanner: "copy-scan-rev2", dir: basename(dir), expectations: ok + bad, met: ok, unmet: bad,
    result: bad === 0 ? "ALL EXPECTATIONS MET" : "EXPECTATIONS UNMET", results };
  summary = `fixtures ${basename(dir)}: ${files.length} files, ${ok + bad} expectations, ${ok} met, ${bad} unmet`;
} else {
  stop(2, "mode must be scan or fixtures");
}
const text = JSON.stringify(doc, null, 1) + "\n";
writeFileSync(outPath, text, { flag: "wx" });
appendFileSync(logPath, `${stamp()} end ok (exit 0): wrote ${outName} (${Buffer.byteLength(text)} bytes); ${summary}\n`);
console.log(summary);
