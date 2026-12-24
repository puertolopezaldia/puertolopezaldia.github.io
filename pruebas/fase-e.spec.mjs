// Fase E: activar las alertas en la página, y sw.js que las muestra
import crypto from "node:crypto";
import { test, expect, internet, vigilar, revisarConsola, textosConPocoContraste, controlesChicos, AHORA } from "./ayudas.mjs";

// Las notificaciones solo funcionan con el Chromium completo. Los avisos se dibujan dentro
// del navegador invisible, para que no salten en la computadora de quien hace las pruebas.
test.use({ channel: "chromium", serviceWorkers: "allow", permissions: ["notifications"], launchOptions: { args: ["--disable-features=NativeNotifications,SystemNotifications"] } });

const clave = () => { const c = crypto.createECDH("prime256v1"); c.generateKeys(); return c.getPublicKey("base64url"); };
const CLAVE = clave(), CANAL = "https://t.me/canal_de_prueba";
const caja = (page) => page.locator("#alertas"), boton = (page) => page.locator("#activar-alertas"), mensaje = (page) => page.locator("#mensaje-alertas");
const anotados = async (supabase) => (await supabase.bd.query("select endpoint, p256dh, auth from public.push_suscripciones order by id")).rows;
const envios = (supabase) => supabase.pedidos.filter((p) => p.ruta === "/rest/v1/push_suscripciones").length;

// El navegador de pruebas no puede hablar con el servicio de avisos de Google: aquí se imita.
// La suscripción se recuerda aunque se recargue la página, igual que en la vida real.
const servicioDeAvisos = (page, { permiso = "granted", respuesta = "granted", falla = false } = {}) => page.addInitScript(({ permiso, respuesta, falla }) => {
  const texto = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const leer = () => { const g = JSON.parse(localStorage.getItem("prueba_suscripcion")); return g && { endpoint: g.endpoint, options: { applicationServerKey: new Uint8Array(g.clave).buffer }, toJSON: () => ({ endpoint: g.endpoint, expirationTime: null, keys: g.keys }), unsubscribe: async () => { localStorage.removeItem("prueba_suscripcion"); return true; } }; };
  PushManager.prototype.getSubscription = async () => leer();
  PushManager.prototype.subscribe = async (o) => {
    if (falla) throw new DOMException("Registration failed - push service error", "AbortError");
    if (!o.userVisibleOnly || o.applicationServerKey.length !== 65) throw new TypeError("Opciones malas");
    const n = Number(localStorage.getItem("prueba_cuantas") || 0) + 1; localStorage.setItem("prueba_cuantas", n);
    localStorage.setItem("prueba_suscripcion", JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/celular-" + n, clave: [...o.applicationServerKey], keys: { p256dh: texto(crypto.getRandomValues(new Uint8Array(65))), auth: texto(crypto.getRandomValues(new Uint8Array(16))) } }));
    return leer();
  };
  let actual = sessionStorage.getItem("prueba_permiso") || permiso;
  Object.defineProperty(Notification, "permission", { get: () => actual });
  Notification.requestPermission = async () => { if (actual === "default") { actual = respuesta; sessionStorage.setItem("prueba_permiso", actual); } return actual; };
}, { permiso, respuesta, falla });

const conTodo = (supabase, mas = {}) => ({ supabase, config: { VAPID_PUBLICA: CLAVE, TELEGRAM_CANAL: CANAL }, ...mas });

/* ---------- La caja en la página ---------- */
test("sin nada configurado, la caja no se muestra", async ({ page, abrir, supabase }) => {
  await abrir({ supabase });
  for (const id of ["#alertas", "#menu-alertas", "#ir-a-alertas"]) await expect(page.locator(id)).toBeHidden();
});

test("en modo de demostración no ofrece alertas, porque no hay dónde anotarse", async ({ page, abrir }) => {
  await abrir({ config: { VAPID_PUBLICA: CLAVE } });
  await expect(caja(page)).toBeHidden();
});

test("solo con Telegram, muestra solo el canal", async ({ page, abrir }) => {
  await abrir({ config: { TELEGRAM_CANAL: CANAL } });
  await expect(caja(page)).toContainText("Recibe las alertas en este celular");
  await expect(page.getByRole("link", { name: "Canal de Telegram" })).toHaveAttribute("href", CANAL);
  await expect(boton(page)).toBeHidden();
  await expect(page.locator("#alertas-ayuda")).toBeHidden();
});

test("un enlace peligroso en TELEGRAM_CANAL no se usa", async ({ page, abrir }) => {
  await abrir({ config: { TELEGRAM_CANAL: "javascript:alert(1)" } });
  await expect(caja(page)).toBeHidden();
});

test("activar anota el celular, muestra un aviso de ejemplo y se recuerda al volver", async ({ page, abrir, supabase }) => {
  await servicioDeAvisos(page, { permiso: "default" });
  await abrir(conTodo(supabase));
  await page.locator("#ir-a-alertas").click();
  await expect(caja(page)).toBeInViewport();
  await expect(boton(page)).toHaveText("Activar alertas");
  await boton(page).click();
  await expect(mensaje(page)).toHaveText("Listo. Este celular recibirá las alertas.");
  await expect(boton(page)).toHaveText("Alertas activadas");
  await expect(boton(page)).toBeDisabled();
  await expect(page.locator("#ir-a-alertas")).toBeHidden();
  const [fila, ...mas] = await anotados(supabase);
  expect(mas).toEqual([]);
  expect(fila).toEqual({ endpoint: "https://fcm.googleapis.com/fcm/send/celular-1", p256dh: expect.stringMatching(/^[\w-]{87}$/), auth: expect.stringMatching(/^[\w-]{22}$/) });
  await expect.poll(() => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => n.title))).toEqual(["Alertas activadas"]);

  // Al volver a abrir sigue activada y no se anota otra vez
  await page.reload();
  await expect(boton(page)).toHaveText("Alertas activadas");
  await expect(page.locator("#estado-datos")).toContainText("Actualizado hoy");
  expect(envios(supabase)).toBe(1);

  // Una semana después se anota de nuevo, por si la lista se borró
  await supabase.bd.query("delete from public.push_suscripciones");
  await page.clock.setFixedTime(new Date(new Date(AHORA).getTime() + 8 * 86400000));
  await page.reload();
  await expect.poll(async () => (await anotados(supabase)).length).toBe(1);
  await expect(boton(page)).toHaveText("Alertas activadas");
});

