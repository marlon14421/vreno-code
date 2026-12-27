/**
 * Vite setup for the interface, matching the port and browser targets of the desktop shell.
 */

import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: { target: "es2023" },
  test: { css: { include: /designs\.css/ } },
  resolve: { alias: { "@": resolve(import.meta.dirname, "./src") } },
})
