import { highlight, type HighlightToken, TOKEN_KINDS, TOKEN_MODIFIERS, vocabulary } from "@hexspec/lang";
import * as monaco from "monaco-editor";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";

export { monaco };
export const LANGUAGE_ID = "hexspec";

let installed = false;

/** Registers the hexspec language once: a grammar-derived lexer plus parse-tree semantic tokens. */
export function installHexspec(): void {
  if (installed) return;
  installed = true;

  self.MonacoEnvironment = { getWorker: () => new EditorWorker() };

  monaco.languages.register({ id: LANGUAGE_ID, extensions: [".hex"], aliases: ["Hexspec"] });
  monaco.languages.setLanguageConfiguration(LANGUAGE_ID, {
    comments: { lineComment: "#" },
    brackets: [
      ["{", "}"],
      ["(", ")"],
      ["<", ">"],
    ],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "(", close: ")" },
      { open: '"', close: '"', notIn: ["string"] },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: '"', close: '"' },
    ],
    indentationRules: { increaseIndentPattern: /\{[^}]*$/, decreaseIndentPattern: /^\s*\}/ },
  });

  // Lexical layer: keywords/operators come from the .cpat literals, so it
  // stays in sync with the parser and still colours text that doesn't parse yet.
  const vocab = vocabulary();
  monaco.languages.setMonarchTokensProvider(LANGUAGE_ID, {
    keywords: vocab.keywords,
    tokenizer: {
      root: [
        [/#.*$/, "comment"],
        [/"(?:[^"\\]|\\.)*"/, "string"],
        [/"(?:[^"\\]|\\.)*$/, "string.invalid"],
        ...vocab.operators.map((op) => [new RegExp(op.replace(/[-\\^$*+?.()|[\]{}]/g, "\\$&")), "operator"] as [RegExp, string]),
        [/[A-Z][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*/, "type"],
        [/[a-z_][A-Za-z0-9_]*/, { cases: { "@keywords": "keyword", "@default": "variable" } }],
        [/[{}()<>]/, "@brackets"],
        [/[,:?]/, "delimiter"],
      ],
    },
  } as monaco.languages.IMonarchLanguage);

  // Semantic layer: the real parse tree. While a file has a syntax error we
  // keep the last good tokens for the untouched text around the edit.
  const lastGood = new WeakMap<monaco.editor.ITextModel, { text: string; tokens: HighlightToken[] }>();
  monaco.languages.registerDocumentSemanticTokensProvider(LANGUAGE_ID, {
    getLegend: () => ({ tokenTypes: [...TOKEN_KINDS], tokenModifiers: [...TOKEN_MODIFIERS] }),
    provideDocumentSemanticTokens(model) {
      const text = model.getValue();
      let tokens = highlight(text);
      if (tokens) lastGood.set(model, { text, tokens });
      else {
        const prev = lastGood.get(model);
        tokens = prev ? carryOver(prev.text, prev.tokens, text) : [];
      }
      return { data: encode(model, tokens) };
    },
    releaseDocumentSemanticTokens() {},
  });

  defineThemes();
}

/** Keep tokens before and after the changed region, shifted by the edit's length delta. */
function carryOver(oldText: string, tokens: HighlightToken[], text: string): HighlightToken[] {
  let prefix = 0;
  const max = Math.min(oldText.length, text.length);
  while (prefix < max && oldText.charCodeAt(prefix) === text.charCodeAt(prefix)) prefix++;
  let suffix = 0;
  while (suffix < max - prefix && oldText.charCodeAt(oldText.length - 1 - suffix) === text.charCodeAt(text.length - 1 - suffix)) suffix++;
  const oldChangeEnd = oldText.length - suffix;
  const delta = text.length - oldText.length;
  const out: HighlightToken[] = [];
  for (const t of tokens) {
    if (t.end <= prefix) out.push(t);
    else if (t.start >= oldChangeEnd) out.push({ ...t, start: t.start + delta, end: t.end + delta });
  }
  return out;
}

function encode(model: monaco.editor.ITextModel, tokens: HighlightToken[]): Uint32Array {
  const data: number[] = [];
  let prevLine = 0;
  let prevChar = 0;
  for (const t of tokens) {
    // Monaco semantic tokens may not span lines; split multi-line tokens.
    const startPos = model.getPositionAt(t.start);
    const endPos = model.getPositionAt(t.end);
    for (let line = startPos.lineNumber; line <= endPos.lineNumber; line++) {
      const from = line === startPos.lineNumber ? startPos.column - 1 : 0;
      const to = line === endPos.lineNumber ? endPos.column - 1 : model.getLineLength(line);
      if (to <= from) continue;
      const l = line - 1;
      data.push(l - prevLine, l === prevLine ? from - prevChar : from, to - from, TOKEN_KINDS.indexOf(t.kind), t.declaration ? 1 : 0);
      prevLine = l;
      prevChar = from;
    }
  }
  return new Uint32Array(data);
}

// ─── Themes (colours echo the hex map's category palette) ─────────────────

function defineThemes() {
  const rules = (dark: boolean): monaco.editor.ITokenThemeRule[] => {
    const c = dark
      ? { kw: "c792ea", str: "c3e88d", com: "6b7a90", type: "7fd1ff", ns: "ffcb6b", iface: "f78c6c", fn: "82aaff", prop: "eeffff", param: "f3b8a0", ev: "ff79c6", v: "a6e3a1", em: "f5c2e7", op: "89ddff" }
      : { kw: "7c3aed", str: "4d7c0f", com: "8a94a6", type: "0369a1", ns: "b45309", iface: "c2410c", fn: "1d4ed8", prop: "1f2937", param: "9a3412", ev: "be185d", v: "15803d", em: "a21caf", op: "0e7490" };
    return [
      { token: "keyword", foreground: c.kw, fontStyle: "bold" },
      { token: "comment", foreground: c.com, fontStyle: "italic" },
      { token: "string", foreground: c.str },
      { token: "string.invalid", foreground: c.str, fontStyle: "underline" },
      { token: "operator", foreground: c.op },
      { token: "type", foreground: c.type },
      { token: "namespace", foreground: c.ns },
      { token: "class", foreground: c.ns },
      { token: "interface", foreground: c.iface },
      { token: "function", foreground: c.fn },
      { token: "parameter", foreground: c.param },
      { token: "property", foreground: c.prop },
      { token: "event", foreground: c.ev },
      { token: "variable", foreground: c.v },
      { token: "enumMember", foreground: c.em },
      ...["type", "namespace", "class", "interface", "function", "event", "variable", "enumMember", "property"].map((t) => ({
        token: `${t}.declaration`,
        fontStyle: "bold",
      })),
    ];
  };
  monaco.editor.defineTheme("hexspec-dark", { base: "vs-dark", inherit: true, rules: rules(true), colors: { "editor.background": "#0c1120", "editorGutter.background": "#0c1120", "editorLineNumber.foreground": "#4a5677", "editor.lineHighlightBackground": "#141b2e", "editor.selectionBackground": "#2a3760" } });
}
