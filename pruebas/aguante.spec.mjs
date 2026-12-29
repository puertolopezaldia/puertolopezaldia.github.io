// Aguante: qué pasa cuando entra mucha gente a la vez o un servicio de afuera se cae.
import { test, expect, AHORA, leer, llenar, enviar } from "./ayudas.mjs";

const SITIOS = { clima: "clima.json", mar: "mar.json", marExtra: "mar_opcional.json" };
// La copia que guarda el programa de alertas en la base (scripts/alertas.mjs), de hace unos minutos
async function guardarCopia(supabase, haceMinutos) {
  for (const [clave, archivo] of Object.entries(SITIOS)) {
    await supabase.bd.query("insert into public.pronostico (clave, datos, actualizado) values ($1, $2, now() - make_interval(mins => $3))", [clave, leer(archivo), haceMinutos]);
  }
}
const copiasPedidas = (supabase) => supabase.pedidos.filter((p) => p.ruta.includes("/pronostico")).length;

test("si Open-Meteo no responde, el pronóstico sale de la copia de la base", async ({ page, abrir, supabase }) => {
  await guardarCopia(supabase, 25);
  await abrir({ supabase, fallas: ["clima:500", "mar:500", "marExtra:500"] });
  await expect(page.locator("#estado-datos")).toHaveText(/^Actualizado hoy a las 06:4[45]$/);
  await expect(page.locator("#indicador-mar")).toContainText("Olas hasta 2,3 m");
  await expect(page.locator("#indicador-lluvia")).toContainText("58 mm en 24 h");
  await expect(page.locator("#mar-aviso")).toBeHidden();
  await expect(page.locator("#mar-fichas")).toContainText("Agua del mar");
  await expect(page.locator("#grafico-olas .barra")).toHaveCount(72);
});

test("si la copia también es vieja, la usa pero lo dice", async ({ page, abrir, supabase }) => {
  await guardarCopia(supabase, 300);
  await abrir({ supabase, fallas: ["clima", "mar", "marExtra"] });
  await expect(page.locator("#estado-datos")).toHaveText(/02:(09|10)/);
  await expect(page.locator("#estado-datos")).not.toHaveClass(/al-dia/);
  await expect(page.locator("#indicador-mar")).toContainText("Olas hasta 2,3 m");
});

test("cuando Open-Meteo responde, la copia ni se pide", async ({ page, abrir, supabase }) => {
  await guardarCopia(supabase, 25);
  await abrir({ supabase });
  await expect(page.locator("#estado-datos")).toHaveText("Actualizado hoy a las 07:10");
  expect(copiasPedidas(supabase)).toBe(0);
});

test("al volver a la página solo se pide lo que ya está viejo", async ({ page, abrir, supabase }) => {
  const s = await abrir({ supabase });
  await expect(page.locator("#nota-rios")).toContainText("tramos");
  const volver = async (minutos) => {
    supabase.pedidos.length = 0; s.pedidos.length = 0;
    await page.clock.setFixedTime(new Date(Date.parse(AHORA) + minutos * 60000));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(400);
    const tablas = supabase.pedidos.map((p) => p.ruta.match(/\/rest\/v1\/(\w+)/)?.[1]).filter(Boolean);
    return [...new Set([...tablas, ...s.pedidos.filter((p) => p !== "mosaico")])].sort();
  };
  expect(await volver(2)).toEqual([]);
  expect(await volver(6)).toEqual(["emergencia", "reportes_visibles"]);
  expect(await volver(17)).toEqual(["clima", "emergencia", "mar", "marExtra", "reportes_visibles"]);
  expect(await volver(31)).toEqual(expect.arrayContaining(["cauces", "emergencia", "negocios", "reportes_visibles"]));
});

test("desde una misma conexión, el tercer «ya está bien» no oculta un reporte", async ({ page, abrir, supabase }) => {
  const r = await supabase.sembrar({ calle: "Calle que sigue inundada" });
  const s = await abrir({ supabase });
  const fila = page.locator("#reportes-lista .reporte");
  await page.addInitScript(() => localStorage.clear());              // cada vez que se abre, parece otro celular
  for (const esperado of ["Gracias por avisar", "Gracias por avisar", "Ya avisaron varios desde tu misma conexión."]) {
    if (esperado.startsWith("Ya")) s.cortado = true;                 // el navegador anota el 409 en la consola
    await fila.getByRole("button", { name: "Ya está bien" }).click();
    await expect(fila).toContainText(esperado);
    await page.reload();
    await expect(fila).toHaveCount(1);
  }
  expect((await supabase.bd.query("select count(*)::int as n from public.votos where reporte_id = $1", [r.id])).rows[0].n).toBe(2);
  // Un vecino con otra conexión sí puede avisar
  supabase.conexion = "192.0.2.77";
  await fila.getByRole("button", { name: "Ya está bien" }).click();
  await expect(fila).toContainText("Gracias por avisar");
});

test("si la base frena los envíos, el reporte queda guardado y sale después", async ({ page, abrir, supabase }) => {
  for (let i = 0; i < 12; i++) await supabase.atender({ metodo: "POST", url: "https://prueba.supabase.co/rest/v1/reportes", cabeceras: { "content-type": "application/json", apikey: "sb_publishable_de_prueba" }, cuerpo: Buffer.from(JSON.stringify({ id: crypto.randomUUID(), lat: -1.5571, lon: -80.8122, calle: "Calle de prueba " + i, tipo: "Lodo", gravedad: 1 })) });
  const s = await abrir({ supabase }); s.cortado = true;
  await expect(page.locator("#reportes-lista .reporte").first()).toBeVisible();
  const antes = (await supabase.bd.query("select count(*)::int as n from public.reportes")).rows[0].n;
  await expect(page.locator("#nota-rios")).toContainText("tramos");
  await llenar(page, { calle: "Calle de prueba frenada" }); await enviar(page);
  await expect(page.locator("#mensaje-reporte")).toContainText(/guardad|más tarde/i);
  expect((await supabase.bd.query("select count(*)::int as n from public.reportes")).rows[0].n).toBe(antes);
});
