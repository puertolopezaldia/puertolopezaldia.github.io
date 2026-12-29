/*
  PUERTO LÓPEZ AL DÍA: SIN CONEXIÓN Y ALERTAS

  Este programa corre aparte de la página, dentro del navegador del celular.
  Guarda una copia para que la página abra aunque no haya señal, y muestra
  las alertas aunque la página esté cerrada.

  Cómo funciona:
   - La página, los estilos, los programas, datos.json y Leaflet: primero la red.
     Si no hay o tarda mucho, se usa la copia. Así nadie se queda con algo viejo.
   - Los mosaicos (los cuadritos que forman el mapa): primero la copia.
     Se guardan 500 como máximo; al llenarse se borran los más viejos.
   - Open-Meteo, Supabase, Google y WhatsApp no pasan por aquí:
     la página guarda por su cuenta la última respuesta.

  Si solo cambias el contenido de un archivo, no toques nada aquí.
  Si agregas, borras o renombras un archivo de la página, corrige las listas
  BASICOS o EXTRAS y sube el número de VERSION: "plad-v4", "plad-v5"...
*/
"use strict";

const VERSION = "plad-v3";
const MOSAICOS = "plad-mosaicos";
const MAXIMO_MOSAICOS = 500;
const ESPERA = 4000;                 // milisegundos que se espera a la red cuando ya hay una copia

// Sin estos la página no funciona
const BASICOS = ["./", "css/estilos.css", "js/config.js", "js/niveles.js", "js/ayudas.js", "js/app.js"];
// Si alguno de estos falla, la página funciona igual
const EXTRAS = [
  "js/escena.js", "js/figuras.js", "datos.json", "calles.json", "rios.json", "manifest.webmanifest", "icon.svg", "icono-192.png", "fuentes/figtree.woff2",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
];

const completa = (ruta) => new URL(ruta, self.location).href;
const PORTADA = completa("./");
const CONOCIDOS = new Set([...BASICOS, ...EXTRAS].map(completa));

/* ========== INSTALAR Y ACTUALIZAR ========== */

