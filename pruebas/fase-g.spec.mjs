// Fase G: que se entienda sin explicaciones. El mapa que se toca, el reporte paso a paso,
// la portada durante una emergencia y los números convertidos en dibujos.
import { test, expect, leerJSON, RAIZ, AHORA, llenar, enviar, siguiente, pasoActual, cerrarVentana } from "./ayudas.mjs";
import fs from "node:fs";
import path from "node:path";

const CALLES = JSON.parse(fs.readFileSync(path.join(RAIZ, "calles.json"), "utf8")).calles;
const CENTRO = { lat: -1.5597, lon: -80.8114 };
const listo = (page) => expect(page.locator("#nota-rios")).toContainText("tramos");
const mapa = (page) => page.locator("#lienzo");
const ficha = (page) => page.locator("#ficha-lugar");
// El acercamiento del mapa se lee en la dirección de sus mosaicos: .../15/9012/8300.png
const acercamiento = (page) => page.evaluate(() => Math.max(0, ...[...document.querySelectorAll(".leaflet-tile-container:not([style*='opacity: 0']) img")].map((i) => Number(i.src.split("/").at(-3)))));

// En qué punto del mapa está un lugar, contando desde el centro
function enElMapa({ lat, lon }, zoom, caja) {
  const y = (l) => Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360)) / (2 * Math.PI), mundo = 256 * 2 ** zoom;
  return { x: caja.width / 2 + ((lon - CENTRO.lon) / 360) * mundo, y: caja.height / 2 - (y(lat) - y(CENTRO.lat)) * mundo };
}

test("la página enseña a tocar el mapa, y tocarlo basta para reportar: no pide la ubicación", async ({ page, abrir }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = () => { window.pidioUbicacion = true; }; });
  await abrir(); await listo(page);
  await expect(page.locator("#mapa .bajada")).toContainText("Toca en el mapa la calle que tiene un problema");
  await expect(page.locator("#mapa .bajada")).toContainText("No hace falta que estés ahí.");
  await expect(page.locator(".como-paso")).toHaveText(["Toca la calle", "Di qué pasa", "Todos lo ven"]);
  await expect(page.locator("#guia")).toBeVisible();
  await expect(page.locator("#guia")).toHaveText("Toca cualquier calle");
  await expect(page.locator(".guia-dedo")).toBeVisible();
  await expect(ficha(page)).toBeHidden();

  await mapa(page).click({ position: { x: 60, y: 250 } });
  await expect(page.locator(".pin")).toBeVisible();
  await expect(page.locator("#guia")).toBeHidden();
  await expect(page.locator("#flotante")).toBeHidden();
  await expect(page.locator("#ficha-lugar-titulo")).toHaveText(/^(Cerca de .{3,}|Marcaste este lugar)$/);
  await expect(ficha(page)).toContainText("¿No es ahí? Toca otra parte del mapa.");
  await expect(page.getByRole("button", { name: "Reportar esta calle" })).toBeInViewport({ ratio: 1 });

  // Si se equivocó, la quita con la equis. El letrero vuelve; el dedo ya no hace falta.
  await page.getByRole("button", { name: "Quitar la marca" }).click();
  await expect(page.locator(".pin")).toHaveCount(0);
  await expect(ficha(page)).toBeHidden();
  await expect(page.locator("#guia")).toBeVisible();
  await expect(page.locator(".guia-dedo")).toBeHidden();
  await page.reload(); await listo(page);
  await expect(page.locator("#guia")).toBeVisible();
  await expect(page.locator(".guia-dedo")).toBeHidden();

  // Con el lugar marcado, el formulario empieza en la segunda pregunta
  await mapa(page).click({ position: { x: 60, y: 250 } });
  await page.getByRole("button", { name: "Reportar esta calle" }).click();
  await pasoActual(page, 2);
  expect(await page.evaluate(() => window.pidioUbicacion)).toBeUndefined();
});

