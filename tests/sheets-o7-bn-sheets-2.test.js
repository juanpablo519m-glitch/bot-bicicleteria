'use strict';
// lib/sheets.js, LAS MARCAS DE STRYKER Y LO QUE SE SACO EN VEZ DE MARCAR (ola 5, 22/11/2026, o7-bn-sheets).
// Una marca ("// Stryker disable next-line <Mutador>: <por que>") saca mutantes de la medicion: vale SOLO para un mutante equivalente, uno por uno, y nunca
// puede tapar de paso uno que las pruebas SI atrapan (este bot esta en uso y toca el stock). Por eso lib/sheets.js hoy NO lleva ninguna: los 38 equivalentes
// que habia (los "|| ''" que dan lo mismo con el relleno, "|| []" de una hoja sin valores, "rows.length < 2", "c === false", "i < filas.length",
// "i > 0", "r2.length < hdrs.length", "fmtRequests.length", "candidatos.length", "w === v", "que = 'foto'" y el contador "+ 1") se SACARON del codigo, que daba lo
// mismo sin ellos. Esta suite frena si aparece una marca que no este en INVENTARIO (con su renglon y su motivo), y prueba lo que cambio al sacarlos
// (una hoja sin "values", la primera fila libre, la fila de una clave, las hojas sin cache, los codigos parecidos del catalogo). Planilla de mentira
// (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/sheets-o7-bn-sheets-2.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sim = require('./simulador');
const S = require('../lib/sheets');
const axios = require('axios');

// por archivo: [mutadores, como empieza el renglon marcado]. Hoy ninguna.
const INVENTARIO = { 'sheets.js': [] };

/** Las marcas de un texto: { marcas: [{ renglon, mutadores, motivo, sigue }], problemas }. Bien puesta: su propio renglon, "next-line", mutadores, motivo de 40 letras o mas, codigo abajo. */
function marcasDe(texto) {
  const lineas = String(texto).split(/\r?\n/), marcas = [], problemas = [];
  lineas.forEach((l, i) => {
    if (!/Stryker\s+(disable|restore)/i.test(l)) return;
    const m = /^\s*\/\/ Stryker disable next-line ([A-Za-z]+(?:,[A-Za-z]+)*): (.+)$/.exec(l);
    const sigue = String(lineas[i + 1] || '').trim();
    if (!m || m[2].trim().length < 40 || !sigue || sigue.startsWith('//')) { problemas.push({ renglon: i + 1, texto: l.trim().slice(0, 80) }); return; }
    marcas.push({ renglon: i + 1, mutadores: m[1].split(','), motivo: m[2].trim(), sigue });
  });
  return { marcas, problemas };
}
const silencio = async (fn) => { const g = { error: console.error, log: console.log }, e = []; console.error = (...a) => e.push(a.join(' ')); console.log = () => {}; try { await fn(); } finally { Object.assign(console, g); } return e; };
/** Hace que la lectura de esas hojas llegue sin "values" (como la manda Google con una hoja vacia) o con lo que se pida. */
async function conLectura(patron, respuesta, fn) {
  const get = axios.get;
  axios.get = async (u, o) => (patron.test(u) ? { data: respuesta } : get(u, o));
  try { return await fn(); } finally { axios.get = get; }
}

