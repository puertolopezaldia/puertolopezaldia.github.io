// Fase D: panel de moderadores. La base es un Postgres local con el supabase.sql de verdad.
import { test, expect, AHORA, textosConPocoContraste, controlesChicos } from "./ayudas.mjs";
import { crearFoto } from "./fotos.mjs";
import { MODERADORA, VECINO } from "./supabase-falso.mjs";

const ENLACE = "moderar.html#access_token=token-moderadora&expires_at=1&expires_in=3600&refresh_token=renovar-moderadora&token_type=bearer&type=magiclink";
const ENLACE_VECINO = "moderar.html#access_token=token-vecino&expires_in=3600&refresh_token=renovar-vecino&token_type=bearer&type=magiclink";
const cambios = (supabase) => supabase.pedidos.filter((p) => p.metodo === "PATCH" || p.metodo === "DELETE").map((p) => [p.metodo, p.ruta.split("?")[0].split("/").pop(), p.cuerpo]);
const tarjeta = (page, texto) => page.locator("#lista-reportes .reporte", { hasText: texto });
const toque = (donde, nombre) => donde.getByRole("button", { name: nombre }).click();
// Abre el panel ya con sesión
const entrar = (abrir, supabase, opciones = {}) => abrir({ supabase, ruta: ENLACE, sinEsperar: true, ...opciones });

test("sin sesión muestra el formulario y pide el enlace al correo", async ({ page, abrir, supabase }) => {
  await abrir({ supabase, ruta: "moderar.html", sinEsperar: true });
  await expect(page.locator("#entrada")).toBeVisible();
  await expect(page.locator("#panel")).toBeHidden();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await toque(page, "Enviarme el enlace");
  await expect(page.locator("#mensaje-entrar")).toHaveText("Escribe un correo válido.");
  await page.getByLabel("Tu correo").fill("nueva@prueba.test");
  await toque(page, "Enviarme el enlace");
  await expect(page.locator("#mensaje-entrar")).toContainText("Listo. Te enviamos un enlace a nueva@prueba.test");
  expect(supabase.correos).toEqual([{ correo: "nueva@prueba.test", vuelve_a: "http://localhost:4173/PuertoLopez/moderar.html", cuerpo: { email: "nueva@prueba.test", create_user: true } }]);
});

test("la página pública no enlaza al panel", async ({ page, abrir }) => {
  await abrir();
  expect(await page.locator('a[href*="moderar"]').count()).toBe(0);
});

test("con el enlace del correo entra, limpia la dirección y guarda la sesión solo en esta pestaña", async ({ page, abrir, supabase }) => {
  await entrar(abrir, supabase);
  await expect(page.locator("#panel")).toBeVisible();
  await expect(page.locator("#entrada")).toBeHidden();
  expect(page.url()).toBe("http://localhost:4173/PuertoLopez/moderar.html");
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("plad_sesion")).token)).toBe("token-moderadora");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("token-moderadora");
  await page.reload();
  await expect(page.locator("#panel")).toBeVisible();
});

test("si el enlace cae en la página pública, la manda al panel", async ({ page, abrir, supabase }) => {
  await abrir({ supabase, ruta: ENLACE.replace("moderar.html", ""), sinEsperar: true });
  await expect(page.locator("#panel")).toBeVisible();
  expect(page.url()).toBe("http://localhost:4173/PuertoLopez/moderar.html");
});

test("un enlace vencido lo dice", async ({ page, abrir, supabase }) => {
  await abrir({ supabase, ruta: "moderar.html#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired", sinEsperar: true });
  await expect(page.locator("#entrada-aviso")).toHaveText("Ese enlace ya se usó o ya venció. Pide uno nuevo.");
  expect(page.url()).not.toContain("error");
});

