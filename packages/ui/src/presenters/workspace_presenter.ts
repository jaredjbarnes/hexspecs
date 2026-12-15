import { buildWorkspace, type Diagnostic, type SpecModel, type Span } from "@hexspec/lang";
import { type IBroadcast, Signal } from "@j13b/state";
import type { Axial } from "../layout/hex";
import { LAYOUT_PATH, type SpecChange, type SpecClient } from "../spec_client";

export type LoadState = { status: "loading" } | { status: "ready"; dir: string } | { status: "error"; message: string };

const SAVE_DELAY_MS = 400;

/**
 * Owns the spec files: their text, the parsed model and diagnostics, and the
 * pinned map positions. Text is the source of truth; the model is derived.
 * While a file has a syntax error the model keeps that file's last good
 * version, so the map doesn't flicker away as you type.
 */
export class WorkspacePresenter {
  /** A request to show a span in the editor; the nonce makes repeat clicks re-reveal. */
  private _revealSignal = new Signal<{ span: Span; nonce: number } | null>(null);
  private _loadSignal = new Signal<LoadState>({ status: "loading" });
  private _filesSignal = new Signal<Record<string, string>>({});
  private _activeFileSignal = new Signal<string | null>(null);
  private _modelSignal = new Signal<SpecModel>(buildWorkspace({}).model);
  private _diagnosticsSignal = new Signal<Diagnostic[]>([]);
  private _layoutSignal = new Signal<Record<string, Axial>>({});
  private _foldersSignal = new Signal<string[]>([]);

  private _lastGood: Record<string, string> = {};
  private _saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Content we wrote ourselves, so the echo from the file watcher is ignored. */
  private _written = new Map<string, string>();

  constructor(private _client: SpecClient) {
    _client.onChange((change) => this._onExternalChange(change));
    _client.onFolder(({ path, deleted }) =>
      this._foldersSignal.transform((list) => (deleted ? list.filter((f) => f !== path && !f.startsWith(`${path}/`)) : list.includes(path) ? list : [...list, path].sort())),
    );
  }

  get loadBroadcast(): IBroadcast<LoadState> {
    return this._loadSignal.broadcast;
  }
  get filesBroadcast(): IBroadcast<Record<string, string>> {
    return this._filesSignal.broadcast;
  }
  get activeFileBroadcast(): IBroadcast<string | null> {
    return this._activeFileSignal.broadcast;
  }
  get modelBroadcast(): IBroadcast<SpecModel> {
    return this._modelSignal.broadcast;
  }
  get diagnosticsBroadcast(): IBroadcast<Diagnostic[]> {
    return this._diagnosticsSignal.broadcast;
  }
  /** Folders under the spec root, including empty ones you just made. */
  get foldersBroadcast(): IBroadcast<string[]> {
    return this._foldersSignal.broadcast;
  }
  get layoutBroadcast(): IBroadcast<Record<string, Axial>> {
    return this._layoutSignal.broadcast;
  }

  async load(): Promise<void> {
    try {
      const snap = await this._client.load();
      this._filesSignal.set(snap.files);
      this._layoutSignal.set(snap.layout ?? {});
      this._foldersSignal.set(snap.folders ?? []);
      this._activeFileSignal.set(Object.keys(snap.files)[0] ?? null);
      this._rebuild();
      this._loadSignal.set({ status: "ready", dir: snap.dir });
    } catch (e) {
      this._loadSignal.set({ status: "error", message: String(e) });
    }
  }

  get revealBroadcast(): IBroadcast<{ span: Span; nonce: number } | null> {
    return this._revealSignal.broadcast;
  }

  /** Open the span's file and ask the editor to select it. */
  reveal(span: Span): void {
    this._activeFileSignal.set(span.file);
    this._revealSignal.set({ span, nonce: Date.now() });
  }

  openFile(path: string): void {
    this._activeFileSignal.set(path);
  }

  /** Called as the user types. Rebuilds immediately, saves after a pause. */
  edit(path: string, content: string): void {
    this._filesSignal.transform((files) => ({ ...files, [path]: content }));
    this._rebuild();
    this._scheduleSave(path, content);
  }

