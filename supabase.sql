-- =====================================================================
--  PUERTO LÓPEZ AL DÍA: base de datos
--
--  Cómo se usa: en Supabase abre "SQL Editor", pega TODO este archivo
--  y toca "Run". Se puede ejecutar varias veces: no borra datos.
--
--  Quién es quién:
--    anon           cualquier persona que abre la página
--    authenticated  alguien que entró con su correo en moderar.html
--    service_role   el script de alertas de GitHub (lo puede todo)
--
--  La seguridad tiene dos candados, y hacen falta los dos:
--    1. GRANT: qué columnas puede tocar cada quien
--    2. Políticas (RLS): qué filas puede ver o cambiar
-- =====================================================================


-- ---------- 1. TABLAS ----------

-- Personas que pueden usar el panel
create table if not exists public.moderadores (
  user_id uuid primary key references auth.users (id) on delete cascade,
  correo  text not null,
  creado  timestamptz not null default now()
);

-- Reportes de calles. No se guarda quién los envía.
create table if not exists public.reportes (
  id         uuid primary key default gen_random_uuid(),
  creado     timestamptz not null default now(),
  -- Minutos que el reporte esperó en el celular por falta de señal
  espera_min integer not null default 0 check (espera_min between 0 and 4320),
  lat        double precision not null check (lat between -1.75 and -1.38),
  lon        double precision not null check (lon between -80.92 and -80.62),
  calle      text not null check (char_length(btrim(calle)) between 3 and 120),
  tipo       text not null check (tipo in ('Inundada', 'Desborde', 'Lodo', 'Socavón', 'Poste o árbol caído', 'Alcantarilla', 'Otro')),
  gravedad   smallint not null check (gravedad between 1 and 3),
  detalle    text check (char_length(detalle) <= 300),
  foto       text,
  estado     text not null default 'abierto' check (estado in ('abierto', 'resuelto')),
  falso      boolean not null default false,
  -- La foto se llama igual que su reporte. Así nadie puede nombrar la foto de otro
  constraint foto_del_reporte check (foto = id::text || '.jpg')
);
create index if not exists reportes_creado on public.reportes (creado desc);

-- Votos "sigue así" y "ya está bien". Uno por celular en cada reporte.
create table if not exists public.votos (
  id         bigint generated always as identity primary key,
  creado     timestamptz not null default now(),
  reporte_id uuid not null references public.reportes (id) on delete cascade,
  tipo       text not null check (tipo in ('sigue', 'ya_bien')),
  -- Huella SHA-256 de un número al azar del celular: no dice quién es
  quien      text not null check (quien ~ '^[0-9a-f]{64}$'),
  constraint un_voto_por_celular unique (reporte_id, quien)
);
create index if not exists votos_creado on public.votos (creado);

-- Negocios del directorio. Se publican solo cuando un moderador los aprueba.
create table if not exists public.negocios (
  id        uuid primary key default gen_random_uuid(),
  creado    timestamptz not null default now(),
  nombre    text not null check (char_length(btrim(nombre)) between 2 and 80),
  categoria text not null check (categoria in ('Mototaxi', 'Pescado y mariscos', 'Gasfitero', 'Electricista', 'Tienda', 'Restaurante', 'Hospedaje', 'Tours', 'Otro')),
  telefono  text not null check (telefono ~ '^\+?[0-9 ()-]{7,20}$'),
  detalle   text check (char_length(detalle) <= 200),
  estado    text not null default 'pendiente' check (estado in ('pendiente', 'aprobado', 'rechazado'))
);

-- ¿Es una línea bien hecha? De 2 a 100 puntos [latitud, longitud], todos dentro de la zona.
create or replace function public.linea_valida(linea jsonb)
returns boolean
language sql immutable set search_path = ''
as $$
  select case
    when jsonb_typeof(linea) is distinct from 'array' then false
    when jsonb_array_length(linea) not between 2 and 100 or char_length(linea::text) > 5000 then false
    else (
      select bool_and(case
        when jsonb_typeof(p) is distinct from 'array' then false
        when jsonb_array_length(p) <> 2 or jsonb_typeof(p -> 0) <> 'number' or jsonb_typeof(p -> 1) <> 'number' then false
        else (p ->> 0)::numeric between -1.75 and -1.38 and (p ->> 1)::numeric between -80.92 and -80.62
      end)
      from jsonb_array_elements(linea) as puntos (p))
  end;