self.addEventListener("install", (evento) => {
  evento.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    // "no-cache" pregunta si cambió: si no, no se vuelve a descargar
    const pedido = (ruta) => new Request(ruta, { cache: "no-cache", mode: "cors", credentials: "same-origin" });
    await cache.addAll(BASICOS.map(pedido));
    await Promise.all(EXTRAS.map((ruta) => cache.add(pedido(ruta)).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil((async () => {
    for (const nombre of await caches.keys()) {
      if (nombre.startsWith("plad-") && nombre !== VERSION && nombre !== MOSAICOS) await caches.delete(nombre);
    }
    await self.clients.claim();
  })());
});

/* ========== RESPONDER A LA PÁGINA ========== */

self.addEventListener("fetch", (evento) => {
  if (evento.request.method !== "GET") return;
  const url = new URL(evento.request.url);
  if (url.hostname === "tile.openstreetmap.org") { evento.respondWith(mosaico(evento)); return; }
  // Se quita lo que va después de "?" para no guardar la misma página muchas veces
  const nombre = (url.origin + url.pathname).replace(/\/index\.html$/, "/");
  if (CONOCIDOS.has(nombre)) evento.respondWith(redPrimero(evento, nombre));
  // Lo que no está en la lista sigue su camino normal
});

let redLentaHasta = 0;

async function redPrimero(evento, nombre) {
  const cache = await caches.open(VERSION);
  const propio = nombre.startsWith(PORTADA);
  const deLaRed = fetch(propio ? new Request(evento.request, { cache: "no-cache" }) : evento.request).then((respuesta) => {
    if (respuesta.ok) evento.waitUntil(cache.put(nombre, respuesta.clone()).catch(() => {}));
    return respuesta;
  });
  evento.waitUntil(deLaRed.catch(() => {}));      // aunque se responda con la copia, que termine de guardar lo nuevo

  const copia = await cache.match(nombre);
  if (!copia) return deLaRed;
  // Si la red ya demostró que está lenta, por medio minuto se responde de una vez con la copia
  const espera = Date.now() < redLentaHasta ? 0 : ESPERA;
  const respuesta = await Promise.race([
    deLaRed.catch(() => null),
    new Promise((listo) => setTimeout(listo, espera, "tarde"))
  ]);
  if (respuesta === "tarde") { redLentaHasta = Date.now() + 30000; return copia; }
  return respuesta && (respuesta.ok || respuesta.type === "opaqueredirect") ? respuesta : copia;
}

/* ========== MOSAICOS DEL MAPA ========== */

async function mosaico(evento) {
  const cache = await caches.open(MOSAICOS);
  const copia = await cache.match(evento.request.url);
  if (copia) return copia;
  const respuesta = await fetch(evento.request);
  evento.waitUntil(guardarMosaico(cache, evento.request.url, respuesta.clone()));
  return respuesta;
}

let turno = Promise.resolve();       // se guardan de uno en uno, para contar bien
let guardados = null;                // direcciones, de la más vieja a la más nueva

function guardarMosaico(cache, direccion, respuesta) {
  // OpenStreetMap marca con "no-cache" los avisos de bloqueo: esos no se guardan
  if (!respuesta.ok || /no-cache|no-store/.test(respuesta.headers.get("cache-control") || "")) return Promise.resolve();
  turno = turno.then(async () => {
    if (!guardados) guardados = (await cache.keys()).map((k) => k.url);
    guardados = guardados.filter((d) => d !== direccion);
    while (guardados.length >= MAXIMO_MOSAICOS) await cache.delete(guardados.shift());
    await cache.put(direccion, respuesta);
    guardados.push(direccion);
  }).catch(() => { guardados = null; });          // sin espacio en el celular: se sigue sin guardar
  return turno;
}

// En la primera visita, el mapa se descarga antes de que este programa esté listo.
// La página le avisa qué mosaicos tiene a la vista, para guardarlos también.
self.addEventListener("message", (evento) => {
  const lista = evento.data && evento.data.mosaicos;
  if (!Array.isArray(lista)) return;
  evento.waitUntil((async () => {
    const cache = await caches.open(MOSAICOS);
    for (const direccion of lista) {
      if (!String(direccion).startsWith("https://tile.openstreetmap.org/") || await cache.match(direccion)) continue;
      const respuesta = await fetch(direccion, { mode: "cors", credentials: "same-origin" }).catch(() => null);
      if (respuesta) await guardarMosaico(cache, direccion, respuesta);
    }
  })());
});

/* ========== ALERTAS ========== */

// Llega una alerta de scripts/alertas.mjs: { titulo, cuerpo, url, tag }
self.addEventListener("push", (evento) => {
  let recibida = null;
  try { recibida = evento.data.json(); } catch { /* llegó vacía o dañada: se avisa igual */ }
  const alerta = { titulo: "Puerto López al Día", cuerpo: "Hay una alerta. Toca para verla.", url: "./", tag: "alerta", ...recibida };
  evento.waitUntil(self.registration.showNotification(alerta.titulo, {
    body: alerta.cuerpo,
    tag: alerta.tag,                 // la nueva reemplaza a la anterior del mismo tema...
    renotify: true,                  // ...y vuelve a sonar
    icon: "icono-192.png",
    badge: "insignia-96.png",        // el dibujo pequeño que Android pone arriba
    vibrate: [300, 150, 300],
    lang: "es-EC",
    data: alerta
  }));
});

// Al tocarla se abre la página en su sección. Si ya estaba abierta, se usa esa misma.
self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const alerta = evento.notification.data || {};
  let destino = new URL(alerta.url || "./", PORTADA).href;
  if (!destino.startsWith(PORTADA)) destino = PORTADA;            // nunca se abre otro sitio
  evento.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const abierta = ventanas.find((v) => v.url.replace(/[?#].*$/, "").replace(/index\.html$/, "") === PORTADA);
    const ventana = abierta ? await abierta.focus() : await self.clients.openWindow(destino);
    // La página recibe el texto de la alerta, por si no hay señal para traer los detalles
    if (ventana) ventana.postMessage({ alerta });
  })());
});
