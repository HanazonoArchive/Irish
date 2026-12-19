import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// One version for everything: the one in tauri.conf.json (also used by the MSI).
import tauriConf from "./src-tauri/tauri.conf.json" with { type: "json" };
const version = tauriConf.version;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
});
