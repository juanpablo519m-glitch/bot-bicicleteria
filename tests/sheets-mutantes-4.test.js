'use strict';
// lib/sheets.js, CUARTA PARTE (ola 5, 21/11/2026): lo que todavia se escapaba de Stryker despues de las tres primeras -- la fila REAL de una clave cuando el
// encabezado dice lo mismo que la clave, la fila que se actualiza cuando un id se repite, las marcas que no se juntan en VISTA_BICIS, el recargo del proveedor
// (el nombre exacto gana al parecido; los espacios dobles) y el orden de los codigos parecidos del catalogo. Planilla de mentira (tests/simulador.js); todo
// inventado. Correr desde bot-node:  node tests/sheets-mutantes-4.test.js
//
// Equivalentes (sin prueba posible, y por que), en lib/sheets.js (los numeros son renglon:columna del codigo de hoy):
//  - 17:75, 21:105, 21:131, 24:88: el texto de relleno ("Stryker was here!") en lugar de '' no cambia nada: ni una URL ni un mensaje sin texto reales
//    coinciden con ninguna de las expresiones (googleapis.com/, timeout, ECONNRESET...).
//  - 135:41: `que = 'foto'` es un valor por omision que nadie usa (el unico que llama, uploadToDrive, siempre dice cual).
//  - 163:16: `_gen[hoja] + 1` -> `- 1`: la recarga solo compara si el contador CAMBIO (!==), y con el signo cambiado tambien cambia.
//  - 199:33, 200:7, 275:34, 294:34, 294:69: una hoja sin valores, o con relleno en vez de lista, da lo mismo (sin filas, o la primera fila libre es la 2).
//  - 247:42, 322:32, 323:48, 392:37, 393:37, 433:18, 434:27, 504:18, 505:27, 508:23: `|| ''` / `?? ''` de un dato que falta: el relleno tampoco
//    es "vendido", "cuadro", "bicicleta" ni una clave real, y un talle que no es numero da -1 igual.
//  - 267:50: `c === false`: String(false).toUpperCase() ya es 'FALSE', que tambien cuenta como celda vacia.
//  - 276:19: `i < filas.length` -> `<=`: la fila que no existe (undefined) cuenta como vacia y da la misma fila libre que el final.
//  - 296 y 297 (las dos cosas del `i > 0` de filaDeClave): con `i = -1` el resultado es 0, y 0 tambien cuenta como "ya no esta" (`!fila`).
//  - 411:12: `r2.length <= hdrs.length` agrega un '' de mas y el slice lo corta.
//  - 648:9: `fmtRequests.length` es siempre mayor que 0 (el separador de cuadros siempre esta).
//  - 669:41, 670:42, 673:46, 673:66, 677:18 (los tres: el && cambiado por || tambien), 677:51, 680:9: el codigo sin guion da la misma base con o sin la comprobacion, y las comparaciones de
//    abajo ya implican lo que sacan (si el codigo exacto no estaba, ninguno lo iguala; si empieza con el codigo con guion, comparte la base; una lista vacia
//    deja `item` sin definir y se sale igual por `!item`).
//  - 700:43: `item.proveedor || ''` -> relleno: ningun proveedor real se parece a "Stryker was here!".
//  - 704:39: `w === v` -> falso: la distancia de una palabra a si misma es 0, que tambien entra por `levenshtein <= 1`.
const assert = require('assert');
const sim = require('./simulador');
const config = require('../lib/config');
const S = require('../lib/sheets');

const fila = (o) => S.HEADERS.STOCK.map((h) => (o[h] === undefined ? '' : o[h]));
const bici = (o) => ({ tipo: 'bicicleta', marca: 'Trek', modelo: 'Marlin', numero_serie: 'S1', ubicacion: 'local', stock_actual: '1', stock_minimo: '1', estado_unidad: 'disponible', precio_costo: '100000', precio_max: '200000', ...o });
const silencio = async (fn) => { const g = { error: console.error, log: console.log }; console.error = () => {}; console.log = () => {}; try { return await fn(); } finally { Object.assign(console, g); } };

