// Toma una captura de cada sección: en el celular, en el celular de noche y en la computadora.
//   npm run capturas      →  quedan en pruebas/capturas/ (abre ahí README.md para verlas todas)
// Usa los datos de prueba y no sale a internet: por eso el fondo del mapa sale gris.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { simular, revisarConsola, leerJSON, pasoActual, siguiente, RAIZ } from "./ayudas.mjs";
import { crearSupabase } from "./supabase-falso.mjs";
import { crearFoto } from "./fotos.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const DESTINO = path.join(AQUI, "capturas");
const DIRECCION = "http://localhost:4173/PuertoLopez/";
const CELULAR = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 };
const MODOS = {
  celular: CELULAR,
  oscuro: { ...CELULAR, colorScheme: "dark" },
  escritorio: { viewport: { width: 1280, height: 900 } }
};
const NOMBRES = {
  "01-portada": "Portada", "02-emergencia": "Modo emergencia", "03-mapa": "Las calles", "04-tocar-el-mapa": "Reportar: se toca el mapa",
  "05-que-calle": "Reportar: qué calle es", "06-que-pasa": "Reportar: qué pasa", "07-se-puede-pasar": "Reportar: si se puede pasar", "08-foto": "Reportar: la foto y el resumen",
  "09-reportes": "Reportes recientes", "10-mar": "El mar", "11-clima": "El clima", "12-alertas": "Alertas",
  "13-servicios": "Servicios", "14-directorio": "Directorio", "15-turismo": "Para visitar", "16-pie": "Pie de página",
  "17-panel-entrada": "Panel: entrada", "18-panel-reportes": "Panel: reportes", "19-panel-negocios": "Panel: negocios",
  "20-panel-emergencia": "Panel: modo emergencia", "21-presentacion": "Presentación (landing.html)",
  "22-dibujar-canal": "Dibujar un canal que falta", "23-panel-canales": "Panel: canales"
};

// Enciende el servidor local, si no estaba encendido
const responde = () => fetch(DIRECCION).then((r) => r.ok, () => false);
let servidor = null;
if (!(await responde())) {
  servidor = spawn(process.execPath, [path.join(AQUI, "servidor.mjs")], { stdio: "ignore" });
  for (let i = 0; i < 50 && !(await responde()); i++) await new Promise((listo) => setTimeout(listo, 100));
}

