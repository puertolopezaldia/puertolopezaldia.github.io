// Fase C: sin conexión (sw.js) y reportes que esperan señal
import { test, expect, internet, vigilar, AHORA, leerJSON } from "./ayudas.mjs";
import { crearFoto } from "./fotos.mjs";

test.use({ serviceWorkers: "allow" });

const mensaje = (page) => page.locator("#mensaje-reporte");
const filas = (page) => page.locator("#reportes-lista .reporte");
const listo = (page) => expect(page.locator("#nota-rios")).toContainText("tramos");
const guardados = (page, nombre) => page.evaluate(async (n) => (await caches.has(n)) ? (await (await caches.open(n)).keys()).map((k) => k.url) : [], nombre);

// Espera a que sw.js esté listo y haya guardado todo
async function conCopia(page) {
  await listo(page);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect.poll(async () => (await guardados(page, "plad-v1")).length).toBe(13);
  await expect.poll(async () => (await guardados(page, "plad-mosaicos")).length).toBeGreaterThan(3);
}
async function reportar(page, { calle = "Calle de prueba sin señal", foto } = {}) {
  await page.locator("#lienzo").click({ position: { x: 60, y: 330 } });
  await page.getByLabel("Calle o referencia").fill(calle);
  await page.locator(".opcion", { hasText: "Inundada" }).click();
  await page.locator(".gravedad", { hasText: "No se puede" }).click();
  if (foto) { await page.locator("#foto").setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: foto }); await expect(page.locator("#vista-previa")).toBeVisible(); }
  await page.getByRole("button", { name: "Enviar reporte" }).click();
}

test("sin internet, la página recarga desde la copia guardada, con mapa y todo", async ({ page, context, abrir }) => {
  const s = await abrir(); await conCopia(page);
  await internet(context, s, false);
  await page.reload();
  await expect(page.locator("h1")).toHaveText("Puerto López al Día");
  await expect(page.locator("#estado-datos")).toHaveText("sin conexión, datos de las 07:10");
  await expect(page.locator("#indicador-mar")).toContainText("Olas hasta 2,3 m");
  await expect(page.locator("#indicador-lluvia")).toContainText("58 mm en 24 h");
  await expect(page.locator("#grafico-olas .barra")).toHaveCount(72);
  await expect(page.locator("#nota-rios")).toContainText("tramos");
  await expect(page.locator("path.leaflet-interactive").first()).toBeAttached();
  await expect(page.locator("#farmacia")).toContainText("Farmacia de prueba");
  await expect(page.locator("body")).toHaveCSS("font-family", /Figtree/);
  // Los mosaicos que se vieron en la primera visita también están
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll("img.leaflet-tile")].filter((i) => i.complete && i.naturalWidth > 0).length)).toBeGreaterThan(3);
});

test("al volver la red se ve lo nuevo, no la copia vieja", async ({ page, context, abrir }) => {
  const s = await abrir(); await conCopia(page);
  await internet(context, s, false);
  await page.reload();
  await expect(page.locator("#estado-datos")).toContainText("sin conexión");
  s.manual = { ...leerJSON("manual.json"), turismo: [{ titulo: "Lugar nuevo de prueba", texto: "Texto." }] };
  await internet(context, s, true);                       // el evento "online" actualiza sin recargar
  await expect(page.locator("#estado-datos")).toHaveText("Actualizado hoy a las 07:10");
  await expect(page.locator("#turismo-lista")).toContainText("Lugar nuevo de prueba");
});

test("con la red muy lenta abre con la copia en pocos segundos", async ({ page, context, abrir }) => {
  const s = await abrir(); await conCopia(page);
  s.cortado = true;
  await context.route("**/PuertoLopez/**", async (ruta) => { await new Promise((r) => setTimeout(r, 12000)); await ruta.abort().catch(() => {}); });
  const inicio = Date.now();
  await page.reload({ waitUntil: "commit" });
  await expect(page.locator("#indicador-mar")).toContainText("Olas hasta 2,3 m", { timeout: 9000 });
  expect(Date.now() - inicio).toBeLessThan(8000);
  await context.unrouteAll({ behavior: "ignoreErrors" });
});

