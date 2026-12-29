// Fase B: reportes, fotos, votos y directorio (demostración y Supabase)
import { test, expect, AHORA, leerJSON, textosConPocoContraste, controlesChicos, llenar, enviar, siguiente, pasoActual, cerrarVentana } from "./ayudas.mjs";
import { crearFoto, conDatosOcultos, tieneDatosOcultos, medidas } from "./fotos.mjs";

const TRAMPA_CODIGO = "<img src=x onerror=alert(1)>";
const mensaje = (page) => page.locator("#mensaje-reporte");
const filas = (page) => page.locator("#reportes-lista .reporte");
const marcas = (page) => page.locator("path.marca-reporte");
const listo = (page) => expect(page.locator("#nota-rios")).toContainText("tramos");

const abrirDesdeArriba = (page) => page.locator("#portada-reportar").click();

test("demostración: un reporte con foto de 2400 px aparece en la lista y en el mapa", async ({ page, abrir }) => {
  const foto = conDatosOcultos(await crearFoto(page, 2400, 1800, 0.35));
  await abrir(); await listo(page);
  await expect(page.locator("#aviso-demo")).toContainText("Modo de demostración");
  await expect(page.locator("#reportes-lista")).toContainText("No hay calles reportadas en los últimos 7 días.");
  await llenar(page, { foto, detalle: "Agua hasta la rodilla (de prueba)." });
  await enviar(page);
  await expect(mensaje(page)).toHaveText("Gracias. Tu reporte ya está en el mapa.");
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page)).toContainText("Inundada: Calle de prueba, frente al parque");
  await expect(filas(page)).toContainText("No se puede pasar");
  await expect(filas(page)).toContainText("Hace un momento");
  await expect(marcas(page)).toHaveCount(1);
  await expect(marcas(page)).toHaveAttribute("fill", "#d7263d");
  expect(await filas(page).locator("img").evaluate((i) => i.decode().then(() => [i.naturalWidth, i.naturalHeight]))).toEqual([120, 160]);

  // "Ver en el mapa" cierra el formulario y abre el reporte nuevo. Al tocar la lista pasa lo mismo.
  const ventana = page.locator(".leaflet-popup .ventana");
  await page.clock.setSystemTime(new Date(AHORA));      // el reloj camina: Leaflet lo necesita para mover el mapa
  await page.getByRole("button", { name: "Ver en el mapa" }).click();
  await expect(page.locator("#reportar-ventana")).toBeHidden();
  await expect(ventana).toContainText("Agua hasta la rodilla (de prueba).");
  await page.locator(".leaflet-popup-close-button").click();
  await expect(ventana).toHaveCount(0);
  await filas(page).locator(".reporte-abrir").click();
  await expect(ventana).toContainText("Agua hasta la rodilla (de prueba).");
  await expect(ventana.locator(".ventana-foto")).toBeVisible();
  await expect(ventana.getByRole("button", { name: "Sigue así" })).toBeVisible();

  // La foto quedó girada como se tomó, sin datos ocultos y liviana
  const guardada = await page.evaluate(() => JSON.parse(localStorage.getItem("plad_demo_reportes"))[0].fotoGrande);
  const bytes = Buffer.from(guardada.split(",")[1], "base64");
  expect(bytes.length).toBeLessThan(480000);
  expect(tieneDatosOcultos(bytes)).toBe(false);
  expect(medidas(bytes)).toEqual({ ancho: 960, alto: 1280 });

  // Sigue ahí al recargar
  await page.reload();
  await expect(filas(page)).toHaveCount(1);
  await expect(marcas(page)).toHaveCount(1);
});

test("Supabase: el reporte y la foto se guardan, y otro celular los ve", async ({ page, abrir, supabase, browserName }) => {
  test.skip(browserName === "webkit", "Playwright no puede leer las fotos que envía WebKit. Que lleguen completas se revisa más abajo");
  const foto = conDatosOcultos(await crearFoto(page, 2400, 1800, 1));      // con mucho ruido: la peor foto posible
  await abrir({ supabase }); await listo(page);
  await expect(page.locator("#aviso-demo")).toBeHidden();
  await llenar(page, { foto, gravedad: "Con dificultad", tipo: "Lodo" });
  await enviar(page);
  await expect(mensaje(page)).toHaveText("Gracias. Tu reporte ya está en el mapa.");
  await expect(filas(page)).toHaveCount(1);
  await expect(marcas(page)).toHaveAttribute("fill", "#f2a516");

  const { rows: [r] } = await supabase.bd.query("select * from public.reportes");
  expect(r).toMatchObject({ calle: "Calle de prueba, frente al parque", tipo: "Lodo", gravedad: 2, detalle: null, estado: "abierto", falso: false, foto: r.id + ".jpg" });
  expect(r.lat).toBeGreaterThan(-1.75); expect(r.lat).toBeLessThan(-1.38);
  expect([...supabase.fotos.keys()].sort()).toEqual([r.id + "-mini.jpg", r.id + ".jpg"]);
  const grande = supabase.fotos.get(r.id + ".jpg"), mini = supabase.fotos.get(r.id + "-mini.jpg");
  expect(grande.length).toBeLessThan(480000);
  expect(grande.length).toBeGreaterThan(50000);
  expect(tieneDatosOcultos(grande) || tieneDatosOcultos(mini)).toBe(false);
  expect(mini.length).toBeLessThan(30000);
  expect(Math.max(medidas(mini).ancho, medidas(mini).alto)).toBe(160);

  // Otro celular, sin nada guardado, ve lo mismo
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(filas(page)).toContainText("Lodo: Calle de prueba");
  await expect(filas(page).locator("img")).toHaveAttribute("src", new RegExp(r.id + "-mini\\.jpg$"));
  await filas(page).locator(".reporte-abrir").click();
  await expect(page.locator(".ventana-foto")).toHaveAttribute("src", new RegExp(r.id + "\\.jpg$"));
  await expect.poll(() => page.locator(".ventana-foto").evaluate((i) => i.naturalWidth)).toBeGreaterThan(300);
});

