// El mar de la portada (js/escena.js): se pinta, se mueve, ahorra y nunca estorba.
// Aquí sí se permite el dibujo en 3D. Lo rápido que sea depende de cada computador: por eso
// cada prueba decide si la página lo cree rápido o lento.
import { test, expect, leerJSON } from "./ayudas.mjs";

test.use({ contextOptions: { reducedMotion: "no-preference" } });
const VIVA = { relojVivo: true, mar3d: true };

// La página mide cuánto demora en pintar leyendo un punto del dibujo. Sin esa espera, parece rápido.
const rapido = (page) => page.addInitScript(() => { WebGLRenderingContext.prototype.readPixels = () => {}; });
const lento = (page) => page.addInitScript(() => {
  WebGLRenderingContext.prototype.readPixels = () => { const fin = performance.now() + 30; while (performance.now() < fin); };
});
const escena = (page) => page.locator("#escena");
const pintada = (page) => expect(escena(page)).toHaveClass(/con-mar/, { timeout: 20000 });

// Cuántos colores distintos hay en la portada: una mancha negra o lisa tendría muy pocos
async function colores(page, s) {
  const antes = s.errores.length;
  const foto = (await escena(page).screenshot({ animations: "disabled" })).toString("base64");
  // En WebKit, para tomar la foto Playwright mete un estilo suyo y la página lo rechaza, como debe. No es un error nuestro
  s.errores = s.errores.filter((t, i) => i < antes || !/^Refused to apply a stylesheet because its hash/.test(t));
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
  const s = await abrir(VIVA);
  await pintada(page);
  await expect(page.locator("#escena-leyenda")).toHaveText(/^Así están las olas ahora: 1,6\sm/);
  expect(await colores(page, s)).toBeGreaterThan(60);
  const antes = await lugares(page);
  await expect.poll(() => lugares(page)).not.toEqual(antes);
});

test("a cada hora le toca su cielo, y los colores de la página lo acompañan", async ({ page, abrir }) => {
  await abrir();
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

test("el sol y la luna están donde deben", async ({ page, abrir }) => {
  await abrir();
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
  const s = await abrir(VIVA);
  await expect.poll(() => page.locator("#escena-lienzo").evaluate((c) => c.width), { timeout: 20000 }).toBe(1);
  await expect(escena(page)).not.toHaveClass(/con-mar/);
  expect(await colores(page, s)).toBeGreaterThan(20);
  const antes = await lugares(page);
  await expect.poll(() => lugares(page)).not.toEqual(antes);
});

test("si el celular solo estaba ocupado al abrir, se insiste y el mar se pinta", async ({ page, abrir }) => {
  await page.addInitScript(() => {
    let veces = 0;
    WebGLRenderingContext.prototype.readPixels = () => { if (++veces > 3) return; const fin = performance.now() + 20; while (performance.now() < fin); };
  });
  await abrir(VIVA);
  await pintada(page);
});

test("el mar sencillo también lleva los datos de verdad", async ({ page, abrir }) => {
  const mar = leerJSON("mar.json"), clima = leerJSON("clima.json");
  mar.current.wave_height = 2.4; clima.current.weather_code = 65;
  await abrir({ mar, clima });
  const ver = () => page.evaluate(() => ({
    olas: document.querySelector("#escena").style.getPropertyValue("--alto-ola"), llueve: !document.querySelector(".gotas").hidden,
    estrellas: Number(document.querySelector(".estrellas").style.opacity), luna: document.querySelector(".sol").matches(".sol-luna:not([hidden])")
  }));
  await expect.poll(ver).toEqual({ olas: "1.50", llueve: true, estrellas: 0, luna: false });
  // Una noche despejada
  await page.evaluate(() => window.Escena.mostrar({ ms: new Date("2026-12-24T03:00:00-05:00").getTime(), ola: 0.9, periodo: 12, direccion: 230, codigo: 0, peligro: false }));
  const noche = await ver();
  expect(noche).toMatchObject({ olas: "0.56", llueve: false, luna: true });
  expect(noche.estrellas).toBeGreaterThan(.8);
});

// Pasó de verdad el 24 de diciembre de 2026: un solazo, y la portada con lluvia
for (const [caso, hora, ahora, texto, llueve] of [
  ["con sol no llueve, aunque el pronóstico diga garúa", "13:45", { weather_code: 55, cloud_cover: 41, shortwave_radiation: 792 }, "Casi despejado. Según el pronóstico, puede caer una garúa.", false],
  ["con el cielo oscuro, la garúa fuerte sí se ve", "13:45", { weather_code: 55, cloud_cover: 100, shortwave_radiation: 190 }, "Garúa fuerte", true],
  ["la garúa ligera solo se avisa", "13:45", { weather_code: 51, cloud_cover: 98, shortwave_radiation: 300 }, "Nublado. Según el pronóstico, puede caer una garúa.", false],
  ["un aguacero de verdad se ve siempre", "13:45", { weather_code: 82, cloud_cover: 60, shortwave_radiation: 700 }, "Aguaceros muy fuertes", true],
  ["con nubes altas y buen sol no dice nublado", "13:45", { weather_code: 3, cloud_cover: 95, shortwave_radiation: 700 }, "Algo nublado", false],
  ["de noche se miran las nubes", "21:00", { weather_code: 80, cloud_cover: 15, shortwave_radiation: 0 }, "Casi despejado. Según el pronóstico, puede caer una garúa.", false],
  ["de noche y nublado, los aguaceros se ven", "21:00", { weather_code: 80, cloud_cover: 100, shortwave_radiation: 0 }, "Aguaceros ligeros", true],
  ["si faltan esos datos, vale lo que diga el pronóstico", "13:45", { weather_code: 61, cloud_cover: undefined, shortwave_radiation: undefined }, "Lluvia ligera", true]
]) test("el cielo de la portada: " + caso, async ({ page, abrir }) => {
  const clima = leerJSON("clima.json");
  Object.assign(clima.current, ahora, { time: "2026-12-24T" + hora });
  await abrir({ clima, hora: "2026-12-24T" + hora + ":00-05:00" });
  await expect(page.locator("#clima-fichas .ficha").first()).toContainText(texto);
  await expect(page.locator("#clima-fichas .ficha").first()).not.toContainText(texto + ".");
  await expect.poll(() => page.locator(".gotas").evaluate((g) => !g.hidden)).toBe(llueve);
});

test("si la persona pidió menos movimiento, la portada queda quieta", async ({ page, abrir }) => {
  await rapido(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await abrir(VIVA);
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
  await abrir(VIVA);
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
  const s = await abrir({ ...VIVA, mar });
  await expect(page.locator("#indicador-mar")).toContainText("Peligro");
  for (const bote of await page.locator(".bote").all()) await expect(bote).toBeHidden();
  s.cortado = true; s.fallas.add("mar");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator("#indicador-mar")).not.toContainText("Peligro");
  await expect(page.locator("#escena-leyenda")).toBeHidden();
});
