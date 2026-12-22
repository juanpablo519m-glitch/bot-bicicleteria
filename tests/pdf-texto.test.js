'use strict';
// lib/pdf-texto.js (sin red): el texto de un PDF digital se lee con pdf-parse DE VERDAD (un PDF armado dentro de la prueba, tests/ayuda-pdf.js), en OTRO HILO y con topes de paginas,
// de tiempo y de memoria (ronda 1 del revisor, 21/12/2026: un PDF de 300 bytes con /Count 3000000 y una bomba de compresion de 1 MB mataban el proceso). Un PDF escaneado da texto ''; uno
// roto, protegido, pasado de un tope o con un pdf-parse que falla NO tira: dice que paso (`falla`) y deja UN renglon `[pdf]` con el motivo (antes se callaba). Los topes y las fallas del hilo
// se prueban con un pdf-parse de mentira (tests/ayuda-pdf-falso.js, por la opcion `modulo`).
// Correr desde bot-node:  node tests/correr.js pdf-texto
const assert = require('assert');
const path = require('path');
const { textoDelPdf, tieneTexto, leerEnHilo, silenciarAvisos, paginaConRenglones, esElHilo, arrancarHilo, MINIMO_ALFANUMERICOS, MAX_PAGINAS, TOPE_LECTURA_MS, MEMORIA_CRECE_MB } = require('../lib/pdf-texto');
const { pdfDeTexto, pdfSinTexto, pdfQueMiente, pdfBomba, pdfCifrado } = require('./ayuda-pdf');

const FALSO = path.join(__dirname, 'ayuda-pdf-falso.js');
const falso = (clave) => Buffer.from(clave.padEnd(7, '-') + ' el resto');
const FACTURA = pdfDeTexto([
  'Factura A - Proveedor Sur S.A.',
  [[40, 'Casco Bell Sport'], [260, '1'], [300, '$ 15.000,00']],
  [[40, 'Cámara 26 con válvula'], [260, '12'], [300, '$ 3.500,50']],
  'Total (IVA incl.) \\ 53.000',
]);
const TEXTO_FACTURA = 'Factura A - Proveedor Sur S.A.\nCasco Bell Sport 1 $ 15.000,00\nCámara 26 con válvula 12 $ 3.500,50\nTotal (IVA incl.) \\ 53.000';

/** Corre fn juntando lo que se escribe con console.error; devuelve [resultado, renglones]. */
async function conRegistro(fn) {
  const registro = [], error = console.error;
  console.error = (...a) => registro.push(a.join(' '));
  try { return [await fn(), registro]; } finally { console.error = error; }
}

