// Los canales y quebradas que faltan en el mapa: solo los dibuja un moderador, en el panel,
// y los ven todos. En la página pública no se puede dibujar, y la base tampoco lo permite.
import { test, expect, AHORA } from "./ayudas.mjs";

const ENLACE = "moderar.html#access_token=token-moderadora&expires_in=3600&refresh_token=renovar-moderadora&token_type=bearer&type=magiclink";
const nota = (page) => page.locator("#nota-rios");
const texto = (page) => page.locator("#canal-texto");
const puntos = (page) => page.locator("path.trazo-punto");
const mensaje = (page) => page.locator("#mensaje-canal");
const canal = (page, nombre) => page.locator("#lista-canales .negocio", { hasText: nombre });
const toque = (donde, nombre) => donde.getByRole("button", { name: nombre }).click();
const enviados = (supabase) => supabase.pedidos.filter((p) => p.metodo === "POST" && p.ruta.includes("/cauces")).map((p) => p.cuerpo);
const filas = async (supabase) => (await supabase.bd.query("select id, tipo, nombre, estado, puntos from public.cauces order by creado")).rows;
const sembrar = (supabase, tipo, nombre, lugares) => supabase.bd.query("insert into public.cauces (tipo, nombre, puntos, creado) values ($1, $2, $3, now() - interval '2 hours')", [tipo, nombre, JSON.stringify(lugares)]);

// Abre el panel con sesión de moderadora, en la vista de canales y con el mapa listo
async function abrirTaller(page, abrir, supabase, opciones = {}) {
  const s = await abrir({ supabase, ruta: ENLACE, sinEsperar: true, ...opciones });
  await page.locator('[data-vista="canales"]').click();
  await expect(page.getByRole("heading", { name: "Canales y quebradas", level: 1 })).toBeVisible();
  if (!(opciones.fallas || []).length) await mapaListo(page);
  return s;
}
const mapaListo = (page) => expect(page.locator("#mapa-canal .leaflet-control-zoom")).toBeVisible();
// Toca el mapa. Los lugares van de 0 a 1: (0, 0) es la esquina de arriba a la izquierda.
async function tocar(page, ...lugares) {
  for (const [x, y] of lugares) {
    const cuantos = await puntos(page).count(), mapa = page.locator("#mapa-canal"), caja = await mapa.boundingBox();
    await mapa.click({ position: { x: caja.width * x, y: caja.height * y } });
    await expect(puntos(page)).toHaveCount(cuantos + 1);
  }
}
const LINEA = [[.4, .35], [.5, .45], [.6, .55]];
async function dibujarYPublicar(page, { tipo = "Canal", nombre = "" } = {}) {
  await tocar(page, ...LINEA);
  await page.locator("#form-canal .opcion", { hasText: tipo }).click();
  await page.getByLabel("¿Tiene nombre? (opcional)").fill(nombre);
  await toque(page, "Publicar en el mapa");
}

test("en la página pública nadie puede dibujar canales", async ({ page, abrir, supabase }) => {
  await abrir({ supabase });
  await expect(nota(page)).toContainText("tramos");
  await expect(page.getByRole("button", { name: /dib[uú]ja|canal/i })).toHaveCount(0);
  await expect(page.locator("#mapa-canal, #form-canal, script[src*='canales']")).toHaveCount(0);
  expect(await page.evaluate(() => "Canales" in window)).toBe(false);
  // Y aunque alguien le hable directo a la base, tampoco
  const cauce = { tipo: "Canal", nombre: "Canal intruso", puntos: [[-1.5571, -80.8133], [-1.559, -80.8124]] };
  const pedir = (cabeceras) => supabase.atender({ metodo: "POST", url: "https://prueba.supabase.co/rest/v1/cauces", cabeceras: { "content-type": "application/json", apikey: "sb_publishable_de_prueba", ...cabeceras }, cuerpo: Buffer.from(JSON.stringify(cauce)) });
  expect((await pedir({})).estado).toBe(401);
  expect((await pedir({ authorization: "Bearer token-vecino" })).estado).toBe(403);      // tiene cuenta, pero no es moderador
  expect(await filas(supabase)).toEqual([]);
});

