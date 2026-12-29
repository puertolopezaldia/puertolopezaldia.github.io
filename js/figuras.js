/*
  FIGURAS: los números convertidos en algo que se entiende de un vistazo

  Índice:
   1. La ola al lado de una persona (sección "El mar")
   2. La lluvia medida en baldes (sección "El clima")

  Las dos cambian al tocar las barras del gráfico que tienen debajo. Los datos y
  los niveles llegan ya calculados desde js/app.js: aquí solo se dibujan.
*/
window.Figuras = (function () {
  "use strict";

  const { crear, metros, milimetros, numero } = window.Ayudas;
  const calma = matchMedia("(prefers-reduced-motion: reduce)");

  // Como crear(), pero para dibujos SVG
  function trazo(etiqueta, atributos, ...hijos) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", etiqueta);
    for (const [nombre, valor] of Object.entries(atributos || {})) el.setAttribute(nombre, valor);
    el.append(...hijos.flat());
    return el;
  }

  /* ========== 1. LA OLA AL LADO DE UNA PERSONA ========== */

  const PERSONA = 1.65;                      // metros
  const ANCHO = 360, ALTO = 232, PISO = 200; // medidas del dibujo; PISO es la parte más baja de la ola
  const LARGO_OLA = 190;                     // de una cresta a la siguiente, en el dibujo

  // Hasta dónde le llega la ola a una persona de esa altura
  function hastaDonde(altura) {
    if (altura < .3) return "Le llegan al tobillo a una persona.";
    if (altura < .7) return "Le llegan a la rodilla a una persona.";
    if (altura < 1.1) return "Le llegan a la cintura a una persona.";
    if (altura < 1.35) return "Le llegan al pecho a una persona.";
    if (altura < 1.55) return "Le llegan al cuello a una persona.";
    if (altura < 1.85) return "Son tan altas como una persona.";
    if (altura < 2.9) return "Son más altas que una persona.";
    if (altura < 3.5) return "Son casi el doble de altas que una persona.";
    return "Son más del doble de altas que una persona.";
  }

  let ola = null;                            // piezas del dibujo, cuando ya existe

  function armarOla(caja) {
    const frase = crear("figcaption", { class: "figura-frase" });
    const fondo = trazo("path", { class: "fig-ola-fondo" }), agua = trazo("path", { class: "fig-ola-agua" });
    const espuma = trazo("path", { class: "fig-ola-espuma" });
    const regla = trazo("g"), peligro = trazo("line", { class: "fig-peligro", x1: 0, x2: ANCHO });
    const letraPeligro = trazo("text", { class: "fig-letra fig-letra-peligro", x: ANCHO - 6, "text-anchor": "end" });
    // Una persona hecha con trazos gruesos de puntas redondas: tronco, brazos y piernas
    const miembro = (d, grosor) => trazo("path", { class: "fig-persona", d, "stroke-width": grosor });
    const persona = trazo("g", null, miembro("M0-90.5v.01", 17), miembro("M0-68v18", 17), miembro("M-11.2-70l-1.8 24M11.2-70l1.8 24", 5.4), miembro("M-4.4-48V-3.6M4.4-48V-3.6", 7.4));
    const dibujo = trazo("svg", { class: "figura-dibujo", viewBox: "0 0 " + ANCHO + " " + ALTO, "aria-hidden": "true", focusable: "false" },
      regla, fondo, agua, espuma,
      trazo("path", { class: "fig-suelo", d: "M0 " + PISO + "h96c16 0 26 6 44 32H0z" }),
      persona, peligro, letraPeligro,
      trazo("text", { class: "fig-letra fig-letra-suelo", x: 6, y: ALTO - 9 }, "Persona de 1,65\u00a0m"));
    caja.replaceChildren(frase, dibujo);
    ola = { caja, frase, fondo, agua, espuma, regla, peligro, letraPeligro, persona, altura: null, meta: 0, ritmo: 10, escala: 56, reloj: 0, visible: false, pedido: 0 };
    new IntersectionObserver(([f]) => { ola.visible = f.isIntersecting; moverOla(); }).observe(caja);
    calma.addEventListener("change", moverOla);
  }

  // Dibuja el perfil del agua. "corrido" mueve las crestas hacia la persona.
  function perfil(altura, corrido) {
    let linea = "";
    for (let x = 84; x <= ANCHO + 6; x += 6) {
      const orilla = Math.min(1, Math.max(0, (x - 92) / 70));          // junto a la orilla la ola se acaba
      const s = .5 + .5 * Math.cos(((x - 250) / LARGO_OLA + corrido) * 2 * Math.PI);
      const y = PISO + 6 - 6 * orilla - altura * ola.escala * Math.pow(s, 1.7) * orilla * orilla * (3 - 2 * orilla);
      linea += (linea ? "L" : "M") + x + " " + y.toFixed(1);
    }
    return linea;
  }

  function pintarOla() {
    const corrido = ola.reloj / ola.ritmo;
    const frente = perfil(ola.altura, corrido), cierre = "V" + ALTO + "H84Z";
    ola.agua.setAttribute("d", frente + cierre);
    ola.espuma.setAttribute("d", frente);
    ola.fondo.setAttribute("d", perfil(ola.altura * .72, corrido * .8 + .42) + cierre);
  }

  function moverOla() {
    if (!ola || ola.altura === null) return;
    if (calma.matches || !ola.visible) { ola.altura = ola.meta; pintarOla(); return; }
    if (ola.pedido) return;
    let antes = performance.now();
    const cuadro = (t) => {
      ola.pedido = 0;
      if (!ola.visible || document.hidden || calma.matches) return;
      ola.pedido = requestAnimationFrame(cuadro);
      if (t - antes < 30) return;
      const paso = Math.min(100, t - antes) / 1000;
      antes = t;
      ola.reloj += paso;
      ola.altura += (ola.meta - ola.altura) * Math.min(1, paso * 5);   // pasa de una altura a otra sin saltos
      pintarOla();
    };
    ola.pedido = requestAnimationFrame(cuadro);
  }
  document.addEventListener("visibilitychange", moverOla);

  /*
    d: { cuando: "Ahora", altura: 1.6 (o null), periodo, peligro: 2.5 }
  */
  function mostrarOla(caja, d) {
    if (!ola || ola.caja !== caja) armarOla(caja);
    caja.hidden = false;
    const hay = d.altura !== null;
    ola.frase.replaceChildren(d.cuando + ": olas de", crear("strong", null, hay ? metros(d.altura) : "Sin datos"),
      hay ? hastaDonde(d.altura) : "No sabemos cómo estarán a esa hora.");
    ola.ritmo = Math.min(20, Math.max(6, d.periodo || 10));

    // Si la ola es muy alta, todo el dibujo se achica para que quepa
    const escala = Math.min(56, (PISO - 14) / Math.max(d.peligro + .5, d.tope + .3));
    if (escala !== ola.escala || !ola.regla.childNodes.length) {
      ola.escala = escala;
      const y = (m) => (PISO - m * escala).toFixed(1);
      ola.regla.replaceChildren(...[1, 2, 3, 4, 5].filter((m) => PISO - m * escala > 4).flatMap((m) => [
        trazo("line", { class: "fig-regla", x1: 0, x2: ANCHO, y1: y(m), y2: y(m) }),
        trazo("text", { class: "fig-letra", x: 6, y: PISO - m * escala - 6 }, m + "\u00a0m")]));
      ola.persona.setAttribute("transform", "translate(66 " + PISO + ") scale(" + (PERSONA * escala / 100).toFixed(3) + ")");
      ola.peligro.setAttribute("y1", y(d.peligro));
      ola.peligro.setAttribute("y2", y(d.peligro));
      ola.letraPeligro.setAttribute("y", PISO - d.peligro * escala - 8);
      ola.letraPeligro.textContent = "Peligro: " + metros(d.peligro);
    }
    ola.meta = hay ? d.altura : 0;
    if (ola.altura === null) { ola.altura = ola.meta; pintarOla(); }
    moverOla();
  }

  /* ========== 2. LA LLUVIA MEDIDA EN BALDES ========== */

  const POR_BALDE = 20;                      // un balde tiene 20 litros, y 1 mm de lluvia es 1 litro por metro cuadrado
  let baldes = null;

  // En palabras de todos los días, redondeado al medio balde: "2 baldes y medio"
  function enBaldes(n) {
    const medios = Math.round(n * 2), enteros = Math.floor(medios / 2), y = medios % 2 ? " y medio" : "";
    if (!medios) return "menos de medio balde";
    if (!enteros) return "medio balde";
    return (enteros === 1 ? "un balde" : numero(enteros) + " baldes") + y;
  }

  function unBalde() {
    const agua = trazo("rect", { class: "balde-agua", x: 0, y: 14, width: 60, height: 47 });
    const el = trazo("svg", { class: "balde", viewBox: "0 0 60 64" },
      trazo("path", { class: "balde-asa", d: "M6 15C10-3 50-3 54 15" }),
      trazo("path", { class: "balde-lata", d: "M4 14h52l-7 47H11z" }),
      trazo("g", { "clip-path": "url(#forma-balde)" }, agua),
      trazo("path", { class: "balde-asa", d: "M4 14h52l-7 47H11z" }));
    return { el, agua };
  }

  /*
    d: { cuando: "Ahora", mm: 22 (o null), tope: lo más que lloverá, precaucion: 20, peligro: 50 }
  */
  function mostrarBaldes(caja, d) {
    const cuantos = Math.min(10, Math.max(5, Math.ceil(Math.max(d.tope || 0, d.peligro * 1.6) / POR_BALDE)));
    if (!baldes || baldes.caja !== caja || baldes.lista.length !== cuantos || baldes.marcas !== d.precaucion + "/" + d.peligro) {
      const frase = crear("figcaption", { class: "figura-frase" });
      const lista = Array.from({ length: cuantos }, unBalde);
      const fila = crear("div", { class: "baldes", "aria-hidden": "true" },
        trazo("svg", { width: 0, height: 0, class: "dibujos" }, trazo("clipPath", { id: "forma-balde" }, trazo("path", { d: "M4 14h52l-7 47H11z" }))),
        lista.map((b) => b.el));
      const marca = (clase, texto, mm) => {
        const el = crear("span", { class: clase }, texto + " " + milimetros(mm));
        el.style.left = Math.min(60, (mm / (cuantos * POR_BALDE)) * 100) + "%";
        return el;
      };
      const marcas = crear("div", { class: "baldes-marcas" }, marca("marca-2", "Precaución", d.precaucion), marca("marca-3", "Peligro", d.peligro));
      fila.style.setProperty("--cuantos", cuantos);
      caja.replaceChildren(frase, crear("div", { class: "figura-dibujo" }, fila, marcas,
        crear("p", { class: "figura-nota" }, "Cada balde tiene 20 litros.")));
      baldes = { caja, frase, lista, marcas: d.precaucion + "/" + d.peligro };
    }
    caja.hidden = false;
    const mm = d.mm === null ? 0 : d.mm, n = mm / POR_BALDE;
    baldes.frase.replaceChildren(d.cuando + ": lluvia de 24 horas", crear("strong", null, d.mm === null ? "Sin datos" : milimetros(mm)),
      d.mm === null ? "No sabemos cuánto lloverá hasta esa hora."
        : mm === 0 ? "Nada de lluvia."
        : "Es como vaciar " + enBaldes(n) + " en cada metro cuadrado.");
    baldes.lista.forEach(({ agua }, i) => { agua.style.transform = "scaleY(" + Math.min(1, Math.max(0, n - i)).toFixed(3) + ")"; });
  }

  return { mostrarOla, mostrarBaldes };
})();
