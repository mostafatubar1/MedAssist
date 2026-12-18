import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    proxy: {
      // API routes include a resource namespace. Keep /api/client.js in Vite's module graph.
      "^/(?:api/[^/?]+/|(?:health|ready|openapi\\.json)(?:\\?|$))": "http://127.0.0.1:8000",
    },
  },
});
