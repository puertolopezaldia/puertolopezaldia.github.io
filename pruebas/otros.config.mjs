// Las mismas pruebas en los otros dos motores: WebKit, el de todos los navegadores de iPhone, y Firefox.
//   npm run otros
// No entran la fase C (sin conexión) ni la E (alertas): Playwright solo sabe simular esa parte en Chromium.
import base from "./playwright.config.mjs";

const celular = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 };
export default {
  ...base,
  testMatch: /(fase-[abdfg]|escena|canales|aguante)\.spec\.mjs/,
  projects: [
    { name: "iphone", use: { ...celular, browserName: "webkit", isMobile: true } },
    { name: "firefox", use: { ...celular, browserName: "firefox" } }
  ]
};