test("un reporte con foto sin red queda en la cola y se envía al volver la señal", async ({ page, context, abrir, supabase }) => {
  const foto = await crearFoto(page, 1600, 1200, 0.3);
  const s = await abrir({ supabase }); await conCopia(page);
  await internet(context, s, false);
  await reportar(page, { foto });
  await expect(mensaje(page)).toHaveText("No hay señal. Tu reporte quedó guardado en este celular. Se enviará cuando vuelva la señal.");
  await expect(page.locator("#pendientes")).toContainText("Inundada: Calle de prueba sin señal");
  await expect(page.locator("#calle")).toHaveValue("");

  // Aunque cierre y abra la página sin señal, sigue guardado
  await page.reload();
  await expect(page.locator("#pendientes")).toContainText("Inundada: Calle de prueba sin señal");
  expect((await supabase.bd.query("select 1 from public.reportes")).rows).toHaveLength(0);

  // Media hora después vuelve la señal
  const despues = new Date(new Date(AHORA).getTime() + 30 * 60000);
  await page.clock.setFixedTime(despues);
  supabase.desfase = despues.getTime() - Date.now();
  await internet(context, s, true);
  await expect(page.locator("#globo")).toHaveText("Listo: ya se envió lo que tenías guardado (Calle de prueba sin señal).");
  await expect(page.locator("#pendientes")).toBeHidden();
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page)).toContainText(/Hace (29|30) min/);   // la hora en que lo vio, no en la que se envió
  const { rows: [r] } = await supabase.bd.query("select id, foto, espera_min from public.reportes");
  expect(r).toEqual({ id: r.id, foto: r.id + ".jpg", espera_min: 30 });
  expect([...supabase.fotos.keys()].sort()).toEqual([r.id + "-mini.jpg", r.id + ".jpg"]);
  expect(supabase.fotos.get(r.id + ".jpg").length).toBeGreaterThan(20000);
});

test("lo guardado también se envía al abrir la página otro día", async ({ page, context, abrir, supabase }) => {
  const s = await abrir({ supabase }); await conCopia(page);
  await internet(context, s, false);
  await reportar(page);
  await expect(page.locator("#pendientes")).toBeVisible();
  await page.close();
  await internet(context, s, true);
  const otra = await context.newPage(); vigilar(otra, s);
  await otra.clock.setFixedTime(new Date(new Date(AHORA).getTime() + 20 * 3600000));
  await otra.goto("./");
  await expect(otra.locator("#globo")).toContainText("ya se envió lo que tenías guardado");
  expect((await supabase.bd.query("select espera_min from public.reportes")).rows).toEqual([{ espera_min: 1200 }]);
});

test("si la señal se corta con la foto, el aviso ya salió y la foto se envía después", async ({ page, abrir, supabase }) => {
  const foto = await crearFoto(page, 800, 600);
  const s = await abrir({ supabase }); await listo(page);
  s.cortado = true;
  supabase.cortarSi = (p) => p.method() === "POST" && p.url().includes("/storage/");
  await reportar(page, { foto });
  await expect(mensaje(page)).toHaveText("Gracias. Tu reporte ya está en el mapa. La foto quedó guardada. Se enviará cuando vuelva la señal.");
  await expect(filas(page)).toHaveCount(1);
  await expect(page.locator("#pendientes")).toContainText("La foto de Calle de prueba sin señal");
  supabase.cortarSi = null;
  await page.getByRole("button", { name: "Enviar ahora" }).click();
  await expect(page.locator("#pendientes")).toBeHidden();
  expect(supabase.fotos.size).toBe(2);
  expect((await supabase.bd.query("select 1 from public.reportes")).rows).toHaveLength(1);
});

test("si el reporte llegó pero se perdió la respuesta, no se duplica", async ({ page, abrir, supabase }) => {
  const s = await abrir({ supabase }); await listo(page);
  s.cortado = true;
  supabase.perderRespuesta = (p) => p.method() === "POST";
  await reportar(page);
  await expect(mensaje(page)).toContainText("Tu reporte quedó guardado en este celular");
  supabase.perderRespuesta = null;
  await page.getByRole("button", { name: "Enviar ahora" }).click();
  await expect(page.locator("#globo")).toContainText("Listo: ya se envió");
  expect((await supabase.bd.query("select 1 from public.reportes")).rows).toHaveLength(1);
});

test("un reporte guardado hace más de tres días ya no se envía, y lo dice", async ({ page, context, abrir, supabase }) => {
  const s = await abrir({ supabase }); await conCopia(page);
  await internet(context, s, false);
  await reportar(page);
  await expect(page.locator("#pendientes")).toBeVisible();
  await page.clock.setFixedTime(new Date(new Date(AHORA).getTime() + 4 * 24 * 3600000));
  await internet(context, s, true);
  await expect(page.locator("#globo")).toHaveText("Pasaron más de tres días sin señal y ya no se envió: Calle de prueba sin señal.");
  await expect(page.locator("#pendientes")).toBeHidden();
  expect((await supabase.bd.query("select 1 from public.reportes")).rows).toHaveLength(0);
});

for (const [caso, romper] of [
  ["no deja abrir el almacén", () => { indexedDB.open = () => { throw new Error("no se puede"); }; }],
  ["abre el almacén pero no deja usarlo", () => { IDBDatabase.prototype.transaction = () => { throw new Error("no se puede"); }; }]
]) test("si el celular " + caso + ", lo dice y no borra lo escrito", async ({ page, abrir, supabase }) => {
  await page.addInitScript(romper);
  const s = await abrir({ supabase }); await listo(page);
  s.cortado = true; supabase.cortado = true;
  await reportar(page);
  await expect(mensaje(page)).toHaveText("No hay señal. No cierres la página e intenta otra vez en unos minutos.");
  await expect(page.locator("#calle")).toHaveValue("Calle de prueba sin señal");
  supabase.cortado = false;
  await page.getByRole("button", { name: "Enviar reporte" }).click();
  await expect(filas(page)).toHaveCount(1);
});