sim.correr([
  ['la fila real de una clave se busca desde la primera fila de datos: si el encabezado dice lo mismo que la clave, igual se escribe donde esta el producto', async () => {
    await sim.planilla({ STOCK: [bici({ numero_serie: 'numero_serie', stock_actual: '1' })] });
    // alguien ordeno a mano: el producto bajo una fila y el cache sigue con el numero viejo (2)
    sim.hojas.STOCK.splice(1, 0, fila(bici({ numero_serie: 'OTRO', stock_actual: '7' })));
    await silencio(async () => { assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'numero_serie', stock_actual: '5' }, 'numero_serie'), true); await sim.esperarRed(); });
    const porSerie = Object.fromEntries(sim.filas('STOCK').map((f) => [f.numero_serie, f]));
    assert.strictEqual(porSerie.numero_serie.stock_actual, '5');
    assert.strictEqual(porSerie.numero_serie._fila, 3);
    assert.strictEqual(porSerie.OTRO.stock_actual, '7');          // el de al lado, intacto
    assert.deepStrictEqual(sim.hojas.STOCK[0][3], 'numero_serie');   // y el encabezado tambien
  }],

  ['si un id de movimiento esta repetido se actualiza el PRIMERO (no el que tiene estado): solo las sesiones prefieren la fila con estado', async () => {
    const m = (estado, extra) => ({ id_movimiento: 'MOV-9', tipo: 'entrada', estado, id_producto: 'S1', numero_serie: 'S1', cantidad: '1', ...extra });
    await sim.planilla({ MOVIMIENTOS_PENDIENTES: [m('', { notas_aprobador: 'primero' }), m('pendiente', { notas_aprobador: 'segundo' })] });
    await silencio(async () => { await S.upsertRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: 'MOV-9', estado: 'aprobado' }, 'id_movimiento'); await sim.esperarRed(); });
    const f = sim.filas('MOVIMIENTOS_PENDIENTES');
    assert.deepStrictEqual(f.map((x) => [x._fila, x.notas_aprobador, x.estado]), [[2, 'primero', 'aprobado'], [3, 'segundo', 'pendiente']]);
    assert.deepStrictEqual(S.cache.movimientos.map((x) => x.estado), ['aprobado', 'pendiente']);
  }],

  ['VISTA_BICIS no junta marcas distintas aunque en mayusculas se escriban igual (la "ß" y la "ss"): cada una con su titulo', async () => {
    await sim.planilla({ STOCK: [bici({ numero_serie: 'E1', marca: 'ß', modelo: 'Uno' }), bici({ numero_serie: 'E2', marca: 'ss', modelo: 'Dos' })] });
    await silencio(async () => { await S.rebuildVistaBicis(); });
    const titulos = sim.hojas.VISTA_BICIS.filter((f) => /^🚲/.test(String(f[0]))).map((f) => f[0]);
    assert.deepStrictEqual(titulos.sort(), ['🚲  SS  —  1 unidad(es)', '🚲  SS  —  1 unidad(es)']);
  }],

  ['el recargo del proveedor: el nombre exacto gana al parecido (aunque el parecido este antes en la lista) y los espacios dobles del nombre no estorban', async () => {
    const R = config.RECARGO_PROVEEDOR, antes = { ...R };
    try {
      await sim.planilla({});
      const con = (proveedor) => { S.cache._catalogo = [{ codigo_proveedor: 'K-1', costo: '1000', proveedor, detalle_original: 'x' }]; return S.calcularPrecios('K-1').costo; };
      // 1) "abc" esta antes que "abc def", y los dos se parecen a "Abc Def": gana el exacto (30 %)
      R.abc = 0.1; R['abc def'] = 0.3;
      assert.strictEqual(con('Abc Def'), 1300);
      assert.strictEqual(con('Abc Ghi'), 1100);   // sin exacto, el parecido (la palabra "abc" esta)
      delete R.abc; delete R['abc def'];
      // 2) un nombre de la lista con dos espacios seguidos: sus palabras se separan igual (y "dosx" esta a una letra de "dos")
      R['uno  dos'] = 0.5;
      assert.strictEqual(con('Uno Dosx'), 1500);
      delete R['uno  dos'];
      // 3) un proveedor del catalogo con dos espacios seguidos no tiene palabras vacias que se parezcan a una letra suelta
      R.q = 0.7;
      assert.strictEqual(con('Mmm  Nnn'), 1000);
      assert.strictEqual(con('Mmm Q'), 1700);     // con una palabra de una letra de verdad, si
    } finally { for (const k of Object.keys(R)) delete R[k]; Object.assign(R, antes); }
  }],

  ['codigos parecidos del catalogo: entre los normales gana el mas corto, aunque tenga letras que en mayusculas se hacen dos (la "ß")', async () => {
    await sim.planilla({});
    const largo = { codigo_proveedor: 'ab-123', costo: '1000', proveedor: 'Otro', detalle_original: 'largo' };
    const corto = { codigo_proveedor: 'ab-ßß', costo: '1000', proveedor: 'Otro', detalle_original: 'corto' };
    for (const orden of [[corto, largo], [largo, corto]]) {
      S.cache._catalogo = orden;
      assert.strictEqual(S.calcularPrecios('ab-').codigo_usado, 'ab-ßß');
    }
  }],
]);
