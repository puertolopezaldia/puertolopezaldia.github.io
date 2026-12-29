// FASE A: página pública (mapa, ríos, mar, clima, servicios y turismo)
import { test, expect, leerJSON, RAIZ, textosConPocoContraste, controlesChicos } from "./ayudas.mjs";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROJO = "rgb(215, 38, 61)";

test("los indicadores muestran nivel y dato correctos", async ({ page, abrir }) => {
  await abrir();
  const mar = page.locator("#indicador-mar"), lluvia = page.locator("#indicador-lluvia");
  await expect(mar).toContainText("En el mar");
  await expect(mar.locator(".indicador-nivel")).toHaveText("Precaución");
  await expect(mar.locator(".indicador-dato")).toHaveText("Olas hasta 2,3 m");
  await expect(lluvia).toContainText("Lluvia en tierra");
  await expect(lluvia.locator(".indicador-nivel")).toHaveText("Peligro");
  await expect(lluvia.locator(".indicador-dato")).toHaveText("58 mm en 24 h");
  // En Peligro toda la tarjeta es roja; en los otros niveles, no
  await expect(lluvia).toHaveCSS("background-color", ROJO);
  await expect(mar).not.toHaveCSS("background-color", ROJO);
  await expect(page.locator("#estado-datos")).toHaveText("Actualizado hoy a las 07:10");
  await expect(page.locator("#fecha-hoy")).toHaveText("Jueves 24 de diciembre de 2026");
  // Las dos tarjetas van una al lado de la otra
  await expect(async () => {                              // se espera a que terminen de entrar
    const [a, b] = [await mar.boundingBox(), await lluvia.boundingBox()];
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
    expect(b.x).toBeGreaterThan(a.x + a.width);
  }).toPass({ timeout: 7000 });
});

test("los gráficos tienen 72 barras, línea de peligro, días y hora actual", async ({ page, abrir }) => {
  await abrir();
  for (const [id, peligro] of [["#grafico-olas", "Peligro: 2,5 m"], ["#grafico-lluvia", "Peligro: 50 mm"]]) {
    const g = page.locator(id);
    await expect(g.locator(".barra")).toHaveCount(72);
    await expect(g.locator(".linea-peligro")).toBeVisible();
    await expect(g.locator(".linea-peligro")).toHaveText(peligro);
    await expect(g.locator(".linea-peligro")).toHaveCSS("border-top-style", "dashed");
    await expect(g.locator(".linea-ahora")).toHaveText("Ahora");
    await expect(g.locator(".grafico-dias span")).toHaveText(["Hoy", "Mañana", "Sábado"]);
    await expect(g.locator(".barra-pasada")).toHaveCount(7);          // de 00:00 a 06:00
    // Hay barras de los tres niveles, y solo las rojas llegan a la línea de peligro
    const lista = await g.locator(".barra").evaluateAll((bs) => bs.map((b) => [b.dataset.nivel, b.getBoundingClientRect().top]));
    const linea = (await g.locator(".linea-peligro").boundingBox()).y;
    expect(new Set(lista.map(([n]) => n))).toEqual(new Set(["1", "2", "3"]));
    for (const [nivel, arriba] of lista) expect(nivel === "3", `barra nivel ${nivel}`).toBe(arriba <= linea + 2);
  }
});

test("al tocar una barra se lee su hora, y la tabla tiene lo mismo", async ({ page, abrir }) => {
  await abrir();
  const g = page.locator("#grafico-olas"), area = g.locator(".grafico-area");
  await expect(g.locator(".grafico-lectura")).toContainText("Ahora: olas de 1,6 m");
  await area.scrollIntoViewIfNeeded();
  const marco = await area.boundingBox();
  await page.mouse.click(marco.x + marco.width * (41.5 / 72), marco.y + 90);   // mañana 17:00, lo más alto
  await expect(g.locator(".grafico-lectura")).toHaveText("Mañana 17:00: olas de 2,6 mPeligro");
  await area.focus();
  await page.keyboard.press("ArrowRight");
  await expect(g.locator(".grafico-lectura")).toContainText("Mañana 18:00");
  await g.locator("summary").click();
  await expect(g.locator("tbody tr")).toHaveCount(72);
  await expect(g.locator("tbody tr").nth(41)).toHaveText("Mañana 17:002,6 mPeligro");
});

