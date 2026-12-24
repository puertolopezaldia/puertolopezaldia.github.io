// Se carga antes que scripts/alertas.mjs (con "node --import") y desvía hacia la prueba
// todo lo que el script pide por internet. El script es el de verdad, sin ningún cambio.
import http from "node:http";
import https from "node:https";

const PRUEBA = process.env.PRUEBA_DIRECCION;

// Lo que en la vida real se escribe en js/config.js
const cambios = JSON.parse(process.env.PRUEBA_CONFIG || "{}");
let config;
globalThis.window = { get CONFIG() { return config; }, set CONFIG(v) { config = { ...v, ...cambios }; } };

// Open-Meteo, Supabase y Telegram se piden con fetch
const fetchDeVerdad = globalThis.fetch;
globalThis.fetch = (url, opciones = {}) => fetchDeVerdad(PRUEBA, { ...opciones, headers: { ...opciones.headers, "x-destino": String(url) } });
// La librería web-push usa https.request
https.request = (o, alResponder) => http.request(PRUEBA, { method: o.method, timeout: o.timeout, headers: { ...o.headers, "x-destino": "https://" + o.hostname + o.path } }, alResponder);

// Las pausas entre un intento y otro pasan cien veces más rápido
const reloj = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...resto) => reloj(f, ms >= 1000 ? ms / 100 : ms, ...resto);
