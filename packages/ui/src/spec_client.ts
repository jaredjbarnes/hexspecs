import type { Axial } from "./layout/hex";

export interface SpecSnapshot {
  dir: string;
  files: Record<string, string>;
  /** Folders under the spec root, empty ones included. */
  folders?: string[];
  layout: Record<string, Axial>;
}

export interface SpecChange {
  path: string;
  content: string | null;
}

/** Talks to the dev-server plugin in spec_server.ts. */
export interface SpecClient {
  load(): Promise<SpecSnapshot>;
  save(path: string, content: string): Promise<void>;
  onChange(callback: (change: SpecChange) => void): void;
  createFolder(path: string): Promise<void>;
  onFolder(callback: (change: { path: string; deleted: boolean }) => void): void;
}

export const LAYOUT_PATH = ".layout.json";

export const devServerClient: SpecClient = {
  async load() {
    const res = await fetch("/__hexspec/files");
    if (!res.ok) throw new Error(`Could not load spec files: ${res.status}`);
    return res.json();
  },
  async save(path, content) {
    const res = await fetch(`/__hexspec/file?path=${encodeURIComponent(path)}`, { method: "PUT", body: content });
    if (!res.ok) throw new Error(await res.text());
  },
  onChange(callback) {
    import.meta.hot?.on("hexspec:changed", callback);
  },
  async createFolder(path) {
    const res = await fetch(`/__hexspec/folder?path=${encodeURIComponent(path)}`, { method: "POST" });
    if (!res.ok) throw new Error(await res.text());
  },
  onFolder(callback) {
    import.meta.hot?.on("hexspec:folder", callback);
  },
};