test("los ríos se dibujan y la nota dice cuántos tramos hay", async ({ page, abrir }) => {
  await abrir();
  await expect(page.locator("#nota-rios")).toHaveText("5 tramos de ríos, quebradas y canales en el mapa.");
  await expect(page.getByRole("link", { name: "openstreetmap.org" })).toHaveAttribute("href", /openstreetmap\.org/);
  await expect(page.locator("#lienzo path.rio-toque")).toHaveCount(5);
  await expect(page.locator("#lienzo path[stroke='#1f8fd6']:not(.rio-toque)")).toHaveCount(5);
  await expect(page.locator("#lienzo path[stroke-dasharray]")).toHaveCount(2);           // los canales, punteados
  // Al tocar un río aparece su nombre
  await page.locator("#lienzo path.rio-toque").first().dispatchEvent("click");
  await expect(page.locator(".leaflet-popup")).toContainText("Río de prueba");
  // Sin imágenes de marcador de Leaflet, y con los albergues como letra A
  await expect(page.locator("#lienzo img[src*='marker']")).toHaveCount(0);
  await expect(page.locator("#lienzo .letra-a")).toHaveCount(2);
  // Las pastillas muestran y ocultan cada capa
  await page.getByRole("button", { name: "Ríos" }).click();
  await expect(page.locator("#lienzo path.rio-toque")).toHaveCount(0);
  await page.getByRole("button", { name: "Albergues" }).click();
  await expect(page.locator("#lienzo .letra-a")).toHaveCount(0);
});

test("los ríos salen de la misma página: nunca se le piden a Overpass", async ({ page, abrir }) => {
  const s = await abrir();
  await expect(page.locator("#nota-rios")).toContainText("5 tramos");
  expect(s.pedidos.filter((p) => p === "rios")).toHaveLength(1);
  expect(s.desconocidas).toEqual([]);
  // El archivo de verdad tiene la forma que espera la página
  const rios = JSON.parse(fs.readFileSync(path.join(RAIZ, "rios.json"), "utf8"));
  expect(rios.tramos.length).toBeGreaterThan(10);
  for (const t of rios.tramos) { expect(["river", "stream", "canal", "drain"]).toContain(t.tipo); expect(t.puntos.length).toBeGreaterThan(1); }
});

test("si los ríos no cargan lo dice, y los pide otra vez solo", async ({ page, abrir }) => {
  const s = await abrir({ fallas: ["rios"] });
  await expect(page.locator("#nota-rios")).toHaveText("No pudimos cargar los ríos. Intenta más tarde.");
  s.fallas.delete("rios");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("#nota-rios")).toHaveText("5 tramos de ríos, quebradas y canales en el mapa.");
});

test("si el sitio de Leaflet no responde, el mapa sale de nuestra copia", async ({ page, abrir }) => {
  await abrir({ fallas: ["unpkg"] });
  await expect(page.locator("#lienzo .leaflet-control-zoom")).toBeVisible();
  await expect(page.locator("#nota-rios")).toContainText("5 tramos");
});

test("sin internet y con datos guardados dice la hora de esos datos", async ({ page, abrir }) => {
  const s = await abrir();
  s.cortado = true;
  for (const f of ["clima", "mar", "marExtra", "manual"]) s.fallas.add(f);
  await page.clock.setFixedTime(new Date("2026-12-24T14:30:00-05:00"));
  await page.reload();
  await expect(page.locator("#estado-datos")).toHaveText("sin conexión, datos de las 07:10");
  await expect(page.locator("#indicador-mar .indicador-nivel")).toHaveText("Precaución");
  await expect(page.locator("#indicador-lluvia .indicador-nivel")).toHaveText("Peligro");
  await expect(page.locator("#grafico-olas .barra-pasada")).toHaveCount(14);     // usa la hora de ahora, no la de los datos
  await expect(page.locator("#farmacia")).toContainText("Farmacia de prueba");
  // Al día siguiente lo dice
  await page.clock.setFixedTime(new Date("2026-12-25T06:00:00-05:00"));
  await page.reload();
  await expect(page.locator("#estado-datos")).toHaveText("sin conexión, datos de ayer a las 07:10");
});