sim.correr([
  ['las marcas de Stryker de lib/sheets.js son EXACTAMENTE las del inventario (hoy ninguna), bien puestas, equivalentes y con su motivo', async () => {
    const { marcas, problemas } = marcasDe(fs.readFileSync(path.join(__dirname, '..', 'lib', 'sheets.js'), 'utf8'));
    assert.deepStrictEqual(problemas, []);
    const esperadas = INVENTARIO['sheets.js'];
    assert.deepStrictEqual(marcas.map((m) => m.mutadores), esperadas.map(([m]) => m), 'los mutadores de sus marcas');
    marcas.forEach((m, i) => assert.ok(m.sigue.startsWith(esperadas[i][1]), `marca ${i + 1}: el renglon de abajo es "${m.sigue.slice(0, 80)}"`));
    assert.ok(marcas.every((m) => /^equivalente: /.test(m.motivo)), 'cada motivo empieza diciendo que es equivalente');
  }],

  ['la marca mal puesta se nota: sin motivo, de bloque o arriba de un comentario', async () => {
    assert.strictEqual(marcasDe('// Stryker disable next-line StringLiteral: corto\nx').problemas.length, 1);
    assert.strictEqual(marcasDe('// Stryker disable StringLiteral: un bloque entero sin ser de un solo renglon\nx').problemas.length, 1);
    assert.strictEqual(marcasDe('// Stryker disable next-line StringLiteral: equivalente: un motivo largo, de mas de cuarenta letras\n// otro comentario').problemas.length, 1);
    assert.strictEqual(marcasDe('// Stryker disable next-line StringLiteral: equivalente: un motivo largo, de mas de cuarenta letras\nx = 1;').marcas.length, 1);
  }],

  ['loadSheet con una hoja vacia (Google no manda "values"), con solo el encabezado, y con datos: [] , [] y las filas', async () => {
    await sim.planilla({});
    await conLectura(/values\/USUARIOS!/, {}, async () => { assert.deepStrictEqual(await S.loadSheet('USUARIOS'), []); });
    await conLectura(/values\/USUARIOS!/, { values: [['telegram_id', 'nombre']] }, async () => { assert.deepStrictEqual(await S.loadSheet('USUARIOS'), []); });
    await conLectura(/values\/USUARIOS!/, { values: [] }, async () => { assert.deepStrictEqual(await S.loadSheet('USUARIOS'), []); });
    await conLectura(/values\/USUARIOS!/, { values: [['telegram_id', 'nombre'], ['7', 'Ana'], null, ['8']] }, async () => {
      assert.deepStrictEqual(await S.loadSheet('USUARIOS'), [
        { _rowNum: 2, telegram_id: '7', nombre: 'Ana' }, { _rowNum: 3, telegram_id: '', nombre: '' }, { _rowNum: 4, telegram_id: '8', nombre: '' }]);
    });
  }],

  ['la primera fila libre: hoja sin "values" o solo con encabezado -> la 2; con datos seguidos -> la siguiente; con un hueco -> el hueco; el encabezado nunca cuenta', async () => {
    await sim.planilla({});
    const libre = async (values) => {
      let fila;
      await conLectura(/values\/COMPRAS!A:/, values === undefined ? {} : { values }, async () => {
        await silencio(async () => { S.appendRow('COMPRAS', { tipo: 'bicicleta' }); await sim.esperarRed(); });
      });
      fila = sim.hojas.COMPRAS.findIndex((f, i) => i > 0 && f[1] === 'bicicleta') + 1;
      sim.hojas.COMPRAS = [sim.hojas.COMPRAS[0]];
      return fila;
    };
    assert.strictEqual(await libre(undefined), 2);
    assert.strictEqual(await libre([['fecha']]), 2);
    assert.strictEqual(await libre([['fecha'], ['x']]), 3);
    assert.strictEqual(await libre([['fecha'], ['x'], ['y']]), 4);
    assert.strictEqual(await libre([['fecha'], ['x'], [], ['z']]), 3);          // el hueco del medio
    assert.strictEqual(await libre([['fecha'], ['x'], [false, 'FALSE'], ['z']]), 3);   // solo casillas destildadas
    assert.strictEqual(await libre([[], ['x']]), 3);                            // el encabezado vacio no cuenta como hueco (se empieza en la 2)
  }],

  ['la fila de una clave: sin "values" no esta; en la fila del cache se queda; movida, se busca; el encabezado no cuenta; celdas nulas o vacias no coinciden', async () => {
    await sim.planilla({ STOCK: [{ tipo: 'bicicleta', marca: 'Trek', modelo: 'M', numero_serie: 'S1', stock_actual: '1' }] });
    const escribe = async () => (await silencio(async () => { assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'S1', stock_actual: '9' }, 'numero_serie'), true); await sim.esperarRed(); }));
    // la hoja ya no tiene valores (se vacio a mano): no se escribe nada y se dice
    const copia = JSON.stringify(sim.hojas.STOCK);
    let errores = await conLectura(/values\/STOCK!D:D/, {}, escribe);
    assert.ok(errores.some((e) => /ya no está en la planilla/.test(e)), errores.join('|'));
    assert.strictEqual(JSON.stringify(sim.hojas.STOCK), copia);
    // celdas nulas, vacias y el encabezado: ninguna es la clave
    errores = await conLectura(/values\/STOCK!D:D/, { values: [['numero_serie'], null, [null], [''], []] }, escribe);
    assert.ok(errores.some((e) => /ya no está en la planilla/.test(e)));
    // la clave en la fila 2 del cache (misma que la de la planilla): se escribe ahi
    await sim.planilla({ STOCK: [{ tipo: 'bicicleta', marca: 'Trek', modelo: 'M', numero_serie: 'S1', stock_actual: '1' }] });
    await escribe();
    assert.strictEqual(sim.filas('STOCK')[0].stock_actual, '9');
    // movida a la fila 3 (alguien inserto una arriba): se encuentra en la 3
    await sim.planilla({ STOCK: [{ tipo: 'bicicleta', marca: 'Trek', modelo: 'M', numero_serie: 'S1', stock_actual: '1' }] });
    sim.hojas.STOCK.splice(1, 0, S.HEADERS.STOCK.map((h) => (h === 'numero_serie' ? 'OTRA' : '')));
    await escribe();
    assert.deepStrictEqual(sim.filas('STOCK').map((f) => [f.numero_serie, f.stock_actual]), [['OTRA', ''], ['S1', '9']]);
    // una clave numerica en la planilla (Google la manda como numero) y con espacios
    await sim.planilla({ STOCK: [{ tipo: 'bicicleta', marca: 'Trek', modelo: 'M', numero_serie: '123', stock_actual: '1' }] });
    sim.hojas.STOCK[1][3] = 123;
    await silencio(async () => { await S.upsertRow('STOCK', { numero_serie: ' 123 ', stock_actual: '5' }, 'numero_serie'); await sim.esperarRed(); });
    assert.strictEqual(sim.filas('STOCK')[0].stock_actual, '5');
  }],

  ['actualizar una hoja SIN cache (HISTORIAL, COMPRAS...): no hay filas que buscar, no escribe nada y lo dice; y SESIONES sin cache cargado agrega la sesion', async () => {
    await sim.planilla({});
    const antes = JSON.stringify(sim.hojas.HISTORIAL);
    const errores = await silencio(async () => { assert.strictEqual(await S.upsertRow('HISTORIAL', { id_movimiento: 'MOV-1', estado: 'aprobado' }, 'id_movimiento'), false); await sim.esperarRed(); });
    assert.ok(errores.some((e) => /\[upsert\] HISTORIAL: no hay fila con id_movimiento=MOV-1/.test(e)));
    assert.strictEqual(JSON.stringify(sim.hojas.HISTORIAL), antes);
    await silencio(async () => { assert.strictEqual(await S.upsertRow('SESIONES', { telegram_id: '55', estado: 'x', datos: '{}', ts: '1' }, 'telegram_id'), true); await sim.esperarRed(); });
    assert.strictEqual(sim.filas('SESIONES').filter((f) => f.telegram_id === '55').length, 1);
  }],

  ['una clave que en el cache es un numero, o nula, o con espacios: se encuentra la correcta y las nulas no coinciden con "null"', async () => {
    await sim.planilla({ USUARIOS: [{ telegram_id: '100', nombre: 'Ana', rol: 'empleado', activo: 'TRUE' }] });
    S.cache.usuarios.push({ _rowNum: 3, telegram_id: null, nombre: 'Nula' }, { _rowNum: 4, nombre: 'SinId' });
    const errores = await silencio(async () => { assert.strictEqual(await S.upsertRow('USUARIOS', { telegram_id: 'null', nombre: 'X' }, 'telegram_id'), false); });
    assert.ok(errores.some((e) => /no hay fila con telegram_id=null/.test(e)));
    assert.strictEqual(await silencio(async () => { assert.strictEqual(await S.upsertRow('USUARIOS', { telegram_id: ' 100 ', nombre: 'Ana B' }, 'telegram_id'), true); await sim.esperarRed(); }).then(() => S.cache.usuarios[0].nombre), 'Ana B');
  }],

  ['los codigos parecidos del catalogo: con guion, los que EMPIEZAN con el (misma base); sin guion, solo los de esa base despues de un guion (no los que solo empiezan igual)', async () => {
    await sim.planilla({});
    const fila = (codigo, costo = '1000') => ({ codigo_proveedor: codigo, costo, proveedor: 'Otro', detalle_original: codigo });
    const con = (codigos, buscado) => { S.cache._catalogo = codigos.map((c) => fila(c)); const r = S.calcularPrecios(buscado); return r && r.codigo_usado; };
    assert.strictEqual(con(['AB-12', 'ABC-1'], 'ab'), 'AB-12');                  // ABC-1 no es de la base "ab"
    assert.strictEqual(con(['ABC-1'], 'ab'), null);
    assert.strictEqual(con(['AB'], 'AB'), 'AB');                                  // el exacto
    assert.strictEqual(con(['AB-12', 'ZAB-13'], 'ab-1'), 'AB-12');                // empieza con ab-1
    assert.strictEqual(con(['ZAB-13', 'AB-2'], 'ab-1'), null);                    // ni ZAB-13 (no empieza igual) ni AB-2 (otro sufijo)
    assert.strictEqual(con(['AB_12'], 'ab-12'), 'AB_12');                         // el guion bajo es un guion
    assert.strictEqual(con(['AB-1-H2', 'AB-1-3'], 'ab-1'), 'AB-1-3');            // el "especial" (h + letras o numeros) va despues
    assert.strictEqual(con(['AB-22', 'AB-1'], 'ab-'), 'AB-1');                   // sin exacto "ab-", el parecido mas corto
    assert.strictEqual(con([], 'ab-1'), null);                                    // sin catalogo
    assert.strictEqual(con(['X-1'], ' '), null);                                   // un codigo en blanco no encuentra a nadie
  }],

  ['calcularPrecios: el proveedor que falta o el que se parece a una palabra suelta; los recargos de la lista no se aplican a un nombre en blanco', async () => {
    await sim.planilla({});
    const R = require('../lib/config').RECARGO_PROVEEDOR, antes = { ...R };
    try {
      R['stryker was here!'] = 0.9; R['dos palabras'] = 0.8;
      const con = (proveedor) => { S.cache._catalogo = [{ codigo_proveedor: 'K-1', costo: '1000', proveedor, detalle_original: 'x' }]; return S.calcularPrecios('K-1').costo; };
      assert.strictEqual(con(undefined), 1000);        // sin proveedor: sin recargo
      assert.strictEqual(con(''), 1000);
      assert.strictEqual(con('dos palabras'), 1800);            // exacto
      assert.strictEqual(con('dos palabrax'), 1800);           // parecido (una letra de distancia)
      assert.strictEqual(con('dos zzzzzzz'), 1000);          // una palabra igual y la otra lejos: no se parece
    } finally { for (const k of Object.keys(R)) delete R[k]; Object.assign(R, antes); }
  }],
]);
