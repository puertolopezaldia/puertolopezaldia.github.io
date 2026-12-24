/*
  LA ESCENA DE LA PORTADA: la bahía de Puerto López, viva

  Dibuja el mar visto desde el malecón, mirando al oeste. No es un video ni una
  foto: lo pinta la tarjeta gráfica del celular con los datos de verdad.
    - Las olas tienen la altura y el ritmo que da Open-Meteo.
    - El cielo cambia con la hora de Ecuador: de noche hay estrellas y la luna
      sale con su forma real; al atardecer el sol baja al mar.
    - Si el clima dice nublado o lluvia, hay nubes o llueve.

  Índice:
   1. El programa que pinta (GLSL, el idioma de las tarjetas gráficas)
   2. Colores del cielo según la altura del sol
   3. Dónde están el sol y la luna
   4. Las olas, para que los botes se muevan con ellas
   5. Arranque, pausas y ahorro de batería

  Es solo un adorno. Antes de empezar se mide qué tan rápido pinta el celular: si
  le cuesta, se dibuja con menos detalle, y si no puede, queda el mar sencillo de
  css/estilos.css, que casi no gasta. Se detiene sola cuando no se ve y cuando la
  persona pidió menos movimiento.
*/
window.Escena = (function () {
  "use strict";

  /* ========== 1. EL PROGRAMA QUE PINTA ========== */

  const VERTICES = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

  const PINTURA = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  uniform vec2 R;                      // tamaño del dibujo
  uniform float T, HZ, OR, FO;         // tiempo, horizonte, orilla y zoom
  uniform vec4 OLA;                    // altura, ritmo, dirección y bravura
  uniform vec3 C0, C1, C2, CM, CS, CL, AR; // cielo (arriba, medio, horizonte), mar, mar claro, luz y arena
  uniform vec4 AS;                     // el sol o la luna: x, y, tamaño y brillo
  uniform vec4 CI;                     // nubes, lluvia, estrellas y relámpago
  uniform vec2 TX;                     // hasta dónde llegan las letras: a la derecha y hacia abajo
  uniform float FASE;                  // 0 = es el sol; si no, cuánto de la luna está iluminado
  const float CAM = 4.2;               // ojos de quien mira, en metros sobre el agua

  float azar(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float ruido(vec2 p){
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(azar(i), azar(i + vec2(1., 0.)), f.x), mix(azar(i + vec2(0., 1.)), azar(i + vec2(1., 1.)), f.x), f.y);
  }
  float nube(vec2 p){
    float s = 0., a = .5;
    for (int i = 0; i < 4; i++) { s += a * ruido(p); p = p * 2.07 + vec2(7.3, 1.9); a *= .5; }
    return s;
  }

  // Altura del agua en un punto (x a los lados, y hacia el horizonte), en metros
  float agua(vec2 q){
    float curva = .9 * sin(q.x * .045 + 1.3) + .5 * sin(q.x * .021 - T * .05);
    float s = .5 + .5 * sin(q.y * .235 + q.x * OLA.z * .10 + curva + T * OLA.y);
    float h = OLA.x * (s * s * s * .85 + .15 * s - .30);
    float cerca = 1. / (1. + q.y * q.y * .0002);
    h += OLA.x * .17 * cerca * sin(q.y * .52 - q.x * .19 + T * OLA.y * 1.9 + curva * 1.7);
    h += OLA.x * .10 * cerca * sin(q.y * .83 + q.x * .47 + T * 1.35);
    return h;
  }
  // Rizos pequeños: solo cambian el brillo
  float rizos(vec2 q){
    float h = .060 * sin(q.y * 1.9 + q.x * .9 + T * 1.9) + .040 * sin(q.y * 2.7 - q.x * 1.7 + T * 2.3);
    h += .15 * ruido(q * vec2(.9, 1.5) + vec2(T * .25, T * .55));
    h += .075 * ruido(q * vec2(2.3, 3.7) + vec2(-T * .50, T * .90));
    h += .034 * ruido(q * vec2(5.7, 8.3) + vec2(T * .80, T * 1.3));
    return h * (.60 + OLA.w * .8);
  }

  vec3 cielo(float e){
    vec3 c = mix(C1, C2, exp(-e * 11.));
    return mix(c, C0, smoothstep(.10, .48, e));
  }
  float halo(vec2 p, vec2 l, float k){ vec2 d = p - l; return 1. / (1. + dot(d, d) * k); }

  // La punta que cierra la bahía por el sur, a la izquierda. Da la altura de los cerros de lejos
  // (x), de los de cerca (y) y del islote de la punta (z) en esa columna de la pantalla.
  vec3 cerros(float x){
    float u = (x + .5 * R.x / R.y) / max(.33, .34 * R.x / R.y);
    float a = .100 * smoothstep(1.04, .02, u) * (.62 + .72 * nube(vec2(u * 3.4 + 5.2, 1.5)));
    float b = .064 * smoothstep(.74, .0, u) * (.60 + .78 * nube(vec2(u * 4.6 + 11.7, 4.5)));
    float i = (u - 1.13) / .034;
    return vec3(a, b, .0125 * sqrt(max(0., 1. - i * i)) * (.8 + .4 * ruido(vec2(u * 90., 2.))));
  }
  vec3 colorCerro(float k){ return mix(mix(C2, CM, .56), mix(C1, CM, .90) * .74, k); }

  void main(){
    vec2 p = (gl_FragCoord.xy - vec2(.5 * R.x, HZ * R.y)) / R.y;
    vec3 col;

    if (p.y > 0.) {
      /* ----- cielo ----- */
      col = cielo(p.y * 1.25);
      if (CI.z > .01) {
        vec2 g = p * 62., c = floor(g); float a = azar(c);
        vec2 o = vec2(azar(c + 3.1), azar(c + 7.7)) * .7 + .15;
        float b = smoothstep(.11, .0, length(fract(g) - o)) * step(.80, a);
        b *= (.35 + .65 * azar(c + 1.7)) * (.72 + .28 * sin(T * (1. + a * 2.) + a * 40.));
        float via = nube(p * vec2(3.2, 5.) + vec2(p.y * 4., 9.));
        col += vec3(.85, .93, 1.) * b * CI.z * smoothstep(.015, .16, p.y) * (1. - CI.x * .85);
        col += vec3(.10, .14, .20) * smoothstep(.45, .85, via) * CI.z * (1. - CI.x) * .6 * smoothstep(.05, .3, p.y);
      }
      // sol o luna, con su halo
      float d = length(p - AS.xy), borde = 1.5 / R.y;
      col += CL * AS.w * (halo(p, AS.xy, 34.) * .26 + halo(p, AS.xy, 330.) * .40) * (AS.z > 0. ? 1. : .5);
      if (AS.z > 0.) {
        float disco = smoothstep(AS.z + borde, AS.z - borde, d) * (1. - smoothstep(.55, .85, CI.x));
        if (FASE != 0.) {
          // En la línea ecuatorial la luna se ilumina de abajo o de arriba, no de lado
          vec2 m = (p - AS.xy) / AS.z;
          float ancho = sqrt(max(.0004, 1. - m.x * m.x));
          float luz = smoothstep(-.12, .12, abs(FASE) * 2. - 1. - sign(FASE) * m.y / ancho);
          float manchas = smoothstep(.34, .60, nube(m * 1.55 + 4.));
          vec3 cara = mix(vec3(.66, .73, .78), vec3(1., .985, .94), manchas) * (1. - .16 * dot(m, m));
          col = mix(col, mix(col * 1.06 + .015, cara, luz), disco);
        }
      }
      // nubes: más juntas cuanto más cerca del horizonte
      vec2 q = vec2(p.x * 1.15, 1.) / (p.y + .13) * vec2(.95, .55) + vec2(T * .012, T * .004);
      float n = nube(q), sombra = nube(q + vec2(.10, .16));
      float tapa = smoothstep(.60 - CI.x * .42, .86 - CI.x * .30, n);
      vec3 claro = mix(C2, CL, .20 + .30 * AS.w) + CL * AS.w * halo(p, AS.xy, 12.) * .25;
      vec3 cn = mix(claro, mix(C0, C1, .62), clamp((sombra - .30) * 2.0 + CI.x * .26, 0., 1.));
      col = mix(col, cn, tapa * (.42 + .52 * CI.x) * smoothstep(.0, .07, p.y) * mix(1., .55, smoothstep(.15, .42, p.y)));
      // el sol se ve a través de las nubes delgadas
      if (FASE == 0. && AS.z > 0.) col = mix(col, vec3(1.22, 1.10, .90), smoothstep(AS.z + borde, AS.z - borde, d) * (1. - tapa * .6) * (1. - smoothstep(.45, .8, CI.x)));
      col += CI.w * vec3(.50, .58, .72) * (.35 + n);

      // cerros: los de lejos se pierden en la bruma
      if (p.y < .15) {
        vec3 ce = cerros(p.x); float filo = 1.2 / R.y, monte = nube(p * vec2(46., 80.));
        vec3 lejanos = mix(colorCerro(0.), C2, .30 * smoothstep(.045, 0., p.y)) * (.93 + .14 * monte);
        vec3 cercanos = mix(colorCerro(1.), colorCerro(0.), .34 * smoothstep(.030, 0., p.y)) * (.84 + .32 * monte);
        col = mix(col, lejanos, smoothstep(filo, -filo, p.y - ce.x));
        col = mix(col, cercanos, smoothstep(filo, -filo, p.y - max(ce.y, ce.z)));
      }
    } else {
      /* ----- mar ----- */
      vec3 v = normalize(vec3(p.x, p.y, FO));
      vec2 dir = vec2(p.x, FO);
      float ab = max(-p.y, .0006), alto = OLA.x * .82 + .02;
      float a = max(.5, CAM - alto) / ab, b = (CAM + alto * .55) / ab, paso = (b - a) / 10., t = a;
      float antes = CAM - a * ab - agua(dir * a);
      for (int i = 0; i < 10; i++) {
        float dif = CAM - (t + paso) * ab - agua(dir * (t + paso));
        if (dif < 0.) {
          // cruzó la ola en este tramo: se afina el punto
          float t1 = t + paso;
          for (int j = 0; j < 3; j++) {
            float tm = t + (t1 - t) * clamp(antes / (antes - dif), .05, .95), dm = CAM - tm * ab - agua(dir * tm);
            if (dm < 0.) { t1 = tm; dif = dm; } else { t = tm; antes = dm; }
          }
          t += (t1 - t) * antes / (antes - dif + 1e-5);
          break;
        }
        antes = dif; t += paso;
      }
      vec2 q = dir * t; float lejos = q.y;
      float h = agua(q), fino = 1. / (1. + lejos * lejos * .0012), e = .07 + lejos * .012;
      float r0 = rizos(q) * fino;
      vec2 pend = vec2(agua(q + vec2(e, 0.)) - h + rizos(q + vec2(e, 0.)) * fino - r0, agua(q + vec2(0., e)) - h + rizos(q + vec2(0., e)) * fino - r0) / e;
      pend /= 1. + lejos * lejos * .00006;
      vec3 n = normalize(vec3(-pend.x, 1., -pend.y));
      float fr = .025 + .975 * pow(1. - clamp(dot(-v, n), 0., 1.), 5.);
      vec3 rf = reflect(v, n); rf.y = abs(rf.y);
      float cresta = clamp(h / (OLA.x + .02) + .30, 0., 1.);

      vec3 refl = mix(cielo(rf.y * .80), mix(C1, C2, .5), CI.x * .35);
      // el camino de luz del sol o de la luna sobre el agua
      float dx = p.x - AS.x * (1. + ab * .15) + pend.x * .15;
      float camino = exp(-dx * dx / (.0014 + ab * .024)) * AS.w;
      refl += CL * camino * .10;

      vec3 fondo = mix(CM, CS, clamp(cresta * cresta * .75 + .20 * smoothstep(60., 6., lejos), 0., 1.));
      fondo += CL * AS.w * .05 * cresta;
      col = mix(fondo, refl, clamp(fr * 1.05, 0., 1.));
      float chispa = ruido(q * vec2(2.4, 1.3) + T * vec2(.7, 1.3)) * .55 + ruido(q * vec2(6., 3.) - T * vec2(.9, .6)) * .45 + n.z * .25;
      col += CL * camino * smoothstep(.56, .80, chispa) * (.85 + fr);
      // espuma en las crestas cuando el mar está bravo
      float trama = nube(q * vec2(1.3, .9) + vec2(0., T * .30));
      float espuma = smoothstep(1.02 - OLA.w * .34, 1.24 - OLA.w * .24, cresta + trama * .60 - .20) * smoothstep(170., 20., lejos);
      vec3 blanco = mix(mix(C2, vec3(1.), .60), CL, .12) * mix(1., .62, CI.z) * mix(1., .80, CI.x);
      col = mix(col, blanco, espuma * .82);
      // bruma y brillo en el horizonte
      col = mix(col, mix(C2, C1, .10), smoothstep(.026, 0., ab) * .72);
      col += CL * AS.w * exp(-dx * dx * 42.) * smoothstep(.05, 0., ab) * .26;
      // los cerros se reflejan, borrosos, en el agua que tienen delante
      if (ab < .11) {
        vec3 ce = cerros(p.x + pend.x * .03);
        float reflejo = max(ce.x, ce.z);
        col = mix(col, colorCerro(.55), smoothstep(reflejo * .95, reflejo * .15, ab) * step(.001, reflejo) * .50);
      }

      /* ----- orilla: la espuma sube y baja al ritmo de las olas ----- */
      float ola1 = .5 + .5 * sin(T * OLA.y + p.x * 1.7), sube = pow(ola1, 1.6);
      float dibujo = (ruido(vec2(p.x * 7. + 3., T * .09)) - .5) * .040 + (ruido(vec2(p.x * 23., T * .16 + 8.)) - .5) * .014 + .018 * sin(p.x * 4.2 + 1.);
      float linea = OR + dibujo + sube * (.018 + OLA.x * .012);
      float s = ab - linea;                         // más de 0: ya es arena
      float cerca = smoothstep(-.115, 0., s);
      float celdas = nube(vec2(p.x, ab * 1.9) * 34. + vec2(sin(T * .2) * .4, sube * 1.4));
      float red = smoothstep(.09, .0, abs(celdas - .47)) * .85 + smoothstep(.56, .74, celdas) * .55;
      col = mix(col, mix(col, CS * 1.05 + CL * .03, .62), cerca * .8);
      col = mix(col, blanco, clamp(red * cerca * cerca * .72, 0., 1.));
      if (s > -.004) {
        float seca = smoothstep(.0, .075, s - .010 * sin(p.x * 9.));
        float grano = (azar(floor(gl_FragCoord.xy * .5)) - .5) * .022;
        vec3 mojada = mix(AR * .56, cielo(.18 + s * 2.2), .34 * (1. - seca));
        vec3 arena = mix(mojada, AR, seca) * (1. + grano) - .012 * ruido(vec2(p.x * 26., ab * 60.));
        col = mix(col, arena, smoothstep(-.004, .002, s));
      }
      float labio = smoothstep(.013, .0, abs(s + .004)) * (.72 + .5 * ruido(vec2(p.x * 60., T * .6)));
      col = mix(col, blanco * 1.04, clamp(labio, 0., 1.));
      col += CI.w * vec3(.24, .29, .36);
    }

    /* ----- lluvia ----- */
    if (CI.y > .01) {
      float ll = 0.;
      for (int i = 0; i < 3; i++) {
        float k = float(i), z = 1. + k * .75;
        vec2 u = vec2(p.x + p.y * .10, p.y) * vec2(34., 2.6) * z + vec2(k * 7.1, T * (5.2 + k * 1.1));
        u.y += azar(vec2(floor(u.x), k)) * 9.;
        float a = azar(floor(u) + k);
        ll += step(1. - CI.y * .55, a) * smoothstep(.10, .0, abs(fract(u.x) - .5)) * smoothstep(0., .35, fract(u.y)) * smoothstep(1., .55, fract(u.y)) / z;
      }
      col = mix(col, mix(C2, vec3(.85), .35), clamp(ll * .26, 0., .5));
      col = mix(col, mix(C1, C2, .6), CI.y * .13);
    }
    // lo muy brillante se suaviza, para que el sol no quede como una mancha plana
    vec3 fuerte = max(col - .78, 0.);
    col = min(col, .78) + fuerte / (1. + fuerte * 3.2);
    // detrás de las letras nada brilla demasiado, para que siempre se puedan leer
    float brillo = dot(col, vec3(.2126, .7152, .0722));
    float velo = smoothstep(TX.x + .12, TX.x, p.x) * smoothstep(TX.y - .05, TX.y, p.y);
    if (FASE != 0.) velo *= smoothstep(AS.z, AS.z * 2.4, length(p - AS.xy));   // a la luna no se la apaga
    if (brillo > .28) col *= mix(1., (.28 + .115 * (1. - exp((.28 - brillo) / .115))) / brillo, velo);
    // el grano evita que se vean franjas en los degradados
    col += (azar(gl_FragCoord.xy * .37 + fract(T)) - .5) * .012;
    gl_FragColor = vec4(col, 1.);
  }`;

  /* ========== 2. COLORES DEL CIELO ========== */

  // Cada fila: altura del sol en grados y los colores a esa altura.
  // Arriba, medio, horizonte, mar, mar claro, luz, arena y estrellas (0 a 1).
  // El color de arriba es siempre oscuro, porque ahí va el título en letras blancas.
  const HORAS = [
    [-90, "#04141f", "#0a2b40", "#1f5067", "#041923", "#0f4556", "#dfe9e6", "#3d3a35", 1],
    [-16, "#05182a", "#0d3049", "#2c5c70", "#051d29", "#114b5f", "#e4e6da", "#433e38", 1],
    [-8, "#0a2240", "#2b3a62", "#b0664f", "#0a2537", "#1c5264", "#ff9a5c", "#5a4a40", .55],
    [-2, "#10305a", "#584f78", "#f08a52", "#0d2d42", "#29606d", "#ffa257", "#7a6250", .12],
    [3, "#0f3c62", "#5a6384", "#ffae62", "#0d3a50", "#2f7480", "#ffb968", "#a58865", 0],
    [10, "#0b4668", "#2f6f8e", "#f6cf95", "#0a4660", "#338893", "#ffdc9a", "#cdb083", 0],
    [28, "#0b4a68", "#15688a", "#bfe4e4", "#0a506b", "#3aa3a8", "#fff3d2", "#e2c796", 0],
    [90, "#0b4f6c", "#14698a", "#d3ecea", "#0a5672", "#45b0b0", "#fff8e4", "#ecd3a3", 0]
  ];
  // Con tormenta o mucha nube todo se vuelve más gris
  const GRIS = ["#143641", "#355561", "#8fa2a6", "#123c49", "#34686d", "#dfe6e4", "#a3947a"];

  const aRGB = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const entre = (a, b, k) => a + (b - a) * k;
  const mezclar = (a, b, k) => a.map((v, i) => entre(v, b[i], k));
  const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
  const TABLA = HORAS.map((f) => [f[0], ...f.slice(1, 8).map(aRGB), f[8]]);
  const GRISES = GRIS.map(aRGB);

  function colores(alturaSol, nubes) {
    let i = 0;
    while (i < TABLA.length - 2 && alturaSol > TABLA[i + 1][0]) i++;
    const a = TABLA[i], b = TABLA[i + 1], k = limitar((alturaSol - a[0]) / (b[0] - a[0]), 0, 1);
    const luz = limitar((alturaSol + 8) / 18, .52, 1);      // de noche, el gris también es oscuro
    const gris = limitar((nubes - .45) * 1.35, 0, .82);
    const lista = [1, 2, 3, 4, 5, 6, 7].map((n) => mezclar(mezclar(a[n], b[n], k), GRISES[n - 1].map((v) => v * luz), gris));
    return { lista, estrellas: entre(a[8], b[8], k) };
  }

  /* ========== 3. DÓNDE ESTÁN EL SOL Y LA LUNA ========== */

  const RAD = Math.PI / 180;
  const sen = (g) => Math.sin(g * RAD), cos = (g) => Math.cos(g * RAD);

  // Altura y dirección en el cielo de Puerto López. Cálculo corto: se equivoca un
  // par de grados en el sol y algo más en la luna, suficiente para un dibujo.
  function enElCielo(longitudEcliptica, latitudEcliptica, dias) {
    const e = 23.44, l = longitudEcliptica, b = latitudEcliptica;
    const ra = Math.atan2(sen(l) * cos(e) - Math.tan(b * RAD) * sen(e), cos(l)) / RAD;
    const dec = Math.asin(sen(b) * cos(e) + cos(b) * sen(e) * sen(l)) / RAD;
    const sideral = 280.46062 + 360.98564737 * dias - 80.81;
    const h = sideral - ra, lat = -1.56;
    const altura = Math.asin(sen(lat) * sen(dec) + cos(lat) * cos(dec) * cos(h)) / RAD;
    const rumbo = Math.atan2(-sen(h), Math.tan(dec * RAD) * cos(lat) - sen(lat) * cos(h)) / RAD;
    return { altura, rumbo: (rumbo + 360) % 360 };
  }
  function astros(ms) {
    const d = ms / 86400000 - 10957.5;                       // días desde el 1 de enero de 2000
    const m = 357.529 + .98560028 * d;
    const ls = 280.459 + .98564736 * d + 1.915 * sen(m) + .02 * sen(2 * m);
    const ml = 134.963 + 13.064993 * d;
    const ll = 218.316 + 13.176396 * d + 6.289 * sen(ml), bl = 5.128 * sen(93.272 + 13.22935 * d);
    const edad = (((ll - ls) % 360) + 360) % 360;            // 0 = luna nueva, 180 = luna llena
    return {
      sol: enElCielo(ls, 0, d), luna: enElCielo(ll, bl, d),
      iluminada: (1 - cos(edad)) / 2, creciente: edad < 180
    };
  }

  /* ========== 4. LAS OLAS PARA LOS BOTES ========== */

  const seno = Math.sin;
  function alturaAgua(x, y, t, ola) {
    const curva = .9 * seno(x * .045 + 1.3) + .5 * seno(x * .021 - t * .05);
    const s = .5 + .5 * seno(y * .235 + x * ola[2] * .10 + curva + t * ola[1]);
    const cerca = 1 / (1 + y * y * .0002);
    return ola[0] * (s * s * s * .85 + .15 * s - .30) +
      ola[0] * .17 * cerca * seno(y * .52 - x * .19 + t * ola[1] * 1.9 + curva * 1.7) +
      ola[0] * .10 * cerca * seno(y * .83 + x * .47 + t * 1.35);
  }

  /* ========== 5. ARRANQUE, PAUSAS Y AHORRO ========== */

  const CAMARA = 4.2;
  const TOPE_DE_PUNTOS = matchMedia("(pointer: coarse)").matches ? 460000 : 950000;
  const MIRA = 252;                    // hacia dónde se mira: al oeste, un poco hacia el sur
  let gl = null, lienzo = null, marco = null, lugar = {}, botes = [];
  let pedido = 0, visible = true, quieto = false, sencillo = false, probado = false, intentos = 0, probarDesde = 0, ultimo = 0, reloj = 0;
  let medidas = [], medirDesde = 0, detalle = 1, tam = [0, 0], modo = null;
  // Lo que se quiere mostrar y lo que se está mostrando: se pasa de uno a otro poco a poco
  let meta = null, actual = null;

  const esperar = (ms) => new Promise((listo) => setTimeout(listo, ms));

  // Preparar el programa puede tardar en un celular sencillo. Se le encarga a la tarjeta
  // gráfica y se pregunta de rato en rato si ya terminó, para no trabar la página.
  async function preparar() {
    // Si no hay tarjeta gráfica y todo lo haría el procesador, es mejor no dibujar
    const nuevo = lienzo.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
    if (!nuevo) return;
    const programa = nuevo.createProgram(), partes = [[nuevo.VERTEX_SHADER, VERTICES], [nuevo.FRAGMENT_SHADER, PINTURA]].map(([tipo, texto]) => {
      const s = nuevo.createShader(tipo);
      nuevo.shaderSource(s, texto);
      nuevo.compileShader(s);
      nuevo.attachShader(programa, s);
      return s;
    });
    nuevo.linkProgram(programa);
    const aparte = nuevo.getExtension("KHR_parallel_shader_compile");
    nuevo.flush();
    await esperar(300);
    if (aparte) while (!nuevo.isContextLost() && !nuevo.getProgramParameter(programa, aparte.COMPLETION_STATUS_KHR)) await esperar(40);
    // Firefox y Safari no saben avisar, y si se les pregunta antes de tiempo se traban hasta terminar.
    // Se les deja el encargo y se vuelve después: mientras tanto se ve el mar sencillo.
    else await esperar(2600);
    if (!nuevo.getProgramParameter(programa, nuevo.LINK_STATUS)) throw new Error(partes.map((s) => nuevo.getShaderInfoLog(s)).join(" ") || "no se pudo armar el programa");
    gl = nuevo;
    gl.useProgram(programa);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(programa, "a");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    lugar = {};
    for (const n of ["R", "T", "HZ", "OR", "FO", "OLA", "C0", "C1", "C2", "CM", "CS", "CL", "AR", "AS", "CI", "FASE", "TX"]) lugar[n] = gl.getUniformLocation(programa, n);
    gl.viewport(0, 0, lienzo.width, lienzo.height);
  }

  // Las medidas del dibujo salen de los estilos: --horizonte y --orilla (de 0 a 1, desde arriba)
  let horizonte = .5, orilla = .3, zoom = .75, letras = null, finLetras = [9, .1];
  function medir() {
    const caja = marco.getBoundingClientRect(), estilo = getComputedStyle(marco);
    const escala = Math.min(window.devicePixelRatio || 1, 1.5) * detalle;
    const ancho = Math.max(2, Math.round(caja.width * escala)), alto = Math.max(2, Math.round(caja.height * escala));
    // Con más puntos, un celular sencillo se calienta. Una computadora aguanta el doble.
    const freno = Math.min(1, Math.sqrt(TOPE_DE_PUNTOS * detalle / (ancho * alto)));
    if (!sencillo) {
      lienzo.width = Math.round(ancho * freno);
      lienzo.height = Math.round(alto * freno);
    }
    tam = [caja.width, caja.height];
    horizonte = 1 - (parseFloat(estilo.getPropertyValue("--horizonte")) || .5);
    orilla = horizonte - (1 - (parseFloat(estilo.getPropertyValue("--orilla")) || .8));
    zoom = Math.max(.75, (caja.width / caja.height) * .62);
    medirLetras();
    if (!gl) return;
    gl.viewport(0, 0, lienzo.width, lienzo.height);
    if (actual) pintar(reloj);                               // al cambiar de tamaño el dibujo se borra: se repone enseguida
  }

  function medirLetras() {
    if (!tam[1]) return;
    const caja = marco.getBoundingClientRect(), l = letras.getBoundingClientRect();
    finLetras = [(l.right - caja.left - caja.width / 2) / caja.height, 1 - (l.bottom - caja.top) / caja.height - horizonte];
  }

  // Convierte los datos en lo que se va a ver
  function calcularMeta(d) {
    const a = astros(d.ms), alto = a.sol.altura;
    const codigo = d.codigo;
    const nubes = codigo === null ? .22 : codigo <= 1 ? .08 : codigo === 2 ? .42 : codigo >= 95 ? 1 : codigo >= 51 ? .88 : .74;
    const lluvia = codigo === null || codigo < 51 ? 0
      : codigo >= 95 || [65, 67, 82].includes(codigo) ? 1 : [55, 63, 81].includes(codigo) ? .62 : .32;
    const pintura = colores(alto, nubes);
    // Qué tan a la izquierda o a la derecha se ve, según hacia dónde queda
    const aspecto = tam[0] / Math.max(1, tam[1]);
    const aUnLado = (astro) => limitar((((astro.rumbo - MIRA + 540) % 360) - 180) / 62, -.34, .34) * aspecto;
    let astro = [0, .6, 0, 0], fase = 0;
    const deDia = alto > -7;
    if (deDia) {
      const tarde = a.sol.rumbo > 180;
      // El sol solo se ve por la tarde: en la mañana sale por los cerros, detrás de quien mira
      const brillo = limitar((alto + 7) / 9, 0, 1) * (tarde ? 1 : .35);
      const bajo = tarde && alto < 10;
      astro = [tarde ? aUnLado(a.sol) : aspecto * .22, bajo ? alto * .0058 : .55, bajo ? .032 : 0, brillo * (1 - nubes * .72)];
    } else if (a.luna.altura > -1) {
      // Siempre a la derecha y no muy arriba, para que no quede detrás de las letras
      const x = aspecto * .30 + aUnLado(a.luna) * .16;
      const y = .036 + .080 * Math.sqrt(limitar(a.luna.altura, 0, 90) / 90);
      const luz = .25 + .75 * a.iluminada;
      astro = [x, y, .033, luz * .80 * (1 - nubes * .66) * limitar((a.luna.altura + 1) / 6, 0, 1)];
      fase = (a.creciente ? 1 : -1) * Math.max(.02, a.iluminada);
    }
    const altura = d.ola === null ? .55 : limitar(d.ola, .15, 4);
    return {
      // En el dibujo la ola va un poco más baja que la real para que no tape el horizonte
      ola: [altura * .58, 2 * Math.PI / limitar(d.periodo || 10, 5, 20), limitar(((d.direccion === null ? 250 : d.direccion) - MIRA) / 60, -1, 1), limitar((altura - .7) / 2.1, 0, 1)],
      altura, colores: pintura.lista.flat(), astro, fase,
      ambiente: [nubes, lluvia, pintura.estrellas], tormenta: codigo !== null && codigo >= 95, noche: alto < -4, alto
    };
  }

  // Con cuánta prisa se acerca lo que se ve a lo que debe verse
  function acercar(k) {
    const lista = (a, b) => a.map((v, i) => entre(v, b[i], k));
    actual.ola = [entre(actual.ola[0], meta.ola[0], k), meta.ola[1], meta.ola[2], entre(actual.ola[3], meta.ola[3], k)];
    actual.colores = lista(actual.colores, meta.colores);
    actual.ambiente = lista(actual.ambiente, meta.ambiente);
    actual.astro = [meta.astro[0], meta.astro[1], meta.astro[2], entre(actual.astro[3], meta.astro[3], k)];
    actual.fase = meta.fase;
  }

  function relampago(t) {
    if (!meta.tormenta) return 0;
    const r = t % 11;                                        // uno suave cada 11 segundos
    return r < .5 ? Math.exp(-r * 9) * .55 : 0;
  }

  function pintar(t) {
    const c = actual.colores, u = lugar;
    gl.uniform2f(u.R, lienzo.width, lienzo.height);
    gl.uniform1f(u.T, t);
    gl.uniform1f(u.HZ, horizonte);
    gl.uniform1f(u.OR, orilla);
    gl.uniform1f(u.FO, zoom);
    gl.uniform4f(u.OLA, ...actual.ola);
    ["C0", "C1", "C2", "CM", "CS", "CL", "AR"].forEach((n, i) => gl.uniform3f(u[n], c[i * 3], c[i * 3 + 1], c[i * 3 + 2]));
    gl.uniform4f(u.AS, ...actual.astro);
    gl.uniform4f(u.CI, ...actual.ambiente, relampago(t));
    gl.uniform1f(u.FASE, actual.fase);
    gl.uniform2f(u.TX, ...finLetras);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Cada bote está en un punto del mar. Sube, baja y se inclina con el agua que tiene debajo.
  function moverBotes(t) {
    const [ancho, alto] = tam;
    for (const b of botes) {
      const lejos = b.lejos, x = b.x * (ancho / alto) * lejos / zoom;
      const ola = actual ? actual.ola : [.3, .6, 0, .2];
      const h = alturaAgua(x, lejos, t, ola), h2 = alturaAgua(x + 1.6, lejos, t, ola);
      const abajo = ((CAMARA - h) * zoom) / lejos;            // cuánto por debajo del horizonte
      const y = (1 - horizonte + abajo) * alto;
      const escala = (zoom * alto) / lejos * b.largo / 120;   // el dibujo mide 120 de largo
      const giro = limitar(Math.atan2(h - h2, 1.6) * 57 * .55, -11, 11);
      b.el.style.transform = "translate3d(" + ((b.x + .5) * ancho).toFixed(1) + "px," + y.toFixed(1) + "px,0) rotate(" + giro.toFixed(2) + "deg) scale(" + escala.toFixed(3) + ")";
    }
  }

  const puedeMoverse = () => visible && !quieto && !document.hidden && tam[1] > 0;

  function cuadro(ahora) {
    pedido = 0;
    if (!puedeMoverse()) return;
    pedido = requestAnimationFrame(cuadro);
    const paso = ahora - ultimo;
    if (paso < 30) return;                                   // unas 30 veces por segundo: se ve fluido y gasta la mitad
    ultimo = ahora;
    reloj += Math.min(paso, 100) / 1000;
    acercar(Math.min(1, paso / 900));
    moverBotes(reloj);
    if (gl && !probado && ahora > probarDesde) probarFuerza();
    if (!gl || !probado) return;
    pintar(reloj);
    marco.classList.add("con-mar");
    if (ahora > medirDesde) vigilar(paso);
  }

  // Justo antes del primer cuadro: cuánto demora en pintar una franja del mar, que es lo que da
  // más trabajo. Leer un punto obliga a la tarjeta gráfica a terminar: así se sabe el tiempo de verdad.
  function probarFuerza() {
    const franja = Math.max(1, Math.round(lienzo.height / 6)), punto = new Uint8Array(4);
    const demora = (y, alto) => {
      const antes = performance.now();
      gl.scissor(0, y, lienzo.width, alto);
      pintar(reloj);
      gl.readPixels(0, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, punto);
      return performance.now() - antes;
    };
    const mar = Math.max(0, Math.round(lienzo.height * horizonte) - franja);
    gl.enable(gl.SCISSOR_TEST);
    demora(mar, 2);                                          // la primera vez siempre tarda más: no cuenta
    const cuadro = Math.min(demora(mar, franja), demora(mar, franja)) * 6;
    gl.disable(gl.SCISSOR_TEST);
    if (cuadro > 40) {
      // Quizás no es lento: solo está ocupado abriendo la página. Se prueba tres veces antes de rendirse.
      if (++intentos === 3 || cuadro > 250) marSencillo(); else probarDesde = performance.now() + 1200;
      return;
    }
    probado = true;
    medirDesde = performance.now() + 2500;                   // al principio la página todavía está cargando lo demás
    detalle = limitar(detalle * 12 / cuadro, .5, 1);         // 12 milésimas dejan tiempo de sobra para deslizar la página
    if (detalle < 1) medir();
  }

  // Y mientras se ve: si el celular se calienta y va lento, se baja el detalle
  function vigilar(paso) {
    medidas.push(paso);
    if (medidas.length < 24) return;
    const media = medidas.sort((a, b) => a - b)[12];
    medidas = [];
    if (media < 58) return;
    if (detalle > .5) { detalle *= .7; medir(); } else marSencillo();
  }

  // El celular no puede con el mar pintado: queda el de css/estilos.css, que también se mueve
  function marSencillo() {
    sencillo = true;
    gl = null;
    marco.classList.remove("con-mar");
    lienzo.width = lienzo.height = 1;
  }

  function seguir() {
    if (pedido || !puedeMoverse() || !meta) return;
    ultimo = performance.now();
    medirDesde = ultimo + 2500;                              // al volver, los primeros cuadros siempre van lentos
    medidas = [];
    pedido = requestAnimationFrame(cuadro);
  }

  // Dibuja una sola vez, sin movimiento
  function fija() {
    if (!meta || !tam[1]) return;
    actual = { ...meta };
    if (gl) { pintar(reloj || 7.3); marco.classList.add("con-mar"); }
    moverBotes(reloj || 7.3);
  }

  // El menú, la portada y los cerros combinan con el cielo de la hora. Los colores se ponen solo
  // en esas dos partes, y solo si cambiaron, para que el celular no recalcule toda la página.
  let puestos = "";
  function pintarColores() {
    const color = (i) => meta.colores.slice(i * 3, i * 3 + 3);
    const lista = {
      "--cielo-alto": color(0), "--cielo-medio": color(1), "--cielo-bajo": color(2), "--mar-hondo": color(3), "--mar-claro": color(4), "--luz-escena": color(5), "--arena-escena": color(6),
      // Los cerros de lejos toman el color del horizonte; los de cerca, el del mar
      "--cerro-lejos": mezclar(color(2), color(3), .58), "--cerro-cerca": mezclar(color(2), color(3), .86).map((v) => v * .82)
    };
    const texto = Object.entries(lista).map(([nombre, c]) => [nombre, "rgb(" + c.map((v) => Math.round(v * 255)).join(" ") + ")"]);
    if (String(texto) === puestos) return;
    puestos = String(texto);
    for (const el of document.querySelectorAll(".menu, .portada")) for (const [nombre, valor] of texto) el.style.setProperty(nombre, valor);
    // Y la barra del navegador toma el color del menú: así el cielo empieza desde arriba del todo
    for (const el of document.querySelectorAll('meta[name="theme-color"]')) el.content = texto[0][1];
  }

  // Los datos de verdad en el mar sencillo: la altura de las olas, la lluvia, las estrellas y
  // el sol o la luna, que lleva la parte iluminada que tiene hoy.
  function ponerSencillo() {
    const sol = marco.querySelector(".sol"), gotas = marco.querySelector(".gotas");
    const [x, y, radio] = meta.astro, [ancho, alto] = tam, d = 2 * radio * alto, lluvia = meta.ambiente[1];
    marco.style.setProperty("--alto-ola", limitar(meta.altura / 1.6, .45, 1.9).toFixed(2));
    marco.style.setProperty("--sol-x", (x * alto + ancho / 2).toFixed(1) + "px");
    gotas.hidden = !lluvia;
    gotas.style.opacity = lluvia;
    marco.querySelector(".estrellas").style.opacity = (meta.ambiente[2] * (1 - meta.ambiente[0])).toFixed(2);
    sol.hidden = !radio || meta.ambiente[0] > .7;
    marco.classList.toggle("sin-sol", sol.hidden);
    sol.classList.toggle("sol-luna", meta.fase !== 0);
    Object.assign(sol.style, { top: ((1 - horizonte - y) * alto).toFixed(1) + "px", width: d.toFixed(1) + "px", height: d.toFixed(1) + "px" });
    sol.style.setProperty("--fase", (-meta.fase * d).toFixed(1) + "px");
  }

  /*
    datos: { ms, ola, periodo, direccion, codigo, peligro }. Lo que no se sepa va en null:
    entonces se ve un mar tranquilo de adorno y la página no dice ningún número.
    Con "peligro" los botes no salen: nadie debe creer que ese día se puede pescar.
  */
  function mostrar(datos) {
    modo = datos;
    meta = calcularMeta(datos);
    pintarColores();
    if (!marco) return;
    marco.classList.toggle("sin-botes", !!datos.peligro);
    marco.dataset.momento = meta.noche ? "noche" : meta.alto < 12 ? "tarde" : "dia";
    if (!tam[1]) return;                                     // todavía no se sabe el tamaño: sigue al medir
    ponerSencillo();
    if (!actual) actual = { ...meta };
    if (quieto) fija(); else seguir();
  }

  function iniciar(elMarco, elLienzo, losBotes, lasLetras) {
    marco = elMarco;
    lienzo = elLienzo;
    letras = lasLetras;
    botes = losBotes.map((el) => ({ el, x: +el.dataset.x, lejos: +el.dataset.lejos, largo: +el.dataset.largo }));
    const calma = matchMedia("(prefers-reduced-motion: reduce)");
    const ahorro = !!(navigator.connection && navigator.connection.saveData);
    quieto = calma.matches || ahorro;
    if (modo) mostrar(modo);
    const empezar = () => {
      if (sencillo) return;
      probado = false; intentos = 0;
      preparar().then(() => { if (quieto) fija(); else seguir(); }, (error) => console.warn("La portada queda con el mar sencillo:", error));
    };
    // Primero los datos, después el adorno
    if (window.requestIdleCallback) requestIdleCallback(empezar, { timeout: 1500 }); else setTimeout(empezar, 300);
    // El navegador avisa el tamaño apenas lo sabe, y otra vez cada vez que cambia
    new ResizeObserver(() => {
      const c = marco.getBoundingClientRect();
      if (Math.abs(c.width - tam[0]) < 1 && Math.abs(c.height - tam[1]) < 1) return;
      medir();
      if (modo) mostrar(modo);
    }).observe(marco);
    new ResizeObserver(medirLetras).observe(letras);
    new IntersectionObserver(([f]) => { visible = f.isIntersecting; seguir(); }).observe(marco);
    document.addEventListener("visibilitychange", seguir);
    calma.addEventListener("change", () => { quieto = calma.matches; if (quieto) fija(); else seguir(); });
    // Si el celular le quita la tarjeta gráfica a la página, se vuelve a preparar
    lienzo.addEventListener("webglcontextlost", (e) => { e.preventDefault(); gl = null; marco.classList.remove("con-mar"); });
    lienzo.addEventListener("webglcontextrestored", empezar);
  }

  return { iniciar, mostrar, astros, alturaAgua };
})();
