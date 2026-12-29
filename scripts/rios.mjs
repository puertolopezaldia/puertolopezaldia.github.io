/*
  ACTUALIZA rios.json: los ríos, quebradas y canales que tiene OpenStreetMap.

  Uso (desde la carpeta del proyecto):   node scripts/rios.mjs

  La página no le pide los ríos a OpenStreetMap en cada visita, porque su servicio (Overpass) es
  gratuito y deja de responder con unas pocas personas a la vez. Usa la copia que guarda este programa.
  Los ríos casi no cambian: basta con ejecutarlo cuando alguien agregue uno en openstreetmap.org.
*/
import fs from "node:fs";

globalThis.window ??= {};
await import("../js/config.js");
const z = globalThis.window.CONFIG.ZONA;
const consulta = '[out:json][timeout:60];way["waterway"~"^(river|stream|canal|drain)$"](' + [z.sur, z.oeste, z.norte, z.este].join(",") + ");out geom;";

const respuesta = await fetch("https://overpass-api.de/api/interpreter", {
  method: "POST", body: new URLSearchParams({ data: consulta }), signal: AbortSignal.timeout(90000),
  headers: { "User-Agent": "pagina-comunitaria-puerto-lopez" }
}).catch(() => null);
if (!respuesta || !respuesta.ok) {
  console.error("OpenStreetMap no respondió" + (respuesta ? " (código " + respuesta.status + ")" : "") + ". Intenta otra vez en unos minutos. rios.json quedó como estaba.");
  process.exit(1);
}
const tramos = (await respuesta.json()).elements.filter((e) => e.geometry && e.tags && e.tags.waterway).map((e) => ({
  tipo: e.tags.waterway,
  nombre: e.tags.name || "",
  puntos: e.geometry.filter(Boolean).map((p) => [+p.lat.toFixed(5), +p.lon.toFixed(5)])
}));
if (!tramos.length) { console.error("Llegó una lista vacía. rios.json quedó como estaba."); process.exit(1); }

const archivo = new URL("../rios.json", import.meta.url);
const antes = JSON.parse(fs.readFileSync(archivo, "utf8")).tramos.length;
fs.writeFileSync(archivo, '{"fuente":"OpenStreetMap, licencia ODbL (openstreetmap.org/copyright)","fecha":"' + new Date().toISOString().slice(0, 10) + '","tramos":[\n' +
  tramos.map((t) => JSON.stringify(t)).join(",\n") + "\n]}\n");
console.log("Listo: " + tramos.length + " tramos (antes había " + antes + "). Falta subir rios.json a GitHub.");
