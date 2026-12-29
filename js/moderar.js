/*
  PANEL DE MODERADORES (moderar.html)

  Índice:
   1. Sesión: se entra con un enlace que llega al correo
   2. Leer y cambiar datos
   3. Cifras y gráfico
   4. Reportes
   5. Negocios
   6. Canales y quebradas (se dibujan con js/canales.js)
   7. Modo emergencia
   8. Arranque

  La seguridad de verdad está en supabase.sql: aunque alguien cambie este archivo en
  su computadora, la base no le deja tocar nada si su correo no está en "moderadores".

  REGLA DE SEGURIDAD: todo texto que escribieron los vecinos se pone con crear() o con
  textContent. Nunca uses innerHTML con esos datos.
*/
(function () {
  "use strict";

  const {
    $, crear, icono, bola, botonLlamar, enlaceWhatsApp, decir, avisar, preguntar, GRAVEDAD, VOTOS_PARA_OCULTAR,
    dos, mayuscula, enEcuador, textoFecha, hoy, sumarDias, nombreDia, fechaCorta, haceCuanto, largoEnPalabras, lineaValida,
    conSupabase, claveSecreta, supabase, conDatos, nombreMini, urlFoto
  } = window.Ayudas;

  const estado = {
    reportes: [], negocios: [], cauces: [], emergencia: null, celulares: null, alertas: null,
    verReportes: "abierto", verNegocios: "pendiente", verCanales: "aprobado", cuantos: 50
  };

  function mostrar(pantalla) {
    for (const id of ["espera", "entrada", "sin-permiso", "panel"]) $(id).hidden = id !== pantalla;
  }

  /* ========== 1. SESIÓN ========== */

  // La sesión vive en sessionStorage: se borra sola al cerrar la pestaña
  const CLAVE = "plad_sesion";
  let sesion = null;                  // { token, renovar, vence }
  let relojSesion = null, renovando = null;

  function guardarSesion(r) {
    sesion = { token: r.access_token, renovar: r.refresh_token, vence: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
    try { sessionStorage.setItem(CLAVE, JSON.stringify(sesion)); } catch { /* igual sirve hasta cerrar la página */ }
    programarRenovacion();
  }
  function leerSesion() {
    try { sesion = JSON.parse(sessionStorage.getItem(CLAVE)); } catch { sesion = null; }
    if (sesion) programarRenovacion();
  }
  // La sesión dura una hora: se pide otra 5 minutos antes de que venza
  function programarRenovacion() {
    clearTimeout(relojSesion);
    relojSesion = setTimeout(() => renovar().catch(() => {}), Math.max(1000, sesion.vence - Date.now() - 5 * 60000));
  }
  function renovar() {
    if (!renovando) {
      renovando = supabase("/auth/v1/token?grant_type=refresh_token", conDatos("POST", { refresh_token: sesion.renovar }, null))
        .then(guardarSesion, (e) => {
          if (e.estado >= 400 && e.estado < 500 && e.estado !== 429) {
            olvidarSesion("Tu sesión terminó. Entra otra vez.");
            throw Object.assign(new Error("Sesión terminada"), { sinSesion: true });
          }
          throw e;                    // no hubo señal: la sesión sigue sirviendo
        })
        .finally(() => { renovando = null; });
    }
    return renovando;
  }
  function olvidarSesion(aviso) {
    clearTimeout(relojSesion);
    sesion = null;
    try { sessionStorage.removeItem(CLAVE); } catch { /* no había nada guardado */ }
    // Que no quede nada en pantalla para la siguiente persona
    Object.assign(estado, { reportes: [], negocios: [], cauces: [], emergencia: null, celulares: null, alertas: null });
    $("entrada-aviso").textContent = aviso || "";
    $("entrada-aviso").hidden = !aviso;
    mostrar("entrada");
  }

  // El enlace del correo vuelve aquí con la sesión escrita después del "#".
  // Se lee y se borra enseguida, para que no quede en el historial.
  function leerEnlace() {
    const datos = Object.fromEntries(new URLSearchParams(location.hash.slice(1)));
    if (!datos.access_token && !datos.error && !datos.error_code) return "";
    history.replaceState(null, "", location.pathname);
    if (datos.access_token) { guardarSesion(datos); return ""; }
    return datos.error_code === "otp_expired" ? "Ese enlace ya se usó o ya venció. Pide uno nuevo." : "No se pudo entrar con ese enlace. Pide uno nuevo.";
  }

  function porQueNoLlega(e) {
    const codigo = e.datos && e.datos.error_code;
    if (e.sinRed) return "No hay señal. Intenta otra vez en unos minutos.";
    if (e.estado === 429) return "Se pidieron muchos enlaces. Espera un minuto. Si sigue igual, espera una hora: Supabase limita los correos.";
    if (codigo === "email_address_not_authorized") return "Supabase todavía no puede escribir a ese correo. Mira en README.md la parte «Correos para los moderadores».";
    if (codigo === "otp_disabled" || codigo === "signup_disabled") return "Ese correo no está registrado, y en Supabase está cerrado el registro de correos nuevos.";
    if (codigo === "email_address_invalid" || codigo === "validation_failed") return "Supabase no acepta ese correo. Revisa que esté bien escrito.";
    return "No se pudo enviar el enlace. Intenta en unos minutos.";
  }

  async function pedirEnlace(evento) {
    evento.preventDefault();
    const correo = $("correo").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
      decir("mensaje-entrar", "mal", "Escribe un correo válido.");
      $("correo").focus();
      return;
    }
    $("pedir-enlace").disabled = true;
    decir("mensaje-entrar", "espera", "Enviando…");
    try {
      // Esta dirección debe estar en Supabase → Authentication → URL Configuration
      const vuelta = location.origin + location.pathname;
      await supabase("/auth/v1/otp?redirect_to=" + encodeURIComponent(vuelta), conDatos("POST", { email: correo, create_user: true }, null));
      decir("mensaje-entrar", "bien", "Listo. Te enviamos un enlace a " + correo + ". Ábrelo en este mismo aparato. Si no llega en 5 minutos, mira en el correo no deseado.");
    } catch (e) {
      decir("mensaje-entrar", "mal", porQueNoLlega(e));
    } finally {
      $("pedir-enlace").disabled = false;
    }
  }

  async function cerrarSesion() {
    const token = sesion && sesion.token;
    olvidarSesion("Cerraste la sesión.");
    if (token) await supabase("/auth/v1/logout?scope=local", { method: "POST" }, token).catch(() => {});
  }

  /* ========== 2. LEER Y CAMBIAR DATOS ========== */

  // Pide algo a Supabase como moderador. Si la sesión venció, la renueva y repite.
  async function conSesion(ruta, opciones) {
    if (!sesion) throw Object.assign(new Error("Sin sesión"), { sinSesion: true });
    if (Date.now() > sesion.vence - 60000) await renovar();
    try {
      return await supabase(ruta, opciones, sesion.token, 30000);
    } catch (e) {
      if (e.estado !== 401) throw e;
      await renovar();
      return supabase(ruta, opciones, sesion.token, 30000);
    }
  }

  // Supabase entrega máximo 1000 filas por pedido: se piden de mil en mil
  async function todas(ruta) {
    const filas = [];
    for (;;) {
      const parte = await conSesion(ruta + "&limit=1000&offset=" + filas.length);
      filas.push(...parte);
      if (parte.length < 1000) return filas;
    }
  }

  // Cambia una fila y comprueba que de verdad cambió. Si le quitaron el permiso
  // a la persona, la base no da error: simplemente no cambia nada.
  async function cambiar(tabla, id, datos) {
    const filas = await conSesion("/rest/v1/" + tabla + "?id=eq." + id + "&select=id", conDatos("PATCH", datos, "return=representation"));
    if (!filas || !filas.length) throw Object.assign(new Error("No cambió nada"), { sinPermiso: true });
  }

  function porQueFallo(e) {
    if (e.sinRed) return "No hay señal. No se guardó: intenta otra vez.";
    if (e.sinPermiso || e.estado === 403) return "No se guardó. Tu correo ya no tiene permiso de moderador.";
    return "No se pudo guardar. Intenta en unos minutos.";
  }

  let turno = 0;
  async function cargar() {
    const mio = ++turno;
    const hace7 = new Date(Date.now() - 7 * 24 * 3600000).toISOString();
    const partes = {
      reportes: () => todas("/rest/v1/reportes?select=id,creado,espera_min,lat,lon,calle,tipo,gravedad,detalle,foto,estado,falso,votos(tipo)&creado=gte." + hace7 + "&order=creado.desc"),
      negocios: () => todas("/rest/v1/negocios?select=id,creado,nombre,categoria,telefono,detalle,estado&estado=in.(pendiente,aprobado)&order=creado.desc"),
      cauces: () => todas("/rest/v1/cauces?select=id,creado,tipo,nombre,puntos,estado&order=creado.desc"),
      emergencia: async () => (await conSesion("/rest/v1/emergencia?select=activa,titulo,mensaje,actualizado&id=eq.1"))[0],
      celulares: () => conSesion("/rest/v1/rpc/total_suscripciones"),
      alertas: () => conSesion("/rest/v1/estado_alertas?select=clave,nivel,actualizado")
    };
    const nuevo = {};
    let falla = null;
    await Promise.all(Object.entries(partes).map(async ([parte, buscar]) => {
      try { nuevo[parte] = await buscar(); } catch (e) { falla = falla || e; }
    }));
    // Si mientras tanto se hizo un cambio y se pidió todo otra vez, esto ya está viejo
    if (!sesion || mio !== turno) return;
    const antes = JSON.stringify(estado);
    Object.assign(estado, nuevo);
    $("panel-aviso").hidden = !falla;
    if (falla) $("panel-aviso").textContent = falla.sinRed ? "No hay señal. Lo que ves puede estar viejo." : "No pudimos cargar todo. Lo que ves puede estar incompleto.";
    // Si nada cambió no se redibuja, para no interrumpir a quien está revisando
    if (JSON.stringify(estado) !== antes || falla) pintar(); else pintarCifras();
  }

  function pintar() {
    pintarCifras();
    pintarSemana();
    pintarReportes();
    pintarNegocios();
    pintarCanales();
    pintarEmergencia();
  }

  /* ========== 3. CIFRAS Y GRÁFICO ========== */

  // Un reporte que esperó sin señal cuenta desde que la persona lo escribió
  const cuando = (r) => new Date(r.creado).getTime() - (r.espera_min || 0) * 60000;
  const diaDe = (r) => textoFecha(enEcuador(cuando(r)));
  const votos = (r, tipo) => (r.votos || []).filter((v) => v.tipo === tipo).length;
  const oculto = (r) => r.estado === "abierto" && votos(r, "ya_bien") - votos(r, "sigue") >= VOTOS_PARA_OCULTAR;
  const abiertos = () => estado.reportes.filter((r) => r.estado === "abierto");
  const pendientes = () => estado.negocios.filter((n) => n.estado === "pendiente");

  function pintarCifras() {
    const cifra = (nombre, valor) => crear("div", { class: "cifra" }, crear("p", { class: "cifra-valor" }, String(valor)), crear("p", { class: "cifra-nombre" }, nombre));
    $("cifras").replaceChildren(
      cifra("reportes hoy", estado.reportes.filter((r) => diaDe(r) === hoy()).length),
      cifra("ocultos por votos", estado.reportes.filter(oculto).length),
      cifra("negocios por aprobar", pendientes().length),
      cifra("celulares con alertas", estado.celulares === null ? "?" : estado.celulares));
    $("cuenta-reportes").textContent = abiertos().length;
    $("cuenta-negocios").textContent = pendientes().length;
    $("cuenta-emergencia").hidden = !(estado.emergencia && estado.emergencia.activa);
    pintarAlertas();
  }

  // El script de alertas anota cada revisión. Si dejó de anotar, algo pasa en GitHub.
  function pintarAlertas() {
    const aviso = $("alertas-aviso");
    aviso.hidden = !estado.alertas;
    if (!estado.alertas) return;
    const NOMBRES = { mar: "el mar", lluvia: "la lluvia", emergencia: "el modo emergencia" };
    const revisado = estado.alertas.map((a) => ({ nombre: NOMBRES[a.clave], momento: new Date(a.actualizado).getTime() })).sort((a, b) => a.momento - b.momento);
    const atrasados = revisado.filter((r) => Date.now() - r.momento > 3 * 3600000);
    aviso.className = "aviso " + (!revisado.length ? "aviso-amarillo" : atrasados.length ? "aviso-rojo" : "aviso-gris");
    aviso.textContent = !revisado.length ? "Las alertas automáticas todavía no se han puesto en marcha. Mira README.md, paso 4."
      : atrasados.length ? "Las alertas automáticas no revisan " + (atrasados.length === revisado.length ? "nada" : atrasados.map((r) => r.nombre).join(" ni ")) +
        " desde " + haceCuanto(atrasados[0].momento) + ". En GitHub, entra a «Actions» y mira qué pasó."
      : "Alertas automáticas: última revisión " + haceCuanto(revisado[revisado.length - 1].momento) + ".";
  }

  // Siete barras, una por día, con su número encima
  function pintarSemana() {
    const dias = [6, 5, 4, 3, 2, 1, 0].map((n) => sumarDias(hoy(), -n));
    const totales = dias.map((d) => estado.reportes.filter((r) => diaDe(r) === d).length);
    const mayor = Math.max(1, ...totales);
    $("semana").replaceChildren(...dias.map((d, i) => {
      const barra = crear("span", { class: "semana-barra" });
      barra.style.height = (totales[i] / mayor) * 100 + "%";
      const nombre = i === 6 ? "Hoy" : nombreDia(d) === "Ayer" ? "Ayer" : nombreDia(d).slice(0, 3);
      return crear("li", { title: nombreDia(d) + " " + fechaCorta(d) + ": " + totales[i] + (totales[i] === 1 ? " reporte" : " reportes") },
        crear("span", { class: "semana-valor" }, String(totales[i])),
        crear("span", { class: "semana-alto" }, barra),
        crear("span", { class: "semana-dia" }, nombre));
    }));
  }

  /* ========== 4. REPORTES ========== */

  function pastillas(id, opciones, elegida, alElegir) {
    $(id).replaceChildren(...opciones.map(([valor, texto]) => crear("button", {
      type: "button", class: "pastilla", "aria-pressed": String(valor === elegida),
      onclick: () => { alElegir(valor); $(id).querySelector('[aria-pressed="true"]').focus(); }
    }, texto)));
  }

  // Hace un cambio desde una tarjeta: apaga sus botones y dice cómo salió
  async function hacer(tarjeta, cambio, listo) {
    const mensaje = tarjeta.querySelector(".mensaje"), botones = tarjeta.querySelectorAll("button");
    botones.forEach((b) => { b.disabled = true; });
    mensaje.dataset.tipo = "espera";
    mensaje.textContent = "Guardando…";
    try {
      await cambio();
      turno++;                        // lo que se estaba cargando ya no vale
      avisar(listo, "bien");
      pintar();
      cargar();
    } catch (e) {
      if (e.sinSesion) return;
      botones.forEach((b) => { b.disabled = false; });
      mensaje.dataset.tipo = "mal";
      mensaje.textContent = porQueFallo(e);
    }
  }

  async function cambiarReporte(r, datos) {
    await cambiar("reportes", r.id, datos);
    Object.assign(r, datos);
  }
  // Primero se borra el archivo. Si eso falla, el reporte no cambia y se puede repetir.
  const borrarArchivo = (r) => conSesion("/storage/v1/object/fotos", conDatos("DELETE", { prefixes: [r.foto, nombreMini(r.foto)] }, null));

  function tarjetaReporte(r) {
    const foto = urlFoto(r.foto), hora = enEcuador(cuando(r));
    const boton = (texto, clase, accion) => crear("button", { type: "button", class: "boton " + clase, onclick: (e) => accion(e.currentTarget) }, texto);
    const resuelto = () => hacer(tarjeta, () => cambiarReporte(r, { estado: "resuelto" }), "Marcado como resuelto: " + r.calle);
    const falso = () => hacer(tarjeta, async () => {
      if (r.foto) await borrarArchivo(r);
      await cambiarReporte(r, { estado: "resuelto", falso: true, foto: null });
    }, "Marcado como falso: " + r.calle);
    const reabrir = () => hacer(tarjeta, () => cambiarReporte(r, { estado: "abierto", falso: false }), "Abierto otra vez: " + r.calle);
    const borrarFoto = () => hacer(tarjeta, async () => {
      await borrarArchivo(r);
      await cambiarReporte(r, { foto: null });
    }, "Foto borrada: " + r.calle);

    const tarjeta = crear("li", { class: "reporte", "data-id": r.id, "data-gravedad": r.gravedad },
      crear("div", { class: "reporte-fila" },
        bola(r.gravedad),
        crear("div", { class: "reporte-texto" },
          crear("strong", null, r.tipo + ": " + r.calle),
          crear("span", { class: "reporte-gravedad" }, GRAVEDAD[r.gravedad].texto),
          r.detalle && crear("span", null, r.detalle),
          crear("span", { class: "reporte-cuando" }, mayuscula(haceCuanto(cuando(r))) + ". " + nombreDia(diaDe(r)) + ", " + dos(hora.getHours()) + ":" + dos(hora.getMinutes()) + ". Sigue así: " + votos(r, "sigue") + ". Ya está bien: " + votos(r, "ya_bien") + "."),
          oculto(r) && crear("span", { class: "etiqueta" }, "Oculto por los votos"),
          r.falso && crear("span", { class: "etiqueta" }, "Falso")),
        foto && crear("a", { href: foto, target: "_blank", rel: "noopener", "aria-label": "Ver la foto completa" },
          crear("img", { class: "reporte-mini", src: urlFoto(nombreMini(r.foto)), alt: "", loading: "lazy", width: "72", height: "72", onerror: (e) => e.target.remove() }))),
      crear("div", { class: "acciones" },
        r.estado === "abierto"
          ? [boton("Resuelto", "boton-whatsapp", resuelto),
              boton("Falso", "boton-claro", (b) => (r.foto ? preguntar(b, "Se borra la foto. Toca otra vez", falso) : falso()))]
          : boton("Reabrir", "", reabrir),
        r.foto && boton("Borrar foto", "boton-claro", (b) => preguntar(b, "¿Borrar? Toca otra vez", borrarFoto)),
        crear("a", { class: "boton boton-claro", href: "./?lat=" + r.lat + "&lon=" + r.lon + "#mapa", target: "_blank", rel: "noopener" }, "Ver en el mapa")),
      crear("p", { class: "mensaje", role: "status" }));
    return tarjeta;
  }

  function pintarReportes() {
    const cerrados = estado.reportes.length - abiertos().length;
    pastillas("pestanas-reportes", [["abierto", "Abiertos (" + abiertos().length + ")"], ["resuelto", "Cerrados (" + cerrados + ")"]],
      estado.verReportes, (valor) => { estado.verReportes = valor; estado.cuantos = 50; pintarReportes(); });
    const lista = estado.reportes.filter((r) => r.estado === estado.verReportes);
    $("lista-reportes").replaceChildren(...(lista.length ? lista.slice(0, estado.cuantos).map(tarjetaReporte)
      : [crear("li", { class: "vacio" }, estado.verReportes === "abierto" ? "No hay reportes abiertos." : "No hay reportes cerrados.")]));
    $("mas-reportes").hidden = lista.length <= estado.cuantos;
  }

  /* ========== 5. NEGOCIOS ========== */

  function tarjetaNegocio(n) {
    const pasarA = (nuevo, listo) => () => hacer(tarjeta, async () => {
      await cambiar("negocios", n.id, { estado: nuevo });
      n.estado = nuevo;
      estado.negocios = estado.negocios.filter((x) => x.estado !== "rechazado");
    }, listo + n.nombre);
    const whatsapp = enlaceWhatsApp(n.telefono);
    const tarjeta = crear("li", { class: "negocio", "data-id": n.id },
      crear("p", { class: "negocio-nombre" }, n.nombre),
      crear("p", { class: "negocio-categoria" }, n.categoria),
      n.detalle && crear("p", null, n.detalle),
      crear("p", { class: "nota" }, "Inscrito " + haceCuanto(n.creado) + "."),
      crear("div", { class: "acciones" },
        botonLlamar(n.telefono, "boton-claro"),
        whatsapp && crear("a", { class: "boton boton-claro", href: whatsapp, target: "_blank", rel: "noopener" }, icono("whatsapp"), "WhatsApp")),
      crear("div", { class: "acciones" },
        n.estado === "pendiente"
          ? [crear("button", { type: "button", class: "boton boton-whatsapp", onclick: pasarA("aprobado", "Ya está en el directorio: ") }, "Aprobar"),
              crear("button", { type: "button", class: "boton boton-claro", onclick: pasarA("rechazado", "Rechazado: ") }, "Rechazar")]
          : crear("button", { type: "button", class: "boton boton-claro", onclick: (e) => preguntar(e.currentTarget, "¿Quitar? Toca otra vez", pasarA("rechazado", "Ya no está en el directorio: ")) }, "Quitar del directorio")),
      crear("p", { class: "mensaje", role: "status" }));
    return tarjeta;
  }

  function pintarNegocios() {
    pastillas("pestanas-negocios", [["pendiente", "Por aprobar (" + pendientes().length + ")"], ["aprobado", "Publicados (" + (estado.negocios.length - pendientes().length) + ")"]],
      estado.verNegocios, (valor) => { estado.verNegocios = valor; pintarNegocios(); });
    const lista = estado.negocios.filter((n) => n.estado === estado.verNegocios);
    $("lista-negocios").replaceChildren(...(lista.length ? lista.map(tarjetaNegocio)
      : [crear("li", { class: "vacio" }, estado.verNegocios === "pendiente" ? "No hay negocios por aprobar." : "Todavía no hay negocios publicados desde el panel.")]));
  }

  /* ========== 6. CANALES Y QUEBRADAS ========== */

  const enElMapa = (c) => c.estado === "aprobado";

  function tarjetaCanal(c) {
    const nombre = c.nombre || c.tipo + " sin nombre";
    const pasarA = (nuevo, listo) => () => hacer(tarjeta, async () => {
      await cambiar("cauces", c.id, { estado: nuevo });
      c.estado = nuevo;
    }, listo + nombre);
    const tarjeta = crear("li", { class: "negocio", "data-id": c.id },
      crear("p", { class: "negocio-nombre" }, nombre),
      crear("p", { class: "negocio-categoria" }, c.tipo + ", " + largoEnPalabras(lineaValida(c.puntos) ? c.puntos : [])),
      crear("p", { class: "nota" }, "Dibujado " + haceCuanto(c.creado) + "."),
      crear("div", { class: "acciones" },
        crear("button", { type: "button", class: "boton boton-claro", onclick: () => window.Canales.enfocar(c) }, "Ver en el mapa"),
        enElMapa(c)
          ? crear("button", { type: "button", class: "boton boton-claro", onclick: (e) => preguntar(e.currentTarget, "¿Quitar? Toca otra vez", pasarA("rechazado", "Ya no está en el mapa: ")) }, "Quitar del mapa")
          : crear("button", { type: "button", class: "boton", onclick: pasarA("aprobado", "Está otra vez en el mapa: ") }, "Volver a poner")),
      crear("p", { class: "mensaje", role: "status" }));
    return tarjeta;
  }

  function pintarCanales() {
    const publicados = estado.cauces.filter(enElMapa);
    window.Canales.pintar(publicados);
    pastillas("pestanas-canales", [["aprobado", "En el mapa (" + publicados.length + ")"], ["quitado", "Quitados (" + (estado.cauces.length - publicados.length) + ")"]],
      estado.verCanales, (valor) => { estado.verCanales = valor; pintarCanales(); });
    const lista = estado.cauces.filter((c) => enElMapa(c) === (estado.verCanales === "aprobado"));
    $("lista-canales").replaceChildren(...(lista.length ? lista.map(tarjetaCanal)
      : [crear("li", { class: "vacio" }, estado.verCanales === "aprobado" ? "Todavía no has dibujado ninguno." : "No hay canales quitados.")]));
  }

  // Lo llama js/canales.js al tocar "Publicar en el mapa"
  async function guardarCanal(cauce) {
    await conSesion("/rest/v1/cauces", conDatos("POST", cauce)).catch((e) => {
      // Si la señal se cortó al final y se envía otra vez, la base lo reconoce por su número
      if (!(e.datos && e.datos.code === "23505")) throw e;
    });
    turno++;                          // lo que se estaba cargando ya no vale
    estado.cauces.unshift({ ...cauce, estado: "aprobado", creado: new Date().toISOString() });
    estado.verCanales = "aprobado";
    pintarCanales();
    cargar();
  }

  /* ========== 7. MODO EMERGENCIA ========== */

  let textoCargado = null;            // lo último que se puso en los campos

  function pintarEmergencia() {
    const e = estado.emergencia, titulo = $("emergencia-titulo"), mensaje = $("emergencia-mensaje");
    if (!e) {
      decir("emergencia-estado", "", "No pudimos saber si la emergencia está activa.");
      $("emergencia-estado").className = "aviso aviso-amarillo";
      return;
    }
    $("emergencia-estado").className = "aviso " + (e.activa ? "aviso-rojo" : "aviso-gris");
    $("emergencia-estado").textContent = (e.activa ? "La emergencia está ACTIVA." : "La emergencia está apagada.") + " Último cambio: " + haceCuanto(e.actualizado) + ".";
    // Si la persona está escribiendo, no se le borra lo que lleva
    if (!textoCargado || (titulo.value === textoCargado.titulo && mensaje.value === textoCargado.mensaje)) {
      titulo.value = e.titulo;
      mensaje.value = e.mensaje;
      textoCargado = { titulo: e.titulo, mensaje: e.mensaje };
    }
    const boton = $("cambiar-emergencia");
    if (boton.dataset.texto) return;  // está esperando el segundo toque
    boton.textContent = e.activa ? "Desactivar emergencia" : "Activar emergencia";
    boton.classList.toggle("boton-emergencia", !e.activa);
    $("guardar-emergencia").hidden = !e.activa;
  }

  async function cambiarEmergencia(datos, listo) {
    const botones = [$("cambiar-emergencia"), $("guardar-emergencia")];
    botones.forEach((b) => { b.disabled = true; });
    decir("mensaje-emergencia", "espera", "Guardando…");
    try {
      await cambiar("emergencia", 1, datos);
      textoCargado = { titulo: $("emergencia-titulo").value, mensaje: $("emergencia-mensaje").value };
      Object.assign(estado.emergencia, datos, { actualizado: new Date().toISOString() });
      decir("mensaje-emergencia", "bien", listo);
      pintarCifras();
      pintarEmergencia();
    } catch (e) {
      if (!e.sinSesion) decir("mensaje-emergencia", "mal", porQueFallo(e));
    } finally {
      botones.forEach((b) => { b.disabled = false; });
    }
  }

  // Devuelve el texto escrito, o null si falta el título
  function textoEmergencia() {
    const datos = { titulo: $("emergencia-titulo").value.trim(), mensaje: $("emergencia-mensaje").value.trim() };
    if (datos.titulo) return datos;
    decir("mensaje-emergencia", "mal", "Escribe un título para la emergencia.");
    $("emergencia-titulo").focus();
    return null;
  }

  function tocarEmergencia(evento) {
    if (!estado.emergencia) return;
    const boton = evento.currentTarget;
    if (estado.emergencia.activa) {
      preguntar(boton, "¿Ya pasó? Toca otra vez para desactivar", () => cambiarEmergencia({ activa: false }, "Emergencia desactivada. La sección roja ya no se ve en la página."));
      return;
    }
    const datos = textoEmergencia();
    if (datos) preguntar(boton, "¿Seguro? Toca otra vez para activar", () => cambiarEmergencia({ activa: true, ...datos }, "Emergencia activada. Ya se ve en la página."));
  }
  function guardarTexto() {
    const datos = textoEmergencia();
    if (datos) cambiarEmergencia(datos, "Texto guardado. Ya se ve en la página.");
  }

  /* ========== 8. ARRANQUE ========== */

  function verVista(nombre) {
    for (const b of document.querySelectorAll("[data-vista]")) {
      if (b.dataset.vista === nombre) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
      $("vista-" + b.dataset.vista).hidden = b.dataset.vista !== nombre;
    }
    if (nombre === "canales") window.Canales.mostrar();
    window.scrollTo(0, 0);
  }

  function esperar(texto, conBoton) {
    $("espera-texto").textContent = texto;
    $("reintentar").hidden = !conBoton;
    mostrar("espera");
  }

  // Revisa si la persona es moderadora y abre lo que le toca
  async function abrir() {
    if (!sesion) { olvidarSesion(); return; }
    esperar("Abriendo el panel…");
    try {
      if (await conSesion("/rest/v1/rpc/es_moderador") === true) {
        pintar();
        mostrar("panel");
        await cargar();
        return;
      }
      const persona = await conSesion("/auth/v1/user");
      $("correo-actual").textContent = persona.email;
      $("sql-moderador").textContent = "insert into public.moderadores (user_id, correo)\nselect id, email from auth.users where lower(email) = lower('" +
        persona.email.replace(/'/g, "''") + "')\non conflict (user_id) do nothing returning correo;";
      mostrar("sin-permiso");
    } catch (e) {
      if (e.sinSesion) return;        // ya se mostró la entrada
      esperar(e.sinRed ? "No hay señal. Revisa tu conexión."
        : e.estado === 404 ? "Falta preparar la base de datos: en Supabase, ejecuta supabase.sql (README.md, paso 2)."
        : "Supabase no responde. Intenta en unos minutos.", true);
    }
  }

  async function copiarSql() {
    try {
      await navigator.clipboard.writeText($("sql-moderador").textContent);
      decir("mensaje-permiso", "bien", "Copiado. Ya lo puedes pegar en un mensaje.");
    } catch {
      decir("mensaje-permiso", "mal", "No se pudo copiar. Mantén el dedo sobre el texto y elige «Copiar».");
    }
  }

  function actualizarSolo() {
    if (sesion && !document.hidden && !$("panel").hidden) cargar();
  }

  $("form-entrar").addEventListener("submit", pedirEnlace);
  $("form-emergencia").addEventListener("submit", (e) => e.preventDefault());
  $("reintentar").addEventListener("click", abrir);
  $("ya-tengo-permiso").addEventListener("click", abrir);
  $("copiar-sql").addEventListener("click", copiarSql);
  $("otro-correo").addEventListener("click", cerrarSesion);
  $("salir").addEventListener("click", cerrarSesion);
  $("cambiar-emergencia").addEventListener("click", tocarEmergencia);
  $("guardar-emergencia").addEventListener("click", guardarTexto);
  $("mas-reportes").addEventListener("click", () => { estado.cuantos += 50; pintarReportes(); });
  for (const b of document.querySelectorAll("[data-vista]")) b.addEventListener("click", () => verVista(b.dataset.vista));

  if (!conSupabase) {
    esperar(claveSecreta
      ? "Peligro: en js/config.js está la clave SECRETA de Supabase. Bórrala de ahí, elimínala en Supabase y pon la clave publishable."
      : "El panel necesita Supabase. Sigue el paso 2 y el paso 3 de README.md.");
    return;
  }
  window.Canales.iniciar(guardarCanal, porQueFallo);
  const avisoEnlace = leerEnlace();
  if (!sesion) leerSesion();
  if (avisoEnlace && !sesion) olvidarSesion(avisoEnlace); else abrir();
  document.addEventListener("visibilitychange", actualizarSolo);
  window.addEventListener("online", actualizarSolo);
  setInterval(actualizarSolo, 2 * 60000);
})();