test("quien no es moderador ve las instrucciones, y entra cuando le dan permiso", async ({ page, abrir, supabase }) => {
  await abrir({ supabase, ruta: ENLACE_VECINO, sinEsperar: true });
  await expect(page.locator("#sin-permiso h1")).toHaveText("Tu correo aún no es moderador");
  await expect(page.locator("#correo-actual")).toHaveText(VECINO.email);
  await expect(page.locator("#panel")).toBeHidden();
  const sql = await page.locator("#sql-moderador").textContent();
  expect(sql).toContain("lower('vecino@prueba.test')");
  await toque(page, "Ya me dieron permiso");
  await expect(page.locator("#sin-permiso")).toBeVisible();
  // El SQL que muestra funciona de verdad
  expect((await supabase.bd.query(sql)).rows).toEqual([{ correo: VECINO.email }]);
  await toque(page, "Ya me dieron permiso");
  await expect(page.locator("#panel")).toBeVisible();
  await supabase.bd.query("delete from public.moderadores where user_id = $1", [VECINO.id]);
});

test("las cifras, las cuentas y el gráfico de 7 días", async ({ page, abrir, supabase }) => {
  for (const horas of [0, 1, 2]) await supabase.sembrar({ calle: "Hoy " + horas, horas });
  await supabase.sembrar({ calle: "Oculto por votos", horas: 3, ya_bien: 4, sigue: 1 });
  await supabase.sembrar({ calle: "Cerrado de hoy", horas: 4, estado: "resuelto" });
  await supabase.sembrar({ calle: "De ayer", horas: 20 });
  await supabase.sembrar({ calle: "De hace 3 días", horas: 75 });
  await supabase.sembrar({ calle: "Muy viejo", horas: 24 * 9 });
  await supabase.bd.query("insert into public.negocios (nombre, categoria, telefono, estado) values ('Uno de prueba', 'Otro', '0900000001', 'pendiente'), ('Dos de prueba', 'Otro', '0900000002', 'pendiente'), ('Tres de prueba', 'Otro', '0900000003', 'aprobado')");
  await supabase.bd.query("insert into public.push_suscripciones (endpoint, p256dh, auth) select 'https://fcm.googleapis.com/fcm/send/' || n, repeat('a', 87), repeat('b', 22) from generate_series(1, 7) n");
  await entrar(abrir, supabase);
  await expect(page.locator(".cifra")).toHaveText(["5reportes hoy", "1ocultos por votos", "2negocios por aprobar", "7celulares con alertas"]);
  await expect(page.locator("#cuenta-reportes")).toHaveText("6");
  await expect(page.locator("#cuenta-negocios")).toHaveText("2");
  await expect(page.locator("#semana li")).toHaveCount(7);
  await expect(page.locator("#semana .semana-valor")).toHaveText(["0", "0", "0", "1", "0", "1", "5"]);
  await expect(page.locator("#semana .semana-dia")).toHaveText(["Vie", "Sáb", "Dom", "Lun", "Mar", "Ayer", "Hoy"]);
  const altos = await page.locator("#semana .semana-barra").evaluateAll((b) => b.map((x) => Math.round(x.getBoundingClientRect().height)));
  expect(altos[6]).toBeGreaterThan(80);
  expect(altos[3]).toBeCloseTo(altos[6] / 5, -1);
  await expect(page.locator("#pestanas-reportes button")).toHaveText(["Abiertos (6)", "Cerrados (1)"]);
  await expect(tarjeta(page, "Oculto por votos")).toContainText("Oculto por los votos");
  await expect(page.locator("#lista-reportes")).not.toContainText("Muy viejo");
});

