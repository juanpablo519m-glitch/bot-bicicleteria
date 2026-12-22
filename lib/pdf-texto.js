'use strict';
// EL TEXTO DE UN PDF (o446, 21/12/2026): una factura que Rafael manda en PDF DIGITAL (Chrome, Word, los sistemas de facturacion) trae su texto adentro; se le saca
// con `pdf-parse` (1.1.1, la misma version que usa bot-pandora) y se le pasa a un modelo de TEXTO de Groq (lib/factura-ia.js). Un PDF escaneado (una imagen sola) no tiene
// texto: `textoDelPdf` da texto '' y sigue el camino de siempre (Drive y pedir una foto). Nunca tira: dice QUE paso (`falla`) y deja UN renglon `[pdf]` en el registro.
//
// LA LECTURA VA EN OTRO HILO, CON TOPES QUE CORTAN DE VERDAD (ronda 1 del revisor, 21/12/2026; es lo mismo que resolvio bot-pandora/lib/pdf-texto.js, paginasDePdfAparte, el
// 25/11/2026): pdf-parse lee en el hilo de quien lo llama y un PDF armado a proposito lo mata. Medido: un PDF de 300 bytes con `/Count 3000000` llegaba a 3,5 GB; un flujo
// Flate de 1 MB que descomprime a 1 GB, a 1,7 GB. Un solo proceso atiende a todos (el contenedor tiene 1 GB). Tres topes:
//   · PAGINAS: `max` de pdf-parse (MAX_PAGINAS) y `paginas` (el total que dice el PDF): si el PDF tiene mas, NO se recorta (se perderian productos en silencio) y se avisa.
//   · TIEMPO: TOPE_LECTURA_MS (20 s); pasado, el hilo se TERMINA (no queda leyendo de fondo).
//   · MEMORIA: el limite del monton del hilo (256 MB) NO ve los buffers (medido: una bomba de 400 MB paso de largo con el limite puesto), asi que ademas el bot mira cuanto crece
//     la memoria del proceso mientras el hilo lee (cada 50 ms): pasados MEMORIA_CRECE_MB (400), termina el hilo. Un PDF normal de facturas no se acerca.

const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

// El minimo de letras y numeros para decir "este PDF tiene texto": una marca suelta ("Pagina 1 de 1", un numero de pagina) en un PDF que es una imagen no cuenta.
const MINIMO_ALFANUMERICOS = 20;
const MAX_PAGINAS = 20;          // una factura de proveedor son 1 a 3 paginas; con mas, se pide una foto de las que tienen productos
const TOPE_LECTURA_MS = 20000;
const MEMORIA_HEAP_MB = 256;
const MEMORIA_CRECE_MB = 400;
const SONDEO_MS = 50;

// LOS AVISOS DE pdf.js NO VAN AL REGISTRO ("Warning: TT: undefined function", uno por tipografia rara; salen con console.log). Se filtran en el hilo de la lectura (un hilo por PDF).
const RE_AVISO_PDF = /^Warning: /;

/** Si el texto trae letras y numeros de verdad (no una marca suelta): lo que decide "es un PDF digital" o "es escaneado". */
const tieneTexto = (texto) => Array.from(String(texto).matchAll(/[\p{L}\p{N}]/gu)).length >= MINIMO_ALFANUMERICOS;

// Los renglones de una pagina: los textos a la MISMA altura (a 2 puntos) van juntos y separados por un espacio. El texto de pdf-parse por omision pega lo que esta en el mismo
// renglon sin espacio ("Casco Bell Sport1$ 15.000,00"): en una factura con columnas eso mezcla la cantidad con el precio.
async function paginaConRenglones(pag) {
  const tc = await pag.getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false });
  const renglones = [];
  let y0 = null, renglon = '';
  for (const it of tc.items) {
    const y = it.transform[5];
    if (y0 !== null && Math.abs(y - y0) > 2) { renglones.push(renglon); renglon = ''; }
    renglon += (renglon && !renglon.endsWith(' ') ? ' ' : '') + it.str;
    y0 = y;
  }
  renglones.push(renglon);
  return renglones.join('\n');
}

// ── Lo que corre ADENTRO del hilo (este mismo archivo, abajo): lee el PDF con pdf-parse y devuelve { texto, paginas }. `modulo`: el paquete (otro solo en las pruebas).
// LO QUE SE LE PASA A pdf-parse ES UN Uint8Array CON SU PROPIA MEMORIA, NUNCA EL Buffer DE NODE (bot-pandora/lib/pdf-texto.js, 11/11/2026): pdf.js 1.10 copia lo que recibe con
// `new <su clase>(...)`; con un Buffer chico eso queda dentro del "pool" de Node y pdf.js lee los bytes de lo que hubiera ahi (el texto de OTRO PDF). Con un Uint8Array, no.
async function leerEnHilo({ bytes, modulo, max }) {
  const conTexto = new Set();   // (pdf-parse se traga el error de una pagina y sigue: la que no llega aca, o llega sin texto, es la que hay que avisar)
  const pagerender = async (pag) => {
    const texto = await paginaConRenglones(pag);
    if (tieneTexto(texto)) conTexto.add(pag.pageNumber);
    return texto;
  };
  const lectura = await require(modulo)(new Uint8Array(bytes), { max, pagerender });
  const sinTexto = Array.from({ length: Math.min(lectura.numpages, max) }, (_, i) => i + 1).filter(n => !conTexto.has(n));
  return { texto: String(lectura.text).trim(), paginas: lectura.numpages, sinTexto };
}

