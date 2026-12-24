/*
  PÁGINA PÚBLICA DE "PUERTO LÓPEZ AL DÍA"

  Índice:
   1. Datos manuales (datos.json)
   2. Portada: niveles, hora de actualización y el mar en movimiento
   3. Gráfico de 72 horas
   4. El mar
   5. El clima
   6. Mapa y ríos
   7. Dónde se guardan los reportes (Supabase o este celular)
   8. Reportes: lista, mapa y votos
   9. Reportar una calle, paso a paso
  10. Dibujar un canal que falta en el mapa
  11. Fotos
  12. Reportes que esperan señal
  13. Emergencia
  14. Servicios y turismo
  15. Directorio
  16. Compartir por WhatsApp
  17. Alertas en este celular
  18. Arranque

  Las funciones cortas que se repiten (crear, pedir, fechas...) están en js/ayudas.js,
  la regla de niveles en js/niveles.js, el mar de la portada en js/escena.js y los
  dibujos de la ola y los baldes en js/figuras.js.

  REGLA DE SEGURIDAD: todo texto que venga de vecinos, de datos.json o de una
  API se pone con crear() o con textContent. Nunca uses innerHTML con esos datos.
*/
(function () {
  "use strict";

  // Si el enlace del correo de un moderador cayó en esta página, se lo manda al panel
  if (/[#&](access_token|error_code)=/.test(location.hash)) { location.replace("moderar.html" + location.hash); return; }

  const C = window.CONFIG || {};
  const N = window.Niveles;

  // Todo lo que la página sabe en este momento
  const estado = {
    manual: null,        // datos.json
    clima: null,         // { datos, momento, viejo }
    mar: null,
    marExtra: null,      // temperatura y marea: opcional
    emergencia: null,    // fila de Supabase; si no hay, manda datos.json
    alertaTocada: null,  // la emergencia que decía una alerta, mientras no llegan los datos nuevos
    reportes: [],
    hayReportes: null,   // true: se cargaron; false: no se pudo; null: todavía no se sabe
    negocios: [],
    faltanNegocios: "",  // qué decir si no se pudieron cargar los de Supabase
    tramos: null,        // ríos y quebradas de OpenStreetMap
    cauces: [],          // canales que dibujaron los vecinos y aprobó un moderador
    faltanCauces: false  // true: no se pudieron cargar
  };

  // Funciones pequeñas que se comparten con el panel: están en js/ayudas.js
  const {
    $, crear, dibujo, icono, bola, botonLlamar, enlaceSeguro, enlaceWhatsApp, soloNumeros, esNumero, decir, avisar, preguntar,
    caja, pedir, traer, idNuevo, GRAVEDAD, VOTOS_PARA_OCULTAR,
    MESES, dos, mayuscula, enEcuador, ahora, textoFecha, textoHora, textoFechaHora, hoy,
    sumarDias, nombreDia, fechaLarga, fechaCorta, haceCuanto, numero, metros, milimetros, grados, largoDe, largoEnPalabras,
    conSupabase, claveSecreta, supabase, conDatos, nombreMini, urlFoto
  } = window.Ayudas;

  const tresDias = () => [0, 1, 2].map((n) => sumarDias(hoy(), n));

  function textoNivel(nivel) {
    return crear("span", { class: "nivel", "data-nivel": nivel },
      crear("span", { class: "punto" }), N.NOMBRE[nivel] || "Sin datos");
  }

  /* ========== 1. DATOS MANUALES (datos.json) ========== */

  async function cargarManual() {
    const r = await traer("manual", () => pedir("datos.json", { cache: "no-cache" }));
    estado.manual = r;
    const aviso = $("manual-aviso"), malos = malEscritos();
    aviso.hidden = !(r.malEscrito || !r.datos || malos.length);
    aviso.textContent = r.malEscrito
      ? "El archivo datos.json tiene un error de escritura." + (r.datos ? " Se muestran los últimos datos buenos." : "")
      : !r.datos ? "No pudimos cargar los servicios. Revisa tu señal."
      : "En datos.json hay algo mal escrito: " + malos.join(", ") + ". Por eso puede faltar información.";
    pintarTodo();
  }
  const manual = () => (estado.manual && estado.manual.datos) || {};
  const listaManual = (nombre) => (Array.isArray(manual()[nombre]) ? manual()[nombre] : []);
  const umbrales = () => N.completar(manual().umbrales);

  // Lo que tiene mal la fecha, la hora o el lugar no se puede mostrar bien. Se avisa cuál es
  // ("corte 2" es el segundo de la lista), para que quien lo escribió lo corrija.
  function malEscritos() {
    if (!estado.manual.datos) return [];
    const malos = [], fecha = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
    const revisar = (nombre, lista, sirve) => (Array.isArray(lista) ? lista : []).forEach((dato, i) => { if (!dato || !sirve(dato)) malos.push(nombre + " " + (i + 1)); });
    revisar("corte", manual().cortes, (c) => ["luz", "agua"].includes(c.servicio) && fecha.test(c.fecha) && arreglarHora(c.desde) && arreglarHora(c.hasta));
    revisar("farmacia", manual().farmacias_turno, (f) => f.nombre && fecha.test(f.desde) && fecha.test(f.hasta));
    revisar("albergue", (manual().emergencia || {}).albergues, (a) => a.nombre && tieneLugar(a));
    if (N.umbralesMalos(manual().umbrales)) malos.push("umbrales");
    return malos;
  }

  /* ========== 2. PORTADA ========== */

  const URL_MAR_EXTRA = "https://marine-api.open-meteo.com/v1/marine" +
    "?latitude=" + C.PUNTO_MAR.lat + "&longitude=" + C.PUNTO_MAR.lon +
    "&hourly=sea_level_height_msl,sea_surface_temperature&timezone=America%2FGuayaquil&forecast_days=4";

  async function cargarTiempo() {
    // Mientras llegan los datos nuevos se muestran los guardados
    for (const clave of ["clima", "mar", "marExtra"]) {
      const guardado = caja.leer(clave);
      if (!estado[clave] && guardado && guardado.datos) estado[clave] = { ...guardado, viejo: true, buscando: true };
    }
    pintarTiempo();
    await Promise.all([
      traer("clima", () => pedir(N.urlClima(C.CENTRO))).then((r) => { estado.clima = r; pintarTiempo(); }),
      traer("mar", () => pedir(N.urlMar(C.PUNTO_MAR))).then((r) => { estado.mar = r; pintarTiempo(); }),
      // Esta es opcional: si falla, la página sigue igual, sin esas dos fichas
      traer("marExtra", () => pedir(URL_MAR_EXTRA)).then((r) => { estado.marExtra = r; pintarTiempo(); })
    ]);
  }

  // La hora con la que se comparan los datos. Si son nuevos, la que trae
  // Open-Meteo; si son guardados, la del celular, porque ya pasó un rato.
  function horaActual(parte) {
    const actual = parte && parte.datos && parte.datos.current;
    return parte && !parte.viejo && actual && actual.time ? actual.time : textoFechaHora(ahora());
  }

  const nivelMar = () => (estado.mar && estado.mar.datos
    ? N.mar(estado.mar.datos, umbrales(), horaActual(estado.mar)) : { maxOla: null, nivel: 0 });
  const nivelLluvia = () => (estado.clima && estado.clima.datos
    ? N.lluvia(estado.clima.datos, umbrales(), horaActual(estado.clima)) : { pasada: null, proxima: null, nivel: 0 });

  function pintarIndicador(id, nivel, dato) {
    const el = $(id);
    el.dataset.nivel = nivel;
    el.querySelector(".indicador-texto").textContent = N.NOMBRE[nivel] || "Sin datos";
    el.querySelector(".indicador-dato").textContent = dato;
  }

  // "de las 07:10", "de ayer a las 07:10" o "del 20 de diciembre a las 07:10"
  function cuandoFue(ms) {
    const dia = textoFecha(enEcuador(ms)), hora = textoHora(enEcuador(ms));
    if (dia === hoy()) return "de las " + hora;
    return (dia === sumarDias(hoy(), -1) ? "de ayer" : "del " + fechaCorta(dia)) + " a las " + hora;
  }

  function pintarCabecera() {
    $("fecha-hoy").textContent = fechaLarga(ahora());
    const partes = [estado.clima, estado.mar];
    const cargando = partes.some((p) => !p);
    const m = nivelMar(), l = nivelLluvia();

    if (estado.mar || !cargando) {
      pintarIndicador("indicador-mar", m.nivel, m.maxOla === null ? "No se pudo cargar" : "Olas hasta " + metros(m.maxOla));
    }
    if (estado.clima || !cargando) {
      const masAlta = Math.max(l.pasada || 0, l.proxima || 0);
      pintarIndicador("indicador-lluvia", l.nivel,
        l.pasada === null && l.proxima === null ? "No se pudo cargar" : milimetros(masAlta) + " en 24 h");
    }

    const texto = $("estado-datos");
    texto.classList.toggle("al-dia", partes.every((p) => p && p.datos && !p.viejo));
    const conDatos = partes.filter((p) => p && p.datos);
    if (cargando && !conDatos.length) { texto.textContent = "Buscando los datos de hoy…"; return; }
    if (!conDatos.length) { texto.textContent = "No pudimos cargar el mar ni el clima. Revisa tu señal."; return; }

    const momento = Math.min(...conDatos.map((p) => p.momento));
    const hora = textoHora(enEcuador(momento)), cuando = cuandoFue(momento);
    if (conDatos.some((p) => p.buscando)) texto.textContent = "buscando datos nuevos. Por ahora, datos " + cuando;
    else if (conDatos.some((p) => p.viejo && p.sinRed)) texto.textContent = "sin conexión, datos " + cuando;
    else if (conDatos.some((p) => p.viejo)) texto.textContent = "no se pudo actualizar, datos " + cuando;
    else if (cargando) texto.textContent = "Buscando los datos de hoy…";     // llegó una mitad y la otra viene en camino
    else if (conDatos.length < partes.length) texto.textContent = "Falta una parte de los datos. Lo demás es de hoy a las " + hora;
    else texto.textContent = "Actualizado hoy a las " + hora;
  }

  // Le pasa a js/escena.js la hora, las olas y el cielo de verdad. Lo que no se sabe va en null.
  function pintarEscena() {
    const fresco = (parte) => (parte && !parte.viejo && parte.datos && parte.datos.current) || {};
    const m = fresco(estado.mar), c = fresco(estado.clima);
    const olas = estado.mar && estado.mar.datos && estado.mar.datos.hourly;
    // Con datos guardados se usa la ola que estaba prevista para esta hora
    const guardada = olas ? (olas.wave_height || [])[N.indiceAhora(olas.time, textoFechaHora(ahora()))] : null;
    const altura = esNumero(m.wave_height) ? m.wave_height : esNumero(guardada) ? guardada : null;
    const o = (v) => (esNumero(v) ? v : null);
    window.Escena.mostrar({ ms: Date.now(), ola: altura, periodo: o(m.wave_period), direccion: o(m.wave_direction), codigo: cieloAhora(c).codigo, peligro: nivelMar().nivel === 3 });
    const leyenda = $("escena-leyenda");
    leyenda.hidden = !esNumero(m.wave_height);
    if (!leyenda.hidden) leyenda.replaceChildren("Así están las olas ahora: " + metros(N.redondearOla(m.wave_height)),
      crear("span", null, esNumero(m.wave_period) ? ", una cada " + numero(m.wave_period) + " segundos" : ""));
  }

  /* ========== 3. GRÁFICO DE 72 HORAS ========== */

  // Las 72 horas de los tres días: "2026-12-24T00:00", "2026-12-24T01:00"...
  function horasDelGrafico() {
    return tresDias().flatMap((dia) => Array.from({ length: 24 }, (_, h) => dia + "T" + dos(h) + ":00"));
  }

  /*
    Dibuja las barras. Recibe:
      caja      el <figure> donde va
      titulo, ayuda
      puntos    72 elementos { hora, valor, nivel, texto, fila }
      peligro   { valor, texto } para la línea punteada
      ahora     hora actual, "2026-12-24T07:10"
      columnas  títulos de la tabla
      alElegir  lo que se hace al tocar una barra: recibe el punto y el nombre de la hora
  */
  function dibujarGrafico(g) {
    const valores = g.puntos.map((p) => p.valor).filter(esNumero);
    g.caja.hidden = valores.length === 0;
    if (!valores.length) return;

    // Se deja aire arriba para que la línea de peligro siempre se vea
    const tope = Math.max(g.peligro.valor * 1.3, Math.max(...valores) * 1.08);
    const actual = N.indiceAhora(g.puntos.map((p) => p.hora), g.ahora);
    const nombreHora = (hora) => nombreDia(hora.slice(0, 10)) + " " + hora.slice(11);

    const barras = g.puntos.map((p, i) => {
      const barra = crear("span", { class: "barra" + (i < actual ? " barra-pasada" : ""), "data-nivel": p.nivel });
      barra.style.height = (esNumero(p.valor) ? (p.valor / tope) * 100 : 0) + "%";
      return barra;
    });

    const lineaPeligro = crear("div", { class: "linea-peligro" }, crear("span", null, "Peligro: " + g.peligro.texto));
    lineaPeligro.style.bottom = (g.peligro.valor / tope) * 100 + "%";
    const lineaAhora = crear("div", { class: "linea-ahora" }, crear("span", null, "Ahora"));
    lineaAhora.style.left = ((actual + 0.5) / g.puntos.length) * 100 + "%";

    // Renglón que dice el valor de la barra elegida
    const lectura = crear("p", { class: "grafico-lectura", "aria-live": "polite" });
    let elegida = -1;
    function elegir(i) {
      if (i === elegida) return;
      if (barras[elegida]) barras[elegida].classList.remove("barra-elegida");
      elegida = i;
      const p = g.puntos[i];
      barras[i].classList.add("barra-elegida");
      lectura.replaceChildren(
        crear("span", null, (i === actual ? "Ahora" : nombreHora(p.hora)) + ": " + (esNumero(p.valor) ? p.texto : "sin datos")),
        textoNivel(p.nivel));
      g.alElegir(p, i === actual ? "Ahora" : nombreHora(p.hora));
    }

    const area = crear("div", {
      class: "grafico-area", tabindex: "0", role: "group",
      "aria-label": g.titulo + ". Usa las flechas para ver cada hora."
    }, crear("div", { class: "barras" }, barras), lineaPeligro, actual >= 0 && lineaAhora);

    // Con el dedo o el ratón se elige la barra más cercana
    const segunDedo = (e) => {
      const r = area.getBoundingClientRect();
      elegir(Math.min(g.puntos.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * g.puntos.length))));
    };
    area.addEventListener("pointerdown", segunDedo);
    area.addEventListener("pointermove", segunDedo);
    area.addEventListener("keydown", (e) => {
      const paso = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!paso) return;
      e.preventDefault();
      elegir(Math.min(g.puntos.length - 1, Math.max(0, elegida + paso)));
    });

    // La misma información en una tabla, para quien usa lector de pantalla
    const tabla = crear("details", { class: "desplegable" }, crear("summary", null, "Ver las horas en una tabla"));
    tabla.addEventListener("toggle", () => {
      if (tabla.children.length > 1) return;
      tabla.append(crear("div", { class: "tabla-caja", tabindex: "0", role: "region", "aria-label": g.titulo },
        crear("table", { class: "tabla" },
          crear("thead", null, crear("tr", null, g.columnas.map((c) => crear("th", { scope: "col" }, c)))),
          crear("tbody", null, g.puntos.map((p) => crear("tr", null,
            crear("th", { scope: "row" }, nombreHora(p.hora)),
            p.fila.map((celda) => crear("td", null, celda)),
            crear("td", null, N.NOMBRE[p.nivel] || "Sin datos")))))));
    });

    g.caja.replaceChildren(
      crear("figcaption", null, crear("p", { class: "grafico-titulo" }, g.titulo), crear("p", { class: "grafico-ayuda" }, g.ayuda)),
      lectura, area,
      crear("div", { class: "grafico-dias", "aria-hidden": "true" }, tresDias().map((d) => crear("span", null, nombreDia(d)))),
      tabla);
    elegir(Math.max(0, actual));
  }

  function ficha(titulo, dato, detalles, nivel) {
    return crear("article", { class: "ficha", "data-nivel": nivel },
      crear("p", { class: "ficha-titulo" }, titulo),
      crear("p", { class: "ficha-dato" }, dato),
      (detalles || []).filter(Boolean).map((d) => (typeof d === "string" ? crear("p", { class: "ficha-detalle" }, d) : d)));
  }

  /* ========== 4. EL MAR ========== */

  // De dónde vienen las olas, en palabras. 225 grados → "del suroeste"
  function direccion(gradosDesdeNorte) {
    const nombres = ["del norte", "del noreste", "del este", "del sureste", "del sur", "del suroeste", "del oeste", "del noroeste"];
    return esNumero(gradosDesdeNorte) ? nombres[Math.round(gradosDesdeNorte / 45) % 8] : "";
  }

  // La marea alta y la baja son los picos de la curva del nivel del mar.
  // El pico real cae entre dos horas: se calcula y se redondea a 10 minutos.
  function mareas(horas, altura, desde) {
    const lista = [];
    for (let i = 1; i < altura.length - 1; i++) {
      const a = altura[i - 1], b = altura[i], c = altura[i + 1];
      if (![a, b, c].every(esNumero)) continue;
      const alta = b > a && b >= c, baja = b < a && b <= c;
      if (!alta && !baja) continue;
      const minutos = Math.round((i + (a - c) / (2 * (a - 2 * b + c))) * 6) * 10;
      const enElDia = minutos % 1440;
      const hora = sumarDias(horas[0].slice(0, 10), Math.floor(minutos / 1440)) +
        "T" + dos(Math.floor(enElDia / 60)) + ":" + dos(enElDia % 60);
      if (hora > desde) lista.push({ tipo: alta ? "alta" : "baja", hora });
    }
    return lista;
  }
  const textoMarea = (m) => nombreDia(m.hora.slice(0, 10)) + "\u00a0" + m.hora.slice(11);

  function fichaAguaDelMar() {
    const extra = estado.marExtra && estado.marExtra.datos && estado.marExtra.datos.hourly;
    if (!extra) return null;
    const i = N.indiceAhora(extra.time, textoFechaHora(ahora()));
    const temperatura = extra.sea_surface_temperature && extra.sea_surface_temperature[i];
    if (!esNumero(temperatura)) return null;
    const mes = ahora().getMonth();
    const normal = (C.MAR_NORMAL || [])[mes];
    let mensaje = null;
    if (esNumero(normal)) {
      const diferencia = temperatura - normal;
      if (diferencia >= C.MAR_CALIENTE_DESDE) mensaje = "Agua más caliente de lo normal: señal de El Niño";
      else if (diferencia <= -C.MAR_CALIENTE_DESDE) mensaje = "Agua más fría de lo normal";
      else mensaje = "Temperatura normal para este mes";
    }
    return ficha("Agua del mar", grados(temperatura, 1), [
      mensaje && crear("p", { class: "ficha-detalle ficha-fuerte" }, mensaje),
      esNumero(normal) && "Lo normal en " + MESES[mes] + ": " + grados(normal, 1)
    ]);
  }

  function fichaMarea() {
    const extra = estado.marExtra && estado.marExtra.datos && estado.marExtra.datos.hourly;
    if (!extra || !Array.isArray(extra.sea_level_height_msl)) return null;
    const lista = mareas(extra.time, extra.sea_level_height_msl, textoFechaHora(ahora()));
    const alta = lista.find((m) => m.tipo === "alta"), baja = lista.find((m) => m.tipo === "baja");
    if (!alta) return null;
    return ficha("Marea alta", textoMarea(alta), ["Hora aproximada", baja && "Marea baja: " + textoMarea(baja)]);
  }

  function pintarMar() {
    if (!estado.mar) return;
    const aviso = $("mar-aviso"), datos = estado.mar.datos;
    aviso.hidden = !!datos;
    aviso.textContent = "No pudimos cargar los datos del mar. Revisa tu señal y consulta el aviso del INOCAR.";
    if (!datos) {
      $("mar-fichas").replaceChildren(); $("mar-dias").replaceChildren(); $("grafico-olas").hidden = $("figura-ola").hidden = true;
      return;
    }

    const u = umbrales(), hora = horaActual(estado.mar), h = datos.hourly || {};
    const olaDe = new Map((h.time || []).map((t, i) => [t, (h.wave_height || [])[i]]));
    const { maxOla, nivel } = nivelMar();
    const nivelOla = (v) => N.nivel(v, u.ola_precaucion, u.ola_peligro);

    // Olas ahora: la lectura actual, o la hora guardada más cercana
    const actual = datos.current || {};
    const olaAhora = estado.mar.viejo ? olaDe.get(hora.slice(0, 13) + ":00") : actual.wave_height;
    const detalleOla = [direccion(actual.wave_direction), esNumero(actual.wave_period) && "una cada " + numero(actual.wave_period) + " segundos"];
    $("mar-fichas").replaceChildren(...[
      esNumero(olaAhora) && ficha("Olas ahora", metros(N.redondearOla(olaAhora)),
        estado.mar.viejo ? [] : [mayuscula(detalleOla.filter(Boolean).join(", "))]),
      maxOla !== null && ficha("Lo más alto en 24 horas", metros(maxOla), [textoNivel(nivel)], nivel),
      fichaAguaDelMar(),
      fichaMarea()
    ].filter(Boolean));

    const olas = [...olaDe.values()].filter(esNumero), tope = olas.length ? Math.max(...olas) : 0;
    $("figura-ola").hidden = !olas.length || !window.Figuras;
    dibujarGrafico({
      caja: $("grafico-olas"),
      titulo: "Altura de las olas, tres días",
      ayuda: "Pasa el dedo por las barras: la ola de arriba cambia con la hora.",
      ahora: hora,
      alElegir: (p, cuando) => window.Figuras && window.Figuras.mostrarOla($("figura-ola"), { cuando, altura: p.valor, periodo: actual.wave_period, peligro: u.ola_peligro, tope }),
      peligro: { valor: u.ola_peligro, texto: metros(u.ola_peligro) },
      columnas: ["Hora", "Olas", "Nivel"],
      puntos: horasDelGrafico().map((t) => {
        const crudo = olaDe.get(t);
        const v = esNumero(crudo) ? N.redondearOla(crudo) : null;
        return { hora: t, valor: v, nivel: nivelOla(v), texto: v === null ? "" : "olas de " + metros(v), fila: [v === null ? "Sin datos" : metros(v)] };
      })
    });

    // Tarjetas de día. De hoy solo cuentan las horas que faltan.
    $("mar-dias").replaceChildren(...tresDias().map((dia) => {
      const olas = [...olaDe].filter(([t, v]) => t.startsWith(dia) && t >= hora.slice(0, 13) && esNumero(v)).map(([, v]) => v);
      const maxima = olas.length ? N.redondearOla(Math.max(...olas)) : null;
      const n = nivelOla(maxima);
      return crear("article", { class: "dia", "data-nivel": n },
        crear("div", { class: "dia-cabeza" }, crear("span", { class: "dia-nombre" }, nombreDia(dia)), textoNivel(n)),
        maxima !== null && crear("p", null, "Olas hasta " + metros(maxima)),
        crear("p", { class: "dia-consejo" }, N.CONSEJO_MAR[n]));
    }));
  }

  /* ========== 5. EL CLIMA ========== */

  // Códigos de la Organización Meteorológica Mundial, en palabras de aquí
  const CIELO = {
    0: "Despejado", 1: "Casi despejado", 2: "Algo nublado", 3: "Nublado",
    45: "Neblina", 48: "Neblina espesa",
    51: "Garúa ligera", 53: "Garúa", 55: "Garúa fuerte", 56: "Garúa helada", 57: "Garúa helada fuerte",
    61: "Lluvia ligera", 63: "Lluvia", 65: "Lluvia fuerte", 66: "Lluvia helada", 67: "Lluvia helada fuerte",
    71: "Nevada ligera", 73: "Nevada", 75: "Nevada fuerte", 77: "Granizo fino",
    80: "Aguaceros ligeros", 81: "Aguaceros", 82: "Aguaceros muy fuertes", 85: "Nevada", 86: "Nevada fuerte",
    95: "Tormenta eléctrica", 96: "Tormenta con granizo", 99: "Tormenta fuerte con granizo"
  };

  /*
    El cielo de este momento. El pronóstico dice "garúa" en la mitad de las horas, aunque haya sol,
    porque mira una zona de varios kilómetros. Por eso también se mira cuánto sol llega al suelo:
      - Garúa ligera (51, 53): se muestra el cielo y se avisa que puede caer una garúa.
      - Garúa fuerte, lluvia o aguaceros ligeros (55, 61, 80): igual, pero solo si hay sol.
      - Lluvia más fuerte y tormentas: se muestran siempre.
    Devuelve { codigo, garua }. Esto no cambia los niveles: esos salen de los milímetros de 24 horas.
  */
  function cieloAhora(c) {
    if (!esNumero(c.weather_code)) return { codigo: null, garua: false };
    const nubes = esNumero(c.cloud_cover) ? c.cloud_cover : null;
    // De 0 a 1: cuánto sol llega, comparado con un día sin nubes y el sol a esa misma altura
    const alto = c.time ? Math.sin(window.Escena.astros(new Date(c.time + ":00-05:00").getTime()).sol.altura * Math.PI / 180) : 0;
    const sol = alto > 0.14 && esNumero(c.shortwave_radiation) ? c.shortwave_radiation / (1098 * alto * Math.exp(-0.057 / alto)) : null;

    const haySol = sol !== null ? sol >= 0.6 : nubes !== null && nubes < 60;
    const garua = [51, 53].includes(c.weather_code) || (haySol && [55, 61, 80].includes(c.weather_code));
    if (c.weather_code > 3 && !garua) return { codigo: c.weather_code, garua };
    const visto = sol !== null ? (sol >= 0.85 ? 1 : haySol ? 2 : 3) : nubes === null ? 3 : nubes < 20 ? 1 : haySol ? 2 : 3;
    return { codigo: garua ? visto : Math.min(c.weather_code, sol !== null ? visto : 3), garua };
  }

  function pintarClima() {
    if (!estado.clima) return;
    const aviso = $("clima-aviso"), datos = estado.clima.datos;
    aviso.hidden = !!datos;
    aviso.textContent = "No pudimos cargar el clima. Revisa tu señal.";
    if (!datos) {
      $("clima-fichas").replaceChildren(); $("clima-dias").replaceChildren();
      $("grafico-lluvia").hidden = $("figura-lluvia").hidden = $("suelo-cargado").hidden = true;
      return;
    }

    const u = umbrales(), hora = horaActual(estado.clima), h = datos.hourly || {}, d = datos.daily || {};
    const nivel24 = (v) => N.nivel(v, u.lluvia24h_precaucion, u.lluvia24h_peligro);
    const { pasada, proxima } = nivelLluvia();
    const actual = datos.current || {};
    const fichaLluvia = (titulo, v) => ficha(titulo, v === null ? "Sin datos" : milimetros(v), [textoNivel(nivel24(v))], nivel24(v));

    const cielo = cieloAhora(actual);
    const fichaAhora = !estado.clima.viejo && esNumero(actual.temperature_2m) &&
      ficha("Ahora", grados(actual.temperature_2m), [(CIELO[cielo.codigo] || "") + (cielo.garua ? ". Según el pronóstico, puede caer una garúa." : "")]);
    if (fichaAhora) fichaAhora.classList.add("ficha-ancha");

    $("clima-fichas").replaceChildren(...[
      fichaAhora,
      fichaLluvia("Lluvia de las últimas 24 horas", pasada),
      fichaLluvia("Lluvia de las próximas 24 horas", proxima)
    ].filter(Boolean));
    $("suelo-cargado").hidden = !(pasada !== null && pasada >= u.lluvia24h_precaucion);

    // Cada barra suma la lluvia de las 24 horas anteriores, porque así se mide el peligro
    const indiceDe = new Map((h.time || []).map((t, i) => [t, i]));
    const sumas = horasDelGrafico().map((t) => (indiceDe.has(t) ? N.lluvia24h(h.precipitation, indiceDe.get(t)) : null)).filter(esNumero);
    $("figura-lluvia").hidden = !sumas.length || !window.Figuras;
    dibujarGrafico({
      caja: $("grafico-lluvia"),
      titulo: "Lluvia acumulada en 24 horas, tres días",
      ayuda: "Cada barra suma lo que llovió en las 24 horas anteriores. Pasa el dedo por ellas: los baldes cambian.",
      ahora: hora,
      alElegir: (p, cuando) => window.Figuras && window.Figuras.mostrarBaldes($("figura-lluvia"), { cuando, mm: p.valor, tope: Math.max(0, ...sumas), precaucion: u.lluvia24h_precaucion, peligro: u.lluvia24h_peligro }),
      peligro: { valor: u.lluvia24h_peligro, texto: milimetros(u.lluvia24h_peligro) },
      columnas: ["Hora", "En esa hora", "En 24 horas", "Nivel"],
      puntos: horasDelGrafico().map((t) => {
        const i = indiceDe.get(t);
        const v = i === undefined ? null : N.lluvia24h(h.precipitation, i);
        const enLaHora = i === undefined ? null : h.precipitation[i];
        const textoHoraria = esNumero(enLaHora) ? milimetros(enLaHora) : "Sin datos";
        return {
          hora: t, valor: v, nivel: nivel24(v),
          texto: v === null ? "" : milimetros(v) + " en 24 horas (" + textoHoraria + " en esa hora)",
          fila: [textoHoraria, v === null ? "Sin datos" : milimetros(v)]
        };
      })
    });

    $("clima-dias").replaceChildren(...tresDias().map((dia) => {
      const i = (d.time || []).indexOf(dia);
      const total = i >= 0 && esNumero((d.precipitation_sum || [])[i]) ? N.redondearLluvia(d.precipitation_sum[i]) : null;
      const n = nivel24(total);
      const encabezado = crear("div", { class: "dia-cabeza" }, crear("span", { class: "dia-nombre" }, nombreDia(dia)), textoNivel(n));
      if (total === null) return crear("article", { class: "dia", "data-nivel": 0 }, encabezado, crear("p", null, "No hay datos de este día."));

      // La hora con más lluvia del día
      let fuerte = null;
      for (const [t, k] of indiceDe) {
        const v = h.precipitation[k];
        if (t.startsWith(dia) && esNumero(v) && v >= 1 && (!fuerte || v > fuerte.v)) fuerte = { v, t };
      }
      const probable = (d.precipitation_probability_max || [])[i];
      const maxima = (d.temperature_2m_max || [])[i], minima = (d.temperature_2m_min || [])[i];
      return crear("article", { class: "dia", "data-nivel": n }, encabezado,
        crear("p", null, crear("strong", null, CIELO[(d.weather_code || [])[i]] || "Sin datos del cielo"),
          esNumero(maxima) && esNumero(minima) && ". Entre " + numero(minima) + " y " + grados(maxima)),
        crear("p", null, total === 0 ? "Sin lluvia" : "Lluvia: " + milimetros(total),
          esNumero(probable) && total > 0 && ", probabilidad " + numero(probable) + " %"),
        fuerte && crear("p", null, "Más fuerte cerca de las " + fuerte.t.slice(11)));
    }));
  }

  /* ========== 6. MAPA Y RÍOS ========== */

  const LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/";
  let mapa = null;
  const capas = {};

  // El mapa se carga al final: si la señal es mala, los niveles ya se ven.
  // "integrity" comprueba que el archivo no haya sido cambiado por nadie.
  function cargarLeaflet() {
    const poner = (etiqueta, atributos) => new Promise((listo, fallo) => {
      const el = crear(etiqueta, { ...atributos, crossorigin: "", onload: listo, onerror: () => { el.remove(); fallo(new Error("Sin mapa")); } });
      document.head.append(el);
    });
    return Promise.all([
      poner("link", { rel: "stylesheet", href: LEAFLET + "leaflet.css", integrity: "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" }),
      window.L || poner("script", { src: LEAFLET + "leaflet.js", integrity: "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" })
    ]);
  }

  async function iniciarMapa() {
    const lienzo = $("lienzo");
    lienzo.replaceChildren(crear("p", { class: "mapa-aviso" }, "Cargando el mapa…"));
    try { await cargarLeaflet(); } catch {
      lienzo.replaceChildren(crear("div", { class: "mapa-aviso", role: "status" },
        "No pudimos cargar el mapa. Revisa tu señal.",
        crear("button", { type: "button", class: "boton", onclick: iniciarMapa }, "Intentar otra vez")));
      return;
    }
    const L = window.L, z = C.ZONA;
    const conMovimiento = !matchMedia("(prefers-reduced-motion: reduce)").matches;     // lo pide quien se marea
    lienzo.replaceChildren();
    mapa = L.map(lienzo, {
      center: [C.CENTRO.lat, C.CENTRO.lon], zoom: C.ZOOM, minZoom: 11, maxZoom: 18,
      maxBounds: L.latLngBounds([z.sur, z.oeste], [z.norte, z.este]).pad(0.25),
      scrollWheelZoom: false, zoomControl: false,
      zoomAnimation: conMovimiento, fadeAnimation: conMovimiento, inertia: conMovimiento
    });
    L.control.zoom({ zoomInTitle: "Acercar", zoomOutTitle: "Alejar" }).addTo(mapa);
    mapa.createPane("pulsos").style.zIndex = 350;            // debajo de los puntos de los reportes
    mapa.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    // crossOrigin permite guardar los mosaicos sin llenar la memoria del celular
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, crossOrigin: "anonymous",
      attribution: '© colaboradores de <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(mapa);

    for (const boton of document.querySelectorAll("[data-capa]")) {
      const capa = capas[boton.dataset.capa] = L.layerGroup();
      if (boton.getAttribute("aria-pressed") === "true") capa.addTo(mapa);
      boton.addEventListener("click", () => {
        const ver = boton.getAttribute("aria-pressed") !== "true";
        boton.setAttribute("aria-pressed", ver);
        if (ver) capa.addTo(mapa); else capa.remove();
      });
    }
    mapa.on("zoomstart zoomend", (e) => { acercandose = e.type === "zoomstart"; });
    mapa.on("click", (e) => tocarMapa(e.latlng));
    mapa.on("popupopen popupclose", (e) => lienzo.classList.toggle("con-ventana", e.type === "popupopen"));
    // Con el teclado: las flechas mueven el mapa y Enter marca el centro
    lienzo.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === lienzo) tocarMapa(mapa.getCenter()); });
    // El mapa cambia de tamaño al mudarse a la ventana de reportar, y al girar el celular
    new ResizeObserver(() => { mapa.invalidateSize({ animate: false }); if (abierta()) centrarPin(); else if (dibujando() && pasoCanal === 2) encuadrarTrazo(); }).observe(lienzo);
    if (lugar) ponerLugar(lugar.lat, lugar.lon); else if (abierta()) acercarAlPueblo();
    if (dibujando()) prepararMapaParaDibujar();
    pintarGuia();
    llegoAUnPunto = irAlPunto();
    if (llegoAUnPunto) pintarGuia(); else acercarAlVerlo();
    pintarAlbergues();
    pintarMarcas();
    cargarRios();
  }

  // Tocar el mapa marca el lugar del reporte. Si se está dibujando un canal, agrega un punto.
  function tocarMapa({ lat, lng }) {
    if (dibujando()) ponerPunto(lat, lng); else ponerLugar(lat, lng);
  }

  // Lleva el mapa a un punto de una sola vez. Leaflet no puede hacerlo mientras se está
  // acercando: volvería a donde iba. Entonces se espera a que termine, un cuarto de segundo.
  let acercandose = false;
  function llevarMapa(lat, lon, zoom, despues) {
    const ir = () => { mapa.setView([lat, lon], zoom, { animate: false }); if (despues) despues(); };
    if (acercandose) mapa.once("zoomend", ir); else ir();
  }

  // Al aparecer en la pantalla, el mapa se acerca al pueblo: de lejos no se ven las calles
  // y nadie adivina que se pueden tocar. Si la persona ya lo movió, no se le cambia.
  function acercarAlVerlo() {
    const inicio = mapa.getCenter(), vigiaMapa = new IntersectionObserver(([f]) => {
      if (!f.isIntersecting) return;
      vigiaMapa.disconnect();
      if (!lugar && !ventanaAbierta && mapa.getZoom() === C.ZOOM && mapa.getCenter().distanceTo(inicio) < 200) mapa.setView(inicio, C.ZOOM_CALLES);
    }, { threshold: .55 });
    vigiaMapa.observe($("lienzo"));
  }

  let llegoAUnPunto = false;                                 // vino a mirar algo: el dedo que enseña estorbaría
  // El panel abre el mapa en un punto con ./?lat=-1.55&lon=-80.81#mapa
  // y en un dibujo por aprobar con ./?linea=-1.55,-80.81;-1.56,-80.82#mapa
  function irAlPunto() {
    const pedido = new URLSearchParams(location.search), L = window.L;
    const linea = (pedido.get("linea") || "").split(";").map((p) => p.split(",").map(Number));
    if (lineaValida(linea)) {
      mapa.createPane("revisar").style.zIndex = 450;         // encima de los ríos y los reportes
      L.polyline(linea, { pane: "revisar", color: "#fff", weight: 11, interactive: false }).addTo(mapa);
      const dibujo = L.polyline(linea, { pane: "revisar", color: "#ff6b4a", weight: 6, interactive: false, className: "por-revisar" }).addTo(mapa);
      dibujo.bindTooltip("Dibujo por revisar", { permanent: true, direction: "top", className: "rotulo" });
      mapa.fitBounds(dibujo.getBounds().pad(.3), { maxZoom: 17, animate: false });
      return true;
    }
    const lat = Number(pedido.get("lat")), lon = Number(pedido.get("lon"));
    if (!pedido.has("lat") || !enLaZona(lat, lon)) return false;
    llevarMapa(lat, lon, 17);
    L.circleMarker([lat, lon], { radius: 24, color: "#0b4f6c", weight: 4, fill: false, interactive: false }).addTo(mapa);
    return true;
  }

  const RIO = {
    river: { nombre: "Río", grosor: 5 },
    stream: { nombre: "Quebrada", grosor: 2.5 },
    canal: { nombre: "Canal", grosor: 3, rayas: "8 6" },
    drain: { nombre: "Canal de desagüe", grosor: 2.5, rayas: "5 6" }
  };
  const UNA_SEMANA = 7 * 24 * 60 * 60 * 1000;

  // Pide los ríos a OpenStreetMap y guarda solo lo necesario, para que quepa en el celular
  async function pedirRios() {
    const z = C.ZONA;
    const consulta = '[out:json][timeout:25];way["waterway"~"^(river|stream|canal|drain)$"](' +
      [z.sur, z.oeste, z.norte, z.este].join(",") + ");out geom;";
    const r = await pedir("https://overpass-api.de/api/interpreter",
      { method: "POST", body: new URLSearchParams({ data: consulta }) }, 40000);
    return (r.elements || []).filter((e) => e.geometry && e.tags && RIO[e.tags.waterway]).map((e) => ({
      tipo: e.tags.waterway,
      nombre: e.tags.name || "",
      puntos: e.geometry.filter(Boolean).map((p) => [+p.lat.toFixed(5), +p.lon.toFixed(5)])
    }));
  }

  let notaRios = "";
  async function cargarRios() {
    const guardado = caja.leer("rios");
    let tramos = guardado && guardado.tramos, detalle = "";
    if (!tramos || Date.now() - guardado.momento > UNA_SEMANA) {
      try {
        const nuevos = await pedirRios();
        if (!nuevos.length) throw new Error("Sin ríos");
        tramos = nuevos;
        caja.guardar("rios", { momento: Date.now(), tramos });
      } catch {
        // Si falla, sirve lo guardado aunque sea viejo; y si no hay, la copia de respaldo
        if (!tramos) { try { tramos = (await pedir("rios.json")).tramos; } catch { tramos = null; } }
        detalle = " (datos guardados)";
      }
    }
    estado.tramos = tramos || [];
    notaRios = !estado.tramos.length ? "No pudimos cargar los ríos. Intenta más tarde."
      : tramos.length + (tramos.length === 1 ? " tramo de río o quebrada" : " tramos de ríos y quebradas") + " en el mapa" + detalle + ".";
    pintarRios();
  }

  // Los canales que dibujaron los vecinos (parte 10)
  async function cargarCauces() {
    const r = await leerAlmacen("cauces");
    estado.cauces = Array.isArray(r.datos) ? r.datos : [];
    estado.faltanCauces = !r.datos;
    pintarRios();
  }

  const TIPO_DE_CAUCE = { "Río": "river", Quebrada: "stream", Canal: "canal" };
  const puntosValidos = (lista) => Array.isArray(lista) && lista.every((p) => Array.isArray(p) && esNumero(p[0]) && esNumero(p[1]) && enLaZona(p[0], p[1]));
  const lineaValida = (linea) => puntosValidos(linea) && linea.length > 1;

  const toquesDeCauces = new Map();                          // id del dibujo → su línea en el mapa
  function pintarRios() {
    if (!mapa || !estado.tramos) return;                     // todavía no llegan los de OpenStreetMap
    const deVecinos = estado.cauces.filter((c) => TIPO_DE_CAUCE[c.tipo] && lineaValida(c.puntos));
    const publicados = new Set(deVecinos.map((c) => c.id));
    const mios = misCanales().filter((c) => !publicados.has(c.id));
    const enElMapa = [
      ...estado.tramos,
      ...deVecinos.map((c) => ({ id: c.id, tipo: TIPO_DE_CAUCE[c.tipo], nombre: c.nombre, puntos: c.puntos, nota: "Lo dibujaron los vecinos." })),
      ...mios.map((c) => ({ id: c.id, tipo: TIPO_DE_CAUCE[c.tipo], nombre: c.nombre, puntos: c.puntos, mio: true,
        nota: conSupabase ? "Lo dibujaste tú. Por ahora solo se ve en este celular: falta que un moderador lo apruebe." : "De demostración: solo se ve en este celular." }))
    ];
    const L = window.L;
    capas.rios.clearLayers();
    toquesDeCauces.clear();
    for (const t of enElMapa) {
      const tipo = RIO[t.tipo];
      if (!tipo) continue;
      L.polyline(t.puntos, { color: "#1f8fd6", weight: tipo.grosor, dashArray: tipo.rayas, interactive: false, className: t.mio ? "cauce-mio" : t.nota ? "cauce-vecinos" : "" }).addTo(capas.rios);
      // Una línea ancha e invisible encima, para poder tocarla con el dedo. Dice el nombre y deja
      // reportar ahí mismo: las calles que se inundan son las que están junto a los ríos.
      const toque = L.polyline(t.puntos, { color: "#1f8fd6", weight: 18, opacity: 0, bubblingMouseEvents: false, className: "rio-toque" });
      toque.bindPopup(crear("div", { class: "ventana" },
        crear("p", { class: "ventana-titulo" }, t.nombre || tipo.nombre + " sin nombre en el mapa"),
        t.nombre && crear("p", null, tipo.nombre),
        t.nota && crear("p", { class: "ventana-cuando" }, t.nota),
        crear("button", {
          type: "button", class: "boton boton-coral ventana-reportar",
          onclick: (e) => {
            e.stopPropagation();                             // para que el mapa no crea que tocaron otro lugar
            const { lat, lng } = toque.getPopup().getLatLng();
            mapa.closePopup();
            ponerLugar(lat, lng);
          }
        }, "Reportar este lugar"))).addTo(capas.rios);
      if (t.id) toquesDeCauces.set(t.id, toque);
    }
    const n = deVecinos.length;
    $("nota-rios").textContent = notaRios +
      (n ? " Además, " + n + " que dibujaron los vecinos." : "") +
      (estado.faltanCauces ? " No pudimos cargar los que dibujaron los vecinos." : "");
  }

  // ¿La ubicación está en Ecuador? Si alguien cambia la latitud por la longitud, o se olvida
  // de un signo menos, "Cómo llegar" mandaría a la gente a otra parte del mundo.
  const tieneLugar = (a) => esNumero(a.lat) && esNumero(a.lon) && a.lat > -5.1 && a.lat < 1.5 && a.lon > -81.2 && a.lon < -75.1;
  const comoLlegar = (lugar) => "https://www.google.com/maps/dir/?api=1&destination=" + Number(lugar.lat) + "," + Number(lugar.lon);

  function pintarAlbergues() {
    if (!mapa || !capas.albergues) return;
    capas.albergues.clearLayers();
    for (const a of albergues().filter(tieneLugar)) {
      window.L.marker([a.lat, a.lon], {
        icon: window.L.divIcon({ className: "", html: crear("span", { class: "letra-a" }, "A"), iconSize: [30, 30] }),
        title: "Albergue: " + a.nombre, alt: "Albergue: " + a.nombre
      }).bindPopup(crear("div", { class: "ventana" }, detalleAlbergue(a))).addTo(capas.albergues);
    }
  }

  const queHacer = (r) => (r.sinRed ? "Revisa tu señal." : "Intenta más tarde.");

  /* ========== 7. DÓNDE SE GUARDAN LOS REPORTES ========== */
  /*
    Hay dos "almacenes" con las mismas funciones:
      enSupabase   los reportes los ven todos
      enElCelular  modo de demostración: se quedan en este celular
    El resto de la página usa "almacen" sin saber cuál de los dos es.
  */

  // ¿El error dice que eso ya estaba guardado? Pasa cuando se corta la señal
  // justo al final y el celular lo envía otra vez: no es un problema.
  const yaExiste = (e) => !!e.datos && (e.datos.code === "23505" || e.datos.error === "Duplicate" || e.datos.statusCode === "409");

  // ¿Vale la pena intentar otra vez más tarde? No, si la base revisó el dato y lo rechazó
  // (42501 es "sin permiso"). Sí en lo demás: sin señal, base caída o saturada...
  function esPasajero(e) {
    const rechazado = [400, 403, 409, 413, 415, 422].includes(e.estado) || (e.datos && e.datos.code === "42501");
    return !!(e.sinRed || e.malEscrito || (e.estado && !rechazado));
  }

  // El celular tiene un número al azar. Se envía su huella (SHA-256), que solo
  // sirve para que no vote dos veces: no dice quién es nadie.
  async function miHuella() {
    let id = caja.leer("vecino");
    if (!id) { id = idNuevo(); caja.guardar("vecino", id); }
    const huella = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
    return [...new Uint8Array(huella)].map((n) => n.toString(16).padStart(2, "0")).join("");
  }

  // La foto va dentro de un formulario, igual que en la librería oficial de Supabase
  function subirFoto(nombre, foto) {
    const cuerpo = new FormData();
    cuerpo.append("cacheControl", "3600");
    cuerpo.append("", foto);
    return supabase("/storage/v1/object/fotos/" + nombre, { method: "POST", body: cuerpo }, null, 60000)
      .catch((e) => { if (!yaExiste(e)) throw e; });
  }

  const enSupabase = {
    reportes: () => supabase("/rest/v1/reportes_visibles?select=*&order=creado.desc&limit=300"),
    negocios: () => supabase("/rest/v1/negocios?select=nombre,categoria,telefono,detalle&estado=eq.aprobado&order=nombre"),
    emergencia: async () => (await supabase("/rest/v1/emergencia?select=activa,titulo,mensaje&id=eq.1"))[0],
    cauces: () => supabase("/rest/v1/cauces?select=id,tipo,nombre,puntos&estado=eq.aprobado"),

    // Recibe { reporte, foto, guardado, avisado }. Primero va el aviso, que pesa poco y es
    // lo urgente; después la foto. Se puede repetir sin miedo: si algo ya había llegado,
    // la base lo reconoce por su número y no lo duplica.
    async enviar(p, anotar) {
      const foto = p.foto ? p.reporte.id + ".jpg" : null;
      if (!p.avisado) {
        const envio = { ...p.reporte, foto };
        // Si estuvo guardado sin señal, se dice cuántos minutos esperó, para que la hora salga bien
        const minutos = Math.min(4320, Math.floor((Date.now() - p.guardado) / 60000));
        if (minutos > 0) envio.espera_min = minutos;
        await supabase("/rest/v1/reportes", conDatos("POST", envio), null, 30000).catch((e) => { if (!yaExiste(e)) throw e; });
        p.avisado = true;
        await anotar(p);              // si se corta aquí, después solo falta la foto
      }
      if (!foto) return { sinFoto: false };
      try {
        await subirFoto(foto, p.foto.grande);
        // La miniatura es para la lista: pesa unas 50 veces menos y cuida los datos del celular
        await subirFoto(nombreMini(foto), p.foto.mini);
        return { sinFoto: false };
      } catch (e) {
        if (esPasajero(e)) throw e;
        return { sinFoto: true };     // la base no la aceptó: el aviso ya está, que es lo importante
      }
    },
    // Devuelve false si este celular ya había votado
    async votar(id, tipo) {
      try {
        await supabase("/rest/v1/votos", conDatos("POST", { reporte_id: id, tipo, quien: await miHuella() }));
        return true;
      } catch (e) {
        if (yaExiste(e)) return false;
        throw e;
      }
    },
    inscribir: (negocio) => supabase("/rest/v1/negocios", conDatos("POST", negocio)),
    // Si se corta la señal al final y se envía otra vez, la base lo reconoce por su número
    dibujar: (cauce) => supabase("/rest/v1/cauces", conDatos("POST", cauce)).catch((e) => { if (!yaExiste(e)) throw e; })
  };

  // Convierte una foto en texto para guardarla en el celular
  const fotoATexto = (foto) => new Promise((listo, fallo) => {
    const lector = new FileReader();
    lector.onload = () => listo(lector.result);
    lector.onerror = () => fallo(new Error("Foto ilegible"));
    lector.readAsDataURL(foto);
  });

  const enElCelular = {
    todos: () => caja.leer("demo_reportes") || [],
    reportes: async () => enElCelular.todos().filter((r) => r.ya_bien - r.sigue < VOTOS_PARA_OCULTAR),
    negocios: async () => caja.leer("demo_negocios") || [],
    emergencia: async () => null,
    cauces: async () => [],
    async enviar({ reporte, foto }) {
      const nuevo = { ...reporte, creado: new Date().toISOString(), sigue: 0, ya_bien: 0 };
      if (foto) { nuevo.fotoGrande = await fotoATexto(foto.grande); nuevo.fotoMini = await fotoATexto(foto.mini); }
      const lista = [nuevo, ...enElCelular.todos()];
      // El celular guarda poco. Si no cabe, se quitan las fotos más viejas.
      while (!caja.guardar("demo_reportes", lista)) {
        const conFoto = lista.filter((r) => r.fotoGrande).pop();
        if (!conFoto) throw new Error("Sin espacio en el celular");
        delete conFoto.fotoGrande;
        delete conFoto.fotoMini;
      }
      return { sinFoto: !!foto && !nuevo.fotoGrande };
    },
    async votar(id, tipo) {
      const lista = enElCelular.todos(), r = lista.find((x) => x.id === id);
      if (r) { r[tipo]++; caja.guardar("demo_reportes", lista); }
      return !!r;
    },
    async inscribir(negocio) {
      caja.guardar("demo_negocios", [...(await enElCelular.negocios()), { ...negocio, soloAqui: true }]);
    },
    async dibujar() { /* cada celular ya guarda los canales que dibujó: misCanales() */ }
  };

  const almacen = conSupabase ? enSupabase : enElCelular;

  // Trae "reportes", "negocios", "cauces" o "emergencia". De Supabase se guarda una copia por
  // si se va la señal; en demostración no hace falta, porque ya están en el celular.
  const leerAlmacen = async (parte) => (conSupabase
    ? traer(parte, almacen[parte])
    : { datos: await almacen[parte](), momento: Date.now(), viejo: false });

  function pintarAvisoDemo() {
    const aviso = $("aviso-demo");
    aviso.hidden = conSupabase;
    aviso.className = "aviso " + (claveSecreta ? "aviso-rojo" : "aviso-amarillo");
    aviso.textContent = claveSecreta
      ? "Peligro: en js/config.js está la clave SECRETA de Supabase. Bórrala de ahí, elimínala en Supabase y pon la clave publishable."
      : "Modo de demostración: lo que reportes se guarda solo en este celular. Nadie más lo verá. En una emergencia llama al 911.";
  }

  /* ========== 8. REPORTES: LISTA, MAPA Y VOTOS ========== */

  const EN_LISTA = 8;                 // cuántos se ven antes de tocar "Ver los demás"
  const RECIENTE = 3 * 60 * 60 * 1000;  // los de menos de tres horas laten en el mapa
  const DIBUJO_DE = { Inundada: "inundada", Desborde: "desborde", Lodo: "lodo", "Socavón": "socavon", "Poste o árbol caído": "caido", Alcantarilla: "alcantarilla" };
  const marcas = new Map();           // id del reporte → su círculo en el mapa
  const votados = caja.leer("votos") || {};   // id del reporte → qué votó este celular
  let verTodos = false;

  const fotoGrande = (r) => r.fotoGrande || urlFoto(r.foto);
  const fotoMini = (r) => r.fotoMini || (r.foto && urlFoto(nombreMini(r.foto)));

  function usarReportes(datos) {
    estado.hayReportes = Array.isArray(datos);
    estado.reportes = (estado.hayReportes ? datos : []).filter((x) =>
      x && GRAVEDAD[x.gravedad] && esNumero(x.lat) && esNumero(x.lon) && Date.now() - new Date(x.creado) < UNA_SEMANA);
  }

  async function cargarReportes() {
    const r = await leerAlmacen("reportes");
    const antes = JSON.stringify([estado.hayReportes, estado.reportes]);
    usarReportes(r.datos);
    const aviso = $("reportes-aviso");
    aviso.hidden = !r.viejo;
    aviso.textContent = r.datos
      ? "No pudimos buscar reportes nuevos. Estos son " + cuandoFue(r.momento) + "."
      : "No pudimos cargar los reportes. " + queHacer(r);
    // Si nada cambió no se redibuja, para no interrumpir a quien está leyendo
    if (JSON.stringify([estado.hayReportes, estado.reportes]) === antes) refrescarHoras(); else pintarReportes();
    pintarEmergencia();
    pintarCompartir();
  }

  const horaDe = (id) => document.querySelectorAll('[data-cuando="' + CSS.escape(id) + '"]');
  function refrescarHoras() {
    for (const r of estado.reportes) for (const el of horaDe(r.id)) el.textContent = mayuscula(cuandoYCuantos(r));
  }

  function pintarReportes() {
    const lista = estado.reportes;
    const visibles = verTodos ? lista : lista.slice(0, EN_LISTA);
    $("reportes-lista").replaceChildren(...(lista.length
      ? visibles.map(filaReporte)
      : [$("reportes-aviso").hidden && crear("li", { class: "vacio" }, dibujo("d-calle", "vacio-dibujo"), "No hay calles reportadas en los últimos 7 días.")].filter(Boolean)));
    $("reportes-mas").hidden = visibles.length === lista.length;
    $("reportes-mas").textContent = "Ver los otros " + (lista.length - visibles.length);
    pintarMarcas();
  }

  // "hace 2 h. Confirmado por 3 vecinos"
  const cuandoYCuantos = (r) => haceCuanto(r.creado) +
    (r.sigue ? ". Confirmado por " + r.sigue + (r.sigue === 1 ? " vecino" : " vecinos") : "");

  function filaReporte(r) {
    const mini = fotoMini(r);
    return crear("li", { class: "reporte", "data-gravedad": r.gravedad },
      crear("button", { type: "button", class: "reporte-abrir", onclick: () => abrirReporte(r) },
        crear("span", { class: "reporte-icono" }, icono(DIBUJO_DE[r.tipo] || "otro")),
        crear("span", { class: "reporte-texto" },
          crear("strong", null, r.tipo + ": " + r.calle),
          crear("span", { class: "reporte-gravedad" }, bola(r.gravedad), GRAVEDAD[r.gravedad].texto),
          crear("span", { class: "reporte-cuando", "data-cuando": r.id }, mayuscula(cuandoYCuantos(r)))),
        // Si la miniatura no existe, se quita y no queda un cuadro roto
        mini && crear("img", { class: "reporte-mini", src: mini, alt: "", loading: "lazy", width: "72", height: "72", onerror: (e) => e.target.remove() })),
      botonesVoto(r));
  }

  // Lo que se abre al tocar un círculo del mapa
  function ventanaReporte(r) {
    const foto = fotoGrande(r);
    const imagen = foto && crear("img", { class: "ventana-foto", src: foto, alt: "Foto del reporte", onerror: (e) => e.target.remove() });
    return crear("div", { class: "ventana" },
      crear("p", { class: "ventana-titulo" }, r.calle),
      crear("p", { class: "ventana-gravedad" }, bola(r.gravedad), r.tipo + ". " + GRAVEDAD[r.gravedad].texto),
      r.detalle && crear("p", null, r.detalle),
      crear("p", { class: "ventana-cuando", "data-cuando": r.id }, mayuscula(cuandoYCuantos(r))),
      imagen && (r.fotoGrande ? imagen : crear("a", { href: foto, target: "_blank", rel: "noopener", "aria-label": "Ver la foto completa" }, imagen)),
      botonesVoto(r));
  }

  function pintarMarcas() {
    if (!mapa) return;
    const abierto = [...marcas].find(([, m]) => m.isPopupOpen());
    capas.reportes.clearLayers();
    marcas.clear();
    // De la más leve a la más grave, para que las rojas queden encima
    for (const r of [...estado.reportes].sort((a, b) => a.gravedad - b.gravedad)) {
      if (Date.now() - new Date(r.creado) < RECIENTE) window.L.marker([r.lat, r.lon], {
        icon: window.L.divIcon({ className: "marca-pulso pulso-" + r.gravedad, html: "", iconSize: [40, 40] }), pane: "pulsos", interactive: false, keyboard: false
      }).addTo(capas.reportes);
      const marca = window.L.circleMarker([r.lat, r.lon], {
        radius: 11, color: "#fff", weight: 3, fillColor: GRAVEDAD[r.gravedad].color, fillOpacity: 1,
        bubblingMouseEvents: false, className: "marca-reporte"
      }).bindPopup(() => ventanaReporte(r), { minWidth: 220, maxWidth: 280, autoPanPadding: [12, 12] });
      marca.addTo(capas.reportes);
      marcas.set(r.id, marca);
    }
    // Si alguien estaba leyendo un reporte, se le vuelve a abrir
    if (abierto && marcas.has(abierto[0])) marcas.get(abierto[0]).openPopup();
  }

  function abrirReporte(r) {
    const marca = marcas.get(r.id);
    if (!marca) { $("lienzo").scrollIntoView({ block: "center" }); return; }   // ahí dice por qué no hay mapa
    const pastilla = document.querySelector('[data-capa="reportes"]');
    if (pastilla.getAttribute("aria-pressed") !== "true") pastilla.click();
    $("lienzo").scrollIntoView({ block: "start" });
    llevarMapa(r.lat, r.lon, Math.max(mapa.getZoom(), 16), () => marca.openPopup());
  }

  function botonesVoto(r, mensaje) {
    const voto = votados[r.id];
    const boton = (tipo, texto) => crear("button", {
      type: "button", class: "boton-voto", "aria-pressed": voto === tipo ? "true" : null, disabled: !!voto,
      // Al votar se cambian los botones. Si el toque siguiera su camino, el mapa creería
      // que lo tocaron a él: cerraría la ventana y marcaría un lugar para reportar.
      onclick: (e) => { e.stopPropagation(); votar(r, tipo); }
    }, texto);
    return crear("div", { class: "votos", "data-votos": r.id },
      boton("sigue", "Sigue así"), boton("ya_bien", "Ya está bien"),
      crear("span", { class: "votos-mensaje", role: "status" }, mensaje || (voto ? "Gracias por avisar" : "")));
  }

  // Cambia los botones en la lista y en la ventana del mapa, sin redibujar todo
  function refrescarVoto(r, mensaje) {
    for (const el of document.querySelectorAll('[data-votos="' + CSS.escape(r.id) + '"]')) el.replaceWith(botonesVoto(r, mensaje));
    refrescarHoras();
  }

  async function votar(r, tipo) {
    if (votados[r.id]) return;
    votados[r.id] = tipo;             // se desactivan los dos botones de una vez
    refrescarVoto(r);
    try {
      const esNuevo = await almacen.votar(r.id, tipo);
      caja.guardar("votos", votados);
      if (esNuevo) r[tipo]++;
      refrescarVoto(r, esNuevo ? "Gracias por avisar" : "Ya habías votado");
    } catch (e) {
      delete votados[r.id];
      refrescarVoto(r, e.sinRed ? "No hay señal. Intenta más tarde." : "No se pudo votar. Intenta más tarde.");
    }
  }

  /* ========== 9. REPORTAR UNA CALLE, PASO A PASO ========== */
  /*
    Hay dos maneras de empezar:
      - tocar una calle en el mapa de la página: cae el pin y sale "Reportar esta calle"
      - tocar el botón "Reportar una calle": se abre la ventana y el primer paso es el mapa
    La ventana hace una pregunta por pantalla. El mapa es uno solo: se muda a la
    ventana al abrirla y vuelve a la página al cerrarla.
  */

  const formulario = $("reportar"), ventana = $("reportar-ventana"), campos = formulario.elements;
  const LUGAR_VACIO = "Toca el mapa para marcar el lugar.";
  const ESPERA_ENTRE_ENVIOS = 60;     // segundos
  const ULTIMO_PASO = 5;
  let lugar = null, pin = null, fotoLista = null, paso = 1, ultimoEnviado = null;

  const enLaZona = (lat, lon) => lat >= C.ZONA.sur && lat <= C.ZONA.norte && lon >= C.ZONA.oeste && lon <= C.ZONA.este;
  const calleEscrita = () => campos.calle.value.trim().replace(/\s+/g, " ");

  function mostrarError(campo, texto) {
    const el = $("error-" + campo);
    el.textContent = texto || "";
    el.hidden = !texto;
  }

  // Lo que falta en cada paso: [campo, mensaje, dónde poner el cursor]. Si no falta nada, null.
  function loQueFalta(n) {
    if (n === 1 && !lugar) return ["lugar", "Falta marcar el lugar en el mapa.", $("usar-ubicacion")];
    if (n === 2 && calleEscrita().length < 3) return ["calle", "Escribe la calle o una referencia.", campos.calle];
    if (n === 3 && !campos.tipo.value) return ["tipo", "Elige qué pasa.", campos.tipo[0]];
    if (n === 4 && !campos.gravedad.value) return ["gravedad", "Elige si se puede pasar.", campos.gravedad[0]];
    return null;
  }

  // El botón "Siguiente" se pinta de coral cuando ya está todo lo de ese paso
  const pintarSiguiente = () => formulario.classList.toggle("falta", !!loQueFalta(paso));

  function reclamar([campo, texto, donde]) {
    mostrarError(campo, texto);
    donde.focus();
  }

  // Apenas se corrige un dato, se borra su mensaje en rojo
  function corregir({ target: campo }) {
    if (campo.name === "tipo" || campo.name === "gravedad" || (campo.name === "calle" && calleEscrita().length >= 3)) mostrarError(campo.name);
    if ($("mensaje-reporte").dataset.tipo === "mal") decir("mensaje-reporte");
    if (campo.name === "calle") marcarCercana();
    pintarSiguiente();
  }

  // Segundos que faltan para poder enviar otra vez desde este celular
  function faltanSegundos(clave) {
    const pasaron = (Date.now() - (caja.leer(clave) || 0)) / 1000;
    return pasaron >= 0 && pasaron < ESPERA_ENTRE_ENVIOS ? Math.ceil(ESPERA_ENTRE_ENVIOS - pasaron) : 0;
  }

  /* ----- La ventana y sus pasos ----- */

  // n es 1, 2, 3, 4, 5 o "fin"
  function irAPaso(n) {
    formulario.classList.toggle("hacia-atras", n < paso);
    paso = n;
    formulario.dataset.paso = n;
    for (const el of formulario.querySelectorAll(".paso")) el.hidden = Number(el.dataset.paso) !== n;
    const fin = n === "fin";
    $("paso-final").hidden = $("ver-en-el-mapa").hidden = !fin;
    $("paso-siguiente").hidden = fin || n === ULTIMO_PASO;
    $("enviar-reporte").hidden = n !== ULTIMO_PASO;
    $("paso-atras").disabled = fin || n === 1;
    $("paso-cual").textContent = fin ? "Listo" : "Paso " + n + " de " + ULTIMO_PASO;
    [...$("avance").children].forEach((el, i) => el.classList.toggle("hecho", fin || i < n));
    $("reportar-cuerpo").scrollTop = 0;
    pintarSiguiente();
    if (n === 2) pintarCercanas();
    if (n === ULTIMO_PASO) $("resumen").textContent = campos.tipo.value + ". " + GRAVEDAD[campos.gravedad.value].texto + ". " + calleEscrita();
    pintarGuia();
    // Quien usa lector de pantalla oye la pregunta nueva. En una computadora, el cursor va directo a escribir.
    const titulo = formulario.querySelector(".paso:not([hidden]) .paso-titulo");
    if (fin) $("ver-en-el-mapa").focus();
    else if (n === 2 && matchMedia("(pointer: fine)").matches) campos.calle.focus();
    else titulo.focus({ preventScroll: true });
  }

  function pasoSiguiente() {
    const falta = loQueFalta(paso);
    if (falta) reclamar(falta); else irAPaso(paso + 1);
  }

  function mudarMapa(destino) {
    const cajaMapa = $("mapa-caja");
    if (cajaMapa.parentElement === destino) return;
    if (mapa) mapa.closePopup();
    destino.prepend(cajaMapa);
    if (mapa) mapa.invalidateSize({ animate: false });
  }

  /* La ventana sirve para dos cosas: reportar una calle y dibujar un canal (parte 10).
     Los celulares viejos no conocen <dialog>: ahí se muestra igual, solo con los estilos. */
  let ventanaAbierta = null, quienAbrio = null, alCerrar = null;
  const abierta = () => ventanaAbierta === ventana;
  function mostrarVentana(cual, sitioDelMapa, evento) {
    quienAbrio = evento.currentTarget;
    ventanaAbierta = cual;
    $("ficha-lugar").hidden = true;
    mudarMapa(sitioDelMapa);
    if (cual.showModal) cual.showModal(); else cual.setAttribute("open", "");
    // El botón "atrás" del celular cierra la ventana en lugar de salir de la página
    history.scrollRestoration = "manual";
    history.pushState({ reportando: true }, "");
  }

  function abrirVentana(evento) {
    if (ventanaAbierta) return;
    if (paso === "fin") paso = 1;
    decir("mensaje-reporte");
    mostrarVentana(ventana, $("mapa-reportar"), evento);
    irAPaso(paso === 1 && lugar ? 2 : paso);
    if (!lugar) acercarAlPueblo(); else centrarPin();
    actualizarFlotante();
  }

  // Se cierra con la equis, con Escape o con el botón "atrás" del celular. Lo escrito no se pierde.
  function cerrarVentana(despues) {
    if (!ventanaAbierta) return;
    alCerrar = despues || null;
    if (history.state && history.state.reportando) history.back(); else terminarDeCerrar();     // sigue en "popstate"
  }
  function terminarDeCerrar() {
    if (!ventanaAbierta) return;
    const cual = ventanaAbierta;
    ventanaAbierta = null;
    if (cual.close) cual.close(); else cual.removeAttribute("open");
    history.scrollRestoration = "auto";
    if (cual === ventana && paso === "fin") { paso = 1; decir("mensaje-reporte"); }
    if (cual === ventanaCanal) dejarDeDibujar();
    mudarMapa($("mapa-casa"));
    if (lugar) mostrarFichaLugar();
    pintarGuia();
    actualizarFlotante();
    if (alCerrar) requestAnimationFrame(alCerrar);
    else quienAbrio.focus({ preventScroll: true });          // el cursor vuelve al botón que se tocó
    alCerrar = null;
  }

  // Cuando sale el teclado, la ventana se achica a la parte que queda libre: así no tapa el botón
  // de seguir. El navegador no lo hace solo, y en el iPhone ni siquiera hay cómo pedírselo.
  const loQueSeVe = window.visualViewport;
  function ajustarAlTeclado() {
    for (const cual of [ventana, ventanaCanal]) {
      const conTeclado = cual === ventanaAbierta && loQueSeVe.scale < 1.1 && document.documentElement.clientHeight - loQueSeVe.height > 120;
      cual.classList.toggle("con-teclado", conTeclado);
      cual.style.top = conTeclado ? loQueSeVe.offsetTop + "px" : "";
      cual.style.height = conTeclado ? loQueSeVe.height + "px" : "";
      if (conTeclado && cual.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: "nearest" });
    }
  }

  // Después de enviar: el mapa se acerca al reporte nuevo y lo abre
  function verEnElMapa() {
    const id = ultimoEnviado;
    cerrarVentana(() => {
      const nuevo = estado.reportes.find((r) => r.id === id);
      if (nuevo) abrirReporte(nuevo); else $("calles").scrollIntoView({ block: "start" });
    });
  }

  /* ----- El lugar ----- */

  // Un mapa muy alejado no sirve para tocar una calle: se acerca al centro del pueblo
  const CERCA = 16;
  function acercarAlPueblo() {
    if (!mapa) return;
    mapa.invalidateSize({ animate: false });
    if (mapa.getZoom() < CERCA) llevarMapa(C.CENTRO.lat, C.CENTRO.lon, CERCA);
  }
  function centrarPin() {
    if (mapa && lugar) llevarMapa(lugar.lat, lugar.lon, Math.max(mapa.getZoom(), CERCA));
  }

  function dibujoDelPin() {
    const pieza = (nombre, atributos) => {
      const el = document.createElementNS("http://www.w3.org/2000/svg", nombre);
      for (const [clave, valor] of Object.entries(atributos)) el.setAttribute(clave, valor);
      return el;
    };
    const gota = pieza("svg", { viewBox: "0 0 34 46" });
    gota.append(pieza("path", { d: "M17 45S33 28 33 17A16 16 0 0 0 1 17c0 11 16 28 16 28z" }), pieza("circle", { cx: 17, cy: 17, r: 6 }));
    return gota;
  }

  function ponerLugar(lat, lon) {
    if (!enLaZona(lat, lon)) {
      const texto = "Ese punto está fuera de la zona de Puerto López. Toca otro lugar del mapa.";
      if (abierta()) mostrarError("lugar", texto); else avisar(texto, "mal");
      return;
    }
    mostrarError("lugar");
    lugar = { lat: +lat.toFixed(5), lon: +lon.toFixed(5) };
    $("lugar-texto").textContent = "Lugar marcado. Si te equivocaste, toca otra vez el mapa.";
    pintarSiguiente();
    pintarGuia();
    buscarCercanas();
    if (mapa) {
      if (pin) pin.remove();
      pin = window.L.marker([lat, lon], {
        icon: window.L.divIcon({ className: "pin", html: dibujoDelPin(), iconSize: [34, 46], iconAnchor: [17, 45] }),
        interactive: false, keyboard: false, zIndexOffset: 1000
      }).addTo(mapa);
    }
    if (!abierta()) mostrarFichaLugar();
    // De lejos no se distinguen las calles: el mapa se acerca para confirmar que es ahí
    if (mapa && mapa.getZoom() < CERCA) mapa.setView(sinTapar(CERCA + 1), CERCA + 1);
    else if (mapa) mapa.panTo(sinTapar(mapa.getZoom()));
  }
  // El centro que hay que darle al mapa para que el pin quede donde no lo tapa la tarjeta
  function sinTapar(zoom) {
    const tapado = $("ficha-lugar").hidden ? 0 : $("ficha-lugar").offsetHeight / 2;
    return mapa.unproject(mapa.project([lugar.lat, lugar.lon], zoom).add([0, tapado]), zoom);
  }

  function quitarLugar() {
    lugar = null;
    if (pin) { pin.remove(); pin = null; }
    cercanas = [];
    $("lugar-texto").textContent = LUGAR_VACIO;
    $("ficha-lugar").hidden = true;
    pintarSiguiente();
    pintarGuia();
    actualizarFlotante();
  }

  // La tarjeta que sale sobre el mapa de la página
  function mostrarFichaLugar() {
    $("ficha-lugar").hidden = false;
    $("ficha-lugar-titulo").textContent = cercanas.length ? "Cerca de " + cercanas[0] : "Marcaste este lugar";
    actualizarFlotante();
  }

  // "Toca cualquier calle" se ve mientras no haya un lugar marcado. El dedo, solo hasta
  // que la persona lo hace por primera vez en este celular: después ya sabe.
  function pintarGuia() {
    if (lugar) caja.guardar("ya_toco", true);
    if (puntos.length) { caja.guardar("ya_dibujo", true); caja.guardar("ya_toco", true); }
    $("guia-texto").textContent = dibujando() ? "Toca donde empieza" : "Toca cualquier calle";
    $("guia").classList.toggle("sin-dedo", !!caja.leer(dibujando() ? "ya_dibujo" : "ya_toco"));
    $("guia").hidden = !mapa || (dibujando() ? puntos.length > 0 || pasoCanal !== 1 : !!lugar || llegoAUnPunto || (abierta() && paso !== 1));
  }

  /* ----- Calles cercanas al punto marcado, para no tener que escribir -----
    Los nombres vienen de OpenStreetMap y están en calles.json. El cálculo se hace en
    el celular: el lugar que marca la persona no se le envía a nadie. */

  let cercanas = [], pedidoCalles = null;
  const traerCalles = () => (pedidoCalles = pedidoCalles || pedir("calles.json", { cache: "default" }).then((d) => d.calles, () => { pedidoCalles = null; return []; }));

  // Metros desde un punto hasta una línea de puntos [lat, lon]
  function metrosHasta({ lat, lon }, linea) {
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110574;
    let menor = Infinity;
    for (let i = 1; i < linea.length; i++) {
      const [ax, ay, bx, by] = [(linea[i - 1][1] - lon) * kx, (linea[i - 1][0] - lat) * ky, (linea[i][1] - lon) * kx, (linea[i][0] - lat) * ky];
      const dx = bx - ax, dy = by - ay, k = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      menor = Math.min(menor, Math.hypot(ax + k * dx, ay + k * dy));
    }
    return menor;
  }

  async function buscarCercanas() {
    const punto = lugar, calles = await traerCalles();
    if (punto !== lugar) return;                             // mientras tanto marcó otro lugar
    cercanas = calles.map((c) => ({ nombre: c.nombre, d: Math.min(...c.tramos.map((linea) => metrosHasta(punto, linea))) }))
      .filter((c) => c.d < 60).sort((a, b) => a.d - b.d).slice(0, 3).map((c) => c.nombre);
    if (!$("ficha-lugar").hidden) mostrarFichaLugar();
    if (paso === 2) pintarCercanas();
  }

  function pintarCercanas() {
    $("cercanas").hidden = !cercanas.length;
    $("cercanas-lista").replaceChildren(...cercanas.map((nombre) => crear("button", {
      type: "button", class: "pastilla", "aria-pressed": "false",
      onclick: () => { campos.calle.value = nombre; mostrarError("calle"); marcarCercana(); pintarSiguiente(); }
    }, nombre)));
    marcarCercana();
  }
  function marcarCercana() {
    for (const el of $("cercanas-lista").children) el.setAttribute("aria-pressed", String(el.textContent === calleEscrita()));
  }

  // Pide la ubicación al celular. Llama a "listo" con ella, o a "fallo" con el motivo.
  function pedirUbicacion(boton, listo, fallo) {
    if (!navigator.geolocation) { fallo("Tu celular no puede dar la ubicación."); return; }
    boton.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (p) => { boton.disabled = false; listo(p.coords.latitude, p.coords.longitude); },
      (e) => { boton.disabled = false; fallo(e.code === 1 ? "No diste permiso para usar tu ubicación." : "No pudimos encontrar tu ubicación."); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
  }

  function usarMiUbicacion() {
    const antes = lugar ? $("lugar-texto").textContent : LUGAR_VACIO;
    mostrarError("lugar");
    $("lugar-texto").textContent = "Buscando tu ubicación…";
    pedirUbicacion($("usar-ubicacion"),
      (lat, lon) => { $("lugar-texto").textContent = antes; ponerLugar(lat, lon); centrarPin(); },
      (motivo) => { $("lugar-texto").textContent = antes; mostrarError("lugar", motivo + " Toca el mapa para marcar el lugar."); });
  }

  /* ----- Enviar ----- */

  function vaciarFormulario() {
    formulario.reset();
    quitarFoto();
    quitarLugar();
  }

  async function enviarReporte(evento) {
    evento.preventDefault();
    if (paso === "fin") return;
    if (paso !== ULTIMO_PASO) { pasoSiguiente(); return; }   // tocó "Enter" en un paso anterior
    for (let n = 1; n < ULTIMO_PASO; n++) {
      const falta = loQueFalta(n);
      if (falta) { irAPaso(n); reclamar(falta); return; }
    }
    const terminar = (tipoMensaje, texto) => {
      vaciarFormulario();
      irAPaso("fin");
      $("paso-final").dataset.tipo = tipoMensaje;
      $("ver-en-el-mapa").textContent = tipoMensaje === "espera" ? "Entendido" : "Ver en el mapa";
      decir("mensaje-reporte", tipoMensaje, texto);
    };
    const gracias = "Gracias. Tu reporte ya está en el mapa.";
    // Si el campo trampa tiene algo, lo llenó un programa: se finge que se envió
    if (campos.sitio.value) { terminar("bien", gracias); return; }
    const faltan = faltanSegundos("ultimo_reporte");
    if (faltan) { decir("mensaje-reporte", "mal", "Espera " + faltan + " segundos para enviar otro reporte."); return; }

    const reporte = { id: idNuevo(), ...lugar, calle: calleEscrita(), tipo: campos.tipo.value, gravedad: Number(campos.gravedad.value), detalle: campos.detalle.value.trim() || null };
    const p = { id: reporte.id, reporte, foto: fotoLista, guardado: Date.now(), avisado: false };
    const boton = $("enviar-reporte");
    boton.disabled = true;
    decir("mensaje-reporte", "espera", p.foto ? "Enviando. La foto puede tardar un poco…" : "Enviando…");
    enCurso.add(p.id);
    ultimoEnviado = p.id;
    // Antes de enviarlo se guarda, por si se va la señal o se cierra la página a medio camino
    const enCola = conSupabase && await guardarEnCola(p);
    const listo = (tipoMensaje, texto) => { caja.guardar("ultimo_reporte", Date.now()); terminar(tipoMensaje, texto); };
    try {
      const r = await almacen.enviar(p, enCola ? guardarEnCola : () => {});
      if (enCola) await quitarDeCola(p.id);
      listo("bien", gracias + (r.sinFoto ? " La foto no se pudo subir." : ""));
      await cargarReportes();
    } catch (e) {
      const cuando = e.sinRed ? " Se enviará cuando vuelva la señal." : " Se enviará en unos minutos.";
      if (p.avisado) {
        listo("bien", gracias + (enCola ? " La foto quedó guardada." + cuando : " La foto no se pudo subir."));
        await cargarReportes();
      } else if (esPasajero(e) && enCola) {
        listo("espera", porQueFallo(e) + " Tu reporte quedó guardado en este celular." + cuando);
      } else {
        // La base no aceptó los datos, o el celular no pudo guardarlo: no se borra lo escrito
        if (enCola) await quitarDeCola(p.id);
        decir("mensaje-reporte", "mal", porQueFallo(e) + (esPasajero(e) ? " No cierres la página e intenta otra vez en unos minutos." : ""));
      }
    } finally {
      enCurso.delete(p.id);
      boton.disabled = false;
      pintarPendientes();
    }
  }

  // Explica en palabras simples por qué no se pudo enviar algo
  function porQueFallo(e) {
    if (e.sinRed) return "No hay señal.";
    if (e.estado === 429) return "Hay demasiados envíos en este momento.";
    if (esPasajero(e)) return "El servicio no responde.";
    return "No se pudo enviar. Revisa los datos e intenta otra vez.";
  }

  /* ========== 10. DIBUJAR UN CANAL QUE FALTA EN EL MAPA ========== */
  /*
    OpenStreetMap no tiene todos los canales ni las quebradas. Aquí cualquiera dibuja el que falta:
    toca el mapa por donde pasa el agua, dice qué es y lo envía. Lo ven todos cuando un moderador lo
    aprueba en el panel. Mientras tanto, solo lo ve quien lo dibujó.
  */

  const formularioCanal = $("canal"), ventanaCanal = $("canal-ventana"), camposCanal = formularioCanal.elements;
  const MAXIMO_PUNTOS = 100;          // lo mismo que acepta la base (supabase.sql)
  const LARGO_MINIMO = 15;            // metros
  const dibujando = () => ventanaAbierta === ventanaCanal;
  let puntos = caja.leer("canal_a_medias");                    // lo que quedó a medio dibujar
  if (!puntosValidos(puntos)) puntos = [];
  let trazo = null, pasoCanal = 1, idCanal = null, ultimoCanal = null;

  // Los que se dibujaron en este celular. Si pasa un mes y nadie lo aprobó, se deja de mostrar.
  const misCanales = () => (caja.leer("mis_canales") || []).filter((c) => TIPO_DE_CAUCE[c.tipo] && lineaValida(c.puntos) && (!conSupabase || Date.now() - c.cuando < 30 * 24 * 3600 * 1000));

  function abrirCanal(evento) {
    if (ventanaAbierta) return;
    if (pasoCanal === "fin") pasoCanal = 1;
    decir("mensaje-canal");
    mostrarVentana(ventanaCanal, $("mapa-canal"), evento);
    if (mapa) prepararMapaParaDibujar();
    irAPasoCanal(pasoCanal);
    actualizarFlotante();
  }

  function prepararMapaParaDibujar() {
    mapa.closePopup();
    $("lienzo").classList.add("dibujando");                  // los ríos y reportes no responden: cada toque es un punto
    mapa.doubleClickZoom.disable();                          // dos toques rápidos son dos puntos, no un acercamiento
    if (!mapa.hasLayer(capas.rios)) document.querySelector('[data-capa="rios"]').click();        // para no dibujar uno que ya está
    if (puntos.length > 1) encuadrarTrazo();
    else if (mapa.getZoom() < CERCA) { const c = mapa.getCenter(); llevarMapa(c.lat, c.lng, CERCA); }
    pintarTrazo();
  }
  function dejarDeDibujar() {
    if (pasoCanal === "fin") { pasoCanal = 1; decir("mensaje-canal"); }
    if (trazo) { trazo.remove(); trazo = null; }
    $("lienzo").classList.remove("dibujando");
    if (mapa) mapa.doubleClickZoom.enable();
  }

  // Lo que pasó al enviar. En un celular chico queda abajo: se baja hasta donde se lea.
  function decirCanal(tipoMensaje, texto) {
    decir("mensaje-canal", tipoMensaje, texto);
    if (texto) $("mensaje-canal").scrollIntoView({ block: "nearest" });
  }
  function errorCanal(texto) {
    $("error-canal").textContent = texto || "";
    $("error-canal").hidden = !texto;
  }

  function ponerPunto(lat, lon) {
    if (pasoCanal !== 1) return;
    if (!enLaZona(lat, lon)) { errorCanal("Ese punto está fuera de la zona de Puerto López."); return; }
    if (puntos.length >= MAXIMO_PUNTOS) { errorCanal("Ya son muchos puntos. Envía este dibujo y sigue con otro."); return; }
    const nuevo = [+lat.toFixed(5), +lon.toFixed(5)], ultimo = puntos[puntos.length - 1];
    if (ultimo && largoDe([ultimo, nuevo]) < 2) return;      // tocó dos veces lo mismo
    errorCanal();
    puntos.push(nuevo);
    pintarTrazo();
    if (mapa) {                                              // si llegó al borde, el mapa se corre para seguir
      const { x, y } = mapa.getSize();
      mapa.panInside(nuevo, { paddingTopLeft: [x * .2, y * .2], paddingBottomRight: [x * .2, Math.min(100, y * .35)] });
    }
  }
  function borrarPuntos(cuantos) {
    puntos.splice(-cuantos);
    errorCanal();
    pintarTrazo();
  }

  // Lo que falta en cada paso, o null
  function faltaEnCanal(n) {
    if (n === 1 && puntos.length < 2) return "Toca el mapa por donde pasa el agua: al menos dos puntos.";
    if (n === 1 && largoDe(puntos) < LARGO_MINIMO) return "El dibujo es muy corto. Sigue hasta donde termina.";
    if (n === 2 && !camposCanal.tipo.value) return "Elige qué es.";
    return null;
  }

  function pintarTrazo() {
    caja.guardar("canal_a_medias", puntos);
    $("canal-texto").textContent = !puntos.length ? "Toca el mapa donde empieza el canal."
      : puntos.length === 1 ? "Ahora toca por donde sigue, punto por punto."
      : "Van " + largoEnPalabras(puntos) + ". Sigue tocando hasta donde termina.";
    $("canal-botones").hidden = !puntos.length || pasoCanal !== 1;
    formularioCanal.classList.toggle("falta", !!faltaEnCanal(pasoCanal));
    pintarGuia();
    if (!mapa || !dibujando()) return;
    const L = window.L;
    if (trazo) trazo.remove();
    trazo = L.featureGroup([
      L.polyline(puntos, { color: "#fff", weight: 11, interactive: false }),
      L.polyline(puntos, { color: "#ff6b4a", weight: 6, interactive: false, className: "trazo-linea" }),
      ...puntos.map((p, i) => L.circleMarker(p, {
        radius: i === puntos.length - 1 ? 10 : 6, color: i === puntos.length - 1 ? "#fff" : "#ff6b4a", weight: 3,
        fillColor: i === puntos.length - 1 ? "#ff6b4a" : "#fff", fillOpacity: 1, interactive: false, className: "trazo-punto"
      }))
    ]).addTo(mapa);
  }
  function encuadrarTrazo() {
    if (puntos.length) mapa.fitBounds(window.L.latLngBounds(puntos).pad(.25), { maxZoom: 17, animate: false });
  }

  // n es 1, 2 o "fin"
  function irAPasoCanal(n) {
    const fin = n === "fin";
    formularioCanal.classList.toggle("hacia-atras", n < pasoCanal);
    pasoCanal = n;
    formularioCanal.dataset.paso = n;
    for (const el of formularioCanal.querySelectorAll(".paso")) el.hidden = Number(el.dataset.paso) !== n;
    $("canal-final").hidden = $("ver-canal").hidden = !fin;
    $("canal-siguiente").hidden = n !== 1;
    $("enviar-canal").hidden = n !== 2;
    $("canal-atras").disabled = n !== 2;
    $("canal-cual").textContent = fin ? "Listo" : "Paso " + n + " de 2";
    [...$("canal-avance").children].forEach((el, i) => el.classList.toggle("hecho", fin || i < n));
    errorCanal();
    if (!fin) pintarTrazo();
    if (fin) $("ver-canal").focus(); else formularioCanal.querySelector(".paso:not([hidden]) .paso-titulo").focus({ preventScroll: true });
  }
  function canalSiguiente() {
    const falta = faltaEnCanal(1);
    if (falta) errorCanal(falta); else irAPasoCanal(2);
  }

  function puntoDondeEstoy() {
    errorCanal();
    pedirUbicacion($("canal-ubicacion"), (lat, lon) => {
      if (!enLaZona(lat, lon)) { ponerPunto(lat, lon); return; }
      if (mapa) llevarMapa(lat, lon, Math.max(mapa.getZoom(), CERCA + 1));
      ponerPunto(lat, lon);
    }, (motivo) => errorCanal(motivo + " Toca el mapa."));
  }

  async function enviarCanal(evento) {
    evento.preventDefault();
    if (pasoCanal === "fin") return;
    if (pasoCanal === 1) { canalSiguiente(); return; }
    if (faltaEnCanal(1)) { irAPasoCanal(1); errorCanal(faltaEnCanal(1)); return; }
    if (faltaEnCanal(2)) { decirCanal("mal", faltaEnCanal(2)); camposCanal.tipo[0].focus(); return; }
    const nombre = camposCanal.nombre.value.trim().replace(/\s+/g, " ");
    if (nombre.length === 1) { decirCanal("mal", "Escribe el nombre completo, o déjalo vacío."); camposCanal.nombre.focus(); return; }

    // El número es el mismo aunque se intente varias veces: así no se duplica
    idCanal = idCanal || idNuevo();
    const cauce = { id: idCanal, tipo: camposCanal.tipo.value, nombre: nombre || null, puntos };
    const terminar = () => {
      if (!camposCanal.sitio.value) caja.guardar("mis_canales", [...misCanales(), { ...cauce, cuando: Date.now() }].slice(-20));
      ultimoCanal = cauce;
      puntos = []; idCanal = null;
      caja.guardar("canal_a_medias", puntos);
      formularioCanal.reset();
      irAPasoCanal("fin");
      decirCanal("bien", conSupabase ? "Gracias. Un moderador lo va a revisar. Cuando lo apruebe, lo verán todos." : "Listo. Tu dibujo ya está en el mapa de este celular.");
      pintarRios();
    };
    if (camposCanal.sitio.value) { terminar(); return; }     // el campo trampa: lo llenó un programa
    const faltan = faltanSegundos("ultimo_canal");
    if (faltan) { decirCanal("mal", "Espera " + faltan + " segundos para enviar otro dibujo."); return; }

    const boton = $("enviar-canal");
    boton.disabled = true;
    decirCanal("espera", "Enviando…");
    try {
      await almacen.dibujar(cauce);
      caja.guardar("ultimo_canal", Date.now());
      terminar();
    } catch (e) {
      decirCanal("mal", porQueFallo(e) + (esPasajero(e) ? " Tu dibujo no se borró: intenta otra vez en unos minutos." : ""));
    } finally {
      boton.disabled = false;
    }
  }

  function verCanal() {
    cerrarVentana(() => {
      $("mapa-casa").scrollIntoView({ block: "center" });
      if (!mapa) return;
      mapa.fitBounds(window.L.latLngBounds(ultimoCanal.puntos).pad(.3), { maxZoom: 17, animate: false });
      const toque = toquesDeCauces.get(ultimoCanal.id);
      if (toque) toque.openPopup();                          // dice que falta que lo aprueben
    });
  }

  /* ========== 11. FOTOS ========== */

  const PESO_MAXIMO = 480000;         // la base de datos acepta hasta 512000

  // Dibuja la foto más chica en un lienzo y la guarda como JPEG.
  // Al redibujarla se borran los datos ocultos, como el lugar donde se tomó (EXIF).
  function achicar(imagen, lado, calidad) {
    const escala = Math.min(1, lado / Math.max(imagen.naturalWidth, imagen.naturalHeight));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.max(1, Math.round(imagen.naturalWidth * escala));
    lienzo.height = Math.max(1, Math.round(imagen.naturalHeight * escala));
    const dibujo = lienzo.getContext("2d");
    dibujo.fillStyle = "#fff";
    dibujo.fillRect(0, 0, lienzo.width, lienzo.height);
    dibujo.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    return new Promise((listo, fallo) => lienzo.toBlob((b) => (b ? listo(b) : fallo(new Error("Foto ilegible"))), "image/jpeg", calidad));
  }

  // Devuelve la foto grande (hasta 1280 px) y la miniatura para la lista
  async function comprimirFoto(archivo) {
    const direccionTemporal = URL.createObjectURL(archivo);
    try {
      const imagen = new Image();
      await new Promise((listo, fallo) => { imagen.onload = listo; imagen.onerror = fallo; imagen.src = direccionTemporal; });
      let grande;
      // Se baja la calidad hasta que pese poco. Los dos últimos pasos casi nunca hacen falta.
      for (const [lado, calidad] of [[1280, 0.7], [1280, 0.55], [1280, 0.4], [960, 0.4], [640, 0.4]]) {
        grande = await achicar(imagen, lado, calidad);
        if (grande.size <= PESO_MAXIMO) break;
      }
      return { grande, mini: await achicar(imagen, 160, 0.6) };
    } finally {
      URL.revokeObjectURL(direccionTemporal);
    }
  }

  async function elegirFoto() {
    const archivo = $("foto").files[0];
    if (!archivo) return;
    mostrarError("foto");
    $("enviar-reporte").disabled = true;      // que no se envíe antes de estar lista
    try {
      fotoLista = await comprimirFoto(archivo);
      URL.revokeObjectURL($("foto-imagen").src);
      $("foto-imagen").src = URL.createObjectURL(fotoLista.grande);
      $("vista-previa").hidden = false;
      $("boton-foto").hidden = true;
    } catch {
      quitarFoto();
      mostrarError("foto", "No pudimos leer esa foto. Prueba con otra.");
    } finally {
      $("enviar-reporte").disabled = false;
    }
  }

  function quitarFoto() {
    fotoLista = null;
    $("foto").value = "";
    $("vista-previa").hidden = true;
    $("boton-foto").hidden = false;
    mostrarError("foto");
  }

  /* ========== 12. REPORTES QUE ESPERAN SEÑAL ========== */

  /*
    Se guardan en IndexedDB, un almacén del navegador donde sí caben las fotos.
    Se intenta enviarlos al abrir la página, cuando vuelve la señal y cada minuto.
  */
  const TRES_DIAS = 3 * 24 * 60 * 60 * 1000;
  const enCurso = new Set();          // los que se están enviando en este momento
  let vaciando = false, hayPendientes = false;

  function almacenCola(modo, accion) {
    return new Promise((listo, fallo) => {
      const pedido = indexedDB.open("plad", 1);
      pedido.onupgradeneeded = () => pedido.result.createObjectStore("cola", { keyPath: "id" });
      pedido.onerror = () => fallo(pedido.error);
      pedido.onsuccess = () => {
        try {
          const bd = pedido.result, t = bd.transaction("cola", modo);
          const r = accion(t.objectStore("cola"));
          t.oncomplete = () => { bd.close(); listo(r.result); };
          t.onabort = () => { bd.close(); fallo(t.error); };
        } catch (e) { fallo(e); }
      };
    });
  }
  async function cambiarFoto(p, cambiar) {
    return p.foto ? { ...p, foto: { grande: await cambiar(p.foto.grande), mini: await cambiar(p.foto.mini) } } : p;
  }
  // En la cola la foto se guarda como bytes sueltos, no como Blob: el iPhone en modo privado no
  // acepta guardar un Blob, y Firefox lo deja vacío cuando el reporte se vuelve a escribir.
  // Si el navegador no deja guardar nada, estas tres no fallan: guardarEnCola devuelve false.
  const guardarEnCola = (p) => cambiarFoto(p, (foto) => foto.arrayBuffer())
    .then((dato) => almacenCola("readwrite", (c) => c.put(dato)))
    .then(() => true, () => false);
  const quitarDeCola = (id) => almacenCola("readwrite", (c) => c.delete(id)).catch(() => {});
  const verCola = () => almacenCola("readonly", (c) => c.getAll())
    .then((lista) => Promise.all(lista.map((p) => cambiarFoto(p, (bytes) => new Blob([bytes], { type: "image/jpeg" })))))
    .catch(() => []);

  async function pintarPendientes() {
    const lista = (await verCola()).filter((p) => !enCurso.has(p.id));
    hayPendientes = lista.length > 0;
    $("pendientes").hidden = !hayPendientes;
    $("pendientes-lista").replaceChildren(...lista.map((p) =>
      crear("li", null, (p.avisado ? "La foto de " : p.reporte.tipo + ": ") + p.reporte.calle)));
  }

  async function enviarPendientes() {
    if (!conSupabase || vaciando) return;
    vaciando = true;
    const calles = (lista) => lista.map((p) => p.reporte.calle).join(", ");
    const enviados = [], rechazados = [], vencidos = [];
    let faltoFoto = false;
    for (const p of (await verCola()).sort((a, b) => a.guardado - b.guardado)) {
      if (enCurso.has(p.id)) continue;
      // Avisar de una calle inundada hace más de tres días ya no ayuda a nadie
      if (Date.now() - p.guardado > TRES_DIAS) { await quitarDeCola(p.id); if (!p.avisado) vencidos.push(p); continue; }
      try {
        const r = await almacen.enviar(p, guardarEnCola);
        enviados.push(p);
        faltoFoto = faltoFoto || r.sinFoto;
      } catch (e) {
        if (esPasajero(e)) break;     // todavía no se puede: queda para después
        rechazados.push(p);
      }
      await quitarDeCola(p.id);
    }
    vaciando = false;
    await pintarPendientes();
    if (enviados.length) cargarReportes();
    avisar([
      enviados.length && "Listo: ya se envió lo que tenías guardado (" + calles(enviados) + ")." + (faltoFoto ? " Alguna foto no se pudo subir." : ""),
      rechazados.length && "No se pudo enviar lo que tenías guardado (" + calles(rechazados) + "). Escríbelo otra vez.",
      vencidos.length && "Pasaron más de tres días sin señal y ya no se envió: " + calles(vencidos) + "."
    ].filter(Boolean).join(" "), rechazados.length || vencidos.length ? "mal" : "bien");
  }

  /* ========== 13. EMERGENCIA ========== */

  // Los albergues salen siempre de datos.json, porque son datos verificados
  const albergues = () => ((manual().emergencia || {}).albergues || []).filter((a) => a && a.nombre);
  // Con Supabase manda la tabla "emergencia"; sin Supabase, datos.json
  const emergencia = () => estado.alertaTocada || estado.emergencia || manual().emergencia || {};

  function detalleAlbergue(a, claseBoton) {
    return [
      crear("strong", { class: "ventana-titulo" }, a.nombre),
      a.direccion && crear("p", null, a.direccion),
      a.capacidad && crear("p", null, "Capacidad: " + a.capacidad + " personas"),
      tieneLugar(a) &&
        crear("a", { class: claseBoton || "", href: comoLlegar(a), target: "_blank", rel: "noopener" }, claseBoton && icono("ruta"), "Cómo llegar")
    ];
  }

  async function cargarEmergencia() {
    if (!conSupabase) return;
    const r = await leerAlmacen("emergencia");
    estado.emergencia = r.datos;
    if (!r.viejo) estado.alertaTocada = null;
    pintarEmergencia();
    pintarCompartir();
    irAlDestino();
  }

  function pintarEmergencia() {
    const e = emergencia(), activa = e.activa === true;
    $("emergencia").hidden = !activa;
    $("menu-emergencia").hidden = !activa;
    // La portada se achica: con una emergencia, lo primero que se ve es la caja roja
    document.body.classList.toggle("en-emergencia", activa);
    if (!activa) return;
    $("emergencia-titulo").textContent = e.titulo || "Hay una emergencia en Puerto López";
    $("emergencia-mensaje").textContent = e.mensaje || "Sigue las indicaciones de las autoridades.";
    const lista = albergues();
    $("emergencia-albergues").replaceChildren(...(lista.length
      ? lista.map((a) => crear("li", null, detalleAlbergue(a, "boton boton-ruta")))
      : [crear("li", null, "Todavía no hay albergues publicados. Llama al 911 para saber a dónde ir.")]));
    const cerradas = estado.reportes.filter((r) => r.gravedad === 3);
    $("emergencia-calles").replaceChildren(...(cerradas.length
      ? cerradas.map((r) => crear("li", null, crear("strong", null, r.calle), r.tipo + ", " + haceCuanto(r.creado)))
      : [crear("li", null, estado.hayReportes ? "Nadie ha reportado calles sin paso."
          : estado.hayReportes === false ? "No pudimos cargar los reportes. Pregunta antes de salir." : "Buscando reportes…")]));
  }

  /* ========== 14. SERVICIOS Y TURISMO ========== */

  // "8:00" → "08:00". Si no parece una hora, devuelve null.
  const arreglarHora = (t) => (/^(([01]?\d|2[0-3]):[0-5]\d|24:00)$/.test(t || "") ? t.padStart(5, "0") : null);

  // El corte en curso o el siguiente. Los que ya terminaron no se muestran.
  function proximoCorte(servicio) {
    const ya = textoFechaHora(ahora());
    return listaManual("cortes")
      .filter((c) => c && c.servicio === servicio && /^\d{4}-\d{2}-\d{2}$/.test(c.fecha) && arreglarHora(c.desde) && arreglarHora(c.hasta))
      .map((c) => {
        const desde = arreglarHora(c.desde), hasta = arreglarHora(c.hasta);
        // Si termina "antes" de empezar, es que pasa de la medianoche
        const diaFin = hasta > desde ? c.fecha : sumarDias(c.fecha, 1);
        return { ...c, desde, hasta, inicio: c.fecha + "T" + desde, fin: diaFin + "T" + hasta, enCurso: c.fecha + "T" + desde <= ya };
      })
      .filter((c) => c.fin > ya)
      .sort((a, b) => (a.inicio < b.inicio ? -1 : 1))[0];
  }

  function pintarCorte(servicio, nombre, nombreIcono) {
    const c = proximoCorte(servicio);
    const dato = !c ? "Sin cortes publicados"
      : c.enCurso ? "Corte ahora, hasta las " + c.hasta
      : nombreDia(c.fecha) + (["Hoy", "Mañana"].includes(nombreDia(c.fecha)) ? "" : " " + fechaCorta(c.fecha)) + ", de " + c.desde + " a " + c.hasta;
    return crear("article", { class: "ficha corte-" + servicio + (c && c.enCurso ? " corte-ahora" : "") },
      crear("span", { class: "corte-dibujo" }, icono(nombreIcono)),
      crear("p", { class: "ficha-titulo" }, nombre),
      crear("p", { class: "corte-dato" }, dato),
      c && c.sectores && crear("p", { class: "ficha-detalle" }, "Sectores: " + c.sectores));
  }

  function pintarServicios() {
    if (!estado.manual) return;
    const deTurno = listaManual("farmacias_turno").filter((f) => f && f.nombre && f.desde <= hoy() && f.hasta >= hoy());
    $("farmacia").replaceChildren(
      crear("p", { class: "farmacia-titulo" }, icono("farmacia"), "Farmacia de turno hoy"),
      ...(deTurno.length
        ? deTurno.map((f) => crear("div", { class: "farmacia-local" },
            crear("div", null,
              crear("p", { class: "farmacia-nombre" }, f.nombre),
              f.direccion && crear("p", null, f.direccion),
              f.horario && crear("p", null, "Horario: " + f.horario)),
            botonLlamar(f.telefono)))
        : [crear("p", null, "Todavía no está publicada. Pregunta en la farmacia más cercana.")]));

    $("cortes").replaceChildren(pintarCorte("luz", "Luz", "luz"), pintarCorte("agua", "Agua", "agua"));

    const fuentes = listaManual("fuentes_cortes").filter((f) => f && f.nombre && enlaceSeguro(f.url));
    $("fuentes-cortes").replaceChildren(...(fuentes.length ? ["Confirma siempre en la fuente oficial: "] : []),
      ...fuentes.flatMap((f, i) => [i ? ", " : "", crear("a", { href: f.url, target: "_blank", rel: "noopener" }, f.nombre)]));

    const telefonos = listaManual("telefonos").filter((t) => t && t.nombre && soloNumeros(t.numero));
    if (!telefonos.length) telefonos.push({ nombre: "ECU 911: emergencias", numero: "911" });
    $("telefonos").replaceChildren(...telefonos.map((t) =>
      crear("li", { class: "telefono" }, crear("span", { class: "telefono-nombre" }, t.nombre), botonLlamar(t.numero))));

    const fecha = manual().actualizado;
    $("manual-fecha").textContent = /^\d{4}-\d{2}-\d{2}$/.test(fecha || "") ? "Servicios revisados el " + fechaCorta(fecha) + "." : "";
  }

  function pintarTurismo() {
    if (!estado.manual) return;
    const lugares = listaManual("turismo").filter((t) => t && t.titulo);
    $("turismo").hidden = !lugares.length;
    $("turismo-lista").replaceChildren(...lugares.map((t) => crear("article", { class: "turismo-lugar" },
      crear("span", { class: "turismo-dibujo" }, icono(dibujoDelLugar(simplificar(t.titulo)))),
      crear("h3", null, t.titulo), crear("p", null, t.texto))));
  }
  // El dibujo se elige por una palabra del título
  const dibujoDelLugar = (titulo) => (/ballena/.test(titulo) ? "ballena" : /isla/.test(titulo) ? "isla"
    : /playa|frailes/.test(titulo) ? "playa" : /mar|bote|pesca/.test(titulo) ? "bote" : "lugar");

  /* ========== 15. DIRECTORIO ========== */

  const CATEGORIAS = ["Mototaxi", "Pescado y mariscos", "Gasfitero", "Electricista", "Tienda", "Restaurante", "Hospedaje", "Tours", "Otro"];
  const DIBUJO_CATEGORIA = { Mototaxi: "mototaxi", "Pescado y mariscos": "pescado", Gasfitero: "llave", Electricista: "luz", Tienda: "tienda", Restaurante: "restaurante", Hospedaje: "cama", Tours: "bote" };
  let categoriaElegida = "";

  // "Gasfitería" → "gasfiteria": para que la búsqueda no dependa de tildes ni mayúsculas
  const simplificar = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  async function cargarNegocios() {
    const r = await leerAlmacen("negocios");
    estado.negocios = Array.isArray(r.datos) ? r.datos : [];
    estado.faltanNegocios = r.datos ? "" : "No pudimos cargar todos los negocios. " + queHacer(r);
    pintarDirectorio();
  }

  // Los de datos.json más los que aprobaron los moderadores, por orden alfabético
  const enOrden = new Intl.Collator("es");
  const todosLosNegocios = () => [...listaManual("directorio"), ...estado.negocios]
    .filter((n) => n && n.nombre)
    .sort((a, b) => enOrden.compare(a.nombre, b.nombre));

  function pintarDirectorio() {
    const negocios = todosLosNegocios();
    const usadas = CATEGORIAS.filter((c) => negocios.some((n) => n.categoria === c));
    if (!usadas.includes(categoriaElegida)) categoriaElegida = "";
    $("directorio-filtros").hidden = !negocios.length;
    $("categorias").replaceChildren(...["", ...usadas].map((c) => crear("button", {
      type: "button", class: "pastilla", "aria-pressed": String(c === categoriaElegida),
      onclick: () => { categoriaElegida = c; pintarDirectorio(); $("categorias").querySelector('[aria-pressed="true"]').focus(); }
    }, c || "Todos")));

    const buscado = simplificar($("buscar-negocio").value.trim());
    const encontrados = negocios.filter((n) => (!categoriaElegida || n.categoria === categoriaElegida) &&
      simplificar(n.nombre + " " + n.categoria + " " + (n.detalle || "")).includes(buscado));
    const cuantos = !negocios.length ? "Todavía no hay negocios en la lista. Inscribe el tuyo: es gratis."
      : !encontrados.length ? "No encontramos negocios con esa búsqueda."
      : encontrados.length === 1 ? "1 negocio" : encontrados.length + " negocios";
    $("directorio-nota").textContent = !estado.faltanNegocios ? cuantos
      : negocios.length ? cuantos + ". " + estado.faltanNegocios : estado.faltanNegocios;

    $("negocios-lista").replaceChildren(...encontrados.map((n) => {
      const whatsapp = enlaceWhatsApp(n.telefono);
      return crear("li", { class: "negocio" },
        crear("p", { class: "negocio-nombre" }, n.nombre),
        crear("p", { class: "negocio-categoria" }, icono(DIBUJO_CATEGORIA[n.categoria] || "otro"), n.categoria),
        n.detalle && crear("p", null, n.detalle),
        n.soloAqui && crear("p", { class: "nota" }, "De demostración: solo se ve en este celular."),
        crear("div", { class: "negocio-botones" },
          whatsapp && crear("a", { class: "boton boton-whatsapp", href: whatsapp, target: "_blank", rel: "noopener" }, icono("whatsapp"), "WhatsApp"),
          botonLlamar(n.telefono, "boton-claro")));
    }));
  }

  async function inscribirNegocio(evento) {
    evento.preventDefault();
    const campos = evento.target.elements;
    const negocio = {
      nombre: campos.nombre.value.trim(), categoria: campos.categoria.value,
      telefono: campos.telefono.value.trim(), detalle: campos.detalle.value.trim() || null
    };
    const digitos = soloNumeros(negocio.telefono).replace("+", "").length;
    const falta = negocio.nombre.length < 2 ? ["Escribe el nombre del negocio.", campos.nombre]
      : !negocio.categoria ? ["Elige una categoría.", campos.categoria]
      : digitos < 7 || digitos > 13 || !/^\+?[\d ()-]+$/.test(negocio.telefono) ? ["Escribe un teléfono válido, solo con números.", campos.telefono] : null;
    if (falta) { decir("mensaje-negocio", "mal", falta[0]); falta[1].focus(); return; }
    const gracias = conSupabase ? "Recibido. Un moderador lo revisará antes de publicarlo." : "Guardado solo en este celular, porque la página está en modo de demostración.";
    if (campos.sitio.value) { evento.target.reset(); decir("mensaje-negocio", "bien", gracias); return; }
    const faltan = faltanSegundos("ultimo_negocio");
    if (faltan) { decir("mensaje-negocio", "mal", "Espera " + faltan + " segundos para inscribir otro."); return; }

    decir("mensaje-negocio", "espera", "Enviando…");
    try {
      await almacen.inscribir(negocio);
      caja.guardar("ultimo_negocio", Date.now());
      evento.target.reset();
      decir("mensaje-negocio", "bien", gracias);
      if (!conSupabase) await cargarNegocios();
    } catch (e) {
      decir("mensaje-negocio", "mal", porQueFallo(e) + (esPasajero(e) ? " Intenta otra vez en unos minutos." : ""));
    }
  }

  /* ========== 16. COMPARTIR POR WHATSAPP ========== */

  // Aquí sí van emojis: es un mensaje de WhatsApp, no la página
  function textoParaCompartir() {
    const e = emergencia(), m = nivelMar(), l = nivelLluvia();
    const lineas = ["*Puerto López al Día*", fechaLarga(ahora()), ""];
    if (e.activa === true) {
      lineas.push("🚨 *EMERGENCIA: " + (e.titulo || "Puerto López") + "*");
      if (e.mensaje) lineas.push(e.mensaje);
      lineas.push("");
    }
    if (m.nivel) lineas.push("🌊 Mar: *" + N.NOMBRE[m.nivel] + "*. Olas hasta " + metros(m.maxOla));
    if (l.nivel) lineas.push("🌧️ Lluvia: *" + N.NOMBRE[l.nivel] + "*. " + milimetros(Math.max(l.pasada || 0, l.proxima || 0)) + " en 24 h");
    const temperatura = estado.clima && !estado.clima.viejo && estado.clima.datos.current && estado.clima.datos.current.temperature_2m;
    if (esNumero(temperatura)) lineas.push("🌡️ Temperatura: " + grados(temperatura));
    const cerradas = estado.reportes.filter((r) => r.gravedad === 3).slice(0, 5);
    if (cerradas.length) lineas.push("", "🚧 *Calles sin paso:*", ...cerradas.map((r) => "- " + r.calle + " (" + r.tipo + ")"));
    lineas.push("", "Información orientativa. Emergencias: 911", location.origin + location.pathname);
    return lineas.join("\n").replace(/\u00a0/g, " ");
  }
  function pintarCompartir() {
    $("compartir").href = "https://wa.me/?text=" + encodeURIComponent(textoParaCompartir());
  }

  /* ========== 17. ALERTAS EN ESTE CELULAR ========== */
  /*
    Quien activa las alertas queda anotado en la tabla push_suscripciones. Las envía
    scripts/alertas.mjs desde GitHub y las muestra sw.js, aunque la página esté cerrada.
  */

  const conAlertas = conSupabase && !!C.VAPID_PUBLICA;            // sin Supabase no hay dónde anotarse
  const canalTelegram = enlaceSeguro(C.TELEGRAM_CANAL);
  const recibeAvisos = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  // Los iPad modernos dicen ser una Mac, pero tienen pantalla táctil
  const esIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  // La clave pública es un texto y el navegador la pide en números. Si no mide 65, está mal copiada.
  function claveDeAlertas() {
    try {
      const clave = Uint8Array.from(atob(String(C.VAPID_PUBLICA).trim().replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
      return clave.length === 65 ? clave : null;
    } catch { return null; }
  }

  function ayudaDeAlertas(activas) {
    if (!conAlertas || activas) return "";
    if (!claveDeAlertas()) return "Las alertas al celular todavía no funcionan: VAPID_PUBLICA está mal copiada en js/config.js (README.md, paso 4).";
    if (!recibeAvisos && esIphone && !navigator.standalone) return "En iPhone, primero pon esta página en tu pantalla de inicio: toca Compartir y luego Agregar a pantalla de inicio (en los más nuevos dice «Agregar a Inicio»). Deja prendido «Abrir como app web». Después ábrela desde el ícono nuevo y activa aquí las alertas.";
    if (!recibeAvisos) return "Este navegador no puede recibir alertas. Abre la página en Chrome" + (canalTelegram ? " o únete al canal de Telegram." : ".");
    if (Notification.permission === "denied") return "Los avisos de esta página están bloqueados. Permite las notificaciones en el ícono que está junto a la dirección, o en los ajustes del celular, y toca «Activar alertas».";
    return "";
  }

  function pintarAlertas(activas) {
    const boton = $("activar-alertas"), ayuda = $("alertas-ayuda");
    $("alertas").hidden = $("menu-alertas").hidden = !conAlertas && !canalTelegram;
    $("ir-a-alertas").hidden = $("alertas").hidden || activas;
    boton.hidden = !conAlertas || !recibeAvisos || !claveDeAlertas();
    boton.disabled = activas;
    boton.classList.toggle("activadas", activas);
    boton.replaceChildren(icono(activas ? "visto" : "campana"), activas ? "Alertas activadas" : "Activar alertas");
    $("desactivar-alertas").hidden = !activas;
    $("canal-telegram").hidden = !canalTelegram;
    if (canalTelegram) $("canal-telegram").href = canalTelegram;
    ayuda.textContent = ayudaDeAlertas(activas);
    ayuda.hidden = !ayuda.textContent;
  }

  // Anota este celular en la base. Como la base no deja leer la lista, el celular recuerda
  // que ya se anotó. Si se repite, la base responde "ya existe" y no pasa nada.
  async function anotarCelular(suscripcion) {
    const { endpoint, keys } = suscripcion.toJSON();
    await supabase("/rest/v1/push_suscripciones", conDatos("POST", { endpoint, p256dh: keys.p256dh, auth: keys.auth }))
      .catch((e) => { if (!yaExiste(e)) throw e; });
    caja.guardar("alertas", { endpoint, momento: Date.now() });
  }

  // Si quien administra cambia la clave, las suscripciones hechas con la anterior ya no sirven
  function mismaClave(suscripcion) {
    const usada = suscripcion.options && suscripcion.options.applicationServerKey;
    return !usada || String(new Uint8Array(usada)) === String(claveDeAlertas());
  }

  async function suscribir(registro) {
    let suscripcion = await registro.pushManager.getSubscription();
    if (suscripcion && !mismaClave(suscripcion)) { await suscripcion.unsubscribe(); suscripcion = null; }
    if (!suscripcion) suscripcion = await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveDeAlertas() });
    await anotarCelular(suscripcion);
  }

  async function activarAlertas() {
    $("activar-alertas").disabled = true;
    decir("mensaje-alertas", "espera", "Activando…");
    try {
      const permiso = await Notification.requestPermission();
      if (permiso !== "granted") {
        pintarAlertas(false);
        decir("mensaje-alertas", "mal", permiso === "denied" ? "" : "Falta tu permiso. Toca «Activar alertas» y luego «Permitir».");
        return;
      }
      await navigator.serviceWorker.register("sw.js");
      const registro = await navigator.serviceWorker.ready;
      await suscribir(registro);
      pintarAlertas(true);
      decir("mensaje-alertas", "bien", "Listo. Este celular recibirá las alertas.");
      // Un aviso de muestra, para que la persona lo reconozca y sepa que sí se ven
      await registro.showNotification("Alertas activadas", {
        body: "Así se verán los avisos de Puerto López.", tag: "muestra", icon: "icono-192.png", badge: "insignia-96.png", data: { url: "./#alertas" }
      }).catch(() => {});
    } catch (error) {
      console.warn("No se activaron las alertas:", error);
      pintarAlertas(false);
      decir("mensaje-alertas", "mal", "No se pudieron activar. " + queHacer(error));
    }
  }

  // Al darse de baja, el servicio de avisos responde "ya no existe" y el script borra el celular de la lista
  async function desactivarAlertas() {
    try {
      const registro = await navigator.serviceWorker.getRegistration();
      const suscripcion = registro && await registro.pushManager.getSubscription();
      if (suscripcion) await suscripcion.unsubscribe();
      caja.guardar("alertas", null);
      pintarAlertas(false);
      decir("mensaje-alertas", "bien", "Listo. Este celular ya no recibirá alertas.");
      $("activar-alertas").focus();
    } catch {
      decir("mensaje-alertas", "mal", "No se pudo. Intenta otra vez.");
    }
  }

  // Al abrir la página: ¿este celular ya las tenía activadas?
  async function iniciarAlertas() {
    pintarAlertas(false);
    if (!conAlertas || !recibeAvisos || !claveDeAlertas() || Notification.permission !== "granted") return;
    const registro = await navigator.serviceWorker.getRegistration();
    const suscripcion = registro && await registro.pushManager.getSubscription();
    if (!suscripcion) return;
    const anotado = caja.leer("alertas") || {}, yaEstaba = anotado.endpoint === suscripcion.endpoint && mismaClave(suscripcion);
    if (yaEstaba) pintarAlertas(true);
    // Una vez por semana se anota de nuevo, por si la lista de la base se borró
    if (yaEstaba && Date.now() - anotado.momento < UNA_SEMANA) return;
    try { await suscribir(registro); pintarAlertas(true); } catch { /* sin señal: se intenta la próxima vez */ }
  }

  // Alguien tocó una alerta: sw.js abre la página y le pasa lo que decía.
  // Si no hay señal para traer los detalles de la emergencia, al menos se muestra ese texto.
  async function alTocarAlerta(alerta) {
    destino = String(alerta.url || "").split("#")[1] || null;
    if (alerta.tag === "emergencia") {
      estado.alertaTocada = { activa: true, titulo: String(alerta.titulo).replace(/^\S*\s*EMERGENCIA:\s*/, ""), mensaje: String(alerta.cuerpo) };
      pintarEmergencia();
      irAlDestino();
    }
    await (Date.now() - ultimaVez < 20000 ? cargaEnCurso : actualizar());
    irAlDestino();
    destino = null;
    if (alerta.tag === "emergencia" && emergencia().activa !== true) avisar("Esa emergencia ya no está activa.", "bien");
  }

  /* ========== 18. ARRANQUE ========== */

  // Quien llega desde una alerta trae "#mar", "#clima" o "#emergencia". Los datos tardan
  // un poco y empujan la página hacia abajo: cuando llegan, se vuelve a esa sección.
  // Si la persona ya tocó la pantalla, no se la mueve.
  let destino = location.hash.slice(1) || null;
  function irAlDestino() {
    const seccion = ["emergencia", "mar", "clima", "alertas"].includes(destino) && $(destino);
    if (seccion && !seccion.hidden) seccion.scrollIntoView({ block: "start", behavior: "instant" });
  }
  for (const gesto of ["pointerdown", "wheel", "keydown"]) window.addEventListener(gesto, () => { destino = null; }, { passive: true });

  function pintarTiempo() {
    pintarCabecera();
    if (window.Escena) pintarEscena();
    pintarMar();
    pintarClima();
    pintarCompartir();
  }
  function pintarTodo() {
    pintarTiempo();
    pintarEmergencia();
    pintarAlbergues();
    pintarServicios();
    pintarDirectorio();
    pintarTurismo();
  }

  // Con mala señal, lo nuevo puede tardar: primero se muestra lo último que quedó guardado
  function pintarGuardado() {
    const leer = (clave) => (caja.leer(clave) || {}).datos;
    const servicios = leer("manual");
    if (servicios) estado.manual = { datos: servicios, viejo: true };
    if (conSupabase) {
      estado.emergencia = leer("emergencia") || null;
      estado.negocios = leer("negocios") || [];
      estado.cauces = leer("cauces") || [];
      if (leer("reportes")) { usarReportes(leer("reportes")); pintarReportes(); }
    }
    if (servicios || estado.emergencia) pintarTodo();
  }

  let ultimaVez = 0, cargaEnCurso = null;
  function actualizar() {
    ultimaVez = Date.now();
    enviarPendientes();
    cargaEnCurso = Promise.all([cargarManual(), cargarTiempo(), cargarEmergencia(), cargarReportes(), cargarNegocios(), cargarCauces()]);
    return cargaEnCurso;
  }
  // Cada minuto y al volver a la página: datos nuevos si pasaron 5 minutos, y lo que falte enviar
  function actualizarSiHaceFalta() {
    if (document.hidden) return;
    if (Date.now() - ultimaVez > 5 * 60000) actualizar();
    else if (hayPendientes) enviarPendientes();
  }

  // Prepara sw.js, que guarda la página para abrirla sin señal
  async function prepararSinConexion() {
    if (!("serviceWorker" in navigator)) return;
    const primeraVez = !navigator.serviceWorker.controller;
    try {
      await navigator.serviceWorker.register("sw.js");
      if (!primeraVez) return;
      const listo = await navigator.serviceWorker.ready;
      listo.active.postMessage({ mosaicos: [...document.querySelectorAll("img.leaflet-tile")].map((i) => i.src) });
    } catch (error) {
      console.warn("La página no se podrá abrir sin señal:", error);
    }
  }

  // Formularios y botones
  formulario.addEventListener("submit", enviarReporte);
  formulario.addEventListener("input", corregir);
  $("portada-reportar").addEventListener("click", abrirVentana);
  $("flotante").addEventListener("click", abrirVentana);
  $("reportar-aqui").addEventListener("click", abrirVentana);
  $("ficha-lugar-quitar").addEventListener("click", quitarLugar);
  $("paso-siguiente").addEventListener("click", pasoSiguiente);
  $("paso-atras").addEventListener("click", () => irAPaso(paso - 1));
  $("cerrar-reportar").addEventListener("click", () => cerrarVentana());
  $("ver-en-el-mapa").addEventListener("click", verEnElMapa);
  for (const cual of [ventana, ventanaCanal]) cual.addEventListener("cancel", (e) => { e.preventDefault(); cerrarVentana(); });      // la tecla Escape
  $("dibujar-canal").addEventListener("click", abrirCanal);
  formularioCanal.addEventListener("submit", enviarCanal);
  formularioCanal.addEventListener("input", () => { if ($("mensaje-canal").dataset.tipo === "mal") decir("mensaje-canal"); formularioCanal.classList.toggle("falta", !!faltaEnCanal(pasoCanal)); });
  $("canal-siguiente").addEventListener("click", canalSiguiente);
  $("canal-atras").addEventListener("click", () => irAPasoCanal(1));
  $("cerrar-canal").addEventListener("click", () => cerrarVentana());
  $("canal-borrar-ultimo").addEventListener("click", () => borrarPuntos(1));
  $("canal-borrar-todo").addEventListener("click", (e) => preguntar(e.currentTarget, "¿Todo? Toca otra vez", () => borrarPuntos(puntos.length)));
  $("canal-ubicacion").addEventListener("click", puntoDondeEstoy);
  $("ver-canal").addEventListener("click", verCanal);
  window.addEventListener("popstate", terminarDeCerrar);
  if (loQueSeVe) for (const cambio of ["resize", "scroll"]) loQueSeVe.addEventListener(cambio, ajustarAlTeclado);
  if (history.state && history.state.reportando) history.replaceState(null, "");            // recargó con la ventana abierta
  // Al elegir con el dedo se pasa solo al paso siguiente. Con el teclado no: se puede estar recorriendo la lista.
  formulario.addEventListener("click", (e) => {
    if (!e.target.closest(".opcion, .gravedad") || e.target.matches("input")) return;
    const donde = paso;
    setTimeout(() => { if (paso === donde && !loQueFalta(donde)) irAPaso(donde + 1); }, 340);
  });
  $("usar-ubicacion").addEventListener("click", usarMiUbicacion);
  $("foto").addEventListener("change", elegirFoto);
  $("quitar-foto").addEventListener("click", quitarFoto);
  $("enviar-pendientes").addEventListener("click", enviarPendientes);
  $("reportes-mas").addEventListener("click", () => {
    verTodos = true;
    pintarReportes();
    document.querySelectorAll(".reporte-abrir")[EN_LISTA].focus();
  });
  $("buscar-negocio").addEventListener("input", pintarDirectorio);
  $("form-negocio").addEventListener("submit", inscribirNegocio);
  $("activar-alertas").addEventListener("click", activarAlertas);
  $("desactivar-alertas").addEventListener("click", desactivarAlertas);
  $("negocio-categoria").append(crear("option", { value: "" }, "Elige una"), ...CATEGORIAS.map((c) => crear("option", { value: c }, c)));

  // El botón flotante se esconde donde estorbaría o donde ya hay otro igual a la vista
  const aLaVista = new Set();
  function actualizarFlotante() { $("flotante").hidden = aLaVista.size > 0 || !!ventanaAbierta || !$("ficha-lugar").hidden; }
  const vigia = new IntersectionObserver((lista) => {
    for (const f of lista) if (f.isIntersecting) aLaVista.add(f.target); else aLaVista.delete(f.target);
    actualizarFlotante();
  });
  vigia.observe($("portada-reportar"));

  // Lo que está fuera de la pantalla no se anima: ahorra batería
  const vigiaFuera = new IntersectionObserver((lista) => { for (const f of lista) f.target.classList.toggle("fuera", !f.isIntersecting); }, { rootMargin: "80px" });
  for (const el of document.querySelectorAll(".portada, .seccion, .pie")) vigiaFuera.observe(el);

  // El menú marca la sección que se está viendo
  const enlacesMenu = [...document.querySelectorAll(".menu a[href^='#']")];
  function marcarMenu(seccion) {
    const lista = document.querySelector(".menu ul");
    for (const el of enlacesMenu) { if (seccion && el.hash === "#" + seccion.id) el.setAttribute("aria-current", "true"); else el.removeAttribute("aria-current"); }
    const actual = lista.querySelector("[aria-current]");
    lista.style.setProperty("--marca-x", (actual ? actual.offsetLeft : 0) + "px");
    lista.style.setProperty("--marca-ancho", (actual ? actual.offsetWidth : 0) + "px");
    if (actual) lista.scrollTo({ left: actual.offsetLeft - (lista.clientWidth - actual.offsetWidth) / 2, behavior: "smooth" });
  }
  const viendo = new Set();
  const vigiaMenu = new IntersectionObserver((lista) => {
    for (const f of lista) if (f.isIntersecting) viendo.add(f.target); else viendo.delete(f.target);
    marcarMenu([...viendo].pop());
  }, { rootMargin: "-45% 0px -50%" });
  for (const el of enlacesMenu) if ($(el.hash.slice(1))) vigiaMenu.observe($(el.hash.slice(1)));

  quitarLugar();
  if (window.Escena) window.Escena.iniciar($("escena"), $("escena-lienzo"), [...document.querySelectorAll(".bote")], document.querySelector(".portada-texto"));
  pintarAvisoDemo();
  pintarGuardado();
  pintarPendientes();
  actualizar().then(() => { irAlDestino(); destino = null; document.documentElement.classList.add("lista"); });
  iniciarMapa();
  iniciarAlertas();
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.alerta) alTocarAlerta(e.data.alerta); });
  if (document.readyState === "complete") prepararSinConexion(); else window.addEventListener("load", prepararSinConexion);
  document.addEventListener("visibilitychange", actualizarSiHaceFalta);
  window.addEventListener("online", actualizar);
  setInterval(actualizarSiHaceFalta, 60000);
})();