test("Resuelto y Reabrir envían el cambio correcto, y la página pública lo refleja", async ({ page, context, abrir, supabase }) => {
  const r = await supabase.sembrar({ calle: "Calle de prueba uno", sigue: 2 });
  await entrar(abrir, supabase);
  await expect(tarjeta(page, "Calle de prueba uno")).toContainText(/Hace 1 h\. Hoy, 06:(09|10)\. Sigue así: 2\. Ya está bien: 0\./);
  await toque(tarjeta(page, "Calle de prueba uno"), "Resuelto");
  await expect(page.locator("#globo")).toHaveText("Marcado como resuelto: Calle de prueba uno");
  await expect(page.locator("#lista-reportes")).toHaveText("No hay reportes abiertos.");
  expect(cambios(supabase)).toEqual([["PATCH", "reportes", { estado: "resuelto" }]]);
  expect(supabase.pedidos.find((p) => p.metodo === "PATCH").ruta).toContain("id=eq." + r.id);
  const publica = await context.newPage();
  await publica.clock.setFixedTime(new Date(AHORA));
  await publica.goto("./");
  await expect(publica.locator("#reportes-lista")).toHaveText("No hay calles reportadas en los últimos 7 días.");

  await toque(page, "Cerrados (1)");
  await toque(tarjeta(page, "Calle de prueba uno"), "Reabrir");
  await expect(page.locator("#globo")).toHaveText("Abierto otra vez: Calle de prueba uno");
  expect(cambios(supabase).at(-1)).toEqual(["PATCH", "reportes", { estado: "abierto", falso: false }]);
  await publica.reload();
  await expect(publica.locator("#reportes-lista")).toContainText("Calle de prueba uno");
});

test("Falso borra también la foto, y pregunta antes", async ({ page, abrir, supabase }) => {
  const id = "55555555-5555-4555-8555-555555555555";
  await supabase.sembrar({ id, foto: id + ".jpg", calle: "Reporte falso de prueba" });
  await supabase.sembrar({ calle: "Falso sin foto", horas: 2 });
  for (const n of [id + ".jpg", id + "-mini.jpg"]) {
    supabase.fotos.set(n, await crearFoto(page, 160, 120));
    await supabase.bd.query("insert into storage.objects (bucket_id, name) values ('fotos', $1)", [n]);
  }
  await entrar(abrir, supabase);
  await expect(tarjeta(page, "Reporte falso de prueba").locator("img")).toBeVisible();
  await toque(tarjeta(page, "Reporte falso de prueba"), "Falso");
  expect(cambios(supabase)).toEqual([]);
  await toque(tarjeta(page, "Reporte falso de prueba"), "Se borra la foto. Toca otra vez");
  await expect(page.locator("#globo")).toHaveText("Marcado como falso: Reporte falso de prueba");
  expect(cambios(supabase)).toEqual([
    ["DELETE", "fotos", { prefixes: [id + ".jpg", id + "-mini.jpg"] }],
    ["PATCH", "reportes", { estado: "resuelto", falso: true, foto: null }]
  ]);
  expect(supabase.fotos.size).toBe(0);
  // Sin foto no hace falta preguntar
  await toque(tarjeta(page, "Falso sin foto"), "Falso");
  await expect(page.locator("#lista-reportes")).toHaveText("No hay reportes abiertos.");
  await toque(page, "Cerrados (2)");
  await expect(tarjeta(page, "Reporte falso de prueba").locator(".etiqueta")).toHaveText("Falso");
});

test("Borrar foto quita solo la foto", async ({ page, abrir, supabase }) => {
  const id = "66666666-6666-4666-8666-666666666666";
  await supabase.sembrar({ id, foto: id + ".jpg" });
  for (const n of [id + ".jpg", id + "-mini.jpg"]) { supabase.fotos.set(n, await crearFoto(page, 160, 120)); await supabase.bd.query("insert into storage.objects (bucket_id, name) values ('fotos', $1)", [n]); }
  await entrar(abrir, supabase);
  await toque(tarjeta(page, "Calle de prueba"), "Borrar foto");
  await toque(tarjeta(page, "Calle de prueba"), "¿Borrar? Toca otra vez");
  await expect(page.locator("#globo")).toContainText("Foto borrada");
  expect(cambios(supabase).at(-1)).toEqual(["PATCH", "reportes", { foto: null }]);
  expect(supabase.fotos.size).toBe(0);
  await expect(tarjeta(page, "Calle de prueba").locator("img")).toHaveCount(0);
  await expect(tarjeta(page, "Calle de prueba").getByRole("button", { name: "Borrar foto" })).toHaveCount(0);
});

