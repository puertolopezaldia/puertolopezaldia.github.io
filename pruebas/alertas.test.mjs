// Fase E: scripts/alertas.mjs. Se ejecuta el script de verdad, con internet simulado:
// Supabase es el Postgres de las otras pruebas, y los avisos se descifran como lo haría un celular.
//   node --test alertas.test.mjs
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crearSupabase, CLAVE_PUBLICA, CLAVE_SECRETA, URL_FALSA } from "./supabase-falso.mjs";

const AQUI = path.dirname(fileURLToPath(import.meta.url)), RAIZ = path.resolve(AQUI, "..");
const deScripts = createRequire(path.join(RAIZ, "scripts/package.json"));
const descifrar = deScripts("http_ece").decrypt;
const leer = (nombre) => JSON.parse(fs.readFileSync(path.join(AQUI, "datos", nombre), "utf8"));

// Claves de prueba, como las que crea scripts/claves.html
const pareja = () => { const c = crypto.createECDH("prime256v1"); c.generateKeys(); return c; };
const VAPID = pareja(), VAPID_PUBLICA = VAPID.getPublicKey("base64url"), VAPID_PRIVADA = VAPID.getPrivateKey().toString("base64url");
const PAGINA_URL = "https://prueba.github.io/PuertoLopez/";
const TODO = { SUPABASE_CLAVE_SECRETA: CLAVE_SECRETA, VAPID_PRIVADA, TELEGRAM_TOKEN: "123:token-de-prueba", TELEGRAM_CHAT_ID: "@canal_de_prueba", PAGINA_URL };

let supabase, servidor, direccion, mundo;
const carpetas = [];                 // las temporales, para borrarlas al final

/* ---------- Internet simulado ---------- */
before(async () => {
  supabase = await crearSupabase();
  servidor = http.createServer(async (pedido, respuesta) => {
    const cuerpo = Buffer.concat(await pedido.toArray()), url = pedido.headers["x-destino"], sitio = new URL(url).hostname;
    const responder = (estado, datos) => { respuesta.writeHead(estado, { "content-type": "application/json" }); respuesta.end(datos === undefined ? "" : typeof datos === "string" ? datos : JSON.stringify(datos)); };
    mundo.sitios.push(sitio);
    if (sitio.endsWith("open-meteo.com")) {
      const cual = !sitio.startsWith("marine") ? "clima" : url.includes("wave_height") ? "mar" : "marExtra", falla = mundo.fallas[cual];
      if (falla && falla.length) { const f = falla.shift(); return f === "corte" ? pedido.socket.destroy() : responder(f, { error: true, reason: "Falla de prueba" }); }
      return responder(200, mundo[cual]);
    }
    if (sitio === "prueba.supabase.co") {
      if (mundo.supabaseCaido) return responder(503, { message: "Base en pausa, de prueba" });
      const r = await supabase.atender({ metodo: pedido.method, url, cabeceras: pedido.headers, cuerpo });
      return responder(r.estado, String(r.cuerpo));
    }
    if (sitio === "api.telegram.org") {
      const falla = mundo.fallas.telegram && mundo.fallas.telegram.shift();
      if (falla) return responder(falla, { ok: false, description: "Bad Request: chat not found" });
      mundo.telegram.push({ url, ...JSON.parse(cuerpo) });
      return responder(200, { ok: true });
    }
    // Lo demás son los servicios de avisos de los navegadores
    mundo.aLaVez = Math.max(mundo.aLaVez, ++mundo.abiertos);
    await new Promise((r) => setTimeout(r, 15));
    mundo.abiertos--;
    const estados = mundo.fallas[url], estado = estados && estados.length ? (estados.length > 1 ? estados.shift() : estados[0]) : 201;
    mundo.push.push({ url, estado, cabeceras: pedido.headers, cuerpo });
    return responder(estado, "");
  });
  await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
  direccion = "http://127.0.0.1:" + servidor.address().port;
});
after(async () => {
  servidor.closeAllConnections();
  servidor.close();
  for (const carpeta of carpetas) fs.rmSync(carpeta, { recursive: true, force: true });
  await supabase.bd.close();
});
beforeEach(async () => {
  await supabase.limpiar();
  await supabase.bd.exec("alter table public.push_suscripciones disable trigger limite_push");      // para anotar muchos de golpe
  mundo = { clima: leer("clima.json"), mar: leer("mar.json"), marExtra: leer("mar_opcional.json"), fallas: {}, sitios: [], telegram: [], push: [], abiertos: 0, aLaVez: 0 };
});

