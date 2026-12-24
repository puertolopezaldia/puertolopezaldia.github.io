// Dibujar un canal que falta en el mapa: se toca por donde pasa el agua, se envía, y sale para todos
// cuando un moderador lo aprueba. La parte del panel está en fase-d.spec.mjs.
import { test, expect, textosConPocoContraste, controlesChicos } from "./ayudas.mjs";

const RIOS = "5 tramos de ríos y quebradas en el mapa.";
const nota = (page) => page.locator("#nota-rios");
const ventana = (page) => page.locator("#canal-ventana");
const texto = (page) => page.locator("#canal-texto");
const puntos = (page) => page.locator("path.trazo-punto");
const error = (page) => page.locator("#error-canal");
const mensaje = (page) => page.locator("#mensaje-canal");
const boton = (page, nombre) => ventana(page).getByRole("button", { name: nombre });
const enviados = (supabase) => supabase.pedidos.filter((p) => p.metodo === "POST" && p.ruta.includes("/cauces")).map((p) => p.cuerpo);
const filas = async (supabase) => (await supabase.bd.query("select id, tipo, nombre, estado, puntos from public.cauces")).rows;

async function empezar(page) {
  await expect(nota(page)).toContainText("tramos");
  await page.getByRole("button", { name: "Dibújalo en el mapa" }).click();
  await expect(ventana(page)).toBeVisible();
  // La ventana termina de subir y el mapa toma su tamaño
  await expect.poll(() => page.evaluate(() => document.querySelector("#canal-ventana").getAnimations().length)).toBe(0);
  await expect(page.locator("#mapa-canal #lienzo")).toBeVisible();
}
// Toca el mapa. Los lugares van de 0 a 1: (0, 0) es la esquina de arriba a la izquierda.
async function tocar(page, ...lugares) {
  for (const [x, y] of lugares) {
    const cuantos = await puntos(page).count();
    const caja = await page.locator("#lienzo").boundingBox();
    await page.locator("#lienzo").click({ position: { x: caja.width * x, y: caja.height * y } });
    await expect(puntos(page)).toHaveCount(cuantos + 1);
  }
}
const LINEA = [[.4, .35], [.5, .45], [.6, .55]];
async function dibujarYEnviar(page, { tipo = "Canal", nombre = "" } = {}) {
  await tocar(page, ...LINEA);
  await boton(page, "Siguiente").click();
  await ventana(page).locator(".opcion", { hasText: tipo }).click();
  await page.getByLabel("¿Tiene nombre? (opcional)").fill(nombre);
  await boton(page, "Enviar dibujo").click();
}