const pruebas = [
  ['un PDF digital: pdf-parse lo lee de verdad (en otro hilo); renglon por renglon, las columnas del mismo renglon separadas por un espacio, con tildes, parentesis y barra; dice cuantas paginas tiene y que no fallo', async () => {
    const [r, registro] = await conRegistro(() => textoDelPdf(FACTURA));
    assert.deepStrictEqual(r, { texto: TEXTO_FACTURA, paginas: 1, sinTexto: [], falla: null });
    assert.deepStrictEqual(registro, [], 'nada que avisar en el registro');
  }],

  ['un PDF con paginas que no traen texto (una escaneada en el medio, una en blanco, una con una marca suelta): dice CUALES, y lo demas se lee igual', async () => {
    const mezcla = pdfDeTexto([['Primera pagina de la factura'], [], ['Tercera pagina con los totales'], ['Pag. 4']], { paginas: true });
    const r = await textoDelPdf(mezcla);
    assert.deepStrictEqual(r.sinTexto, [2, 4]);
    assert.strictEqual(r.paginas, 4);
    assert.match(r.texto, /Primera pagina de la factura[\s\S]*Tercera pagina con los totales/);
    assert.deepStrictEqual((await leerEnHilo({ bytes: mezcla, modulo: 'pdf-parse', max: 2 })).sinTexto, [2], 'solo se habla de las paginas que se miraron');
  }],

  ['un PDF de varias paginas: una pagina tras otra, y dos PDF seguidos en el mismo proceso no se mezclan (el pool de Buffer de Node)', async () => {
    const dos = pdfDeTexto([['Primera pagina de la factura'], ['Segunda pagina con los totales']], { paginas: true });
    assert.deepStrictEqual(await textoDelPdf(dos), { texto: 'Primera pagina de la factura\n\nSegunda pagina con los totales', paginas: 2, sinTexto: [], falla: null });
    const a = pdfDeTexto(['Factura de Proveedor Uno SA']);
    const b = pdfDeTexto(['Factura de Proveedor Dos SA']);
    assert.strictEqual((await textoDelPdf(a)).texto, 'Factura de Proveedor Uno SA');
    assert.strictEqual((await textoDelPdf(b)).texto, 'Factura de Proveedor Dos SA');
    assert.strictEqual((await textoDelPdf(a)).texto, 'Factura de Proveedor Uno SA');
  }],

  ['un PDF escaneado (la pagina es una imagen sola): sin texto y sin falla (no es un error: es una imagen), no tira', async () => {
    const r = await textoDelPdf(pdfSinTexto());
    assert.deepStrictEqual(r, { texto: '', paginas: 1, sinTexto: [1], falla: null });
    assert.strictEqual(tieneTexto(r.texto), false);
  }],

  ['un PDF roto, cortado, que ni es un PDF o vacio: no tira, dice falla "ilegible" y deja un renglon [pdf] con el motivo, sin nada de lo que dice la factura', async () => {
    const casos = [Buffer.from('%PDF-1.4 esto esta roto'), FACTURA.subarray(0, 120), Buffer.from('no es un pdf, es un zip o cualquier cosa'), Buffer.alloc(0)];
    const [rs, registro] = await conRegistro(async () => { const v = []; for (const b of casos) v.push(await textoDelPdf(b)); return v; });
    for (const r of rs) assert.deepStrictEqual(r, { texto: '', paginas: 0, sinTexto: [], falla: 'ilegible' });
    assert.strictEqual(registro.length, 4, 'un renglon por PDF que no se pudo leer');
    for (const l of registro) { assert.match(l, /^\[pdf\] no pude leer el PDF: \S+ - .+/); assert.ok(!/Casco|Proveedor|53\.000/.test(l), 'el registro no lleva lo que dice la factura'); }
  }],

  ['un PDF protegido con clave: falla "clave" (se le dice a Rafael que esta protegido, no que parece escaneado) y un renglon [pdf]; lo mismo con un pdf-parse que tira PasswordException', async () => {
    const [[a, b], registro] = await conRegistro(async () => [await textoDelPdf(pdfCifrado()), await textoDelPdf(falso('CLAVE'), { modulo: FALSO })]);
    assert.deepStrictEqual(a, { texto: '', paginas: 0, sinTexto: [], falla: 'clave' });
    assert.deepStrictEqual(b, { texto: '', paginas: 0, sinTexto: [], falla: 'clave' });
    assert.strictEqual(registro.length, 2);
    assert.match(registro[0], /^\[pdf\] no pude leer el PDF: PasswordException - /, 'el codigo de pdf.js es un numero: se nombra por su clase');
    assert.match(registro[1], /^\[pdf\] no pude leer el PDF: PasswordException - No password given$/);
  }],

  ['el PDF que miente en /Count (300 bytes que dicen 3.000.000 paginas): vuelve rapido con paginas = 3000000 (mas que MAX_PAGINAS), sin matar el proceso ni gastar la memoria; uno honesto de MAX_PAGINAS paginas pasa y de MAX_PAGINAS + 1 dice que son mas', async () => {
    assert.strictEqual(MAX_PAGINAS, 20);
    assert.strictEqual(TOPE_LECTURA_MS, 20000, 'el tope de tiempo es de 20 s');
    assert.deepStrictEqual(await textoDelPdf(falso('LIMITE'), { modulo: FALSO }), { texto: 'limite 256', paginas: 1, sinTexto: [1], falla: null }, 'el hilo arranca con tope de monton de 256 MB');
    const mentiroso = pdfQueMiente(3000000);
    assert.ok(mentiroso.length < 400);
    const antes = Date.now(), rss = process.memoryUsage().rss;
    const r = await textoDelPdf(mentiroso);
    assert.strictEqual(r.paginas, 3000000);
    assert.strictEqual(r.falla, null);
    assert.ok(Date.now() - antes < TOPE_LECTURA_MS, 'no se colgo');
    assert.ok((process.memoryUsage().rss - rss) / 1048576 < MEMORIA_CRECE_MB, 'ni se comio la memoria');
    const pag = (n) => pdfDeTexto(Array.from({ length: n }, (_, i) => [`Pagina ${i + 1} de la factura con productos`]), { paginas: true });
    assert.strictEqual((await textoDelPdf(pag(MAX_PAGINAS))).paginas, MAX_PAGINAS);
    const mas = await textoDelPdf(pag(MAX_PAGINAS + 1));
    assert.strictEqual(mas.paginas, MAX_PAGINAS + 1);
    assert.ok(!mas.texto.includes(`Pagina ${MAX_PAGINAS + 1} `), 'solo se leyeron las primeras MAX_PAGINAS');
  }],

  ['la bomba de compresion (un PDF chico cuyo flujo descomprime a cientos de MB): el bot la corta cuando la memoria del proceso crece mas que el tope, falla "ilegible", renglon [pdf] con MEMORIA_PDF, y el proceso sigue vivo', async () => {
    const bomba = pdfBomba(400);
    assert.ok(bomba.length < 2 * 1024 * 1024, 'el PDF chico (comprimido)');
    const antes = Date.now();
    const [r, registro] = await conRegistro(() => textoDelPdf(bomba, { memoriaMb: 100 }));
    assert.deepStrictEqual(r, { texto: '', paginas: 0, sinTexto: [], falla: 'ilegible' });
    assert.match(registro.join('\n'), /\[pdf\] no pude leer el PDF: MEMORIA_PDF - necesitó más de 100 MB de memoria/);
    assert.ok(Date.now() - antes < TOPE_LECTURA_MS, 'se corto antes del tope de tiempo');
    assert.ok(MEMORIA_CRECE_MB <= 400);
  }],

  ['los topes del hilo, con un pdf-parse de mentira: tiempo (se cuelga), memoria de buffers (pasa el tope de crecimiento del proceso), monton del hilo (ERR_WORKER_OUT_OF_MEMORY), el hilo que termina sin contestar y el paquete que no esta; todos dan falla "ilegible" con su motivo en el registro', async () => {
    const [rs, registro] = await conRegistro(async () => [
      await textoDelPdf(falso('COLGAR'), { modulo: FALSO, tope: 300 }),
      await textoDelPdf(falso('MEMORIA'), { modulo: FALSO, memoriaMb: 25 }),
      await textoDelPdf(falso('MONTON'), { modulo: FALSO, memoriaMb: 100000 }),
      await textoDelPdf(falso('SALIR'), { modulo: FALSO }),
      await textoDelPdf(falso('ERROR'), { modulo: FALSO }),
      await textoDelPdf(falso('EXPLOTA'), { modulo: FALSO }),
      await textoDelPdf(FACTURA, { modulo: 'este-paquete-no-existe' }),
    ]);
    for (const r of rs) assert.deepStrictEqual(r, { texto: '', paginas: 0, sinTexto: [], falla: 'ilegible' });
    assert.strictEqual(registro.length, 7);
    assert.match(registro[0], /^\[pdf\] no pude leer el PDF: TOPE_PDF - tardó más de 0\.3 s en leerse: corté la lectura$/);
    assert.match(registro[1], /^\[pdf\] no pude leer el PDF: MEMORIA_PDF - necesitó más de 25 MB de memoria: corté la lectura$/);
    assert.match(registro[2], /^\[pdf\] no pude leer el PDF: MEMORIA_PDF - necesitó más de 256 MB de memoria: corté la lectura$/);
    assert.match(registro[3], /^\[pdf\] no pude leer el PDF: SIN_RESPUESTA - el hilo que leía el PDF terminó sin contestar \(3\)$/);
    assert.match(registro[4], /^\[pdf\] no pude leer el PDF: Error - XRef roto$/, 'solo el primer renglon del error');
    assert.match(registro[5], /^\[pdf\] no pude leer el PDF: Error - se cayo el hilo$/, 'una excepcion suelta dentro del hilo');
    assert.match(registro[6], /^\[pdf\] no pude leer el PDF: MODULE_NOT_FOUND\b/, 'el paquete que no esta');
  }],

  ['el pdf-parse que contesta: el texto va sin los espacios de las puntas, las paginas son las que dice, a pdf-parse se le pasa max (MAX_PAGINAS, o el de la opcion) y el pagerender de este archivo; y los "Warning:" no lo estorban', async () => {
    const [[a, b, c]] = await conRegistro(async () => [
      await textoDelPdf(falso('OK'), { modulo: FALSO }), await textoDelPdf(falso('OK'), { modulo: FALSO, max: 5 }), await textoDelPdf(falso('AVISOS'), { modulo: FALSO }),
    ]);
    assert.deepStrictEqual(a, { texto: `texto de ${falso('OK').length} bytes, max 20, function`, paginas: 2, sinTexto: [1, 2], falla: null });
    assert.strictEqual(b.texto, `texto de ${falso('OK').length} bytes, max 5, function`);
    assert.strictEqual(c.falla, null);
  }],

  ['leerEnHilo (lo que corre dentro del hilo) lee igual que textoDelPdf, y silenciarAvisos calla solo los "Warning:" de pdf.js', async () => {
    assert.deepStrictEqual(await leerEnHilo({ bytes: FACTURA, modulo: 'pdf-parse', max: MAX_PAGINAS }), { texto: TEXTO_FACTURA, paginas: 1, sinTexto: [] });
    const vistos = [], consola = { log: (...a) => vistos.push(a.join(' ')) };
    const logOriginal = consola.log;
    silenciarAvisos(consola);
    assert.notStrictEqual(consola.log, logOriginal);
    consola.log('Warning: TT: undefined function'); consola.log('dato', 'dos'); consola.log(); consola.log('el Warning: de adentro no es de pdf.js');
    assert.strictEqual(vistos.length, 3);
    assert.ok(vistos[0].endsWith('dato dos') && vistos[2].endsWith('el Warning: de adentro no es de pdf.js'));
  }],

  ['tieneTexto: hacen falta 20 letras o numeros (de cualquier idioma); una marca suelta, signos o espacios no cuentan', () => {
    assert.strictEqual(MINIMO_ALFANUMERICOS, 20);
    assert.strictEqual(tieneTexto('a'.repeat(20)), true);
    assert.strictEqual(tieneTexto('a'.repeat(19)), false);
    assert.strictEqual(tieneTexto('ñ'.repeat(10) + 'é'.repeat(10)), true);
    assert.strictEqual(tieneTexto('ñ'.repeat(10) + 'é'.repeat(9)), false);
    assert.strictEqual(tieneTexto('1234567890 $ 350.000,0000'), true);
    assert.strictEqual(tieneTexto('1234567890 $ 350.000,00 ... --- ###'), false);
    assert.strictEqual(tieneTexto('Pagina 1 de 1'), false);
    assert.strictEqual(tieneTexto(' \n\t ' + '.'.repeat(50)), false);
    assert.strictEqual(tieneTexto(''), false);
    assert.strictEqual(tieneTexto(undefined), false);
  }],

  ['paginaConRenglones (con una pagina de mentira): pide el texto a pdf.js con esas dos opciones; los textos a 2 puntos o menos van en el mismo renglon, a mas de 2 en otro (hacia arriba o hacia abajo); un espacio solo si hace falta', async () => {
    const pag = (items) => { const p = { args: null, getTextContent: async (...a) => { p.args = a; return { items: items.map(([y, str]) => ({ transform: [1, 0, 0, 1, 0, y], str })) }; } }; return p; };
    const leer = async (items) => { const p = pag(items); const r = await paginaConRenglones(p); return [r, p.args]; };
    const [, args] = await leer([]);
    assert.deepStrictEqual(args, [{ normalizeWhitespace: false, disableCombineTextItems: false }]);
    assert.strictEqual((await leer([]))[0], '', 'una pagina sin textos');
    assert.strictEqual((await leer([[700, 'Casco'], [698, 'Bell']]))[0], 'Casco Bell', 'a exactamente 2 puntos: el mismo renglon');
    assert.strictEqual((await leer([[700, 'Casco'], [702, 'Bell']]))[0], 'Casco Bell', 'a 2 puntos hacia arriba tambien');
    assert.strictEqual((await leer([[700, 'Casco'], [697, 'Bell']]))[0], 'Casco\nBell', 'a 3 puntos hacia abajo: otro renglon');
    assert.strictEqual((await leer([[700, 'Casco'], [703, 'Bell']]))[0], 'Casco\nBell', 'a 3 puntos hacia arriba: otro renglon');
    assert.strictEqual((await leer([[5, 'Casco '], [5, 'x']]))[0], 'Casco x', 'si el renglon ya termina en espacio, no se agrega otro');
    assert.strictEqual((await leer([[5, ' a'], [5, 'b']]))[0], ' a b', 'un espacio al principio no cuenta: se agrega el de separar');
    assert.strictEqual((await leer([[5, 'x']]))[0], 'x', 'el primer texto va sin espacio de mas');
  }],

  ['esElHilo y arrancarHilo (lo que corre adentro del hilo, probado aca con un puerto de mentira): solo arranca dentro de un hilo y con la marca de este archivo; calla los "Warning:", y le manda al puerto el texto o el error (mensaje, nombre y codigo)', async () => {
    assert.strictEqual(esElHilo(false, { pdfTextoHilo: true }), true);
    for (const [principal, datos] of [[true, { pdfTextoHilo: true }], [false, undefined], [false, null], [false, {}], [false, { pdfTextoHilo: false }], [false, { pdfTextoHilo: 1 }], [true, null]]) assert.strictEqual(esElHilo(principal, datos), false, JSON.stringify([principal, datos]));
    const armar = () => { const enviados = [], escrito = []; const consola = { log: (...a) => escrito.push(a.join(' ')) }; return { enviados, escrito, consola, puerto: { postMessage: (m) => { enviados.push(m); } } }; };
    const a = armar(), leidos = [];
    const datos = { pdfTextoHilo: true, bytes: [1], modulo: 'm', max: 3 };
    assert.strictEqual(arrancarHilo({ principal: true, datos, puerto: a.puerto, consola: a.consola, leer: async () => assert.fail('no es el hilo') }), null);
    assert.strictEqual(await arrancarHilo({ principal: false, datos, puerto: a.puerto, consola: a.consola, leer: async (d) => { leidos.push(d); return { texto: 'hola', paginas: 2 }; } }), undefined);
    assert.deepStrictEqual(leidos, [datos]);
    assert.deepStrictEqual(a.enviados, [{ texto: 'hola', paginas: 2 }]);
    a.consola.log('Warning: TT: undefined function'); a.consola.log('dato comun');
    assert.deepStrictEqual(a.escrito, ['dato comun'], 'los avisos de pdf.js se callan dentro del hilo');
    const b = armar();
    await arrancarHilo({ principal: false, datos, puerto: b.puerto, consola: b.consola, leer: async () => { throw Object.assign(new Error('roto'), { name: 'InvalidPDFException', code: 'XX' }); } });
    assert.deepStrictEqual(b.enviados, [{ error: { message: 'roto', name: 'InvalidPDFException', code: 'XX' } }]);
  }],

  ['el tope de memoria es "mas de": crecer EXACTAMENTE memoriaMb no corta la lectura, un byte mas si (con la memoria del proceso de mentira, opcion `rss`)', async () => {
    const MB = 1048576, tope = 10;
    const conCrecimiento = (bytes) => { let n = 0; return () => (n++ === 0 ? 1000 : 1000 + bytes); };
    const justo = await textoDelPdf(falso('DEMORA'), { modulo: FALSO, memoriaMb: tope, rss: conCrecimiento(tope * MB) });
    assert.strictEqual(justo.falla, null, 'justo en el tope: se lee');
    assert.strictEqual(justo.paginas, 2);
    const [pasado, registro] = await conRegistro(() => textoDelPdf(falso('DEMORA'), { modulo: FALSO, memoriaMb: tope, rss: conCrecimiento(tope * MB + 1) }));
    assert.deepStrictEqual(pasado, { texto: '', paginas: 0, sinTexto: [], falla: 'ilegible' });
    assert.match(registro[0], /^\[pdf\] no pude leer el PDF: MEMORIA_PDF - necesitó más de 10 MB de memoria: corté la lectura$/);
  }],

  ['al terminar (bien o mal) se apagan el reloj del tope y el sondeo de memoria: no quedan temporizadores vivos', async () => {
    const llamadas = [], clearT = global.clearTimeout, clearI = global.clearInterval;
    global.clearTimeout = (h) => { llamadas.push(['t', h && h._idleTimeout]); return clearT(h); };
    global.clearInterval = (h) => { llamadas.push(['i', h && h._idleTimeout]); return clearI(h); };
    try {
      await textoDelPdf(falso('OK'), { modulo: FALSO, tope: 12345 });
      assert.ok(llamadas.some(([k, ms]) => k === 't' && ms === 12345), 'se apaga el reloj del tope');
      assert.ok(llamadas.some(([k, ms]) => k === 'i' && ms === 50), 'se apaga el sondeo');
    } finally { global.clearTimeout = clearT; global.clearInterval = clearI; }
  }],

  ['el renglon [pdf] lleva solo el primer renglon del mensaje, y de ese, a lo sumo 200 letras', async () => {
    const [, registro] = await conRegistro(() => textoDelPdf(falso('LARGO'), { modulo: FALSO }));
    assert.deepStrictEqual(registro, [`[pdf] no pude leer el PDF: Error - ${'x'.repeat(200)}`]);
  }],

  ['tieneTexto cuenta cada letra o numero de verdad (tambien los de dos unidades, como un emoji con numero o letras matematicas) y sin ninguno da falso', () => {
    assert.strictEqual(tieneTexto('𝐀'.repeat(20)), true);
    assert.strictEqual(tieneTexto('𝐀'.repeat(19)), false, 'cada uno cuenta uno, no dos');
    assert.strictEqual(tieneTexto('....'), false);
  }],
];

(async () => {
  let ok = 0;
  for (const [nombre, fn] of pruebas) { await fn(); ok++; console.log('  ok  ' + nombre); }
  console.log(`\n${ok} tests OK`);
})().catch((e) => { console.error(e); process.exit(1); });
