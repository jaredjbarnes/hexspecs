import { type IBroadcast, Signal } from "@j13b/state";
import type { Span } from "@hexspec/lang";
import type { SpecClient } from "../spec_client";
import { CanvasPresenter } from "./canvas_presenter";
import { browserHistory, type HistoryLike, Router } from "./router";
import { WorkspacePresenter } from "./workspace_presenter";

/** View: navigate the map and diagrams. Edit: the spec text for wherever you are. */
export type Mode = "view" | "edit";

export type Panel = "detail" | "files";
export const PANEL_DEFAULTS: Record<Panel, number> = { detail: 420, files: 240 };
const PANEL_MIN: Record<Panel, number> = { detail: 260, files: 170 };
const PANEL_MAX_FRACTION = 0.6; // of the window width

function storedWidth(panel: Panel, fallback: number): number {
  const v = Number(localStorage.getItem(`hexspec:width:${panel}`));
  return Number.isFinite(v) && v >= PANEL_MIN[panel] ? v : fallback;
}

export class AppPresenter {
  private _modeSignal = new Signal<Mode>("view");
  private _detailWidthSignal = new Signal<number>(storedWidth("detail", PANEL_DEFAULTS.detail));
  private _filesWidthSignal = new Signal<number>(storedWidth("files", PANEL_DEFAULTS.files));

  readonly workspace: WorkspacePresenter;
  readonly canvas: CanvasPresenter;
  /** Back/forward and links: the URL follows where you are. */
  private _router: Router;
  private _loadSubscription: { unsubscribe(): void };

  constructor(client: SpecClient, history: HistoryLike = browserHistory) {
    this.workspace = new WorkspacePresenter(client);
    this.canvas = new CanvasPresenter(this.workspace);
    this._router = new Router(
      () => ({
        mode: this._modeSignal.get(),
        scope: this.canvas.scopeBroadcast.get(),
        selection: this.canvas.selectionBroadcast.get(),
        flow: this.canvas.flowBroadcast.get(),
      }),
      (place) => {
        this._modeSignal.set(place.mode);
        this.canvas.restore(place.scope, place.selection, place.flow);
      },
      [this._modeSignal.broadcast, this.canvas.scopeBroadcast, this.canvas.selectionBroadcast, this.canvas.flowBroadcast],
      history,
    );
    // Open the place in the URL once there is a model to open it in.
    this._loadSubscription = this.workspace.loadBroadcast.subscribe((state) => {
      if (state.status === "ready") {
        this._loadSubscription.unsubscribe();
        this._router.start();
      }
    });
    void this.workspace.load();
  }

  get modeBroadcast(): IBroadcast<Mode> {
    return this._modeSignal.broadcast;
  }
  get detailWidthBroadcast(): IBroadcast<number> {
    return this._detailWidthSignal.broadcast;
  }
  get filesWidthBroadcast(): IBroadcast<number> {
    return this._filesWidthSignal.broadcast;
  }

  setMode(mode: Mode): void {
    this._modeSignal.set(mode);
  }

  /** Resize a side panel, clamped so the map always keeps some room. Remembered across reloads. */
  resizePanel(panel: Panel, width: number): void {
    const min = PANEL_MIN[panel];
    const max = Math.max(min, window.innerWidth * (panel === "files" ? 0.4 : PANEL_MAX_FRACTION));
    const clamped = Math.round(Math.min(max, Math.max(min, width)));
    (panel === "files" ? this._filesWidthSignal : this._detailWidthSignal).set(clamped);
    localStorage.setItem(`hexspec:width:${panel}`, String(clamped));
  }

  resetPanel(panel: Panel): void {
    this.resizePanel(panel, PANEL_DEFAULTS[panel]);
  }

  /** Edit a construct's spec text: switches to Edit and selects it. */
  revealSource(span: Span): void {
    this._modeSignal.set("edit");
    this.workspace.reveal(span);
  }

  dispose(): void {
    this._router.dispose();
    this._loadSubscription.unsubscribe();
    this.canvas.dispose();
    this.workspace.dispose();
    this._modeSignal.dispose();
    this._detailWidthSignal.dispose();
    this._filesWidthSignal.dispose();
  }
}
