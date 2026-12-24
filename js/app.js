/*
  PÁGINA PÚBLICA DE "PUERTO LÓPEZ AL DÍA"

  Índice:
   1. Ayudas: crear elementos, guardar y pedir datos
   2. Fechas y números (siempre con la hora de Ecuador)
   3. Datos manuales (datos.json)
   4. Cabecera: niveles y hora de actualización
   5. Gráfico de 72 horas
   6. El mar
   7. El clima
   8. Mapa y ríos
   9. Emergencia
  10. Servicios y turismo
  11. Compartir por WhatsApp
  12. Arranque

  REGLA DE SEGURIDAD: todo texto que venga de vecinos, de datos.json o de una
  API se pone con crear() o con textContent. Nunca uses innerHTML con esos
  datos: alguien podría escribir código en el nombre de una calle.
*/
(function () {
  "use strict";

  const C = window.CONFIG || {};
  const N = window.Niveles;

  // Todo lo que la página sabe en este momento
  const estado = {
    manual: null,        // datos.json
    clima: null,         // { datos, momento, viejo }
    mar: null,
    marExtra: null,      // temperatura y marea: opcional
    emergencia: null,
    reportes: []
  };

  /* ========== 1. AYUDAS ========== */

  const $ = (id) => document.getElementById(id);

  // crear("p", { class: "nota" }, "texto", otroElemento)
  // Los textos entran como texto, nunca como código: por eso es seguro.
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

  function icono(nombre) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "icono");
    svg.setAttribute("aria-hidden", "true");
    const uso = document.createElementNS("http://www.w3.org/2000/svg", "use");
    uso.setAttribute("href", "#i-" + nombre);
    svg.append(uso);
    return svg;
  }

  // Guarda y lee en el celular. Si el navegador no lo permite, no pasa nada.
  const caja = {
    leer(clave) {
      try { return JSON.parse(localStorage.getItem("plad_" + clave)); } catch { return null; }
    },
    guardar(clave, valor) {
      try { localStorage.setItem("plad_" + clave, JSON.stringify(valor)); return true; } catch { return false; }
    }
  };

  // Pide datos por internet con un tiempo máximo de espera.
  // Si falla, el error dice si fue por falta de red (sinRed) o qué respondió (estado).
  async function pedir(url, opciones, espera) {
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), espera || 15000);
    let respuesta, texto;
    try {
      respuesta = await fetch(url, { ...opciones, signal: control.signal });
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

  // Pide datos nuevos y los guarda. Si no se puede, devuelve los últimos guardados.
  async function traer(clave, url, opciones) {
    try {
      const datos = await pedir(url, opciones);
      const nuevo = { datos, momento: Date.now() };
      caja.guardar(clave, nuevo);
      return { ...nuevo, viejo: false };
    } catch (error) {
      const guardado = caja.leer(clave);
      const falla = { viejo: true, sinRed: !!error.sinRed, malEscrito: !!error.malEscrito };
      if (guardado && guardado.datos) return { ...guardado, ...falla };
      return { datos: null, momento: null, ...falla };
    }
  }

  // Solo se aceptan enlaces que empiecen con http
  const enlaceSeguro = (url) => (/^https?:\/\//i.test(url || "") ? url : null);
  // "(05) 230-0000" → "052300000"
  const soloNumeros = (telefono) => String(telefono || "").replace(/[^\d+]/g, "");

  function botonLlamar(numero, clase, texto) {
    const limpio = soloNumeros(numero);
    if (!limpio) return null;
    return crear("a", { class: "boton " + (clase || ""), href: "tel:" + limpio }, icono("telefono"), texto || "Llamar al " + numero);
  }

  function textoNivel(nivel) {
    return crear("span", { class: "nivel", "data-nivel": nivel },
      crear("span", { class: "punto" }), N.NOMBRE[nivel] || "Sin datos");
  }

  /* ========== 2. FECHAS Y NÚMEROS ========== */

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

  // Los tres días que se muestran: hoy, mañana y pasado
  const tresDias = () => [0, 1, 2].map((n) => sumarDias(hoy(), n));

  // 2.3 → "2,3"
  function numero(valor, decimales) {
    return valor.toLocaleString("es-EC", { minimumFractionDigits: decimales || 0, maximumFractionDigits: decimales || 0 });
  }
  // \u00a0 es un espacio que no deja separar el número de su unidad en dos renglones
  const metros = (v) => numero(v, 1) + "\u00a0m";
  const milimetros = (v) => v.toLocaleString("es-EC", { maximumFractionDigits: v < 10 ? 1 : 0 }) + "\u00a0mm";
  const grados = (v, dec) => numero(v, dec || 0) + "\u00a0°C";
  const esNumero = (v) => typeof v === "number" && Number.isFinite(v);

  /* ========== 3. DATOS MANUALES (datos.json) ========== */

  async function cargarManual() {
    const r = await traer("manual", "datos.json", { cache: "no-cache" });
    estado.manual = r;
    const aviso = $("manual-aviso");
    aviso.hidden = !(r.malEscrito || !r.datos);
    aviso.textContent = r.malEscrito
      ? "El archivo datos.json tiene un error de escritura." + (r.datos ? " Se muestran los últimos datos buenos." : "")
      : "No pudimos cargar los servicios. Revisa tu señal.";
    pintarTodo();
  }
  const manual = () => (estado.manual && estado.manual.datos) || {};
  const listaManual = (nombre) => (Array.isArray(manual()[nombre]) ? manual()[nombre] : []);
  const umbrales = () => N.completar(manual().umbrales);

  /* ========== 4. CABECERA ========== */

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
      traer("clima", N.urlClima(C.CENTRO)).then((r) => { estado.clima = r; pintarTiempo(); }),
      traer("mar", N.urlMar(C.PUNTO_MAR)).then((r) => { estado.mar = r; pintarTiempo(); }),
      // Esta es opcional: si falla, la página sigue igual, sin esas dos fichas
      traer("marExtra", URL_MAR_EXTRA).then((r) => { estado.marExtra = r; pintarTiempo(); })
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
    const conDatos = partes.filter((p) => p && p.datos);
    if (cargando && !conDatos.length) { texto.textContent = "Buscando los datos de hoy…"; return; }
    if (!conDatos.length) { texto.textContent = "No pudimos cargar el mar ni el clima. Revisa tu señal."; return; }

    const momento = enEcuador(Math.min(...conDatos.map((p) => p.momento)));
    const dia = textoFecha(momento), hora = textoHora(momento);
    const cuando = dia === hoy() ? "de las " + hora
      : dia === sumarDias(hoy(), -1) ? "de ayer a las " + hora
      : "del " + fechaCorta(dia) + " a las " + hora;
    if (conDatos.some((p) => p.buscando)) texto.textContent = "buscando datos nuevos. Por ahora, datos " + cuando;
    else if (conDatos.some((p) => p.viejo && p.sinRed)) texto.textContent = "sin conexión, datos " + cuando;
    else if (conDatos.some((p) => p.viejo)) texto.textContent = "no se pudo actualizar, datos " + cuando;
    else if (conDatos.length < partes.length) texto.textContent = "Falta una parte de los datos. Lo demás es de hoy a las " + hora;
    else texto.textContent = "Actualizado hoy a las " + hora;
  }

  /* ========== 5. GRÁFICO DE 72 HORAS ========== */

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

  /* ========== 6. EL MAR ========== */

  // Un consejo para cada nivel. Se muestran en las tarjetas de cada día.
  const CONSEJO_MAR = {
    1: "Sin oleaje fuerte previsto. Revisa el aviso del INOCAR antes de salir.",
    2: "Sal solo si es necesario, con chaleco y radio, y avisa a tu familia.",
    3: "Mejor no salgas. Asegura bien tu embarcación.",
    0: "No hay datos de este día. Consulta el aviso del INOCAR."
  };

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
      $("mar-fichas").replaceChildren(); $("mar-dias").replaceChildren(); $("grafico-olas").hidden = true;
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

    dibujarGrafico({
      caja: $("grafico-olas"),
      titulo: "Altura de las olas, tres días",
      ayuda: "Toca una barra para ver la hora.",
      ahora: hora,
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
        crear("p", { class: "dia-consejo" }, CONSEJO_MAR[n]));
    }));
  }

  /* ========== 7. EL CLIMA ========== */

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

  function pintarClima() {
    if (!estado.clima) return;
    const aviso = $("clima-aviso"), datos = estado.clima.datos;
    aviso.hidden = !!datos;
    aviso.textContent = "No pudimos cargar el clima. Revisa tu señal.";
    if (!datos) {
      $("clima-fichas").replaceChildren(); $("clima-dias").replaceChildren();
      $("grafico-lluvia").hidden = true; $("suelo-cargado").hidden = true;
      return;
    }

    const u = umbrales(), hora = horaActual(estado.clima), h = datos.hourly || {}, d = datos.daily || {};
    const nivel24 = (v) => N.nivel(v, u.lluvia24h_precaucion, u.lluvia24h_peligro);
    const { pasada, proxima } = nivelLluvia();
    const actual = datos.current || {};
    const fichaLluvia = (titulo, v) => ficha(titulo, v === null ? "Sin datos" : milimetros(v), [textoNivel(nivel24(v))], nivel24(v));

    const fichaAhora = !estado.clima.viejo && esNumero(actual.temperature_2m) &&
      ficha("Ahora", grados(actual.temperature_2m), [CIELO[actual.weather_code] || ""]);
    if (fichaAhora) fichaAhora.classList.add("ficha-ancha");

    $("clima-fichas").replaceChildren(...[
      fichaAhora,
      fichaLluvia("Lluvia de las últimas 24 horas", pasada),
      fichaLluvia("Lluvia de las próximas 24 horas", proxima)
    ].filter(Boolean));
    $("suelo-cargado").hidden = !(pasada !== null && pasada >= u.lluvia24h_precaucion);

    // Cada barra suma la lluvia de las 24 horas anteriores, porque así se mide el peligro
    const indiceDe = new Map((h.time || []).map((t, i) => [t, i]));
    dibujarGrafico({
      caja: $("grafico-lluvia"),
      titulo: "Lluvia acumulada en 24 horas, tres días",
      ayuda: "Cada barra suma lo que llovió en las 24 horas anteriores. Toca una para ver la hora.",
      ahora: hora,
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

  /* ========== 8. MAPA Y RÍOS ========== */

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
    lienzo.replaceChildren();
    mapa = L.map(lienzo, {
      center: [C.CENTRO.lat, C.CENTRO.lon], zoom: C.ZOOM, minZoom: 11, maxZoom: 18,
      maxBounds: L.latLngBounds([z.sur, z.oeste], [z.norte, z.este]).pad(0.25),
      scrollWheelZoom: false, zoomControl: false
    });
    L.control.zoom({ zoomInTitle: "Acercar", zoomOutTitle: "Alejar" }).addTo(mapa);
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
    pintarAlbergues();
    cargarRios();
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

  async function cargarRios() {
    const nota = $("nota-rios"), guardado = caja.leer("rios");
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
    if (!tramos || !tramos.length) { nota.textContent = "No pudimos cargar los ríos. Intenta más tarde."; return; }

    const L = window.L;
    capas.rios.clearLayers();
    for (const t of tramos) {
      const tipo = RIO[t.tipo];
      if (!tipo) continue;
      const opciones = { color: "#1f8fd6", weight: tipo.grosor, dashArray: tipo.rayas, interactive: false };
      L.polyline(t.puntos, opciones).addTo(capas.rios);
      // Una línea ancha e invisible encima, para poder tocarla con el dedo
      L.polyline(t.puntos, { color: "#1f8fd6", weight: 22, opacity: 0, bubblingMouseEvents: false, className: "rio-toque" })
        .bindPopup(crear("div", { class: "ventana" },
          crear("p", { class: "ventana-titulo" }, t.nombre || tipo.nombre + " sin nombre en el mapa"),
          t.nombre && crear("p", null, tipo.nombre)))
        .addTo(capas.rios);
    }
    nota.textContent = tramos.length + (tramos.length === 1 ? " tramo de río o quebrada" : " tramos de ríos y quebradas") + " en el mapa" + detalle + ".";
  }

  const comoLlegar = (lugar) => "https://www.google.com/maps/dir/?api=1&destination=" + Number(lugar.lat) + "," + Number(lugar.lon);

  function pintarAlbergues() {
    if (!mapa || !capas.albergues) return;
    capas.albergues.clearLayers();
    for (const a of albergues().filter((x) => esNumero(x.lat) && esNumero(x.lon))) {
      window.L.marker([a.lat, a.lon], {
        icon: window.L.divIcon({ className: "", html: crear("span", { class: "letra-a" }, "A"), iconSize: [30, 30] }),
        title: "Albergue: " + a.nombre, alt: "Albergue: " + a.nombre
      }).bindPopup(crear("div", { class: "ventana" }, detalleAlbergue(a))).addTo(capas.albergues);
    }
  }

  /* ========== 9. EMERGENCIA ========== */

  // Los albergues salen siempre de datos.json, porque son datos verificados
  const albergues = () => ((manual().emergencia || {}).albergues || []).filter((a) => a && a.nombre);
  const emergencia = () => estado.emergencia || manual().emergencia || {};

  function detalleAlbergue(a, claseBoton) {
    return [
      crear("strong", { class: "ventana-titulo" }, a.nombre),
      a.direccion && crear("p", null, a.direccion),
      a.capacidad && crear("p", null, "Capacidad: " + a.capacidad + " personas"),
      esNumero(a.lat) && esNumero(a.lon) &&
        crear("a", { class: claseBoton || "", href: comoLlegar(a), target: "_blank", rel: "noopener" }, claseBoton && icono("ruta"), "Cómo llegar")
    ];
  }

  function pintarEmergencia() {
    const e = emergencia(), activa = e.activa === true;
    $("emergencia").hidden = !activa;
    $("menu-emergencia").hidden = !activa;
    if (!activa) return;
    $("emergencia-titulo").textContent = e.titulo || "Hay una emergencia en Puerto López";
    $("emergencia-mensaje").textContent = e.mensaje || "Sigue las indicaciones de las autoridades.";
    const lista = albergues();
    $("emergencia-albergues").replaceChildren(...(lista.length
      ? lista.map((a) => crear("li", null, detalleAlbergue(a, "boton boton-ruta")))
      : [crear("li", null, "Todavía no hay albergues publicados. Llama al 911 para saber a dónde ir.")]));
    const cerradas = estado.reportes.filter((r) => r.gravedad === 3);
    $("emergencia-calles").replaceChildren(...(cerradas.length
      ? cerradas.map((r) => crear("li", null, crear("strong", null, r.calle), r.tipo))
      : [crear("li", null, "Nadie ha reportado calles sin paso.")]));
  }

  /* ========== 10. SERVICIOS Y TURISMO ========== */

  // "8:00" → "08:00". Si no parece una hora, devuelve null.
  const arreglarHora = (t) => (/^\d{1,2}:\d{2}$/.test(t || "") ? t.padStart(5, "0") : null);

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
    return crear("article", { class: "ficha" },
      crear("p", { class: "ficha-titulo" }, icono(nombreIcono), nombre),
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
    $("turismo-lista").replaceChildren(...lugares.map((t) =>
      crear("article", { class: "turismo-lugar" }, crear("h3", null, t.titulo), crear("p", null, t.texto))));
  }

  /* ========== 11. COMPARTIR POR WHATSAPP ========== */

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

  /* ========== 12. ARRANQUE ========== */

  function pintarTiempo() {
    pintarCabecera();
    pintarMar();
    pintarClima();
    pintarCompartir();
  }
  function pintarTodo() {
    pintarTiempo();
    pintarEmergencia();
    pintarAlbergues();
    pintarServicios();
    pintarTurismo();
  }

  let ultimaVez = 0;
  function actualizar() {
    ultimaVez = Date.now();
    return Promise.all([cargarManual(), cargarTiempo()]);
  }
  // Al volver a la página se buscan datos nuevos si ya pasaron 5 minutos
  function actualizarSiHaceFalta() {
    if (!document.hidden && Date.now() - ultimaVez > 5 * 60000) actualizar();
  }

  actualizar();
  iniciarMapa();
  document.addEventListener("visibilitychange", actualizarSiHaceFalta);
  window.addEventListener("online", actualizar);
  setInterval(actualizarSiHaceFalta, 60000);
})();