test("Ver en el mapa abre la página en ese punto", async ({ page, abrir, supabase }) => {
  await supabase.sembrar({ lat: -1.5312, lon: -80.7955 });
  await entrar(abrir, supabase);
  const enlace = tarjeta(page, "Calle de prueba").getByRole("link", { name: "Ver en el mapa" });
  await expect(enlace).toHaveAttribute("href", "./?lat=-1.5312&lon=-80.7955#mapa");
  await page.goto("./?lat=-1.5312&lon=-80.7955#mapa");
  await expect(page.locator("#nota-rios")).toContainText("tramos");
  await expect(page.locator("path.marca-reporte")).toHaveCount(1);
  // El mapa y el punto se miden en el mismo instante: la página todavía puede estar acomodándose
  const [dx, dy] = await page.evaluate(() => {
    const centro = (q) => { const c = document.querySelector(q).getBoundingClientRect(); return [c.x + c.width / 2, c.y + c.height / 2]; };
    const mapa = centro("#lienzo"), punto = centro("path.marca-reporte");
    return [punto[0] - mapa[0], punto[1] - mapa[1]];
  });
  expect(Math.abs(dx)).toBeLessThan(3);
  expect(Math.abs(dy)).toBeLessThan(3);
});

test("Aprobar, Rechazar y Quitar negocios", async ({ page, context, abrir, supabase }) => {
  await supabase.bd.query("insert into public.negocios (nombre, categoria, telefono, detalle) values ('Hostal de prueba', 'Hospedaje', '0900000004', 'Cuartos de prueba'), ('Publicidad de prueba', 'Otro', '0900000005', null)");
  await entrar(abrir, supabase);
  await page.locator('[data-vista="negocios"]').click();
  const negocio = (texto) => page.locator("#lista-negocios .negocio", { hasText: texto });
  await expect(negocio("Hostal de prueba").getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/593900000004");
  await toque(negocio("Hostal de prueba"), "Aprobar");
  await expect(page.locator("#globo")).toHaveText("Ya está en el directorio: Hostal de prueba");
  await toque(negocio("Publicidad de prueba"), "Rechazar");
  await expect(page.locator("#lista-negocios")).toHaveText("No hay negocios por aprobar.");
  expect(cambios(supabase)).toEqual([["PATCH", "negocios", { estado: "aprobado" }], ["PATCH", "negocios", { estado: "rechazado" }]]);
  await expect(page.locator("#cuenta-negocios")).toHaveText("0");
  const publica = await context.newPage();
  await publica.clock.setFixedTime(new Date(AHORA));
  await publica.goto("./");
  await expect(publica.locator("#negocios-lista")).toContainText("Hostal de prueba");
  await expect(publica.locator("#negocios-lista")).not.toContainText("Publicidad de prueba");
  await toque(page, "Publicados (1)");
  await toque(negocio("Hostal de prueba"), "Quitar del directorio");
  await toque(negocio("Hostal de prueba"), "¿Quitar? Toca otra vez");
  await expect(page.locator("#lista-negocios")).toHaveText("Todavía no hay negocios publicados desde el panel.");
});

test("Canales: se revisan en el mapa, se aprueban, se rechazan y se quitan", async ({ page, context, abrir, supabase }) => {
  const sembrar = (tipo, nombre, puntos) => supabase.bd.query("insert into public.cauces (tipo, nombre, puntos, creado) values ($1, $2, $3, now() - interval '2 hours')", [tipo, nombre, JSON.stringify(puntos)]);
  await sembrar("Canal", "Canal del barrio de prueba", [[-1.5571, -80.8133], [-1.559, -80.8124], [-1.561, -80.8099]]);
  await sembrar("Quebrada", null, [[-1.565, -80.81], [-1.566, -80.811]]);
  await entrar(abrir, supabase);
  await expect(page.locator("#cuenta-canales")).toHaveText("2");
  await page.locator('[data-vista="canales"]').click();
  await expect(page.getByRole("heading", { name: "Canales", level: 1 })).toBeVisible();
  const canal = (texto) => page.locator("#lista-canales .negocio", { hasText: texto });
  await expect(canal("Canal del barrio de prueba")).toContainText("Canal, 590 metros");
  await expect(canal("Canal del barrio de prueba")).toContainText("Dibujado hace 2 h.");
  await expect(canal("Quebrada sin nombre")).toBeVisible();

  // El enlace muestra el dibujo en la página, encima de todo, aunque todavía no esté aprobado
  const enlace = "./?linea=-1.5571,-80.8133;-1.559,-80.8124;-1.561,-80.8099#mapa";
  await expect(canal("Canal del barrio de prueba").getByRole("link", { name: "Ver en el mapa" })).toHaveAttribute("href", enlace);
  const publica = await context.newPage();
  await publica.clock.setFixedTime(new Date(AHORA));
  await publica.goto(enlace);
  await expect(publica.locator("#nota-rios")).toHaveText("5 tramos de ríos y quebradas en el mapa.");
  await expect(publica.locator(".rotulo")).toHaveText("Dibujo por revisar");
  await expect(publica.locator("#guia")).toBeHidden();
  const dentro = await publica.evaluate(() => { const l = document.querySelector("path.por-revisar").getBoundingClientRect(), m = document.querySelector("#lienzo").getBoundingClientRect(); return l.width > 50 && l.left > m.left && l.right < m.right && l.top > m.top && l.bottom < m.bottom; });
  expect(dentro).toBe(true);

  await toque(canal("Canal del barrio de prueba"), "Aprobar");
  await expect(page.locator("#globo")).toHaveText("Ya está en el mapa: Canal del barrio de prueba");
  await toque(canal("Quebrada sin nombre"), "Rechazar");
  await expect(page.locator("#lista-canales")).toHaveText("No hay canales por aprobar.");
  await expect(page.locator("#cuenta-canales")).toHaveText("0");
  expect(cambios(supabase)).toEqual([["PATCH", "cauces", { estado: "aprobado" }], ["PATCH", "cauces", { estado: "rechazado" }]]);
  await publica.goto("./");
  await expect(publica.locator("#nota-rios")).toHaveText("5 tramos de ríos y quebradas en el mapa. Además, 1 que dibujaron los vecinos.");
  await expect(publica.locator("path.cauce-vecinos")).toHaveCount(1);

  await toque(page, "Publicados (1)");
  await toque(canal("Canal del barrio de prueba"), "Quitar del mapa");
  await toque(canal("Canal del barrio de prueba"), "¿Quitar? Toca otra vez");
  await expect(page.locator("#lista-canales")).toHaveText("Todavía no hay canales dibujados por los vecinos en el mapa.");
  await publica.goto("./?otra"); await expect(publica.locator("#nota-rios")).toHaveText("5 tramos de ríos y quebradas en el mapa.");
});

test("Activar y desactivar la emergencia envían el cambio correcto", async ({ page, context, abrir, supabase }) => {
  await entrar(abrir, supabase);
  await page.locator('[data-vista="emergencia"]').click();
  await expect(page.locator("#emergencia-estado")).toContainText("La emergencia está apagada.");
  await expect(page.getByRole("button", { name: "Guardar los cambios del texto" })).toBeHidden();
  await toque(page, "Activar emergencia");
  await expect(page.locator("#mensaje-emergencia")).toHaveText("Escribe un título para la emergencia.");
  await page.getByLabel("Título").fill("Desborde de prueba");
  await page.getByLabel("Mensaje: qué pasa").fill("Mensaje de prueba.\nVe al albergue de prueba.");
  await toque(page, "Activar emergencia");
  expect(cambios(supabase)).toEqual([]);
  await toque(page, "¿Seguro? Toca otra vez para activar");
  await expect(page.locator("#mensaje-emergencia")).toHaveText("Emergencia activada. Ya se ve en la página.");
  expect(cambios(supabase)).toEqual([["PATCH", "emergencia", { activa: true, titulo: "Desborde de prueba", mensaje: "Mensaje de prueba.\nVe al albergue de prueba." }]]);
  expect(supabase.pedidos.find((p) => p.metodo === "PATCH").ruta).toContain("id=eq.1");
  await expect(page.locator("#emergencia-estado")).toContainText("La emergencia está ACTIVA.");
  await expect(page.locator("#cuenta-emergencia")).toBeVisible();

  const publica = await context.newPage();
  await publica.clock.setFixedTime(new Date(AHORA));
  await publica.goto("./");
  await expect(publica.locator("#emergencia-titulo")).toHaveText("Desborde de prueba");

  await page.getByLabel("Título").fill("Desborde de prueba, sector norte");
  await toque(page, "Guardar los cambios del texto");
  await expect(page.locator("#mensaje-emergencia")).toHaveText("Texto guardado. Ya se ve en la página.");
  await toque(page, "Desactivar emergencia");
  await toque(page, "¿Ya pasó? Toca otra vez para desactivar");
  await expect(page.locator("#mensaje-emergencia")).toContainText("Emergencia desactivada");
  expect(cambios(supabase).at(-1)).toEqual(["PATCH", "emergencia", { activa: false }]);
  await publica.reload();
  await expect(publica.locator("#estado-datos")).toContainText("Actualizado");
  await expect(publica.locator("#emergencia")).toBeHidden();
});

test("la sesión se renueva sola antes de vencer, y si ya no se puede, pide entrar otra vez", async ({ page, abrir, supabase }) => {
  await supabase.sembrar({});
  const s = await entrar(abrir, supabase, { ruta: ENLACE.replace("expires_in=3600", "expires_in=20") });
  await expect(page.locator("#panel")).toBeVisible();
  const renovaciones = () => supabase.pedidos.filter((p) => p.ruta.includes("grant_type=refresh_token"));
  await expect.poll(() => renovaciones().length).toBe(1);
  expect(renovaciones()[0].cuerpo).toEqual({ refresh_token: "renovar-moderadora" });
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("plad_sesion")).token)).toBe("token-renovado");
  // La base ya no reconoce esa sesión: se renueva y repite el cambio sin que la persona lo note
  s.cortado = true;
  supabase.tokens.delete("token-renovado");
  await toque(tarjeta(page, "Calle de prueba"), "Resuelto");
  await expect(page.locator("#globo")).toContainText("Marcado como resuelto");
  // Y si tampoco se puede renovar, vuelve a la entrada
  let antes = -1;                         // primero se espera a que el panel termine de cargar
  await expect.poll(() => { const igual = antes === supabase.pedidos.length; antes = supabase.pedidos.length; return igual; }, { intervals: [400] }).toBe(true);
  supabase.tokens.delete("token-renovado");
  await page.evaluate(() => { const x = JSON.parse(sessionStorage.getItem("plad_sesion")); x.renovar = "vencido"; sessionStorage.setItem("plad_sesion", JSON.stringify(x)); });
  await page.reload();
  await expect(page.locator("#entrada-aviso")).toHaveText("Tu sesión terminó. Entra otra vez.");
  expect(await page.evaluate(() => sessionStorage.getItem("plad_sesion"))).toBeNull();
});

