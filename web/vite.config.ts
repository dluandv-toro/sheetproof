import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const backendUrl = (process.env.BACKEND_URL ?? "http://127.0.0.1:8000").replace(
  /\/+$/,
  "",
);

function silenceDuckdbWasmSourcemaps(): Plugin {
  return {
    name: "silence-duckdb-wasm-sourcemaps",
    apply: "serve",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("@duckdb/duckdb-wasm")) return null;
      if (!code.includes("sourceMappingURL=")) return null;
      const cleaned = code.replace(/\/\/# sourceMappingURL=.*$/gm, "");
      return { code: cleaned, map: { mappings: "" } };
    },
  };
}

export default defineConfig({
  base: "/",
  plugins: [silenceDuckdbWasmSourcemaps(), react(), tailwindcss()],
  optimizeDeps: {
    exclude: ["@duckdb/duckdb-wasm"],
  },
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: backendUrl,
        changeOrigin: false,
        timeout: 300_000,
        proxyTimeout: 300_000,
      },
    },
  },
  build: {
    outDir: "dist",
  },
});
