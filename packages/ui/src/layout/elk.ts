import ELK from "elkjs/lib/elk.bundled.js";
import { useEffect, useState } from "react";

// elkjs (Eclipse Layout Kernel) only places boxes and routes lines.
// We still draw everything ourselves, so the theme and click targets stay ours.

export interface ElkLabel {
  text: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
}
export interface ElkPoint {
  x: number;
  y: number;
}
export interface ElkSection {
  startPoint: ElkPoint;
  endPoint: ElkPoint;
  bendPoints?: ElkPoint[];
}
export interface ElkEdge {
  id: string;
  sources: string[];
  targets: string[];
  labels?: ElkLabel[];
  sections?: ElkSection[];
}
export interface ElkNode {
  id: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  children?: ElkNode[];
  edges?: ElkEdge[];
  labels?: ElkLabel[];
  ports?: { id: string; x?: number; y?: number; width?: number; height?: number }[];
  layoutOptions?: Record<string, string>;
}

const elk = new ELK();

/** Coordinates come back absolute (root-relative), so nested nodes draw flat. */
const ROOT_COORDS = { "org.eclipse.elk.json.shapeCoords": "ROOT", "org.eclipse.elk.json.edgeCoords": "ROOT" };

/** Lays out `graph`; null until done. Never returns a layout of an older graph. */
export function useElkLayout(graph: ElkNode | null): ElkNode | null {
  const [laid, setLaid] = useState<{ source: ElkNode; result: ElkNode } | null>(null);
  useEffect(() => {
    if (!graph) return;
    let live = true;
    elk
      .layout({ ...graph, layoutOptions: { ...ROOT_COORDS, ...graph.layoutOptions } } as never)
      .then((g: unknown) => live && setLaid({ source: graph, result: g as ElkNode }))
      .catch((e) => console.error("[hexspec] layout failed", e));
    return () => {
      live = false;
    };
  }, [graph]);
  return laid && laid.source === graph ? laid.result : null;
}

/** Every node in the tree, parents before children. */
export function allNodes(n: ElkNode): ElkNode[] {
  return [n, ...(n.children ?? []).flatMap(allNodes)];
}

/** An orthogonal route as an SVG path with softly rounded corners. */
export function routePath(s: ElkSection, radius = 6): string {
  const pts = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint];
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const r = Math.min(radius, Math.hypot(b.x - a.x, b.y - a.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
    const p1 = toward(b, a, r);
    const p2 = toward(b, c, r);
    d += ` L${p1.x},${p1.y} Q${b.x},${b.y} ${p2.x},${p2.y}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${last.x},${last.y}`;
}

function toward(from: ElkPoint, to: ElkPoint, dist: number): ElkPoint {
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: from.x + ((to.x - from.x) / len) * dist, y: from.y + ((to.y - from.y) / len) * dist };
}

/** Rough text width for sizing boxes before layout. */
export function textWidth(text: string, size = 13, mono = false): number {
  return text.length * size * (mono ? 0.6 : 0.56);
}

export function wrap(text: string, max: number, maxLines = 4): string[] {
  const lines: string[] = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    if ((line + " " + w).trim().length > max && line) {
      lines.push(line);
      line = w;
    } else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] += "…";
  }
  return lines;
}
