import type { Diagnostic, Span } from "@hexspec/lang";
import { useEffect, useRef } from "react";
import { installHexspec, LANGUAGE_ID, monaco } from "../editor/monaco_setup";
import { useSignalValue } from "../hooks/use_signal_value";
import type { WorkspacePresenter } from "../presenters/workspace_presenter";

interface Props {
  workspace: WorkspacePresenter;
  /** Show only these lines of the file (e.g. one system); the rest is folded away. */
  only?: Span;
}

/** Monaco can hide line ranges; the method exists on the editor but is not in the public typings. */
type HidingEditor = monaco.editor.IStandaloneCodeEditor & { setHiddenAreas?: (ranges: monaco.IRange[]) => void };

/** Monaco editor over the spec files: one model per file, diagnostics as markers. */
export function SpecEditor({ workspace, only }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelsRef = useRef(new Map<string, monaco.editor.ITextModel>());
  const applyingRef = useRef(false);

  const files = useSignalValue(workspace.filesBroadcast);
  const active = useSignalValue(workspace.activeFileBroadcast);
  const diagnostics = useSignalValue(workspace.diagnosticsBroadcast);
  const reveal = useSignalValue(workspace.revealBroadcast);

  // Create the editor once.
  useEffect(() => {
    installHexspec();
    const editor = monaco.editor.create(hostRef.current!, {
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      lineNumbersMinChars: 3,
      tabSize: 2,
      scrollBeyondLastLine: false,
      wordWrap: "on",
      renderWhitespace: "none",
      "semanticHighlighting.enabled": true,
      theme: "hexspec-dark",
    });
    editorRef.current = editor;
    const models = modelsRef.current;
    return () => {
      editor.dispose();
      for (const m of models.values()) m.dispose();
      models.clear();
      editorRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep one model per file in step with the workspace (external edits included).
  useEffect(() => {
    const models = modelsRef.current;
    for (const [path, text] of Object.entries(files)) {
      let model = models.get(path);
      if (!model) {
        model = monaco.editor.createModel(text, LANGUAGE_ID, monaco.Uri.parse(`hexspec:///${path}`));
        const m = model;
        m.onDidChangeContent(() => {
          if (!applyingRef.current) workspace.edit(path, m.getValue());
        });
        models.set(path, model);
      } else if (model.getValue() !== text) {
        // Changed outside the editor (e.g. Claude saved the file): replace as an undoable edit.
        applyingRef.current = true;
        model.pushEditOperations([], [{ range: model.getFullModelRange(), text }], () => null);
        applyingRef.current = false;
      }
    }
    for (const [path, model] of models) {
      if (!(path in files)) {
        model.dispose();
        models.delete(path);
      }
    }
  }, [files, workspace]);

  useEffect(() => {
    const editor = editorRef.current;
    const model = active ? modelsRef.current.get(active) : undefined;
    if (editor && model && editor.getModel() !== model) editor.setModel(model);
  }, [active, files]);

  useEffect(() => {
    for (const [path, model] of modelsRef.current) {
      monaco.editor.setModelMarkers(model, "hexspec", diagnostics.filter((d) => d.span.file === path).map((d) => marker(model, d)));
    }
  }, [diagnostics, files]);

  // Limit the view to one construct: hide the lines before and after it.
  useEffect(() => {
    const editor = editorRef.current as HidingEditor | null;
    const model = editor?.getModel();
    if (!editor?.setHiddenAreas || !model) return;
    if (!only || only.file !== active) return editor.setHiddenAreas([]);
    const first = model.getPositionAt(only.start).lineNumber;
    const last = model.getPositionAt(only.end).lineNumber;
    const hidden: monaco.IRange[] = [];
    if (first > 1) hidden.push(new monaco.Range(1, 1, first - 1, 1));
    if (last < model.getLineCount()) hidden.push(new monaco.Range(last + 1, 1, model.getLineCount(), 1));
    editor.setHiddenAreas(hidden);
    editor.revealLineNearTop(first);
  }, [only?.file, only?.start, only?.end, active, files]);

  // Reveal requests from the map / detail panel / diagnostics list.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !reveal) return;
    const model = modelsRef.current.get(reveal.span.file);
    if (!model) return;
    if (editor.getModel() !== model) editor.setModel(model);
    const start = model.getPositionAt(reveal.span.start);
    const end = model.getPositionAt(reveal.span.end);
    const range = new monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column);
    editor.setSelection(range);
    editor.revealRangeNearTopIfOutsideViewport(range, monaco.editor.ScrollType.Smooth);
    editor.focus();
  }, [reveal]);

  return <div ref={hostRef} className="spec-editor" />;
}

function marker(model: monaco.editor.ITextModel, d: Diagnostic): monaco.editor.IMarkerData {
  const start = model.getPositionAt(d.span.start);
  const end = model.getPositionAt(Math.max(d.span.end, d.span.start + 1));
  return {
    severity: d.severity === "error" ? monaco.MarkerSeverity.Error : d.severity === "warning" ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info,
    message: d.message,
    startLineNumber: start.lineNumber,
    startColumn: start.column,
    endLineNumber: end.lineNumber,
    endColumn: end.column,
  };
}