test("un moderador dibuja tocando el mapa, publica, y lo ven todos", async ({ page, context, abrir, supabase }) => {
  await abrirTaller(page, abrir, supabase);
  await expect(page.locator("#lista-canales")).toHaveText("Todavía no has dibujado ninguno.");
  await expect(page.locator("#mapa-canal path[stroke='#1f8fd6']")).toHaveCount(5);      // los que ya están en el mapa
  await expect(texto(page)).toHaveText("Toca el mapa donde empieza.");
  await expect(page.getByRole("button", { name: "Borrar último" })).toBeHidden();
  await toque(page, "Publicar en el mapa");
  await expect(mensaje(page)).toHaveText("Toca el mapa por donde pasa el agua: al menos dos puntos.");

  await tocar(page, LINEA[0]);
  await expect(mensaje(page)).toBeHidden();
  await expect(texto(page)).toHaveText("Ahora toca por donde sigue, punto por punto.");
  await tocar(page, LINEA[1], LINEA[2]);
  await expect(texto(page)).toHaveText(/^Van \d+ metros\. Sigue tocando hasta donde termina\.$/);
  await toque(page, "Borrar último");
  await expect(puntos(page)).toHaveCount(2);
  await tocar(page, LINEA[2]);
  await toque(page, "Publicar en el mapa");
  await expect(mensaje(page)).toHaveText("Elige qué es.");
  await page.locator("#form-canal .opcion", { hasText: "Quebrada" }).click();
  await expect(mensaje(page)).toBeHidden();
  await page.getByLabel("¿Tiene nombre? (opcional)").fill("Q");
  await toque(page, "Publicar en el mapa");
  await expect(mensaje(page)).toHaveText("Escribe el nombre completo, o déjalo vacío.");
  await page.getByLabel("¿Tiene nombre? (opcional)").fill("  Quebrada   de prueba ");
  await toque(page, "Publicar en el mapa");
  await expect(mensaje(page)).toHaveText("Publicado. Ya lo ve todo el pueblo.");

  // Queda en la lista, en el mapa del panel, y el dibujo se limpia para hacer otro
  await expect(canal(page, "Quebrada de prueba")).toContainText(/Quebrada, \d+ metros/);
  await expect(page.locator("#pestanas-canales")).toContainText("En el mapa (1)");
  await expect(page.locator("#mapa-canal path.cauce-dibujado")).toHaveCount(1);
  await expect(puntos(page)).toHaveCount(0);
  await expect(page.locator("#form-canal input:checked")).toHaveCount(0);
  const [fila] = await filas(supabase);
  expect(fila).toMatchObject({ tipo: "Quebrada", nombre: "Quebrada de prueba", estado: "aprobado" });
  expect(fila.puntos).toHaveLength(3);

  // En la página pública, sin esperar ninguna aprobación
  const publica = await context.newPage();
  await publica.clock.setFixedTime(new Date(AHORA));
  await publica.goto("./");
  await expect(nota(publica)).toHaveText("6 tramos de ríos, quebradas y canales en el mapa.");
  await expect(publica.locator("path.cauce-dibujado")).toHaveCount(1);
});

test("los de la lista se ven en el mapa, se quitan y se vuelven a poner", async ({ page, context, abrir, supabase }) => {
  await sembrar(supabase, "Canal", "Canal del barrio de prueba", [[-1.5571, -80.8133], [-1.559, -80.8124], [-1.561, -80.8099]]);
  await sembrar(supabase, "Quebrada", null, [[-1.565, -80.81], [-1.566, -80.811]]);
  await abrirTaller(page, abrir, supabase);
  await expect(canal(page, "Canal del barrio de prueba")).toContainText("Canal, 590 metros");
  await expect(canal(page, "Canal del barrio de prueba")).toContainText("Dibujado hace 2 h.");
  await expect(canal(page, "Quebrada sin nombre")).toBeVisible();
  await toque(canal(page, "Quebrada sin nombre"), "Ver en el mapa");
  await expect(page.locator("path.cauce-resaltado")).toHaveCount(1);
  await expect(page.locator("#mapa-canal")).toBeInViewport({ ratio: .5 });
  await expect.poll(() => page.evaluate(() => {
    const l = document.querySelector("path.cauce-resaltado")?.getBoundingClientRect(), m = document.querySelector("#mapa-canal").getBoundingClientRect();
    return !!l && l.width > 20 && l.left > m.left && l.right < m.right && l.top > m.top && l.bottom < m.bottom;
  })).toBe(true);

  await toque(canal(page, "Canal del barrio de prueba"), "Quitar del mapa");
  expect((await filas(supabase)).map((f) => f.estado)).toEqual(["aprobado", "aprobado"]);      // el primer toque solo pregunta
  await toque(canal(page, "Canal del barrio de prueba"), "¿Quitar? Toca otra vez");
  await expect(page.locator("#globo")).toHaveText("Ya no está en el mapa: Canal del barrio de prueba");
  await expect(page.locator("#mapa-canal path.cauce-dibujado")).toHaveCount(1);
  const publica = await context.newPage();
  await publica.clock.setFixedTime(new Date(AHORA));
  await publica.goto("./");
  await expect(nota(publica)).toHaveText("6 tramos de ríos, quebradas y canales en el mapa.");

  await toque(page, "Quitados (1)");
  await toque(canal(page, "Canal del barrio de prueba"), "Volver a poner");
  await expect(page.locator("#lista-canales")).toHaveText("No hay canales quitados.");
  await publica.reload();
  await expect(nota(publica)).toHaveText("7 tramos de ríos, quebradas y canales en el mapa.");
});

