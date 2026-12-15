// Dev-server plugin: serves the spec folder to the UI, writes edits back, and
// pushes file changes (from Claude, an editor, git) to the browser over HMR.
import { promises as fs } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";

const LAYOUT_FILE = ".layout.json";
const isSpecFile = (p: string) => p.endsWith(".hex") || p.endsWith(LAYOUT_FILE);

async function listHex(dir: string, root = dir): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || (entry.name.startsWith(".") && entry.isDirectory())) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listHex(full, root)));
    else if (entry.name.endsWith(".hex")) out.push(relative(root, full).split(sep).join("/"));
  }
  return out.sort();
}

/** Every folder under the spec root (relative, "/"-separated), empty ones included. */
async function listDirs(dir: string, root = dir): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    out.push(relative(root, full).split(sep).join("/"), ...(await listDirs(full, root)));
  }
  return out.sort();
}

/** A folder name segment: letters, digits, dash, underscore, dot (not leading). */
const SAFE_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;

export function specServer(specDir: string): Plugin {
  const inside = (rel: string) => {
    const full = resolve(specDir, rel);
    return full.startsWith(specDir + sep) && isSpecFile(full) ? full : null;
  };
  const insideDir = (rel: string) => {
    if (!rel.split("/").every((seg) => SAFE_SEGMENT.test(seg))) return null;
    const full = resolve(specDir, rel);
    return full.startsWith(specDir + sep) ? full : null;
  };

  return {
    name: "hexspec-spec-server",
    configureServer(server) {
      server.watcher.add(specDir);

      const notify = async (file: string, deleted = false) => {
        const full = resolve(file);
        if (!full.startsWith(specDir + sep) || !isSpecFile(full)) return;
        const path = relative(specDir, full).split(sep).join("/");
        const content = deleted ? null : await fs.readFile(full, "utf8").catch(() => null);
        server.ws.send({ type: "custom", event: "hexspec:changed", data: { path, content } });
      };
      server.watcher.on("add", (f) => notify(f));
      server.watcher.on("change", (f) => notify(f));
      server.watcher.on("unlink", (f) => notify(f, true));
      const notifyDir = (dir: string, deleted = false) => {
        const full = resolve(dir);
        if (!full.startsWith(specDir + sep)) return;
        const path = relative(specDir, full).split(sep).join("/");
        if (path.split("/").some((seg) => seg.startsWith(".") || seg === "node_modules")) return;
        server.ws.send({ type: "custom", event: "hexspec:folder", data: { path, deleted } });
      };
      server.watcher.on("addDir", (d) => notifyDir(d));
      server.watcher.on("unlinkDir", (d) => notifyDir(d, true));

      server.middlewares.use("/__hexspec", async (req, res) => {
        try {
          const url = new URL(req.url ?? "/", "http://local");
          if (req.method === "GET" && url.pathname === "/files") {
            const files: Record<string, string> = {};
            for (const p of await listHex(specDir)) files[p] = await fs.readFile(join(specDir, p), "utf8");
            const layout = await fs.readFile(join(specDir, LAYOUT_FILE), "utf8").catch(() => "{}");
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify({ dir: specDir, files, folders: await listDirs(specDir), layout: JSON.parse(layout) }));
            return;
          }
          if (req.method === "PUT" && url.pathname === "/file") {
            const full = inside(url.searchParams.get("path") ?? "");
            if (!full) {
              res.statusCode = 400;
              res.end("path must be a .hex or .layout.json file inside the spec folder");
              return;
            }
            let body = "";
            for await (const chunk of req) body += chunk;
            await fs.mkdir(dirname(full), { recursive: true });
            await fs.writeFile(full, body, "utf8");
            res.end("ok");
            return;
          }
          if (req.method === "POST" && url.pathname === "/folder") {
            const full = insideDir(url.searchParams.get("path") ?? "");
            if (!full) {
              res.statusCode = 400;
              res.end("folder names may use letters, digits, - _ and . and must stay inside the spec folder");
              return;
            }
            await fs.mkdir(full, { recursive: true });
            res.end("ok");
            return;
          }
          res.statusCode = 404;
          res.end("not found");
        } catch (e) {
          res.statusCode = 500;
          res.end(String(e));
        }
      });
    },
  };
}