test("mientras una mitad de los datos viene en camino, no dice que falta", async ({ page, abrir }) => {
  for (const falla of [false, true]) {
    let soltar;
    const espera = new Promise((listo) => { soltar = listo; });
    await page.route("https://marine-api.open-meteo.com/**", async (ruta) => { await espera; await (falla ? ruta.abort() : ruta.fallback()); });
    if (falla) await page.evaluate(() => localStorage.clear());
    const s = await abrir({ sinEsperar: true });
    s.cortado = falla;
    await expect(page.locator("#indicador-lluvia")).toContainText("58 mm en 24 h");
    await expect(page.locator("#estado-datos")).toHaveText("Buscando los datos de hoy…");
    soltar();
    await expect(page.locator("#estado-datos")).toHaveText(falla ? "Falta una parte de los datos. Lo demás es de hoy a las 07:10" : "Actualizado hoy a las 07:10");
    await page.unroute("https://marine-api.open-meteo.com/**");
  }
});

test("con mala señal, cada sección dice que está cargando y el 911 ya está a mano", async ({ page, abrir, supabase }) => {
  const servicios = /open-meteo|overpass|supabase\.co|datos\.json/;
  for (const falla of [false, true]) {
    let soltar;
    const espera = new Promise((listo) => { soltar = listo; });
    await page.route(servicios, async (ruta) => { await espera; await (falla ? ruta.abort("internetdisconnected") : ruta.fallback()); });
    if (falla) await page.evaluate(() => localStorage.clear());
    const s = await abrir({ supabase, sinEsperar: true });
    s.cortado = falla;
    for (const zona of ["#reportes-lista", "#mar-fichas", "#clima-fichas", "#farmacia", "#turismo-lista"]) await expect(page.locator(zona)).toHaveText("Cargando…");
    await expect(page.locator("#telefonos").getByRole("link", { name: "Llamar al 911" })).toHaveAttribute("href", "tel:911");
    soltar();
    await expect(page.locator("#estado-datos")).toHaveText(falla ? /^No pudimos cargar/ : /^Actualizado hoy/);
    await expect(page.getByText("Cargando")).toHaveCount(0);        // en ningún caso se queda pegado
    await expect(page.locator("#telefonos").getByRole("link", { name: "Llamar al 911" })).toHaveCount(1);
    await page.unroute(servicios);
  }
});

test("el navegador nunca responde con su propia copia vieja como si fuera de ahora", async ({ page, abrir, supabase }) => {
  await page.addInitScript(() => {
    const pedir = window.fetch;
    window.pedidos = [];
    window.fetch = (direccion, opciones) => { window.pedidos.push([new URL(direccion, location).hostname, opciones && opciones.cache]); return pedir(direccion, opciones); };
  });
  await abrir({ supabase });
  await expect(page.locator("#nota-rios")).toContainText("tramos");
  const deAfuera = (await page.evaluate(() => window.pedidos)).filter(([sitio]) => sitio !== "localhost");
  expect(new Set(deAfuera.map(([sitio]) => sitio))).toEqual(new Set(["api.open-meteo.com", "marine-api.open-meteo.com", "prueba.supabase.co"]));
  expect(deAfuera.filter(([, modo]) => modo !== "no-store")).toEqual([]);
});