/* ---------- Ayudas ---------- */
function ejecutar(argumentos = [], { secretos = TODO, config = {}, desde = RAIZ, guion = path.join(RAIZ, "scripts/alertas.mjs") } = {}) {
  return new Promise((listo) => {
    const entorno = { ...process.env, ...secretos, PRUEBA_DIRECCION: direccion, PRUEBA_CONFIG: JSON.stringify({ SUPABASE_URL: URL_FALSA, SUPABASE_CLAVE: CLAVE_PUBLICA, VAPID_PUBLICA, ...config }) };
    const hijo = spawn(process.execPath, ["--import", pathToFileURL(path.join(AQUI, "alertas-desvio.mjs")).href, guion, ...argumentos], { cwd: desde, env: entorno });
    let salida = "", errores = "";
    hijo.stdout.on("data", (d) => { salida += d; }); hijo.stderr.on("data", (d) => { errores += d; });
    hijo.on("close", (codigo) => {
      // Pase lo que pase, los secretos no salen en el registro, que en GitHub es público
      for (const s of [CLAVE_SECRETA, VAPID_PRIVADA, TODO.TELEGRAM_TOKEN]) assert.ok(!(salida + errores).includes(s), "un secreto salió en el registro");
      listo({ codigo, salida: salida.trim(), errores: errores.trim() });
    });
  });
}
// Anota un celular y guarda sus claves para poder leer lo que le llega
async function anotar(n, sitio = "fcm.googleapis.com/fcm/send/") {
  const claves = pareja(), auth = crypto.randomBytes(16), endpoint = "https://" + sitio + "celular-" + n;
  await supabase.bd.query("insert into public.push_suscripciones (endpoint, p256dh, auth) values ($1, $2, $3)", [endpoint, claves.getPublicKey("base64url"), auth.toString("base64url")]);
  return { endpoint, leer: () => mundo.push.filter((p) => p.url === endpoint && p.estado === 201).map((p) => JSON.parse(descifrar(p.cuerpo, { version: "aes128gcm", privateKey: claves, authSecret: auth }).toString("utf8"))) };
}
const niveles = async () => Object.fromEntries((await supabase.bd.query("select clave, nivel from public.estado_alertas")).rows.map((f) => [f.clave, f.nivel]));
const guardarNiveles = (n) => supabase.bd.query("insert into public.estado_alertas (clave, nivel, actualizado) select key, value::int, now() - interval '5 hours' from json_each_text($1)", [JSON.stringify(n)]);
const olas = (alto) => { mundo.mar.hourly.wave_height = mundo.mar.hourly.wave_height.map(() => alto); };
const lluvia = (porHora) => { mundo.clima.hourly.precipitation = mundo.clima.hourly.precipitation.map(() => porHora); };
function carpetaCon(archivos) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "alertas-"));
  carpetas.push(carpeta);
  for (const [nombre, contenido] of Object.entries(archivos)) fs.writeFileSync(path.join(carpeta, nombre), typeof contenido === "string" ? contenido : JSON.stringify(contenido));
  return carpeta;
}

const EMERGENCIA = "🚨 EMERGENCIA: Desborde de prueba\n  → Mensaje de prueba. Ve al albergue de prueba.";
const MAR = "🌊 Precaución en el mar\n  → Olas de hasta 2,3 m en las próximas 24 horas. Sal solo si es necesario, con chaleco y radio, y avisa a tu familia.";
const LLUVIA = "🌧️ PELIGRO por lluvia\n  → Cayeron 22 mm en las últimas 24 horas y se esperan 58 mm en las próximas 24 horas. Aléjate de ríos y quebradas. No cruces calles con corriente.";
const NADA = "Ningún nivel subió: no hay nada que avisar.";

