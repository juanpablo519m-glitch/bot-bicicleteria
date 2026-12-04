'use strict';
// lib/compras.js, TURBO 2 (04/12/2026): los renglones de una factura de proveedor en COMPRAS, el REINTENTO sin la columna id_operacion (el ultimo recurso: por la hora y los datos). Stryker lo
// medio en 87,8 % (16 vivos); estas pruebas atrapan los que cambian lo que el bot hace con la planilla:
//  - lo que ya estaba de un intento anterior se reconoce SIN mirar los espacios de las puntas (ni los de la celda ni los del producto);
//  - un renglon de OTRA hora con los mismos datos NO cuenta como "ya esta" (no se deja sin escribir);
//  - a esa hora, un renglon que no es de esta carga, o MAS renglones iguales de los que escribe esta carga: 'ambiguo', y no se escribe nada;
//  - un renglon que SI es de esta carga no es ambiguo (se reconoce y no se vuelve a escribir);
//  - dos renglones IGUALES en la carga y uno solo ya escrito: cada renglon de la planilla se tacha UNA vez, escribe el que falta;
//  - COMPRAS que no se puede leer en un reintento: 'sin-leer' y no se escribe nada.
// Los 5 vivos que quedan son EQUIVALENTES (cada uno, explicado):
//  - L18 `.catch(() => null)` -> `() => undefined`: la lectura caida da null o undefined y lo unico que se hace es `!leidas`.
//  - L21 (dos): filtrar lo ya escrito por `conId(f) && startsWith(idOp#)` con `||` o con el prefijo vacio: un renglon CON id de otra operacion que se cuele en la lista solo se consulta despues
//    por `String(f.id_operacion) === fila.id_operacion` (cada fila de esta carga lleva `${idOp}#N`) y nunca coincide con ninguna. (Lo que SI importa, que no entren renglones SIN id de otra hora,
//    lo prueba el caso de "OTRA hora".)
//  - L32 `let yaEstan = []` -> `['Stryker was here']`: un texto no es una fila (no tiene id_operacion y su `cantidad` queda '' contra la '1' o mas de toda fila nueva): nunca coincide.
//  - L42 `faltan++` -> `faltan--`: el resultado es `faltan ? 'no' : 'ok'`; -1, -2... son tan verdaderos como 1, 2...
// Planilla de mentira (tests/simulador.js), todo inventado. Correr desde bot-node:  node tests/correr.js turbo2-compras
const { sim, assert } = require('./ayudas');
const { guardarCompras } = require('../lib/compras');