test("si el celular ya estaba en la lista, no es un error", async ({ page, abrir, supabase }) => {
  await servicioDeAvisos(page);
  await supabase.bd.query("insert into public.push_suscripciones (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/celular-1', $1, $2)", ["a".repeat(87), "b".repeat(22)]);
  const s = await abrir(conTodo(supabase)); s.cortado = true;              // el navegador anota el 409 en la consola
  await boton(page).click();
  await expect(boton(page)).toHaveText("Alertas activadas");
  expect(await anotados(supabase)).toHaveLength(1);
});

test("sin señal lo dice, y termina de activarse solo al volver a abrir la página", async ({ page, abrir, supabase }) => {
  await servicioDeAvisos(page);
  const s = await abrir(conTodo(supabase)); s.cortado = true;
  supabase.cortarSi = (p) => p.url().includes("push_suscripciones");
  await boton(page).click();
  await expect(mensaje(page)).toHaveText("No se pudieron activar. Revisa tu señal.");
  await expect(boton(page)).toHaveText("Activar alertas");
  await expect(boton(page)).toBeEnabled();
  supabase.cortarSi = null;
  await page.reload();
  await expect(boton(page)).toHaveText("Alertas activadas");
  expect(await anotados(supabase)).toHaveLength(1);
});

test("si el servicio de avisos falla, lo dice", async ({ page, abrir, supabase }) => {
  await servicioDeAvisos(page, { falla: true });
  await abrir(conTodo(supabase));
  await boton(page).click();
  await expect(mensaje(page)).toHaveText("No se pudieron activar. Intenta más tarde.");
});

test("si la persona no da permiso, explica qué hacer", async ({ page, abrir, supabase }) => {
  await servicioDeAvisos(page, { permiso: "default", respuesta: "default" });
  await abrir(conTodo(supabase));
  await boton(page).click();
  await expect(mensaje(page)).toHaveText("Falta tu permiso. Toca «Activar alertas» y luego «Permitir».");
  await expect(boton(page)).toBeEnabled();
});

test("si los avisos están bloqueados, dice dónde se permiten", async ({ page, abrir, supabase }) => {
  await servicioDeAvisos(page, { permiso: "default", respuesta: "denied" });
  await abrir(conTodo(supabase));
  await expect(page.locator("#alertas-ayuda")).toBeHidden();
  await boton(page).click();
  await expect(page.locator("#alertas-ayuda")).toContainText("Los avisos de esta página están bloqueados. Permite las notificaciones");
  expect(await anotados(supabase)).toHaveLength(0);
});

