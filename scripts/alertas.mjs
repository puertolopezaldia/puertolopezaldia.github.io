/*
  ALERTAS AUTOMÁTICAS

  GitHub ejecuta este programa cada 30 minutos (.github/workflows/alertas.yml):
    1. Lee el pronóstico del mar y de la lluvia, y el modo emergencia.
    2. Calcula los niveles con la MISMA regla de la página: js/niveles.js y datos.json.
    3. Los compara con los de la revisión anterior (tabla estado_alertas de Supabase).
    4. Avisa SOLO si un nivel subió: a los celulares (push) y al canal de Telegram.
    5. Guarda el nivel de ahora, también cuando baja. Así vuelve a avisar si sube otra vez.
  De paso, estas visitas evitan que Supabase ponga el proyecto en pausa por falta de uso.

  Para usarlo en tu computadora:
    node scripts/alertas.mjs --simular                         muestra qué avisaría; no envía ni guarda nada
    node scripts/alertas.mjs --simular --datos pruebas/datos   lo mismo con datos de prueba, sin internet
    node scripts/alertas.mjs --prueba                          envía DE VERDAD un mensaje de prueba a todos

  Los secretos llegan desde GitHub (Settings > Secrets and variables > Actions):
    SUPABASE_CLAVE_SECRETA, VAPID_PRIVADA, TELEGRAM_TOKEN y TELEGRAM_CHAT_ID.
  También la variable PAGINA_URL. Nunca los escribas en un archivo del proyecto.

  Si algo sale mal termina en rojo, y GitHub le escribe un correo a quien administra.
*/
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const CELULARES_A_LA_VEZ = 50;
const VIGENCIA = 6 * 3600;                // segundos que la alerta espera a un celular apagado o sin señal
const PAUSAS = [0, 5000, 15000];          // tres intentos, con estas pausas antes de cada uno (milisegundos)
const LIMITE = 20000;                     // lo máximo que se espera una respuesta (milisegundos)
const CLAVES = ["emergencia", "lluvia", "mar"];      // primero lo más urgente

// La página y este programa leen los mismos archivos
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
globalThis.window ??= {};
await import("../js/config.js");
await import("../js/niveles.js");
const C = globalThis.window.CONFIG, N = globalThis.Niveles;

/* ========== AYUDAS ========== */

const secreto = (nombre) => String(process.env[nombre] || "").trim();
const texto = (valor) => String(valor || "").trim();
const esperar = (ms) => new Promise((listo) => setTimeout(listo, ms));

// GitHub resalta los renglones que empiezan con "::error::" y "::notice::"
const enGitHub = !!process.env.GITHUB_ACTIONS;
const nota = (mensaje) => console.error((enGitHub ? "::notice::" : "Nota: ") + mensaje);
function problema(mensaje) {
  process.exitCode = 1;                   // la revisión termina en rojo
  console.error((enGitHub ? "::error::" : "PROBLEMA: ") + mensaje);
}

// Quita la marca invisible que el Bloc de notas de Windows pone al inicio
const leerJSON = (archivo) => JSON.parse(fs.readFileSync(archivo, "utf8").replace(/^\uFEFF/, ""));

// Pide algo por internet. Si falla la red o el servicio está saturado, lo intenta otra vez.
// Los errores nunca muestran la dirección, porque la de Telegram lleva el token.
async function pedir(url, opciones) {
  let error;
  for (const pausa of PAUSAS) {
    await esperar(pausa);
    let respuesta, cuerpo;
    try {
      respuesta = await fetch(url, { ...opciones, signal: AbortSignal.timeout(LIMITE) });
      cuerpo = await respuesta.text();
    } catch (e) {
      error = new Error(e.name === "TimeoutError" ? "no respondió a tiempo" : "no hubo conexión");
      continue;
    }
    let datos = null;
    try { datos = cuerpo ? JSON.parse(cuerpo) : null; } catch { error = new Error("respondió algo que no se entiende"); if (respuesta.ok) continue; }
    if (respuesta.ok) return datos;
    error = Object.assign(new Error("respondió " + respuesta.status + (datos ? ": " + (datos.message || datos.description || datos.reason || "sin detalles") : "")), { estado: respuesta.status });
    if (respuesta.status < 500 && respuesta.status !== 429) break;       // repetirlo no lo arregla
  }
  throw error;
}