const TS = '20-11-2026 10:00:00', OTRA_HORA = '19-11-2026 09:00:00';
const CASCO = { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco Sport', cantidad: 2, precio_unitario: '15000', rodado: '' };
const LUZ = { tipo: 'accesorio', marca: 'Cateye', modelo: 'Luz Trasera', cantidad: 1, precio_unitario: '5000', rodado: '' };
/** La operacion de mentira: lo que guardarCompras le pide (idOp, reintento, id('ts'), info().decisiones). */
const operacion = (extra = {}) => ({ idOp: 'OP-PRUEBA', reintento: true, id: (k) => ({ ts: TS })[k], info: () => ({ decisiones: extra.decisiones }), ...extra });
const DATOS = (productos) => ({ productos, ubicacion: 'local', driveUrl: 'https://drive.example.invalid/f1' });
/** Un renglon de COMPRAS como lo dejaria un intento anterior (sin id), con la hora que se le dice. */
const renglon = (p, o = {}) => ({ fecha: TS, tipo: p.tipo, marca: p.marca, modelo: p.modelo, cantidad: String(p.cantidad), precio_unitario: p.precio_unitario, rodado: p.rodado, ubicacion: 'local', estado: 'pendiente', foto_drive: 'https://drive.example.invalid/f1', ...o });
const planilla = (COMPRAS) => sim.planilla({ USUARIOS: [], STOCK: [], COMPRAS });
const guardadas = () => sim.filas('COMPRAS');

sim.correr([
  ['un renglon del intento anterior con espacios de sobra en la celda SE RECONOCE: no se escribe otra vez', async () => {
    await planilla([renglon(CASCO, { modelo: 'Casco Sport ', marca: ' Bell' })]);
    assert.strictEqual(await guardarCompras(operacion(), DATOS([CASCO])), 'ok');
    assert.strictEqual(guardadas().length, 1, 'no se duplico');
  }],

  ['un producto con espacios de sobra en el nombre reconoce el renglon que ya estaba (sin espacios)', async () => {
    await planilla([renglon(CASCO)]);
    assert.strictEqual(await guardarCompras(operacion(), DATOS([{ ...CASCO, modelo: 'Casco Sport ', marca: ' Bell' }])), 'ok');
    assert.strictEqual(guardadas().length, 1, 'no se duplico');
  }],

  ['COMPRAS que no se puede leer en un reintento: "sin-leer" y no se escribe nada', async () => {
    await planilla([renglon(CASCO)]);
    sim.fallarLectura.add('COMPRAS');
    assert.strictEqual(await guardarCompras(operacion(), DATOS([CASCO, LUZ])), 'sin-leer');
    assert.strictEqual(guardadas().length, 1, 'no se escribio nada');
  }],

  ['un renglon de OTRA hora con los mismos datos no es de esta carga: se escribe el renglon (y el viejo queda)', async () => {
    await planilla([renglon(CASCO, { fecha: OTRA_HORA })]);
    assert.strictEqual(await guardarCompras(operacion(), DATOS([CASCO])), 'ok');
    assert.deepStrictEqual(guardadas().map((f) => f.fecha), [OTRA_HORA, TS], 'el de otra hora sigue y se agrego el de esta carga');
  }],

  ['a esa hora hay un renglon que NO es de esta carga: "ambiguo", y no se escribe nada', async () => {
    await planilla([renglon({ ...LUZ, marca: 'Otra' })]);
    assert.strictEqual(await guardarCompras(operacion(), DATOS([CASCO])), 'ambiguo');
    assert.strictEqual(guardadas().length, 1, 'no se escribio nada');
  }],

  ['a esa hora hay MAS renglones iguales de los que esta carga escribe (aunque otro producto de la carga no este): "ambiguo"', async () => {
    await planilla([renglon(CASCO), renglon(CASCO)]);
    assert.strictEqual(await guardarCompras(operacion(), DATOS([CASCO, LUZ])), 'ambiguo');
    assert.strictEqual(guardadas().length, 2, 'no se escribio nada');
  }],

  ['la respuesta "si" de un admin a la duda vale: con un renglon ajeno a esa hora escribe lo suyo', async () => {
    await planilla([renglon({ ...LUZ, marca: 'Otra' })]);
    assert.strictEqual(await guardarCompras(operacion({ decisiones: { COMPRAS: 'si' } }), DATOS([CASCO])), 'ok');
    assert.strictEqual(guardadas().length, 2);
  }],

  ['los renglones de esta carga que ya estaban NO son ambiguos: se reconocen, y solo se escribe el que falta', async () => {
    await planilla([renglon(CASCO)]);
    assert.strictEqual(await guardarCompras(operacion(), DATOS([CASCO, LUZ])), 'ok');
    assert.deepStrictEqual(guardadas().map((f) => f.modelo), ['Casco Sport', 'Luz Trasera']);
  }],

  ['dos renglones IGUALES en la carga y solo uno ya escrito: cada renglon de la planilla se tacha una vez y se escribe el que falta', async () => {
    await planilla([renglon(CASCO)]);
    assert.strictEqual(await guardarCompras(operacion(), DATOS([CASCO, CASCO])), 'ok');
    assert.deepStrictEqual(guardadas().map((f) => f.modelo), ['Casco Sport', 'Casco Sport']);
  }],
]);