test("Cerrar sesión borra la sesión de verdad", async ({ page, abrir, supabase }) => {
  await supabase.sembrar({ calle: "Calle que no debe quedar a la vista" });
  await entrar(abrir, supabase);
  await expect(tarjeta(page, "Calle que no debe")).toBeVisible();
  await toque(page, "Cerrar sesión");
  await expect(page.locator("#entrada")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("plad_sesion"))).toBeNull();
  await expect.poll(() => supabase.tokens.has("token-moderadora")).toBe(false);
  await page.reload();
  await expect(page.locator("#entrada")).toBeVisible();
});

test("si le quitan el permiso o se va la señal, no dice que guardó", async ({ page, abrir, supabase }) => {
  await supabase.sembrar({});
  const s = await entrar(abrir, supabase);
  await expect(tarjeta(page, "Calle de prueba")).toBeVisible();
  s.cortado = true; supabase.cortado = true;
  await toque(tarjeta(page, "Calle de prueba"), "Resuelto");
  await expect(tarjeta(page, "Calle de prueba").locator(".mensaje")).toHaveText("No hay señal. No se guardó: intenta otra vez.");
  supabase.cortado = false;
  await supabase.bd.query("delete from public.moderadores");
  await toque(tarjeta(page, "Calle de prueba"), "Resuelto");
  await expect(tarjeta(page, "Calle de prueba").locator(".mensaje")).toHaveText("No se guardó. Tu correo ya no tiene permiso de moderador.");
  expect((await supabase.bd.query("select estado from public.reportes")).rows).toEqual([{ estado: "abierto" }]);
  await supabase.bd.query("insert into public.moderadores (user_id, correo) values ($1, $2)", [MODERADORA.id, MODERADORA.email]);
});

