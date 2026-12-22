import { readFile, writeFile } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { wgslVitePlugin } from "vgpu/client";
import { parseEdits } from "./src/app/scene-edits.ts";
import { offline } from "./vite/offline.ts";
import { PHONE_PORT, ownCertificate, phoneDoor } from "./vite/phone.ts";

async function body(req: IncomingMessage): Promise<string> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 5e5) throw new Error("demasiado largo");
  }
  return text;
}

/**
 * El editor de la escena guarda en `escena.json`, en la raíz del proyecto. En la versión
 * publicada van las luces y los lugares, pero no los comentarios.
 */
function sceneFile(): Plugin {
  let path = "";
  const read = async () => {
    const text = await readFile(path, "utf8").catch((error) => {
      if (error.code === "ENOENT") return "{}";
      throw error;
    });
    return parseEdits(JSON.parse(text));
  };
  return {
    name: "escena",
    configResolved(config) {
      path = resolve(config.root, "escena.json");
    },
    configureServer(server) {
      server.middlewares.use("/escena.json", async (req, res, next) => {
        const reply = (status: number, value: unknown) => {
          res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
          res.end(JSON.stringify(value));
        };
        try {
          if (req.method === "GET") return reply(200, await read());
          if (req.method !== "PUT") return next();
          // Sólo la propia página escribe: otro sitio abierto en el navegador no puede.
          const own = req.headers.origin && new URL(req.headers.origin).host === req.headers.host;
          if (!own || !req.headers["content-type"]?.startsWith("application/json")) return reply(403, {});
          await writeFile(path, `${JSON.stringify(parseEdits(JSON.parse(await body(req))), null, 2)}\n`);
          reply(200, {});
        } catch (error) {
          server.config.logger.error(`escena.json: ${(error as Error).message}`);
          reply(500, {});
        }
      });
    },
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: "escena.json", source: JSON.stringify({ ...(await read()), notes: [] }) });
    },
  };
}

export default defineConfig(({ mode, command }) => ({
  base: "./",
  // `npm run celular`: abierto a la red de casa, y sin recargarle la página a quien está jugando.
  ...(mode === "celular" && command === "serve"
    ? { cacheDir: "node_modules/.vite-celular", server: { port: PHONE_PORT, strictPort: true, host: "0.0.0.0", allowedHosts: [".local"], https: ownCertificate(), hmr: false, ws: false } }
    : { server: { port: 5350, strictPort: true, host: "127.0.0.1" } }),
  build: { target: "esnext" },
  worker: { format: "es" },
  plugins: [wgslVitePlugin(), sceneFile(), phoneDoor(), offline()],
}));
