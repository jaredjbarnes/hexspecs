import type { SpecModel } from "@hexspec/lang";
import { useState } from "react";
import { useSignalValue } from "../hooks/use_signal_value";
import type { WorkspacePresenter } from "../presenters/workspace_presenter";

interface TreeNode {
  name: string;
  path: string;
  folders: TreeNode[];
  files: string[];
}

/** Build a folder tree from file paths plus (possibly empty) folder paths. */
function buildTree(files: string[], folders: string[]): TreeNode {
  const root: TreeNode = { name: "", path: "", folders: [], files: [] };
  const folderAt = (path: string): TreeNode => {
    if (!path) return root;
    let node = root;
    let at = "";
    for (const part of path.split("/")) {
      at = at ? `${at}/${part}` : part;
      let next = node.folders.find((f) => f.name === part);
      if (!next) {
        next = { name: part, path: at, folders: [], files: [] };
        node.folders.push(next);
        node.folders.sort((a, b) => a.name.localeCompare(b.name));
      }
      node = next;
    }
    return node;
  };
  for (const f of folders) folderAt(f);
  for (const file of files) {
    const i = file.lastIndexOf("/");
    folderAt(i < 0 ? "" : file.slice(0, i)).files.push(file);
  }
  return root;
}

type Draft = { kind: "file" | "folder"; parent: string } | null;

/**
 * The .hex files in the spec folder, as a tree. New files and folders go in the
 * selected folder (or next to the open file).
 */
export function FileBrowser({ workspace, model, width }: { workspace: WorkspacePresenter; model: SpecModel; width: number }) {
  const files = useSignalValue(workspace.filesBroadcast);
  const folders = useSignalValue(workspace.foldersBroadcast);
  const active = useSignalValue(workspace.activeFileBroadcast);
  const diagnostics = useSignalValue(workspace.diagnosticsBroadcast);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [folder, setFolder] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(null);

  const tree = buildTree(Object.keys(files), folders);
  // Where "+ File" / "+ Folder" put things: the clicked folder, else the open file's folder.
  const target = folder ?? (active?.includes("/") ? active.slice(0, active.lastIndexOf("/")) : "");
  const errorsIn = (path: string) => diagnostics.some((d) => d.severity === "error" && d.span.file === path);

  const start = (kind: "file" | "folder") => {
    setDraft({ kind, parent: target });
    if (target) setClosed((c) => new Set([...c].filter((p) => p !== target)));
  };

  const toggle = (path: string) => {
    setFolder(path);
    setClosed((c) => {
      const next = new Set(c);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const renderFolder = (node: TreeNode, depth: number): React.ReactNode => (
    <>
      {draft && draft.parent === node.path && (
        <DraftRow
          depth={depth}
          kind={draft.kind}
          onCancel={() => setDraft(null)}
          onSubmit={(name) => {
            const path = node.path ? `${node.path}/${name}` : name;
            const error = draft.kind === "file" ? workspace.createFile(path) : workspace.createFolder(path);
            if (!error) {
              setDraft(null);
              if (draft.kind === "folder") setFolder(path);
            }
            return error;
          }}
        />
      )}
      {node.folders.map((f) => {
        const open = !closed.has(f.path);
        return (
          <div key={f.path} role="group">
            <button
              type="button"
              className={`tree-row tree-folder${folder === f.path ? " is-target" : ""}`}
              style={{ paddingLeft: 8 + depth * 14 }}
              aria-expanded={open}
              onClick={() => toggle(f.path)}
            >
              <span className="tree-caret" aria-hidden="true">
                {open ? "▾" : "▸"}
              </span>
              <span className="tree-icon" aria-hidden="true">
                ▤
              </span>
              {f.name}
            </button>
            {open && renderFolder(f, depth + 1)}
          </div>
        );
      })}
      {node.files.map((path) => {
        const defines = model.systems.filter((s) => s.file === path && !s.parent).map((s) => s.name);
        return (
          <button
            key={path}
            type="button"
            className={`tree-row tree-file${path === active ? " is-active" : ""}`}
            style={{ paddingLeft: 22 + depth * 14 }}
            onClick={() => {
              setFolder(null);
              workspace.openFile(path);
            }}
            title={defines.length ? `Defines ${defines.join(", ")}` : "No systems (shared types)"}
          >
            <span className="tree-icon is-hex" aria-hidden="true">
              ⬡
            </span>
            <span className="tree-name">{path.split("/").pop()}</span>
            {errorsIn(path) && (
              <span className="tree-error" aria-label="has errors">
                ●
              </span>
            )}
          </button>
        );
      })}
    </>
  );

  return (
    <nav className="file-browser" aria-label="Spec files" style={{ width }}>
      <div className="file-browser-bar">
        <button type="button" className={`file-browser-root${folder === "" ? " is-target" : ""}`} onClick={() => setFolder("")} title="Add new files at the top level">
          Spec files
        </button>
        <button type="button" onClick={() => start("file")} title={`New .hex file in ${target || "the spec folder"}`}>
          + File
        </button>
        <button type="button" onClick={() => start("folder")} title={`New folder in ${target || "the spec folder"}`}>
          + Folder
        </button>
      </div>
      <div className="file-tree">{renderFolder(tree, 0)}</div>
    </nav>
  );
}

function DraftRow({ depth, kind, onSubmit, onCancel }: { depth: number; kind: "file" | "folder"; onSubmit: (name: string) => string | null; onCancel: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="tree-draft"
      style={{ paddingLeft: 8 + depth * 14 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim()) return onCancel();
        setError(onSubmit(value.trim()));
      }}
    >
      <span className="tree-icon" aria-hidden="true">
        {kind === "file" ? "⬡" : "▤"}
      </span>
      <input
        // biome-ignore lint/a11y/noAutofocus: the row appears because the user asked to name something
        autoFocus
        value={value}
        placeholder={kind === "file" ? "name.hex" : "folder name"}
        aria-label={kind === "file" ? "New file name" : "New folder name"}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        onBlur={() => !value.trim() && onCancel()}
      />
      {error && (
        <span className="tree-draft-error" role="alert">
          {error}
        </span>
      )}
    </form>
  );
}