/** Los "Warning: ..." de pdf.js (salen con console.log) no se escriben; lo demas si. Es del hilo de la lectura: ahi no hay nadie mas escribiendo. */
function silenciarAvisos(consola) {
  const real = consola.log;
  consola.log = (...a) => { if (!RE_AVISO_PDF.test(String(a[0]))) real.apply(consola, a); };
}

/** Si este archivo esta corriendo COMO el hilo de la lectura (lo arranca leerAparte con la marca `pdfTextoHilo`): nunca en el hilo principal ni en otro hilo cualquiera. */
const esElHilo = (principal, datos) => !principal && !!datos && datos.pdfTextoHilo === true;

/** Lo que hace el hilo al arrancar (quien lo llama le da sus piezas: asi se prueba sin un hilo): lee y le manda al puerto el texto o el error; null si no es el hilo. */
function arrancarHilo({ principal, datos, puerto, consola, leer }) {
  if (!esElHilo(principal, datos)) return null;
  silenciarAvisos(consola);
  return leer(datos).then((r) => puerto.postMessage(r), (e) => puerto.postMessage({ error: { message: e.message, name: e.name, code: e.code } }));
}
arrancarHilo({ principal: isMainThread, datos: workerData, puerto: parentPort, consola: console, leer: leerEnHilo });

const fallo = (codigo, mensaje) => Object.assign(new Error(mensaje), { code: codigo });

/** Lee `bytes` en un hilo aparte: { texto, paginas }, o tira (con `.code` TOPE_PDF o MEMORIA_PDF si se paso de un tope; con el `.name` de pdf.js si el PDF no se pudo leer). */
function leerAparte(bytes, { tope, memoriaMb, modulo, max, rss }) {
  return new Promise((resolve, reject) => {
    const base = rss();
    const hilo = new Worker(__filename, {
      workerData: { pdfTextoHilo: true, bytes: new Uint8Array(bytes), modulo, max },
      resourceLimits: { maxOldGenerationSizeMb: MEMORIA_HEAP_MB },
    });
    // (sin guarda de "ya terminó": el primer resolve o reject manda, los que siguen -el "exit" del hilo recién terminado- no hacen nada, y clear y terminate se pueden repetir)
    const fin = (fn, x) => { clearTimeout(reloj); clearInterval(sondeo); hilo.terminate(); fn(x); };
    const reloj = setTimeout(() => fin(reject, fallo('TOPE_PDF', `tardó más de ${tope / 1000} s en leerse: corté la lectura`)), tope);
    const sondeo = setInterval(() => {
      if ((rss() - base) / 1048576 > memoriaMb) fin(reject, fallo('MEMORIA_PDF', `necesitó más de ${memoriaMb} MB de memoria: corté la lectura`));
    }, SONDEO_MS);
    hilo.on('message', (m) => (m.error ? fin(reject, Object.assign(new Error(m.error.message), m.error)) : fin(resolve, m)));
    hilo.on('error', (e) => fin(reject, e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? fallo('MEMORIA_PDF', `necesitó más de ${MEMORIA_HEAP_MB} MB de memoria: corté la lectura`) : e));
    hilo.on('exit', (codigo) => fin(reject, fallo('SIN_RESPUESTA', `el hilo que leía el PDF terminó sin contestar (${codigo})`)));
  });
}

/**
 * Lo que dice un PDF (`bytes`, un Buffer): { texto, paginas, sinTexto, falla }. `sinTexto`: los numeros de las paginas que no traen texto (una escaneada en el medio de un PDF digital). `texto`: sus renglones, pagina tras pagina ('' si no tiene texto); `paginas`: cuantas dice tener (si pasan
 * MAX_PAGINAS, solo se leyeron las primeras: quien llama NO usa ese texto); `falla`: null si se leyo, 'clave' si esta protegido con una clave, 'ilegible' si no se pudo leer (roto,
 * pasado de tiempo o de memoria, el paquete que no esta). Nunca tira; si falla deja un renglon `[pdf]` con el motivo (el codigo y el mensaje del error, nunca lo que dice el PDF).
 * Las opciones son para las pruebas.
 */
async function textoDelPdf(bytes, { tope = TOPE_LECTURA_MS, memoriaMb = MEMORIA_CRECE_MB, modulo = 'pdf-parse', max = MAX_PAGINAS, rss = () => process.memoryUsage().rss } = {}) {
  try {
    const { texto, paginas, sinTexto } = await leerAparte(bytes, { tope, memoriaMb, modulo, max, rss });
    return { texto, paginas, sinTexto, falla: null };
  } catch (e) {
    console.error('[pdf] no pude leer el PDF:', typeof e.code === 'string' ? e.code : e.name, '-', String(e.message).split('\n')[0].slice(0, 200));
    return { texto: '', paginas: 0, sinTexto: [], falla: e.name === 'PasswordException' ? 'clave' : 'ilegible' };
  }
}

module.exports = { textoDelPdf, tieneTexto, leerEnHilo, silenciarAvisos, paginaConRenglones, esElHilo, arrancarHilo, MINIMO_ALFANUMERICOS, MAX_PAGINAS, TOPE_LECTURA_MS, MEMORIA_CRECE_MB };
