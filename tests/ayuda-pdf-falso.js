'use strict';
// UN pdf-parse DE MENTIRA PARA LAS PRUEBAS (o446, ronda 1): lib/pdf-texto.js lee en otro hilo y lo carga por su direccion (opcion `modulo`); este archivo hace de pdf-parse y se porta
// segun lo que dicen los PRIMEROS BYTES del "PDF" que recibe: asi se prueba cada tope y cada falla del hilo sin armar un PDF que las provoque de verdad.
//   COLGAR  -> nunca contesta (el tope de tiempo)         MEMORIA -> reserva 100 MB de buffers y se queda (el tope de memoria del proceso)
//   MONTON  -> llena el monton del hilo hasta el limite   CLAVE   -> tira PasswordException         ERROR -> tira un error comun de dos renglones
//   LIMITE  -> contesta el tope de monton con que arranco el hilo   SALIR   -> termina el hilo sin contestar              AVISOS  -> escribe un "Warning:" y un renglon comun, y contesta
//   LARGO   -> tira un error con un primer renglon de 500 letras   DEMORA  -> tarda 300 ms y contesta como otro
//   otro    -> contesta { text, numpages } con lo que recibio
const quien = (bytes) => Buffer.from(bytes.slice(0, 7)).toString('latin1');

module.exports = async function falso(bytes, opciones) {
  const q = quien(bytes);
  if (q === 'COLGAR-') { setInterval(() => {}, 1000); return new Promise(() => {}); }
  if (q === 'MEMORIA') { globalThis.reservado = Buffer.alloc(100 * 1024 * 1024, 7); setInterval(() => {}, 1000); return new Promise(() => {}); }
  if (q === 'MONTON-') { const lleno = []; for (;;) lleno.push(new Array(1e6).fill(Math.random())); }
  if (q === 'CLAVE--') throw Object.assign(new Error('No password given'), { name: 'PasswordException' });
  if (q === 'ERROR--') throw new Error('XRef roto\nsegundo renglon del error');
  if (q === 'EXPLOTA') { setTimeout(() => { throw new Error('se cayo el hilo'); }, 5); return new Promise(() => {}); }   // (una excepcion que nadie atrapa: el evento 'error' del hilo)
  if (q === 'LARGO--') throw new Error('x'.repeat(500) + '\nsegundo renglon');   // (un error cuyo primer renglon es larguisimo)
  if (q === 'DEMORA-') await new Promise((r) => setTimeout(r, 300));   // (contesta como cualquiera, pero tarda: el sondeo de memoria alcanza a mirar)
  if (q === 'LIMITE-') return { text: ' limite ' + require('worker_threads').resourceLimits.maxOldGenerationSizeMb + ' ', numpages: 1 };   // (los topes con que arranco el hilo)
  if (q === 'SALIR--') process.exit(3);
  if (q === 'AVISOS-') { console.log('Warning: TT: undefined function'); console.log('dato comun'); }
  return { text: ` texto de ${bytes.length} bytes, max ${opciones.max}, ${typeof opciones.pagerender}\n `, numpages: 2 };
};