test("lo dibujado no se pierde al recargar, y «Borrar todo» pregunta antes", async ({ page, abrir, supabase }) => {
  await abrirTaller(page, abrir, supabase);
  await tocar(page, ...LINEA);
  await page.reload();
  await page.locator('[data-vista="canales"]').click();
  await mapaListo(page);
  await expect(puntos(page)).toHaveCount(3);
  await expect(texto(page)).toContainText("Van ");
  await toque(page, "Borrar todo");
  await expect(puntos(page)).toHaveCount(3);
  await toque(page, "¿Todo? Toca otra vez");
  await expect(puntos(page)).toHaveCount(0);
  await expect(texto(page)).toHaveText("Toca el mapa donde empieza.");
  // Algo dañado en el celular no rompe el taller
  await page.evaluate(() => localStorage.setItem("plad_canal_a_medias", '[["a",null]]'));
  await page.reload();
  await page.locator('[data-vista="canales"]').click();
  await mapaListo(page);
  await expect(puntos(page)).toHaveCount(0);
});

test("si se corta la señal, el dibujo queda y no se duplica al intentar otra vez", async ({ page, abrir, supabase }) => {
  const s = await abrirTaller(page, abrir, supabase); s.cortado = true;
  supabase.perderRespuesta = (p) => p.method() === "POST" && p.url().includes("/cauces");      // llegó, pero el celular no se enteró
  await dibujarYPublicar(page);
  await expect(mensaje(page)).toHaveText("No hay señal. No se guardó: intenta otra vez. El dibujo no se borró.");
  await expect(puntos(page)).toHaveCount(3);
  supabase.perderRespuesta = null;
  await toque(page, "Publicar en el mapa");
  await expect(mensaje(page)).toHaveText("Publicado. Ya lo ve todo el pueblo.");
  const [uno, dos] = enviados(supabase);
  expect(uno.id).toBe(dos.id);
  expect(await filas(supabase)).toHaveLength(1);
  await expect(page.locator("#lista-canales .negocio")).toHaveCount(1);
});

test("con la ubicación se pone un punto donde uno está; fuera de Puerto López, no", async ({ page, abrir, supabase }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (listo, fallo) => (window.donde ? listo({ coords: { latitude: window.donde[0], longitude: window.donde[1] } }) : fallo({ code: 1 })); });
  await abrirTaller(page, abrir, supabase);
  const caminar = async (donde) => { await page.evaluate((d) => { window.donde = d; }, donde); await toque(page, "Poner un punto donde estoy"); };
  await caminar(null);
  await expect(mensaje(page)).toHaveText("No diste permiso para usar tu ubicación. Toca el mapa.");
  await caminar([-0.9677, -80.7089]);
  await expect(mensaje(page)).toHaveText("Ese punto está fuera de la zona de Puerto López.");
  await expect(puntos(page)).toHaveCount(0);
  await caminar([-1.5531, -80.8102]);
  await expect(puntos(page)).toHaveCount(1);
  await expect(mensaje(page)).toBeHidden();
  // Un paso más allá: el dibujo todavía es muy corto
  await caminar([-1.55317, -80.8102]);
  await expect(puntos(page)).toHaveCount(2);
  await toque(page, "Publicar en el mapa");
  await expect(mensaje(page)).toHaveText("El dibujo es muy corto. Sigue hasta donde termina.");
  await caminar([-1.5541, -80.8102]);
  await expect(texto(page)).toContainText("Van 110 metros.");
});

