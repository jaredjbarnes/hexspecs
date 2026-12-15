import type { Span, SpecModel } from "@hexspec/lang";
import { useEffect } from "react";
import { useSignalValue } from "../hooks/use_signal_value";
import type { AppPresenter } from "../presenters/app_presenter";
import { FileBrowser } from "./file_browser";
import { SpecEditor } from "./spec_editor";
import { Splitter } from "./splitter";

/**
 * Edit mode: the spec text for wherever you are on the map.
 *  - top level: the whole open file (pick any file in the browser on the left);
 *  - inside a system: only that system's text (its own file, or its block in
 *    the orchestrator's file);
 *  - inside a diagram: only that diagram's text.
 */
export function EditArea({ app, model }: { app: AppPresenter; model: SpecModel }) {
  const workspace = app.workspace;
  const scope = useSignalValue(app.canvas.scopeBroadcast);
  const flow = useSignalValue(app.canvas.flowBroadcast);
  const files = useSignalValue(workspace.filesBroadcast);
  const active = useSignalValue(workspace.activeFileBroadcast);
  const diagnostics = useSignalValue(workspace.diagnosticsBroadcast);
  const filesWidth = useSignalValue(app.filesWidthBroadcast);
  const system = scope ? model.systems.find((s) => s.name === scope) : undefined;

  // What to show: a diagram's text, a system's text, or a whole file.
  let only: Span | undefined;
  let title = active ?? "";
  if (flow?.diagram.kind === "behavior") only = model.behaviors[flow.diagram.index]?.span;
  else if (flow?.diagram.kind === "sequence") only = model.sequences[flow.diagram.index]?.span;
  else if (flow?.diagram.kind === "machine") only = model.machines[flow.diagram.index]?.span;
  if (flow && only) title = `${flow.member} · ${only.file}`;
  else if (system) {
    // A top-level system alone in its file shows the whole file (imports, connects, flows);
    // a nested system, or one sharing its file, shows just its block.
    const alone = !system.parent && model.systems.filter((s) => !s.parent && s.file === system.file).length === 1;
    only = alone ? undefined : system.span;
    title = `${system.localName} · ${system.file}`;
  }
  const file = only?.file ?? system?.file;
  // Opening another file from the browser shows that whole file instead.
  const elsewhere = active != null && file != null && active !== file;
  if (elsewhere) {
    only = undefined;
    title = active;
  }

  // Moving to a new system or diagram opens its file.
  useEffect(() => {
    if (file && file !== workspace.activeFileBroadcast.get()) workspace.openFile(file);
  }, [file, workspace]);

  const shownFile = elsewhere ? active : file;
  const shown = diagnostics.filter((d) => !shownFile || d.span.file === shownFile);

  return (
    <div className="edit-area">
      <div className="edit-body">
        <FileBrowser workspace={workspace} model={model} width={filesWidth} />
        <Splitter side="start" width={filesWidth} label="Resize file browser" onResize={(w) => app.resizePanel("files", w)} onReset={() => app.resetPanel("files")} />
        <div className="edit-main">
          <div className="edit-title">
            <span>{scope === null || elsewhere ? active : title}</span>
            {only && <span className="edit-scope-note">only this {flow ? "diagram" : "system"} is shown</span>}
          </div>
          <SpecEditor workspace={workspace} only={only} />
          <div className="diagnostics" role="log" aria-label="Diagnostics">
            {shown.length === 0 ? (
              <div className="diagnostic ok">✓ No problems</div>
            ) : (
              shown.map((d, i) => (
                <button key={i} type="button" className={`diagnostic ${d.severity}`} onClick={() => workspace.reveal(d.span)}>
                  <span className="diagnostic-pos">
                    {d.span.file}:{d.line}:{d.column}
                  </span>
                  {d.message}
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