$$;

-- Canales, quebradas y ríos que faltan en OpenStreetMap.
-- Los dibujan solo los moderadores, en el panel, y salen de una vez en el mapa.
create table if not exists public.cauces (
  id     uuid primary key default gen_random_uuid(),
  creado timestamptz not null default now(),
  tipo   text not null check (tipo in ('Canal', 'Quebrada', 'Río')),
  nombre text check (char_length(btrim(nombre)) between 2 and 80),
  puntos jsonb not null check (public.linea_valida(puntos)),
  estado text not null default 'aprobado' check (estado in ('pendiente', 'aprobado', 'rechazado'))
);
alter table public.cauces alter column estado set default 'aprobado';     -- antes los dibujaban los vecinos

-- Modo emergencia: una sola fila
create table if not exists public.emergencia (
  id          smallint primary key default 1 check (id = 1),
  activa      boolean not null default false,
  titulo      text not null default '' check (char_length(titulo) <= 120),
  mensaje     text not null default '' check (char_length(mensaje) <= 1000),
  actualizado timestamptz not null default now()
);
insert into public.emergencia (id) values (1) on conflict (id) do nothing;

-- Celulares que activaron las alertas.
-- Solo se aceptan direcciones de los servicios de avisos de Google, Mozilla,
-- Apple y Microsoft, para que nadie llene la tabla con direcciones inventadas.
create table if not exists public.push_suscripciones (
  id       bigint generated always as identity primary key,
  creado   timestamptz not null default now(),
  endpoint text not null unique check (
    char_length(endpoint) <= 1000
    and endpoint ~ '^https://([a-z0-9-]+\.)*(googleapis\.com|mozilla\.com|push\.apple\.com|notify\.windows\.com)/'),
  p256dh   text not null check (char_length(p256dh) between 40 and 200),
  auth     text not null check (char_length(auth) between 10 and 60)
);
create index if not exists push_creado on public.push_suscripciones (creado);

-- Último nivel avisado. Lo usa el script para avisar solo cuando algo sube.
create table if not exists public.estado_alertas (
  clave       text primary key check (clave in ('mar', 'lluvia', 'emergencia')),
  nivel       smallint not null check (nivel between 1 and 3),
  actualizado timestamptz not null default now()
);

-- Última copia del pronóstico. La guarda el script de alertas cada vez que revisa.
-- La página la usa cuando Open-Meteo no le responde a ese celular.
create table if not exists public.pronostico (
  clave       text primary key check (clave in ('clima', 'mar', 'marExtra')),
  datos       jsonb not null,
  actualizado timestamptz not null default now()
);

-- Lo que está en "privado" no se ve desde internet: Supabase solo publica "public"
create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;

-- Desde qué conexión llegó cada envío, para que una sola no pueda llenar la página de mentiras.
-- No se guarda la dirección, sino una huella que no se puede deshacer, y se borra al día siguiente.
create table if not exists privado.envios (
  id       bigint generated always as identity primary key,
  momento  timestamptz not null default now(),
  tabla    text not null,
  conexion text not null,
  reporte  uuid                 -- solo en los votos: por cuál reporte
);
create index if not exists envios_conexion on privado.envios (conexion, tabla, momento);
create index if not exists envios_momento on privado.envios (momento);

-- Un texto al azar que se mezcla con la dirección: sin él, la huella se podría adivinar probando
create table if not exists privado.sal (
  id    smallint primary key default 1 check (id = 1),
  valor text not null default gen_random_uuid()::text || gen_random_uuid()::text
);
insert into privado.sal (id) values (1) on conflict (id) do nothing;


-- ---------- 2. FUNCIONES ----------

-- ¿La persona que entró es moderadora?
-- "security definer" le permite mirar la tabla moderadores aunque la persona no pueda.
create or replace function public.es_moderador()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.moderadores m where m.user_id = (select auth.uid()));
$$;

-- Cuántos celulares tienen alertas. Solo devuelve el total, nunca la lista,
-- y solo a moderadores: a los demás les devuelve vacío.
create or replace function public.total_suscripciones()
returns integer
language sql stable security definer set search_path = ''
as $$
  select case when public.es_moderador()
    then (select count(*)::integer from public.push_suscripciones) end;
$$;

