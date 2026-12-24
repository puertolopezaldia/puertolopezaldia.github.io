// Fase F: la presentación del proyecto y revisiones de que todo encaje entre sí
import fs from "node:fs";
import path from "node:path";
import { test, expect, RAIZ, textosConPocoContraste, controlesChicos } from "./ayudas.mjs";
import "../js/niveles.js";

const { Niveles } = globalThis;
const leer = (archivo) => fs.readFileSync(path.join(RAIZ, archivo), "utf8");
const existe = (archivo) => fs.existsSync(path.join(RAIZ, archivo));
const presentacion = { ruta: "landing.html", sinEsperar: true };

test("la presentación lleva a la página, y la página a la presentación", async ({ page, abrir }) => {
  await abrir();
  await page.getByRole("link", { name: "Conoce el proyecto y cómo ayudar" }).click();
  await expect(page).toHaveURL(/\/PuertoLopez\/landing\.html$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Útil todos los días, salvavidas el día que importa");
  await expect(page.getByRole("link", { name: "Llamar al 911" })).toHaveAttribute("href", "tel:911");
  await expect(page.locator("footer")).toContainText("No reemplazan los avisos oficiales de INAMHI, INOCAR, la Secretaría de Gestión de Riesgos ni el ECU 911.");
  await page.getByRole("link", { name: "Abrir la página" }).click();
  await expect(page).toHaveURL(/\/PuertoLopez\/$/);
  await expect(page.locator("#estado-datos")).toContainText("Actualizado hoy");
});

test("la presentación dice los mismos niveles y consejos que la página", async ({ page, abrir }) => {
  await abrir(presentacion);
  const tarjetas = await page.locator("#niveles .dia").evaluateAll((lista) => lista.map((t) => [Number(t.dataset.nivel), t.querySelector("h3").textContent, t.querySelector("p").textContent]));
  expect(tarjetas).toEqual([1, 2, 3].map((n) => [n, Niveles.NOMBRE[n], Niveles.CONSEJO_MAR[n]]));
});

test("la presentación se lee bien de día y de noche, cabe en 360 px y no usa programas ni otros sitios", async ({ page, abrir }) => {
  const pedidos = [];
  page.on("request", (p) => pedidos.push(new URL(p.url()).hostname));
  await abrir(presentacion);
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    expect(await textosConPocoContraste(page), "contraste en " + colorScheme).toEqual([]);
  }
  expect(await controlesChicos(page)).toEqual([]);
  expect(await page.evaluate(() => document.scripts.length)).toBe(0);
  expect([...new Set(pedidos)]).toEqual(["localhost"]);
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("ningún enlace interno está roto y los títulos van en orden", async ({}, info) => {
  test.skip(info.project.name !== "celular", "Solo lee archivos: basta una vez");
  for (const pagina of ["index.html", "landing.html", "moderar.html"]) {
    const html = leer(pagina).replace(/<!--[\s\S]*?-->/g, "");
    const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
    for (const [, enlace] of html.matchAll(/ (?:href|src)="([^"]*)"/g)) {
      if (/^(https?:|tel:|mailto:)/.test(enlace)) continue;
      const [archivo, seccion] = enlace.split("#");
      if (archivo) expect(existe(archivo === "./" ? "index.html" : archivo), pagina + " → " + enlace).toBe(true);
      else expect(ids.has(seccion), pagina + " → " + enlace).toBe(true);
    }
    // Un h3 nunca aparece sin su h2: así se orientan los lectores de pantalla
    if (pagina !== "moderar.html") {
      const niveles = [...html.matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));
      expect(niveles.filter((n) => n === 1), pagina).toHaveLength(1);
      niveles.forEach((n, i) => expect(n, pagina + ", título " + (i + 1)).toBeLessThanOrEqual((niveles[i - 1] || 0) + 1));
    }
  }
});