test("se dibuja tocando el mapa, y lo ven todos cuando un moderador lo aprueba", async ({ page, abrir, supabase }) => {
  await abrir({ supabase });
  await expect(nota(page)).toHaveText(RIOS);
  await expect(page.locator(".falta-canal")).toContainText("¿Falta un canal o una quebrada?");
  await empezar(page);
  await expect(page.locator("#guia")).toHaveText("Toca donde empieza");
  await expect(texto(page)).toHaveText("Toca el mapa donde empieza el canal.");
  await expect(boton(page, "Borrar último")).toBeHidden();
  await boton(page, "Siguiente").click();
  await expect(error(page)).toHaveText("Toca el mapa por donde pasa el agua: al menos dos puntos.");

  await tocar(page, LINEA[0]);
  await expect(error(page)).toBeHidden();
  await expect(page.locator("#guia")).toBeHidden();
  await expect(texto(page)).toHaveText("Ahora toca por donde sigue, punto por punto.");
  await tocar(page, LINEA[1], LINEA[2]);
  await expect(texto(page)).toHaveText(/^Van \d+ metros\. Sigue tocando hasta donde termina\.$/);
  const largo = await texto(page).textContent();
  await boton(page, "Borrar último").click();
  await expect(puntos(page)).toHaveCount(2);
  await expect(texto(page)).not.toHaveText(largo);
  await tocar(page, LINEA[2]);
  await expect(texto(page)).toHaveText(largo);

  await boton(page, "Siguiente").click();
  await expect(page.locator("#canal-cual")).toHaveText("Paso 2 de 2");
  await expect(boton(page, "Borrar último")).toBeHidden();
  await boton(page, "Enviar dibujo").click();
  await expect(mensaje(page)).toHaveText("Elige qué es.");
  await ventana(page).locator(".opcion", { hasText: "Quebrada" }).click();
  await page.getByLabel("¿Tiene nombre? (opcional)").fill("  Quebrada   de prueba ");
  await boton(page, "Enviar dibujo").click();
  await expect(mensaje(page)).toHaveText("Gracias. Un moderador lo va a revisar. Cuando lo apruebe, lo verán todos.");

  const [cuerpo] = enviados(supabase), [fila] = await filas(supabase);
  expect(Object.keys(cuerpo).sort()).toEqual(["id", "nombre", "puntos", "tipo"]);       // nada de quién lo dibujó
  expect(fila).toEqual({ id: cuerpo.id, tipo: "Quebrada", nombre: "Quebrada de prueba", estado: "pendiente", puntos: cuerpo.puntos });
  expect(fila.puntos).toHaveLength(3);

  // Quien lo dibujó ya lo ve, y sabe que falta que lo aprueben
  await boton(page, "Ver en el mapa").click();
  await expect(ventana(page)).toBeHidden();
  await expect(page.locator(".leaflet-popup")).toContainText("Lo dibujaste tú. Por ahora solo se ve en este celular: falta que un moderador lo apruebe.");
  await expect(page.locator("path.cauce-mio")).toHaveCount(1);
  await expect(puntos(page)).toHaveCount(0);
  await expect(nota(page)).toHaveText(RIOS);

  // Los demás todavía no
  await page.evaluate(() => localStorage.removeItem("plad_mis_canales"));
  await page.reload();
  await expect(nota(page)).toHaveText(RIOS);
  await expect(page.locator("path.cauce-mio, path.cauce-vecinos")).toHaveCount(0);
  await supabase.bd.query("update public.cauces set estado = 'aprobado'");
  await page.reload();
  await expect(nota(page)).toHaveText(RIOS + " Además, 1 que dibujaron los vecinos.");
  await expect(page.locator("path.cauce-vecinos")).toHaveCount(1);
});

test("cuando lo aprueban, a quien lo dibujó no le sale dos veces; si pasa un mes sin aprobarse, se quita", async ({ page, abrir, supabase }) => {
  await abrir({ supabase }); await empezar(page);
  await dibujarYEnviar(page);
  await expect(mensaje(page)).toContainText("Gracias.");
  await page.reload();
  await expect(page.locator("path.cauce-mio")).toHaveCount(1);
  await supabase.bd.query("update public.cauces set estado = 'aprobado'");
  await page.reload();
  await expect(page.locator("path.cauce-vecinos")).toHaveCount(1);
  await expect(page.locator("path.cauce-mio")).toHaveCount(0);
  await supabase.bd.query("update public.cauces set estado = 'rechazado'");
  await page.evaluate(() => localStorage.setItem("plad_mis_canales", JSON.stringify(JSON.parse(localStorage.getItem("plad_mis_canales")).map((c) => ({ ...c, cuando: c.cuando - 31 * 864e5 })))));
  await page.reload();
  await expect(nota(page)).toHaveText(RIOS);
  await expect(page.locator("path.cauce-vecinos, path.cauce-mio")).toHaveCount(0);
});

test("mientras se dibuja, cada toque es un punto: nada más responde ni se marca un reporte", async ({ page, abrir, supabase }) => {
  await supabase.sembrar({ lat: -1.5597, lon: -80.8114 });
  await abrir({ supabase }); await empezar(page);
  // El reporte está justo en el centro del mapa
  const caja = await page.locator("#lienzo").boundingBox();
  const centro = await page.locator("path.marca-reporte").boundingBox();
  await tocar(page, [(centro.x + centro.width / 2 - caja.x) / caja.width, (centro.y + centro.height / 2 - caja.y) / caja.height]);
  await expect(page.locator(".leaflet-popup")).toHaveCount(0);
  await expect(page.locator(".pin")).toHaveCount(0);
  // Dos toques rápidos son dos puntos, no un acercamiento
  const mosaico = () => page.evaluate(() => Math.max(0, ...[...document.querySelectorAll(".leaflet-tile-container:not([style*='opacity: 0']) img")].map((i) => Number(i.src.split("/").at(-3)))));
  await expect.poll(mosaico).toBeGreaterThan(14);
  const zoom = await mosaico();
  await page.locator("#lienzo").dblclick({ position: { x: caja.width * .35, y: caja.height * .4 } });
  await page.waitForTimeout(500);
  expect(await mosaico()).toBe(zoom);
  // Al cerrar, el mapa vuelve a ser el de reportar
  await page.locator("#cerrar-canal").click();
  await expect(ventana(page)).toBeHidden();
  await expect(page.locator("#mapa-casa #lienzo")).toBeVisible();
  await expect(puntos(page)).toHaveCount(0);
  await page.locator("#lienzo").click({ position: { x: 60, y: 250 } });
  await expect(page.locator(".pin")).toHaveCount(1);
});

