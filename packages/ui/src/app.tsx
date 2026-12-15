import { BodyText, Button, HBody, Header, HStack, Page, Theme, Title, VBody } from "@j13b/ui";
import { midnightStyleSheet } from "@j13b/ui/themes/midnight";
import { useSignalValue } from "./hooks/use_signal_value";
import type { AppPresenter, Mode } from "./presenters/app_presenter";
import { Breadcrumb } from "./views/breadcrumb";
import { DetailPanel } from "./views/detail_panel";
import { EditArea } from "./views/edit_area";
import { FlowLevelView } from "./views/flow_level";
import { HexCanvas } from "./views/hex_canvas";
import { Splitter } from "./views/splitter";
import { spanOfSelection } from "./views/type_links";

const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: "view", label: "View", hint: "Navigate systems and diagrams" },
  { value: "edit", label: "Edit", hint: "Edit the spec for where you are" },
];

/**
 * One header, one place to look. Everything is reached by drilling through the
 * map (systems → members → diagrams); View/Edit switches between seeing that
 * level and editing its spec text.
 */
export function App({ app }: { app: AppPresenter }) {
  const mode = useSignalValue(app.modeBroadcast);
  const load = useSignalValue(app.workspace.loadBroadcast);
  const model = useSignalValue(app.workspace.modelBroadcast);
  const selection = useSignalValue(app.canvas.selectionBroadcast);
  const flow = useSignalValue(app.canvas.flowBroadcast);
  const scope = useSignalValue(app.canvas.scopeBroadcast);
  const diagnostics = useSignalValue(app.workspace.diagnosticsBroadcast);
  const detailWidth = useSignalValue(app.detailWidthBroadcast);
  const errors = diagnostics.filter((d) => d.severity === "error").length;

  return (
    <Theme styleSheets={[midnightStyleSheet]} className="app theme-midnight">
      <Page>
        <Header className="app-header">
          <HStack gap="16px" vAlign="center" width="fill">
            <Title size="sm" className="brand">
              <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 2 21 7v10l-9 5-9-5V7z" fill="none" stroke="currentColor" strokeWidth="2" />
              </svg>
              Hexspec
            </Title>
            {load.status === "ready" && <Breadcrumb canvas={app.canvas} model={model} />}
            <HStack width="fill" />
            {load.status === "ready" && (
              <Button hierarchy="tertiary" onClick={() => app.setMode("edit")} title={load.dir}>
                {errors > 0 ? `⚠ ${errors} error${errors > 1 ? "s" : ""}` : `${model.systems.length} systems`}
              </Button>
            )}
            {mode === "view" && scope === null && (
              <Button hierarchy="tertiary" onClick={() => app.workspace.resetLayout()} title="Forget dragged positions and auto-layout">
                Auto layout
              </Button>
            )}
            <div className="mode-switch" role="radiogroup" aria-label="Mode">
              {MODES.map((m) => (
                <button key={m.value} type="button" role="radio" aria-checked={mode === m.value} title={m.hint} className={mode === m.value ? "is-active" : ""} onClick={() => app.setMode(m.value)}>
                  {m.label}
                </button>
              ))}
            </div>
          </HStack>
        </Header>
        <HBody>
          <VBody className="main-area">
            {load.status === "loading" && <BodyText className="centered">Loading spec…</BodyText>}
            {load.status === "error" && <BodyText className="centered">{load.message}</BodyText>}
            {load.status === "ready" &&
              (mode === "edit" ? (
                <EditArea app={app} model={model} />
              ) : flow ? (
                <FlowLevelView canvas={app.canvas} model={model} />
              ) : (
                <HexCanvas
                  canvas={app.canvas}
                  model={model}
                  onReveal={(sel) => {
                    // A click drills in; a double-click edits its spec text.
                    const span = spanOfSelection(model, sel);
                    if (span) app.revealSource(span);
                  }}
                />
              ))}
          </VBody>
          {selection && (
            <>
              <Splitter side="end" width={detailWidth} label="Resize details" onResize={(w) => app.resizePanel("detail", w)} onReset={() => app.resetPanel("detail")} />
              <DetailPanel app={app} model={model} selection={selection} />
            </>
          )}
        </HBody>
      </Page>
    </Theme>
  );
}
