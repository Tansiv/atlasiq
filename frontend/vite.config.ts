import path from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const projectRoot = path.resolve(__dirname, "..");
  const env = loadEnv(mode, projectRoot, "PORT");
  const backendPort = Number(process.env.PORT ?? env.PORT ?? 3000);
  if (!Number.isInteger(backendPort) || backendPort < 1 || backendPort > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  const backendTarget = `http://127.0.0.1:${backendPort}`;

  return {
    root: __dirname,
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      proxy: { "/api": backendTarget, "/health": backendTarget },
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (/\/node_modules\/(recharts|d3-[^/]+|victory-vendor)\//.test(id)) return "charts";
            if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "react-vendor";
            if (id.includes("/node_modules/lucide-react/")) return "icons";
          },
        },
      },
    },
  };
});
