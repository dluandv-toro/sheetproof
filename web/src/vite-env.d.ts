/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_ENGINE_DEFAULT?: "server" | "browser";
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
