'use strict';
// lib/venta-descripcion.js: que producto y cuantos dice la descripcion de "Registrar venta" del menu (ronda 3 de la auditoria del stock, 24/11/2026: el numero del
// principio es cantidad solo si con el resto queda UN producto; "dos", "tres"... se leen; un numero que tambien puede ser un rodado se pregunta). Las pruebas de
// productoDeLaVenta vinieron de stock-movimientos.test.js (la funcion se mudo aca). Planilla de mentira (tests/simulador.js); todo inventado.
// Correr desde bot-node:  node tests/correr.js venta-descripcion
const { sim, assert, bici, acc, persona } = require('./ayudas');
const V = require('../lib/venta-descripcion');

sim.correr([
  ['numeroDelPrincipio: "3 Bell" / "12x Bell" / "2 x Bell" / "dos Bell" (en palabras, con o sin tilde); sin numero adelante, o solo un numero, null', () => {
    assert.deepStrictEqual(V.numeroDelPrincipio('3 Bell Casco Sport'), { numero: 3, resto: 'Bell Casco Sport', enPalabras: false });
    assert.deepStrictEqual(V.numeroDelPrincipio('  12x Bell Casco'), { numero: 12, resto: 'Bell Casco', enPalabras: false });
    assert.deepStrictEqual(V.numeroDelPrincipio('2 x Bell'), { numero: 2, resto: 'Bell', enPalabras: false });
    assert.deepStrictEqual(V.numeroDelPrincipio('0 Bell'), { numero: 0, resto: 'Bell', enPalabras: false });
    assert.deepStrictEqual(V.numeroDelPrincipio('3 xtreme bikes'), { numero: 3, resto: 'xtreme bikes', enPalabras: false });
    assert.deepStrictEqual(V.numeroDelPrincipio('dos Bell Casco Sport'), { numero: 2, resto: 'Bell Casco Sport', enPalabras: true });
    assert.deepStrictEqual(V.numeroDelPrincipio('Tres x Bell'), { numero: 3, resto: 'Bell', enPalabras: true });
    assert.deepStrictEqual(V.numeroDelPrincipio('DÓS Bell'), { numero: 2, resto: 'Bell', enPalabras: true });
    for (const [palabra, n] of Object.entries({ un: 1, una: 1, uno: 1, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 }))
      assert.strictEqual(V.numeroDelPrincipio(`${palabra} Bell`).numero, n, palabra);
    assert.strictEqual(V.numeroDelPrincipio('Bell Casco Sport'), null, 'la primera palabra no es un numero');
    assert.strictEqual(V.numeroDelPrincipio('docena de Bell'), null);
    assert.strictEqual(V.numeroDelPrincipio('Raleigh Mojave 29'), null, 'un numero al final es del nombre');
    assert.strictEqual(V.numeroDelPrincipio('3'), null, 'solo un numero: no hay que vender');
  }],

  ['productoDeLaVenta: marca y modelo como PALABRAS enteras ("Raleigh M" no es "Raleigh Mojave 29"), o la serie como palabra; con cero o varios, null; solo a la venta, con serie y del tipo pedido', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [
      bici({ numero_serie: 'B01', marca: 'Raleigh', modelo: 'M' }), bici({ numero_serie: 'B02', marca: 'Giant', modelo: 'Talon 29' }),
      bici({ numero_serie: 'B03', marca: 'Trek', modelo: 'Marlin' }), bici({ numero_serie: 'B04', marca: 'Trek', modelo: 'Marlin' }),
      bici({ numero_serie: 'B05', marca: 'Cube', modelo: 'Aim', stock_actual: 0, estado_unidad: 'vendido' }),
      acc({ numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport' }), acc({ numero_serie: '', marca: 'Bell', modelo: 'Timbre' }), acc({ numero_serie: 'A02', marca: '', modelo: 'Luz' })] });
    const hay = (tipo, texto) => { const p = V.productoDeLaVenta(tipo, texto); return p && p.numero_serie; };
    assert.strictEqual(hay('bicicleta', 'Raleigh Mojave 29 usada'), null, 'la "M" no es una palabra de la descripcion');
    assert.strictEqual(hay('bicicleta', 'Raleigh M usada'), 'B01');
    assert.strictEqual(hay('bicicleta', 'raleigh m'), 'B01', 'sin mayusculas');
    assert.strictEqual(hay('bicicleta', 'Giant Talon'), null, 'falta una palabra del modelo ("29")');
    assert.strictEqual(hay('bicicleta', 'la Giant Talon 29 roja'), 'B02');
    assert.strictEqual(hay('bicicleta', 'Trek Marlin'), null, 'dos iguales: no se adivina');
    assert.strictEqual(hay('bicicleta', 'Trek Marlin B04'), 'B04', 'la serie sola alcanza... y desempata solo si es unica');
    assert.strictEqual(hay('bicicleta', 'Cube Aim'), null, 'ya vendida');
    assert.strictEqual(hay('accesorio', 'Raleigh M'), null, 'una bici no se vende como accesorio');
    assert.strictEqual(hay('bicicleta', 'Bell Casco Sport'), null, 'ni un accesorio como bicicleta');
    assert.strictEqual(hay('accesorio', 'Bell Casco Sport'), 'A01');
    assert.strictEqual(hay('accesorio', 'Bell Timbre'), null, 'sin serie no hay como bajarle el stock');
    assert.strictEqual(hay('accesorio', 'Luz'), null, 'sin marca no cuenta');
    assert.strictEqual(hay('accesorio', 'a02'), 'A02', 'por la serie, aunque no tenga marca');
    assert.strictEqual(hay('accesorio', ''), null);
  }],

  ['leerVenta: el numero del principio es cantidad solo si con el resto queda UN producto; en palabras se lee; uno que puede ser rodado se PREGUNTA (salvo que no pueda ser cantidad)', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [
      acc({ numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', stock_actual: 5 }),
      acc({ numero_serie: 'A07', marca: 'Kenda', modelo: 'Camara', stock_actual: 30 }),
      acc({ numero_serie: 'A08', marca: 'Kenda', modelo: 'Cubierta', stock_actual: 10, rodado: 29 }),
      acc({ numero_serie: 'A09', marca: 'Shimano', modelo: '105', stock_actual: 3 }),
      acc({ numero_serie: 'A10', marca: 'Wtb', modelo: 'Llanta', stock_actual: 40, rodado: ' 18 ' }),
      acc({ numero_serie: 'A11', marca: 'Zefal', modelo: 'Inflador', stock_actual: 40 }),
      bici({ numero_serie: 'B01', marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 29 })] });
    const lee = (tipo, texto) => { const l = V.leerVenta(tipo, texto); return l.duda ? `duda ${l.producto.numero_serie} ${l.numero}` : `${l.producto ? l.producto.numero_serie : '-'} x${l.cantidad}`; };
    assert.strictEqual(lee('accesorio', 'Bell Casco Sport'), 'A01 x1');
    assert.strictEqual(lee('accesorio', '3 Bell Casco Sport'), 'A01 x3');
    assert.strictEqual(lee('accesorio', 'dos Bell Casco Sport'), 'A01 x2', 'en palabras');
    assert.strictEqual(lee('accesorio', '9 Bell Casco Sport'), 'A01 x9', 'mas de las que hay: la cantidad igual (la pantalla la pregunta)');
    assert.strictEqual(lee('accesorio', '26 Camara Kenda'), 'duda A07 26', '¿26 camaras o la camara rodado 26? se pregunta');
    assert.strictEqual(lee('accesorio', '26 Kenda Cubierta'), 'A08 x1', 'hay 10: 26 no puede ser la cantidad, es el rodado');
    assert.strictEqual(lee('accesorio', '18 Wtb Llanta'), 'duda A10 18', 'un numero que es SU rodado, aunque no sea de los comunes');
    assert.strictEqual(lee('accesorio', '18 Zefal Inflador'), 'A11 x18', 'ni rodado comun ni el suyo: cantidad');
    assert.strictEqual(lee('accesorio', 'veintiseis Camara Kenda'), 'A07 x1', 'una palabra que no es numero no cuenta');
    assert.strictEqual(lee('accesorio', 'dos Camara Kenda'), 'A07 x2', 'en palabras nunca es un rodado');
    assert.strictEqual(lee('bicicleta', '29 Raleigh Mojave 2.0'), 'B01 x1', 'una bici es una sola: el 29 es el rodado');
    assert.strictEqual(lee('bicicleta', '2 Raleigh Mojave 2.0'), 'B01 x2', 'dos bicis: la cantidad (la pantalla la frena)');
    assert.strictEqual(lee('accesorio', '105 Shimano'), 'A09 x1', 'el numero es parte del nombre: sin el no hay producto');
    assert.strictEqual(lee('accesorio', '2 Shimano 105'), 'A09 x2');
    assert.strictEqual(lee('accesorio', '3 Casco inexistente'), '- x3', 'sin producto: el numero queda (solo se usa para frenar un 0)');
    assert.strictEqual(lee('accesorio', 'Casco inexistente'), '- x1');
  }],

  ['nombreCorto: "Marca Modelo" sin huecos; los rodados que se preguntan', () => {
    assert.strictEqual(V.nombreCorto({ marca: 'Bell', modelo: 'Casco Sport' }), 'Bell Casco Sport');
    assert.strictEqual(V.nombreCorto({ marca: 'Bell', modelo: '' }), 'Bell');
    assert.strictEqual(V.nombreCorto({ modelo: 'Luz' }), 'Luz');
    assert.deepStrictEqual([...V.RODADOS], [12, 14, 16, 20, 24, 26, 27, 28, 29]);
  }],
]);