test("una calle con código se ve como texto y nunca se ejecuta", async ({ page, abrir, supabase }) => {
  let alertas = 0;
  page.on("dialog", (d) => { alertas++; d.dismiss(); });
  await supabase.sembrar({ calle: TRAMPA_CODIGO, detalle: TRAMPA_CODIGO });
  await supabase.bd.query("insert into public.negocios (nombre, categoria, telefono, detalle, estado) values ($1, 'Otro', '0900000000', $1, 'aprobado')", [TRAMPA_CODIGO]);
  await supabase.bd.query("update public.emergencia set activa = true, titulo = $1, mensaje = $1", [TRAMPA_CODIGO]);
  await abrir({ supabase }); await listo(page);
  await expect(filas(page)).toContainText("Inundada: " + TRAMPA_CODIGO);
  await expect(page.locator("#emergencia-titulo")).toHaveText(TRAMPA_CODIGO);
  await expect(page.locator("#emergencia-calles")).toContainText(TRAMPA_CODIGO);
  await expect(page.locator("#negocios-lista")).toContainText(TRAMPA_CODIGO);
  await filas(page).locator(".reporte-abrir").click();
  await expect(page.locator(".ventana")).toContainText(TRAMPA_CODIGO);

  // También si lo escribe un vecino en el formulario
  await page.keyboard.press("Escape");
  await llenar(page, { calle: TRAMPA_CODIGO, detalle: TRAMPA_CODIGO });
  await enviar(page);
  await expect(filas(page)).toHaveCount(2);
  await expect(page.locator('img[src="x"], img[onerror]')).toHaveCount(0);
  expect(alertas).toBe(0);
});

for (const modo of ["demostración", "Supabase"]) {
  test(modo + ": el voto se cuenta una vez y los botones quedan desactivados", async ({ page, abrir, supabase }) => {
    await supabase.sembrar({ id: "33333333-3333-4333-8333-333333333333", sigue: 2 });
    if (modo === "demostración") await page.addInitScript((creado) => {
      if (!localStorage.getItem("plad_demo_reportes")) localStorage.setItem("plad_demo_reportes", JSON.stringify([{ id: "33333333-3333-4333-8333-333333333333", lat: -1.5571, lon: -80.8122, calle: "Calle de prueba", tipo: "Inundada", gravedad: 3, detalle: null, creado, sigue: 2, ya_bien: 0 }]));
    }, new Date(new Date(AHORA).getTime() - 3600000).toISOString());
    const s = await abrir(modo === "Supabase" ? { supabase } : {}); await listo(page);
    await expect(filas(page)).toContainText("Hace 1 h. Confirmado por 2 vecinos");
    const sigue = filas(page).getByRole("button", { name: "Sigue así" }), yaBien = filas(page).getByRole("button", { name: "Ya está bien" });
    await sigue.click();
    await expect(filas(page)).toContainText("Confirmado por 3 vecinos");
    await expect(filas(page)).toContainText("Gracias por avisar");
    await expect(sigue).toBeDisabled(); await expect(yaBien).toBeDisabled();
    await expect(sigue).toHaveAttribute("aria-pressed", "true");

    // En la ventana del mapa pasa lo mismo, y también después de recargar
    await filas(page).locator(".reporte-abrir").click();
    await expect(page.locator(".ventana").getByRole("button", { name: "Ya está bien" })).toBeDisabled();
    await page.reload();
    await expect(filas(page)).toContainText("Confirmado por 3 vecinos");
    await expect(yaBien).toBeDisabled();

    if (modo !== "Supabase") return;
    const votos = async () => (await supabase.bd.query("select tipo, quien from public.votos order by id desc")).rows;
    expect(await votos()).toHaveLength(3);
    expect((await votos())[0].quien).toMatch(/^[0-9a-f]{64}$/);
    // Si el celular olvida que votó, la base no acepta un segundo voto
    await page.evaluate(() => localStorage.removeItem("plad_votos"));
    await page.reload();
    s.cortado = true;                     // el navegador anota el 409 en la consola: es lo esperado
    await yaBien.click();
    await expect(filas(page)).toContainText("Ya habías votado");
    await expect(yaBien).toBeDisabled();
    expect(await votos()).toHaveLength(3);
  });
}