/* ---------- Criterios de la Fase E ---------- */
test("--simular --datos imprime solo los niveles que subieron", async () => {
  for (const desde of [RAIZ, path.join(RAIZ, "scripts")]) {
    const r = await ejecutar(["--simular", "--datos", "pruebas/datos"], { desde, secretos: {}, config: { SUPABASE_URL: "" } });
    assert.deepEqual(r, { codigo: 0, salida: EMERGENCIA + "\n" + MAR, errores: "" });
  }
  assert.deepEqual(mundo.sitios, [], "no debe salir a internet");
});

test("con el nivel anterior igual o más alto, no imprime alertas", async () => {
  const base = { "clima.json": leer("clima.json"), "mar.json": leer("mar.json"), "emergencia.json": leer("emergencia.json") };
  for (const mar of [2, 3]) {
    const antes = [{ clave: "mar", nivel: mar }, { clave: "lluvia", nivel: 3 }, { clave: "emergencia", nivel: 3 }];
    assert.deepEqual(await ejecutar(["--simular", "--datos", carpetaCon({ ...base, "antes.json": antes })]), { codigo: 0, salida: NADA, errores: "" });
  }
});

/* ---------- Que nunca se envíe algo por error ---------- */
test("simular con internet lee todo, pero no envía ni guarda nada", async () => {
  await anotar(1);
  const r = await ejecutar(["--simular"]);
  assert.equal(r.salida, LLUVIA + "\n" + MAR);
  assert.deepEqual([mundo.push.length, mundo.telegram.length, await niveles()], [0, 0, {}]);
  assert.ok(supabase.pedidos.every((p) => p.metodo === "GET"));
});

test("con --datos nunca se envía nada, aunque falte --simular", async () => {
  await anotar(1);
  const r = await ejecutar(["--datos", "pruebas/datos"]);
  assert.equal(r.salida, EMERGENCIA + "\n" + MAR);
  assert.deepEqual(mundo.sitios, []);
});

test("una opción mal escrita detiene todo", async () => {
  for (const mala of [["--simula"], ["simular"], ["--datos"]]) {
    const r = await ejecutar(mala);
    assert.equal(r.codigo, 1);
    assert.match(r.errores, /No entiendo las opciones/);
  }
  assert.deepEqual(mundo.sitios, []);
});

test("sin configurar explica qué falta y termina bien", async () => {
  const a = await ejecutar([], { secretos: {}, config: { SUPABASE_URL: "" } });
  assert.deepEqual([a.codigo, a.errores], [0, "Nota: Las alertas todavía no están configuradas: falta SUPABASE_URL en js/config.js. Mira README.md, paso 3."]);
  const b = await ejecutar([], { secretos: { GITHUB_ACTIONS: "true" } });
  assert.deepEqual([b.codigo, b.errores], [0, "::notice::Las alertas todavía no están configuradas: falta el secreto SUPABASE_CLAVE_SECRETA. Mira README.md, paso 4."]);
  assert.deepEqual(mundo.sitios, []);
});