test("dice cuándo se revisaron las alertas y avisa si se detuvieron", async ({ page, abrir, supabase }) => {
  await entrar(abrir, supabase);
  const aviso = page.locator("#alertas-aviso");
  await expect(aviso).toContainText("todavía no se han puesto en marcha");
  await supabase.bd.query("insert into public.estado_alertas (clave, nivel, actualizado) values ('mar', 2, now() - interval '12 minutes')");
  await page.reload();
  await expect(aviso).toHaveText(/última revisión hace 1[12] min/);
  await supabase.bd.query("update public.estado_alertas set actualizado = now() - interval '9 hours 30 minutes'");
  await page.reload();
  await expect(aviso).toContainText("no revisan nada desde hace 9 h");
  await expect(aviso).toHaveClass(/aviso-rojo/);
});

test("con más de mil reportes los carga todos, de a pocos en pantalla", async ({ page, abrir, supabase }) => {
  await supabase.bd.query("insert into public.reportes (lat, lon, calle, tipo, gravedad, creado) select -1.56, -80.81, 'Calle de prueba ' || n, 'Lodo', 2, now() - make_interval(mins => 2 + n) from generate_series(1, 1005) n");
  await entrar(abrir, supabase);
  await expect(page.locator("#cuenta-reportes")).toHaveText("1005");
  await expect(page.locator("#lista-reportes .reporte")).toHaveCount(50);
  await toque(page, "Ver más");
  await expect(page.locator("#lista-reportes .reporte")).toHaveCount(100);
});