test("lo dibujado no se pierde al cerrar ni al recargar, y «Borrar todo» pregunta antes", async ({ page, abrir }) => {
  await abrir(); await empezar(page);
  await tocar(page, ...LINEA);
  await page.goBack();                                    // el botón «atrás» del celular
  await expect(ventana(page)).toBeHidden();
  await page.reload(); await empezar(page);
  await expect(puntos(page)).toHaveCount(3);
  await expect(page.locator("#guia")).toBeHidden();
  await boton(page, "Borrar todo").click();
  await expect(puntos(page)).toHaveCount(3);
  await boton(page, "¿Todo? Toca otra vez").click();
  await expect(puntos(page)).toHaveCount(0);
  await expect(texto(page)).toHaveText("Toca el mapa donde empieza el canal.");
  await tocar(page, LINEA[0]);
  await expect(boton(page, "Borrar todo")).toBeVisible();                // vuelve a decir lo de siempre
});

test("si se corta la señal, el dibujo queda y no se duplica al intentar otra vez", async ({ page, abrir, supabase }) => {
  const s = await abrir({ supabase }); s.cortado = true;
  await empezar(page);
  supabase.cortarSi = (p) => p.method() === "POST" && p.url().includes("/cauces");
  await dibujarYEnviar(page, { nombre: "Canal de prueba" });
  await expect(mensaje(page)).toContainText("Tu dibujo no se borró: intenta otra vez en unos minutos.");
  expect(await filas(supabase)).toEqual([]);
  // Ahora llega, pero la señal se va antes de la respuesta
  supabase.cortarSi = null;
  supabase.perderRespuesta = (p) => p.method() === "POST" && p.url().includes("/cauces");
  await boton(page, "Enviar dibujo").click();
  await expect.poll(async () => (await filas(supabase)).length).toBe(1);
  await expect(boton(page, "Enviar dibujo")).toBeEnabled();
  await expect(mensaje(page)).toContainText("Tu dibujo no se borró");
  supabase.perderRespuesta = null;
  await boton(page, "Enviar dibujo").click();
  await expect(mensaje(page)).toContainText("Gracias.");
  expect(await filas(supabase)).toHaveLength(1);
});

test("si la base frena los envíos lo dice, y hay que esperar un minuto entre dibujos", async ({ page, abrir, supabase }) => {
  const s = await abrir({ supabase }); s.cortado = true;
  await empezar(page);
  supabase.fallar = (p) => (p.metodo === "POST" && p.ruta.includes("/cauces") ? 429 : null);
  await dibujarYEnviar(page);
  await expect(mensaje(page)).toHaveAttribute("data-tipo", "mal");
  supabase.fallar = null;
  await boton(page, "Enviar dibujo").click();
  await expect(mensaje(page)).toContainText("Gracias.");
  await page.locator("#cerrar-canal").click();
  await empezar(page);
  await dibujarYEnviar(page);
  await expect(mensaje(page)).toHaveText("Espera 60 segundos para enviar otro dibujo.");
  expect(await filas(supabase)).toHaveLength(1);
});

