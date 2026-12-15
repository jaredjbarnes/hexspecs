import { createRoot } from "react-dom/client";
import { App } from "./app";
import { AppPresenter } from "./presenters/app_presenter";
import { devServerClient } from "./spec_client";
import "./styles.css";

const app = new AppPresenter(devServerClient);
createRoot(document.getElementById("root")!).render(<App app={app} />);