test("en un iPhone sin instalar, explica cómo ponerla en la pantalla de inicio", async ({ browser, supabase }) => {
  const { simular } = await import("./ayudas.mjs");
  const context = await browser.newContext({ baseURL: "http://localhost:4173/PuertoLopez/", viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1" });
  const page = await context.newPage();
  await page.addInitScript(() => { delete window.PushManager; delete window.Notification; });
  const s = await simular(context, page, conTodo(supabase));
  await page.goto("./");
  await expect(page.locator("#alertas-ayuda")).toHaveText("En iPhone, primero pon esta página en tu pantalla de inicio: toca Compartir y luego Agregar a pantalla de inicio (en los más nuevos dice «Agregar a Inicio»). Deja prendido «Abrir como app web». Después ábrela desde el ícono nuevo y activa aquí las alertas.");
  await expect(boton(page)).toBeHidden();
  await expect(page.locator("#canal-telegram")).toBeVisible();
  revisarConsola(s);
  await context.close();
});

test("en un navegador que no recibe avisos, sugiere otro camino", async ({ page, abrir, supabase }) => {
  await page.addInitScript(() => { delete window.PushManager; });
  await abrir(conTodo(supabase));
  await expect(page.locator("#alertas-ayuda")).toHaveText("Este navegador no puede recibir alertas. Abre la página en Chrome o únete al canal de Telegram.");
  await expect(boton(page)).toBeHidden();
});

test("si VAPID_PUBLICA está mal copiada, lo dice en vez de fallar callado", async ({ page, abrir, supabase }) => {
  await abrir({ supabase, config: { VAPID_PUBLICA: CLAVE.slice(0, 60) } });
  await expect(page.locator("#alertas-ayuda")).toContainText("VAPID_PUBLICA está mal copiada en js/config.js");
  await expect(boton(page)).toBeHidden();
});

test("se pueden dejar de recibir", async ({ page, abrir, supabase }) => {
  await servicioDeAvisos(page);
  await abrir(conTodo(supabase));
  await boton(page).click();
  await page.getByRole("button", { name: "Dejar de recibirlas" }).click();
  await expect(mensaje(page)).toHaveText("Listo. Este celular ya no recibirá alertas.");
  await expect(boton(page)).toHaveText("Activar alertas");
  await page.reload();
  await expect(boton(page)).toHaveText("Activar alertas");
  expect(await page.evaluate(() => localStorage.getItem("prueba_suscripcion"))).toBeNull();
});

test("si quien administra cambia la clave, el celular se anota de nuevo solo", async ({ page, abrir, supabase }) => {
  await servicioDeAvisos(page);
  await abrir(conTodo(supabase));
  await boton(page).click();
  await expect(boton(page)).toHaveText("Alertas activadas");
  const config = { ...(await page.evaluate(() => window.CONFIG)), VAPID_PUBLICA: clave() };
  await page.context().route("**/js/config.js", (ruta) => ruta.fulfill({ contentType: "text/javascript", body: "window.CONFIG = " + JSON.stringify(config) }));
  await page.reload();
  await expect.poll(async () => (await anotados(supabase)).map((f) => f.endpoint.slice(-9))).toEqual(["celular-1", "celular-2"]);
  await expect(boton(page)).toHaveText("Alertas activadas");
});

test("la caja se lee bien de día y de noche, y cabe en 360 px", async ({ page, abrir, supabase }) => {
  await servicioDeAvisos(page);
  await abrir(conTodo(supabase));
  await page.setViewportSize({ width: 360, height: 740 });
  const seLee = async () => {
    for (const colorScheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme });
      expect(await textosConPocoContraste(page, "#alertas"), colorScheme).toEqual([]);
      expect(await textosConPocoContraste(page, ".cabecera"), colorScheme).toEqual([]);
    }
    expect(await controlesChicos(page)).toEqual([]);
  };
  await seLee();
  await boton(page).click();
  await expect(mensaje(page)).toHaveText("Listo. Este celular recibirá las alertas.");
  await seLee();
  await page.getByRole("button", { name: "Dejar de recibirlas" }).click();
  await expect(mensaje(page)).toContainText("ya no recibirá");
  await seLee();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

/* ---------- sw.js: mostrar la alerta y abrir la página ---------- */

// Entrega un push como lo haría el servicio de avisos de Google: con el evento de verdad del navegador
async function empujar(page, carga) {
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const cdp = await page.context().newCDPSession(page);
  const registro = new Promise((listo) => cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => { const r = e.registrations.find((x) => !x.isDeleted); if (r) listo(r.registrationId); }));
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.deliverPushMessage", { origin: "http://localhost:4173", registrationId: await registro, data: typeof carga === "string" ? carga : JSON.stringify(carga) });
}
const avisos = (page) => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ titulo: n.title, cuerpo: n.body, tag: n.tag, icono: n.icon.split("/").pop(), insignia: n.badge.split("/").pop(), sonar: n.renotify })));
const ALERTA_MAR = { titulo: "🌊 PELIGRO en el mar", cuerpo: "Olas de hasta 2,6 m de prueba.", url: "./#mar", tag: "mar" };
const ALERTA_EMERGENCIA = { titulo: "🚨 EMERGENCIA: Desborde de prueba", cuerpo: "Ve al albergue de prueba.", url: "./#emergencia", tag: "emergencia" };