/* ---------- La revisión completa ---------- */
test("avisa a los celulares y a Telegram, guarda el nivel y no repite", async () => {
  const uno = await anotar(1), dos = await anotar(2, "web.push.apple.com/"), tres = await anotar(3, "updates.push.services.mozilla.com/wpush/v2/");
  const r = await ejecutar();
  assert.deepEqual([r.codigo, r.errores], [0, ""]);
  assert.ok(r.salida.startsWith(LLUVIA + "\n" + MAR));
  assert.match(r.salida, /Niveles de ahora: emergencia Normal, lluvia Peligro, mar Precaución\.$/);

  // Lo que recibe cada celular, ya descifrado: { titulo, cuerpo, url, tag }
  for (const c of [uno, dos, tres]) assert.deepEqual(c.leer(), [
    { titulo: "🌧️ PELIGRO por lluvia", cuerpo: LLUVIA.split("→ ")[1], url: "./#clima", tag: "lluvia" },
    { titulo: "🌊 Precaución en el mar", cuerpo: MAR.split("→ ")[1], url: "./#mar", tag: "mar" }
  ]);
  for (const { cabeceras, url } of mundo.push) {
    assert.deepEqual([cabeceras.ttl, cabeceras.urgency], ["21600", "high"]);
    // El permiso VAPID está firmado con la clave privada y es para ese servicio
    const [, jwt, k] = cabeceras.authorization.match(/^vapid t=(.+), k=(.+)$/), [a, b, firma] = jwt.split(".");
    const datos = JSON.parse(Buffer.from(b, "base64url"));
    assert.deepEqual([k, datos.aud, datos.sub], [VAPID_PUBLICA, new URL(url).origin, PAGINA_URL]);
    assert.ok(datos.exp - Date.now() / 1000 < 24 * 3600);
    const p = VAPID.getPublicKey(), clave = crypto.createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: p.subarray(1, 33).toString("base64url"), y: p.subarray(33).toString("base64url") } });
    assert.ok(crypto.verify("sha256", Buffer.from(a + "." + b), { key: clave, dsaEncoding: "ieee-p1363" }, Buffer.from(firma, "base64url")));
  }
  assert.equal(mundo.telegram.length, 1);
  assert.equal(mundo.telegram[0].url, "https://api.telegram.org/bot123:token-de-prueba/sendMessage");
  assert.equal(mundo.telegram[0].chat_id, "@canal_de_prueba");
  assert.equal(mundo.telegram[0].text, (LLUVIA + "\n\n" + MAR).replaceAll("\n  → ", "\n") + "\n\nInformación orientativa. Emergencias: 911\n" + PAGINA_URL);
  assert.deepEqual(await niveles(), { mar: 2, lluvia: 3, emergencia: 1 });

  // Media hora después, con los mismos niveles, no se avisa otra vez
  await supabase.bd.query("update public.estado_alertas set actualizado = now() - interval '30 minutes'");
  const s = await ejecutar();
  assert.deepEqual([s.codigo, s.errores, s.salida.split("\n")[0], mundo.push.length, mundo.telegram.length], [0, "", NADA, 6, 1]);
  const { rows } = await supabase.bd.query("select clave from public.estado_alertas where actualizado > now() - interval '1 minute'");
  assert.equal(rows.length, 3, "cada revisión queda anotada, para que el panel sepa que sigue viva");
});

test("cuando un nivel baja se guarda, y si vuelve a subir avisa de nuevo", async () => {
  const c = await anotar(1); lluvia(0);
  await ejecutar(); olas(1.2);
  await ejecutar();
  assert.deepEqual([(await niveles()).mar, c.leer().length], [1, 1]);
  olas(2.6);
  await ejecutar();
  assert.deepEqual([(await niveles()).mar, c.leer().at(-1).titulo], [3, "🌊 PELIGRO en el mar"]);
  assert.equal(c.leer().at(-1).cuerpo, "Olas de hasta 2,6 m en las próximas 24 horas. Mejor no salgas. Asegura bien tu embarcación.");
});

test("la emergencia del panel se avisa, y va primero", async () => {
  const c = await anotar(1);
  await supabase.bd.query("update public.emergencia set activa = true, titulo = 'Desborde de prueba', mensaje = $1", ["Primera línea.\nSegunda línea, de prueba."]);
  const r = await ejecutar();
  assert.deepEqual(c.leer().map((a) => a.tag), ["emergencia", "lluvia", "mar"]);
  assert.deepEqual(c.leer()[0], { titulo: "🚨 EMERGENCIA: Desborde de prueba", cuerpo: "Primera línea.\nSegunda línea, de prueba.", url: "./#emergencia", tag: "emergencia" });
  assert.ok(mundo.telegram[0].text.startsWith("🚨 EMERGENCIA: Desborde de prueba\nPrimera línea.\nSegunda línea, de prueba.\n\n🌧️"));
  assert.match(r.salida, /^🚨 EMERGENCIA: Desborde de prueba\n {2}→ Primera línea\. Segunda línea/);
});

test("un mensaje muy largo se corta en el celular y sale completo en Telegram", async () => {
  const c = await anotar(1), largo = "🌊".repeat(1000);
  await supabase.bd.query("update public.emergencia set activa = true, titulo = $1, mensaje = $2", ["🚨".repeat(120), largo]);
  const r = await ejecutar();
  assert.deepEqual([r.codigo, r.errores], [0, ""]);
  assert.equal(c.leer()[0].cuerpo, "🌊".repeat(500) + "… Toca para leer todo.");
  assert.ok(mundo.push[0].cuerpo.length <= 4096, "los servicios de avisos no aceptan más de 4096 bytes");
  assert.ok(mundo.telegram[0].text.includes(largo));
});

