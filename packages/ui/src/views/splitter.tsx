import { useRef } from "react";

interface Props {
  /** Which panel this resizes: "start" (left of the handle) grows to the right, "end" (right of it) grows to the left. */
  side: "start" | "end";
  width: number;
  onResize: (width: number) => void;
  onReset: () => void;
  label: string;
}

const KEY_STEP = 24;

/** A vertical drag handle between two panels. Double-click resets; arrow keys nudge. */
export function Splitter({ side, width, onResize, onReset, label }: Props) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const sign = side === "start" ? 1 : -1;

  return (
    <div
      className="splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, width };
        document.body.classList.add("is-resizing");
      }}
      onPointerMove={(e) => {
        if (drag.current) onResize(drag.current.width + sign * (e.clientX - drag.current.x));
      }}
      onPointerUp={() => {
        drag.current = null;
        document.body.classList.remove("is-resizing");
      }}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") onResize(width - sign * KEY_STEP);
        else if (e.key === "ArrowRight") onResize(width + sign * KEY_STEP);
        else return;
        e.preventDefault();
      }}
    />
  );
}