  /**
   * Make a new spec file (path relative to the spec root, e.g. "orders/returns.hex")
   * and open it. Returns an error message instead if the name is unusable.
   */
  createFile(path: string): string | null {
    const clean = normalizePath(path.endsWith(".hex") ? path : `${path}.hex`);
    if (!clean) return "Use letters, digits, - and _ in names, separated by /";
    if (clean in this._filesSignal.get()) return `${clean} already exists`;
    const name = clean.split("/").pop()!.replace(/\.hex$/, "");
    const system = name.replace(/(^|[-_])(\w)/g, (_, __, c: string) => c.toUpperCase());
    const content = `# ${system}: what it owns and why.\n\nsystem ${system} "Describe what ${system} is responsible for" {\n}\n`;
    this._filesSignal.transform((files) => ({ ...files, [clean]: content }));
    const dir = clean.split("/").slice(0, -1).join("/");
    if (dir) this._addFolders(dir);
    this._activeFileSignal.set(clean);
    this._rebuild();
    this._written.set(clean, content);
    this._client.save(clean, content).catch((e) => console.error(`[hexspec] could not create ${clean}`, e));
    return null;
  }

  /** Make a folder under the spec root. Returns an error message if the name is unusable. */
  createFolder(path: string): string | null {
    const clean = normalizePath(path);
    if (!clean) return "Use letters, digits, - and _ in names, separated by /";
    if (this._foldersSignal.get().includes(clean)) return `${clean} already exists`;
    this._addFolders(clean);
    this._client.createFolder(clean).catch((e) => console.error(`[hexspec] could not create folder ${clean}`, e));
    return null;
  }

  private _addFolders(dir: string): void {
    const parts = dir.split("/");
    const all = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
    this._foldersSignal.transform((list) => [...new Set([...list, ...all])].sort());
  }

  pin(name: string, cell: Axial): void {
    this._layoutSignal.transform((layout) => ({ ...layout, [name]: cell }));
    this._scheduleSave(LAYOUT_PATH, `${JSON.stringify(this._layoutSignal.get(), null, 2)}\n`);
  }

  resetLayout(): void {
    this._layoutSignal.set({});
    this._scheduleSave(LAYOUT_PATH, "{}\n");
  }

  dispose(): void {
    for (const t of this._saveTimers.values()) clearTimeout(t);
    this._revealSignal.dispose();
    this._loadSignal.dispose();
    this._filesSignal.dispose();
    this._activeFileSignal.dispose();
    this._modelSignal.dispose();
    this._diagnosticsSignal.dispose();
    this._layoutSignal.dispose();
    this._foldersSignal.dispose();
  }

  private _rebuild(): void {
    const files = this._filesSignal.get();
    const current = buildWorkspace(files);
    let model = current.model;
    if (current.failed.length > 0) {
      const fallback = { ...files };
      for (const path of current.failed) {
        if (this._lastGood[path] != null) fallback[path] = this._lastGood[path];
        else delete fallback[path];
      }
      model = buildWorkspace(fallback).model;
    }
    for (const path of Object.keys(files)) {
      if (!current.failed.includes(path)) this._lastGood[path] = files[path];
    }
    this._modelSignal.set(model);
    this._diagnosticsSignal.set(current.diagnostics);
  }

  private _scheduleSave(path: string, content: string): void {
    clearTimeout(this._saveTimers.get(path));
    this._saveTimers.set(
      path,
      setTimeout(() => {
        this._saveTimers.delete(path);
        this._written.set(path, content);
        this._client.save(path, content).catch((e) => console.error(`[hexspec] save failed for ${path}`, e));
      }, SAVE_DELAY_MS),
    );
  }

  private _onExternalChange({ path, content }: SpecChange): void {
    if (content != null && this._written.get(path) === content) return;
    if (this._saveTimers.has(path)) return; // local edits pending win
    if (path === LAYOUT_PATH) {
      this._layoutSignal.set(content ? JSON.parse(content) : {});
      return;
    }
    this._filesSignal.transform((files) => {
      const next = { ...files };
      if (content == null) delete next[path];
      else next[path] = content;
      return next;
    });
    if (content == null && this._activeFileSignal.get() === path) {
      this._activeFileSignal.set(Object.keys(this._filesSignal.get())[0] ?? null);
    }
    if (this._activeFileSignal.get() == null && content != null) this._activeFileSignal.set(path);
    this._rebuild();
  }
}

/** "a/b.hex" style paths only: safe segments, no "..", no leading dot. */
export function normalizePath(path: string): string | null {
  const parts = path.trim().replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length === 0) return null;
  return parts.every((p) => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(p) && p !== "..") ? parts.join("/") : null;
}
