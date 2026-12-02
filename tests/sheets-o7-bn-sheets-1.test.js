'use strict';
// lib/sheets.js, FILAS INCOMPLETAS (ola 5, 21/11/2026, o7-bn-sheets). Google OMITE las celdas vacias del final de cada fila: una bici sin modelo, un renglon del
// catalogo sin costo o una fila de STOCK de dos datos llegan mas cortas que el encabezado. loadSheet rellena con '' cada campo QUE EL ENCABEZADO NOMBRA, pero una
// hoja a la que le falte una columna (o un cache sin cargar todavia) deja el campo en undefined. Estas pruebas dejan escrito por que se pudieron sacar de
// lib/sheets.js los valores por omision (|| '', || [], || 0, || 1, || TEXTO_FALLO_DRIVE.foto) sin que un .trim() sobre undefined tire el bot: se arma la planilla
// con las filas incompletas que Google manda de verdad y se mira que nada falle y que el resultado sea el correcto. Planilla de mentira (tests/simulador.js);
// todo inventado. Correr desde bot-node:  node tests/sheets-o7-bn-sheets-1.test.js
const assert = require('assert');
const sim = require('./simulador');
const config = require('../lib/config');
const S = require('../lib/sheets');
const axios = require('axios');

// ANTES de que nadie cargue la planilla: el catalogo todavia no se leyo y calcularPrecios no tira (cache._catalogo nace como lista vacia)
const _antesDeCargar = { catalogo: S.cache._catalogo, precio: S.calcularPrecios('K-1'), sinCodigo: S.calcularPrecios('') };

/** Corre `fn` sin ruido y devuelve lo que salio por console.error (un error tragado por un catch tambien cuenta como falla de la prueba). */
async function anotandoErrores(fn) {
  const g = { error: console.error, log: console.log }, errores = [];
  console.error = (...a) => errores.push(a.join(' ')); console.log = () => {};
  try { await fn(); } finally { Object.assign(console, g); }
  return errores;
}
/** Una fila tal como la manda Google: solo hasta la ultima celda con dato (el resto de las columnas no viene). */
const corta = (hoja, o) => { const h = S.HEADERS[hoja]; const f = h.map((k) => (o[k] === undefined ? '' : o[k])); while (f.length && f[f.length - 1] === '') f.pop(); return f; };