test("borra los celulares que ya no existen (404 y 410) y conserva los demás", async () => {
  const bien = await anotar(1);
  for (const [n, estado] of [[2, 404], [3, 410], [4, 403]]) mundo.fallas[(await anotar(n)).endpoint] = [estado];
  const r = await ejecutar();
  assert.equal(r.codigo, 0);
  assert.match(r.salida, /Avisos entregados .+: 2\. Celulares borrados porque ya no existen: 2\. Con problemas: respuesta 403 \(2\)\./);
  assert.equal(bien.leer().length, 2);
  assert.deepEqual((await supabase.bd.query("select endpoint from public.push_suscripciones order by id")).rows.map((f) => f.endpoint.at(-1)), ["1", "4"]);
  assert.equal(mundo.push.filter((p) => p.url.endsWith("celular-2")).length, 1, "a uno borrado no se le insiste");
});

test("si el servicio de avisos está saturado, insiste", async () => {
  const c = await anotar(1); lluvia(0);
  mundo.fallas[c.endpoint] = [503, 429, 201];
  const r = await ejecutar();
  assert.deepEqual([r.codigo, c.leer().length, mundo.push.length], [0, 1, 3]);
});

test("si no se pudo avisar a nadie, no lo da por hecho: lo intenta en la próxima revisión", async () => {
  const c = await anotar(1); lluvia(0);
  await guardarNiveles({ mar: 1, lluvia: 1, emergencia: 1 });
  mundo.fallas[c.endpoint] = [500]; mundo.fallas.telegram = [500, 500, 500];
  const r = await ejecutar();
  assert.equal(r.codigo, 1);
  assert.match(r.errores, /No se pudo avisar a los celulares: respuesta 500 \(1\)\./);
  assert.match(r.errores, /No se pudo avisar a Telegram: respondió 500: Bad Request: chat not found\./);
  assert.deepEqual(await niveles(), { mar: 1, lluvia: 1, emergencia: 1 });
  mundo.fallas = {};
  const s = await ejecutar();
  assert.deepEqual([s.codigo, c.leer().length, mundo.telegram.length, (await niveles()).mar], [0, 1, 1, 2]);
});

test("si falla solo Telegram, los celulares reciben el aviso y no se repite", async () => {
  const c = await anotar(1); lluvia(0);
  mundo.fallas.telegram = [400];
  const r = await ejecutar();
  assert.deepEqual([r.codigo, c.leer().length, (await niveles()).mar], [1, 1, 2]);
  assert.equal(r.errores, "PROBLEMA: No se pudo avisar a Telegram: respondió 400: Bad Request: chat not found.");
});

test("envía en lotes de 50 y lee más de 1000 celulares", async () => {
  lluvia(0);
  const claves = pareja().getPublicKey("base64url"), auth = crypto.randomBytes(16).toString("base64url");
  await supabase.bd.query("insert into public.push_suscripciones (endpoint, p256dh, auth) select 'https://fcm.googleapis.com/fcm/send/' || n, $1, $2 from generate_series(1, 1120) n", [claves, auth]);
  const r = await ejecutar([], { secretos: { ...TODO, TELEGRAM_TOKEN: "", TELEGRAM_CHAT_ID: "" } });
  assert.deepEqual([r.codigo, r.errores, new Set(mundo.push.map((p) => p.url)).size, mundo.push.length], [0, "", 1120, 1120]);
  assert.ok(mundo.aLaVez <= 50 && mundo.aLaVez > 25, "a la vez: " + mundo.aLaVez);
});

test("una suscripción dañada no detiene a las demás", async () => {
  await supabase.bd.query("insert into public.push_suscripciones (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/mala', $1, 'AAAAAAAAAAAAAAAAAAAAAA')", ["A".repeat(87)]);
  const c = await anotar(1);
  const r = await ejecutar();
  assert.deepEqual([r.codigo, c.leer().length], [0, 2]);
  assert.match(r.salida, /suscripción mal hecha \(2\)/);
});