-- La huella de la conexión que está enviando algo. Si no se sabe cuál es, devuelve vacío.
create or replace function privado.conexion()
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  cabeceras json;
  direccion inet;
begin
  cabeceras := nullif(current_setting('request.headers', true), '')::json;
  -- La primera la pone Cloudflare, la puerta de entrada de Supabase: quien envía no la puede cambiar
  direccion := coalesce(nullif(cabeceras ->> 'cf-connecting-ip', ''),
    nullif(btrim(split_part(cabeceras ->> 'x-forwarded-for', ',', 1)), ''))::inet;
  -- En las direcciones nuevas (IPv6) cada casa tiene millones: cuenta el grupo entero
  if family(direccion) = 6 then direccion := network(set_masklen(direccion, 64)); end if;
  return encode(sha256(convert_to(host(direccion) || (select valor from privado.sal), 'UTF8')), 'hex');
exception when others then
  return null;
end;
$$;

-- Freno contra el abuso. Los tres números se escriben en cada trigger, más abajo:
--   1. cuántas filas por minuto acepta la tabla, entre todos
--   2. cuántas en diez minutos desde una misma conexión
--   3. cuántas en un día desde una misma conexión
-- Muchos celulares de una operadora comparten conexión: por eso los números son amplios.
-- 'PT429' hace que la página reciba el código 429: "demasiados pedidos". El celular guarda
-- el reporte y lo intenta más tarde: no se pierde.
create or replace function privado.frenar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  quien     text := privado.conexion();
  recientes integer;
  seguidos  integer;
  del_dia   integer;
begin
  execute format('select count(*) from %I.%I where creado > now() - interval ''1 minute''', tg_table_schema, tg_table_name)
    into recientes;
  if quien is not null then
    select count(*) filter (where e.momento > now() - interval '10 minutes'), count(*) into seguidos, del_dia
      from privado.envios e
      where e.conexion = quien and e.tabla = tg_table_name and e.momento > now() - interval '1 day';
  end if;
  if recientes >= tg_argv[0]::integer or seguidos >= tg_argv[1]::integer or del_dia >= tg_argv[2]::integer then
    raise sqlstate 'PT429' using message = 'Hay demasiados envíos en este momento. Intenta más tarde.';
  end if;

  if tg_table_name = 'votos' then
    -- Con tres "ya está bien" un reporte desaparece del mapa. Desde una misma conexión se
    -- aceptan dos: así una sola persona no puede esconder una calle peligrosa.
    if new.tipo = 'ya_bien' and (select count(*) from privado.envios e
        where e.conexion = quien and e.tabla = 'votos' and e.reporte = new.reporte_id and e.momento > now() - interval '1 day') >= 2 then
      raise sqlstate 'PT409' using message = 'Ya hay varios votos desde esta conexión.';
    end if;
    if quien is not null then insert into privado.envios (tabla, conexion, reporte) values ('votos', quien, new.reporte_id); end if;
  elsif quien is not null then
    insert into privado.envios (tabla, conexion) values (tg_table_name, quien);
  end if;

  -- Lo de ayer ya no hace falta. "skip locked": si otro lo está borrando, no se espera.
  delete from privado.envios where id in (
    select e.id from privado.envios e where e.momento < now() - interval '1 day' limit 50 for update skip locked);
  return new;
end;
$$;

create or replace function public.marcar_actualizado()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.actualizado := now();
  return new;
end;
$$;

revoke all on function public.es_moderador(), public.total_suscripciones(),
  public.marcar_actualizado(), public.linea_valida(jsonb) from public, anon, authenticated;
grant execute on function public.es_moderador(), public.total_suscripciones() to authenticated;
-- Quien publica un canal necesita que la base lo pueda revisar
grant execute on function public.linea_valida(jsonb) to authenticated, service_role;
revoke all on function privado.conexion(), privado.frenar() from public, anon, authenticated;


-- ---------- 3. TRIGGERS ----------

-- Por minuto entre todos, en diez minutos por conexión, y en un día por conexión
drop trigger if exists limite_reportes on public.reportes;
create trigger limite_reportes before insert on public.reportes
  for each row execute function privado.frenar(30, 12, 60);

drop trigger if exists limite_votos on public.votos;
create trigger limite_votos before insert on public.votos
  for each row execute function privado.frenar(600, 40, 300);

