import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { specServer } from "./spec_server";

// HEXSPEC_DIR points at the folder of .hex files to view (default: <repo>/spec).
const specDir = resolve(process.env.HEXSPEC_DIR ?? resolve(__dirname, "../../spec"));

export default defineConfig({
  plugins: [react(), specServer(specDir)],
});