// Un toque de verdad no se puede simular: se lanza el mismo evento y se anota qué ventana quiso abrir
async function tocar(page, alerta) {
  const [sw] = page.context().serviceWorkers();
  return sw.evaluate(async (datos) => {
    const abiertas = [];
    self.clients.openWindow = async (url) => { abiertas.push(url); return null; };
    WindowClient.prototype.focus = async function () { return this; };
    await self.registration.showNotification("x", { tag: "toque", data: datos });
    const [n] = await self.registration.getNotifications({ tag: "toque" });
    const evento = new NotificationEvent("notificationclick", { notification: n }), esperas = [];
    evento.waitUntil = (p) => esperas.push(p);
    self.dispatchEvent(evento);
    await Promise.all(esperas);
    return { abiertas, quedan: (await self.registration.getNotifications({ tag: "toque" })).length };
  }, alerta);
}

test("sw.js muestra la notificación con la carga JSON", async ({ page, abrir }) => {
  await abrir();
  await empujar(page, ALERTA_MAR);
  await expect.poll(() => avisos(page)).toEqual([{ titulo: "🌊 PELIGRO en el mar", cuerpo: "Olas de hasta 2,6 m de prueba.", tag: "mar", icono: "icono-192.png", insignia: "insignia-96.png", sonar: true }]);
  // Una alerta nueva del mar reemplaza a la anterior; la de emergencia va aparte
  await empujar(page, { ...ALERTA_MAR, titulo: "🌊 Precaución en el mar" });
  await empujar(page, ALERTA_EMERGENCIA);
  await expect.poll(async () => (await avisos(page)).map((a) => a.titulo).sort()).toEqual(["🌊 Precaución en el mar", "🚨 EMERGENCIA: Desborde de prueba"].sort());
});

test("si la carga llega dañada, avisa igual", async ({ page, abrir }) => {
  await abrir();
  await empujar(page, "esto no es JSON");
  await expect.poll(async () => (await avisos(page)).map((a) => [a.titulo, a.cuerpo])).toEqual([["Puerto López al Día", "Hay una alerta. Toca para verla."]]);
});

test("al tocar la alerta con la página cerrada, se abre en su sección y nunca en otro sitio", async ({ page, context, abrir }) => {
  const BASE = "http://localhost:4173/PuertoLopez/";
  await abrir();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto("icon.svg");                         // la página ya no está abierta
  expect(await tocar(page, ALERTA_MAR)).toEqual({ abiertas: [BASE + "#mar"], quedan: 0 });
  expect((await tocar(page, { ...ALERTA_MAR, url: "./#clima" })).abiertas).toEqual([BASE + "#clima"]);
  expect((await tocar(page, { ...ALERTA_MAR, url: "https://sitio-malo.test/" })).abiertas).toEqual([BASE]);
  expect((await tocar(page, null)).abiertas).toEqual([BASE]);
  expect(context.pages()).toHaveLength(1);
});

test("al tocar la alerta con la página abierta, trae datos nuevos y va a esa sección", async ({ page, abrir, supabase }) => {
  await abrir({ supabase });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await supabase.bd.query("update public.emergencia set activa = true, titulo = 'Título al día', mensaje = 'Mensaje completo de prueba.'");
  await page.clock.setFixedTime(new Date(new Date(AHORA).getTime() + 2 * 60000));
  expect((await tocar(page, ALERTA_EMERGENCIA)).abiertas).toEqual([]);
  // Manda lo que dice la base, que está completo y al día
  await expect(page.locator("#emergencia-titulo")).toHaveText("Título al día");
  await expect(page.locator("#emergencia-mensaje")).toHaveText("Mensaje completo de prueba.");
  await expect(page.locator("#emergencia-titulo")).toBeInViewport();
});

