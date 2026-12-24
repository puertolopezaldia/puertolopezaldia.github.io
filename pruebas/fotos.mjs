// Fotos de prueba y lectura de archivos JPEG

// Crea una foto en el navegador. "ruido" la hace difícil de comprimir, como una foto de hojas o piedras.
export async function crearFoto(page, ancho, alto, ruido = 0) {
  const base64 = await page.evaluate(async ([w, h, fuerza]) => {
    const l = document.createElement("canvas"); l.width = w; l.height = h;
    const d = l.getContext("2d");
    // Arriba azul y abajo café, para poder comprobar que no quede de lado
    d.fillStyle = "#3b7dd8"; d.fillRect(0, 0, w, h / 2); d.fillStyle = "#8a5a2b"; d.fillRect(0, h / 2, w, h / 2);
    if (fuerza) {
      const lado = 3;
      for (let y = 0; y < h; y += lado) for (let x = 0; x < w; x += lado) { const v = Math.floor(Math.random() * 256); d.fillStyle = "rgba(" + v + "," + (255 - v) + "," + ((v * 7) % 256) + "," + fuerza + ")"; d.fillRect(x, y, lado, lado); }
    }
    const b = await new Promise((listo) => l.toBlob(listo, "image/jpeg", 0.92));
    const bytes = new Uint8Array(await b.arrayBuffer()); let t = "";
    for (let i = 0; i < bytes.length; i += 30000) t += String.fromCharCode(...bytes.subarray(i, i + 30000));
    return btoa(t);
  }, [ancho, alto, ruido]);
  return Buffer.from(base64, "base64");
}

// Le agrega los datos ocultos que pone un celular: "la foto está girada" y el lugar donde se tomó
export function conDatosOcultos(jpeg) {
  const t = Buffer.alloc(8 + 2 + 12 * 2 + 4 + 2 + 12 + 4);
  t.write("II*\0", 0, "latin1"); t.writeUInt32LE(8, 4);
  t.writeUInt16LE(2, 8);
  t.writeUInt16LE(0x0112, 10); t.writeUInt16LE(3, 12); t.writeUInt32LE(1, 14); t.writeUInt16LE(6, 18);     // orientación 6: girar 90°
  t.writeUInt16LE(0x8825, 22); t.writeUInt16LE(4, 24); t.writeUInt32LE(1, 26); t.writeUInt32LE(38, 30);     // aquí empieza el GPS
  t.writeUInt16LE(1, 38); t.writeUInt16LE(1, 40); t.writeUInt16LE(2, 42); t.writeUInt32LE(2, 44); t.write("S\0", 48, "latin1");
  const cuerpo = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), t]);
  const cabeza = Buffer.from([0xff, 0xe1, 0, 0]); cabeza.writeUInt16BE(cuerpo.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), cabeza, cuerpo, jpeg.subarray(2)]);
}
export const tieneDatosOcultos = (jpeg) => jpeg.includes(Buffer.from("Exif\0\0", "latin1"));

// Ancho y alto escritos dentro del JPEG
export function medidas(jpeg) {
  let i = 2;
  while (i < jpeg.length) {
    const marca = jpeg[i + 1];
    if (marca >= 0xc0 && marca <= 0xc2) return { ancho: jpeg.readUInt16BE(i + 7), alto: jpeg.readUInt16BE(i + 5) };
    i += 2 + jpeg.readUInt16BE(i + 2);
  }
  throw new Error("No parece un JPEG");
}