test("se vota desde la ventana del mapa y un reporte con 3 'ya está bien' de más se oculta", async ({ page, abrir, supabase }) => {
  await supabase.sembrar({ calle: "Calle que ya se arregló", ya_bien: 2 });
  await abrir({ supabase }); await listo(page);
  await filas(page).locator(".reporte-abrir").click();
  await page.locator(".ventana").getByRole("button", { name: "Ya está bien" }).click();
  await expect(filas(page).locator(".votos-mensaje")).toHaveText("Gracias por avisar");
  await page.waitForTimeout(500);                       // si el mapa creyera que lo tocaron a él, cerraría la ventana en 200 ms
  await expect(page.locator(".ventana .votos-mensaje")).toHaveText("Gracias por avisar");
  await expect(page.locator(".pin")).toHaveCount(0);     // ni marcaría un lugar para reportar
  await expect(page.locator("#ficha-lugar")).toBeHidden();
  await page.reload();
  await expect(page.locator("#reportes-lista")).toContainText("No hay calles reportadas en los últimos 7 días.");
  await expect(marcas(page)).toHaveCount(0);
});

test("la ventana del reporte se ve completa, también en un celular chico", async ({ page, abrir, supabase }) => {
  const id = "44444444-4444-4444-8444-444444444444";
  supabase.fotos.set(id + ".jpg", await crearFoto(page, 800, 600));
  supabase.fotos.set(id + "-mini.jpg", await crearFoto(page, 160, 120));
  await supabase.sembrar({ id, foto: id + ".jpg", calle: "Calle de prueba con un nombre muy largo, frente a la escuela de prueba", detalle: "Detalle de prueba bastante largo para que la ventana crezca todo lo posible y haya que deslizarla por dentro si no cabe en el mapa." });
  await abrir({ supabase }); await listo(page);
  await page.clock.setSystemTime(new Date(AHORA));      // el reloj camina: Leaflet lo necesita para mover el mapa
  const cabe = (que) => expect.poll(async () => {
    const m = await page.locator("#lienzo").boundingBox(), v = await page.locator(que).boundingBox();
    return v.y >= m.y && v.x >= m.x && v.x + v.width <= m.x + m.width && v.y + v.height <= m.y + m.height;
  }).toBe(true);
  await filas(page).locator(".reporte-abrir").click();
  await cabe(".leaflet-popup-content-wrapper");
  await cabe(".ventana .votos");                        // los botones se ven sin deslizar
  if (page.viewportSize().width < 600) {
    await page.setViewportSize({ width: 360, height: 600 });
    await filas(page).locator(".reporte-abrir").click();
    await cabe(".leaflet-popup-content-wrapper");
  }
  await expect(page.locator(".leaflet-control-zoom")).toBeHidden();
  await page.locator(".ventana").getByRole("button", { name: "Sigue así" }).click();
  await expect(page.locator(".ventana .votos-mensaje")).toHaveText("Gracias por avisar");
  await page.locator(".leaflet-popup-close-button").click();
  await expect(page.locator(".leaflet-control-zoom")).toBeVisible();
});

test("si falta algo, cada paso lo dice y no deja seguir", async ({ page, abrir, supabase }) => {
  await abrir({ supabase }); await listo(page);
  const error = (campo) => page.locator("#error-" + campo);
  await abrirDesdeArriba(page); await pasoActual(page, 1);
  await siguiente(page); await pasoActual(page, 1);
  await expect(error("lugar")).toHaveText("Falta marcar el lugar en el mapa.");
  await expect(page.locator("#usar-ubicacion")).toBeFocused();
  await page.locator("#lienzo").click({ position: { x: 60, y: 120 } });
  await expect(error("lugar")).toBeHidden();
  await siguiente(page); await pasoActual(page, 2);

  await page.locator("#calle").fill("ab");
  await siguiente(page); await pasoActual(page, 2);
  await expect(error("calle")).toHaveText("Escribe la calle o una referencia.");
  await expect(page.locator("#calle")).toBeFocused();
  await page.locator("#calle").fill("abc");               // al corregirlo, el mensaje se borra
  await expect(error("calle")).toBeHidden();
  await page.locator("#calle").press("Enter");            // "Enter" pasa al siguiente, no envía
  await pasoActual(page, 3);

  await siguiente(page); await pasoActual(page, 3);
  await expect(error("tipo")).toHaveText("Elige qué pasa.");
  await page.locator(".opcion", { hasText: "Lodo" }).click();
  await expect(error("tipo")).toBeHidden(); await pasoActual(page, 4);

  await siguiente(page); await pasoActual(page, 4);
  await expect(error("gravedad")).toHaveText("Elige si se puede pasar.");
  await page.locator(".gravedad", { hasText: "Con dificultad" }).click(); await pasoActual(page, 5);
  await expect(page.locator("#resumen")).toHaveText("Lodo. Se pasa con dificultad. abc");
  expect(supabase.pedidos.filter((p) => p.metodo === "POST")).toEqual([]);
});