test("sin señal, al tocar la alerta se ve lo que decía", async ({ page, context, abrir, supabase }) => {
  const s = await abrir({ supabase });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await internet(context, s, false);
  await page.clock.setFixedTime(new Date(new Date(AHORA).getTime() + 2 * 60000));
  await tocar(page, ALERTA_EMERGENCIA);
  await expect(page.locator("#emergencia-titulo")).toHaveText("Desborde de prueba");
  await expect(page.locator("#emergencia-mensaje")).toHaveText("Ve al albergue de prueba.");
  await expect(page.locator("#emergencia-albergues")).toContainText("Albergue de prueba Uno");
  await expect(page.locator("#globo")).toBeHidden();                      // no dice "ya no está activa": no lo sabe
});

test("si la emergencia ya terminó, lo dice", async ({ page, abrir, supabase }) => {
  await abrir({ supabase });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.clock.setFixedTime(new Date(new Date(AHORA).getTime() + 2 * 60000));
  await tocar(page, ALERTA_EMERGENCIA);
  await expect(page.locator("#globo")).toHaveText("Esa emergencia ya no está activa.");
  await expect(page.locator("#emergencia")).toBeHidden();
});

test("quien llega con #emergencia, #mar o #clima termina viendo esa sección", async ({ page, abrir, supabase }) => {
  test.slow();                                             // imita un celular 4 veces más lento
  await supabase.bd.query("update public.emergencia set activa = true, titulo = 'Desborde de prueba'");
  for (let i = 0; i < 8; i++) await supabase.sembrar({ calle: "Calle de prueba " + i });
  // El título de la sección queda arriba, sin que lo tape el menú (50 px)
  const bienPuesta = (id) => page.evaluate((x) => { const y = document.querySelector("#" + x + " h2").getBoundingClientRect().top; return y > 50 && y < 230; }, id);
  await abrir({ supabase, ruta: "./#emergencia" });
  await expect.poll(() => bienPuesta("emergencia")).toBe(true);
  // En la segunda visita, con datos guardados y un celular lento, es más fácil pasarse de largo
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: 4 });
  for (const id of ["mar", "clima"]) {
    await page.goto("about:blank"); await page.goto("./#" + id);
    await expect(page.locator("#reportes-lista .reporte").first()).toBeVisible();
    await expect(page.locator("#nota-rios")).toContainText("tramos");
    await page.waitForTimeout(300);
    expect(await bienPuesta(id)).toBe(true);
  }
});

/* ---------- Las claves y el panel ---------- */
test("scripts/claves.html crea una pareja de claves válida, sin usar internet", async ({ page }) => {
  const s = { errores: [], desconocidas: [] }, pedidos = []; vigilar(page, s);
  page.on("request", (r) => pedidos.push(new URL(r.url()).pathname.split("/").pop()));
  await page.goto("scripts/claves.html");
  await page.getByRole("button", { name: "Crear las dos claves" }).click();
  await expect(page.locator("#estado")).toHaveText("Listo. Copia cada una en su lugar.");
  const [publica, privada] = [await page.locator("#publica").textContent(), await page.locator("#privada").textContent()];
  const par = crypto.createECDH("prime256v1"); par.setPrivateKey(Buffer.from(privada, "base64url"));
  expect(par.getPublicKey("base64url")).toBe(publica);
  expect([publica.length, privada.length]).toEqual([87, 43]);
  expect(await textosConPocoContraste(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(pedidos.filter((p) => p !== "favicon.ico")).toEqual(["claves.html"]);
  revisarConsola(s);
});

test("el panel avisa si se deja de revisar solo el mar", async ({ page, abrir, supabase }) => {
  await supabase.bd.query("insert into public.estado_alertas (clave, nivel, actualizado) values ('mar', 2, now() - interval '9 hours 30 minutes'), ('lluvia', 1, now() - interval '10 minutes'), ('emergencia', 1, now() - interval '10 minutes')");
  await abrir({ supabase, ruta: "moderar.html#access_token=token-moderadora&expires_in=3600&refresh_token=renovar-moderadora", sinEsperar: true });
  await expect(page.locator("#alertas-aviso")).toHaveText("Las alertas automáticas no revisan el mar desde hace 9 h. En GitHub, entra a «Actions» y mira qué pasó.");
  await expect(page.locator("#alertas-aviso")).toHaveClass(/aviso-rojo/);
});
