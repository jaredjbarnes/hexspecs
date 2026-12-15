import type { Node, Pattern } from "clarity-pattern-parser";
import { grammarSources, specPattern } from "./grammar";
import { Grammar } from "clarity-pattern-parser";

/**
 * Syntax highlighting derived from the grammar itself, so the editor never
 * drifts from the parser:
 *  - `vocabulary()` collects every keyword and operator literal in the .cpat
 *    files (for a fast lexical tokenizer that works even mid-typing).
 *  - `highlight(text)` walks the real parse tree and classifies each name by
 *    the construct it sits in (declaration, type, event, field, state, ...).
 */

export const TOKEN_KINDS = [
  "keyword",
  "comment",
  "string",
  "operator",
  "type",
  "namespace",
  "interface",
  "function",
  "parameter",
  "property",
  "event",
  "variable",
  "enumMember",
  "class",
] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];

export const TOKEN_MODIFIERS = ["declaration"] as const;

export interface HighlightToken {
  start: number;
  end: number;
  kind: TokenKind;
  declaration?: boolean;
}

// ─── Vocabulary (keywords & operators straight from the .cpat files) ──────

export interface Vocabulary {
  keywords: string[];
  operators: string[];
}

let cachedVocabulary: Vocabulary | null = null;

export function vocabulary(): Vocabulary {
  if (cachedVocabulary) return cachedVocabulary;
  const keywords = new Set<string>();
  const operators = new Set<string>();
  const seen = new Set<Pattern>();
  const visit = (p: Pattern) => {
    if (seen.has(p)) return;
    seen.add(p);
    if (p.type === "literal") {
      const token = (p as Pattern & { token: string }).token;
      if (/^[a-z]+$/.test(token)) keywords.add(token);
      else if (/^[-~=<>]+$/.test(token) && token.length > 1) operators.add(token);
    }
    for (const c of p.children) visit(c);
  };
  for (const [resource, source] of Object.entries(grammarSources)) {
    const parsed = Grammar.parseString(source, {
      resolveImportSync: (r: string) => ({ resource: r, expression: grammarSources[r] }),
    } as never);
    void resource;
    for (const p of Object.values(parsed)) visit(p);
  }
  cachedVocabulary = { keywords: [...keywords].sort(), operators: [...operators].sort((a, b) => b.length - a.length) };
  return cachedVocabulary;
}

// ─── Semantic tokens from the parse tree ─────────────────────────────────

/** Nearest construct → what a name inside it means. `true` marks a declaration. */
const CONTEXT: Record<string, [TokenKind, boolean?]> = {
  type: ["type"],
  "import-name": ["type"],
  data: ["type", true],
  enum: ["type", true],
  scalar: ["type", true],
  "enum-value": ["enumMember", true],
  field: ["property", true],
  param: ["parameter", true],
  system: ["namespace", true],
  actor: ["class", true],
  port: ["interface", true],
  method: ["function", true],
  event: ["event", true],
  "async-event": ["event", true],
  signal: ["variable", true],
  derived: ["variable", true],
  runner: ["variable", true],
  emits: ["event"],
  publishes: ["event"],
  subscribes: ["event"],
  trigger: ["event"],
  emit: ["event"],
  "on-clause": ["event"],
  fails: ["type"],
  fail: ["type"],
  connect: ["interface"],
  message: ["namespace"],
  "msg-target": ["function"],
  call: ["function"],
  behavior: ["function"],
  "do-clause": ["function"],
  machine: ["class", true],
  "for-clause": ["property"],
  initial: ["enumMember"],
  final: ["enumMember"],
  state: ["enumMember", true],
  transition: ["enumMember"],
};

function classifyName(node: Node): [TokenKind, boolean?] {
  for (let p = node.parent; p; p = p.parent) {
    const ctx = CONTEXT[p.name];
    if (ctx) return ctx;
  }
  return ["variable"];
}

function comments(text: string, start: number, out: HighlightToken[]) {
  const re = /#[^\r\n]*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) out.push({ start: start + m.index, end: start + m.index + m[0].length, kind: "comment" });
}

/** Tokens for a whole file, or `null` if it does not parse. */
export function highlight(text: string): HighlightToken[] | null {
  if (text.trim().length === 0) return [];
  const result = specPattern.exec(text);
  if (result.ast == null) return null;
  const out: HighlightToken[] = [];
  const visit = (n: Node) => {
    if (n.children.length > 0) {
      for (const c of n.children) visit(c);
      return;
    }
    const start = n.startIndex;
    const end = n.endIndex;
    if (n.name === "ws") comments(n.value, start, out);
    else if (n.name === "prose") out.push({ start, end, kind: "string" });
    else if (n.name === "identifier" || n.name === "qualified-name") {
      const [kind, declaration] = classifyName(n);
      out.push({ start, end, kind, declaration });
    } else if (n.type === "literal" || n.type === "regex") {
      if (/^[a-z]+$/.test(n.value)) out.push({ start, end, kind: "keyword" });
      else if (/^[-~]+>$/.test(n.value)) out.push({ start, end, kind: "operator" });
      else if (n.value.includes("#")) comments(n.value, start, out);
    }
  };
  visit(result.ast);
  return out.sort((a, b) => a.start - b.start);
}
