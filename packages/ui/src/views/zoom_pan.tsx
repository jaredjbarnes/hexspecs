import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

interface View {
  x: number;
  y: number;
  scale: number;
}

const MIN = 0.2;
const MAX = 4;
const PAD = 32;

/**
 * Wheel to zoom at the cursor, drag to pan, and the same − / % / + / Fit
 * buttons as the map. Fits its content whenever `fitKey` changes.
 * Clicks still reach the content unless the pointer moved (a pan).
 */
export function ZoomPan({ children, fitKey }: { children: ReactNode; fitKey: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const fit = useCallback(() => {
    const host = hostRef.current;
    const content = contentRef.current;
    if (!host || !content) return;
    const w = content.scrollWidth || 1;
    const h = content.scrollHeight || 1;
    const scale = Math.min(1.5, Math.max(MIN, Math.min((host.clientWidth - PAD * 2) / w, (host.clientHeight - PAD * 2) / h)));
    setView({ scale, x: (host.clientWidth - w * scale) / 2, y: Math.max(PAD, (host.clientHeight - h * scale) / 2) });
  }, []);

  useLayoutEffect(() => {
    fit();
  }, [fitKey, fit]);

  useEffect(() => {
    const host = hostRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = host.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(() => fit());
    ro.observe(host);
    // Diagrams lay out asynchronously: fit again once their real size is known.
    if (contentRef.current) ro.observe(contentRef.current);
    return () => {
      host.removeEventListener("wheel", onWheel);
      ro.disconnect();
    };
  }, [fit]);

  const zoomAt = (px: number, py: number, factor: number) =>
    setView((v) => {
      const scale = Math.min(MAX, Math.max(MIN, v.scale * factor));
      const k = scale / v.scale;
      return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  const zoomCenter = (factor: number) => {
    const host = hostRef.current!;
    zoomAt(host.clientWidth / 2, host.clientHeight / 2, factor);
  };

  return (
    <div
      ref={hostRef}
      className="zoom-pan"
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as Element).closest(".hex-zoom")) return;
        drag.current = { x: e.clientX, y: e.clientY, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        const dy = e.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 4) return;
        if (!d.moved) (e.currentTarget as Element).setPointerCapture(e.pointerId);
        d.moved = true;
        d.x = e.clientX;
        d.y = e.clientY;
        setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
      }}
      onPointerUp={() => {
        suppressClick.current = drag.current?.moved ?? false;
        drag.current = null;
      }}
      onClickCapture={(e) => {
        // A drag that ends over a node is a pan, not a click on it.
        if (suppressClick.current) {
          e.stopPropagation();
          suppressClick.current = false;
        }
      }}
    >
      <div ref={contentRef} className="zoom-pan-content" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
        {children}
      </div>
      <div className="hex-zoom" role="group" aria-label="Zoom">
        <button type="button" onClick={() => zoomCenter(1 / 1.25)} aria-label="Zoom out">
          −
        </button>
        <span>{Math.round(view.scale * 100)}%</span>
        <button type="button" onClick={() => zoomCenter(1.25)} aria-label="Zoom in">
          +
        </button>
        <button type="button" onClick={fit} title="Fit to window">
          Fit
        </button>
      </div>
    </div>
  );
}
