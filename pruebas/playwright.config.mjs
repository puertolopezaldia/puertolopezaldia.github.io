import { defineConfig } from "@playwright/test";

// Cada prueba corre dos veces: en un celular (390×844) y en una computadora (1280×900)
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.mjs",
  outputDir: "resultados",
  timeout: 30000,
  expect: { timeout: 7000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 5,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:4173/PuertoLopez/",
    locale: "es-EC",
    timezoneId: "America/Guayaquil",
    serviceWorkers: "block"          // la prueba de "sin conexión" lo activa aparte
  },
  projects: [
    { name: "celular", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    // La computadora pide "menos movimiento": así cada prueba pasa una vez con animaciones y otra sin ellas
    { name: "escritorio", use: { viewport: { width: 1280, height: 900 }, contextOptions: { reducedMotion: "reduce" } } }
  ],
  webServer: { command: "node servidor.mjs", url: "http://localhost:4173/PuertoLopez/", reuseExistingServer: true }
});
