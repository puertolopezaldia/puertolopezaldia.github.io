// Servidor sencillo para ver la página en tu computadora:
//   node pruebas/servidor.mjs   →   http://localhost:4173/PuertoLopez/
// Sirve la página dentro de una subcarpeta, igual que GitHub Pages.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE = "/PuertoLopez/";
const PUERTO = Number(process.env.PUERTO || 4173);
const TIPOS = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8"
};

http.createServer((pedido, respuesta) => {
  const ruta = decodeURIComponent(new URL(pedido.url, "http://x").pathname);
  const responder = (codigo, tipo, cuerpo) => {
    respuesta.writeHead(codigo, { "content-type": tipo, "cache-control": "max-age=600" });
    respuesta.end(cuerpo);
  };
  if (!ruta.startsWith(BASE)) return responder(404, "text/plain; charset=utf-8", "La página está en " + BASE);
  const archivo = path.join(RAIZ, ruta.slice(BASE.length) || "index.html");
  const tipo = TIPOS[path.extname(archivo)];
  if (!archivo.startsWith(RAIZ) || !tipo) return responder(404, "text/plain; charset=utf-8", "No existe");
  fs.readFile(archivo, (error, cuerpo) => (error ? responder(404, "text/plain; charset=utf-8", "No existe") : responder(200, tipo, cuerpo)));
}).listen(PUERTO, () => console.log("Página lista en http://localhost:" + PUERTO + BASE));