test("el campo trampa y la espera de 60 segundos frenan el abuso", async ({ page, abrir, supabase }) => {
  await abrir({ supabase }); await listo(page);
  await llenar(page);
  await page.locator("#sitio-web").evaluate((e) => { e.value = "http://publicidad.prueba"; });
  await enviar(page);
  await expect(mensaje(page)).toHaveText("Gracias. Tu reporte ya está en el mapa.");
  expect(supabase.pedidos.filter((p) => p.metodo === "POST")).toEqual([]);
  await cerrarVentana(page);

  await llenar(page); await enviar(page);
  await expect(filas(page)).toHaveCount(1);
  await cerrarVentana(page);
  await llenar(page, { calle: "Otra calle de prueba", lugar: { x: 60, y: 200 } }); await enviar(page);
  await expect(mensaje(page)).toHaveText("Espera 60 segundos para enviar otro reporte.");
  await expect(page.locator("#calle")).toHaveValue("Otra calle de prueba");
  await page.clock.setFixedTime(new Date(new Date(AHORA).getTime() + 61000));
  await enviar(page);
  await expect(filas(page)).toHaveCount(2);
});

test("mi ubicación marca el lugar en el mapa", async ({ page, context, abrir }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -1.5602, longitude: -80.8101 });
  await abrir(); await listo(page);
  await abrirDesdeArriba(page);
  await page.getByRole("button", { name: "Usar mi ubicación" }).click();
  await expect(page.locator("#lugar-texto")).toContainText("Lugar marcado");
  await expect(page.locator(".pin")).toBeVisible();
  await expect(page.locator("#error-lugar")).toBeHidden();
  await llenar(page, { lugar: null }); await enviar(page);
  await expect(filas(page)).toHaveCount(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("plad_demo_reportes"))[0])).toMatchObject({ lat: -1.5602, lon: -80.8101 });
});

test("si estoy lejos de Puerto López, lo dice y no marca nada", async ({ page, context, abrir }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: -0.18, longitude: -78.47 });       // Quito
  await abrir(); await listo(page);
  await abrirDesdeArriba(page);
  await page.getByRole("button", { name: "Usar mi ubicación" }).click();
  await expect(page.locator("#error-lugar")).toHaveText("Ese punto está fuera de la zona de Puerto López. Toca otro lugar del mapa.");
  await expect(page.locator(".pin")).toHaveCount(0);
});

test("sin permiso de ubicación dice qué hacer", async ({ page, abrir }) => {
  await page.addInitScript(() => { navigator.geolocation.getCurrentPosition = (_, fallo) => fallo({ code: 1 }); });
  await abrir(); await listo(page);
  await abrirDesdeArriba(page);
  await page.getByRole("button", { name: "Usar mi ubicación" }).click();
  await expect(page.locator("#error-lugar")).toHaveText("No diste permiso para usar tu ubicación. Toca el mapa para marcar el lugar.");
  await expect(page.locator("#usar-ubicacion")).toBeEnabled();
});

for (const [codigo, razon] of [[503, "El servicio no responde."], [429, "Hay demasiados envíos en este momento."]]) {
  test("si la base responde " + codigo + ", el reporte queda guardado y se envía después", async ({ page, abrir, supabase }) => {
    const s = await abrir({ supabase }); await listo(page);
    s.cortado = true;                     // el navegador anota los errores 4xx y 5xx en la consola
    await llenar(page);
    supabase.fallar = (p) => (p.metodo === "POST" ? codigo : 0);
    await enviar(page);
    await expect(mensaje(page)).toHaveText(razon + " Tu reporte quedó guardado en este celular. Se enviará en unos minutos.");
    await page.getByRole("button", { name: "Entendido" }).click();
    await expect(page.locator("#pendientes")).toContainText("Inundada: Calle de prueba, frente al parque");
    supabase.fallar = null;
    await page.getByRole("button", { name: "Enviar ahora" }).click();
    await expect(page.locator("#globo")).toHaveText("Listo: ya se envió lo que tenías guardado (Calle de prueba, frente al parque).");
    await expect(page.locator("#pendientes")).toBeHidden();
    await expect(filas(page)).toHaveCount(1);
  });
}

