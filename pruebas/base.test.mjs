// Ejecuta supabase.sql en un Postgres de verdad (PGlite, corre dentro de Node)
// y comprueba qué puede y qué no puede hacer cada persona.
//   node --test base.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const SQL = fs.readFileSync(new URL("../supabase.sql", import.meta.url), "utf8");
const MODERADORA = "11111111-1111-4111-8111-111111111111";
const VECINO = "22222222-2222-4222-8222-222222222222";
const huella = (n) => String(n).padStart(64, "0");

// Lo que Supabase ya trae hecho: los tres roles, los usuarios y las fotos
const SUPABASE_FALSO = (permisosAutomaticos) => `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('prueba.usuario', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role; grant execute on function auth.uid() to public;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
  ${permisosAutomaticos ? "alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;" : ""}
  insert into auth.users values ('${MODERADORA}', 'moderadora@prueba.test'), ('${VECINO}', 'vecino@prueba.test');`;

// Los proyectos viejos de Supabase daban permisos automáticos y los nuevos no:
// el resultado debe ser igual en los dos.
for (const automaticos of [false, true]) {
  const nombre = automaticos ? "proyecto viejo" : "proyecto nuevo";
  let bd;

  // Ejecuta algo como lo haría esa persona y devuelve las filas
  async function como(rol, consulta, usuario = "") {
    await bd.exec(`select set_config('prueba.usuario', '${usuario}', false); set role ${rol};`);
    try { return (await bd.query(consulta)).rows; } finally { await bd.exec("reset role;"); }
  }
  const anon = (c) => como("anon", c);
  const moderadora = (c) => como("authenticated", c, MODERADORA);
  const vecino = (c) => como("authenticated", c, VECINO);
  const servicio = (c) => como("service_role", c);
  const falla = (promesa, codigo) => assert.rejects(promesa, (e) => { assert.equal(e.code, codigo, e.message); return true; });
  const reporte = (cambios = {}) => {
    const r = { lat: -1.56, lon: -80.81, calle: "'Calle de prueba'", tipo: "'Inundada'", gravedad: 3, ...cambios };
    return `insert into reportes (${Object.keys(r).join(",")}) values (${Object.values(r).join(",")})`;
  };
  // Envía un reporte y devuelve su id. Con { foto: true } nombra su propia foto
  const idNuevo = async ({ foto, ...cambios } = {}) => {
    const id = crypto.randomUUID();
    await anon(reporte({ id: `'${id}'`, ...(foto && { foto: `'${id}.jpg'` }), ...cambios }));
    return id;
  };
  // La dirección de internet desde la que llegan los pedidos. Vacía: no se sabe
  const desde = (ip) => bd.query("select set_config('request.headers', $1, false)", [ip ? JSON.stringify({ "cf-connecting-ip": ip }) : ""]);
  // Para que el freno de 30 por minuto no estorbe a las demás pruebas
  const envejecer = () => bd.exec("update public.reportes set creado = creado - interval '2 minutes' where creado > now() - interval '1 minute'");

  test(nombre, async (t) => {
    await t.test("el archivo se puede ejecutar dos veces sin errores", async () => {
      bd = new PGlite();
      await bd.exec(SUPABASE_FALSO(automaticos));
      await bd.exec(SQL);
      await bd.exec(SQL);
      // Se agrega la moderadora con el mismo SQL del comentario final
      const ayuda = SQL.match(/--  (insert into public\.moderadores[\s\S]+?returning correo;)/)[1].replace(/\n--\s*/g, "\n").replace("correo@ejemplo.com", "Moderadora@prueba.test");
      assert.deepEqual((await bd.query(ayuda)).rows, [{ correo: "moderadora@prueba.test" }]);
    });

    await t.test("cualquiera envía un reporte y lo ve en la página", async () => {
      const id = await idNuevo({ detalle: "'Detalle de prueba'", foto: true });
      const [r] = await anon(`select * from reportes_visibles where id = '${id}'`);
      assert.equal(r.calle, "Calle de prueba");
      assert.deepEqual([r.gravedad, r.sigue, r.ya_bien], [3, 0, 0]);
      assert.deepEqual(Object.keys(r).sort(), ["calle", "creado", "detalle", "foto", "gravedad", "id", "lat", "lon", "sigue", "tipo", "ya_bien"]);
      // Enviarlo otra vez (se cortó la señal y el celular reintentó) no lo duplica
      await falla(anon(reporte({ id: `'${id}'` })), "23505");
    });

    await t.test("el reporte que esperó sin señal muestra la hora real", async () => {
      const id = await idNuevo({ espera_min: 180 });
      const [r] = await anon(`select extract(epoch from now() - creado)/60 as minutos from reportes_visibles where id = '${id}'`);
      assert.ok(Math.abs(Number(r.minutos) - 180) < 2, "minutos: " + r.minutos);
    });

    await t.test("se rechazan los reportes mal hechos", async () => {
      for (const malo of [{ lat: -2.2 }, { lon: -79.9 }, { lat: "'NaN'" }, { calle: "'ab'" }, { calle: "'      '" }, { calle: `'${"x".repeat(121)}'` }, { tipo: "'Fiesta'" },
        { gravedad: 4 }, { gravedad: 0 }, { detalle: `'${"x".repeat(301)}'` }, { foto: "'../otra.jpg'" }, { foto: "'foto.png'" }, { espera_min: 99999 }, { espera_min: -5 }]) {
        await falla(anon(reporte(malo)), "23514");
      }
    });

    await t.test("nadie de afuera cambia estado, falso ni la fecha", async () => {
      await falla(anon(reporte({ estado: "'resuelto'" })), "42501");
      await falla(anon(reporte({ falso: "true" })), "42501");
      await falla(anon(reporte({ creado: "now()" })), "42501");
      await falla(anon("update reportes set estado = 'resuelto'"), "42501");
      await falla(anon("delete from reportes"), "42501");
      // Un vecino con sesión pero sin ser moderador no logra cambiar nada
      const id = await idNuevo();
      await vecino(`update reportes set estado = 'resuelto' where id = '${id}'`);
      assert.equal((await bd.query(`select estado from reportes where id = '${id}'`)).rows[0].estado, "abierto");
    });

    await t.test("votos: uno por celular, y 3 de diferencia ocultan el reporte", async () => {
      const id = await idNuevo();
      const votar = (tipo, n) => anon(`insert into votos (reporte_id, tipo, quien) values ('${id}', '${tipo}', '${huella(n)}')`);
      await votar("sigue", 1);
      await falla(votar("ya_bien", 1), "23505");                    // el mismo celular no vota dos veces
      for (const n of [2, 3, 4]) await votar("ya_bien", n);
      let [r] = await anon(`select sigue, ya_bien from reportes_visibles where id = '${id}'`);
      assert.deepEqual(r, { sigue: 1, ya_bien: 3 });                // 3 - 1 = 2: todavía se ve
      await votar("ya_bien", 5);
      assert.equal((await anon(`select 1 from reportes_visibles where id = '${id}'`)).length, 0);   // 4 - 1 = 3: se oculta
      assert.equal((await moderadora(`select 1 from reportes where id = '${id}'`)).length, 1);      // el panel sí lo ve
      await falla(anon("select quien from votos"), "42501");        // la huella no se puede leer
      await falla(anon(`insert into votos (reporte_id, tipo, quien) values ('${id}', 'sigue', 'no-es-huella')`), "23514");
      await falla(anon(`insert into votos (reporte_id, tipo, quien) values ('${crypto.randomUUID()}', 'sigue', '${huella(9)}')`), "42501");
    });

    await t.test("la moderadora resuelve, marca falso, reabre y quita la foto", async () => {
      const id = await idNuevo({ foto: true });
      const ver = async () => (await anon(`select 1 from reportes_visibles where id = '${id}'`)).length;
      await moderadora(`update reportes set estado = 'resuelto' where id = '${id}'`); assert.equal(await ver(), 0);
      await moderadora(`update reportes set estado = 'abierto', falso = false where id = '${id}'`); assert.equal(await ver(), 1);
      await moderadora(`update reportes set estado = 'resuelto', falso = true, foto = null where id = '${id}'`); assert.equal(await ver(), 0);
      await falla(moderadora(`update reportes set calle = 'Otra' where id = '${id}'`), "42501");
      // Una consulta como la que hace el panel: reportes con sus votos
      assert.ok((await moderadora("select r.id, (select count(*) from votos v where v.reporte_id = r.id) from reportes r")).length > 0);
    });

    await t.test("los reportes de más de 7 días dejan de verse", async () => {
      const id = await idNuevo();
      await bd.exec(`update public.reportes set creado = now() - interval '8 days' where id = '${id}'`);
      assert.equal((await anon(`select 1 from reportes_visibles where id = '${id}'`)).length, 0);
      assert.equal((await anon(`select 1 from reportes where id = '${id}'`)).length, 0);
    });

    await t.test("máximo 30 reportes por minuto entre todos", async () => {
      await envejecer();
      for (let i = 0; i < 30; i++) await anon(reporte());
      await assert.rejects(anon(reporte()), (e) => { assert.equal(e.code, "PT429"); assert.match(e.message, /Intenta más tarde/); return true; });
      await envejecer();
      await anon(reporte());
    });

    await t.test("una sola conexión no puede llenar el mapa ni esconder una calle peligrosa", async () => {
      await envejecer();
      await desde("200.1.2.3");
      for (let i = 0; i < 12; i++) await anon(reporte());
      await falla(anon(reporte()), "PT429");
      await desde("200.1.2.4");                       // otra conexión sigue pudiendo
      await anon(reporte());
      // Diez minutos después puede otra vez, hasta el tope del día
      await desde("200.1.2.3");
      const pasan10 = async () => { await bd.exec("update privado.envios set momento = momento - interval '11 minutes'"); await envejecer(); };
      for (let ronda = 1; ronda < 5; ronda++) { await pasan10(); for (let i = 0; i < 12; i++) await anon(reporte()); }
      await pasan10();
      await falla(anon(reporte()), "PT429");
      // Un reporte mal hecho no gasta un turno, y al día siguiente se borra el rastro
      await bd.exec("update privado.envios set momento = momento - interval '1 day'");
      for (let i = 0; i < 3; i++) await anon(reporte());
      assert.equal((await bd.query("select count(*)::int n from privado.envios where momento < now() - interval '1 day'")).rows[0].n, 0);

      const id = await idNuevo(), votar = (n, tipo = "ya_bien") => anon(`insert into votos (reporte_id, tipo, quien) values ('${id}', '${tipo}', '${huella(n)}')`);
      await votar(901); await votar(902);
      await falla(votar(903), "PT409");
      await falla(votar(902), "PT409");
      await votar(904, "sigue");                      // avisar que sigue el peligro no se frena
      await desde("200.1.2.5"); await votar(905); await votar(906);
      assert.equal((await anon(`select 1 from reportes_visibles where id = '${id}'`)).length, 0, "con tres de diferencia, desde dos conexiones, sí se oculta");

      // Lo que se guarda no dice la dirección, y nadie de afuera lo puede leer
      const { rows } = await bd.query("select conexion from privado.envios");
      for (const { conexion } of rows) assert.match(conexion, /^[0-9a-f]{64}$/);
      for (const quien of [anon, moderadora]) for (const tabla of ["envios", "sal"]) await falla(quien("select * from privado." + tabla), "42501");
      await falla(anon("select privado.conexion()"), "42501");
      // En IPv6 cuenta la casa entera, y una dirección que no se entiende no impide reportar
      const una = async (ip) => { await desde(ip); return (await bd.query("select privado.conexion() c")).rows[0].c; };
      assert.equal(await una("2800:bf0:1:2::5"), await una("2800:bf0:1:2:ffff::9"));
      assert.notEqual(await una("2800:bf0:1:2::5"), await una("2800:bf0:1:3::5"));
      assert.equal(await una("no es una dirección"), null);
      await anon(reporte());
      await desde("");
      await bd.exec("truncate privado.envios");
    });

    await t.test("negocios: nadie se aprueba solo; la moderadora aprueba", async () => {
      const inscribir = (extra = "", valor = "") => `insert into negocios (nombre, categoria, telefono, detalle${extra}) values ('Negocio de prueba', 'Tienda', '0900000000', 'De prueba'${valor})`;
      await anon(inscribir());
      assert.equal((await anon("select nombre from negocios")).length, 0);
      await falla(anon(inscribir(", estado", ", 'aprobado'")), "42501");
      await falla(anon("select creado from negocios"), "42501");
      await falla(anon("insert into negocios (nombre, categoria, telefono) values ('Otro de prueba', 'Casino', '0900000000')"), "23514");
      await falla(anon("insert into negocios (nombre, categoria, telefono) values ('Otro de prueba', 'Tienda', 'llámame')"), "23514");
      const [n] = await moderadora("select id, estado from negocios");
      assert.equal(n.estado, "pendiente");
      await vecino(`update negocios set estado = 'aprobado' where id = '${n.id}'`);
      assert.equal((await anon("select nombre from negocios")).length, 0);
      await moderadora(`update negocios set estado = 'aprobado' where id = '${n.id}'`);
      assert.deepEqual(await anon("select nombre, categoria, telefono from negocios where estado = 'aprobado'"), [{ nombre: "Negocio de prueba", categoria: "Tienda", telefono: "0900000000" }]);
    });

    await t.test("canales: solo los dibuja la moderadora, y salen de una vez", async () => {
      const sql = (puntos, { tipo = "Canal", nombre = "null", extra = "", valor = "" } = {}) =>
        `insert into cauces (tipo, nombre, puntos${extra}) values ('${tipo}', ${nombre}, '${typeof puntos === "string" ? puntos : JSON.stringify(puntos)}'${valor})`;
      const linea = [[-1.557, -80.8133], [-1.559, -80.8124]], publicados = () => anon("select tipo, nombre, puntos from cauces");
      await falla(anon(sql(linea)), "42501");
      await falla(vecino(sql(linea)), "42501");         // con sesión, pero no es moderador
      await moderadora(sql(linea, { nombre: "'Canal de prueba'" }));
      assert.deepEqual(await publicados(), [{ tipo: "Canal", nombre: "Canal de prueba", puntos: linea }]);
      await falla(moderadora(sql(linea, { extra: ", creado", valor: ", now()" })), "42501");
      await falla(anon("select creado from cauces"), "42501");
      await falla(anon("update cauces set estado = 'rechazado'"), "42501");
      await falla(anon("delete from cauces"), "42501");
      const [c] = await moderadora("select id, estado, creado from cauces");
      assert.equal(c.estado, "aprobado");
      await vecino(`update cauces set estado = 'rechazado' where id = '${c.id}'`);
      assert.equal((await publicados()).length, 1);
      await falla(moderadora(`update cauces set puntos = '[[-1.5,-80.8],[-1.6,-80.8]]' where id = '${c.id}'`), "42501");
      await moderadora(`update cauces set estado = 'rechazado' where id = '${c.id}'`);
      assert.deepEqual(await publicados(), []);
      await moderadora(`update cauces set estado = 'aprobado' where id = '${c.id}'`);
      assert.equal((await publicados()).length, 1);
      // Enviarlo otra vez (se cortó la señal y se volvió a intentar) no lo duplica
      await falla(moderadora(sql(linea, { extra: ", id", valor: `, '${c.id}'` })), "23505");

      // Se rechazan los dibujos mal hechos
      const [p, q] = linea, muchos = (n) => Array.from({ length: n }, (_, i) => [-1.55 - i / 10000, -80.81]);
      for (const malo of [[], [p], [p, [-2.2, -79.9]], [p, [-1.559]], [p, [...q, 3]], [p, ["-1.559", "-80.8124"]], [p, null], [p, { lat: 1 }], [p, "x"], muchos(101),
        { a: 1 }, "null", "5", '"texto"', `[[-1.557,-80.8133],[-1.559,-80.81240${"0".repeat(5000)}1]]`]) await falla(moderadora(sql(malo)), "23514");
      await falla(moderadora(sql(linea, { tipo: "Fiesta" })), "23514");
      await falla(moderadora(sql(linea, { nombre: "'x'" })), "23514");
      await falla(moderadora(sql(linea, { nombre: `'${"x".repeat(81)}'` })), "23514");
      await moderadora(sql(muchos(100), { tipo: "Río" }));
    });

    await t.test("copia del pronóstico: todos la leen, solo el script la escribe", async () => {
      await servicio("insert into pronostico (clave, datos) values ('mar', '{\"hourly\": {}}')");
      assert.deepEqual(await anon("select clave, datos from pronostico"), [{ clave: "mar", datos: { hourly: {} } }]);
      for (const quien of [anon, moderadora]) {
        await falla(quien("insert into pronostico (clave, datos) values ('clima', '{}')"), "42501");
        await falla(quien("update pronostico set datos = '{}'"), "42501");
        await falla(quien("delete from pronostico"), "42501");
      }
    });

    await t.test("al activar la emergencia se pide una revisión de alertas en el momento", async () => {
      const cambiar = (activa) => moderadora(`update emergencia set activa = ${activa} where id = 1`);
      // Sin la llave, o si algo falla, la emergencia se activa igual
      await cambiar(true); await cambiar(false);
      await bd.exec(`create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
        create schema net; create table net.pedidos (url text, body jsonb, headers jsonb);
        create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer) returns bigint language sql as $$ insert into net.pedidos values ($1, $2, $3) returning 1::bigint $$;`);
      const pedidos = async () => (await bd.query("select * from net.pedidos")).rows;
      await cambiar(true); await cambiar(false);
      assert.deepEqual(await pedidos(), []);
      await bd.exec("insert into vault.decrypted_secrets values ('github_alertas', ' llave-de-prueba ')");
      await cambiar(true);
      await moderadora("update emergencia set titulo = 'Otro título' where id = 1");       // cambiar el texto no avisa otra vez
      await cambiar(false);
      const [p, ...mas] = await pedidos();
      assert.equal(mas.length, 0);
      assert.match(p.url, /^https:\/\/api\.github\.com\/repos\/puertolopezaldia\/puertolopezaldia\.github\.io\/actions\/workflows\/alertas\.yml\/dispatches$/);
      assert.deepEqual(p.body, { ref: "main" });
      assert.equal(p.headers.Authorization, "Bearer llave-de-prueba");
      await bd.exec("drop schema net cascade");                                             // Supabase sin esa pieza: tampoco estorba
      await cambiar(true); await cambiar(false);
      await falla(anon("select privado.pedir_revision()"), "42501");
      await bd.exec("drop schema vault cascade; update public.emergencia set titulo = '', mensaje = ''");
    });

    await t.test("emergencia: todos la ven, solo la moderadora la cambia", async () => {
      assert.deepEqual(await anon("select activa from emergencia where id = 1"), [{ activa: false }]);
      await falla(anon("update emergencia set activa = true"), "42501");
      await vecino("update emergencia set activa = true");
      assert.equal((await anon("select activa from emergencia"))[0].activa, false);
      const antes = (await anon("select actualizado from emergencia"))[0].actualizado;
      await new Promise((r) => setTimeout(r, 5));
      await moderadora("update emergencia set activa = true, titulo = 'De prueba' where id = 1");
      const [e] = await anon("select * from emergencia");
      assert.equal(e.activa, true);
      assert.ok(e.actualizado > antes, "la fecha se actualiza sola");
      await falla(moderadora("insert into emergencia (id) values (2)"), "42501");
    });

    await t.test("suscripciones: solo se agregan; nadie de afuera las lee", async () => {
      const suscribir = (url) => `insert into push_suscripciones (endpoint, p256dh, auth) values ('${url}', '${"p".repeat(87)}', '${"a".repeat(22)}')`;
      await anon(suscribir("https://fcm.googleapis.com/fcm/send/prueba-1"));
      await falla(anon(suscribir("https://fcm.googleapis.com/fcm/send/prueba-1")), "23505");     // la página lo toma como "ya estaba"
      for (const url of ["https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-by3p.notify.windows.com/w/x"]) await anon(suscribir(url));
      for (const malo of ["https://atacante.test/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.atacante.test/x", "https://malogoogleapis.com/x"]) await falla(anon(suscribir(malo)), "23514");
      await falla(anon("select endpoint from push_suscripciones"), "42501");
      await falla(moderadora("select endpoint from push_suscripciones"), "42501");
      await falla(anon("delete from push_suscripciones"), "42501");
      // Por esto la página no usa "ignore-duplicates": Postgres exigiría permiso de lectura
      await falla(anon(suscribir("https://fcm.googleapis.com/fcm/send/prueba-2") + " on conflict (endpoint) do nothing"), "42501");
      // El total solo lo sabe la moderadora
      assert.equal((await moderadora("select total_suscripciones() as n"))[0].n, 4);
      assert.equal((await vecino("select total_suscripciones() as n"))[0].n, null);
      await falla(anon("select total_suscripciones()"), "42501");
      // El script de alertas sí puede leerlas y borrarlas
      assert.equal((await servicio("select endpoint from push_suscripciones")).length, 4);
      await servicio("delete from push_suscripciones where endpoint like '%apple%'");
    });

    await t.test("estado_alertas: el público no lo ve; el script lo escribe", async () => {
      const guardar = (nivel) => servicio(`insert into estado_alertas (clave, nivel, actualizado) values ('mar', ${nivel}, now()) on conflict (clave) do update set nivel = excluded.nivel, actualizado = excluded.actualizado`);
      await guardar(2); await guardar(1);
      await falla(anon("select * from estado_alertas"), "42501");
      assert.equal((await vecino("select * from estado_alertas")).length, 0);
      assert.equal((await moderadora("select nivel from estado_alertas"))[0].nivel, 1);
      await falla(moderadora("update estado_alertas set nivel = 3"), "42501");
    });

    await t.test("moderadores: nadie se agrega solo ni ve la lista completa", async () => {
      await falla(anon("select * from moderadores"), "42501");
      await falla(vecino(`insert into moderadores (user_id, correo) values ('${VECINO}', 'x')`), "42501");
      assert.equal((await vecino("select * from moderadores")).length, 0);
      assert.equal((await moderadora("select * from moderadores")).length, 1);
      assert.deepEqual([(await moderadora("select es_moderador() as si"))[0].si, (await vecino("select es_moderador() as si"))[0].si], [true, false]);
    });

    await t.test("fotos: subir solo con nombre válido; borrar solo moderadores", async () => {
      const subir = (nombre, carpeta = "fotos") => anon(`insert into storage.objects (bucket_id, name) values ('${carpeta}', '${nombre}')`);
      // Sin un reporte que la nombre, la foto no entra
      await falla(subir(crypto.randomUUID() + ".jpg"), "42501");
      const id = await idNuevo({ foto: true });
      // Otro reporte no puede nombrar esa foto: al marcarlo falso se borraría la ajena
      await falla(anon(reporte({ foto: `'${id}.jpg'` })), "23514");
      await subir(id + ".jpg"); await subir(id + "-mini.jpg");
      await falla(subir(id + "-otra.jpg"), "42501");
      // Si el reporte ya se cerró, tampoco
      const cerrado = await idNuevo({ foto: true });
      await moderadora(`update reportes set estado = 'resuelto' where id = '${cerrado}'`);
      await falla(subir(cerrado + ".jpg"), "42501");
      for (const malo of ["corto.jpg", id + ".png", "carpeta/" + id + ".jpg", id.toUpperCase() + ".jpg", id + ".jpg.html"]) await falla(subir(malo), "42501");
      await falla(subir(id + ".jpg", "otra-carpeta"), "42501");
      assert.equal((await anon("select * from storage.objects")).length, 0);
      await anon("delete from storage.objects"); await vecino("delete from storage.objects");
      assert.equal((await bd.query("select * from storage.objects")).rows.length, 2);
      await moderadora("delete from storage.objects where bucket_id = 'fotos'");
      assert.equal((await bd.query("select * from storage.objects")).rows.length, 0);
      assert.deepEqual((await bd.query("select public, file_size_limit::int as peso, allowed_mime_types as tipos from storage.buckets where id = 'fotos'")).rows, [{ public: true, peso: 512000, tipos: ["image/jpeg"] }]);
    });

    await t.test("ninguna tabla quedó sin candado", async () => {
      const { rows } = await bd.query("select relname, relrowsecurity from pg_class where relnamespace in ('public'::regnamespace, 'privado'::regnamespace) and relkind = 'r'");
      assert.equal(rows.length, 11);
      for (const r of rows) assert.equal(r.relrowsecurity, true, r.relname);
      const [vista] = (await bd.query("select reloptions from pg_class where relname = 'reportes_visibles'")).rows;
      assert.deepEqual(vista.reloptions, ["security_invoker=true"]);
    });

    await bd.close();
  });
}