const SUPABASE = texto(C.SUPABASE_URL).replace(/\/+$/, "");
function supabase(ruta, metodo, datos, prefiere) {
  const clave = secreto("SUPABASE_CLAVE_SECRETA");
  const headers = { apikey: clave, "Content-Type": "application/json" };
  if (clave.startsWith("eyJ")) headers.Authorization = "Bearer " + clave;      // solo las claves antiguas
  if (prefiere) headers.Prefer = prefiere;
  return pedir(SUPABASE + "/rest/v1/" + ruta, { method: metodo || "GET", headers, body: datos && JSON.stringify(datos) });
}

/* ========== QUÉ DICE CADA ALERTA ========== */

const metros = (v) => v.toLocaleString("es-EC", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " m";
const milimetros = (v) => v.toLocaleString("es-EC", { maximumFractionDigits: 1 }) + " mm";
const palabra = (nivel) => (nivel === 3 ? N.NOMBRE[3].toUpperCase() : N.NOMBRE[nivel]);

// "url" es la sección de la página que se abre al tocar la alerta.
// "tag" hace que una alerta nueva del mar reemplace a la anterior del mar.
const ALERTA = {
  emergencia: (e) => ({
    titulo: "🚨 EMERGENCIA: " + (texto(e.titulo) || "Puerto López"),
    cuerpo: texto(e.mensaje) || "Sigue las indicaciones de las autoridades.",
    url: "./#emergencia", tag: "emergencia"
  }),
  lluvia: (l) => {
    const desde = N.completar(manual.umbrales).lluvia24h_precaucion, partes = [];
    if (l.pasada >= desde) partes.push("cayeron " + milimetros(l.pasada) + " en las últimas 24 horas");
    if (l.proxima >= desde) partes.push("se esperan " + milimetros(l.proxima) + " en las próximas 24 horas");
    const lluvia = partes.join(" y ");
    return {
      titulo: "🌧️ " + palabra(l.nivel) + " por lluvia",
      cuerpo: lluvia.charAt(0).toUpperCase() + lluvia.slice(1) + ". " +
        (l.nivel === 3 ? "Aléjate de ríos y quebradas. No cruces calles con corriente." : "Ojo con las quebradas y las calles bajas."),
      url: "./#clima", tag: "lluvia"
    };
  },
  mar: (m) => ({
    titulo: "🌊 " + palabra(m.nivel) + " en el mar",
    cuerpo: "Olas de hasta " + metros(m.maxOla) + " en las próximas 24 horas. " + N.CONSEJO_MAR[m.nivel],
    url: "./#mar", tag: "mar"
  })
};
const PRUEBA = { titulo: "✅ Prueba de alertas", cuerpo: "Si lees esto, las alertas funcionan. No pasa nada: es solo una prueba.", url: "./#alertas", tag: "prueba" };

/* ========== ENVIAR ========== */

const PAGINA = /^https:\/\/./.test(secreto("PAGINA_URL")) ? secreto("PAGINA_URL") : "";

async function enviarATelegram(alertas) {
  const mensaje = alertas.map((a) => a.titulo + "\n" + a.cuerpo).join("\n\n") +
    "\n\nInformación orientativa. Emergencias: 911" + (PAGINA ? "\n" + PAGINA : "");
  await pedir("https://api.telegram.org/bot" + secreto("TELEGRAM_TOKEN") + "/sendMessage", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: secreto("TELEGRAM_CHAT_ID"), text: mensaje, link_preview_options: { is_disabled: true } })
  });
  console.log("Telegram: enviado.");
}

async function leerCelulares() {
  const todos = [];
  for (;;) {                              // Supabase entrega 1000 como máximo por pedido
    const parte = await supabase("push_suscripciones?select=id,endpoint,p256dh,auth&order=id&limit=1000&id=gt." + (todos.length ? todos.at(-1).id : 0));
    if (!parte.length) return todos;
    todos.push(...parte);
  }
}