for (const privado of [false, true]) {
  test("la foto que esperó en el celular se envía completa" + (privado ? ", también en el modo privado del iPhone" : ""), async ({ page, abrir, supabase }) => {
    const foto = await crearFoto(page, 1600, 1200, 0.3);
    await page.addInitScript((privado) => {
      // En modo privado, el iPhone se niega a guardar un Blob
      const poner = IDBObjectStore.prototype.put;
      if (privado) IDBObjectStore.prototype.put = function (dato) { const r = poner.call(this, dato); if (dato.foto && dato.foto.grande instanceof Blob) this.transaction.abort(); return r; };
      // Anota cuánto pesa cada foto en el momento de subirla
      const pedir = window.fetch;
      window.fotosSubidas = [];
      window.fetch = async (direccion, opciones) => {
        if (opciones && opciones.body instanceof FormData) for (const v of opciones.body.values()) if (v instanceof Blob) window.fotosSubidas.push(await v.arrayBuffer().then((b) => b.byteLength, () => 0));
        return pedir(direccion, opciones);
      };
    }, privado);
    const s = await abrir({ supabase }); await listo(page);
    s.cortado = true;
    supabase.fallar = (p) => (p.metodo === "POST" ? 503 : 0);
    await llenar(page, { foto });
    await enviar(page);
    await expect(mensaje(page)).toHaveText("El servicio no responde. Tu reporte quedó guardado en este celular. Se enviará en unos minutos.");
    supabase.fallar = null;
    await page.reload();
    await expect(page.locator("#globo")).toHaveText("Listo: ya se envió lo que tenías guardado (Calle de prueba, frente al parque).");
    const pesos = await page.evaluate(() => window.fotosSubidas);
    expect(pesos).toHaveLength(2);
    expect(pesos[0]).toBeGreaterThan(20000); expect(pesos[0]).toBeLessThan(480000);
    expect(pesos[1]).toBeGreaterThan(500); expect(pesos[1]).toBeLessThan(30000);
    expect([...supabase.fotos.keys()]).toHaveLength(2);
    await expect(page.locator("#pendientes")).toBeHidden();
  });
}

test("si la foto que esperaba no se pudo subir, lo dice", async ({ page, abrir, supabase }) => {
  const foto = await crearFoto(page, 600, 400);
  const s = await abrir({ supabase }); await listo(page);
  s.cortado = true;
  supabase.fallar = (p) => (p.metodo === "POST" ? 503 : 0);
  await llenar(page, { foto });
  await enviar(page);
  await expect(mensaje(page)).toContainText("quedó guardado en este celular");
  await cerrarVentana(page);
  supabase.fallar = (p) => (p.ruta.startsWith("/storage") ? 400 : 0);
  await page.getByRole("button", { name: "Enviar ahora" }).click();
  await expect(page.locator("#globo")).toHaveText("Listo: ya se envió lo que tenías guardado (Calle de prueba, frente al parque). Alguna foto no se pudo subir.");
  await expect(filas(page)).toHaveCount(1);
});

test("si la base rechaza el dato, lo dice, no lo guarda y no borra lo escrito", async ({ page, abrir, supabase }) => {
  const s = await abrir({ supabase }); await listo(page);
  s.cortado = true;
  await llenar(page);
  supabase.fallar = (p) => (p.metodo === "POST" ? 400 : 0);
  await enviar(page);
  await expect(mensaje(page)).toHaveText("No se pudo enviar. Revisa los datos e intenta otra vez.");
  await expect(page.locator("#calle")).toHaveValue("Calle de prueba, frente al parque");
  await expect(page.locator("#pendientes")).toBeHidden();
  supabase.fallar = null;
  await enviar(page);
  await expect(filas(page)).toHaveCount(1);
});

test("si solo falla la foto, el aviso se envía igual y lo dice", async ({ page, abrir, supabase }) => {
  const foto = await crearFoto(page, 600, 400);
  const s = await abrir({ supabase }); await listo(page);
  s.cortado = true;
  supabase.fallar = (p) => (p.ruta.startsWith("/storage") ? 400 : 0);
  await llenar(page, { foto });
  await enviar(page);
  await expect(mensaje(page)).toHaveText("Gracias. Tu reporte ya está en el mapa. La foto no se pudo subir.");
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page).locator("img")).toHaveCount(0);           // la foto que no llegó no deja un hueco
  await expect(page.locator("#pendientes")).toBeHidden();
});

