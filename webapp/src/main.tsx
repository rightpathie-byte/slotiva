import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./theme/fonts";
import "./index.css";
import { App } from "./App";
import { lang } from "./texts";
import { initTelegram } from "./lib/telegram";
import { applyTheme } from "./theme/applyTelegramTheme";

document.documentElement.lang = lang;
initTelegram(() => applyTheme("powder"));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
