/*
  CONFIGURACIÓN DE "PUERTO LÓPEZ AL DÍA"

  Este es el único archivo de código que necesitas editar para poner en marcha
  la página. El README explica de dónde sale cada dato, paso a paso.

  OJO: todo lo que está aquí es PÚBLICO. Cualquiera lo puede ver.
  Nunca pegues aquí:
    - la clave secreta de Supabase (empieza con sb_secret_ o dice service_role)
    - la clave PRIVADA de las notificaciones (VAPID)
    - el token de Telegram
  Esas tres van solo en GitHub, en la sección "Secrets".
*/
window.CONFIG = {

  // ---------- Supabase (reportes, votos, negocios y modo emergencia) ----------
  // Si los dejas vacíos, la página funciona en modo de demostración.
  SUPABASE_URL: "https://virrnvpjgkizpqnfmitb.supabase.co",
  SUPABASE_CLAVE: "sb_publishable_EBHecjjm-E4IMP3AqeoFPw_37nLkjyB",   // Es pública: empieza con sb_publishable_

  // ---------- Alertas (opcional) ----------
  VAPID_PUBLICA: "BATn28k0Oq8M1aumY0dwrsVgWuS0K5_pbylDj3hAQTZQ1b3d8oTobZdfcukeKh9SMM7Uj3KbolYfBOJA1-VksYM",     // Clave PÚBLICA de las notificaciones. Se crea en scripts/claves.html
  TELEGRAM_CANAL: "",    // Ejemplo: "https://t.me/nombre_del_canal"

  // ---------- El lugar ----------
  CENTRO: { lat: -1.5597, lon: -80.8114 },     // Centro del mapa y punto del clima
  ZOOM: 13,                    // al empezar se ve toda la zona
  ZOOM_CALLES: 15,             // y al aparecer en la pantalla se acerca, para que se vean las calles
  PUNTO_MAR: { lat: -1.555, lon: -80.86 },     // Punto en el agua, frente al puerto
  ZONA: { sur: -1.75, oeste: -80.92, norte: -1.38, este: -80.62 },  // Solo se aceptan reportes aquí dentro

  // ---------- Temperatura normal del mar ----------
  // Promedio de cada mes (enero a diciembre) entre 1991 y 2020, en grados.
  // Fuente: NOAA OISST v2.1, el punto de mar más cercano (-1.625, -80.875).
  MAR_NORMAL: [25.34, 26.05, 26.06, 25.58, 25.45, 24.43, 23.65, 23.12, 23.26, 23.63, 23.56, 24.38],
  // Desde cuántos grados por encima de lo normal se avisa "señal de El Niño".
  MAR_CALIENTE_DESDE: 1
};
