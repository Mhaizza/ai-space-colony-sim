// #196 R3 lexical copy scan (design evidence only; changes no file under prototype/).
// Run from prototype/ as:
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-196/copy-scan.script.ts scan <srcDir> <allowlist.json>
//   BUN_RUNTIME_TRANSPILER_CACHE_PATH=0 bun ../_evidence-196/copy-scan.script.ts fixtures <fixtureDir> <allowlist.json>
// It prints one JSON document to stdout and reads files only.
//
// WHAT IT IS: a LEXICAL scan. Comments and string/template contents are blanked first (newlines kept).
// It has NO type information: it cannot know that a variable "is an EventLog" unless the name is
// eventLog/decisionLog, the variable carries an explicit EventLog/DecisionLog/EventRecord[] annotation,
// or it was bound directly from such a name in the same named function (alias rule; learned names are scoped to
// the smallest enclosing named function, module level = whole file). Computed property names
// built at run time (s["event" + "Log"]) and code inside template-literal ${} are NOT seen; the
// fixtures mark these as @expect-miss so the limit is shown, not hidden.
//
// Two contexts:
//   logs context (file name logs.ts or logs.*.fixture.ts): EVERY copy-like operation in the file is a
//     finding, whatever its receiver, and each must match the per-function allowlist entry
//     "<rule>:<receiver root>". A discarded hidden copy (const s = eventLog.slice()) is a finding.
//   other files: an operation is a finding when its receiver/operand names a log (see above).
//     Alias bindings, logs passed as call arguments, and indirect calls (Array.prototype.x.call,
//     Reflect.apply, computed method calls) are findings too and must be allowlisted.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, basename } from "node:path";

type Finding = { file: string; line: number; fn: string; rule: string; receiver: string; key: string; verdict: string; reason?: string };

const COPY_METHODS = ["concat", "slice", "splice", "toSpliced", "toSorted", "toReversed", "with", "map", "filter",
  "flatMap", "flat", "reduce", "reduceRight", "forEach", "push", "unshift", "copyWithin", "fill", "sort", "reverse"];
const LOG_NAMES = ["eventLog", "decisionLog"];
// (R3 fix found by run.positive.fixture.ts: a trailing \b after "[]" never matched, so EventRecord[] params were missed.)
const LOG_TYPES = /(?:readonly\s+)?(?:\b(?:EventLog|DecisionLog)\b|\b(?:EventRecord|DecisionRecord)\s*\[\s*\]|\b(?:ReadonlyArray|Array)\s*<\s*(?:EventRecord|DecisionRecord)\s*>)/;

// Blank comments and string/template contents, keep quotes, length and newlines.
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