test("con la ubicación se pone un punto donde uno está; fuera de Puerto López, no", async ({ page, abrir }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (listo, fallo) => (window.donde ? listo({ coords: { latitude: window.donde[0], longitude: window.donde[1] } }) : fallo({ code: 1 })); });
  await abrir(); await empezar(page);
  const caminar = async (donde) => { await page.evaluate((d) => { window.donde = d; }, donde); await boton(page, "Poner un punto donde estoy").click(); };
  await caminar(null);
  await expect(error(page)).toHaveText("No diste permiso para usar tu ubicación. Toca el mapa.");
  await caminar([-0.9677, -80.7089]);
  await expect(error(page)).toHaveText("Ese punto está fuera de la zona de Puerto López.");
  await expect(puntos(page)).toHaveCount(0);
  await caminar([-1.5531, -80.8102]);
  await expect(puntos(page)).toHaveCount(1);
  await expect(error(page)).toBeHidden();
  // Un paso más allá: el dibujo todavía es muy corto
  await caminar([-1.55317, -80.8102]);
  await expect(puntos(page)).toHaveCount(2);
  await boton(page, "Siguiente").click();
  await expect(error(page)).toHaveText("El dibujo es muy corto. Sigue hasta donde termina.");
  await caminar([-1.5541, -80.8102]);
  await expect(texto(page)).toContainText("Van 110 metros.");
  await boton(page, "Siguiente").click();
  await expect(page.locator("#canal-cual")).toHaveText("Paso 2 de 2");
});

