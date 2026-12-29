/*
  REGLA DE NIVELES: Normal, Precaución y Peligro

  Un solo lugar para la regla. La usan:
    - la página (js/app.js), que la carga con <script>
    - el script de alertas (scripts/alertas.mjs), que la carga con import()
  Por eso lo que ves en la página y lo que avisa el celular siempre coincide.

  No uses "export" en este archivo: Node lo lee como CommonJS y fallaría.

  Los umbrales se cambian en datos.json, no aquí. Los de aquí son el respaldo
  por si datos.json no se puede leer.
*/
globalThis.Niveles = (function () {
  "use strict";

  const UMBRALES = {
    lluvia24h_precaucion: 20,   // milímetros en 24 horas
    lluvia24h_peligro: 50,
    ola_precaucion: 2.0,        // metros
    ola_peligro: 2.5
  };

  const NOMBRE = { 1: "Normal", 2: "Precaución", 3: "Peligro" };

  // Un consejo para los pescadores en cada nivel. Sale en la página y en las alertas.
  const CONSEJO_MAR = {
    1: "Sin oleaje fuerte previsto. Revisa el aviso del INOCAR antes de salir.",
    2: "Sal solo si es necesario, con chaleco y radio, y avisa a tu familia.",
    3: "Mejor no salgas. Asegura bien tu embarcación.",
    0: "No hay datos de este día. Consulta el aviso del INOCAR."
  };

  // Con menos horas que estas no alcanza para decir que un día está "Normal".
  const MINIMO_DE_HORAS = 12;

  const esNumero = (v) => typeof v === "number" && Number.isFinite(v);

  // Redondea igual que como se muestra en pantalla. Así nunca se lee
  // "2,5 m, Precaución" cuando el peligro empieza justo en 2,5 m.
  const redondearOla = (v) => Math.round(v * 10) / 10;
  const redondearLluvia = (v) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);

  // Un error de escritura en datos.json nunca debe apagar las alertas. Cada pareja de
  // umbrales vale solo si son números, están en orden y no pasan de este tope (así se nota
  // un 25 escrito en lugar de 2.5). Si no, se usa la de respaldo.
  const TOPE = { lluvia24h: 300, ola: 6 };
  function completar(umbrales) {
    const u = {}, dados = umbrales || {};
    for (const tema of Object.keys(TOPE)) {
      const p = tema + "_precaucion", q = tema + "_peligro";
      const vale = esNumero(dados[p]) && esNumero(dados[q]) && dados[p] > 0 && dados[p] < dados[q] && dados[q] <= TOPE[tema];
      u[p] = (vale ? dados : UMBRALES)[p];
      u[q] = (vale ? dados : UMBRALES)[q];
    }
    return u;
  }
  const umbralesMalos = (umbrales) => Object.entries(completar(umbrales)).some(([clave, valor]) => !umbrales || umbrales[clave] !== valor);

  // Devuelve 1, 2 o 3. Devuelve 0 cuando no hay dato: nunca se dice
  // "Normal" si en realidad no sabemos.
  function nivel(valor, precaucion, peligro) {
    if (!esNumero(valor)) return 0;
    if (valor >= peligro) return 3;
    if (valor >= precaucion) return 2;
    return 1;
  }

  // Posición de la hora actual en la lista de horas de Open-Meteo.
  // Las horas llegan sin zona ("2026-12-24T07:00"), por eso se comparan
  // como texto con otra hora escrita igual. Devuelve -1 si no la encuentra.
  function indiceAhora(horas, ahora) {
    let i = -1;
    (horas || []).forEach((hora, n) => { if (hora <= ahora) i = n; });
    return i;
  }

  // Los números válidos entre dos posiciones, incluidas las dos.
  function tramo(lista, desde, hasta) {
    return (lista || []).slice(Math.max(0, desde), Math.max(0, hasta + 1)).filter(esNumero);
  }

  // Lluvia de las 24 horas que terminan en la posición i.
  // Cada dato de Open-Meteo es lo que llovió durante la hora anterior.
  function lluvia24h(precipitacion, i) {
    const horas = tramo(precipitacion, i - 23, i);
    if (horas.length < MINIMO_DE_HORAS) return null;
    return redondearLluvia(horas.reduce((suma, v) => suma + v, 0));
  }

  function urlClima(punto) {
    return "https://api.open-meteo.com/v1/forecast" +
      "?latitude=" + punto.lat + "&longitude=" + punto.lon +
      "&current=temperature_2m,weather_code,cloud_cover,shortwave_radiation" +
      "&hourly=precipitation" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max" +
      "&timezone=America%2FGuayaquil&past_days=1&forecast_days=4";
  }

  function urlMar(punto) {
    return "https://marine-api.open-meteo.com/v1/marine" +
      "?latitude=" + punto.lat + "&longitude=" + punto.lon +
      "&current=wave_height,wave_direction,wave_period" +
      "&hourly=wave_height" +
      "&timezone=America%2FGuayaquil&forecast_days=4";
  }

  // Temperatura del mar y marea: van aparte porque son opcionales. Si faltan, lo demás sigue igual.
  function urlMarExtra(punto) {
    return "https://marine-api.open-meteo.com/v1/marine" +
      "?latitude=" + punto.lat + "&longitude=" + punto.lon +
      "&hourly=sea_level_height_msl,sea_surface_temperature&timezone=America%2FGuayaquil&forecast_days=4";
  }

  // "ahora" es opcional: si no se da, se usa la hora que trae Open-Meteo.
  // La página la pasa cuando muestra datos guardados de hace unas horas.
  function horaDe(datos, ahora) {
    return ahora || (datos && datos.current && datos.current.time) || "";
  }

  // Lluvia de las últimas 24 h y de las próximas 24 h. Manda la mayor.
  function lluvia(datosClima, umbrales, ahora) {
    const u = completar(umbrales);
    const h = (datosClima && datosClima.hourly) || {};
    const i = indiceAhora(h.time, horaDe(datosClima, ahora));
    const pasada = i < 0 ? null : lluvia24h(h.precipitation, i);
    const proxima = i < 0 ? null : lluvia24h(h.precipitation, i + 24);
    const a = nivel(pasada, u.lluvia24h_precaucion, u.lluvia24h_peligro);
    const b = nivel(proxima, u.lluvia24h_precaucion, u.lluvia24h_peligro);
    const mayor = Math.max(a, b);
    // Si falta una de las dos y la otra es normal, no sabemos: se devuelve 0.
    const incompleto = (a === 0 || b === 0) && mayor < 2;
    return { pasada, proxima, nivel: incompleto ? 0 : mayor };
  }

  // La ola más alta entre ahora y dentro de 24 horas.
  function mar(datosMar, umbrales, ahora) {
    const u = completar(umbrales);
    const h = (datosMar && datosMar.hourly) || {};
    const i = indiceAhora(h.time, horaDe(datosMar, ahora));
    const olas = i < 0 ? [] : tramo(h.wave_height, i, i + 24);
    const maxOla = olas.length < MINIMO_DE_HORAS ? null : redondearOla(Math.max(...olas));
    return { maxOla, nivel: nivel(maxOla, u.ola_precaucion, u.ola_peligro) };
  }

  return {
    UMBRALES, NOMBRE, nivel, indiceAhora, urlClima, urlMar, urlMarExtra, lluvia, mar,
    // Además de la regla, lo que usan los gráficos y las alertas
    CONSEJO_MAR, completar, umbralesMalos, lluvia24h, redondearOla, redondearLluvia
  };
})();