async function tomarModo(navegador, modo, opciones) {
  fs.mkdirSync(path.join(DESTINO, modo), { recursive: true });
  // Se quitan las capturas anteriores: así no queda ninguna de una sección que ya cambió de nombre
  for (const vieja of fs.readdirSync(path.join(DESTINO, modo)).filter((f) => /^\d\d-.+\.jpg$/.test(f))) fs.unlinkSync(path.join(DESTINO, modo, vieja));
  // Con "menos movimiento" la página no se desliza sola mientras se toma la captura
  const contexto = await navegador.newContext({ baseURL: DIRECCION, locale: "es-EC", timezoneId: "America/Guayaquil", permissions: ["notifications"], reducedMotion: "reduce", ...opciones });
  const page = await contexto.newPage();
  // Sin "zona" se guarda lo que cabe en la pantalla
  const guardar = async (nombre, zona) => {
    await page.waitForTimeout(250);
    await (zona ? page.locator(zona) : page).screenshot({ path: path.join(DESTINO, modo, nombre + ".jpg"), type: "jpeg", quality: 64, animations: "disabled" });
  };

  // Reportes, votos, negocios y celulares de prueba
  const supabase = await crearSupabase(), bd = supabase.bd;
  const foto = await crearFoto(page, 800, 600, 0.12), id = crypto.randomUUID();
  await supabase.sembrar({ id, foto: id + ".jpg", calle: "Calle de prueba, frente a la escuela de prueba", detalle: "Agua hasta la rodilla (de prueba).", horas: 2, sigue: 3, lat: -1.5561, lon: -80.8139 });
  for (const nombre of [id + ".jpg", id + "-mini.jpg"]) supabase.fotos.set(nombre, foto);
  await supabase.sembrar({ calle: "Puente de prueba", tipo: "Lodo", gravedad: 2, horas: 5, lat: -1.5642, lon: -80.8043 });
  await supabase.sembrar({ calle: "Esquina de prueba", tipo: "Alcantarilla", gravedad: 1, horas: 26, lat: -1.5519, lon: -80.8071 });
  for (const horas of [30, 50, 52, 75, 76, 77, 100, 125]) await supabase.sembrar({ calle: "Calle de prueba ya cerrada", horas, estado: "resuelto" });
  await bd.exec(`
    insert into public.negocios (nombre, categoria, telefono, detalle) values
      ('Hostal de prueba', 'Hospedaje', '0900000004', 'Cuartos con baño, de prueba'), ('Tienda de prueba', 'Tienda', '052000000', null);
    insert into public.estado_alertas (clave, nivel, actualizado) values ('mar', 3, now() - interval '12 minutes'), ('lluvia', 3, now() - interval '12 minutes');
    insert into public.push_suscripciones (endpoint, p256dh, auth)
      select 'https://fcm.googleapis.com/fcm/send/prueba-' || n, repeat('a', 87), repeat('b', 22) from generate_series(1, 37) n;`);

  // Para que la caja de alertas se vea con sus dos botones
  const claves = crypto.createECDH("prime256v1");
  claves.generateKeys();
  await page.addInitScript(() => { PushManager.prototype.getSubscription = async () => null; });
  const manual = { ...leerJSON("manual.json"), turismo: JSON.parse(fs.readFileSync(path.join(RAIZ, "datos.json"), "utf8")).turismo };
  const s = await simular(contexto, page, { supabase, manual, mar3d: true, config: { VAPID_PUBLICA: claves.getPublicKey("base64url"), TELEGRAM_CANAL: "https://t.me/canal_de_prueba" } });

  // La página pública
  const abrir = async () => {
    await page.setViewportSize(opciones.viewport);
    await page.goto("./");
    await page.locator("#nota-rios", { hasText: "tramos" }).waitFor();
    await page.locator("path.marca-reporte").first().waitFor();
    await page.locator("#activar-alertas").waitFor();
    await page.evaluate(() => document.fonts.ready);
    // La bahía tarda un poco en pintarse. Sin tarjeta gráfica queda el mar sencillo, y también sirve
    await page.locator("#escena.con-mar").waitFor({ timeout: 8000 }).catch(() => {});
  };
  await abrir();
  await guardar("01-portada");
  // Para las demás capturas, una pantalla muy alta donde cada sección quepa entera: lo que queda fuera sale en blanco.
  // Antes se esconde lo que va pegado a la pantalla (taparía algo) y se fija el mapa, que mide según la pantalla.
  const despejar = async () => {
    await page.evaluate(() => {
      document.querySelectorAll(".menu, .flotante").forEach((e) => { e.style.visibility = "hidden"; });
      const mapa = document.getElementById("lienzo");
      mapa.style.height = mapa.offsetHeight + "px";
      document.getElementById("mapa-casa").style.minHeight = "0";
    });
    await page.setViewportSize({ width: opciones.viewport.width, height: 3000 });
  };
  await despejar();
  await guardar("03-mapa", "#mapa");
  await guardar("09-reportes", "#calles");
  await guardar("10-mar", "#mar");
  await guardar("11-clima", "#clima");
  await guardar("12-alertas", "#alertas");
  await guardar("13-servicios", "#servicios");
  await page.locator("#inscribir > summary").click();
  await guardar("14-directorio", "#directorio");
  await guardar("15-turismo", "#turismo");
  await guardar("16-pie", "footer");

  // Reportar una calle: se toca el mapa y se contesta una pregunta por pantalla
  await abrir();
  await page.locator("#lienzo").click({ position: { x: 60, y: 250 } });
  await page.locator("#ficha-lugar").waitFor();
  await page.locator("#mapa-casa").evaluate((e) => e.scrollIntoView({ block: "center" }));
  await guardar("04-tocar-el-mapa");
  await page.getByRole("button", { name: "Reportar esta calle" }).click();
  await pasoActual(page, 2);
  await page.getByLabel("Calle o referencia").fill("Calle de prueba, frente al parque");
  await guardar("05-que-calle");
  await siguiente(page);
  await pasoActual(page, 3);
  await guardar("06-que-pasa");
  await page.locator(".opcion", { hasText: "Inundada" }).click();
  await pasoActual(page, 4);
  await guardar("07-se-puede-pasar");
  await page.locator(".gravedad", { hasText: "No se puede" }).click();
  await pasoActual(page, 5);
  await page.locator("#foto").setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: foto });
  await page.locator("#vista-previa").waitFor();
  await guardar("08-foto");

  // Dibujar un canal
  await abrir();
  await page.locator("#dibujar-canal").click();
  await page.waitForTimeout(600);
  const lienzo = await page.locator("#lienzo").boundingBox();
  for (const [x, y] of [[.4, .3], [.46, .42], [.55, .5], [.62, .62]]) await page.locator("#lienzo").click({ position: { x: lienzo.width * x, y: lienzo.height * y } });
  await guardar("22-dibujar-canal");
  await bd.exec(`insert into public.cauces (tipo, nombre, puntos) values ('Canal', 'Canal de prueba', '[[-1.5577,-80.8127],[-1.5593,-80.8121],[-1.5609,-80.8104]]')`);

  // La emergencia
  await bd.exec("update public.emergencia set activa = true, titulo = 'Emergencia de prueba', mensaje = 'Este es un mensaje de prueba. Aquí se dice qué pasa, qué hacer y a dónde ir.'");
  await abrir();
  await despejar();
  await guardar("02-emergencia", "#emergencia");
  await bd.exec("update public.emergencia set activa = false, titulo = '', mensaje = ''");

  // El panel
  await page.setViewportSize(opciones.viewport);
  await page.goto("moderar.html");
  await page.locator("#form-entrar").waitFor();
  await guardar("17-panel-entrada");
  await page.goto("about:blank");
  await page.goto("moderar.html#access_token=token-moderadora&expires_in=3600&refresh_token=renovar-moderadora");
  await page.locator("#lista-reportes img").waitFor();
  await guardar("18-panel-reportes", "#panel");
  await page.locator('[data-vista="negocios"]').click();
  await guardar("19-panel-negocios");
  await page.locator('[data-vista="canales"]').click();
  await guardar("23-panel-canales");
  await page.locator('[data-vista="emergencia"]').click();
  await page.locator("#emergencia-titulo").fill("Emergencia de prueba");
  await page.locator("#emergencia-mensaje").fill("Este es un mensaje de prueba.");
  await guardar("20-panel-emergencia", "#panel");

  // La presentación
  await page.goto("landing.html");
  await page.evaluate(() => document.fonts.ready);
  await guardar("21-presentacion", "body");

  revisarConsola(s);
  await contexto.close();
  await bd.close();
}

