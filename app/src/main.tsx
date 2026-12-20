import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// No browser right-click menu (Back, Reload, Print…) anywhere in Irish, except
// in text fields, where it gives cut/copy/paste. Irish's own menus still open
// where it has them (accounts, games, presets).
document.addEventListener("contextmenu", (e) => {
  const t = e.target as HTMLElement | null;
  if (t?.closest("input, textarea, [contenteditable=true]")) return;
  e.preventDefault();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