// El aviso cabe en unos 4000 bytes: los mensajes largos se cortan y se leen completos en la página
function recortar(mensaje, largo) {
  const letras = [...mensaje];
  return letras.length > largo ? letras.slice(0, largo).join("").trimEnd() + "… Toca para leer todo." : mensaje;
}

async function enviarACelulares(alertas) {
  const { setVapidDetails, generateRequestDetails, sendNotification } = await import("web-push");
  // Los servicios de avisos piden una dirección de contacto: se da la de la página
  setVapidDetails(PAGINA || "https://github.com/" + (process.env.GITHUB_REPOSITORY || ""), texto(C.VAPID_PUBLICA), secreto("VAPID_PRIVADA"));
  const opciones = { TTL: VIGENCIA, urgency: "high", timeout: LIMITE };
  const celulares = await leerCelulares(), vencidos = new Set(), errores = new Map();
  let entregados = 0;
  const anotar = (motivo) => errores.set(motivo, (errores.get(motivo) || 0) + 1);

  for (const alerta of alertas) {
    const carga = JSON.stringify({ ...alerta, cuerpo: recortar(alerta.cuerpo, 500) });
    let faltan = celulares.filter((c) => !vencidos.has(c.id));
    for (const pausa of PAUSAS) {
      if (!faltan.length) break;
      await esperar(pausa);
      const otraVez = [];
      const ultima = pausa === PAUSAS.at(-1);
      for (let i = 0; i < faltan.length; i += CELULARES_A_LA_VEZ) {
        await Promise.all(faltan.slice(i, i + CELULARES_A_LA_VEZ).map(async (c) => {
          const celular = { endpoint: c.endpoint, keys: { p256dh: c.p256dh, auth: c.auth } };
          try { generateRequestDetails(celular, carga, opciones); } catch { anotar("suscripción mal hecha"); return; }
          try {
            await sendNotification(celular, carga, opciones);
            entregados++;
          } catch (e) {
            if (e.statusCode === 404 || e.statusCode === 410) vencidos.add(c.id);          // ya no quiere o no puede recibirlas
            else if (ultima || (e.statusCode && e.statusCode < 500 && e.statusCode !== 429)) anotar(e.statusCode ? "respuesta " + e.statusCode : "sin conexión");
            else otraVez.push(c);         // la red falló o el servicio está saturado
          }
        }));
      }
      faltan = otraVez;
    }
  }

  const ids = [...vencidos];
  for (let i = 0; i < ids.length; i += 200) {
    await supabase("push_suscripciones?id=in.(" + ids.slice(i, i + 200).join(",") + ")", "DELETE").catch((e) => problema("No se pudieron borrar los celulares que ya no existen: " + e.message + "."));
  }
  const detalle = [...errores].map(([motivo, veces]) => motivo + " (" + veces + ")").join(", ");
  console.log("Avisos entregados a los servicios de Google, Apple, Mozilla y Microsoft: " + entregados + "." +
    (ids.length ? " Celulares borrados porque ya no existen: " + ids.length + "." : "") + (detalle ? " Con problemas: " + detalle + "." : ""));
  // Un celular con problemas es normal. Que fallen todos, no.
  if (!entregados && errores.size) throw new Error(detalle);
}

// ¿La clave privada es la pareja de la pública?
function sonPareja(publica, privada) {
  try {
    const par = crypto.createECDH("prime256v1");
    par.setPrivateKey(Buffer.from(privada, "base64url"));
    return par.getPublicKey().equals(Buffer.from(publica, "base64url"));
  } catch { return false; }
}