test("la foto se puede quitar, y un archivo que no es foto da un mensaje claro", async ({ page, abrir }) => {
  const foto = await crearFoto(page, 600, 400);
  await abrir(); await listo(page);
  await expect(page.locator("#foto")).toHaveAttribute("capture", "environment");
  await llenar(page);
  await page.locator("#foto").setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: foto });
  await expect(page.locator("#vista-previa")).toBeVisible();
  await page.getByRole("button", { name: "Quitar foto" }).click();
  await expect(page.locator("#vista-previa")).toBeHidden();
  await page.locator("#foto").setInputFiles({ name: "nota.jpg", mimeType: "image/jpeg", buffer: Buffer.from("no soy una foto") });
  await expect(page.locator("#error-foto")).toHaveText("No pudimos leer esa foto. Prueba con otra.");
  await enviar(page);
  await expect(filas(page)).toHaveCount(1);
  await expect(filas(page).locator("img")).toHaveCount(0);
});

test("el botón flotante abre el formulario con el mapa y no estorba donde ya hay otro igual", async ({ page, abrir }) => {
  await abrir(); await listo(page);
  const flotante = page.locator("#flotante");
  await expect(page.locator("#portada-reportar")).toBeInViewport();
  await expect(flotante).toBeHidden();                    // arriba ya está "Reportar una calle"
  const ir = (donde) => page.evaluate((d) => { const e = document.querySelector(d); window.scrollTo({ top: e.getBoundingClientRect().top + scrollY - 80, behavior: "instant" }); }, donde);
  await ir("#mapa-casa"); await expect(flotante).toBeHidden();              // sobre el mapa se toca la calle
  await ir("#telefonos"); await expect(flotante).toBeHidden();              // nunca tapa "Llamar al 911"
  await page.evaluate(() => window.scrollTo({ top: 1e6, behavior: "instant" })); await expect(flotante).toBeHidden();
  await ir("#mar");
  await expect(flotante).toBeVisible();
  await expect(flotante).toHaveText("Reportar calle");
  // Al bajar queda redondo; al subir vuelve a decir qué hace. El nombre no se pierde nunca
  await page.evaluate(() => window.scrollBy({ top: 200, behavior: "instant" }));
  await expect.poll(async () => (await flotante.boundingBox()).width).toBeLessThan(75);
  await expect(page.getByRole("button", { name: "Reportar calle" })).toBeVisible();
  await page.evaluate(() => window.scrollBy({ top: -60, behavior: "instant" }));
  await expect.poll(async () => (await flotante.boundingBox()).width).toBeGreaterThan(150);
  await flotante.click();
  await pasoActual(page, 1);
  await expect(page.locator("#lienzo")).toBeInViewport({ ratio: 0.95 });
  await expect(page.getByRole("heading", { name: "¿Dónde es?" })).toBeFocused();
  await expect(flotante).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator("#reportar-ventana")).toBeHidden();
  await expect(flotante).toBeVisible();
  await expect(flotante).toBeFocused();
});

test("la lista muestra 8 y luego el resto; la pastilla apaga los reportes del mapa", async ({ page, abrir, supabase }) => {
  for (let i = 1; i <= 10; i++) await supabase.sembrar({ calle: "Calle de prueba " + i, gravedad: (i % 3) + 1, horas: i });
  await abrir({ supabase }); await listo(page);
  await expect(filas(page)).toHaveCount(8);
  await expect(filas(page).first()).toContainText("Calle de prueba 1");
  await expect(marcas(page)).toHaveCount(10);
  await page.getByRole("button", { name: "Ver los otros 2" }).click();
  await expect(filas(page)).toHaveCount(10);
  await expect(page.locator("#reportes-mas")).toBeHidden();
  await expect(page.locator(".reporte-abrir").nth(8)).toBeFocused();
  await page.locator('[data-capa="reportes"]').click();
  await expect(marcas(page)).toHaveCount(0);
  // Al tocar un reporte de la lista, la capa se vuelve a prender
  await page.locator(".reporte-abrir").nth(4).click();
  await expect(marcas(page)).toHaveCount(10);
  await expect(page.locator(".ventana")).toContainText("Calle de prueba 5");
});

test("con Supabase, la tabla de emergencia manda sobre datos.json", async ({ page, abrir, supabase }) => {
  await supabase.sembrar({ calle: "Vía de prueba cerrada" });
  const manual = leerJSON("manual.json");
  Object.assign(manual.emergencia, { activa: true, titulo: "Título de datos.json" });
  await abrir({ supabase, manual }); await listo(page);
  await expect(page.locator("#emergencia")).toBeHidden();
  await supabase.bd.query("update public.emergencia set activa = true, titulo = 'Desborde de prueba', mensaje = 'Ve al albergue de prueba.'");
  await page.reload();
  await expect(page.locator("#emergencia-titulo")).toHaveText("Desborde de prueba");
  await expect(page.locator("#emergencia-calles")).toContainText("Vía de prueba cerrada");
  await expect(page.locator("#emergencia-albergues")).toContainText("Albergue de prueba Uno");
  await expect(page.locator("#compartir")).toHaveAttribute("href", /Desborde%20de%20prueba/);
  await expect(page.locator("#compartir")).toHaveAttribute("href", /V%C3%ADa%20de%20prueba%20cerrada/);
});

