// Ayudas para las pruebas: internet simulado y revisiones que se repiten.
// Ninguna prueba sale a internet: si la página pide algo no previsto, la prueba falla.
import { test as base, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crearSupabase, conectar, URL_FALSA, CLAVE_PUBLICA } from "./supabase-falso.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.resolve(AQUI, "..");
export const leer = (nombre) => fs.readFileSync(path.join(AQUI, "datos", nombre), "utf8");
export const leerJSON = (nombre) => JSON.parse(leer(nombre));

// El día de las pruebas: jueves 24 de diciembre de 2026, 07:10 en Ecuador
export const AHORA = "2026-12-24T07:10:00-05:00";

// Un cuadrito gris de 1×1 en lugar de los mosaicos del mapa
const MOSAICO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mM8c+bMfwAGgAL+nM0kQwAAAABJRU5ErkJggg==", "base64");
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
export const responder = (ruta, datos, codigo = 200) => ruta.fulfill({
  status: codigo, headers: { ...CORS, "content-type": "application/json" },
  body: typeof datos === "string" ? datos : JSON.stringify(datos)
});

const SIN_CLAVES = { SUPABASE_URL: "", SUPABASE_CLAVE: "", VAPID_PUBLICA: "", TELEGRAM_CANAL: "" };

/*
  Prepara internet simulado para una página o un contexto.
  opciones:
    fallas   lista de servicios caídos: "clima", "mar", "marExtra", "rios", "unpkg" (el sitio de Leaflet), "leaflet"
             (ese sitio y también nuestra copia). Se puede cambiar durante la prueba
    manual   objeto que reemplaza a datos.json
    config   valores que se cambian en js/config.js
    supabase el Supabase de mentira (fixture "supabase"); sin él, la página queda en modo de demostración
    hora     otra hora para el reloj
    relojVivo  el reloj parte de esa hora y camina, como el de verdad. Lo normal es que quede quieto
    mar3d    deja que la portada pinte el mar completo. Lo normal es que quede el sencillo: el otro gasta
             mucho procesador y ya se revisa aparte, en escena.spec.mjs
*/
export async function simular(destino, pagina, opciones = {}) {
  // Las claves de verdad que haya en js/config.js nunca se usan en las pruebas: así no tocan la base real
  opciones = { ...opciones, config: { ...SIN_CLAVES, ...(opciones.supabase && { SUPABASE_URL: URL_FALSA, SUPABASE_CLAVE: CLAVE_PUBLICA }), ...opciones.config } };
  const s = { fallas: new Set(opciones.fallas || []), errores: [], desconocidas: [], pedidos: [], permitirErrores: [], ...opciones, manual: opciones.manual || leerJSON("manual.json") };
  s.fallas = new Set(opciones.fallas || []);

  // Todas las respuestas simuladas se cortan juntas cuando la prueba apaga internet
  const rutear = (que, atender) => destino.route(que, (ruta) => (s.sinInternet ? ruta.abort("internetdisconnected") : atender(ruta)));

  const servicio = (nombre, contenido) => async (ruta) => {
    s.pedidos.push(nombre);
    if (s.fallas.has(nombre)) return ruta.abort("internetdisconnected");
    if (s.fallas.has(nombre + ":500")) return responder(ruta, { error: true }, 500);
    return responder(ruta, typeof contenido === "function" ? contenido(ruta.request()) : contenido);
  };
  // Lo que no esté en esta lista se anota y se bloquea. "blob:" es la vista previa de la foto: no sale del celular
  await rutear((url) => url.hostname !== "localhost" && url.protocol !== "blob:", (ruta) => { s.desconocidas.push(ruta.request().url()); return ruta.abort(); });
  await rutear("https://unpkg.com/leaflet@1.9.4/dist/*", (ruta) => {
    if (s.fallas.has("leaflet") || s.fallas.has("unpkg")) return ruta.abort("internetdisconnected");
    const archivo = path.basename(new URL(ruta.request().url()).pathname);
    return ruta.fulfill({ status: 200, path: path.join(AQUI, "node_modules/leaflet/dist", archivo), headers: { ...CORS, "content-type": archivo.endsWith(".css") ? "text/css" : "text/javascript" } });
  });
  await rutear("https://tile.openstreetmap.org/**", (ruta) => {
    s.pedidos.push("mosaico");
    return s.fallas.has("mosaicos") ? ruta.abort("internetdisconnected")
      : ruta.fulfill({ status: 200, body: MOSAICO, headers: { ...CORS, "content-type": "image/png", "cache-control": "max-age=604800" } });
  });
  await rutear("https://api.open-meteo.com/**", servicio("clima", () => s.clima || leer("clima.json")));
  await rutear("https://marine-api.open-meteo.com/**", (ruta) => (ruta.request().url().includes("wave_height")
    ? servicio("mar", () => s.mar || leer("mar.json")) : servicio("marExtra", leer("mar_opcional.json")))(ruta));
  await rutear("**/PuertoLopez/rios.json", servicio("rios", leer("rios.json")));
  await rutear("**/PuertoLopez/leaflet/*", (ruta) => (s.fallas.has("leaflet") ? ruta.abort("internetdisconnected") : ruta.fallback()));
  await rutear("**/PuertoLopez/datos.json", (ruta) => (s.fallas.has("manual") ? ruta.abort("internetdisconnected") : responder(ruta, s.manual)));
  const original = fs.readFileSync(path.join(RAIZ, "js/config.js"), "utf8");
  await rutear("**/js/config.js", (ruta) => ruta.fulfill({
    status: 200, headers: { "content-type": "text/javascript; charset=utf-8" },
    body: original + "\nObject.assign(window.CONFIG, " + JSON.stringify(opciones.config) + ");"
  }));

  if (opciones.supabase) {
    opciones.supabase.desfase = new Date(opciones.hora || AHORA).getTime() - Date.now();
    await conectar(destino, opciones.supabase);
  }

  vigilar(pagina, s);
  if (!opciones.mar3d) await destino.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (tipo, ...resto) { return tipo === "webgl" ? null : original.call(this, tipo, ...resto); };
  });
  if (opciones.relojVivo) await pagina.addInitScript((inicio) => {
    const Real = Date, corrido = inicio - Real.now();
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + corrido); } static now() { return Real.now() + corrido; } };
  }, new Date(opciones.hora || AHORA).getTime());
  else await pagina.clock.setFixedTime(new Date(opciones.hora || AHORA));
  return s;
}

