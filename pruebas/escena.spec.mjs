// El mar de la portada (js/escena.js): se pinta, se mueve, ahorra y nunca estorba.
// Aquí sí se permite el dibujo en 3D. Este computador lo hace con el procesador, que es
// lento: por eso cada prueba decide si la página lo cree rápido o lento.
import { test, expect, leerJSON } from "./ayudas.mjs";

test.use({ launchOptions: {}, contextOptions: { reducedMotion: "no-preference" } });

// La página mide cuánto demora en pintar leyendo un punto del dibujo. Sin esa espera, parece rápido.
const rapido = (page) => page.addInitScript(() => { WebGLRenderingContext.prototype.readPixels = () => {}; });
const lento = (page) => page.addInitScript(() => {
  WebGLRenderingContext.prototype.readPixels = () => { const fin = performance.now() + 30; while (performance.now() < fin); };
});
const escena = (page) => page.locator("#escena");
const pintada = (page) => expect(escena(page)).toHaveClass(/con-mar/, { timeout: 20000 });

// Cuántos colores distintos hay en la portada: una mancha negra o lisa tendría muy pocos
async function colores(page) {
  const foto = (await escena(page).screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(async (foto) => {
    const im = new Image(); im.src = "data:image/png;base64," + foto; await im.decode();
    const c = document.createElement("canvas"); c.width = 60; c.height = 100;
    const x = c.getContext("2d"); x.drawImage(im, 0, 0, 60, 100);
    const d = x.getImageData(0, 0, 60, 100).data, vistos = new Set();
    for (let i = 0; i < d.length; i += 4) vistos.add([d[i] >> 3, d[i + 1] >> 3, d[i + 2] >> 3].join());
    return vistos.size;
  }, foto);
}
const lugares = (page) => page.locator(".bote").evaluateAll((l) => l.map((e) => e.style.transform));

test("la bahía se pinta y los botes se mueven con las olas", async ({ page, abrir }) => {
  await rapido(page);
  await abrir({ relojVivo: true });
  await pintada(page);
  await expect(page.locator("#escena-leyenda")).toHaveText(/^Así están las olas ahora: 1,6\sm/);
  expect(await colores(page)).toBeGreaterThan(60);
  const antes = await lugares(page);
  await expect.poll(() => lugares(page)).not.toEqual(antes);
});

test("a cada hora le toca su cielo, y los colores de la página lo acompañan", async ({ page }) => {
  await page.goto("./");
  const de = (hora, codigo = 1) => page.evaluate(([h, codigo]) => {
    window.Escena.mostrar({ ms: new Date("2026-12-24T" + h + ":00-05:00").getTime(), ola: 1, periodo: 12, direccion: 230, codigo, peligro: false });
    const estilo = getComputedStyle(document.querySelector(".portada")), luz = (n) => estilo.getPropertyValue(n).match(/\d+/g).reduce((s, v) => s + Number(v), 0);
    return { momento: document.querySelector("#escena").dataset.momento, arriba: luz("--cielo-alto"), abajo: luz("--cielo-bajo") };
  }, [hora, codigo]);
  const noche = await de("03:00"), dia = await de("12:00"), tarde = await de("18:05"), tormenta = await de("12:00", 95);
  expect([noche.momento, dia.momento, tarde.momento]).toEqual(["noche", "dia", "tarde"]);
  expect(noche.abajo).toBeLessThan(tarde.abajo); expect(tarde.abajo).toBeLessThan(dia.abajo);
  expect(tormenta.abajo).toBeLessThan(dia.abajo);
  // Donde va el título, el cielo siempre es oscuro
  for (const c of [noche, dia, tarde, tormenta]) expect(c.arriba).toBeLessThan(260);
});

test("el sol y la luna están donde deben", async ({ page }) => {
  await page.goto("./");
  const de = (fecha) => page.evaluate((f) => window.Escena.astros(new Date(f).getTime()), fecha);
  // Puerto López está casi en la línea ecuatorial: el sol sale cerca de las 6 y se oculta cerca de las 18
  expect((await de("2026-03-20T12:25:00-05:00")).sol.altura).toBeGreaterThan(86);
  for (const [hora, minimo, maximo] of [["05:55", -8, 2], ["06:45", 3, 14], ["18:00", 1, 8], ["18:40", -8, 0]]) {
    const { altura } = (await de("2026-12-24T" + hora + ":00-05:00")).sol;
    expect(altura, hora).toBeGreaterThan(minimo); expect(altura, hora).toBeLessThan(maximo);
  }
  const tarde = (await de("2026-12-24T18:10:00-05:00")).sol.rumbo;
  expect(tarde).toBeGreaterThan(240); expect(tarde).toBeLessThan(252);                  // en diciembre se oculta al oeste-suroeste
  // Luna llena el 24 de diciembre de 2026 y luna nueva el 9 de diciembre
  expect((await de("2026-12-24T01:00:00-05:00")).iluminada).toBeGreaterThan(.98);
  expect((await de("2026-12-09T01:00:00-05:00")).iluminada).toBeLessThan(.03);
});

test("en un celular lento queda el mar sencillo, que también se mueve", async ({ page, abrir }) => {
  await lento(page);
  await abrir({ relojVivo: true });
  await expect.poll(() => page.locator("#escena-lienzo").evaluate((c) => c.width), { timeout: 20000 }).toBe(1);
  await expect(escena(page)).not.toHaveClass(/con-mar/);
  expect(await colores(page)).toBeGreaterThan(20);
  const antes = await lugares(page);
  await expect.poll(() => lugares(page)).not.toEqual(antes);
});

test("si la persona pidió menos movimiento, la portada queda quieta", async ({ page, abrir }) => {
  await rapido(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await abrir({ relojVivo: true });
  await pintada(page);
  const antes = await lugares(page), pintados = await page.evaluate(() => {
    window.cuadros = 0;
    const dibujar = WebGLRenderingContext.prototype.drawArrays;
    WebGLRenderingContext.prototype.drawArrays = function (...a) { window.cuadros++; return dibujar.apply(this, a); };
    return document.getAnimations().filter((a) => a.playState === "running").length;
  });
  await page.waitForTimeout(700);
  expect(await lugares(page)).toEqual(antes);
  expect(await page.evaluate(() => window.cuadros)).toBe(0);
  expect(pintados).toBe(0);
});

test("cuando la portada no se ve, deja de dibujar", async ({ page, abrir }) => {
  await rapido(page);
  await abrir({ relojVivo: true });
  await pintada(page);
  await page.evaluate(() => {
    const dibujar = WebGLRenderingContext.prototype.drawArrays;
    window.cuadros = 0;
    WebGLRenderingContext.prototype.drawArrays = function (...a) { window.cuadros++; return dibujar.apply(this, a); };
  });
  await expect.poll(() => page.evaluate(() => window.cuadros)).toBeGreaterThan(2);
  await page.locator("#turismo").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const antes = await page.evaluate(() => window.cuadros);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.cuadros)).toBe(antes);
});

test("en Peligro no salen botes, y sin datos la portada no dice ninguna altura", async ({ page, abrir }) => {
  const mar = leerJSON("mar.json");
  mar.hourly.wave_height = mar.hourly.wave_height.map(() => 3.1);
  const s = await abrir({ mar, relojVivo: true });
  await expect(page.locator("#indicador-mar")).toContainText("Peligro");
  for (const bote of await page.locator(".bote").all()) await expect(bote).toBeHidden();
  s.cortado = true; s.fallas.add("mar");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator("#indicador-mar")).not.toContainText("Peligro");
  await expect(page.locator("#escena-leyenda")).toBeHidden();
});