test("si Supabase se cae, no dice que todo está bien", async ({ page, abrir, supabase }) => {
  await supabase.sembrar({ calle: "Calle guardada de prueba" });
  await supabase.bd.query("update public.emergencia set activa = true, titulo = 'Emergencia de prueba'");
  const s = await abrir({ supabase }); await listo(page);
  s.cortado = true;
  supabase.fallar = () => 503;
  await page.reload();
  await expect(page.locator("#reportes-aviso")).toHaveText("No pudimos buscar reportes nuevos. Estos son de las 07:10.");
  await expect(filas(page)).toContainText("Calle guardada de prueba");
  await expect(page.locator("#emergencia-titulo")).toHaveText("Emergencia de prueba");
  // Primera visita sin poder cargar los reportes: tampoco dice "nadie ha reportado"
  await page.evaluate(() => { localStorage.removeItem("plad_reportes"); localStorage.removeItem("plad_negocios"); });
  await page.reload();
  await expect(page.locator("#reportes-aviso")).toHaveText("No pudimos cargar los reportes. Intenta más tarde.");
  await expect(page.locator("#reportes-lista")).toBeEmpty();
  await expect(page.locator("#emergencia-calles")).toHaveText("No pudimos cargar los reportes. Pregunta antes de salir.");
  await expect(page.locator("#directorio-nota")).toHaveText("3 negocios. No pudimos cargar todos los negocios. Intenta más tarde.");
});

test("el directorio une las dos listas, filtra y busca sin importar tildes", async ({ page, abrir, supabase }) => {
  await supabase.bd.query("insert into public.negocios (nombre, categoria, telefono, detalle, estado) values ('Hostal de prueba', 'Hospedaje', '+593 90 000 0004', 'Cuartos de prueba', 'aprobado'), ('Negocio sin revisar', 'Tours', '0900000005', null, 'pendiente'), ('Negocio rechazado', 'Tours', '0900000006', null, 'rechazado')");
  await abrir({ supabase });
  const negocios = page.locator("#negocios-lista .negocio");
  await expect(negocios).toHaveCount(4);
  await expect(page.locator("#directorio-nota")).toHaveText("4 negocios");
  await expect(page.locator("#negocios-lista")).not.toContainText(/sin revisar|rechazado/);
  await expect(page.locator("#categorias button")).toHaveText(["Todos", "Mototaxi", "Pescado y mariscos", "Gasfitero", "Hospedaje"]);

  await page.locator("#categorias").getByRole("button", { name: "Hospedaje" }).click();
  await expect(negocios).toHaveCount(1);
  await expect(negocios).toContainText("Hostal de prueba");
  await expect(page.locator("#categorias").getByRole("button", { name: "Hospedaje" })).toHaveAttribute("aria-pressed", "true");
  await expect(negocios.locator(".boton-whatsapp")).toHaveAttribute("href", "https://wa.me/593900000004");
  await page.locator("#categorias").getByRole("button", { name: "Todos" }).click();

  await page.getByLabel("Buscar un negocio").fill("CANERIAS");
  await expect(negocios).toHaveCount(1);
  await expect(negocios).toContainText("Gasfitería de prueba");
  await expect(negocios.locator(".boton-whatsapp")).toHaveCount(0);            // un teléfono fijo no tiene WhatsApp
  await expect(negocios.locator('a[href="tel:052000000"]')).toBeVisible();
  await page.getByLabel("Buscar un negocio").fill("zapatos");
  await expect(page.locator("#directorio-nota")).toHaveText("No encontramos negocios con esa búsqueda.");
  await page.getByLabel("Buscar un negocio").fill("mototaxi");
  await expect(negocios.locator(".boton-whatsapp")).toHaveAttribute("href", "https://wa.me/593900000002");
});

for (const modo of ["demostración", "Supabase"]) {
  test(modo + ": inscribir un negocio", async ({ page, abrir, supabase }) => {
    await abrir(modo === "Supabase" ? { supabase } : {});
    await page.getByText("Inscribe tu negocio gratis").click();
    const form = page.locator("#form-negocio"), aviso = page.locator("#mensaje-negocio");
    await form.getByRole("button").click();
    await expect(aviso).toHaveText("Escribe el nombre del negocio.");
    await form.getByLabel("Nombre del negocio").fill("Tienda nueva de prueba");
    await form.getByRole("button").click();
    await expect(aviso).toHaveText("Elige una categoría.");
    await form.getByLabel("Categoría").selectOption("Tienda");
    await form.getByLabel("Teléfono o WhatsApp del negocio").fill("12ab");
    await form.getByRole("button").click();
    await expect(aviso).toHaveText("Escribe un teléfono válido, solo con números.");
    await form.getByLabel("Teléfono o WhatsApp del negocio").fill("090 000 0007");
    await form.getByRole("button").click();
    if (modo === "Supabase") {
      await expect(aviso).toHaveText("Recibido. Un moderador lo revisará antes de publicarlo.");
      expect((await supabase.bd.query("select nombre, categoria, telefono, detalle, estado from public.negocios")).rows)
        .toEqual([{ nombre: "Tienda nueva de prueba", categoria: "Tienda", telefono: "090 000 0007", detalle: null, estado: "pendiente" }]);
      await page.reload();
      await expect(page.locator("#directorio-nota")).toHaveText("3 negocios");
    } else {
      await expect(aviso).toContainText("Guardado solo en este celular");
      await expect(page.locator("#negocios-lista")).toContainText("Tienda nueva de prueba");
      await expect(page.locator("#negocios-lista")).toContainText("De demostración: solo se ve en este celular.");
    }
  });
}

