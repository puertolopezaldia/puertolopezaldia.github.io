// Un Supabase de mentira para las pruebas.
// Recibe los mismos pedidos que el de verdad, los traduce a SQL y los ejecuta en
// un Postgres local que tiene cargado supabase.sql. Así, si la página pide algo que
// los permisos no permiten, la prueba falla igual que fallaría en la vida real.
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";

export const URL_FALSA = "https://prueba.supabase.co";
export const CLAVE_PUBLICA = "sb_publishable_de_prueba";
export const CLAVE_SECRETA = "sb_secret_de_prueba";
export const MODERADORA = { id: "11111111-1111-4111-8111-111111111111", email: "moderadora@prueba.test" };
export const VECINO = { id: "22222222-2222-4222-8222-222222222222", email: "vecino@prueba.test" };

const SQL = fs.readFileSync(new URL("../supabase.sql", import.meta.url), "utf8");
const BASE = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('prueba.usuario', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role; grant execute on function auth.uid() to public;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique (bucket_id, name));
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
  insert into auth.users values ('${MODERADORA.id}', '${MODERADORA.email}'), ('${VECINO.id}', '${VECINO.email}');`;

const nombreSeguro = (n) => { if (!/^[a-z_0-9]+$/.test(n)) throw Object.assign(new Error("Nombre no válido: " + n), { code: "42703" }); return '"' + n + '"'; };

// Saca la foto del formulario que envía la página
function sacarArchivo(cuerpo, tipoContenido) {
  const limite = (tipoContenido || "").match(/^multipart\/form-data; boundary=(.+)$/);
  if (!limite) return { tipo: tipoContenido, bytes: cuerpo };
  const parte = cuerpo.indexOf('filename="'), inicio = cuerpo.indexOf("\r\n\r\n", parte) + 4;
  const fin = cuerpo.indexOf("\r\n--" + limite[1], inicio);
  return { tipo: cuerpo.subarray(parte, inicio).toString("latin1").match(/Content-Type: (\S+)/i)[1], bytes: cuerpo.subarray(inicio, fin) };
}

export async function crearSupabase() {
  const bd = new PGlite();
  await bd.exec(BASE);
  await bd.exec(SQL);
  await bd.exec(`insert into public.moderadores (user_id, correo) values ('${MODERADORA.id}', '${MODERADORA.email}')`);
  // Los límites de las fotos son los del bucket que crea supabase.sql
  const { rows: [bucket] } = await bd.query("select file_size_limit, allowed_mime_types from storage.buckets where id = 'fotos'");

  const s = {
    bd,
    fotos: new Map(),           // nombre → bytes
    pedidos: [],                // todo lo que se pidió: { metodo, ruta, cuerpo, rol }
    correos: [],                // enlaces mágicos enviados
    fallar: null,               // función (pedido) → código HTTP, para simular caídas
    cortado: false,             // true: no hay internet
    cortarSi: null,             // función (pedido) → true si la señal se corta antes de que llegue
    perderRespuesta: null,      // función (pedido) → true si llega, pero se corta antes de la respuesta
    conexion: "192.0.2.1",      // la dirección de internet del que pide
    desfase: 0,                 // diferencia entre el reloj de la prueba y el de verdad
    tokens: new Map([["token-moderadora", MODERADORA], ["token-vecino", VECINO]]),

    // Deja todo vacío para la siguiente prueba
    async limpiar() {
      await bd.exec("truncate public.reportes, public.votos, public.negocios, public.cauces, public.push_suscripciones, public.estado_alertas, public.pronostico, privado.envios restart identity cascade; delete from storage.objects; update public.emergencia set activa = false, titulo = '', mensaje = '';");
      s.fotos.clear(); s.pedidos.length = 0; s.correos.length = 0; s.fallar = null; s.desfase = 0; s.cortado = false; s.cortarSi = null; s.perderRespuesta = null; s.conexion = "192.0.2.1";
      s.tokens = new Map([["token-moderadora", MODERADORA], ["token-vecino", VECINO]]);
    },
    // Agrega un reporte de hace unas horas, sin pasar por la página
    async sembrar(datos) {
      const r = { id: crypto.randomUUID(), lat: -1.5571, lon: -80.8122, calle: "Calle de prueba", tipo: "Inundada", gravedad: 3, horas: 1, sigue: 0, ya_bien: 0, estado: "abierto", falso: false, detalle: null, foto: null, ...datos };
      await bd.query("insert into public.reportes (id, lat, lon, calle, tipo, gravedad, estado, falso, detalle, foto, creado) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now() - make_interval(mins => $11))",
        [r.id, r.lat, r.lon, r.calle, r.tipo, r.gravedad, r.estado, r.falso, r.detalle, r.foto, Math.round(r.horas * 60)]);
      for (const tipo of ["sigue", "ya_bien"]) for (let i = 0; i < r[tipo]; i++) await bd.query("insert into public.votos (reporte_id, tipo, quien) values ($1, $2, md5(random()::text) || md5(random()::text))", [r.id, tipo]);
      return r;
    },

    // Atiende un pedido y devuelve { estado, cuerpo, tipo }
    async atender({ metodo, url, cabeceras, cuerpo }) {
      const u = new URL(url), ruta = u.pathname, texto = cuerpo ? cuerpo.toString("utf8") : "";
      const json = (estado, datos) => ({ estado, cuerpo: datos === undefined ? "" : JSON.stringify(datos), tipo: "application/json" });
      if (metodo === "OPTIONS") return { estado: 204, cuerpo: "" };

      // Las fotos públicas no necesitan clave
      const publica = ruta.match(/^\/storage\/v1\/object\/public\/fotos\/(.+)$/);
      if (publica) return s.fotos.has(publica[1]) ? { estado: 200, cuerpo: s.fotos.get(publica[1]), tipo: "image/jpeg" } : json(400, { statusCode: "404", error: "not_found" });

      // ¿Quién es? Igual que en Supabase: la clave va en "apikey" y no sirve como Bearer
      const clave = cabeceras.apikey, portador = (cabeceras.authorization || "").replace(/^Bearer /, "");
      let rol = clave === CLAVE_SECRETA ? "service_role" : clave === CLAVE_PUBLICA ? "anon" : null, usuario = "";
      if (!rol) return json(401, { message: "Invalid API key" });
      if (portador) {
        const persona = s.tokens.get(portador);
        if (!persona) return json(401, { code: "PGRST301", message: "JWT inválido" });
        rol = "authenticated"; usuario = persona.id;
      }
      const esTexto = /json|text/.test(cabeceras["content-type"] || "");
      const pedido = { metodo, ruta: ruta + decodeURIComponent(u.search), cuerpo: esTexto && texto ? JSON.parse(texto) : undefined, rol };
      s.pedidos.push(pedido);
      const falla = s.fallar && s.fallar(pedido);
      if (falla) return json(falla, { message: "Falla simulada" });

      if (ruta.startsWith("/auth/v1/")) return s.entrar(ruta.slice(9), u.searchParams, pedido, portador, json);

      try {
        return await bd.transaction(async (tx) => {
          await tx.query("select set_config('prueba.usuario', $1, true), set_config('request.headers', $2, true)", [usuario, JSON.stringify({ "cf-connecting-ip": s.conexion })]);
          await tx.exec("set local role " + rol);
          if (ruta.startsWith("/storage/v1/object/fotos")) return s.guardarFoto(tx, metodo, ruta, cabeceras, cuerpo, pedido, json);
          if (ruta.startsWith("/rest/v1/")) return s.consultar(tx, metodo, ruta.slice(9), u.searchParams, pedido, cabeceras, json);
          return json(404, { message: "Ruta no prevista: " + ruta });
        });
      } catch (e) {
        // Los mismos códigos HTTP que devuelve PostgREST
        const estado = /^PT\d{3}$/.test(e.code) ? Number(e.code.slice(2)) : e.code === "42501" ? (rol === "anon" ? 401 : 403) : ["23505", "23503"].includes(e.code) ? 409 : 400;
        return json(ruta.startsWith("/storage") ? 400 : estado, ruta.startsWith("/storage")
          ? { statusCode: e.code === "23505" ? "409" : "403", error: e.code === "23505" ? "Duplicate" : "Unauthorized", message: e.message }
          : { code: e.code, message: e.message });
      }
    },

    async consultar(tx, metodo, tabla, params, pedido, cabeceras, json) {
      if (tabla.startsWith("rpc/")) {
        const { rows } = await tx.query(`select public.${nombreSeguro(tabla.slice(4))}() as valor`);
        return json(200, rows[0].valor);
      }
      const t = "public." + nombreSeguro(tabla), valores = [], donde = [];
      // El reloj de la prueba no es el de verdad: las fechas se corren al entrar y al salir
      for (const [columna, filtro] of params) {
        if (["select", "order", "limit", "offset", "on_conflict"].includes(columna)) continue;
        const [, op, valor] = filtro.match(/^(eq|gte|gt|lt|in|is)\.(.*)$/s);
        const col = "t." + nombreSeguro(columna);
        if (op === "in") { valores.push(valor.slice(1, -1).split(",")); donde.push(`${col}::text = any($${valores.length})`); continue; }
        if (op === "is") { donde.push(col + " is " + (valor === "null" ? "null" : "not null")); continue; }
        valores.push(columna === "creado" ? new Date(Date.parse(valor) - s.desfase).toISOString() : valor);
        donde.push(`${col} ${{ eq: "=", gte: ">=", gt: ">", lt: "<" }[op]} $${valores.length}`);
      }
      const filtro = donde.length ? " where " + donde.join(" and ") : "";

      if (metodo === "GET") {
        const columnas = (params.get("select") || "*").split(/,(?![^(]*\))/).map((c) => c === "*" ? "t.*"
          : c === "votos(tipo)" ? "(select coalesce(json_agg(json_build_object('tipo', v.tipo)), '[]') from public.votos v where v.reporte_id = t.id) as votos" : "t." + nombreSeguro(c));
        const orden = params.get("order") ? " order by " + params.get("order").split(",").map((o) => { const [c, d] = o.split("."); return "t." + nombreSeguro(c) + (d === "desc" ? " desc" : ""); }).join(", ") : "";
        // Supabase nunca devuelve más de 1000 filas por pedido
        const limite = Math.min(1000, Number(params.get("limit") || 1000)), desde = Number(params.get("offset") || 0);
        const { rows } = await tx.query(`select ${columnas.join(", ")} from ${t} t${filtro}${orden} limit ${limite} offset ${desde}`, valores);
        for (const f of rows) for (const c of ["creado", "actualizado"]) if (f[c]) f[c] = new Date(new Date(f[c]).getTime() + s.desfase).toISOString();
        return json(200, rows);
      }
      if (metodo === "POST") {
        const filas = Array.isArray(pedido.cuerpo) ? pedido.cuerpo : [pedido.cuerpo], cols = Object.keys(filas[0]).map(nombreSeguro);
        const prefiere = cabeceras.prefer || "", conflicto = params.get("on_conflict");
        const siChoca = prefiere.includes("resolution=merge-duplicates") ? ` on conflict (${nombreSeguro(conflicto)}) do update set ${cols.map((c) => c + " = excluded." + c).join(", ")}`
          : prefiere.includes("resolution=ignore-duplicates") ? ` on conflict (${nombreSeguro(conflicto || "id")}) do nothing` : "";
        await tx.query(`insert into ${t} (${cols.join(", ")}) select ${cols.map((c) => "x." + c).join(", ")} from json_populate_recordset(null::${t}, $1) x${siChoca} returning 1`, [JSON.stringify(filas)]);
        return json(201);
      }
      if (metodo === "PATCH") {
        const cols = Object.keys(pedido.cuerpo).map(nombreSeguro);
        valores.push(JSON.stringify(pedido.cuerpo));
        // Con "return=representation" responde con las filas que de verdad cambiaron
        const devolver = (cabeceras.prefer || "").includes("return=representation") ? params.get("select").split(",").map(nombreSeguro).map((c) => "t." + c).join(", ") : "1";
        const { rows } = await tx.query(`update ${t} t set ${cols.map((c) => `${c} = (select x.${c} from json_populate_record(null::${t}, $${valores.length}) x)`).join(", ")}${filtro} returning ${devolver}`, valores);
        return devolver === "1" ? json(204) : json(200, rows);
      }
      if (metodo === "DELETE") { await tx.query(`delete from ${t} t${filtro}`, valores); return json(204); }
      return json(405, { message: "Método no previsto" });
    },

    async guardarFoto(tx, metodo, ruta, cabeceras, cuerpo, pedido, json) {
      if (metodo === "DELETE") {
        const { rows } = await tx.query("delete from storage.objects where bucket_id = 'fotos' and name = any($1) returning name", [pedido.cuerpo.prefixes]);
        rows.forEach((r) => s.fotos.delete(r.name));
        return json(200, rows);
      }
      const nombre = decodeURIComponent(ruta.replace("/storage/v1/object/fotos/", ""));
      const foto = sacarArchivo(cuerpo, cabeceras["content-type"]);
      if (!bucket.allowed_mime_types.includes(foto.tipo)) return json(400, { statusCode: "415", error: "invalid_mime_type" });
      if (foto.bytes.length > Number(bucket.file_size_limit)) return json(400, { statusCode: "413", error: "Payload too large" });
      await tx.query("insert into storage.objects (bucket_id, name) values ('fotos', $1)", [nombre]);
      s.fotos.set(nombre, foto.bytes);
      return json(200, { Key: "fotos/" + nombre });
    },

    entrar(accion, params, pedido, portador, json) {
      if (accion === "otp") { s.correos.push({ correo: pedido.cuerpo.email, vuelve_a: params.get("redirect_to"), cuerpo: pedido.cuerpo }); return json(200, {}); }
      if (accion === "user") return json(200, s.tokens.get(portador));
      if (accion === "logout") { s.tokens.delete(portador); return json(204); }
      if (accion === "token" && params.get("grant_type") === "refresh_token") {
        const dueña = { "renovar-moderadora": MODERADORA, "renovar-vecino": VECINO }[pedido.cuerpo.refresh_token];
        if (!dueña) return json(400, { error_code: "refresh_token_not_found" });
        s.tokens.set("token-renovado", dueña);
        return json(200, { access_token: "token-renovado", refresh_token: pedido.cuerpo.refresh_token, expires_in: 3600, token_type: "bearer" });
      }
      return json(404, { message: "No previsto: " + accion });
    }
  };
  return s;
}

// Conecta el Supabase de mentira con el navegador de la prueba
export async function conectar(destino, s) {
  await destino.route(URL_FALSA + "/**", async (ruta) => {
    if (s.cortado) return ruta.abort("internetdisconnected");
    const p = ruta.request();
    if (s.cortarSi && s.cortarSi(p)) return ruta.abort("connectionreset");
    const r = await s.atender({ metodo: p.method(), url: p.url(), cabeceras: await p.allHeaders(), cuerpo: p.postDataBuffer() });
    if (s.perderRespuesta && s.perderRespuesta(p)) return ruta.abort("connectionreset");       // llegó, pero el celular no se entera
    return ruta.fulfill({
      status: r.estado, body: r.cuerpo,
      headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", ...(r.tipo && { "content-type": r.tipo }) }
    });
  });
}