/* ---------- Cuando algo falla ---------- */
test("si falta el pronóstico del mar, lo demás se revisa y el nivel del mar no se toca", async () => {
  await guardarNiveles({ mar: 3, lluvia: 1, emergencia: 1 });
  const c = await anotar(1);
  mundo.fallas.mar = ["corte", 500, 502];
  const r = await ejecutar();
  assert.equal(r.codigo, 1);
  assert.match(r.errores, /Open-Meteo \(mar\) respondió 502: Falla de prueba\.\nPROBLEMA: Faltan datos de mar: su nivel no se pudo revisar\./);
  assert.deepEqual([c.leer().map((a) => a.tag), await niveles()], [["lluvia"], { mar: 3, lluvia: 3, emergencia: 1 }]);
  const { rows: [{ viejo }] } = await supabase.bd.query("select actualizado < now() - interval '4 hours' as viejo from public.estado_alertas where clave = 'mar'");
  assert.equal(viejo, true, "el panel debe notar que el mar no se está revisando");
});

test("un corte breve de Open-Meteo no se nota", async () => {
  mundo.fallas.clima = ["corte"]; mundo.fallas.mar = [503, 429];
  assert.deepEqual([(await ejecutar()).codigo, await niveles()], [0, { mar: 2, lluvia: 3, emergencia: 1 }]);
});

test("deja en la base una copia del pronóstico, para cuando Open-Meteo no le responda a un celular", async () => {
  const copia = async () => (await supabase.bd.query("select clave, datos, actualizado > now() - interval '1 minute' as nueva from public.pronostico order by clave")).rows;
  await supabase.bd.exec("truncate public.pronostico");
  assert.equal((await ejecutar(["--simular"])).codigo, 0);
  assert.deepEqual(await copia(), [], "simular no guarda nada");
  assert.equal((await ejecutar()).codigo, 0);
  assert.deepEqual((await copia()).map((f) => [f.clave, f.nueva]), [["clima", true], ["mar", true], ["marExtra", true]]);
  assert.deepEqual((await copia())[1].datos, leer("mar.json"));
  // La copia no es lo importante: si falta la parte opcional, la revisión termina bien
  mundo.fallas.marExtra = [500, 500, 500, 500, 500];
  assert.deepEqual([(await ejecutar()).codigo, (await copia()).length], [0, 3]);
});

test("si Supabase no responde o rechaza la clave, no avisa a ciegas y lo explica", async () => {
  await anotar(1); mundo.supabaseCaido = true;
  const a = await ejecutar();
  assert.deepEqual([a.codigo, a.errores], [1, "PROBLEMA: Supabase respondió 503: Base en pausa, de prueba. No se revisó nada; se intentará en la próxima revisión."]);
  mundo.supabaseCaido = false;
  for (const mala of ["sb_secret_equivocada", CLAVE_PUBLICA]) {
    const b = await ejecutar([], { secretos: { ...TODO, SUPABASE_CLAVE_SECRETA: mala } });
    assert.equal(b.codigo, 1);
    assert.match(b.errores, /No se revisó nada: revisa el secreto SUPABASE_CLAVE_SECRETA\./);
  }
  assert.deepEqual([mundo.push.length, mundo.telegram.length], [0, 0]);
});

test("los errores de configuración se notan aunque no haya nada que avisar", async () => {
  olas(1); lluvia(0);
  const otra = pareja().getPrivateKey().toString("base64url");
  const casos = [
    [{ ...TODO, VAPID_PRIVADA: otra }, /VAPID_PRIVADA no es la pareja de VAPID_PUBLICA/],
    [{ ...TODO, VAPID_PRIVADA: "cualquier cosa" }, /VAPID_PRIVADA no es la pareja de VAPID_PUBLICA/],
    [{ ...TODO, VAPID_PRIVADA: "" }, /falta el secreto VAPID_PRIVADA/],
    [{ ...TODO, TELEGRAM_CHAT_ID: "" }, /falta el secreto TELEGRAM_CHAT_ID/]
  ];
  for (const [secretos, mensaje] of casos) {
    const r = await ejecutar([], { secretos });
    assert.equal(r.codigo, 1);
    assert.match(r.errores, mensaje);
    assert.deepEqual(await niveles(), { mar: 1, lluvia: 1, emergencia: 1 });
  }
});

