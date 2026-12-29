/*
  AYUDAS: funciones pequeñas que usan la página (app.js) y el panel (moderar.js)

  Índice:
   1. Crear elementos en pantalla y mostrar mensajes
   2. Guardar en el celular y pedir datos por internet
   3. Fechas y números (siempre con la hora de Ecuador)
   4. Hablar con Supabase
   5. El mapa y la ubicación

  REGLA DE SEGURIDAD: todo texto que venga de vecinos, de datos.json o de una
  API se pone con crear() o con textContent. Nunca uses innerHTML con esos
  datos: alguien podría escribir código en el nombre de una calle.
*/
window.Ayudas = (function () {
  "use strict";

  const C = window.CONFIG || {};

  /* ========== 1. CREAR ELEMENTOS Y MOSTRAR MENSAJES ========== */

  const $ = (id) => document.getElementById(id);

  // crear("p", { class: "nota" }, "texto", otroElemento)
  // Los textos entran como texto, nunca como código: por eso es seguro.
  // Los atributos que empiezan con "on" son acciones: { onclick: miFuncion }
  function crear(etiqueta, atributos, ...hijos) {
    const el = document.createElement(etiqueta);
    for (const [nombre, valor] of Object.entries(atributos || {})) {
      if (valor === null || valor === undefined || valor === false) continue;
      if (nombre.startsWith("on")) el.addEventListener(nombre.slice(2), valor);
      else el.setAttribute(nombre, valor === true ? "" : valor);
    }
    el.append(...hijos.flat().filter((h) => h !== null && h !== undefined && h !== false));
    return el;
  }

  // Los dibujos están al inicio de index.html. Los íconos tienen id "i-nombre".
  function dibujo(id, clase) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", clase);
    svg.setAttribute("aria-hidden", "true");
    const uso = document.createElementNS("http://www.w3.org/2000/svg", "use");
    uso.setAttribute("href", "#" + id);
    svg.append(uso);
    return svg;
  }
  const icono = (nombre) => dibujo("i-" + nombre, "icono");

  // Solo se aceptan enlaces que empiecen con http
  const enlaceSeguro = (url) => (/^https?:\/\//i.test(url || "") ? url : null);
  // "(05) 230-0000" → "052300000"
  const soloNumeros = (telefono) => String(telefono || "").replace(/[^\d+]/g, "");
  const esNumero = (v) => typeof v === "number" && Number.isFinite(v);

  function botonLlamar(telefono, clase, texto) {
    const limpio = soloNumeros(telefono);
    if (!limpio) return null;
    return crear("a", { class: "boton " + (clase || ""), href: "tel:" + limpio }, icono("telefono"), texto || "Llamar al " + telefono);
  }
  // 0991234567 → https://wa.me/593991234567. Solo los celulares tienen WhatsApp.
  function enlaceWhatsApp(telefono) {
    const n = soloNumeros(telefono).replace(/^(\+?593)/, "0");
    return /^09\d{8}$/.test(n) ? "https://wa.me/593" + n.slice(1) : null;
  }

  // Los tres colores de los reportes
  const GRAVEDAD = {
    1: { texto: "Se pasa con cuidado", color: "#2e9e5b" },
    2: { texto: "Se pasa con dificultad", color: "#f2a516" },
    3: { texto: "No se puede pasar", color: "#d7263d" }
  };
  const bola = (gravedad) => crear("span", { class: "bola", "data-gravedad": gravedad });
  // Un reporte se oculta cuando los "ya está bien" superan en 3 a los "sigue así".
  // La misma regla está en la vista reportes_visibles de supabase.sql.
  const VOTOS_PARA_OCULTAR = 3;

  // Pone un mensaje en un lugar de la página. tipo: "bien", "mal" o "espera"
  function decir(id, tipo, texto) {
    const el = $(id);
    el.dataset.tipo = tipo || "";
    el.textContent = texto || "";
  }
  // Un mensaje que aparece abajo por unos segundos
  let relojAviso = null;
  function avisar(texto, tipo) {
    if (!texto) return;
    decir("globo", tipo, texto);
    $("globo").hidden = false;
    clearTimeout(relojAviso);
    relojAviso = setTimeout(() => { $("globo").hidden = true; }, 12000);
  }

  // Para lo que no se puede deshacer: el primer toque pregunta, el segundo lo hace
  function preguntar(boton, pregunta, hacer) {
    const volver = () => { boton.textContent = boton.dataset.texto; delete boton.dataset.texto; };
    if (boton.dataset.texto) { volver(); hacer(); return; }
    boton.dataset.texto = boton.textContent;
    boton.textContent = pregunta;
    setTimeout(() => { if (boton.dataset.texto) volver(); }, 6000);
  }

  /* ========== 2. GUARDAR Y PEDIR DATOS ========== */

  // Guarda y lee en el celular. Si el navegador no lo permite, no pasa nada.
  const caja = {
    leer(clave) {
      try { return JSON.parse(localStorage.getItem("plad_" + clave)); } catch { return null; }
    },
    guardar(clave, valor) {
      try { localStorage.setItem("plad_" + clave, JSON.stringify(valor)); return true; } catch { return false; }
    }
  };

  // Pide datos por internet con un tiempo máximo de espera (15 segundos si no se dice otro).
  // Si falla, el error dice si fue por falta de red (sinRed) o qué respondió (estado).
  async function pedir(url, opciones, espera) {
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), espera || 15000);
    let respuesta, texto;
    try {
      // "no-store": que el navegador no responda con su propia copia. Firefox lo hace cuando no hay
      // conexión, y la página diría "Actualizado" con datos de hace horas
      respuesta = await fetch(url, { cache: "no-store", ...opciones, signal: control.signal });
      texto = await respuesta.text();
    } catch {
      throw Object.assign(new Error("Sin conexión"), { sinRed: true });
    } finally {
      clearTimeout(reloj);
    }
    let datos = null;
    try { datos = texto ? JSON.parse(texto) : null; } catch {
      if (respuesta.ok) throw Object.assign(new Error("Respuesta que no se entiende"), { malEscrito: true });
    }
    if (!respuesta.ok) throw Object.assign(new Error("Error " + respuesta.status), { estado: respuesta.status, datos });
    return datos;
  }

  // Pide datos nuevos con la función "buscar" y los guarda en el celular.
  // Si no se puede, devuelve los últimos guardados y lo dice con viejo: true.
  async function traer(clave, buscar) {
    try {
      const nuevo = { datos: await buscar(), momento: Date.now() };
      caja.guardar(clave, nuevo);
      return { ...nuevo, viejo: false };
    } catch (error) {
      const guardado = caja.leer(clave);
      const falla = { viejo: true, sinRed: !!error.sinRed, malEscrito: !!error.malEscrito };
      if (guardado && guardado.datos) return { ...guardado, ...falla };
      return { datos: null, momento: null, ...falla };
    }
  }

  // Un número al azar que no se repite: "0f3c9a52-..."
  function idNuevo() {
    if (crypto.randomUUID) return crypto.randomUUID();
    // Para celulares viejos que no lo tienen
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    const h = [...b].map((n) => n.toString(16).padStart(2, "0")).join("");
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join("-");
  }

  /* ========== 3. FECHAS Y NÚMEROS ========== */

  const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

  const dos = (n) => String(n).padStart(2, "0");
  const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  // Fecha con la hora de Ecuador, aunque el celular esté puesto en otro país.
  // Ecuador está siempre 300 minutos detrás de la hora universal.
  function enEcuador(ms) {
    const d = new Date(ms);
    return new Date(d.getTime() + (d.getTimezoneOffset() - 300) * 60000);
  }
  const ahora = () => enEcuador(Date.now());

  // Se arman a mano. Nunca con toISOString(): de noche daría la fecha de mañana.
  const textoFecha = (d) => d.getFullYear() + "-" + dos(d.getMonth() + 1) + "-" + dos(d.getDate());
  const textoHora = (d) => dos(d.getHours()) + ":" + dos(d.getMinutes());
  const textoFechaHora = (d) => textoFecha(d) + "T" + textoHora(d);
  const hoy = () => textoFecha(ahora());

  // "2026-12-24" se parte a mano: new Date("2026-12-24") la leería en otra zona horaria
  function partirFecha(texto) {
    const [a, m, d] = String(texto).split("-").map(Number);
    return new Date(a, m - 1, d);
  }
  function sumarDias(fecha, n) {
    const d = partirFecha(fecha);
    d.setDate(d.getDate() + n);
    return textoFecha(d);
  }
  function nombreDia(fecha) {
    if (fecha === hoy()) return "Hoy";
    if (fecha === sumarDias(hoy(), 1)) return "Mañana";
    if (fecha === sumarDias(hoy(), -1)) return "Ayer";
    return mayuscula(DIAS[partirFecha(fecha).getDay()]);
  }
  function fechaLarga(d) {
    return mayuscula(DIAS[d.getDay()]) + " " + d.getDate() + " de " + MESES[d.getMonth()] + " de " + d.getFullYear();
  }
  const fechaCorta = (fecha) => partirFecha(fecha).getDate() + " de " + MESES[partirFecha(fecha).getMonth()];

  // "hace 3 horas". Recibe la fecha tal como llega de la base de datos.
  function haceCuanto(fecha) {
    const minutos = Math.floor((Date.now() - new Date(fecha).getTime()) / 60000);
    if (!(minutos >= 2)) return "hace un momento";
    if (minutos < 60) return "hace " + minutos + " min";
    const horas = Math.floor(minutos / 60);
    if (horas < 24) return "hace " + horas + " h";
    const dias = Math.floor(horas / 24);
    return dias === 1 ? "hace 1 día" : "hace " + dias + " días";
  }

  // Es lo mismo que toLocaleString("es-EC"), pero cada formato se prepara una sola vez:
  // los gráficos escriben cientos de números y en un celular sencillo se notaba la demora.
  const formatos = new Map();
  function conComa(valor, minimo, maximo) {
    const clave = minimo + "-" + maximo;
    if (!formatos.has(clave)) formatos.set(clave, new Intl.NumberFormat("es-EC", { minimumFractionDigits: minimo, maximumFractionDigits: maximo }));
    return formatos.get(clave).format(valor);
  }
  // 2.3 → "2,3"
  const numero = (valor, decimales) => conComa(valor, decimales || 0, decimales || 0);
  // \u00a0 es un espacio que no deja separar el número de su unidad en dos renglones
  const metros = (v) => numero(v, 1) + "\u00a0m";
  const milimetros = (v) => conComa(v, 0, v < 10 ? 1 : 0) + "\u00a0mm";
  const grados = (v, dec) => numero(v, dec || 0) + "\u00a0°C";

  // Cuántos metros mide una línea de puntos [lat, lon]
  function largoDe(linea) {
    let total = 0;
    for (let i = 1; i < linea.length; i++) {
      const [lat, lon] = linea[i - 1], [lat2, lon2] = linea[i];
      total += Math.hypot((lat2 - lat) * 110574, (lon2 - lon) * 111320 * Math.cos(lat * Math.PI / 180));
    }
    return total;
  }
  // "240 metros" o "1,3 km"
  function largoEnPalabras(linea) {
    const m = largoDe(linea);
    return m < 950 ? numero(m < 50 ? m : Math.round(m / 10) * 10) + " metros" : numero(m / 1000, 1) + "\u00a0km";
  }

  /* ========== 4. HABLAR CON SUPABASE ========== */

  // Protección: si alguien pega por error la clave SECRETA en config.js,
  // la página no la usa y avisa.
  function esClaveSecreta(clave) {
    if (/^sb_secret_/.test(clave)) return true;
    try { return JSON.parse(atob(clave.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "service_role"; } catch { return false; }
  }
  const clave = String(C.SUPABASE_CLAVE || "").trim();
  const direccion = String(C.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const claveSecreta = esClaveSecreta(clave);
  // Sin Supabase configurado, la página funciona en modo de demostración
  const conSupabase = /^https:\/\/./.test(direccion) && !!clave && !claveSecreta;

  // token es la sesión de un moderador. Los vecinos no lo tienen.
  function supabase(ruta, opciones, token, espera) {
    const cabeceras = { apikey: clave, ...(opciones && opciones.headers) };
    if (token) cabeceras.Authorization = "Bearer " + token;
    // Solo las claves antiguas (empiezan con eyJ) van también en Authorization
    else if (clave.startsWith("eyJ")) cabeceras.Authorization = "Bearer " + clave;
    return pedir(direccion + ruta, { ...opciones, headers: cabeceras }, espera);
  }
  // Arma un pedido que lleva datos. "return=minimal" pide que no devuelva nada.
  // Para las fotos y la sesión se pasa null, porque esos servicios no usan "Prefer".
  const conDatos = (metodo, datos, prefiere = "return=minimal") => ({
    method: metodo,
    headers: { "Content-Type": "application/json", ...(prefiere && { Prefer: prefiere }) },
    body: JSON.stringify(datos)
  });

  const nombreMini = (foto) => foto.replace(/\.jpg$/, "-mini.jpg");
  // Dirección pública de una foto. Si el nombre no es de los nuestros, no se usa.
  const urlFoto = (nombre) => (/^[a-z0-9-]{8,64}\.jpg$/.test(nombre || "")
    ? direccion + "/storage/v1/object/public/fotos/" + nombre : null);

  /* ========== 5. EL MAPA Y LA UBICACIÓN ========== */

  // Leaflet dibuja el mapa. Si su sitio no responde, se usa la copia que está en la carpeta leaflet/.
  // La huella ("integrity") comprueba que nadie haya cambiado el archivo.
  const LEAFLET = ["https://unpkg.com/leaflet@1.9.4/dist/", "leaflet/"];
  async function ponerArchivo(etiqueta, nombre, huella) {
    for (const sitio of LEAFLET) {
      const el = crear(etiqueta, etiqueta === "link"
        ? { rel: "stylesheet", href: sitio + nombre, integrity: huella, crossorigin: "" }
        : { src: sitio + nombre, integrity: huella, crossorigin: "" });
      const llego = await new Promise((listo) => {
        el.addEventListener("load", () => listo(true));
        el.addEventListener("error", () => listo(false));
        document.head.append(el);
      });
      if (llego) return;
      el.remove();
    }
    throw new Error("Sin mapa");
  }
  const cargarLeaflet = () => Promise.all([
    ponerArchivo("link", "leaflet.css", "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="),
    window.L || ponerArchivo("script", "leaflet.js", "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=")
  ]);

  // Un mapa de Puerto López con las calles de OpenStreetMap
  function nuevoMapa(lienzo) {
    const L = window.L, z = C.ZONA;
    const conMovimiento = !matchMedia("(prefers-reduced-motion: reduce)").matches;     // lo pide quien se marea
    lienzo.replaceChildren();
    const mapa = L.map(lienzo, {
      center: [C.CENTRO.lat, C.CENTRO.lon], zoom: C.ZOOM, minZoom: 11, maxZoom: 18,
      maxBounds: L.latLngBounds([z.sur, z.oeste], [z.norte, z.este]).pad(0.25),
      scrollWheelZoom: false, zoomControl: false,
      zoomAnimation: conMovimiento, fadeAnimation: conMovimiento, inertia: conMovimiento
    });
    L.control.zoom({ zoomInTitle: "Acercar", zoomOutTitle: "Alejar" }).addTo(mapa);
    mapa.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    // crossOrigin permite guardar los mosaicos sin llenar la memoria del celular
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, crossOrigin: "anonymous",
      attribution: '© colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(mapa);
    return mapa;
  }

  const enLaZona = (lat, lon) => lat >= C.ZONA.sur && lat <= C.ZONA.norte && lon >= C.ZONA.oeste && lon <= C.ZONA.este;
  // ¿Son dos puntos o más, todos en Puerto López?
  const lineaValida = (linea) => Array.isArray(linea) && linea.length > 1 &&
    linea.every((p) => Array.isArray(p) && esNumero(p[0]) && esNumero(p[1]) && enLaZona(p[0], p[1]));

  // Cómo se pinta cada cauce. El nombre de la izquierda es el que usa OpenStreetMap.
  const RIO = {
    river: { nombre: "Río", grosor: 5 },
    stream: { nombre: "Quebrada", grosor: 2.5 },
    canal: { nombre: "Canal", grosor: 3, rayas: "8 6" },
    drain: { nombre: "Canal de desagüe", grosor: 2.5, rayas: "5 6" }
  };
  // Y así se llaman los que dibujan los moderadores en el panel
  const TIPO_DE_CAUCE = { "Río": "river", Quebrada: "stream", Canal: "canal" };

  // Ríos y quebradas de OpenStreetMap. Están copiados en rios.json, y no se piden a su servidor en cada
  // visita: es un servicio gratuito, y con unas pocas personas a la vez deja de responder.
  const traerRios = () => pedir("rios.json", { cache: "no-cache" });

  // Pide la ubicación al celular. Llama a "listo" con ella, o a "fallo" con el motivo.
  function pedirUbicacion(boton, listo, fallo) {
    if (!navigator.geolocation) { fallo("Tu celular no puede dar la ubicación."); return; }
    boton.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (p) => { boton.disabled = false; listo(p.coords.latitude, p.coords.longitude); },
      (e) => { boton.disabled = false; fallo(e.code === 1 ? "No diste permiso para usar tu ubicación." : "No pudimos encontrar tu ubicación."); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  }

  return {
    $, crear, dibujo, icono, bola, botonLlamar, enlaceSeguro, enlaceWhatsApp, soloNumeros, esNumero, decir, avisar, preguntar,
    GRAVEDAD, VOTOS_PARA_OCULTAR,
    caja, pedir, traer, idNuevo,
    MESES, dos, mayuscula, enEcuador, ahora, textoFecha, textoHora, textoFechaHora, hoy,
    sumarDias, nombreDia, fechaLarga, fechaCorta, haceCuanto,
    numero, metros, milimetros, grados, largoDe, largoEnPalabras,
    conSupabase, claveSecreta, supabase, conDatos, nombreMini, urlFoto,
    cargarLeaflet, nuevoMapa, enLaZona, lineaValida, RIO, TIPO_DE_CAUCE, traerRios, pedirUbicacion
  };
})();