drop trigger if exists limite_negocios on public.negocios;
create trigger limite_negocios before insert on public.negocios
  for each row execute function privado.frenar(10, 5, 15);

drop trigger if exists limite_push on public.push_suscripciones;
create trigger limite_push before insert on public.push_suscripciones
  for each row execute function privado.frenar(300, 60, 400);

-- Lo que había antes y ya no se usa
drop trigger if exists limite_cauces on public.cauces;
drop function if exists public.limite_por_minuto();

drop trigger if exists emergencia_actualizado on public.emergencia;
create trigger emergencia_actualizado before update on public.emergencia
  for each row execute function public.marcar_actualizado();


-- ---------- 4. PRIMER CANDADO: PERMISOS POR COLUMNA ----------
-- Primero se quita todo y después se da solo lo necesario.
-- Desde 2026 Supabase ya no da permisos automáticos: sin estas líneas nada funciona.

revoke all on public.moderadores, public.reportes, public.votos, public.negocios, public.cauces,
  public.emergencia, public.push_suscripciones, public.estado_alertas, public.pronostico from anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on public.moderadores, public.reportes, public.votos, public.negocios, public.cauces,
  public.emergencia, public.push_suscripciones, public.estado_alertas, public.pronostico to service_role;

-- Reportes: cualquiera envía; nadie de afuera puede tocar estado, falso ni la fecha
grant select on public.reportes to anon, authenticated;
grant insert (id, espera_min, lat, lon, calle, tipo, gravedad, detalle, foto) on public.reportes to anon, authenticated;
grant update (estado, falso, foto) on public.reportes to authenticated;

-- Votos: se pueden contar, pero la huella del celular no se puede leer
grant select (reporte_id, tipo) on public.votos to anon, authenticated;
grant insert (reporte_id, tipo, quien) on public.votos to anon, authenticated;

grant select (id, nombre, categoria, telefono, detalle, estado) on public.negocios to anon;
grant select on public.negocios to authenticated;
grant insert (nombre, categoria, telefono, detalle) on public.negocios to anon, authenticated;
grant update (estado) on public.negocios to authenticated;

grant select (id, tipo, nombre, puntos, estado) on public.cauces to anon;
grant select on public.cauces to authenticated;
grant insert (id, tipo, nombre, puntos) on public.cauces to authenticated;
grant update (estado) on public.cauces to authenticated;

grant select on public.emergencia to anon, authenticated;
grant update (activa, titulo, mensaje) on public.emergencia to authenticated;

-- Suscripciones: solo se pueden agregar. Nadie de afuera las puede leer.
grant insert (endpoint, p256dh, auth) on public.push_suscripciones to anon, authenticated;

grant select on public.estado_alertas to authenticated;
grant select on public.pronostico to anon, authenticated;
grant select on public.moderadores to authenticated;


-- ---------- 5. SEGUNDO CANDADO: POLÍTICAS POR FILA (RLS) ----------

alter table public.moderadores        enable row level security;
alter table public.reportes           enable row level security;
alter table public.votos              enable row level security;
alter table public.negocios           enable row level security;
alter table public.cauces             enable row level security;
alter table public.emergencia         enable row level security;
alter table public.push_suscripciones enable row level security;
alter table public.estado_alertas     enable row level security;
alter table public.pronostico         enable row level security;
alter table privado.envios            enable row level security;
alter table privado.sal               enable row level security;

-- Cada persona solo ve su propia fila en la lista de moderadores
drop policy if exists "moderadores: ver la propia" on public.moderadores;
create policy "moderadores: ver la propia" on public.moderadores
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "reportes: ver los abiertos" on public.reportes;
create policy "reportes: ver los abiertos" on public.reportes
  for select to anon, authenticated
  using (estado = 'abierto' and not falso and creado > now() - interval '7 days');

drop policy if exists "reportes: enviar" on public.reportes;
create policy "reportes: enviar" on public.reportes
  for insert to anon, authenticated with check (estado = 'abierto' and not falso);

drop policy if exists "reportes: moderadores ven todo" on public.reportes;
create policy "reportes: moderadores ven todo" on public.reportes
  for select to authenticated using ((select public.es_moderador()));

drop policy if exists "reportes: moderadores cambian" on public.reportes;
create policy "reportes: moderadores cambian" on public.reportes
  for update to authenticated
  using ((select public.es_moderador())) with check ((select public.es_moderador()));

