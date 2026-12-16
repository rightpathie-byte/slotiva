import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./theme/fonts";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { getLang } from "./texts";
import { routeFromHash } from "./lib/launch";
import { initTelegram } from "./lib/telegram";
import { applyTheme } from "./theme/applyTelegramTheme";

// telegram-web-app.js has already read its launch params from the hash; leave only our route there.
history.replaceState(null, "", `${location.pathname}${location.search}#${routeFromHash(location.hash)}`);
document.documentElement.lang = getLang();
initTelegram(applyTheme);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
