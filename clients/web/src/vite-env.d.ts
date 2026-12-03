/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" builds the static demo that serves a bundled snapshot (src/demo). */
  readonly VITE_STATIC_DEMO?: string;
}
