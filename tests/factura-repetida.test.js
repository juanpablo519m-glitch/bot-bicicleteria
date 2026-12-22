'use strict';
// LA MISMA FACTURA CARGADA DOS VECES (auditoria del bot en uso, 21/12/2026, punto 11): quedaba duplicada en COMPRAS sin que nadie lo supiera. Ahora la confirmacion avisa
// (no frena: puede ser otra compra igual). Todo de mentira (tests/simulador.js).
const assert = require('assert');
const sim = require('./simulador');
const { persona, como } = require('./ayudas');
const { todosEstan, facturaRepetida } = require('../lib/factura-repetida');

const casco = (o) => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 3, precio_unitario: '15000', rodado: '', ...o });
const bici = (o) => ({ tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Scout', cantidad: 2, precio_unitario: '1234,5', rodado: '26', ...o });
// (como las devuelve Google: numeros, y la fecha como numero de dias)
const enCompras = (fecha, p) => ({ fecha, ...p, cantidad: Number(p.cantidad), precio_unitario: Number(p.precio_unitario.replace(',', '.')), ubicacion: 'local', estado: 'pendiente' });
const FECHA = 46377.5;   // 21-12-2026 12:00:00
const cargar = (...compras) => sim.planilla({ USUARIOS: [], COMPRAS: compras });

sim.correr([
  ['todosEstan: los mismos productos, en cualquier orden y con otra escritura del numero; dos iguales piden dos', () => {
    assert.strictEqual(todosEstan([casco(), bici()], [bici({ marca: ' RALEIGH', cantidad: '2', precio_unitario: '1234.5' }), casco()]), true);
    assert.strictEqual(todosEstan([casco()], [casco(), bici()]), true, 'puede haber de mas');
    assert.strictEqual(todosEstan([casco(), casco()], [casco(), bici()]), false);
    assert.strictEqual(todosEstan([casco(), casco()], [casco(), casco()]), true);
    assert.strictEqual(todosEstan([casco()], []), false);
    for (const distinto of [{ tipo: 'otro' }, { marca: 'Giro' }, { modelo: 'Luz' }, { cantidad: 4 }, { precio_unitario: '15001' }, { rodado: '26' }]) {
      assert.strictEqual(todosEstan([casco()], [casco(distinto)]), false, JSON.stringify(distinto));
    }
    assert.strictEqual(todosEstan([casco({ cantidad: 1 })], [casco({ cantidad: '' })]), true, 'sin cantidad es 1, como se guarda');
  }],

  ['facturaRepetida: dice cuando se cargo la misma (la ultima vez); una parecida, con uno de mas o de menos, o repartida en dos cargas, no', async () => {
    await cargar(enCompras(FECHA, casco()), enCompras(FECHA, bici()), enCompras(FECHA + 1, bici()), enCompras(FECHA + 1, casco()), enCompras(FECHA + 2, casco()));
    assert.deepStrictEqual(await facturaRepetida([bici(), casco()]), { cuando: '22-12-2026 12:00:00' });
    assert.deepStrictEqual(await facturaRepetida([casco()]), { cuando: '23-12-2026 12:00:00' });
    assert.strictEqual(await facturaRepetida([bici()]), null, 'esta, pero en una carga con otro producto');
    assert.strictEqual(await facturaRepetida([casco(), bici(), casco()]), null);
    await cargar(enCompras(FECHA, casco()), enCompras(FECHA + 1, bici()));
    assert.strictEqual(await facturaRepetida([casco(), bici()]), null, 'cada una es de otra carga');
    await cargar();
    assert.strictEqual(await facturaRepetida([casco()]), null);
  }],

  ['facturaRepetida: si COMPRAS no se puede leer lo dice', async () => {
    await cargar(enCompras(FECHA, casco()));
    sim.fallarLectura.add('COMPRAS');
    assert.strictEqual(await facturaRepetida([casco()]), 'sin-leer');
  }],

  ['por el chat: la segunda carga de la misma factura avisa arriba de los botones, y se puede guardar igual; la primera no dice nada', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [], COMPRAS: [] });
    const elegir = async () => { await j.toca('fact_prov_texto'); await j.dice('accesorio, Bell, Casco, 3, 15000'); await j.toca('fprov_local'); };
    await elegir();
    assert.doesNotMatch(j.texto(), /Ojo|No pude fijarme/);
    await j.toca('fprov_ok');
    const fecha = sim.filas('COMPRAS')[0].fecha;
    await elegir();
    assert.ok(j.texto().endsWith(`\n\n⚠️ <b>Ojo: ya hay una carga igual en COMPRAS</b>, del ${fecha} (los mismos productos, cantidades y precios). Si es la misma factura, cancelá.\n\n¿Guardamos en la hoja de Compras para revisión?`), j.texto());
    await j.toca('fprov_ok');
    assert.strictEqual(sim.filas('COMPRAS').length, 2, 'es un aviso: decide quien carga');
    await j.toca('fact_prov_texto');
    await j.dice('accesorio, Bell, Casco, 3, 15000');
    sim.fallarLectura.add('COMPRAS');
    await j.toca('fprov_local');
    assert.match(j.texto(), /\n\n⚠️ No pude fijarme en COMPRAS si esta factura ya estaba cargada\.\n\n¿Guardamos/);
  }],
]);