// Por dónde se puede avisar. Se revisa siempre, aunque no haya alertas: es mejor
// enterarse de un error un día tranquilo que el día que importa.
function revisarCanales() {
  const canales = [], publica = texto(C.VAPID_PUBLICA), privada = secreto("VAPID_PRIVADA");
  if (publica && !privada) problema("La página ofrece alertas, pero falta el secreto VAPID_PRIVADA: no le llegarán a nadie. Mira README.md, paso 4.");
  else if (publica && !sonPareja(publica, privada)) problema("El secreto VAPID_PRIVADA no es la pareja de VAPID_PUBLICA (js/config.js): las alertas no llegarán. Mira README.md, paso 4.");
  else if (publica) canales.push({ nombre: "los celulares", enviar: enviarACelulares });
  else if (privada) nota("Hay VAPID_PRIVADA, pero falta VAPID_PUBLICA en js/config.js: nadie puede activar las alertas.");

  const token = secreto("TELEGRAM_TOKEN"), chat = secreto("TELEGRAM_CHAT_ID");
  if (token && chat) canales.push({ nombre: "Telegram", enviar: enviarATelegram });
  else if (token || chat) problema("Telegram está a medias: falta el secreto " + (token ? "TELEGRAM_CHAT_ID" : "TELEGRAM_TOKEN") + ". Mira README.md, paso 5.");
  if (!PAGINA) nota("Falta la variable PAGINA_URL: los avisos de Telegram salen sin enlace. Mira README.md, paso 4.");
  return canales;
}

// Avisa por todos los canales a la vez. Devuelve true si al menos uno pudo.
async function avisar(alertas, canales) {
  if (!canales.length) nota("Todavía no hay por dónde avisar. Mira README.md, pasos 4 y 5.");
  const resultados = await Promise.all(canales.map(({ nombre, enviar }) => enviar(alertas).then(() => true, (e) => {
    problema("No se pudo avisar a " + nombre + ": " + e.message + ".");
    return false;
  })));
  return resultados.includes(true);
}

/* ========== LEER ========== */

// Con --datos: los archivos de una carpeta. Vale desde la raíz del proyecto o desde scripts/.
function leerCarpeta(nombre) {
  const carpeta = [process.cwd(), RAIZ].map((base) => path.resolve(base, nombre)).find((c) => fs.existsSync(c));
  if (!carpeta) throw new Error("no existe la carpeta " + nombre);
  const [clima, mar, emergencia, antes] = ["clima", "mar", "emergencia", "antes"].map((n) => {
    const archivo = path.join(carpeta, n + ".json");
    return fs.existsSync(archivo) ? leerJSON(archivo) : null;
  });
  return { clima, mar, emergencia, antes };
}

async function leerDeInternet(conSupabase) {
  // Si falla el pronóstico se sigue con lo demás: una emergencia se avisa igual
  const pronostico = (nombre, url) => pedir(url).catch((e) => { problema("Open-Meteo (" + nombre + ") " + e.message + "."); return null; });
  const [clima, mar, marExtra, emergencia, antes] = await Promise.all([
    pronostico("lluvia", N.urlClima(C.CENTRO)),
    pronostico("mar", N.urlMar(C.PUNTO_MAR)),
    conSupabase ? pedir(N.urlMarExtra(C.PUNTO_MAR)).catch(() => null) : null,        // no se usa para las alertas: es para la copia
    conSupabase ? supabase("emergencia?select=activa,titulo,mensaje&id=eq.1") : null,
    conSupabase ? supabase("estado_alertas?select=clave,nivel") : null
  ]);
  return { clima, mar, marExtra, emergencia, antes };
}

// Deja en Supabase una copia del pronóstico. La página la usa cuando Open-Meteo no le responde a un celular.
async function guardarCopia(datos) {
  const actualizado = new Date().toISOString();
  const filas = ["clima", "mar", "marExtra"].filter((clave) => datos[clave]).map((clave) => ({ clave, datos: datos[clave], actualizado }));
  if (!filas.length) return;
  await supabase("pronostico?on_conflict=clave", "POST", filas, "resolution=merge-duplicates,return=minimal")
    .catch((e) => nota("No se pudo guardar la copia del pronóstico: Supabase " + e.message + "."));
}

/* ========== LA REVISIÓN ========== */

let manual = {};
try {
  manual = leerJSON(path.join(RAIZ, "datos.json")) || {};
  if (N.umbralesMalos(manual.umbrales)) problema("Los umbrales de datos.json están mal escritos: se usan los de respaldo. Mira README.md, paso 9.");
} catch (e) { problema("datos.json tiene un error de escritura (" + e.message + "). Se usan los umbrales de respaldo."); }

