import fs from "node:fs";
import path from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import type { Connect } from "vite";

function localFeed(env: Record<string, string>): Plugin {
  const root = process.cwd();
  const feedPath = path.resolve(root, env.INVENTORY_FEED_PATH || "public/data/inventory.json");
  const localConfig = path.resolve(root, env.WAREHOUSES_CONFIG || "config/warehouses.local.json");
  const exampleConfig = path.resolve(root, "config/warehouses.example.json");

  const attach = (middlewares: Connect.Server) => {
    middlewares.use((req, res, next) => {
      const url = req.url?.split("?")[0];
      if (url === "/data/inventory.json") {
        if (!fs.existsSync(feedPath)) {
          res.statusCode = 404;
          res.setHeader("Cache-Control", "no-store");
          res.end();
          return;
        }
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        fs.createReadStream(feedPath).pipe(res);
        return;
      }
      if (url === "/config/warehouses.json" || url === "/config/warehouses.example.json") {
        const file =
          url === "/config/warehouses.example.json"
            ? exampleConfig
            : fs.existsSync(localConfig)
              ? localConfig
              : exampleConfig;
        if (!fs.existsSync(file)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        fs.createReadStream(file).pipe(res);
        return;
      }
      next();
    });
  };

  return {
    name: "inventory-localhost-feed",
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), localFeed(env)],
    server: { host: "127.0.0.1", port: 3001, strictPort: true },
    preview: { host: "127.0.0.1", port: 3001, strictPort: true },
  };
});