test("sin negocios invita a inscribirse, y no muestra filtros vacíos", async ({ page, abrir }) => {
  await abrir({ manual: { directorio: [] } });
  await expect(page.locator("#directorio-nota")).toHaveText("Todavía no hay negocios en la lista. Inscribe el tuyo: es gratis.");
  await expect(page.locator("#directorio-filtros")).toBeHidden();
});

test("si pegan la clave secreta en config.js, avisa en rojo y no la usa", async ({ page, abrir }) => {
  await abrir({ config: { SUPABASE_URL: "https://prueba.supabase.co", SUPABASE_CLAVE: "sb_secret_de_prueba" } });
  await expect(page.locator("#aviso-demo")).toContainText("está la clave SECRETA de Supabase");
  await expect(page.locator("#aviso-demo")).toHaveClass(/aviso-rojo/);
});

test("formularios: contraste, tamaño, etiquetas y 360 px, de día y de noche", async ({ page, abrir, supabase }) => {
  test.slow();                                             // en WebKit sola ya toma 20 segundos
  const foto = await crearFoto(page, 600, 400);
  await supabase.sembrar({ sigue: 1, calle: "Una calle de prueba con un nombre larguísimo para ver que no se salga de la pantalla ni del cuadro blanco" });
  await supabase.sembrar({ gravedad: 2 }); await supabase.sembrar({ gravedad: 1 });
  const s = await abrir({ supabase }); await listo(page);
  await page.getByText("Inscribe tu negocio gratis").click();
  await page.locator("#form-negocio").getByRole("button").click();
  await filas(page).nth(1).getByRole("button", { name: "Sigue así" }).click();
  await expect(filas(page).nth(1)).toContainText("Gracias por avisar");
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    expect(await textosConPocoContraste(page), "con errores, " + colorScheme).toEqual([]);
  }
  expect(await controlesChicos(page)).toEqual([]);

  // Cada paso del formulario, con su error a la vista y después lleno
  const revisar = async (que) => {
    await page.evaluate(() => { for (const a of document.querySelector("#reportar-ventana").getAnimations({ subtree: true })) if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish(); });
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      expect(await textosConPocoContraste(page, "#reportar-ventana"), que + ", " + colorScheme).toEqual([]);
    }
    expect(await controlesChicos(page), que).toEqual([]);
    const cabe = await page.evaluate(() => [...document.querySelectorAll("#reportar-ventana, #reportar-cuerpo")].every((e) => e.scrollWidth <= e.clientWidth + 1));
    expect(cabe, que + ": no se sale por los lados").toBe(true);
  };
  await page.setViewportSize({ width: 360, height: 740 });
  await abrirDesdeArriba(page);
  await siguiente(page); await revisar("paso 1 con error");
  await page.locator("#lienzo").click({ position: { x: 60, y: 120 } }); await revisar("paso 1");
  await siguiente(page); await siguiente(page); await revisar("paso 2 con error");
  await page.locator("#calle").fill("Calle de prueba"); await revisar("paso 2");
  await siguiente(page); await siguiente(page); await revisar("paso 3 con error");
  await page.locator(".opcion", { hasText: "Socavón" }).click(); await pasoActual(page, 4);
  await siguiente(page); await revisar("paso 4 con error");
  for (const gravedad of ["Sí, con cuidado", "Con dificultad", "No se puede"]) {
    await page.locator(".gravedad", { hasText: gravedad }).click(); await pasoActual(page, 5);
    await page.locator("#paso-atras").click(); await pasoActual(page, 4);
    await revisar("paso 4: " + gravedad);
  }
  await siguiente(page);
  await page.locator("#foto").setInputFiles({ name: "foto.jpg", mimeType: "image/jpeg", buffer: foto });
  await expect(page.locator("#vista-previa")).toBeVisible(); await revisar("paso 5");
  await enviar(page);
  await expect(mensaje(page)).toHaveText("Gracias. Tu reporte ya está en el mapa."); await revisar("al final");
  await page.getByRole("button", { name: "Ver en el mapa" }).click();
  await expect(page.locator(".leaflet-popup .ventana")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(s.errores).toEqual([]);
});