test("el mapa se acerca solo para que se vean las calles, y propone el nombre de la que se tocó", async ({ page, abrir }) => {
  await abrir(); await listo(page);
  expect(await acercamiento(page)).toBe(13);
  await mapa(page).scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector("#lienzo").scrollIntoView({ block: "center", behavior: "instant" }));
  await expect.poll(() => acercamiento(page)).toBe(15);
  await page.waitForTimeout(400);                       // lo que dura el acercamiento

  // Una calle que quede cómoda en la pantalla, lejos de los bordes, de los ríos y de las demás calles con nombre
  const caja = await mapa(page).boundingBox();
  const metros = (a, b) => Math.hypot((a.lat - b.lat) * 110574, (a.lon - b.lon) * 111280);
  const porMetros = (linea) => linea.slice(1).flatMap(([lat, lon], i) => Array.from({ length: 41 }, (_, k) => ({ lat: linea[i][0] + (lat - linea[i][0]) * k / 40, lon: linea[i][1] + (lon - linea[i][1]) * k / 40 })));
  const calles = CALLES.map((c) => ({ nombre: c.nombre, puntos: c.tramos.flatMap(porMetros) }));
  const rios = leerJSON("rios.json").elements.flatMap((r) => porMetros(r.geometry.map((p) => [p.lat, p.lon])));
  const elegido = calles.flatMap((c) => c.puntos.map((p) => ({ nombre: c.nombre, ...p, ...enElMapa(p, 15, caja) })))
    .filter((p) => p.x > 60 && p.x < caja.width - 40 && p.y > 70 && p.y < caja.height - 40)
    .find((p) => rios.every((r) => metros(p, r) > 60) && calles.every((c) => c.nombre === p.nombre || c.puntos.every((q) => metros(p, q) > 25)));
  expect(elegido, "hay alguna calle a la vista").toBeTruthy();
  await mapa(page).click({ position: { x: elegido.x, y: elegido.y } });
  await expect(page.locator("#ficha-lugar-titulo")).toHaveText("Cerca de " + elegido.nombre);
  await page.getByRole("button", { name: "Reportar esta calle" }).click();

  const propuesta = page.locator("#cercanas-lista").getByRole("button", { name: elegido.nombre, exact: true });
  await expect(page.locator("#cercanas")).toContainText("Según el mapa, puede ser:");
  await propuesta.click();
  await expect(propuesta).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Calle o referencia")).toHaveValue(elegido.nombre);
  await siguiente(page); await pasoActual(page, 3);
});

test("al tocar un río sale su nombre, y ahí mismo se puede reportar", async ({ page, abrir }) => {
  await abrir(); await listo(page);
  await page.clock.setSystemTime(new Date(AHORA));      // el reloj camina: Leaflet lo necesita para mover el mapa
  await page.evaluate(() => document.querySelector("#lienzo").scrollIntoView({ block: "center", behavior: "instant" }));
  await expect.poll(() => acercamiento(page)).toBe(15);
  await page.waitForTimeout(400);
  const caja = await mapa(page).boundingBox(), rio = leerJSON("rios.json").elements.find((e) => e.tags.name === "Río de prueba");
  const [a, b] = rio.geometry.slice(-2), medio = { lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 }, donde = enElMapa(medio, 15, caja);
  await mapa(page).click({ position: donde });
  await expect(page.locator(".ventana")).toContainText("Río de prueba");
  await expect(page.locator(".pin")).toHaveCount(0);
  await page.locator(".ventana").getByRole("button", { name: "Reportar este lugar" }).click();
  await expect(page.locator(".ventana")).toHaveCount(0);
  await expect(page.locator(".pin")).toHaveCount(1);
  await page.getByRole("button", { name: "Reportar esta calle" }).click();
  await page.getByLabel("Calle o referencia").fill("Junto al río de prueba");
  await siguiente(page);
  await page.locator(".opcion", { hasText: "Desborde" }).click(); await pasoActual(page, 4);
  await page.locator(".gravedad", { hasText: "No se puede" }).click(); await pasoActual(page, 5);
  await enviar(page);
  await expect(page.locator("#reportes-lista .reporte")).toHaveCount(1);
  // El lugar guardado es el del río, no el del botón
  const guardado = await page.evaluate(() => JSON.parse(localStorage.getItem("plad_demo_reportes"))[0]);
  expect(Math.abs(guardado.lat - medio.lat)).toBeLessThan(.0004); expect(Math.abs(guardado.lon - medio.lon)).toBeLessThan(.0004);
});

