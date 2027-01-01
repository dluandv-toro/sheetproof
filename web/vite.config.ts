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
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vendor-react",
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 40,
            },
            {
              name: "vendor-tanstack",
              test: /[\\/]node_modules[\\/]@tanstack[\\/]/,
              priority: 35,
            },
            {
              name: "vendor-motion",
              test: /[\\/]node_modules[\\/](motion|framer-motion)[\\/]/,
              priority: 30,
            },
            {
              name: "vendor-charts",
              test: /[\\/]node_modules[\\/](recharts|victory-vendor|d3-|internmap|delaunator|robust-predicates|es-toolkit|decimal\.js-light|redux|@reduxjs|reselect|immer|react-is)/,
              priority: 26,
            },
            {
              name: "vendor-markdown",
              test: /[\\/]node_modules[\\/](react-markdown|remark-|rehype-|unified|micromark|mdast-|hast-|unist-|vfile|property-information|comma-separated-tokens|space-separated-tokens|decode-named-character-reference|character-entities|devlop|trim-lines|ccount|escape-string-regexp|markdown-table|longest-streak)/,
              priority: 25,
            },
            {
              name: "vendor-codemirror",
              test: /[\\/]node_modules[\\/](@codemirror|@lezer|style-mod|w3c-keyname|crelt)[\\/]/,
              priority: 25,
            },
            {
              name: "vendor-duckdb",
              test: /[\\/]node_modules[\\/]@duckdb[\\/]/,
              priority: 25,
            },
            {
              name: "vendor-arrow",
              test: /[\\/]node_modules[\\/](apache-arrow|flatbuffers|tslib)[\\/]/,
              priority: 24,
            },
            {
              name: "vendor-ui",
              test: /[\\/]node_modules[\\/](@base-ui|lucide-react|class-variance-authority)[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
});