// Apaga o prende internet como en la vida real: ni la página ni sw.js pueden salir
export async function internet(context, s, prendido) {
  s.cortado = true;                          // desde aquí se aceptan los avisos de red en la consola
  s.sinInternet = !prendido;
  if (s.supabase) s.supabase.cortado = !prendido;
  await context.setOffline(!prendido);
}

// Anota cualquier error que aparezca en la consola
export function vigilar(pagina, s) {
  pagina.on("console", (m) => { if (m.type() === "error") s.errores.push(m.text()); });
  pagina.on("pageerror", (e) => s.errores.push("Error en el código: " + e.message));
}

// La consola debe quedar limpia. Cuando la prueba corta internet a propósito, el navegador
// anota que no pudo cargar algo (cada uno con sus palabras): eso es lo único que se acepta.
const SIN_RED = /Failed to load resource|ERR_INTERNET_DISCONNECTED|ERR_FAILED|CORS request did not succeed|computed hash is “47DEQpj8HBSa/;   // esa huella es la de un archivo vacío
export function revisarConsola(s) {
  const graves = s.errores.filter((t) => !(s.cortado && SIN_RED.test(t)));
  expect(graves, "errores en la consola").toEqual([]);
  expect(s.desconocidas, "pedidos a sitios no previstos").toEqual([]);
}

export const test = base.extend({
  // Un Supabase de mentira por cada proceso de pruebas; se vacía antes de cada prueba
  baseDeDatos: [async ({}, usar) => { const s = await crearSupabase(); await usar(s); await s.bd.close(); }, { scope: "worker" }],
  supabase: async ({ baseDeDatos }, usar) => { await baseDeDatos.limpiar(); await usar(baseDeDatos); },

  // Uso: const s = await abrir({ fallas: ["clima"] });
  abrir: async ({ page }, usar) => {
    let s = null;
    await usar(async (opciones = {}) => {
      s = await simular(page.context(), page, opciones);
      s.cortado = !!(opciones.fallas && opciones.fallas.length);
      await page.goto(opciones.ruta || "./");
      if (!opciones.sinEsperar) await expect(page.locator("#estado-datos")).toHaveText(/Actualizado hoy|sin conexión|No pudimos|no se pudo|Falta una parte/);
      return s;
    });
    if (s) revisarConsola(s);
  }
});
export { expect };

