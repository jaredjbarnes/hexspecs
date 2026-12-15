import { describe, expect, test } from "vitest";
import { normalizePath, WorkspacePresenter } from "../src/presenters/workspace_presenter";
import type { SpecClient } from "../src/spec_client";

function fakeClient() {
  const saved: Record<string, string> = {};
  const folders: string[] = [];
  const client: SpecClient = {
    load: async () => ({ dir: "spec", files: { "billing.hex": "system Billing {\n}\n" }, folders: [], layout: {} }),
    save: async (path, content) => {
      saved[path] = content;
    },
    onChange: () => {},
    createFolder: async (path) => {
      folders.push(path);
    },
    onFolder: () => {},
  };
  return { client, saved, folders };
}

describe("creating spec files and folders", () => {
  test("paths stay inside the spec folder", () => {
    expect(normalizePath("orders/returns.hex")).toBe("orders/returns.hex");
    expect(normalizePath(" a//b ")).toBe("a/b");
    expect(normalizePath("../etc")).toBeNull();
    expect(normalizePath(".hidden")).toBeNull();
    expect(normalizePath("has space")).toBeNull();
  });

  test("a new file gets a system skeleton, opens, saves, and adds its folders", async () => {
    const { client, saved } = fakeClient();
    const ws = new WorkspacePresenter(client);
    await ws.load();
    expect(ws.createFile("orders/returns")).toBeNull();
    expect(ws.activeFileBroadcast.get()).toBe("orders/returns.hex");
    expect(saved["orders/returns.hex"]).toContain("system Returns");
    expect(ws.foldersBroadcast.get()).toEqual(["orders"]);
    expect(ws.diagnosticsBroadcast.get()).toEqual([]);
    expect(ws.createFile("orders/returns.hex")).toMatch(/already exists/);
  });

  test("folders can be made empty", async () => {
    const { client, folders } = fakeClient();
    const ws = new WorkspacePresenter(client);
    await ws.load();
    expect(ws.createFolder("payments/providers")).toBeNull();
    expect(ws.foldersBroadcast.get()).toEqual(["payments", "payments/providers"]);
    expect(folders).toEqual(["payments/providers"]);
    expect(ws.createFolder("bad name")).toMatch(/letters/);
  });
});