sim.correr([
  ['antes de leer la planilla: el catalogo es una lista vacia y calcularPrecios devuelve null sin tirar; sin codigo, tambien', async () => {
    assert.ok(Array.isArray(_antesDeCargar.catalogo));
    assert.strictEqual(_antesDeCargar.precio, null);
    assert.strictEqual(_antesDeCargar.sinCodigo, null);
  }],

  ['la lectura rellena con vacio cada campo que el encabezado nombra: una bici de dos datos queda con modelo, serie y ubicacion en "" (nunca undefined)', async () => {
    await sim.planilla({ STOCK: [corta('STOCK', { tipo: 'bicicleta', marca: 'Trek' })] });
    const p = S.cache.stock[0];
    for (const h of S.HEADERS.STOCK) assert.strictEqual(typeof p[h], 'string', `${h} tiene que ser texto`);
    assert.strictEqual(p.modelo, '');
    assert.strictEqual(p._rowNum, 2);
  }],

  ['VISTA_BICIS con bicis incompletas (sin modelo, con el modelo en blanco, sin marca, sin nada): no tira, las incompletas no figuran y las completas si', async () => {
    await sim.planilla({ STOCK: [
      corta('STOCK', { tipo: 'bicicleta', marca: 'Trek' }),                                               // sin modelo (la fila termina en la marca)
      corta('STOCK', { tipo: 'bicicleta', marca: 'Trek', modelo: '   ', numero_serie: 'S2', stock_actual: '1' }),   // modelo en blanco
      corta('STOCK', { tipo: 'bicicleta', modelo: 'Sin marca', numero_serie: 'S3', stock_actual: '1' }),   // sin marca
      corta('STOCK', { tipo: 'bicicleta' }),                                                              // solo el tipo
      corta('STOCK', { tipo: 'bicicleta', marca: 'Trek', modelo: 'Marlin', numero_serie: 'S5', stock_actual: '1' }),
      corta('STOCK', { tipo: 'cuadro', numero_serie: 'C1', stock_actual: '1' }),                          // un cuadro sin marca ni talle
    ] });
    const errores = await anotandoErrores(async () => { await S.rebuildVistaBicis(); });
    assert.deepStrictEqual(errores, []);
    const v = sim.hojas.VISTA_BICIS.map((f) => String(f[0] || ''));
    assert.ok(v.includes('🚲  TREK  —  1 unidad(es)'));
    assert.ok(v.includes('S5'));
    assert.ok(!v.includes('S2') && !v.includes('S3'));
    assert.ok(v.includes('C1'));
  }],

  ['VISTA_BICIS con un cuadro sin marca ni talle y otro con talle: no tira y los ordena (el talle sin dato va al final)', async () => {
    await sim.planilla({ STOCK: [
      corta('STOCK', { tipo: 'bicicleta', marca: 'Trek', modelo: 'Marlin', numero_serie: 'S1', stock_actual: '1' }),   // (sin ninguna bici la hoja no se arma)
      corta('STOCK', { tipo: 'cuadro', numero_serie: 'C1', stock_actual: '1' }),
      corta('STOCK', { tipo: 'cuadro', marca: 'Vairo', numero_serie: 'C2', talle: 'L', stock_actual: '1' }),
    ] });
    assert.deepStrictEqual(await anotandoErrores(async () => { await S.rebuildVistaBicis(); }), []);
    const v = sim.hojas.VISTA_BICIS.map((f) => String(f[0] || ''));
    assert.ok(v.indexOf('C2') > 0 && v.indexOf('C2') < v.indexOf('C1'), JSON.stringify(v));
  }],

  ['ordenar STOCK con filas incompletas (sin marca, sin modelo, sin precio, el tipo vacio): no tira, nada queda undefined y el orden es el de siempre', async () => {
    await sim.planilla({ STOCK: [
      corta('STOCK', { tipo: 'bicicleta', marca: 'Zeta', modelo: 'A', numero_serie: 'Z1', stock_actual: '1' }),
      corta('STOCK', { numero_serie: 'N1', stock_actual: '1' }),                               // sin tipo, sin marca
      corta('STOCK', { tipo: 'bicicleta', numero_serie: 'N2', stock_actual: '1' }),            // sin marca, sin modelo
      corta('STOCK', { tipo: 'bicicleta', marca: 'Alfa', modelo: 'B', numero_serie: 'A1', stock_actual: '1' }),
      corta('STOCK', { tipo: 'cuadro', numero_serie: 'C1', stock_actual: '1' }),
    ] });
    const errores = await anotandoErrores(async () => { await S.sortStock(); await sim.esperarRed(); });
    assert.deepStrictEqual(errores, []);
    // la "marca" vacia tiene 2 filas: va antes que las marcas de una; los cuadros, al final
    assert.deepStrictEqual(sim.filas('STOCK').map((f) => f.numero_serie), ['N1', 'N2', 'A1', 'Z1', 'C1']);
  }],

  ['calcularPrecios con renglones incompletos del catalogo: sin costo, sin proveedor, sin detalle, o sin la columna del codigo: nunca tira', async () => {
    await sim.planilla({});
    const cargar = async (encabezado, filas) => { sim.hojas.CATALOGO_PROVEEDORES = [encabezado, ...filas]; await S.refreshCache(); await sim.esperarRed(); };
    const enc = ['codigo_proveedor', 'detalle_original', 'costo', 'proveedor'];
    await anotandoErrores(async () => {
      await cargar(enc, [
        ['K-1', 'detalle', '1000'],          // completo hasta el costo; falta el proveedor
        ['K-2'],                              // solo el codigo
        ['K-3-H', '', '2000', 'Otro'],
        ['K-3', '', ''],                      // el costo en blanco
        ['', '', '5000'],                     // sin codigo
        ['K-6-X'],                            // un parecido de K-6 sin costo
        ['K-6-XY', 'largo', '3000'],
      ]);
    });
    assert.strictEqual(S.cache._catalogo.length, 7);
    for (const r of S.cache._catalogo) for (const h of enc) assert.strictEqual(typeof r[h], 'string');
    const errores = await anotandoErrores(async () => {
      assert.strictEqual(S.calcularPrecios('K-1').costo, 1000);
      assert.strictEqual(S.calcularPrecios('K-1').proveedor, '');          // el proveedor que falta no tira
      assert.strictEqual(S.calcularPrecios('K-2'), null);                   // sin costo
      assert.strictEqual(S.calcularPrecios('K-3'), null);                   // costo en blanco
      assert.strictEqual(S.calcularPrecios('K-6'), null);                   // el parecido elegido (el mas corto) no tiene costo
      assert.strictEqual(S.calcularPrecios('K-7'), null);                   // ni parecidos ni nada
    });
    assert.deepStrictEqual(errores, []);
  }],

  ['calcularPrecios con un catalogo cuya hoja NO tiene la columna del codigo ni la del costo (campos undefined): devuelve null, no tira', async () => {
    await sim.planilla({});
    const errores = await anotandoErrores(async () => {
      sim.hojas.CATALOGO_PROVEEDORES = [['otra', 'cosa'], ['K-1-A', 'x'], ['K-1', 'y']];
      await S.refreshCache(); await sim.esperarRed();
      assert.strictEqual(S.cache._catalogo[0].codigo_proveedor, undefined);
      for (const cod of ['K-1', 'K-1-A', 'K', 'ZZ']) assert.strictEqual(S.calcularPrecios(cod), null);
    });
    assert.deepStrictEqual(errores, []);
  }],

  ['si la hoja del catalogo falla al leerla, el catalogo que ya habia no se pierde y calcularPrecios sigue andando', async () => {
    await sim.planilla({ CATALOGO_PROVEEDORES: [{ codigo_proveedor: 'K-1', detalle_original: 'x', costo: '1000', proveedor: 'Otro' }] });
    assert.strictEqual(S.calcularPrecios('K-1').costo, 1000);
    sim.fallarLectura.add('CATALOGO_PROVEEDORES');
    await anotandoErrores(async () => { await S.refreshCache(); await sim.esperarRed(); });
    assert.strictEqual(S.calcularPrecios('K-1').costo, 1000);
  }],

  ['agregar una fila con el cache de filas cortas, o vacio: la fila provisoria es la siguiente a la mayor (la 2 si no habia ninguna) y nunca NaN', async () => {
    await sim.planilla({});
    const antes = await anotandoErrores(async () => { await S.appendRow('STOCK', { tipo: 'bicicleta', marca: 'Trek', numero_serie: 'P1' }); });
    assert.deepStrictEqual(antes, []);
    const p1 = S.cache.stock.find((p) => p.numero_serie === 'P1');
    assert.ok(p1._rowNum === 2 || p1._rowNum === 3, 'provisoria ' + p1._rowNum);
    await sim.esperarRed();
    assert.strictEqual(Number.isInteger(p1._rowNum), true);
    await sim.planilla({ STOCK: [corta('STOCK', { tipo: 'bicicleta', marca: 'Trek' }), corta('STOCK', { tipo: 'bicicleta' })] });
    await S.appendRow('STOCK', { tipo: 'bicicleta', marca: 'Trek', modelo: 'Marlin', numero_serie: 'P2' });
    assert.strictEqual(S.cache.stock.find((p) => p.numero_serie === 'P2')._rowNum, 4);   // la siguiente a la mayor (3)
    await sim.esperarRed();
  }],

  ['la subida a Drive que falla avisa con el texto de la FOTO o de la FACTURA segun el nombre del archivo (el tipo no puede ser otro)', async () => {
    await sim.planilla({});
    const get = axios.get;
    const ok = (u, o) => (String(u).includes('api.telegram.org/file') ? Promise.reject(new Error('sin archivo')) : get(u, o));
    axios.get = ok;
    try {
      await anotandoErrores(async () => {
        assert.strictEqual(await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/f/a.jpg', 'producto_X1.jpg', 'image/jpeg'), null);
        assert.strictEqual(await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/f/b.pdf', 'factura_1.pdf', 'application/pdf'), null);
        await sim.esperarRed();
      });
    } finally { axios.get = get; }
    const textos = sim.telegram.enviados.map((m) => String(m.text || ''));
    assert.ok(textos.some((t) => t.includes('La foto no se guardó en Drive')), 'falta el aviso de la foto');
    assert.ok(textos.some((t) => t.includes('La factura no se guardó en Drive')), 'falta el aviso de la factura');
    assert.ok(!textos.some((t) => t.startsWith('undefined')));
  }],
]);