drop policy if exists "votos: contar" on public.votos;
create policy "votos: contar" on public.votos
  for select to anon, authenticated using (true);

-- Solo se vota por reportes que la persona puede ver
drop policy if exists "votos: votar" on public.votos;
create policy "votos: votar" on public.votos
  for insert to anon, authenticated
  with check (exists (select 1 from public.reportes r where r.id = reporte_id));

drop policy if exists "negocios: ver los aprobados" on public.negocios;
create policy "negocios: ver los aprobados" on public.negocios
  for select to anon, authenticated using (estado = 'aprobado');

drop policy if exists "negocios: inscribir" on public.negocios;
create policy "negocios: inscribir" on public.negocios
  for insert to anon, authenticated with check (estado = 'pendiente');

drop policy if exists "negocios: moderadores ven todo" on public.negocios;
create policy "negocios: moderadores ven todo" on public.negocios
  for select to authenticated using ((select public.es_moderador()));

drop policy if exists "negocios: moderadores cambian" on public.negocios;
create policy "negocios: moderadores cambian" on public.negocios
  for update to authenticated
  using ((select public.es_moderador())) with check ((select public.es_moderador()));

drop policy if exists "cauces: ver los aprobados" on public.cauces;
create policy "cauces: ver los aprobados" on public.cauces
  for select to anon, authenticated using (estado = 'aprobado');

drop policy if exists "cauces: dibujar" on public.cauces;       -- la de antes, para los vecinos
drop policy if exists "cauces: moderadores dibujan" on public.cauces;
create policy "cauces: moderadores dibujan" on public.cauces
  for insert to authenticated with check ((select public.es_moderador()));

drop policy if exists "cauces: moderadores ven todo" on public.cauces;
create policy "cauces: moderadores ven todo" on public.cauces
  for select to authenticated using ((select public.es_moderador()));

drop policy if exists "cauces: moderadores cambian" on public.cauces;
create policy "cauces: moderadores cambian" on public.cauces
  for update to authenticated
  using ((select public.es_moderador())) with check ((select public.es_moderador()));

drop policy if exists "emergencia: ver" on public.emergencia;
create policy "emergencia: ver" on public.emergencia
  for select to anon, authenticated using (true);

drop policy if exists "emergencia: moderadores cambian" on public.emergencia;
create policy "emergencia: moderadores cambian" on public.emergencia
  for update to authenticated
  using ((select public.es_moderador())) with check ((select public.es_moderador()));

drop policy if exists "push: suscribirse" on public.push_suscripciones;
create policy "push: suscribirse" on public.push_suscripciones
  for insert to anon, authenticated with check (true);

-- estado_alertas no tiene ninguna política para anon: no la puede ver
drop policy if exists "alertas: moderadores ven" on public.estado_alertas;
create policy "alertas: moderadores ven" on public.estado_alertas
  for select to authenticated using ((select public.es_moderador()));

drop policy if exists "pronostico: ver" on public.pronostico;
create policy "pronostico: ver" on public.pronostico
  for select to anon, authenticated using (true);


-- ---------- 6. VISTA DE REPORTES PARA LA PÁGINA ----------
-- "security_invoker" hace que la vista respete los candados de quien la mira.
-- Un reporte desaparece cuando los "ya está bien" superan en 3 o más a los "sigue así".

drop view if exists public.reportes_visibles;
create view public.reportes_visibles with (security_invoker = true) as
select
  r.id, r.lat, r.lon, r.calle, r.tipo, r.gravedad, r.detalle, r.foto,
  -- Si esperó sin señal, se cuenta desde que la persona lo escribió
  r.creado - make_interval(mins => r.espera_min) as creado,
  v.sigue, v.ya_bien
from public.reportes r
cross join lateral (
  select
    (count(*) filter (where t.tipo = 'sigue'))::integer as sigue,
    (count(*) filter (where t.tipo = 'ya_bien'))::integer as ya_bien
  from public.votos t
  where t.reporte_id = r.id
) v
where r.estado = 'abierto'
  and not r.falso
  and r.creado > now() - interval '7 days'
  and v.ya_bien - v.sigue < 3;

revoke all on public.reportes_visibles from anon, authenticated;
grant select on public.reportes_visibles to anon, authenticated, service_role;