test("sin ningún canal guarda la revisión, pero no da por avisado lo que subió", async () => {
  const r = await ejecutar([], { secretos: { SUPABASE_CLAVE_SECRETA: CLAVE_SECRETA }, config: { VAPID_PUBLICA: "" } });
  assert.equal(r.codigo, 0);
  assert.match(r.errores, /Todavía no hay por dónde avisar/);
  assert.deepEqual(await niveles(), { mar: 1, lluvia: 1, emergencia: 1 });
});

test("--prueba envía un mensaje a todos y no toca los niveles", async () => {
  const c = await anotar(1);
  const r = await ejecutar(["--prueba"]);
  assert.deepEqual([r.codigo, r.errores, await niveles()], [0, "", {}]);
  assert.deepEqual(c.leer().map((a) => [a.titulo, a.url]), [["✅ Prueba de alertas", "./#alertas"]]);
  assert.match(mundo.telegram[0].text, /No pasa nada: es solo una prueba\./);
});

test("usa los umbrales de datos.json, y si está mal escrito avisa y usa los de respaldo", async () => {
  // Una copia del proyecto, para poder cambiar datos.json
  const copia = carpetaCon({}), datos = path.join(AQUI, "datos");
  for (const f of ["js/config.js", "js/niveles.js", "scripts/alertas.mjs", "scripts/package.json"]) { fs.mkdirSync(path.dirname(path.join(copia, f)), { recursive: true }); fs.copyFileSync(path.join(RAIZ, f), path.join(copia, f)); }
  const probar = (contenido) => { fs.writeFileSync(path.join(copia, "datos.json"), contenido); return ejecutar(["--simular", "--datos", datos], { desde: copia, guion: path.join(copia, "scripts/alertas.mjs") }); };
  const conOlas = (ola_precaucion, ola_peligro) => JSON.stringify({ umbrales: { lluvia24h_precaucion: 20, lluvia24h_peligro: 50, ola_precaucion, ola_peligro } });
  const mas = await probar("\uFEFF" + conOlas(2.4, 3));       // con la marca del Bloc de notas
  assert.deepEqual(mas, { codigo: 0, salida: EMERGENCIA, errores: "" });
  const menos = await probar(conOlas(1, 2));
  assert.match(menos.salida, /🌊 PELIGRO en el mar\n {2}→ Olas de hasta 2,3 m/);
  const mal = await probar('{ "umbrales": { "ola_precaucion": 9, } }');
  assert.deepEqual([mal.codigo, mal.salida], [1, EMERGENCIA + "\n" + MAR]);
  assert.match(mal.errores, /datos\.json tiene un error de escritura .+ Se usan los umbrales de respaldo\./);
  const raros = await probar(conOlas(9, 25));                  // olvidaron el punto: no puede apagar las alertas
  assert.deepEqual([raros.codigo, raros.salida], [1, EMERGENCIA + "\n" + MAR]);
  assert.match(raros.errores, /Los umbrales de datos\.json están mal escritos: se usan los de respaldo\./);
});

test("el flujo de GitHub entrega al script todos los secretos que usa", () => {
  const guion = fs.readFileSync(path.join(RAIZ, "scripts/alertas.mjs"), "utf8"), flujo = fs.readFileSync(path.join(RAIZ, ".github/workflows/alertas.yml"), "utf8");
  const usa = [...new Set([...guion.matchAll(/secreto\("([A-Z_]+)"\)/g)].map((m) => m[1]))].sort();
  const entrega = [...flujo.matchAll(/^ {10}([A-Z_]+): \$\{\{ (secrets|vars)\.([A-Z_]+) \}\}$/gm)].map((m) => { assert.equal(m[1], m[3]); return m[1]; }).sort();
  assert.deepEqual(entrega, usa);
  assert.match(flujo, /cron: "7,37 \* \* \* \*"/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(RAIZ, "scripts/package.json"), "utf8")).dependencies["web-push"], "4.0.0");
});