test("solo con el teclado también se puede dibujar", async ({ page, abrir, supabase }) => {
  await abrirTaller(page, abrir, supabase, { relojVivo: true });      // con el reloj quieto, el mapa no se desliza
  await page.locator("#mapa-canal").focus();
  await page.keyboard.press("Enter");                                 // un punto en el centro del mapa
  await expect(puntos(page)).toHaveCount(1);
  for (let i = 0; i < 2; i++) { await page.keyboard.press("ArrowRight"); await page.waitForTimeout(500); }
  await page.keyboard.press("Enter");
  await expect(puntos(page)).toHaveCount(2);
  await page.locator('#form-canal input[value="Río"]').focus(); await page.keyboard.press("Space");
  await page.getByLabel("¿Tiene nombre? (opcional)").focus(); await page.keyboard.type("Río de mentira");
  await page.keyboard.press("Enter");
  await expect(mensaje(page)).toHaveText("Publicado. Ya lo ve todo el pueblo.");
  await expect(canal(page, "Río de mentira")).toBeVisible();
});

test("si el mapa no carga lo dice y deja intentar otra vez; si faltan los ríos, avisa", async ({ page, abrir, supabase }) => {
  const s = await abrirTaller(page, abrir, supabase, { fallas: ["leaflet", "rios"] });
  await expect(page.locator("#mapa-canal")).toContainText("No pudimos cargar el mapa. Revisa tu señal.");
  s.fallas.delete("leaflet");
  await toque(page, "Intentar otra vez");
  await mapaListo(page);
  await expect(page.locator("#canal-sin-rios")).toBeVisible();
  await tocar(page, ...LINEA);
});

test("si al publicar ya no es moderador, la base no lo acepta y se le explica", async ({ page, abrir, supabase }) => {
  const s = await abrirTaller(page, abrir, supabase); s.cortado = true;
  supabase.fallar = (p) => (p.metodo === "POST" && p.ruta.includes("/cauces") ? 403 : null);
  await dibujarYPublicar(page);
  await expect(mensaje(page)).toHaveText(/permiso.* El dibujo no se borró\.$/);
  await expect(puntos(page)).toHaveCount(3);
  expect(await filas(supabase)).toEqual([]);
});

test("en la página, el nombre se ve como texto y un dibujo dañado no rompe el mapa", async ({ page, abrir, supabase }) => {
  await sembrar(supabase, "Canal", '<img src=x onerror="window.hackeado=1">', [[-1.5571, -80.8133], [-1.5597, -80.8114]]);
  await abrir({ supabase });
  await expect(nota(page)).toHaveText("6 tramos de ríos, quebradas y canales en el mapa.");
  await page.locator("#lienzo").evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(700);
  // Toca la mitad de la línea
  const donde = await page.evaluate(() => { const l = document.querySelector("path.cauce-dibujado"), p = l.getPointAtLength(l.getTotalLength() * .5).matrixTransform(l.getScreenCTM()); return [p.x, p.y]; });
  await page.mouse.click(...donde);
  await expect(page.locator(".leaflet-popup")).toContainText('<img src=x onerror="window.hackeado=1">');
  await expect(page.locator(".leaflet-popup")).toContainText("Lo dibujaron los moderadores de esta página.");
  expect(await page.evaluate(() => window.hackeado)).toBeUndefined();
});

test("si no cargan los que dibujaron los moderadores lo dice, y usa la última copia si la hay", async ({ page, abrir, supabase }) => {
  await sembrar(supabase, "Canal", null, [[-1.5571, -80.8133], [-1.5597, -80.8114]]);
  supabase.fallar = (p) => (p.ruta.includes("/cauces") ? 500 : null);
  const s = await abrir({ supabase }); s.cortado = true;
  await expect(nota(page)).toHaveText("5 tramos de ríos, quebradas y canales en el mapa. Pueden faltar algunos: no se cargaron todos.");
  supabase.fallar = null;
  await page.reload();
  await expect(nota(page)).toHaveText("6 tramos de ríos, quebradas y canales en el mapa.");
  supabase.fallar = (p) => (p.ruta.includes("/cauces") ? 500 : null);
  await page.reload();
  await expect(nota(page)).toHaveText("6 tramos de ríos, quebradas y canales en el mapa.");
});