test("la emergencia guardada aparece de una vez, sin esperar a la red", async ({ page, context, abrir, supabase }) => {
  await supabase.bd.query("update public.emergencia set activa = true, titulo = 'Desborde de prueba'");
  await supabase.sembrar({ calle: "Vía de prueba cerrada" });
  const s = await abrir({ supabase }); await conCopia(page);
  await expect(page.locator("#emergencia")).toBeVisible();
  s.cortado = true;
  await context.route("https://prueba.supabase.co/**", async (ruta) => { await new Promise((r) => setTimeout(r, 6000)); await ruta.abort().catch(() => {}); });
  await page.reload();
  await expect(page.locator("#emergencia-titulo")).toHaveText("Desborde de prueba", { timeout: 2000 });
  await expect(page.locator("#emergencia-calles")).toContainText("Vía de prueba cerrada", { timeout: 1000 });
  await context.unrouteAll({ behavior: "ignoreErrors" });
});

test("la copia de mosaicos nunca pasa de 500 y borra los más viejos", async ({ page, abrir }) => {
  await abrir(); await conCopia(page);
  const antes = await guardados(page, "plad-mosaicos");
  // Pide 560 mosaicos nuevos y anota cuántos llegó a haber guardados en cualquier momento
  const maximo = await page.evaluate(async () => {
    let mayor = 0;
    for (let i = 0; i < 560; i += 40) {
      await Promise.all(Array.from({ length: 40 }, (_, j) => new Promise((ok) => {
        const m = new Image(); m.crossOrigin = "anonymous"; m.onload = m.onerror = ok; m.src = "https://tile.openstreetmap.org/18/" + (i + j) + "/1.png";
      })));
      mayor = Math.max(mayor, (await (await caches.open("plad-mosaicos")).keys()).length);
    }
    return mayor;
  });
  await expect.poll(async () => (await guardados(page, "plad-mosaicos")).filter((u) => /\/18\/5[2-5]\d\/1\.png$/.test(u)).length).toBe(40);
  const ahora = await guardados(page, "plad-mosaicos");
  expect(maximo).toBeLessThanOrEqual(500);
  expect(ahora).toHaveLength(500);
  expect(ahora).not.toContain("https://tile.openstreetmap.org/18/0/1.png");
  expect(ahora.filter((u) => antes.includes(u))).toEqual([]);
});

test("un aviso de bloqueo de OpenStreetMap no se guarda como si fuera mapa", async ({ page, context, abrir }) => {
  await abrir(); await conCopia(page);

  await context.route("https://tile.openstreetmap.org/18/**", (ruta) => ruta.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>', headers: { "access-control-allow-origin": "*", "cache-control": "no-cache" } }));
  await page.evaluate(() => new Promise((ok) => { const m = new Image(); m.crossOrigin = "anonymous"; m.onload = m.onerror = ok; m.src = "https://tile.openstreetmap.org/18/1/1.png"; }));
  await page.waitForTimeout(300);
  expect(await guardados(page, "plad-mosaicos")).not.toContain("https://tile.openstreetmap.org/18/1/1.png");
});

test("sw.js solo toca lo suyo y borra las copias de versiones viejas", async ({ page, abrir, supabase }) => {
  await page.goto("icon.svg");
  await page.evaluate(async () => { await caches.open("plad-v0"); await caches.open("otra-pagina"); });
  const desde = new Map();
  const s = await abrir({ supabase }); await conCopia(page);
  expect((await page.evaluate(() => caches.keys())).sort()).toEqual(["otra-pagina", "plad-mosaicos", "plad-v1"]);
  page.on("response", (r) => { const u = new URL(r.url()); desde.set(u.hostname === "localhost" ? u.pathname.split("/").pop() || "portada" : u.hostname, r.fromServiceWorker()); });
  await page.reload(); await listo(page);
  for (const propio of ["portada", "estilos.css", "app.js", "datos.json", "unpkg.com", "tile.openstreetmap.org"]) expect(desde.get(propio), propio).toBe(true);
  for (const ajeno of ["api.open-meteo.com", "marine-api.open-meteo.com", "prueba.supabase.co"]) expect(desde.get(ajeno), ajeno).toBe(false);
  // El panel de moderadores tampoco se guarda
  s.cortado = true;
  await page.evaluate(() => fetch("moderar.html").catch(() => {}));
  expect((await guardados(page, "plad-v1")).filter((u) => /moderar|open-meteo|supabase|overpass/.test(u))).toEqual([]);
});
