/*
  DIBUJAR CANALES Y QUEBRADAS (vista "Canales" del panel, moderar.html)

  OpenStreetMap no tiene todos los canales ni las quebradas del pueblo. Aquí un moderador dibuja
  el que falta: toca el mapa por donde pasa el agua, dice qué es y lo publica. Lo ven todos.
  En la página pública nadie puede dibujar, y la base de datos tampoco lo permite (supabase.sql).

  js/moderar.js lo maneja así:
    Canales.iniciar(guardar, motivo)   qué hacer al publicar, y cómo explicar un error
    Canales.mostrar()                  se abrió la vista: prepara el mapa la primera vez
    Canales.pintar(lista)              los que están publicados, para verlos en el mapa
    Canales.enfocar(canal)             lleva el mapa hasta uno
*/
window.Canales = (function () {
  "use strict";

  const {
    $, crear, decir, preguntar, caja, idNuevo, largoDe, largoEnPalabras,
    cargarLeaflet, nuevoMapa, enLaZona, lineaValida, RIO, TIPO_DE_CAUCE, traerRios, pedirUbicacion
  } = window.Ayudas;

  const MAXIMO_PUNTOS = 100;          // lo mismo que acepta la base (supabase.sql)
  const LARGO_MINIMO = 15;            // metros
  const CERCA = 16;                   // desde aquí se distinguen las calles
  const formulario = $("form-canal"), campos = formulario.elements;

  let mapa = null, abriendo = false, guardar = null, motivo = null;
  let capaRios = null, capaPublicados = null, trazo = null, idCanal = null;
  let publicados = [];

  // Lo que quedó a medio dibujar no se pierde al cerrar la página
  let puntos = caja.leer("canal_a_medias");
  if (!Array.isArray(puntos) || (puntos.length && !lineaValida([...puntos, ...puntos]))) puntos = [];

  /* ========== 1. EL MAPA ========== */

  async function mostrar() {
    if (mapa || abriendo) return;
    const lienzo = $("mapa-canal");
    abriendo = true;
    lienzo.replaceChildren(crear("p", { class: "mapa-aviso" }, "Cargando el mapa…"));
    try { await cargarLeaflet(); } catch {
      lienzo.replaceChildren(crear("div", { class: "mapa-aviso", role: "status" },
        "No pudimos cargar el mapa. Revisa tu señal.",
        crear("button", { type: "button", class: "boton", onclick: mostrar }, "Intentar otra vez")));
      return;
    } finally { abriendo = false; }

    const L = window.L;
    mapa = nuevoMapa(lienzo);
    mapa.setZoom(CERCA, { animate: false });
    mapa.doubleClickZoom.disable();                          // dos toques rápidos son dos puntos, no un acercamiento
    capaRios = L.layerGroup().addTo(mapa);
    capaPublicados = L.layerGroup().addTo(mapa);
    mapa.on("click", (e) => ponerPunto(e.latlng.lat, e.latlng.lng));
    // Con el teclado: las flechas mueven el mapa y Enter pone un punto en el centro
    lienzo.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.target !== lienzo) return;
      e.preventDefault();
      ponerPunto(mapa.getCenter().lat, mapa.getCenter().lng);
    });
    new ResizeObserver(() => mapa.invalidateSize({ animate: false })).observe(lienzo);
    if (lineaValida(puntos)) encuadrar(puntos);
    pintarPublicados();
    pintarTrazo();
    // Los que ya están en OpenStreetMap, para no dibujarlos dos veces
    const rios = await traerRios().catch(() => null);
    $("canal-sin-rios").hidden = !!rios;
    for (const t of (rios && rios.tramos) || []) if (RIO[t.tipo]) linea(t.puntos, RIO[t.tipo]).addTo(capaRios);
  }

  // Ninguna línea responde al dedo: cada toque en el mapa es un punto nuevo
  const linea = (lugares, tipo) => window.L.polyline(lugares, { color: "#1f8fd6", weight: tipo.grosor, dashArray: tipo.rayas, interactive: false });
  const encuadrar = (lugares) => mapa.fitBounds(window.L.latLngBounds(lugares).pad(.3), { maxZoom: 17, animate: false });

  function pintar(lista) {
    publicados = lista;
    if (mapa) pintarPublicados();
  }
  function pintarPublicados() {
    capaPublicados.clearLayers();
    for (const c of publicados) {
      if (TIPO_DE_CAUCE[c.tipo] && lineaValida(c.puntos)) linea(c.puntos, RIO[TIPO_DE_CAUCE[c.tipo]]).addTo(capaPublicados).getElement()?.classList.add("cauce-dibujado");
    }
  }

  // Lleva el mapa hasta un canal de la lista y lo resalta unos segundos
  let resaltado = null;
  function enfocar(c) {
    $("form-canal").scrollIntoView({ block: "start" });
    if (!mapa || !lineaValida(c.puntos)) return;
    encuadrar(c.puntos);
    if (resaltado) resaltado.remove();
    const este = resaltado = window.L.polyline(c.puntos, { color: "#f2a516", weight: 14, opacity: .6, interactive: false, className: "cauce-resaltado" }).addTo(mapa);
    setTimeout(() => este.remove(), 5000);
  }

  /* ========== 2. DIBUJAR ========== */

  const avisar = (texto) => decir("mensaje-canal", texto ? "mal" : "", texto);

  function ponerPunto(lat, lon) {
    if (!enLaZona(lat, lon)) { avisar("Ese punto está fuera de la zona de Puerto López."); return; }
    if (puntos.length >= MAXIMO_PUNTOS) { avisar("Ya son muchos puntos. Publica este dibujo y sigue con otro."); return; }
    const nuevo = [+lat.toFixed(5), +lon.toFixed(5)], ultimo = puntos[puntos.length - 1];
    if (ultimo && largoDe([ultimo, nuevo]) < 2) return;      // tocó dos veces lo mismo
    avisar();
    puntos.push(nuevo);
    pintarTrazo();
    if (!mapa) return;                                       // si llegó al borde, el mapa se corre para seguir
    const { x, y } = mapa.getSize();
    mapa.panInside(nuevo, { paddingTopLeft: [x * .2, y * .2], paddingBottomRight: [x * .2, Math.min(100, y * .35)] });
  }

  function borrarPuntos(cuantos) {
    puntos.splice(-cuantos);
    avisar();
    pintarTrazo();
  }

  // Lo que falta para poder publicar, o null
  function loQueFalta() {
    if (puntos.length < 2) return "Toca el mapa por donde pasa el agua: al menos dos puntos.";
    if (largoDe(puntos) < LARGO_MINIMO) return "El dibujo es muy corto. Sigue hasta donde termina.";
    if (!campos.tipo.value) return "Elige qué es.";
    if (nombreEscrito().length === 1) return "Escribe el nombre completo, o déjalo vacío.";
    return null;
  }
  const nombreEscrito = () => campos.nombre.value.trim().replace(/\s+/g, " ");

  function pintarTrazo() {
    caja.guardar("canal_a_medias", puntos);
    $("canal-texto").textContent = !puntos.length ? "Toca el mapa donde empieza."
      : puntos.length === 1 ? "Ahora toca por donde sigue, punto por punto."
      : "Van " + largoEnPalabras(puntos) + ". Sigue tocando hasta donde termina.";
    $("canal-botones").hidden = !puntos.length;
    if (!mapa) return;
    const L = window.L, ultimo = puntos.length - 1;
    if (trazo) trazo.remove();
    trazo = L.featureGroup([
      L.polyline(puntos, { color: "#fff", weight: 11, interactive: false }),
      L.polyline(puntos, { color: "#ff6b4a", weight: 6, interactive: false }),
      ...puntos.map((p, i) => L.circleMarker(p, {
        radius: i === ultimo ? 10 : 6, color: i === ultimo ? "#fff" : "#ff6b4a", weight: 3,
        fillColor: i === ultimo ? "#ff6b4a" : "#fff", fillOpacity: 1, interactive: false, className: "trazo-punto"
      }))
    ]).addTo(mapa);
  }

  /* ========== 3. PUBLICAR ========== */

  async function publicar(evento) {
    evento.preventDefault();
    const falta = loQueFalta();
    if (falta) { avisar(falta); return; }
    // El número es el mismo aunque se intente varias veces: así no se duplica
    idCanal = idCanal || idNuevo();
    const cauce = { id: idCanal, tipo: campos.tipo.value, nombre: nombreEscrito() || null, puntos: [...puntos] };
    const boton = $("publicar-canal");
    boton.disabled = true;
    decir("mensaje-canal", "espera", "Publicando…");
    try {
      await guardar(cauce);
      puntos = [];
      idCanal = null;
      formulario.reset();
      pintarTrazo();
      decir("mensaje-canal", "bien", "Publicado. Ya lo ve todo el pueblo.");
    } catch (e) {
      if (!e.sinSesion) avisar(motivo(e) + " El dibujo no se borró.");
    } finally {
      boton.disabled = false;
    }
  }

  function iniciar(alGuardar, porQueFallo) {
    guardar = alGuardar;
    motivo = porQueFallo;
    pintarTrazo();
    formulario.addEventListener("submit", publicar);
    formulario.addEventListener("input", () => { if ($("mensaje-canal").dataset.tipo === "mal") avisar(); });
    $("canal-borrar-ultimo").addEventListener("click", () => borrarPuntos(1));
    $("canal-borrar-todo").addEventListener("click", (e) => preguntar(e.currentTarget, "¿Todo? Toca otra vez", () => borrarPuntos(puntos.length)));
    // Sirve para ir caminando junto al canal y marcarlo de a poco
    $("canal-ubicacion").addEventListener("click", (e) => pedirUbicacion(e.currentTarget, (lat, lon) => {
      if (mapa && enLaZona(lat, lon)) mapa.setView([lat, lon], Math.max(mapa.getZoom(), CERCA + 1), { animate: false });
      ponerPunto(lat, lon);
    }, (porque) => avisar(porque + " Toca el mapa.")));
  }

  return { iniciar, mostrar, pintar, enfocar };
})();