test("al compartir el enlace sale una imagen liviana, del tamaño que dice", async ({ page, abrir }, info) => {
  test.skip(info.project.name !== "celular", "Basta una vez");
  for (const pagina of ["index.html", "landing.html"]) {
    const dato = (nombre) => (leer(pagina).match(new RegExp('<meta property="og:' + nombre + '" content="([^"]+)">')) || [])[1];
    expect(dato("title"), pagina).toContain("Puerto López al Día");
    expect(dato("description"), pagina).toBeTruthy();
    // WhatsApp pide la dirección completa y no muestra las imágenes muy pesadas
    expect(dato("image"), pagina).toMatch(/^https:\/\/[^/]+\/(.+\/)?compartir\.jpg$/);
    expect(fs.statSync(path.join(RAIZ, "compartir.jpg")).size).toBeLessThan(300 * 1024);
    await abrir(presentacion);
    const medidas = await page.evaluate(async () => { const i = new Image(); i.src = "compartir.jpg"; await i.decode(); return [i.naturalWidth, i.naturalHeight].map(String); });
    expect(medidas).toEqual([dato("image:width"), dato("image:height")]);
  }
});

test("sw.js guarda todos los archivos que la página usa", async ({}, info) => {
  test.skip(info.project.name !== "celular", "Solo lee archivos: basta una vez");
  const sw = leer("sw.js"), html = leer("index.html");
  const listas = [...sw.matchAll(/const (?:BASICOS|EXTRAS) = \[([\s\S]*?)\];/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((n) => n[1]));
  const usados = [...html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !/^https?:/.test(u));
  expect(usados.length).toBeGreaterThan(6);
  for (const archivo of usados) expect(listas, "falta en las listas de sw.js").toContain(archivo);
  for (const archivo of listas.filter((a) => !/^https?:/.test(a))) expect(existe(archivo === "./" ? "index.html" : archivo), archivo).toBe(true);
  // Los dibujos de las notificaciones también existen
  for (const [, dibujo] of sw.matchAll(/(?:icon|badge): "([^"]+)"/g)) expect(existe(dibujo), dibujo).toBe(true);
});

test("no hay claves secretas en js/config.js", async ({}, info) => {
  test.skip(info.project.name !== "celular", "Solo lee archivos: basta una vez");
  const { SUPABASE_CLAVE } = new Function("window", leer("js/config.js") + "; return window.CONFIG;")({});
  // La clave pública empieza con sb_publishable_, o es una antigua que dice "anon" por dentro
  const vieja = SUPABASE_CLAVE.startsWith("eyJ") && JSON.parse(Buffer.from(SUPABASE_CLAVE.split(".")[1], "base64url").toString()).role;
  expect(SUPABASE_CLAVE === "" || SUPABASE_CLAVE.startsWith("sb_publishable_") || vieja === "anon", "esa clave no es la pública").toBe(true);
});

// Sirve para revisar datos.json después de editarlo: dice qué renglón está mal escrito
test("datos.json está bien escrito", async ({}, info) => {
  test.skip(info.project.name !== "celular", "Solo lee archivos: basta una vez");
  const d = JSON.parse(leer("datos.json"));
  const fecha = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, hora = /^(([01]?\d|2[0-3]):[0-5]\d|24:00)$/, telefono = /^\+?[0-9 ()-]{3,20}$/;
  const categorias = ["Mototaxi", "Pescado y mariscos", "Gasfitero", "Electricista", "Tienda", "Restaurante", "Hospedaje", "Tours", "Otro"];
  const revisar = (lista, reglas) => d[lista].forEach((dato, i) => {
    for (const [campo, regla] of Object.entries(reglas)) expect(regla instanceof RegExp ? regla.test(dato[campo]) : regla(dato[campo]), `${lista}, renglón ${i + 1}: revisa "${campo}"`).toBe(true);
  });
  const texto = (v) => typeof v === "string" && v.trim() !== "";
  expect(d.actualizado).toMatch(fecha);
  expect(Niveles.umbralesMalos(d.umbrales), "revisa los umbrales").toBe(false);
  expect(typeof d.emergencia.activa).toBe("boolean");
  for (const a of d.emergencia.albergues) {
    expect(texto(a.nombre) && a.lat > -5.1 && a.lat < 1.5 && a.lon > -81.2 && a.lon < -75.1, "albergue: revisa nombre, lat y lon de " + a.nombre).toBe(true);
  }
  revisar("cortes", { servicio: (v) => v === "luz" || v === "agua", fecha, desde: hora, hasta: hora, sectores: texto });
  revisar("fuentes_cortes", { nombre: texto, url: /^https?:\/\// });
  revisar("farmacias_turno", { nombre: texto, telefono, desde: fecha, hasta: fecha });
  revisar("telefonos", { nombre: texto, numero: telefono });
  revisar("directorio", { nombre: texto, categoria: (v) => categorias.includes(v), telefono });
  revisar("turismo", { titulo: texto, texto });
});