test("si la persona ya movió el mapa, no se le cambia", async ({ page, abrir }) => {
  await abrir(); await listo(page);
  // Que asome solo la parte de arriba, con los botones de acercar
  await page.evaluate(() => { const r = document.querySelector("#lienzo").getBoundingClientRect(); window.scrollTo({ top: scrollY + r.top - innerHeight + 130, behavior: "instant" }); });
  await page.locator(".leaflet-control-zoom-in").click();
  await expect.poll(() => acercamiento(page)).toBe(14);
  await page.evaluate(() => document.querySelector("#lienzo").scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(700);
  expect(await acercamiento(page)).toBe(14);
});

test("el botón «atrás» del celular cierra el formulario, no la página, y lo escrito no se pierde", async ({ page, abrir }) => {
  await abrir(); await listo(page);
  const ventana = page.locator("#reportar-ventana"), direccion = page.url();
  await mapa(page).click({ position: { x: 60, y: 250 } });
  await page.getByRole("button", { name: "Reportar esta calle" }).click();
  await page.getByLabel("Calle o referencia").fill("Calle a medio escribir");
  await siguiente(page); await pasoActual(page, 3);
  await page.goBack();
  await expect(ventana).toBeHidden();
  expect(page.url()).toBe(direccion);
  await expect(ficha(page)).toBeVisible();                // el lugar sigue marcado
  await expect(page.locator("#mapa-casa #lienzo")).toBeVisible();

  await page.getByRole("button", { name: "Reportar esta calle" }).click();
  await pasoActual(page, 3);
  await page.getByRole("button", { name: "Volver al paso anterior" }).click();
  await expect(page.getByLabel("Calle o referencia")).toHaveValue("Calle a medio escribir");
  // Al recargar con la ventana abierta, la página abre normal
  await page.reload(); await listo(page);
  await expect(ventana).toBeHidden();
});

test("cuando sale el teclado del celular, el botón de seguir no queda tapado", async ({ page, abrir }) => {
  await abrir(); await listo(page);
  await mapa(page).click({ position: { x: 60, y: 250 } });
  await page.getByRole("button", { name: "Reportar esta calle" }).click();
  await pasoActual(page, 2);
  await page.waitForTimeout(600);                         // la ventana termina de subir
  const ventana = page.locator("#reportar-ventana"), campo = page.getByLabel("Calle o referencia"), boton = page.getByRole("button", { name: "Siguiente" });
  // Así avisa el navegador cuánto queda libre encima del teclado. En el iPhone, además, la página se corre.
  const quedaLibre = (alto, corrido) => page.evaluate(([alto, corrido]) => {
    Object.defineProperties(window.visualViewport, { height: { configurable: true, get: () => alto }, offsetTop: { configurable: true, get: () => corrido } });
    window.visualViewport.dispatchEvent(new Event("resize"));
  }, [alto, corrido]);
  const antes = await ventana.boundingBox();
  await campo.focus();
  await quedaLibre(400, 90);
  const b = await boton.boundingBox(), c = await campo.boundingBox();
  expect(b.y + b.height).toBeLessThanOrEqual(490);
  expect(c.y).toBeGreaterThanOrEqual(90);
  expect(c.y + c.height).toBeLessThanOrEqual(b.y);
  // Al guardarse el teclado, la ventana vuelve a su tamaño
  await quedaLibre(page.viewportSize().height, 0);
  expect(await ventana.boundingBox()).toEqual(antes);
});

test("solo con el teclado también se puede reportar", async ({ page, abrir }) => {
  await abrir(); await listo(page);
  await mapa(page).focus();
  await page.keyboard.press("Enter");                     // marca el centro del mapa
  await expect(page.locator(".pin")).toBeVisible();
  await page.getByRole("button", { name: "Reportar esta calle" }).focus();
  await page.keyboard.press("Enter"); await pasoActual(page, 2);
  await page.getByLabel("Calle o referencia").focus();
  await page.keyboard.type("Calle de prueba");
  await page.keyboard.press("Enter"); await pasoActual(page, 3);
  await page.locator('input[value="Inundada"]').focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");                // recorrer las respuestas no cambia de paso
  await page.waitForTimeout(500); await pasoActual(page, 3);
  await expect(page.locator('input[value="Desborde"]')).toBeChecked();
  await page.keyboard.press("Enter"); await pasoActual(page, 4);
  await page.locator('input[name="gravedad"][value="3"]').focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter"); await pasoActual(page, 5);
  await page.getByRole("button", { name: "Enviar reporte" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#mensaje-reporte")).toHaveText("Gracias. Tu reporte ya está en el mapa.");
  await expect(page.getByRole("button", { name: "Ver en el mapa" })).toBeFocused();
});

test("en un celular viejo, que no conoce <dialog>, se reporta igual", async ({ page, abrir }) => {
  await page.addInitScript(() => { for (const f of ["showModal", "show", "close"]) delete HTMLDialogElement.prototype[f]; });
  await abrir(); await listo(page);
  await llenar(page); await enviar(page);
  await expect(page.locator("#mensaje-reporte")).toHaveText("Gracias. Tu reporte ya está en el mapa.");
  await cerrarVentana(page);
  await expect(page.locator("#reportes-lista .reporte")).toHaveCount(1);
  await expect(page.locator("#mapa-casa #lienzo")).toBeVisible();
});

test("si el mapa no carga, todavía se puede reportar con la ubicación", async ({ page, context, abrir }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -1.5602, longitude: -80.8101 });
  await abrir({ fallas: ["leaflet"] });
  await page.getByRole("button", { name: "Reportar una calle" }).click();
  await expect(mapa(page)).toContainText("No pudimos cargar el mapa. Revisa tu señal.");
  await expect(page.locator("#guia")).toBeHidden();
  await page.getByRole("button", { name: "Usar mi ubicación" }).click();
  await expect(page.locator("#lugar-texto")).toContainText("Lugar marcado");
  await siguiente(page); await pasoActual(page, 2);
});

test("en una emergencia, el aviso y el botón del 911 se ven sin bajar", async ({ page, abrir, supabase }) => {
  await supabase.bd.query("update public.emergencia set activa = true, titulo = 'Emergencia de prueba por lluvias', mensaje = 'Aléjate de las quebradas. Sube a un lugar alto si vives junto al río. (Mensaje de prueba.)'");
  await abrir({ supabase }); await listo(page);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  for (const que of ["#indicador-mar", "#indicador-lluvia", "#emergencia-titulo", '#emergencia a[href="tel:911"]']) await expect(page.locator(que).first(), que).toBeInViewport({ ratio: 1 });
  // En el celular más chico, por lo menos el título
  await page.setViewportSize({ width: 360, height: 640 });
  await expect(page.locator("#emergencia-titulo")).toBeInViewport({ ratio: 1 });
  // Al apagarla, la portada vuelve a su tamaño
  await supabase.bd.query("update public.emergencia set activa = false");
  await page.reload(); await listo(page);
  await expect(page.locator("body")).not.toHaveClass(/en-emergencia/);
  await expect(page.locator(".lema")).toBeVisible();
});

test("los números se comparan con algo conocido: una persona y un balde", async ({ page, abrir }) => {
  await abrir();
  const ola = page.locator("#figura-ola figcaption"), lluvia = page.locator("#figura-lluvia figcaption");
  await expect(ola).toHaveText(/^Ahora: olas de1,6\smSon tan altas como una persona\.$/);
  await expect(lluvia).toHaveText(/^Ahora: lluvia de 24 horas/);
  await expect(page.locator("#figura-ola svg")).toBeVisible();
  // Al tocar una barra del gráfico, la figura muestra esa hora
  const area = page.locator("#grafico-olas .grafico-area"), caja = await area.boundingBox();
  await area.click({ position: { x: caja.width * .92, y: caja.height / 2 } });
  await expect(ola).toHaveText(/^Sábado \d\d:00: olas de/);

  const frases = await page.evaluate(() => {
    const caja = document.createElement("figure"); document.body.append(caja);
    const u = { cuando: "Ahora", peligro: 2.5, periodo: 12 }, texto = () => caja.querySelector("figcaption").lastChild.textContent;
    const olas = [.2, .5, 1, 1.2, 1.5, 1.6, 2.4, 3, 4.2, null].map((altura) => { window.Figuras.mostrarOla(caja, { ...u, altura, tope: 4.2 }); return texto(); });
    const lluvias = [0, 2, 10, 20, 31, 58, null].map((mm) => { window.Figuras.mostrarBaldes(caja, { cuando: "Ahora", mm, tope: 60, precaucion: 20, peligro: 50 }); return texto(); });
    const llenos = [...caja.querySelectorAll(".balde-agua")].length;
    return { olas, lluvias, llenos };
  });
  expect(frases.olas).toEqual(["Le llegan al tobillo a una persona.", "Le llegan a la rodilla a una persona.", "Le llegan a la cintura a una persona.", "Le llegan al pecho a una persona.", "Le llegan al cuello a una persona.", "Son tan altas como una persona.", "Son más altas que una persona.", "Son casi el doble de altas que una persona.", "Son más del doble de altas que una persona.", "No sabemos cómo estarán a esa hora."]);
  expect(frases.lluvias).toEqual(["Nada de lluvia.", "Es como vaciar menos de medio balde en cada metro cuadrado.", "Es como vaciar medio balde en cada metro cuadrado.", "Es como vaciar un balde en cada metro cuadrado.", "Es como vaciar un balde y medio en cada metro cuadrado.", "Es como vaciar 3 baldes en cada metro cuadrado.", "No sabemos cuánto lloverá hasta esa hora."]);
  expect(frases.llenos).toBe(5);
});

test("el menú marca la sección que se está viendo", async ({ page, abrir }) => {
  await abrir(); await listo(page);
  await expect(page.locator(".menu [aria-current]")).toHaveCount(0);
  for (const [seccion, nombre] of [["mar", "Mar"], ["servicios", "Servicios"], ["mapa", "Calles"]]) {
    await page.evaluate((id) => document.getElementById(id).scrollIntoView({ block: "start", behavior: "instant" }), seccion);
    await expect(page.locator(".menu [aria-current]")).toHaveText(nombre);
    await expect(page.locator(".menu [aria-current]")).toBeInViewport({ ratio: 1 });
  }
});

test("calles.json solo trae nombres de calles, dentro de la zona", async () => {
  expect(CALLES.length).toBeGreaterThan(15);
  expect(new Set(CALLES.map((c) => c.nombre)).size).toBe(CALLES.length);
  for (const { nombre, tramos } of CALLES) {
    expect(nombre).toMatch(/^[\p{L}\d .'-]{3,60}$/u);
    for (const tramo of tramos) {
      expect(tramo.length, nombre).toBeGreaterThan(1);
      for (const [lat, lon] of tramo) { expect(lat).toBeGreaterThan(-1.75); expect(lat).toBeLessThan(-1.38); expect(lon).toBeGreaterThan(-80.92); expect(lon).toBeLessThan(-80.62); }
    }
  }
});