// Las notificaciones solo existen en el Chromium completo
const navegador = await chromium.launch({ channel: "chromium", args: ["--disable-features=NativeNotifications,SystemNotifications"] });
try {
  await Promise.all(Object.entries(MODOS).map(([modo, opciones]) => tomarModo(navegador, modo, opciones)));
  // Una hoja con todas, para verlas en GitHub o en Visual Studio Code
  const fila = ([archivo, titulo]) => `## ${titulo}\n\n<img src="celular/${archivo}.jpg" width="260" alt="${titulo}, celular"> <img src="oscuro/${archivo}.jpg" width="260" alt="${titulo}, celular de noche"> <img src="escritorio/${archivo}.jpg" width="520" alt="${titulo}, computadora">\n`;
  fs.writeFileSync(path.join(DESTINO, "README.md"), "# Capturas de cada sección\n\nCelular, celular de noche y computadora. Todos los nombres, calles y teléfonos son de prueba.\nEl fondo del mapa sale gris porque las pruebas no usan internet.\nLas crea `npm run capturas`, desde la carpeta `pruebas`.\n\n" + Object.entries(NOMBRES).map(fila).join("\n"));
  const fotos = Object.keys(MODOS).flatMap((m) => fs.readdirSync(path.join(DESTINO, m)).map((f) => fs.statSync(path.join(DESTINO, m, f)).size));
  console.log(`${fotos.length} capturas en pruebas/capturas, ${Math.round(fotos.reduce((a, b) => a + b, 0) / 1024)} KB en total.`);
} finally {
  await navegador.close();
  if (servidor) servidor.kill();
}
