import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    // `npm run dev:webapp` + `wrangler dev` side by side: API calls go to the local Worker.
    proxy: { "/api": "http://localhost:8787", "/media/tg": "http://localhost:8787" },
  },
});