test("el código que escriban los vecinos se ve como texto", async ({ page, abrir, supabase }) => {
  let alertas = 0; page.on("dialog", (d) => { alertas++; d.dismiss(); });
  const malo = "<img src=x onerror=alert(1)>";
  await supabase.sembrar({ calle: malo, detalle: malo });
  await supabase.bd.query("insert into public.negocios (nombre, categoria, telefono, detalle) values ($1, 'Otro', '0900000004', $1)", [malo]);
  await supabase.bd.query("update public.emergencia set titulo = $1, mensaje = $1", [malo]);
  await entrar(abrir, supabase);
  await expect(tarjeta(page, malo)).toBeVisible();
  await page.locator('[data-vista="negocios"]').click();
  await expect(page.locator("#lista-negocios")).toContainText(malo);
  await expect(page.locator('img[src="x"], img[onerror]')).toHaveCount(0);
  expect(alertas).toBe(0);
});

test("los problemas de correo se explican en palabras simples", async ({ page, abrir, supabase }) => {
  const s = await abrir({ supabase, ruta: "moderar.html", sinEsperar: true });
  s.cortado = true;
  await page.getByLabel("Tu correo").fill("nueva@prueba.test");
  const casos = [[429, "over_email_send_rate_limit", "Se pidieron muchos enlaces"], [400, "email_address_not_authorized", "todavía no puede escribir a ese correo"], [422, "otp_disabled", "está cerrado el registro"], [500, "", "No se pudo enviar el enlace"]];
  for (const [codigo, error_code, texto] of casos) {
    await page.context().route("https://prueba.supabase.co/auth/v1/otp**", (ruta) => ruta.fulfill({ status: codigo, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json", body: JSON.stringify({ code: codigo, error_code, msg: "x" }) }));
    await toque(page, "Enviarme el enlace");
    await expect(page.locator("#mensaje-entrar")).toContainText(texto);
  }
});

test("sin Supabase configurado explica qué falta", async ({ page, abrir }) => {
  await abrir({ ruta: "moderar.html", sinEsperar: true });
  await expect(page.locator("#espera-texto")).toHaveText("El panel necesita Supabase. Sigue el paso 2 y el paso 3 de README.md.");
});

test("sin señal lo dice y deja intentar otra vez", async ({ page, abrir, supabase }) => {
  supabase.cortado = true;
  const s = await entrar(abrir, supabase); s.cortado = true;
  await expect(page.locator("#espera-texto")).toHaveText("No hay señal. Revisa tu conexión.");
  supabase.cortado = false;
  await toque(page, "Intentar otra vez");
  await expect(page.locator("#panel")).toBeVisible();
});

test("panel: contraste, botones de 44 px y 360 px de ancho, de día y de noche", async ({ page, abrir, supabase }) => {
  await supabase.sembrar({ calle: "Una calle de prueba con un nombre larguísimo para ver que no se salga del cuadro ni de la pantalla", ya_bien: 3, detalle: "Detalle de prueba." });
  await supabase.sembrar({ gravedad: 2, horas: 30 }); await supabase.sembrar({ gravedad: 1, horas: 50, estado: "resuelto", falso: true });
  await supabase.bd.query("insert into public.negocios (nombre, categoria, telefono, detalle) values ('Negocio de prueba', 'Otro', '0900000004', 'Detalle')");
  await supabase.bd.query("insert into public.cauces (tipo, nombre, puntos) values ('Canal', 'Un canal de prueba con un nombre larguísimo para ver que no se salga del cuadro', '[[-1.557,-80.8133],[-1.559,-80.8124]]')");
  await supabase.bd.query("update public.emergencia set activa = true, titulo = 'Prueba'");
  await entrar(abrir, supabase);
  await expect(page.locator("#lista-reportes .reporte")).toHaveCount(2);
  const ancho = page.viewportSize().width;
  const revisar = async (que) => {
    for (const colorScheme of ["light", "dark"]) { await page.emulateMedia({ colorScheme }); expect(await textosConPocoContraste(page), que + ", " + colorScheme).toEqual([]); }
    expect(await controlesChicos(page), que).toEqual([]);
    if (ancho < 600) { await page.setViewportSize({ width: 360, height: 740 }); expect(await page.evaluate(() => document.documentElement.scrollWidth), que).toBeLessThanOrEqual(360); }
  };
  await revisar("reportes abiertos");
  await toque(page, "Cerrados (1)"); await revisar("reportes cerrados");
  await page.locator('[data-vista="negocios"]').click(); await revisar("negocios");
  await page.locator('[data-vista="canales"]').click(); await expect(page.locator("#lista-canales .negocio")).toHaveCount(1); await revisar("canales");
  await page.locator('[data-vista="emergencia"]').click(); await expect(page.locator("#emergencia-estado")).toContainText("ACTIVA"); await revisar("emergencia");
  await toque(page, "Cerrar sesión"); await expect(page.locator("#entrada")).toBeVisible(); await revisar("entrada");
});
