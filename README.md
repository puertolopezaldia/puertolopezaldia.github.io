# Puerto López al Día

**Útil todos los días, salvavidas el día que importa.**

Página web de la comunidad de Puerto López (Manabí, Ecuador). Muestra el mar, la lluvia, los ríos, las calles sin paso y los servicios. Cuando hay peligro, avisa al celular. Es gratis, no tiene anuncios y no pide datos personales.

Esta guía es para ponerla en marcha **sin saber programar**. Sigue los pasos en orden. Los nombres en **negrita** son los que verás en la pantalla: varios están en inglés.

| Paso | Qué logras | Tiempo |
|---|---|---|
| [1](#1-publicar-la-página-en-github) | La página ya está en internet, con mapa, ríos, mar y clima | 30 min |
| [2](#2-crear-la-base-de-datos-en-supabase) y [3](#3-conectar-la-página-con-supabase) | Los reportes y los negocios los ven todos | 30 min |
| [4](#4-activar-las-alertas-al-celular) | Las alertas llegan a los celulares | 30 min |
| [5](#5-canal-de-telegram-opcional) | Las alertas llegan también a Telegram (opcional) | 15 min |
| [6](#6-agregarse-como-moderador) | Tú y tu equipo pueden revisar reportes | 15 min |
| [7](#7-editar-la-información-datosjson) a [9](#9-ajustar-los-umbrales) | Farmacias, cortes, teléfonos, emergencias y niveles | cada día, 5 min |
| [10](#10-límites-del-plan-gratis) a [12](#12-datos-que-debes-confirmar-con-las-autoridades-antes-de-publicar) | Lo que debes saber antes de compartirla | 15 min |

Puedes publicar hoy con solo el paso 1 y seguir otro día. Mientras tanto la página funciona en **modo de demostración**: los reportes se guardan solo en el celular de quien los escribe, y un aviso amarillo lo explica.

**Antes de empezar:** crea un correo para el proyecto y úsalo en todas las cuentas. Así la página no depende del correo personal de nadie.

---

## 1. Publicar la página en GitHub

GitHub guarda los archivos y los publica gratis.

1. Entra a [github.com](https://github.com), toca **Sign up** y crea tu cuenta.
2. **Consejo:** crea una organización gratis con el nombre del proyecto. La dirección queda corta, fácil de decir en la radio, y varias personas pueden administrarla. Toca tu foto (arriba a la derecha) > **Organizations** > **New organization** > plan **Free**. Un nombre posible: `puertolopezaldia`.
3. Instala [GitHub Desktop](https://desktop.github.com) en tu computadora, ábrelo y entra con tu cuenta.
4. Toca **File** > **Add local repository** > **Choose...**, elige la carpeta del proyecto (la que tiene el archivo `index.html`) y toca **Add repository**. Si te dice que no es un repositorio, toca **create a repository** ahí mismo.
5. Toca **Publish repository** y llena así:
   - **Name:** con organización, su nombre y `.github.io`. Por ejemplo: `puertolopezaldia.github.io`. Sin organización, un nombre corto y sin tildes, como `puerto-lopez`.
   - **Keep this code private:** quita la marca. La publicación gratis solo funciona con proyectos públicos.
   - **Organization:** elige la tuya.
   - Toca **Publish repository**.
6. Abre el proyecto en github.com. Toca **Settings** (arriba) > **Pages** (menú de la izquierda). En **Build and deployment** pon:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` y `/(root)`. Toca **Save**.
7. Espera unos 3 minutos y recarga. Arriba saldrá la dirección de tu página. Ábrela en tu celular.

| Publicaste en | Tu dirección será |
|---|---|
| Organización `puertolopezaldia`, proyecto `puertolopezaldia.github.io` | `https://puertolopezaldia.github.io/` |
| Tu cuenta, proyecto `puerto-lopez` | `https://tu-usuario.github.io/puerto-lopez/` |

En el resto de la guía, **TU-DIRECCIÓN** es esa dirección completa, con la barra `/` del final.

> **Todo lo que está en GitHub es público**, también el nombre y el correo con que se guardó cada cambio. Para ocultar tu correo en los cambios nuevos: tu foto > **Settings** > **Emails** > **Keep my email addresses private**.

### Cómo cambiar un archivo después

Lo usarás en casi todos los pasos:

1. En github.com, abre el proyecto y toca el archivo. Para `js/config.js`, entra primero a la carpeta `js`.
2. Toca el **lápiz**, arriba a la derecha del texto.
3. Haz el cambio y toca **Commit changes...**
4. Escribe qué cambiaste y toca **Commit changes**.

En 1 o 2 minutos se ve en la página. Si te equivocas, no pasa nada: el botón **History** del archivo guarda todas las versiones anteriores.

---

## 2. Crear la base de datos en Supabase

Supabase guarda los reportes, los votos, los negocios y las fotos.

1. Entra a [supabase.com](https://supabase.com), toca **Start your project** y entra con tu cuenta de GitHub.
2. Crea una organización con el plan **Free**.
3. Toca **New project** y llena así:
   - **Project name:** `puerto-lopez`
   - **Database password:** toca el botón para generarla y guárdala en un lugar seguro. La página no la usa.
   - **Region:** `Americas`. Si te deja elegir una ciudad, `East US (North Virginia)`. Después no se puede cambiar.
   - Si ves **Enable Data API**, déjalo encendido: la página lo necesita.
4. Espera unos minutos a que termine de crearse.
5. En el menú de la izquierda, toca **SQL Editor**.
6. En otra pestaña, abre en GitHub el archivo `supabase.sql` y cópialo completo: botón **Copy raw file**, el de las dos hojas.
7. Pégalo en Supabase y toca **Run**. Debe decir que terminó bien (**Success**). Si te pide confirmar porque el archivo borra reglas, acepta: solo reemplaza las reglas de esta página, no borra datos.
8. Comprueba: en **Table Editor** deben salir 9 tablas (`cauces`, `emergencia`, `estado_alertas`, `moderadores`, `negocios`, `pronostico`, `push_suscripciones`, `reportes` y `votos`), y en **Storage**, la carpeta `fotos`.
9. Toca **Authentication** > **URL Configuration** y pon tus direcciones:

| Casilla | Qué escribir | Ejemplo |
|---|---|---|
| **Site URL** | TU-DIRECCIÓN | `https://puertolopezaldia.github.io/` |
| **Redirect URLs** (botón **Add URL**) | TU-DIRECCIÓN y `moderar.html` | `https://puertolopezaldia.github.io/moderar.html` |

Sin la segunda, el enlace que reciben los moderadores puede no abrir el panel.

---

## 3. Conectar la página con Supabase

1. En Supabase, toca **Connect** (arriba) y copia la dirección del proyecto. Se parece a `https://abcdefgh.supabase.co`.
2. Toca **Settings** > **API Keys** y copia la **Publishable key**. Empieza con `sb_publishable_`.
3. En GitHub, abre `js/config.js`, toca el lápiz y pega cada una entre sus comillas:

   ```js
   SUPABASE_URL: "https://abcdefgh.supabase.co",
   SUPABASE_CLAVE: "sb_publishable_xxxxxxxx",
   ```

4. Guarda el cambio y espera 2 minutos. Al recargar la página, el aviso amarillo de demostración debe desaparecer.
5. Haz un reporte de prueba: toca una calle en el mapa, toca **Reportar esta calle** y contesta las preguntas. Míralo desde otro celular. Quítalo después desde el panel, con el botón **Falso** (paso 6).

### Por qué una clave es pública y la otra no

| Clave | Nombre antiguo | Qué puede hacer | Dónde va |
|---|---|---|---|
| **Publishable** `sb_publishable_…` | `anon` | Solo lo que permiten los candados de `supabase.sql`: ver los reportes abiertos, enviar uno, votar | En `js/config.js`. Es normal que se vea |
| **Secret** `sb_secret_…` | `service_role` | **Todo**: leer, cambiar y borrar cualquier cosa, sin candados | Solo en GitHub Secrets (paso 4) |

Nunca pongas la clave secreta en un archivo ni la envíes por WhatsApp. Si se te escapó, no basta con borrarla del archivo, porque queda en el historial: en **Settings** > **API Keys** elimínala y crea otra.

---

## 4. Activar las alertas al celular

Cada 30 minutos, GitHub revisa el mar, la lluvia y el modo emergencia. Si un nivel **sube**, avisa a los celulares que activaron las alertas. Si baja o sigue igual, no molesta a nadie.

### 4.1 Crear las dos claves de las alertas (VAPID)

1. Abre TU-DIRECCIÓN`scripts/claves.html`. Por ejemplo: `https://puertolopezaldia.github.io/scripts/claves.html`.
2. Toca **Crear las dos claves**. Se crean en tu aparato y no se envían a ningún lado. No cierres esa página todavía.
3. Copia la **pública** en `js/config.js`, entre las comillas de `VAPID_PUBLICA`.

Quien use Node también puede crearlas con `npx web-push generate-vapid-keys`.

### 4.2 Guardar los secretos

En GitHub, abre el proyecto y toca **Settings** > **Secrets and variables** > **Actions**. En la pestaña **Secrets**, toca **New repository secret** una vez por cada fila. Copia los nombres tal cual, en mayúsculas:

| Name | Secret | ¿Obligatorio? |
|---|---|---|
| `SUPABASE_CLAVE_SECRETA` | En Supabase: **Settings** > **API Keys** > **Secret keys**. Empieza con `sb_secret_` | Sí |
| `VAPID_PRIVADA` | La clave **privada** de `claves.html` | Sí |
| `TELEGRAM_TOKEN` | Paso 5 | Solo con Telegram |
| `TELEGRAM_CHAT_ID` | Paso 5 | Solo con Telegram |

Después pasa a la pestaña **Variables**, toca **New repository variable** y crea una:

| Name | Value |
|---|---|
| `PAGINA_URL` | TU-DIRECCIÓN. Por ejemplo: `https://puertolopezaldia.github.io/` |

### 4.3 Probar

1. En tu celular, abre la página, toca **Recibir las alertas** y después **Activar alertas**. En iPhone, primero ponla en la pantalla de inicio: la página explica cómo.
2. En GitHub, toca **Actions** (arriba) > **Alertas** (izquierda) > **Run workflow**.
3. Marca la casilla **Enviar solo un mensaje de prueba…** y toca el botón verde **Run workflow**.
4. En 1 o 2 minutos debe llegarte «Prueba de alertas». La prueba llega a **todos** los que activaron las alertas: hazla antes de compartir la página.

### 4.4 Que las revisiones salgan a tiempo

GitHub se salta muchas de las revisiones programadas: a veces pasan horas entre una y otra. Para que salgan cada 30 minutos, y también en el momento en que un moderador activa la emergencia, las pide Supabase. Solo necesita una llave de GitHub que sirva para eso y nada más:

1. En GitHub, con la cuenta dueña del proyecto, abre [la página para crear la llave](https://github.com/settings/personal-access-tokens/new).
2. **Token name:** `Reloj de las alertas`. **Resource owner:** la organización del proyecto. **Expiration:** un año.
3. En **Repository access** elige **Only select repositories** y marca el proyecto. En **Permissions** agrega solo **Actions**, con **Read and write**.
4. Toca **Generate token** y copia la llave. Empieza con `github_pat_`. Solo se ve una vez.
5. En Supabase, abre **Integrations** > **Vault** > **Secrets** y toca **Add new secret**. En el nombre escribe `github_alertas`, tal cual, y pega la llave en el valor.
6. Espera media hora y mira **Actions** > **Alertas** en GitHub: debe salir una revisión que dice **Manually run** a la hora en punto o a la media.

La llave vence al año. GitHub te escribe un correo antes: crea otra igual y cámbiala en Vault. Si vence, no se pierde nada: las alertas vuelven al horario de GitHub, con sus atrasos.

### Lo que debes saber

- Si una revisión falla, sale en rojo en **Actions** y GitHub le escribe un correo a quien publicó el proyecto. No lo ignores: casi siempre es una clave mal copiada, y el mensaje dice cuál.
- **Una alerta puede tardar media hora o más.** Sin la llave del paso 4.4 pueden ser varias horas.
- **GitHub apaga las revisiones si pasan 60 días sin cambios en el proyecto.** Con editar `datos.json` de vez en cuando basta. Si se apagaron: **Actions** > **Alertas** > **Enable workflow**.
- El panel de moderadores dice cuándo fue la última revisión, y avisa en rojo si se detuvieron.
- No cambies las claves VAPID sin necesidad: cada celular tendría que abrir la página otra vez para seguir recibiendo alertas.

---

## 5. Canal de Telegram (opcional)

Sirve para quienes no pueden recibir las alertas de la página.

1. En Telegram, busca **@BotFather** (el que tiene el visto azul) y escríbele `/newbot`.
2. Te pide un nombre, como `Alertas Puerto López`, y un usuario que termine en `bot`, como `alertas_ptolopez_bot`.
3. Te responde con un **token**: una fila larga de números y letras. Guárdalo en GitHub como el secreto `TELEGRAM_TOKEN`. Quien lo tenga controla el bot: no lo compartas.
4. En Telegram, crea un **Nuevo canal**, hazlo **público** y elige su enlace. Por ejemplo: `t.me/puertolopezaldia`.
5. Abre el canal, toca su nombre > **Administradores** > **Añadir administrador**, busca el usuario de tu bot y permítele publicar mensajes.
6. En GitHub, crea el secreto `TELEGRAM_CHAT_ID` con el nombre del canal y una arroba: `@puertolopezaldia`.
7. En `js/config.js`, pon el enlace completo: `TELEGRAM_CANAL: "https://t.me/puertolopezaldia",`
8. Prueba como en el paso 4.3.

---

## 6. Agregarse como moderador

Los moderadores cierran reportes, aprueban negocios, dibujan los canales que faltan y activan el modo emergencia. No hay contraseñas: se entra con un enlace que llega al correo.

1. Abre TU-DIRECCIÓN`moderar.html` y escribe tu correo. **La primera vez usa el mismo correo de tu cuenta de Supabase** (si entraste con GitHub, el de GitHub): es el único al que Supabase puede escribirle por ahora.
2. Abre el enlace que te llega, en ese mismo aparato.
3. Verás «Tu correo aún no es moderador», con unas líneas para copiar. Está bien.
4. En Supabase, abre **SQL Editor**, pega esas líneas y toca **Run**. Debe salir tu correo en el resultado.
5. Vuelve al panel y toca **Ya me dieron permiso**.

El panel no tiene ningún enlace desde la página pública. Guarda la dirección y compártela solo con el equipo.

### Correos para los moderadores

El correo gratis de Supabase solo escribe a las personas de tu organización de Supabase, y solo 2 veces por hora. Para sumar a más personas, usa el Gmail del proyecto:

1. En la cuenta de Google del proyecto, activa la **Verificación en 2 pasos**.
2. Entra a [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) y crea una contraseña de aplicación. Son 16 letras.
3. En Supabase: **Authentication** > **Emails** > **SMTP Settings**. Activa el SMTP propio (**Enable custom SMTP**) y llena:

| Casilla | Valor |
|---|---|
| Correo que envía (Sender email) | El Gmail del proyecto |
| Nombre (Sender name) | `Puerto López al Día` |
| Host | `smtp.gmail.com` |
| Port | `465` |
| Username | El Gmail del proyecto, completo |
| Password | Las 16 letras, sin espacios |

4. Guarda. Ahora salen hasta 30 correos por hora, a cualquier dirección.
5. Cada persona repite los pasos 1 a 5 de arriba con su propio correo.

### Dibujar un canal o una quebrada que falta

OpenStreetMap no tiene todos los canales ni todas las quebradas. Solo los moderadores pueden agregarlos, y salen de una vez para todos:

1. En el panel, abre **Canales** y acerca el mapa al lugar.
2. Toca el mapa por donde pasa el agua, punto por punto. Si estás ahí, **Poner un punto donde estoy** sirve para ir caminando junto al canal.
3. Elige qué es, escribe el nombre si lo tiene y toca **Publicar en el mapa**.

Antes de publicarlo, confirma con alguien del barrio que el agua pasa por ahí: un canal mal puesto confunde a la gente en una emergencia. Si después resulta que estaba mal, búscalo en la lista de abajo y toca **Quitar del mapa**.

### Cuando el equipo esté completo

- Cierra el registro: **Authentication** > **Sign In / Providers**, apaga **Allow new users to sign up** y guarda. Así nadie más puede registrarse.
- Deja abierta la pestaña del panel: la sesión dura mientras no la cierres. En un aparato prestado, usa **Cerrar sesión**.
- Procura tener al menos 3 moderadores, para turnarse.
- Para quitar a alguien, al final de `supabase.sql` está la línea que se ejecuta en **SQL Editor**.

---

## 7. Editar la información: `datos.json`

Aquí van los cortes, la farmacia de turno, los teléfonos, los negocios, los lugares turísticos y los albergues. Edítalo como se explica en el [paso 1](#cómo-cambiar-un-archivo-después).

**Cuatro reglas para no equivocarse:**

1. Las fechas van así: `"2026-12-24"` (año-mes-día). Las horas, en 24 horas: `"08:00"`, `"17:30"`.
2. Todo texto va entre comillas. Los números de `lat`, `lon` y los umbrales van sin comillas y con punto: `2.5`.
3. Cada renglón de una lista termina en coma, **menos el último**.
4. Cambia la fecha de `"actualizado"`: se ve al final de la página.

Después de guardar, abre la página. Si algo quedó mal escrito, un aviso en «Servicios de hoy» dice qué es. Por ejemplo, `corte 2` es el segundo corte de la lista.

Los ejemplos de abajo son inventados: **cámbialos por datos confirmados.**

**Cortes de luz y agua.** `servicio` es `luz` o `agua`. Si el corte termina después de la medianoche, pon la fecha en que empieza. Los que ya pasaron desaparecen solos.

```json
"cortes": [
  { "servicio": "luz", "fecha": "2027-01-15", "desde": "08:00", "hasta": "12:00", "sectores": "Sector de ejemplo 1" },
  { "servicio": "agua", "fecha": "2027-01-16", "desde": "22:00", "hasta": "05:00", "sectores": "Sector de ejemplo 2" }
],
```

**Dónde confirmar los cortes.** Enlaces oficiales:

```json
"fuentes_cortes": [
  { "nombre": "CNEL EP (luz)", "url": "https://www.cnelep.gob.ec" }
],
```

**Farmacia de turno.** Puedes dejar escritos los turnos de todo el mes: cada uno aparece en sus fechas.

```json
"farmacias_turno": [
  { "nombre": "Farmacia de ejemplo", "direccion": "Calle de ejemplo 1", "telefono": "0900000000", "horario": "24 horas", "desde": "2027-01-11", "hasta": "2027-01-17" }
],
```

**Teléfonos.** Solo números de instituciones, nunca de personas. Ninguno está puesto, aparte del 911:

```json
"telefonos": [
  { "nombre": "ECU 911: emergencias", "numero": "911" },
  { "nombre": "Institución de ejemplo", "numero": "050000000" }
],
```

**Directorio.** Los negocios que se inscriben en la página se aprueban en el panel. Aquí puedes poner otros. `categoria` debe ser una de estas: `Mototaxi`, `Pescado y mariscos`, `Gasfitero`, `Electricista`, `Tienda`, `Restaurante`, `Hospedaje`, `Tours` u `Otro`.

```json
"directorio": [
  { "nombre": "Negocio de ejemplo", "categoria": "Mototaxi", "telefono": "0900000000", "detalle": "Qué ofrece" }
],
```

**Lugares para visitar:**

```json
"turismo": [
  { "titulo": "Lugar de ejemplo", "texto": "Dos frases cortas sobre el lugar." }
]
```

**Albergues.** Van dentro de `"emergencia"` y se ven en el mapa. Publica solo los que confirme la autoridad ([paso 12](#12-datos-que-debes-confirmar-con-las-autoridades-antes-de-publicar)).

```json
"albergues": [
  { "nombre": "Albergue de ejemplo", "direccion": "Calle de ejemplo 2", "lat": -1.5597, "lon": -80.8114, "capacidad": 100 }
]
```

Para saber `lat` y `lon`: en Google Maps, mantén presionado el lugar. Salen dos números. El primero es `lat` y empieza con `-1`; el segundo es `lon` y empieza con `-80`. **Los dos llevan el signo menos.** Después toca «Cómo llegar» en la página y revisa que lleve al lugar correcto.

---

## 8. Activar y desactivar el modo emergencia

Al activarlo, la portada se achica y aparece arriba una sección roja con tu mensaje, los albergues, las calles sin paso y el botón del 911.

### Desde el panel (lo normal)

1. Entra a TU-DIRECCIÓN`moderar.html` > **Modo emergencia**.
2. Escribe un título corto y un mensaje con tres cosas: **qué pasa, qué hacer y a dónde ir**.
3. Toca **Activar emergencia**, y otra vez para confirmar. La sección roja se ve de inmediato en la página.
4. **Para que el aviso salga ya a los celulares**, no esperes la revisión automática: en GitHub, **Actions** > **Alertas** > **Run workflow**, sin marcar la casilla de prueba.
5. Cuando pase el peligro, toca **Desactivar emergencia**.

Cada emergencia se avisa **una sola vez**. Si cambias el texto, la página lo muestra, pero no sale otro aviso. Para avisar de nuevo: desactívala, haz un **Run workflow**, actívala otra vez y repite el **Run workflow**.

### Desde `datos.json` (solo si no usas Supabase)

Cambia `"activa": false` por `"activa": true` y llena el título y el mensaje:

```json
"emergencia": {
  "activa": true,
  "titulo": "Título de ejemplo",
  "mensaje": "Qué pasa, qué hacer y a dónde ir.",
  "albergues": []
},
```

Para desactivarla, vuelve a poner `false`. Con Supabase conectado manda el panel, y esto no tiene efecto. Los albergues siempre salen de `datos.json`.

**Antes del día que importa:** acuerden quién puede activarla y hagan un simulacro. Que el título diga `SIMULACRO`.

---

## 9. Ajustar los umbrales

Los umbrales deciden cuándo algo pasa a Precaución o a Peligro. Están en `datos.json`, y los usan a la vez la página y las alertas:

| Umbral | Valor inicial | Significa |
|---|---|---|
| `ola_precaucion` | `2.0` | Metros de ola para «Precaución» |
| `ola_peligro` | `2.5` | Metros de ola para «Peligro» |
| `lluvia24h_precaucion` | `20` | Milímetros en 24 horas para «Precaución» |
| `lluvia24h_peligro` | `50` | Milímetros en 24 horas para «Peligro» |

**Son valores iniciales, no oficiales.** Hay que validarlos con quienes conocen la zona:

- **Los pescadores:** durante dos semanas, comparen cada día el nivel de la página con el mar que encontraron.
- **La Capitanía de Puerto:** con qué oleaje restringe la salida de embarcaciones pequeñas.
- **Gestión de Riesgos del municipio:** con cuánta lluvia se han desbordado antes las quebradas.

El número de la ola es un promedio de las más altas: una ola suelta puede ser bastante mayor. Ante la duda, usa un valor más bajo.

Si escribes mal un umbral (por ejemplo, `25` en lugar de `2.5`), la página usa los valores iniciales y lo avisa. Acepta hasta 6 metros de ola y 300 milímetros de lluvia, y la precaución siempre debe ser menor que el peligro.

---

## 10. Límites del plan gratis

| Servicio | Límite | Qué pasa si se llega |
|---|---|---|
| Supabase, base de datos | 500 MB | No entran reportes nuevos |
| Supabase, fotos | 1 GB: unas 3000 fotos | Los reportes entran, pero sin foto |
| Supabase, descargas | 5 GB al mes | Supabase te escribe un correo y puede limitar el servicio |
| Supabase, sin uso | Se pausa tras 7 días | Ver abajo |
| GitHub Pages | 100 GB al mes y 1 GB de archivos | GitHub te escribe un correo |
| GitHub Actions | Gratis en proyectos públicos | Se apaga tras 60 días sin cambios (paso 4) |
| Open-Meteo | Gratis para uso no comercial, 10 000 pedidos al día por conexión | La página muestra la copia del pronóstico que guardan las alertas en Supabase |

### Si entra mucha gente a la vez

- **La página, el mapa de ríos y las calles** salen de GitHub Pages, que los reparte desde muchos servidores. Una visita nueva pesa menos de 250 KB, sin contar el fondo del mapa.
- **Los datos se piden por partes.** Con la página abierta, cada celular pregunta por reportes y emergencia cada 5 minutos, por el mar y el clima cada 15, y por lo demás cada 30.
- **Nadie puede llenar el mapa de mentiras.** Entre todos entran hasta 30 reportes por minuto, y desde una misma conexión, 12 en diez minutos y 60 en un día. Los que pasan de ahí quedan guardados en el celular y se envían después. Desde una misma conexión solo cuentan dos «Ya está bien» por reporte: así una persona no puede esconder una calle peligrosa.
- **Las fotos son lo que más gasta.** Si Supabase avisa que se acercan los 5 GB al mes, borra las fotos viejas (abajo dice cómo).


**Cómo se evita la pausa de Supabase.** Cada revisión de alertas consulta la base de datos, así que el proyecto nunca pasa 7 días sin uso. Funciona solo si existe el secreto `SUPABASE_CLAVE_SECRETA` (paso 4). Si aun así se pausa, entra a Supabase, abre el proyecto y toca **Resume project**. No se pierden los datos.

**Limpieza, cada mes o dos.** Los reportes de más de 7 días ya no se ven en la página ni en el panel.

1. **Fotos:** en Supabase, **Storage** > `fotos`. Ordena por fecha, elige las de más de 7 días y bórralas. Si quieren conservarlas como registro de las zonas inundadas, descárguenlas antes.
2. **Reportes:** en **SQL Editor**, esta línea borra los de hace más de 60 días, con sus votos:

   ```sql
   delete from public.reportes where creado < now() - interval '60 days';
   ```

---

## 11. Cómo difundir la página

La página solo ayuda si la gente ya la tiene en el celular **antes** de la emergencia.

- **Canal de WhatsApp:** crea uno y publica cada mañana el resumen. En la página, el botón verde **Compartir** ya lo escribe con el mar, la lluvia y las calles sin paso.
- **Asociación de pescadores:** es el mejor comienzo, porque miran el mar todos los días. Muéstrales la sección «El mar» y ayúdales a activar las alertas ahí mismo.
- **Radio local:** pide que lean los niveles en el noticiero. Un guion de 15 segundos: «Hoy el mar está en nivel ___, con olas de hasta ___ metros. La lluvia está en nivel ___. Más información en ___».
- **Negocios:** invítalos a inscribirse gratis en el directorio y a pegar un cartel con el código QR. Para crearlo, abre la página en Chrome en la computadora, haz clic derecho y elige **Crear código QR para esta página**.
- **Mercado, malecón, centro de salud y escuelas:** ayuda a cada persona a poner la página en su pantalla de inicio. Toma un minuto.
- **Enséñales a reportar:** se toca la calle en el mapa y se contestan tres preguntas. No hace falta estar en el lugar, ni dar el nombre.

Para presentar el proyecto a autoridades y medios usa TU-DIRECCIÓN`landing.html`. Antes, escribe ahí cómo contactarlos: abre `landing.html` y busca la palabra `CONTACTO`.

Un mensaje para copiar:

> *Puerto López al Día* 🌊 El mar, la lluvia, las calles y los servicios en tu celular. Gratis y sin anuncios. Ábrela, ponla en tu pantalla de inicio y activa las alertas: TU-DIRECCIÓN

### Cada día, 5 minutos

1. En el panel, revisa los reportes nuevos y los negocios por aprobar.
2. Mira que «Alertas automáticas» diga que la última revisión fue hace poco.
3. Confirma los cortes y la farmacia de turno, y actualiza `datos.json`.

---

## 12. Datos que debes confirmar con las autoridades antes de publicar

El proyecto sale **sin** estos datos a propósito. Un dato equivocado en una emergencia hace más daño que un espacio vacío. Pide cada uno por escrito y anota la fecha y quién lo confirmó.

- [ ] **Albergues:** nombre, dirección, ubicación, capacidad y quién tiene la llave. Con la unidad de Gestión de Riesgos del municipio. Van en `datos.json` (paso 7).
- [ ] **Rutas de evacuación y puntos seguros.** Con Gestión de Riesgos. La página no las dibuja: escríbelas en el mensaje del modo emergencia cuando estén confirmadas.
- [ ] **Teléfonos locales:** centro de salud, bomberos, policía, Capitanía de Puerto y municipio. Llama a cada número antes de publicarlo.
- [ ] **Umbrales** del mar y de la lluvia (paso 9).
- [ ] **Quién puede activar el modo emergencia**, y con qué aviso oficial.
- [ ] **Turnos de farmacia y cortes:** quién los entrega y cada cuánto.
- [ ] **Ríos y quebradas del mapa:** vienen de OpenStreetMap y pueden faltar algunas. Revísalas con gente de cada sector. Las que falten [las dibuja un moderador](#dibujar-un-canal-o-una-quebrada-que-falta).

La página **no reemplaza** los avisos de INAMHI, INOCAR, la Secretaría de Gestión de Riesgos ni el ECU 911.

---

## Si algo no funciona

| Qué pasa | Qué revisar |
|---|---|
| La dirección da error 404 | Espera 5 minutos. Revisa **Settings** > **Pages** (paso 1) y que el proyecto sea público |
| Cambié un archivo y no se ve | Espera 2 minutos y recarga. En **Actions**, el último «pages build and deployment» debe estar en verde |
| Sigue el aviso amarillo de demostración | Falta `SUPABASE_URL` o `SUPABASE_CLAVE` en `js/config.js` (paso 3) |
| Debajo del mapa dice «Pueden faltar algunos», o no se puede publicar un canal | Ejecuta otra vez `supabase.sql` (paso 2). No borra nada |
| En **Actions** pasan horas entre una revisión y otra | Falta la llave del [paso 4.4](#44-que-las-revisiones-salgan-a-tiempo), o ya venció |
| Los reportes no cargan | Ejecuta otra vez `supabase.sql` (paso 2). Revisa que Supabase no esté en pausa |
| «El archivo datos.json tiene un error de escritura» | Falta o sobra una coma o unas comillas en lo último que cambiaste. En **History** puedes ver la versión anterior |
| No llega el enlace al correo | Mira en correo no deseado. Son 2 por hora hasta que configures [los correos](#correos-para-los-moderadores) |
| El enlace del correo no abre el panel | Revisa **Redirect URLs** (paso 2, punto 9) |
| No aparece «Activar alertas» | Falta `VAPID_PUBLICA` en `js/config.js`. En iPhone, abre la página desde el ícono de la pantalla de inicio |
| Las alertas no llegan | **Actions** > **Alertas** > la última revisión. Si está en rojo, el mensaje dice qué falta |

---

## Para quien sabe programar

No hay nada que compilar: HTML, CSS y JavaScript, tal como están.

| Archivo | Qué es |
|---|---|
| `index.html`, `js/app.js`, `css/estilos.css` | La página pública |
| `moderar.html`, `js/moderar.js` | El panel de moderadores |
| `js/canales.js` | Dibujar canales y quebradas en el panel |
| `landing.html` | La presentación del proyecto |
| `js/config.js` | Claves públicas y coordenadas |
| `js/niveles.js` | La regla de niveles. La usan la página **y** las alertas |
| `js/ayudas.js` | Funciones que comparten la página y el panel |
| `js/escena.js` | La bahía de la portada: el cielo, el sol, la luna y las olas según la hora y los datos |
| `js/figuras.js` | Los dibujos que comparan la ola con una persona y la lluvia con baldes |
| `datos.json` | La información que se escribe a mano |
| `rios.json`, `scripts/rios.mjs` | Los ríos de OpenStreetMap y el programa que los actualiza |
| `leaflet/` | Copia del programa del mapa, por si unpkg no responde |
| `calles.json` | Los nombres de las calles, para proponer el nombre al reportar. Salen de OpenStreetMap |
| `supabase.sql` | La base de datos: tablas, candados y fotos |
| `sw.js` | Abrir sin conexión y mostrar las alertas |
| `compartir.jpg` | La imagen que sale al compartir el enlace por WhatsApp. Si cambia la dirección de la página, corrígela también en `index.html` y `landing.html`, donde dice `og:` |
| `scripts/alertas.mjs`, `.github/workflows/alertas.yml` | Las alertas automáticas |
| `pruebas/` | Pruebas automáticas y capturas. Qué se probó está en [TESTING.md](TESTING.md) |
| `.nojekyll` | Archivo vacío: le dice a GitHub que publique todo tal como está |

Con [Node](https://nodejs.org) 20 o más nuevo, desde la carpeta del proyecto:

```sh
node pruebas/servidor.mjs              # ver la página en http://localhost:4173/PuertoLopez/
node scripts/alertas.mjs --simular     # qué avisarían las alertas ahora mismo, sin enviar nada
node scripts/rios.mjs                  # traer otra vez los ríos de OpenStreetMap a rios.json
```

Para las pruebas, prepara todo una sola vez:

```sh
cd scripts
npm ci
cd ../pruebas
npm ci
npx playwright install chromium webkit firefox
```

Y después, desde `pruebas`:

```sh
npm test                               # todas las pruebas en Chromium, unos 5 minutos
npm run otros                          # casi todas otra vez, en el motor del iPhone (WebKit) y en Firefox, otros 5
npm run capturas                       # volver a tomar las capturas
```

Reglas que hay que cuidar:

- **Todo texto de afuera** (vecinos, `datos.json`, internet) se muestra con `crear()` o `textContent`. Nunca con `innerHTML`.
- **Para pedir datos** usa `pedir()`, de `js/ayudas.js`. Pone un tiempo máximo y evita que el navegador responda con datos viejos como si fueran de ahora.
- **Si agregas o renombras un archivo** de la página, corrige las listas de `sw.js` y sube su `VERSION`.
- **Para animar algo** cambia solo `transform` y `opacity`: lo demás obliga al celular a redibujar todo y gasta batería. Ponlo dentro de `prefers-reduced-motion: no-preference`, para respetar a quien pidió menos movimiento.
- **El mar de la portada nunca es necesario.** Si el celular no puede con él, queda uno sencillo. Ningún dato debe verse solo ahí.
- **Los cinco pasos para reportar** están en `index.html` y su orden en `js/app.js`, parte 9. Una sola pregunta por pantalla.
- **Los ríos no se le piden a OpenStreetMap en cada visita:** su servicio gratis rechaza a la gente cuando entran varios a la vez. Están en `rios.json`. Corre `node scripts/rios.mjs` cada mes o dos, o cuando alguien corrija el mapa.
- **Si la página habla con un sitio nuevo**, agrégalo en la etiqueta `Content-Security-Policy` de `index.html`.
- **La zona permitida** para reportar está en dos archivos: `ZONA` en `js/config.js`, y la tabla `reportes` y la función `linea_valida` en `supabase.sql`. Deben coincidir.
- **Los tres consejos para pescadores** están en `js/niveles.js` y en `landing.html`.

## Créditos

Pronóstico de [Open-Meteo](https://open-meteo.com). Mapa y ríos de los colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright). Temperatura normal del mar: NOAA OISST v2.1, promedio 1991-2020. Letra [Figtree](https://github.com/erikdkennedy/figtree), con licencia OFL.