// Named function ranges: `function name(...)[: type] {` and `const name = (...) => {`.
function functionRanges(t: string): { name: string; start: number; end: number }[] {
  const out: { name: string; start: number; end: number }[] = [];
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
function enclosing(ranges: { name: string; start: number; end: number }[], pos: number): string {
  let best: { name: string; start: number; end: number } | null = null;
  for (const r of ranges) if (r.start <= pos && pos <= r.end && (best === null || r.end - r.start > best.end - best.start)) best = r;
  return best ? best.name : "<module>";
}

// Receiver text just before position `dot` (identifiers, dots, ?, !, [], () chains).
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
// Root identifier used as allowlist key: the last log-ish identifier, else the first identifier.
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
  // Log names: eventLog/decisionLog everywhere, plus names learned from an explicit annotation or an
  // alias binding, valid only inside the smallest named function that contains them (lexical scope
  // approximation; a name learned at module level is valid in the whole file).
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
    findings.push({ file: rel, line: lineOf(t, pos), fn: enclosing(ranges, pos), rule, receiver, key: `${rule}:${root}`, verdict: "?" });
  };
  let m: RegExpExecArray | null;
  // Explicitly annotated log variables/params (lexical: annotation text only).
  const ann = /([A-Za-z_$][\w$]*)\s*\??\s*:\s*/g;
  while ((m = ann.exec(t))) { if (LOG_TYPES.test(t.slice(m.index + m[0].length, m.index + m[0].length + 60).match(/^[^,;=){]*/)?.[0] ?? "")) learn(m[1], m.index); }
  // Alias bindings: const x = <member chain ending in a log name>;  const { eventLog } = ...
  const alias = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*([\w$.?!]+)\s*(?=[;,\n)])/g;
  while ((m = alias.exec(t))) { const rhs = m[2]; const last = (rhs.match(/[A-Za-z_$][\w$]*/g) ?? []).pop() ?? ""; if (namesAt(m.index).has(last)) { learn(m[1], m.index); add(m.index, "alias", rhs); } }
  const destr = /\b(?:const|let|var)\s*\{([^}]*)\}\s*=/g;
  while ((m = destr.exec(t))) { for (const n of LOG_NAMES) if (new RegExp(`\\b${n}\\b`).test(m[1])) add(m.index, "alias-destructure", n); }
  const consider = (receiver: string, pos: number) => logsContext || namesLog(receiver, namesAt(pos));
  // Method calls on a receiver.
  const meth = new RegExp(`\\.\\s*(${COPY_METHODS.join("|")})\\s*\\(`, "g");
  while ((m = meth.exec(t))) { const r = receiverBefore(t, m.index); if (consider(r, m.index)) add(m.index, m[1], r); }
  // Static/global copy functions; operand = the call's argument text.
  const stat = /\b(Array\.from|Array\.of|Object\.assign|Object\.values|structuredClone|JSON\.parse\s*\(\s*JSON\.stringify)\s*\(/g;
  while ((m = stat.exec(t))) { const open = m.index + m[0].length - 1; const arg = t.slice(open + 1, matchParen(t, open)); if (consider(arg, m.index)) add(m.index, m[1].replace(/\s+/g, "").replace("JSON.parse(JSON.stringify", "JSON.parse(JSON.stringify)"), arg.replace(/\s+/g, "")); }
  // Spread operand.
  const spread = /\.\.\.\s*([\w$.?!]+(?:\([^)]*\))?)/g;
  while ((m = spread.exec(t))) { if (consider(m[1], m.index)) add(m.index, "spread", m[1].replace(/\s+/g, "")); }
  // Loops: for-of, index loops bounded by X.length, while loops bounded by X.length.
  const forOf = /\bfor\s*\(\s*(?:const|let|var)\s+[^;]*?\bof\s+([^)]+)\)/g;
  while ((m = forOf.exec(t))) { if (consider(m[1], m.index)) add(m.index, "loop", m[1].replace(/\s+/g, "")); }
  const forIdx = /\b(?:for|while)\s*\([^)]*?([\w$.?!]+)\.length/g;
  while ((m = forIdx.exec(t))) { if (consider(m[1], m.index)) add(m.index, "loop", m[1]); }
  // Indirect calls (any receiver: they hide what is copied).
  // (R3 fix found by logs.positive-ops.fixture.ts: a leading \b before "[" never matched, so [].slice.call was missed.)
  const ind = /(\bArray\.prototype\.[\w$]+\.(?:call|apply|bind)|\bReflect\.apply|\[\s*\]\s*\.\s*[\w$]+\s*\.\s*(?:call|apply|bind))\s*\(/g;
  while ((m = ind.exec(t))) { const open = m.index + m[0].length - 1; add(m.index, "indirect-call", t.slice(open + 1, matchParen(t, open)).replace(/\s+/g, "")); }
  const comp = /\[\s*(["'`])\s*\1\s*\]\s*\(/g;
  while ((m = comp.exec(t))) add(m.index, "computed-call", receiverBefore(t, m.index) + "[<string>]");
  // Logs passed as an argument to a function (outside the logs context).
  if (!logsContext) {
    const allNames = new Set([...LOG_NAMES, ...scoped.map((s) => s.name)]);
    const arg = new RegExp(`(?:[\\w$]+\\.)*\\b(${[...allNames].join("|")})\\b(?=\\s*[,)])`, "g");
    while ((m = arg.exec(t))) {
      if (!namesAt(m.index).has(m[1])) continue;
      // find the call that contains this argument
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

type Allow = {
  logsFunctions: Record<string, { allow: Record<string, string>; class: string; outsideRunOnly?: boolean }>;
  otherFiles: Record<string, Record<string, Record<string, string>>>;
  perTickFunctions: string[];
};

function judge(fs: Finding[], allow: Allow, logsContext: boolean, outsideRunOnlyNames: Set<string>): Finding[] {
  for (const f of fs) {
    if (logsContext) {
      const entry = allow.logsFunctions[f.fn];
      const why = entry?.allow[f.key];
      f.verdict = why ? `allowed:${entry.class}` : "FAIL";
      if (why) f.reason = why;
    } else {
      const fileKey = Object.keys(allow.otherFiles).find((k) => f.file.endsWith(k));
      const why = fileKey ? allow.otherFiles[fileKey][f.fn]?.[f.key] : undefined;
      f.verdict = why ? "allowed" : "FAIL";
      if (why) f.reason = why;
    }
  }
  return fs;
}

// N3: an outside-run-only function (e.g. reconstructTrace) must not be called from a per-tick function.
function perTickCalls(path: string, rel: string, allow: Allow, outsideRunOnly: string[]): Finding[] {
  const t = mask(readFileSync(path, "utf8"));
  const ranges = functionRanges(t);
  const out: Finding[] = [];
  for (const name of outsideRunOnly) {
    const re = new RegExp(`\\b${name}\\s*\\(`, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      if (/function\s+$/.test(t.slice(Math.max(0, m.index - 12), m.index))) continue;
      const fn = enclosing(ranges, m.index);
      const bad = allow.perTickFunctions.includes(fn);
      out.push({ file: rel, line: lineOf(t, m.index), fn, rule: "call-outside-run-only", receiver: name, key: `call:${name}`, verdict: bad ? "FAIL" : "reported:F3-d" });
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

const argv = process.argv;
const mi = argv.findIndex((a) => a === "scan" || a === "fixtures");
const [mode, dir, allowPath] = argv.slice(mi, mi + 3);
const allow: Allow = JSON.parse(readFileSync(allowPath, "utf8"));
const outsideRunOnly = Object.entries(allow.logsFunctions).filter(([, v]) => v.outsideRunOnly).map(([k]) => k);
const isLogs = (file: string) => basename(file) === "logs.ts" || /^logs\..*\.fixture\.ts$/.test(basename(file));

if (mode === "scan") {
  const files = walk(dir);
  const all: Finding[] = [];
  for (const f of files) {
    const rel = relative(dir, f).replace(/\\/g, "/");
    all.push(...judge(scanFile(f, rel, isLogs(f)), allow, isLogs(f), new Set(outsideRunOnly)));
    all.push(...perTickCalls(f, rel, allow, outsideRunOnly));
  }
  const fail = all.filter((x) => x.verdict === "FAIL");
  console.log(JSON.stringify({ mode, scanned: files.length, findings: all.length, fail: fail.length, result: fail.length === 0 ? "PASS" : "FAIL", items: all }, null, 1));
} else if (mode === "fixtures") {
  // Each fixture line may carry a marker on the line before the code:
  //   // @expect <rule>      the next line must produce a FAIL finding with that rule
  //   // @expect-allowed <rule>  the next line must produce an allowed/reported finding with that rule
  //   // @expect-none        the next line must produce no finding
  //   // @expect-miss <why>  known limit: the next line is a real copy the lexical scan cannot see (must produce no finding)
  const files = readdirSync(dir).filter((e) => e.endsWith(".fixture.ts")).sort();
  const results: unknown[] = [];
  let ok = 0, bad = 0;
  for (const e of files) {
    const p = join(dir, e);
    const raw = readFileSync(p, "utf8").split("\n");
    const fs = judge(scanFile(p, e, isLogs(e)), allow, isLogs(e), new Set(outsideRunOnly)).concat(perTickCalls(p, e, allow, outsideRunOnly));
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
      results.push({ file: e, line, expect: `${mk[1]} ${mk[2]}`.trim(), got: here.map((f) => `${f.rule}:${f.verdict}`), pass });
    }
    const fileFail = fs.filter((f) => f.verdict === "FAIL").length;
    results.push({ file: e, summary: true, findings: fs.length, fail: fileFail, scanResult: fileFail === 0 ? "PASS" : "FAIL" });
  }
  console.log(JSON.stringify({ mode, expectations: ok + bad, met: ok, unmet: bad, result: bad === 0 ? "ALL EXPECTATIONS MET" : "EXPECTATIONS UNMET", results }, null, 1));
} else {
  throw new Error("mode must be scan or fixtures");
}