async function revisar({ simular, carpeta, prueba }) {
  const conSupabase = !!(SUPABASE && secreto("SUPABASE_CLAVE_SECRETA"));
  if (!simular && !conSupabase) {
    nota("Las alertas todavía no están configuradas: falta " + (SUPABASE ? "el secreto SUPABASE_CLAVE_SECRETA" : "SUPABASE_URL en js/config.js") + ". Mira README.md, " + (SUPABASE ? "paso 4." : "paso 3."));
    return;
  }
  if (simular && !carpeta && !conSupabase) nota("Sin Supabase no se sabe qué se avisó antes: se compara con Normal.");
  const canales = simular ? [] : revisarCanales();

  if (prueba) {
    console.log(PRUEBA.titulo + "\n  → " + PRUEBA.cuerpo);
    if (!simular) await avisar([PRUEBA], canales);
    return;
  }

  let datos;
  try { datos = carpeta ? leerCarpeta(carpeta) : await leerDeInternet(conSupabase); }
  catch (e) {
    // Sin saber qué se avisó antes, avisar sería repetir la misma alerta cada media hora
    problema((carpeta ? "No se pudieron leer los datos de prueba: " : "Supabase ") + e.message + ". No se revisó nada" +
      ([401, 403].includes(e.estado) ? ": revisa el secreto SUPABASE_CLAVE_SECRETA." : "; se intentará en la próxima revisión."));
    return;
  }

  // Igual que en la página: con Supabase manda la tabla "emergencia"; sin Supabase, datos.json
  const e = (datos.emergencia && datos.emergencia[0]) || manual.emergencia || {};
  const ahora = {
    emergencia: { ...e, nivel: e.activa === true ? 3 : 1 },
    lluvia: N.lluvia(datos.clima, manual.umbrales),
    mar: N.mar(datos.mar, manual.umbrales)
  };
  const antes = { emergencia: 1, lluvia: 1, mar: 1 };       // si es la primera vez, se compara con "Normal"
  for (const fila of datos.antes || []) antes[fila.clave] = fila.nivel;
  for (const c of CLAVES) if (!ahora[c].nivel) problema("Faltan datos de " + c + ": su nivel no se pudo revisar.");

  const subieron = CLAVES.filter((c) => ahora[c].nivel > antes[c]);
  const alertas = subieron.map((c) => ALERTA[c](ahora[c]));
  for (const a of alertas) console.log(a.titulo + "\n  → " + a.cuerpo.replace(/\s+/g, " "));
  if (!alertas.length) console.log("Ningún nivel subió: no hay nada que avisar.");
  if (simular) return;

  const copia = guardarCopia(datos);
  const avisado = alertas.length > 0 && await avisar(alertas, canales);
  // Donde no hubo datos, no se toca lo guardado. Y si no se pudo avisar, se deja
  // el nivel de antes: así la próxima revisión lo intenta otra vez.
  const filas = CLAVES.filter((c) => ahora[c].nivel).map((c) => ({
    clave: c, nivel: subieron.includes(c) && !avisado ? antes[c] : ahora[c].nivel, actualizado: new Date().toISOString()
  }));
  await supabase("estado_alertas?on_conflict=clave", "POST", filas, "resolution=merge-duplicates,return=minimal")
    .catch((error) => problema("No se pudo guardar la revisión: Supabase " + error.message + ". El próximo aviso puede salir repetido."));
  await copia;
  console.log("Niveles de ahora: " + CLAVES.map((c) => c + " " + (N.NOMBRE[ahora[c].nivel] || "sin datos")).join(", ") + ".");
}

let opciones = null;
try {
  opciones = parseArgs({ options: { simular: { type: "boolean" }, prueba: { type: "boolean" }, datos: { type: "string" } } }).values;
} catch {
  // Si alguien escribe mal "--simular", es mejor parar que enviar alertas de verdad
  problema("No entiendo las opciones " + process.argv.slice(2).join(" ") + ". Las que hay son: --simular, --datos <carpeta> y --prueba.");
}
// Con --datos nunca se envía nada: son datos de mentira
if (opciones) await revisar({ simular: !!(opciones.simular || opciones.datos), carpeta: opciones.datos, prueba: !!opciones.prueba });
