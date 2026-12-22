'use strict';
// LO QUE DEVUELVE LA IA SE REVISA ANTES DE COMPRAS (auditoria del bot en uso, 21/12/2026, punto 8): una cantidad "-3" o "2 cajas" se guardaba tal cual, sin marca se leia
// "undefined" y un null en la lista dejaba al bot callado. Todo de mentira (tests/simulador.js).
const assert = require('assert');
const sim = require('./simulador');
const { persona, como, sesionDe } = require('./ayudas');
const { revisarProductos } = require('../lib/factura-productos');

const casco = (o) => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 3, precio_unitario: '15000', rodado: '', ...o });

sim.correr([
  ['un producto bien leido queda como vino, y nada que avisar; solo pasan los campos de COMPRAS', () => {
    assert.deepStrictEqual(revisarProductos([casco({ otro: 'x' })]), { productos: [casco()], notas: [] });
  }],

  ['se acomoda lo que se entiende: tipo, espacios, miles, precio con "$" y rodado en numero', () => {
    const { productos, notas } = revisarProductos([casco({ tipo: ' Bicicleta ', marca: ' Raleigh ', modelo: 26, cantidad: '1.000', precio_unitario: '$ 1.234,56', rodado: 29 })]);
    assert.deepStrictEqual(productos, [{ tipo: 'bicicleta', marca: 'Raleigh', modelo: '26', cantidad: 1000, precio_unitario: '1234,56', rodado: '29' }]);
    assert.deepStrictEqual(notas, []);
    for (const tipo of ['casco', '', null, undefined, {}]) assert.strictEqual(revisarProductos([casco({ tipo })]).productos[0].tipo, 'otro', String(tipo));
    for (const tipo of ['bicicleta', 'cuadro', 'accesorio', 'otro']) assert.strictEqual(revisarProductos([casco({ tipo })]).productos[0].tipo, tipo);
    assert.deepStrictEqual(revisarProductos([casco({ marca: undefined, rodado: null })]).productos, [casco({ marca: '' })], 'con marca o modelo alcanza');
    assert.deepStrictEqual(revisarProductos([casco({ modelo: {} })]).productos, [casco({ modelo: '' })]);
  }],

  ['una cantidad que no se entiende NO se carga: se nombra el renglon con lo que decia', () => {
    const { productos, notas } = revisarProductos([casco(), casco({ modelo: 'Luz', cantidad: '2 cajas' }), casco({ marca: 'B&B', modelo: '', cantidad: -3 }), casco({ modelo: 'Bolso', cantidad: undefined }), casco({ modelo: 'Pie', cantidad: 0 })]);
    assert.deepStrictEqual(productos, [casco()]);
    assert.deepStrictEqual(notas, ['⚠️ No cargué 4 renglón(es) porque no entendí la cantidad: Bell Luz ("2 cajas"), B&amp;B ("-3"), Bell Bolso ("") y Bell Pie ("0"). Si van, cargalos a mano.']);
  }],

  ['un precio que no se entiende queda en 0 y se dice; vacio o en 0 (la factura no lo trae), nada', () => {
    const { productos, notas } = revisarProductos([casco({ precio_unitario: 'consultar' }), casco({ precio_unitario: '' }), casco({ precio_unitario: 0 }), casco({ precio_unitario: '0,00' }), casco({ precio_unitario: undefined }), casco({ precio_unitario: 99.5 })]);
    assert.deepStrictEqual(productos.map(p => p.precio_unitario), ['0', '0', '0', '0', '0', '99,5']);
    assert.deepStrictEqual(notas, ['⚠️ No entendí el precio de 1 renglón(es), quedó en 0: Bell Casco ("consultar"). Corregilo en COMPRAS.']);
  }],

  ['un precio que la IA devuelve como NUMERO: el punto es el decimal, va con dos (833.333 no es ochocientos treinta y tres mil)', () => {
    for (const [leido, queda] of [[833.333, '833,33'], [1234.567, '1234,57'], [15833.333, '15833,33'], [12500.5, '12500,5'], [12.5, '12,5'], [15000, '15000'], [0.004, '0'], ['12.500', '12500'], ['833.333', '833333']]) {
      const { productos, notas } = revisarProductos([casco({ precio_unitario: leido })]);
      assert.deepStrictEqual([productos[0].precio_unitario, notas], [queda, []], JSON.stringify(leido));
    }
  }],

  ['un renglon sin marca ni modelo (o que no es un producto) se saltea y se dice', () => {
    const { productos, notas } = revisarProductos([null, 'casco', casco({ marca: '', modelo: ' ' }), casco()]);
    assert.deepStrictEqual(productos, [casco()]);
    assert.deepStrictEqual(notas, ['⚠️ Salteé 3 renglón(es) que no decían ni marca ni modelo.']);
  }],

  ['por foto: la vista previa trae los avisos y a COMPRAS va solo lo que se entendio', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [], COMPRAS: [] });
    sim.telegram.ocr = JSON.stringify([null, casco({ marca: undefined }), casco({ modelo: 'Luz', cantidad: '2 cajas' })]);
    await j.toca('fact_prov_foto');
    await j.manda({ photo: [{ file_id: 'F' }] });
    assert.match(j.texto(), /^📦 <b>Detecté 1 producto\(s\):<\/b>\n\n1\. <b>Casco<\/b>/);
    assert.match(j.texto(), /⚠️ No cargué 1 renglón[^]*⚠️ Salteé 1 renglón[^]*¿Dónde ingresan/);
    await j.toca('fprov_local');
    assert.match(j.texto(), /\n1\. Casco × 3\n/);
    await j.toca('fprov_ok');
    assert.deepStrictEqual(sim.filas('COMPRAS').map(f => [f.marca, f.modelo, String(f.cantidad)]), [['', 'Casco', '3']]);
  }],

  ['por foto: si no se entendio ninguno, se dice por que y no hay nada que confirmar', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [], COMPRAS: [] });
    sim.telegram.ocr = JSON.stringify([casco({ cantidad: 'varias' })]);
    await j.toca('fact_prov_foto');
    await j.manda({ photo: [{ file_id: 'F' }] });
    assert.match(j.texto(), /^❌ No pude detectar productos\.[^]*⚠️ No cargué 1 renglón\(es\) porque no entendí la cantidad: Bell Casco \("varias"\)/);
    assert.strictEqual(sesionDe(jp).estado, 'FACT_PROV_WAIT');
  }],
]);