test("si no hay datos dice 'Sin datos', nunca 'Normal'", async ({ page, abrir }) => {
  await abrir({ fallas: ["clima", "mar", "marExtra"] });
  await expect(page.locator("#estado-datos")).toHaveText("No pudimos cargar el mar ni el clima. Revisa tu señal.");
  await expect(page.locator(".indicador-nivel")).toHaveText(["Sin datos", "Sin datos"]);
  await expect(page.locator("#mar-aviso")).toBeVisible();
  await expect(page.locator("#clima-aviso")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("Normal");
});

test("con olas vacías o datos muy viejos tampoco dice 'Normal'", async ({ page, abrir }) => {
  const mar = leerJSON("mar.json");
  mar.hourly.wave_height = mar.hourly.wave_height.map(() => null);
  await abrir({ mar });
  await expect(page.locator("#indicador-mar .indicador-nivel")).toHaveText("Sin datos");
  const niveles = await page.evaluate(() => {
    const N = window.Niveles, horas = Array.from({ length: 48 }, (_, i) => `2026-12-${i < 24 ? "01" : "02"}T${String(i % 24).padStart(2, "0")}:00`);
    const datos = { current: { time: "2026-12-01T07:00" }, hourly: { time: horas, wave_height: horas.map(() => 1), precipitation: horas.map(() => 0) } };
    return { frescos: N.mar(datos).nivel, viejos: N.mar(datos, null, "2026-12-20T07:00").nivel, lluviaVieja: N.lluvia(datos, null, "2026-12-20T07:00").nivel, sinNada: N.mar(null).nivel,
      justoEnElBorde: [N.nivel(1.99, 2, 2.5), N.nivel(2, 2, 2.5), N.nivel(2.5, 2, 2.5)], umbralMalo: N.completar({ ola_peligro: "2,5" }).ola_peligro,
      // Un 25 en lugar de 2.5, o los dos al revés, no pueden apagar las alertas
      umbralesRaros: [[2, 25], [2.5, 2], [0, 2], [1.8, 2.4]].map(([ola_precaucion, ola_peligro]) => N.completar({ ola_precaucion, ola_peligro }).ola_peligro) };
  });
  expect(niveles).toEqual({ frescos: 1, viejos: 0, lluviaVieja: 0, sinNada: 0, justoEnElBorde: [1, 2, 3], umbralMalo: 2.5, umbralesRaros: [2.5, 2.5, 2.5, 2.4] });
});

test("el mar: fichas, consejos y mareas", async ({ page, abrir }) => {
  await abrir();
  const fichas = page.locator("#mar-fichas");
  await expect(fichas).toContainText("Del suroeste, una cada 13 segundos");
  await expect(fichas).toContainText("30,1 °C");
  await expect(fichas).toContainText("Agua más caliente de lo normal: señal de El Niño");
  await expect(fichas).toContainText("Lo normal en diciembre: 24,4 °C");
  // Calculado a mano con los datos: el pico cae a las 14:46 y la baja a las 08:21
  await expect(fichas).toContainText("Marea altaHoy 14:50");
  await expect(fichas).toContainText("Marea baja: Hoy 08:20");
  const dias = page.locator("#mar-dias .dia");
  await expect(dias).toHaveCount(3);
  await expect(dias.nth(0)).toHaveText("HoyPrecauciónOlas hasta 2,3 mSal solo si es necesario, con chaleco y radio, y avisa a tu familia.");
  await expect(dias.nth(1)).toHaveText("MañanaPeligroOlas hasta 2,6 mMejor no salgas. Asegura bien tu embarcación.");
  await expect(dias.nth(2)).toHaveText("SábadoNormalOlas hasta 1,7 mSin oleaje fuerte previsto. Revisa el aviso del INOCAR antes de salir.");
  await expect(dias.nth(1)).toHaveCSS("border-left-color", ROJO);
});

test("si falla la petición opcional del mar, lo demás sigue igual", async ({ page, abrir }) => {
  await abrir({ fallas: ["marExtra"] });
  await expect(page.locator("#indicador-mar .indicador-nivel")).toHaveText("Precaución");
  await expect(page.locator("#estado-datos")).toHaveText("Actualizado hoy a las 07:10");
  await expect(page.locator("#mar-fichas .ficha")).toHaveCount(2);
});

test("el clima: lluvia pasada, próxima, suelo cargado y tres días", async ({ page, abrir }) => {
  await abrir();
  await expect(page.locator("#clima-fichas .ficha")).toHaveText([
    "Ahora26 °CNublado", "Lluvia de las últimas 24 horas22 mmPrecaución", "Lluvia de las próximas 24 horas58 mmPeligro"]);
  await expect(page.locator("#suelo-cargado")).toHaveText("Suelo cargado de agua: ojo con quebradas.");
  await expect(page.locator("#suelo-cargado")).toBeVisible();
  const dias = page.locator("#clima-dias .dia");
  await expect(dias.nth(0)).toHaveText("HoyPeligroTormenta eléctrica. Entre 24 y 28 °CLluvia: 58 mm, probabilidad 96 %Más fuerte cerca de las 17:00");
  await expect(dias.nth(2)).toHaveText("SábadoNormalGarúa ligera. Entre 25 y 30 °CLluvia: 1 mm, probabilidad 34 %");
});

test("los servicios: próximo corte, farmacia de turno y teléfonos", async ({ page, abrir }) => {
  await abrir();
  await expect(page.locator("#cortes .ficha").nth(0)).toHaveText("LuzHoy, de 08:00 a 12:00Sectores: Sector de prueba Centro");
  await expect(page.locator("#cortes .ficha").nth(1)).toHaveText("AguaCorte ahora, hasta las 09:00Sectores: Sector de prueba Norte");
  await expect(page.locator("#farmacia")).toContainText("Farmacia de prueba");
  await expect(page.locator("#farmacia")).not.toContainText("vieja");
  await expect(page.locator("#farmacia a")).toHaveAttribute("href", "tel:0900000001");
  await expect(page.locator("#telefonos a")).toHaveAttribute("href", "tel:911");
  await expect(page.locator("#telefonos")).toContainText("911");
  // El enlace peligroso de datos.json no aparece
  await expect(page.locator("#fuentes-cortes a")).toHaveCount(1);
  await expect(page.locator("a[href^='javascript']")).toHaveCount(0);
});

test("con datos.json vacío hay mensajes amables, no huecos", async ({ page, abrir }) => {
  await abrir({ manual: JSON.parse(fs.readFileSync(path.join(RAIZ, "datos.json"), "utf8")) });
  await expect(page.locator("#cortes")).toContainText("Sin cortes publicados");
  await expect(page.locator("#farmacia")).toContainText("Todavía no está publicada");
  await expect(page.locator("#turismo-lista article")).toHaveCount(4);
  await expect(page.locator("#emergencia")).toBeHidden();
  await expect(page.locator("#menu-emergencia")).toBeHidden();
  // Regla 5: el único teléfono de todo el sitio es el 911
  const telefonos = await page.locator("a[href^='tel:']").evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")))]);
  expect(telefonos).toEqual(["tel:911"]);
});

test("emergencia desde datos.json: albergues, cómo llegar y 911", async ({ page, abrir }) => {
  const manual = leerJSON("manual.json");
  Object.assign(manual.emergencia, { activa: true, titulo: "Emergencia de prueba", mensaje: "Mensaje de prueba." });
  await abrir({ manual });
  const e = page.locator("#emergencia");
  await expect(e).toBeVisible();
  await expect(e.locator("h2")).toHaveText("Emergencia de prueba");
  await expect(e.locator("#emergencia-albergues li")).toHaveCount(2);
  await expect(e.getByRole("link", { name: "Cómo llegar" }).first()).toHaveAttribute("href", "https://www.google.com/maps/dir/?api=1&destination=-1.5571,-80.8092");
  await expect(e.getByRole("link", { name: "Llamar al 911" })).toHaveAttribute("href", "tel:911");
  await expect(page.locator("#menu-emergencia")).toBeVisible();
});

test("el mensaje de WhatsApp lleva todo lo importante", async ({ page, abrir }) => {
  const manual = leerJSON("manual.json");
  Object.assign(manual.emergencia, { activa: true, titulo: "Emergencia de prueba", mensaje: "Mensaje de prueba & más." });
  await abrir({ manual });
  const url = await page.locator("#compartir").getAttribute("href");
  expect(url.startsWith("https://wa.me/?text=")).toBe(true);
  const texto = decodeURIComponent(url.split("?text=")[1]);
  for (const parte of ["Jueves 24 de diciembre de 2026", "EMERGENCIA: Emergencia de prueba", "Mensaje de prueba & más.", "Mar: *Precaución*. Olas hasta 2,3 m",
    "Lluvia: *Peligro*. 58 mm en 24 h", "Temperatura: 26 °C", "Información orientativa. Emergencias: 911", "http://localhost:4173/PuertoLopez/"]) expect(texto).toContain(parte);
});

test("el texto de datos.json nunca se ejecuta como código", async ({ page, abrir }) => {
  const malo = "<img src=x onerror=alert(1)>", manual = leerJSON("manual.json");
  Object.assign(manual.emergencia, { activa: true, titulo: malo, mensaje: malo });
  manual.emergencia.albergues[0].nombre = malo;
  manual.farmacias_turno[1].nombre = malo; manual.cortes[2].sectores = malo; manual.turismo[0].titulo = malo; manual.telefonos[0].nombre = malo;
  await abrir({ manual });
  await expect(page.locator("#emergencia h2")).toHaveText(malo);
  await expect(page.locator("#farmacia")).toContainText(malo);
  await expect(page.locator("img[src='x']")).toHaveCount(0);
});

test("lo que está mal escrito dentro de datos.json se avisa, y nadie es enviado a otro lugar", async ({ page, abrir }) => {
  const manual = leerJSON("manual.json");
  manual.cortes = [{ servicio: "agua", fecha: "2026-12-25", desde: "08:00", hasta: "12:00", sectores: "De prueba" }, { servicio: "luz", fecha: "24/12/2026", desde: "08:00", hasta: "12:00", sectores: "De prueba" }];
  manual.farmacias_turno[0].desde = "2026-24-12";
  manual.umbrales.ola_peligro = 25;
  // El segundo albergue tiene la latitud y la longitud cambiadas
  [manual.emergencia.albergues[1].lat, manual.emergencia.albergues[1].lon] = [-80.8041, -1.5512];
  Object.assign(manual.emergencia, { activa: true, titulo: "Emergencia de prueba" });
  await abrir({ manual });
  await expect(page.locator("#manual-aviso")).toHaveText("En datos.json hay algo mal escrito: corte 2, farmacia 1, albergue 2, umbrales. Por eso puede faltar información.");
  await expect(page.locator("#cortes")).toContainText("Mañana, de 08:00 a 12:00");
  const albergues = page.locator("#emergencia-albergues li");
  await expect(albergues.nth(0).getByRole("link", { name: "Cómo llegar" })).toBeVisible();
  await expect(albergues.nth(1)).toContainText("Albergue de prueba Dos");
  await expect(albergues.nth(1).getByRole("link")).toHaveCount(0);
  await expect(page.locator("#lienzo .letra-a")).toHaveCount(1);
  await expect(page.locator("#mar-dias .dia").nth(1)).toContainText("Peligro");      // con los umbrales de respaldo
});

test("si datos.json está mal escrito, avisa y usa los últimos datos buenos", async ({ page, abrir }) => {
  const s = await abrir();
  s.manual = '{ "actualizado": "2026-12-24", "cortes": [ }';
  await page.reload();
  await expect(page.locator("#manual-aviso")).toHaveText("El archivo datos.json tiene un error de escritura. Se muestran los últimos datos buenos.");
  await expect(page.locator("#farmacia")).toContainText("Farmacia de prueba");
});

test("si el mapa no carga, lo dice y deja intentar otra vez", async ({ page, abrir }) => {
  const s = await abrir({ fallas: ["leaflet"] });
  await expect(page.locator("#lienzo")).toContainText("No pudimos cargar el mapa");
  await expect(page.locator("#indicador-mar .indicador-nivel")).toHaveText("Precaución");
  s.fallas.delete("leaflet");
  await page.getByRole("button", { name: "Intentar otra vez" }).click();
  await expect(page.locator("#lienzo.leaflet-container")).toBeVisible();
});

test("usa la hora de Ecuador aunque el celular esté en otro país", async ({ browser }) => {
  const { simular, revisarConsola } = await import("./ayudas.mjs");
  const contexto = await browser.newContext({ timezoneId: "Asia/Tokyo", locale: "ja-JP", baseURL: "http://localhost:4173/PuertoLopez/", serviceWorkers: "block" });
  const page = await contexto.newPage();
  // En Ecuador son las 23:30 del 24; en Tokio ya es 25
  const s = await simular(page, page, { hora: "2026-12-24T23:30:00-05:00" });
  await page.goto("./");
  await expect(page.locator("#estado-datos")).toHaveText("Actualizado hoy a las 23:30");
  await expect(page.locator("#fecha-hoy")).toHaveText("Jueves 24 de diciembre de 2026");
  await expect(page.locator("#indicador-mar .indicador-dato")).toHaveText("Olas hasta 2,3 m");
  revisarConsola(s);
  await contexto.close();
});

test("a 360 px de ancho no hay desplazamiento horizontal", async ({ page, abrir }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const manual = leerJSON("manual.json");
  Object.assign(manual.emergencia, { activa: true, titulo: "Emergencia de prueba", mensaje: "Mensaje de prueba." });
  await abrir({ manual });
  await expect(page.locator("#lienzo.leaflet-container")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  // Y con texto larguísimo tampoco
  await page.locator("#emergencia-titulo").evaluate((e) => { e.textContent = "Palabralarguísimasinespacios".repeat(6); });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("contraste AA de día y de noche, y botones de 44 px", async ({ page, abrir }) => {
  const manual = leerJSON("manual.json");
  Object.assign(manual.emergencia, { activa: true, titulo: "Emergencia de prueba", mensaje: "Mensaje de prueba." });
  await abrir({ manual });
  await expect(page.locator("#nota-rios")).toContainText("tramos");
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    expect(await textosConPocoContraste(page), "contraste en " + colorScheme).toEqual([]);
  }
  expect(await controlesChicos(page)).toEqual([]);
});

test("el pie dice que no reemplaza los avisos oficiales", async ({ page, abrir }) => {
  await abrir();
  for (const quien of ["INAMHI", "INOCAR", "Secretaría de Gestión de Riesgos", "ECU 911", "orientativas"]) await expect(page.locator(".pie-aviso")).toContainText(quien);
});

test("la carga inicial pesa menos de 250 KB comprimida", async ({}, info) => {
  // Lo que index.html pide de verdad, más lo que piden los programas y los estilos
  const pagina = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
  const pedidos = [...pagina.matchAll(/<(?:link|script)[^>]+(?:href|src)="((?!https?:)[^"#]+)"/g)].map((m) => m[1]);
  expect(pedidos).toEqual(expect.arrayContaining(["css/estilos.css", "js/config.js", "js/niveles.js", "js/ayudas.js", "js/app.js"]));
  const archivos = [...new Set(["index.html", ...pedidos, "datos.json", "rios.json", "calles.json", "fuentes/figtree.woff2",
    "pruebas/node_modules/leaflet/dist/leaflet.js", "pruebas/node_modules/leaflet/dist/leaflet.css"])];
  const pesos = archivos.map((a) => [a.split("/").pop(), /\.(png|woff2)$/.test(a) ? fs.statSync(path.join(RAIZ, a)).size : zlib.gzipSync(fs.readFileSync(path.join(RAIZ, a))).length]);
  const total = pesos.reduce((s, [, p]) => s + p, 0);
  if (info.project.name === "celular") console.log("Peso inicial: " + (total / 1024).toFixed(0) + " KB → " + pesos.map(([n, p]) => n + " " + (p / 1024).toFixed(1)).join(", "));
  expect(total).toBeLessThan(250 * 1024);
});
