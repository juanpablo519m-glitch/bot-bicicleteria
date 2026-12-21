'use strict';
// UN PDF DE MENTIRA PARA LAS PRUEBAS (o446, 21/12/2026): se arma dentro de la prueba, sin ningun archivo, sin red y con texto inventado; despues lo lee pdf-parse de verdad.
//   pdfDeTexto([ ['Factura A'], [[10, 'Casco'], [200, '1'], [260, '$ 15.000,00']] ])  -> los bytes de un PDF digital de UNA pagina: cada renglon es un texto o una lista de
//                                                                                          [x, texto] (las columnas), de arriba abajo; Helvetica con tildes y enie
//   pdfDeTexto(paginas, { paginas: true })                                           -> varias paginas: cada una es una lista de renglones
//   pdfSinTexto()                                                                    -> un PDF "escaneado": la pagina es una imagen sola, no hay un solo texto
//   pdfQueMiente(n)                                                                  -> un PDF de 1 pagina (300 bytes) cuyo /Count dice n paginas (la mentira que mataba al bot)
//   pdfBomba(mb)                                                                     -> un PDF chico cuyo flujo Flate descomprime a `mb` MB (la bomba de compresion)
//   pdfCifrado()                                                                     -> un PDF protegido con clave (pdf.js tira PasswordException)
const esc = (s) => String(s).replace(/[\\()]/g, (c) => `\\${c}`);

/** Los bytes de un PDF con los objetos dados (el 1 es el catalogo, el 2 las paginas). */
function armar(objetos) {
  let pdf = '%PDF-1.4\n';
  const desde = [];
  objetos.forEach((o, i) => { desde.push(Buffer.byteLength(pdf, 'latin1')); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${desde.map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${pdf}trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}

const flujo = (contenido) => `<< /Length ${Buffer.byteLength(contenido, 'latin1')} >>\nstream\n${contenido}\nendstream`;

function pdfDeTexto(renglones, { paginas = false } = {}) {
  const lasPaginas = paginas ? renglones : [renglones];
  const objetos = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const hijos = [];
  for (const lineas of lasPaginas) {
    const contenido = lineas.map((r, i) => (Array.isArray(r) ? r : [[40, r]])
      .map(([x, texto]) => `BT /F1 10 Tf 1 0 0 1 ${x} ${800 - 14 * i} Tm (${esc(texto)}) Tj ET`).join(' ')).join('\n');
    hijos.push(`${objetos.length + 1} 0 R`);
    objetos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objetos.length + 2} 0 R >>`, flujo(contenido));
  }
  objetos[1] = `<< /Type /Pages /Kids [${hijos.join(' ')}] /Count ${hijos.length} >>`;
  return armar(objetos);
}

function pdfSinTexto() {
  return armar([
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>',
    flujo('q 595 0 0 842 0 0 cm /Im0 Do Q'),
    '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\n\u0000\nendstream',
  ]);
}

function pdfQueMiente(n) {
  return armar(['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [3 0 R] /Count ${n} >>`, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>']);
}

function pdfBomba(mb) {
  const z = require('zlib').deflateSync(Buffer.alloc(mb * 1024 * 1024, 32), { level: 9 });
  const objetos = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const partes = [], desde = [];
  let largo = 0;
  const poner = (b) => { const bb = Buffer.isBuffer(b) ? b : Buffer.from(b, 'latin1'); partes.push(bb); largo += bb.length; };
  poner('%PDF-1.4\n');
  objetos.forEach((o, i) => {
    desde.push(largo);
    if (o === null) { poner(`${i + 1} 0 obj\n<< /Length ${z.length} /Filter /FlateDecode >>\nstream\n`); poner(z); poner('\nendstream\nendobj\n'); } else poner(`${i + 1} 0 obj\n${o}\nendobj\n`);
  });
  const xref = largo;
  poner(`xref\n0 6\n0000000000 65535 f \n${desde.map((d) => `${String(d).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(partes);
}

function pdfCifrado() {
  const sano = armar(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
    '<< /Filter /Standard /V 1 /R 2 /O (12345678901234567890123456789012) /U (12345678901234567890123456789012) /P -4 >>']);
  return Buffer.from(sano.toString('latin1').replace('/Root 1 0 R', '/Root 1 0 R /Encrypt 4 0 R /ID [<00112233445566778899aabbccddeeff><00112233445566778899aabbccddeeff>]'), 'latin1');
}

module.exports = { pdfDeTexto, pdfSinTexto, pdfQueMiente, pdfBomba, pdfCifrado };