test("solo con el teclado también se puede dibujar", async ({ page, abrir }) => {
  await abrir({ relojVivo: true });                       // con el reloj quieto, el mapa no se desliza
  await expect(nota(page)).toContainText("tramos");
  await page.getByRole("button", { name: "Dibújalo en el mapa" }).focus();
  await page.keyboard.press("Enter");
  await expect(ventana(page)).toBeVisible();
  await page.locator("#lienzo").focus();
  await page.keyboard.press("Enter");                     // un punto en el centro del mapa
  await expect(puntos(page)).toHaveCount(1);
  for (let i = 0; i < 2; i++) { await page.keyboard.press("ArrowRight"); await page.waitForTimeout(500); }
  await page.keyboard.press("Enter");
  await expect(puntos(page)).toHaveCount(2);
  await boton(page, "Siguiente").focus(); await page.keyboard.press("Enter");
  await expect(page.locator("#canal-cual")).toHaveText("Paso 2 de 2");
  await page.locator('#canal input[value="Río"]').focus(); await page.keyboard.press("Space");
  await page.getByLabel("¿Tiene nombre? (opcional)").focus(); await page.keyboard.type("Río de mentira");
  await page.keyboard.press("Enter");
  await expect(mensaje(page)).toHaveText("Listo. Tu dibujo ya está en el mapa de este celular.");
  await expect(boton(page, "Ver en el mapa")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(ventana(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Dibújalo en el mapa" })).toBeFocused();
});

test("en modo de demostración el dibujo queda en este celular", async ({ page, abrir }) => {
  await abrir(); await empezar(page);
  await dibujarYEnviar(page, { tipo: "Río", nombre: "Río de mentira" });
  await expect(mensaje(page)).toHaveText("Listo. Tu dibujo ya está en el mapa de este celular.");
  await page.reload();
  await expect(page.locator("path.cauce-mio")).toHaveCount(1);
});

test("en un celular viejo, que no conoce <dialog>, se dibuja igual", async ({ page, abrir }) => {
  await page.addInitScript(() => { for (const f of ["showModal", "show", "close"]) delete HTMLDialogElement.prototype[f]; });
  await abrir(); await empezar(page);
  await dibujarYEnviar(page);
  await expect(mensaje(page)).toContainText("Listo.");
  await page.locator("#cerrar-canal").click();
  await expect(ventana(page)).toBeHidden();
  await expect(page.locator("#mapa-casa #lienzo")).toBeVisible();
});

test("el campo trampa detiene a los programas, sin avisarles", async ({ page, abrir, supabase }) => {
  await abrir({ supabase }); await empezar(page);
  await page.evaluate(() => { document.querySelector("#canal-sitio").value = "http://publicidad.test"; });
  await dibujarYEnviar(page);
  await expect(mensaje(page)).toContainText("Gracias.");
  expect(enviados(supabase)).toEqual([]);
});

test("lo que escriban los vecinos se ve como texto, y un dibujo dañado no rompe el mapa", async ({ page, abrir, supabase }) => {
  await supabase.bd.query("insert into public.cauces (tipo, nombre, puntos, estado) values ('Canal', '<img src=x onerror=\"window.hackeado=1\">', '[[-1.5571,-80.8133],[-1.5597,-80.8114]]', 'aprobado')");
  await abrir({ supabase });
  await expect(nota(page)).toContainText("Además, 1 que");
  await page.locator("#lienzo").evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(700);
  // Toca la mitad de la línea
  const donde = await page.evaluate(() => { const l = document.querySelector("path.cauce-vecinos"), p = l.getPointAtLength(l.getTotalLength() * .5).matrixTransform(l.getScreenCTM()); return [p.x, p.y]; });
  await page.mouse.click(...donde);
  await expect(page.locator(".leaflet-popup")).toContainText('<img src=x onerror="window.hackeado=1">');
  await expect(page.locator(".leaflet-popup")).toContainText("Lo dibujaron los vecinos.");
  expect(await page.evaluate(() => window.hackeado)).toBeUndefined();

  // Datos dañados en el celular y direcciones raras: se ignoran
  await page.evaluate(() => { localStorage.setItem("plad_mis_canales", '[{"tipo":"Canal","puntos":[[1,2]]},{"tipo":"x"},{}]'); localStorage.setItem("plad_canal_a_medias", '[["a",null]]'); });
  for (const linea of ["", "x", "-1.55,-80.81", "-1.55,-80.81;5,5", "-1.55;-80.81", "<b>,1;2,3"]) {
    await page.goto("./?linea=" + encodeURIComponent(linea) + "#mapa");
    await expect(nota(page)).toContainText("tramos");
    await expect(page.locator(".rotulo")).toHaveCount(0);
  }
  await empezar(page);
  await expect(puntos(page)).toHaveCount(0);
});

test("si no cargan los dibujos de los vecinos lo dice, y usa la última copia si la hay", async ({ page, abrir, supabase }) => {
  await supabase.bd.query("insert into public.cauces (tipo, puntos, estado) values ('Canal', '[[-1.5571,-80.8133],[-1.5597,-80.8114]]', 'aprobado')");
  supabase.fallar = (p) => (p.ruta.includes("/cauces") ? 500 : null);
  const s = await abrir({ supabase }); s.cortado = true;
  await expect(nota(page)).toHaveText(RIOS + " No pudimos cargar los que dibujaron los vecinos.");
  supabase.fallar = null;
  await page.reload();
  await expect(nota(page)).toHaveText(RIOS + " Además, 1 que dibujaron los vecinos.");
  supabase.fallar = (p) => (p.ruta.includes("/cauces") ? 500 : null);
  await page.reload();
  await expect(nota(page)).toHaveText(RIOS + " Además, 1 que dibujaron los vecinos.");
});

test("dibujar: contraste, botones de 44 px y 360 px de ancho, de día y de noche", async ({ page, abrir }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await abrir(); await empezar(page);
  const revisar = async (que) => {
    await page.evaluate(() => { for (const a of document.querySelector("#canal-ventana").getAnimations({ subtree: true })) if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish(); });
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      expect(await textosConPocoContraste(page, "#canal-ventana"), que + ", " + colorScheme).toEqual([]);
    }
    expect(await controlesChicos(page), que).toEqual([]);
    expect(await page.evaluate(() => [...document.querySelectorAll("#canal-ventana, #canal-ventana .reportar-cuerpo")].every((e) => e.scrollWidth <= e.clientWidth + 1)), que + ": no se sale por los lados").toBe(true);
    await expect(ventana(page).locator(".reportar-pie .boton:visible")).toBeInViewport({ ratio: 1 });
  };
  await revisar("vacío");
  await boton(page, "Siguiente").click(); await revisar("con error");
  await tocar(page, ...LINEA); await revisar("con puntos");
  // El mapa no cambia de tamaño mientras se dibuja: el dedo no pierde el lugar
  const alto = () => page.evaluate(() => document.querySelector("#lienzo").clientHeight), antes = await alto();
  await boton(page, "Borrar último").click(); expect(await alto()).toBe(antes);
  await boton(page, "Siguiente").click(); await revisar("qué es");
  await boton(page, "Enviar dibujo").click(); await expect(mensaje(page)).toHaveText("Elige qué es."); await expect(mensaje(page)).toBeInViewport({ ratio: 1 }); await revisar("qué es, con error");
  await ventana(page).locator(".opcion", { hasText: "Canal" }).click(); await revisar("elegido");
  await boton(page, "Enviar dibujo").click(); await expect(mensaje(page)).toContainText("Listo."); await revisar("al final");
  await boton(page, "Ver en el mapa").click();
  await expect(page.locator(".leaflet-popup")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