/*
  Reportar una calle como lo haría un vecino: toca el mapa, toca "Reportar esta calle" y
  responde una pregunta por pantalla. Lo que se pase en "datos" cambia lo normal. Con
  "lugar: null" sigue con el lugar que ya estaba marcado. Se queda en el último paso.
*/
export const pasoActual = (page, n) => expect(page.locator("#paso-cual")).toHaveText("Paso " + n + " de 5");
export const siguiente = (page) => page.getByRole("button", { name: "Siguiente" }).click();
export async function llenar(page, datos = {}) {
  const d = { lugar: { x: 60, y: 250 }, calle: "Calle de prueba, frente al parque", tipo: "Inundada", gravedad: "No se puede", ...datos };
  if (d.lugar) { await page.locator("#lienzo").click({ position: d.lugar }); await expect(page.locator(".pin")).toBeVisible(); }
  if (await page.locator("#reportar-ventana").isVisible()) await siguiente(page);
  else await page.getByRole("button", { name: "Reportar esta calle" }).click();
  await pasoActual(page, 2);
  await page.getByLabel("Calle o referencia").fill(d.calle);
  await siguiente(page); await pasoActual(page, 3);
  await page.locator(".opcion", { hasText: d.tipo }).click(); await pasoActual(page, 4);      // al tocar una respuesta, pasa solo
  await page.locator(".gravedad", { hasText: d.gravedad }).click(); await pasoActual(page, 5);
  if (d.detalle) await page.locator("#detalle").fill(d.detalle);
  if (d.foto) { await page.locator("#foto").setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: d.foto }); await expect(page.locator("#vista-previa")).toBeVisible(); }
}
export const enviar = (page) => page.getByRole("button", { name: "Enviar reporte" }).click();
export async function cerrarVentana(page) {
  await page.locator("#cerrar-reportar").click();
  await expect(page.locator("#reportar-ventana")).toBeHidden();
}

/*
  Revisa el contraste de todos los textos visibles (norma AA).
  Devuelve la lista de los que no cumplen, para que el error diga cuáles son.
*/
export function textosConPocoContraste(page, zona = "body") {
  return page.evaluate((sel) => {
    // Al pasar de día a noche los colores cambian de a poco: se miden cuando ya cambiaron
    for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
    const lienzo = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const leerColor = (c) => { lienzo.clearRect(0, 0, 1, 1); lienzo.fillStyle = "#000"; lienzo.fillStyle = c; lienzo.fillRect(0, 0, 1, 1); const d = lienzo.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const mezclar = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
    const luz = (c) => { const v = c.slice(0, 3).map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const fondoDe = (el) => { const capas = []; for (let e = el; e; e = e.parentElement) { const c = leerColor(getComputedStyle(e).backgroundColor); if (c[3] > 0) capas.push(c); if (c[3] === 1) break; } return capas.reverse().reduce((abajo, arriba) => mezclar(arriba, abajo), [255, 255, 255, 1]); };
    const malos = [];
    const caminar = document.createTreeWalker(document.querySelector(sel), NodeFilter.SHOW_TEXT);
    while (caminar.nextNode()) {
      const nodo = caminar.currentNode, el = nodo.parentElement;
      if (!nodo.textContent.trim() || !el || el.closest("noscript, script, style, .solo-lector, .saltar, .leaflet-control-attribution")) continue;
      const estilo = getComputedStyle(el), marco = el.getBoundingClientRect();
      if (!marco.width || !marco.height || estilo.visibility === "hidden" || (el.closest("button:disabled"))) continue;
      const fondo = fondoDe(el), texto = mezclar(leerColor(estilo.color), fondo);
      const [a, b] = [luz(fondo), luz(texto)].sort((x, y) => y - x), razon = (a + 0.05) / (b + 0.05);
      const px = parseFloat(estilo.fontSize), grande = px >= 24 || (px >= 18.66 && Number(estilo.fontWeight) >= 700);
      if (razon < (grande ? 3 : 4.5)) malos.push(razon.toFixed(2) + ' "' + nodo.textContent.trim().slice(0, 40) + '"');
    }
    return malos;
  }, zona);
}

// Botones y enlaces importantes de menos de 44 px, y campos con letra menor a 16 px
export function controlesChicos(page) {
  return page.evaluate(() => {
    const visibles = (sel) => [...document.querySelectorAll(sel)].filter((e) => !e.closest("[aria-hidden=true]")).filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden"; });
    const nombre = (e) => (e.textContent.trim() || e.getAttribute("aria-label") || e.id || e.className).slice(0, 40);
    const chicos = visibles("button, .boton, .pastilla, .opcion, .menu a, .indicador, summary, select, input:not([type=radio]):not([type=file]), textarea, .leaflet-bar a")
      .filter((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) < 43.5; })
      .map((e) => nombre(e) + " " + Math.round(e.getBoundingClientRect().width) + "×" + Math.round(e.getBoundingClientRect().height));
    const letraChica = visibles("input:not([type=radio]):not([type=file]), select, textarea").filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => "letra chica: " + nombre(e));
    const sinEtiqueta = visibles("input, select, textarea").filter((e) => !e.labels?.length && !e.getAttribute("aria-label")).map((e) => "sin etiqueta: " + (e.id || e.name));
    return [...chicos, ...letraChica, ...sinEtiqueta];
  });
}
