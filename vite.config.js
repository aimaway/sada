import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "localhost",
    port: 3000,
    strictPort: true,
    hmr: {
      port: 3000,
    },
  },
  // `vite preview` sert le build avec l'API sur le même domaine, comme en production.
  preview: { proxy: { "/api": "http://localhost:8000" } },
});
