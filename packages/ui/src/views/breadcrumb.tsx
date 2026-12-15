import type { SpecModel } from "@hexspec/lang";
import { useSignalValue } from "../hooks/use_signal_value";
import type { CanvasPresenter } from "../presenters/canvas_presenter";

/** Where you are: All systems › Orders › Checkout › checkout, with a way back up. */
export function Breadcrumb({ canvas, model }: { canvas: CanvasPresenter; model: SpecModel }) {
  const scope = useSignalValue(canvas.scopeBroadcast);
  const flow = useSignalValue(canvas.flowBroadcast);
  const trail: { name: string; label: string }[] = [];
  for (let s = model.systems.find((x) => x.name === scope); s; s = s.parent ? model.systems.find((x) => x.name === s!.parent) : undefined) {
    trail.unshift({ name: s.name, label: s.localName });
  }
  return (
    <nav className="hex-breadcrumb" aria-label="Drill-down path">
      {scope !== null && (
        <button type="button" className="crumb-up" onClick={() => canvas.up()} title="Up a level (Backspace)">
          ← Up
        </button>
      )}
      {scope === null ? (
        <span className="crumb is-current" aria-current="page">
          All systems
        </span>
      ) : (
        <button type="button" className="crumb" onClick={() => canvas.home()}>
          All systems
        </button>
      )}
      {trail.map((t, i) => {
        const current = !flow && i === trail.length - 1;
        return (
          <span key={t.name} className="crumb-step">
            <span className="crumb-sep" aria-hidden="true">
              ›
            </span>
            {current ? (
              <span className="crumb is-current" aria-current="page">
                {t.label}
              </span>
            ) : (
              <button type="button" className="crumb" onClick={() => canvas.select({ kind: "system", system: t.name })}>
                {t.label}
              </button>
            )}
          </span>
        );
      })}
      {flow && (
        <span className="crumb-step">
          <span className="crumb-sep" aria-hidden="true">
            ›
          </span>
          <span className="crumb is-current" aria-current="page">
            {flow.member}
          </span>
        </span>
      )}
    </nav>
  );
}