-- ---------- 7. FOTOS ----------
-- Carpeta pública, máximo 512000 bytes por foto y solo JPEG.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 512000, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Cualquiera sube una foto, pero solo si antes envió el reporte que la nombra. Así nadie
-- llena la carpeta con archivos sueltos. "x.jpg" es la foto y "x-mini.jpg" su miniatura.
drop policy if exists "fotos: subir" on storage.objects;
create policy "fotos: subir" on storage.objects
  for insert to anon, authenticated
  with check (
    bucket_id = 'fotos'
    and name ~ '^[a-z0-9-]{8,64}\.jpg$'
    and exists (
      select 1 from public.reportes r
      where r.foto = regexp_replace(objects.name, '-mini\.jpg$', '.jpg'))
  );

-- Para borrar una foto, Supabase exige poder verla en la lista además de borrarla
drop policy if exists "fotos: moderadores ven la lista" on storage.objects;
create policy "fotos: moderadores ven la lista" on storage.objects
  for select to authenticated using (bucket_id = 'fotos' and (select public.es_moderador()));

drop policy if exists "fotos: moderadores borran" on storage.objects;
create policy "fotos: moderadores borran" on storage.objects
  for delete to authenticated using (bucket_id = 'fotos' and (select public.es_moderador()));


-- ---------- 8. EL RELOJ DE LAS ALERTAS ----------
-- GitHub se salta muchas de las revisiones programadas: de 48 al día hace unas 5. Por eso
-- Supabase le pide que revise cada 30 minutos, y también en el momento en que se activa una
-- emergencia. Para eso necesita una llave de GitHub, que se guarda en Vault con el nombre
-- "github_alertas" (README.md, paso 4). Mientras no esté, no pasa nada: queda el horario de GitHub.

create or replace function privado.pedir_revision()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  llave text;
begin
  select s.decrypted_secret into llave from vault.decrypted_secrets s where s.name = 'github_alertas';
  if llave is null then return; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/puertolopezaldia/puertolopezaldia.github.io/actions/workflows/alertas.yml/dispatches',
    body := '{"ref": "main"}'::jsonb,
    headers := jsonb_build_object('Authorization', 'Bearer ' || btrim(llave), 'Accept', 'application/vnd.github+json',
      'Content-Type', 'application/json', 'User-Agent', 'puerto-lopez-al-dia'),
    timeout_milliseconds := 10000);
exception when others then
  raise warning 'No se pudo pedir la revisión: %', sqlerrm;       -- nunca impide activar la emergencia
end;
$$;

create or replace function privado.al_activar_emergencia()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform privado.pedir_revision();
  return null;
end;
$$;
revoke all on function privado.pedir_revision(), privado.al_activar_emergencia() from public, anon, authenticated;

drop trigger if exists emergencia_avisar on public.emergencia;
create trigger emergencia_avisar after update on public.emergencia
  for each row when (new.activa and not old.activa) execute function privado.al_activar_emergencia();

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_cron with schema pg_catalog;
    create extension if not exists pg_net with schema extensions;
    -- Si ya existe una tarea con ese nombre, la reemplaza
    perform cron.schedule('pedir-revision', '*/30 * * * *', 'select privado.pedir_revision()');
    perform cron.schedule('borrar-historial', '15 9 * * 0', 'delete from cron.job_run_details where end_time < now() - interval ''7 days''');
    perform cron.schedule('borrar-huellas', '25 * * * *', 'delete from privado.envios where momento < now() - interval ''1 day''');
  end if;
end;
$$;


-- Avisa a Supabase que hay tablas nuevas
notify pgrst, 'reload schema';


-- =====================================================================
--  CÓMO AGREGAR UN MODERADOR
--
--  1. La persona entra primero a moderar.html con su correo.
--     Verá "Tu correo aún no es moderador": está bien.
--  2. Copia las tres líneas de abajo SIN los guiones del inicio, cambia el
--     correo y tócale "Run":
--
--  insert into public.moderadores (user_id, correo)
--  select id, email from auth.users where lower(email) = lower('correo@ejemplo.com')
--  on conflict (user_id) do nothing returning correo;
--
--  Si sale el correo en el resultado, quedó lista. Si no sale nada, la
--  persona todavía no ha entrado a moderar.html, o ya era moderadora.
--
--  Para quitar a alguien:
--  delete from public.moderadores where lower(correo) = lower('correo@ejemplo.com');
-- =====================================================================
