'use strict';
// NINGUN BOTON PASA LOS 64 BYTES DE TELEGRAM (revision del 22/12/2026): con uno mas largo Telegram no manda el mensaje entero, y la persona se queda sin la pantalla de
// Confirmar. El simulador contesta como el de verdad (400 BUTTON_DATA_INVALID). La serie mas larga con la que andan TODOS: 34 letras y repetida (su apodo suma 5).
// Correr desde bot-node:  node tests/correr.js boton-largo
const { sim, assert, persona, bici, acc, como, conConsola } = require('./ayudas');
const { ventaResuelta } = require('../lib/venta-avisos');

const LARGA = 'SERIE-LARGUISIMA-DE-PROVEEDOR-0001';
const largo = b => Buffer.byteLength(b);

sim.correr([
  ['la serie larga y repetida recorre las pantallas con serie: salen todas y ningun boton pasa de 64', async () => {
    assert.strictEqual(LARGA.length, 34);
    const j = persona('administrador');
    await sim.planilla({ USUARIOS: [j], STOCK: [acc({ numero_serie: LARGA, precio_max: 100 }), acc({ numero_serie: LARGA, marca: 'Kenda', modelo: 'Camara 29', precio_max: 200 })] });
    const o = como(j), vistos = [], ver = () => vistos.push(...o.crudos());
    const { error } = await conConsola(async () => {
      for (const [boton, datos] of [['vender_', 'Ana, Calle 1, 20-12345678-9, B, 300000, Efectivo'], ['vrap_', 'Ana, Efectivo'], ['foto_'], ['ficha_'], ['prod_']]) {
        await o.tocaCrudo(boton + LARGA);   // (repetida: pregunta cual)
        ver();
        const cual = o.crudos().find(b => b.startsWith(`${boton}${LARGA}#`));
        assert.ok(cual, `${boton}: ${o.texto()} ${o.crudos()}`);
        await o.tocaCrudo(cual);
        ver();
        if (datos) { await o.dice(datos); assert.match(o.texto(), /Confirmar venta/); ver(); }
        await o.toca('main_menu');
      }
      await o.toca('movimiento', 'mov_nuevo');
      await o.dice(`accesorio, Kenda, Camara 29, 5000, 1, , , , ${LARGA}, 20, F2`);
      ver();
    });
    assert.deepStrictEqual(error, []);
    for (const p of [`vender_${LARGA}#`, `vrap_${LARGA}#`, `foto_${LARGA}#`, `movsum_${LARGA}#`, 'vrap_ok~', 'venta_ok~']) assert.ok(vistos.some(b => b.startsWith(p)), `paso por ${p}: ${vistos}`);
    assert.deepStrictEqual(vistos.filter(b => largo(b) > 64), []);
  }],

  ['una serie de 57 letras (la mas larga que entra en su boton de vender) se vende: su Confirmar no la lleva', async () => {
    const serie = 'X'.repeat(57), j = persona('administrador');
    await sim.planilla({ USUARIOS: [j], STOCK: [bici({ numero_serie: serie, precio_max: 100 })] });
    const o = como(j);
    await o.tocaCrudo(`vender_${serie}`);
    await o.dice('Ana, Calle 1, 20-12345678-9, B, 300000, Efectivo');
    assert.match(o.texto(), /Confirmar venta/);
    await o.toca('venta_ok');
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 1);
  }],

  ['los botones del admin sobre una venta a verificar de esa serie son los mas largos: dan justo 64', () => {
    const q = { r: 'preguntar', v: { cantidad: 1, fecha: '01-10-2026', antes: 3, queda: 2 }, actual: 3, producto: 'Bell', huella: '0123456789', suf: 'ab12cd', opciones: ['b', 'a', 'y', 'c'] };
    const { botones } = ventaResuelta(q, `${LARGA}#a3f2`);
    assert.deepStrictEqual(botones.flat().map(b => largo(b.callback_data)), [64, 64, 64, 64, 9]);
  }],

  ['el simulador rechaza un boton de 65 y deja pasar el de 64 (como Telegram), contando bytes y no letras', async () => {
    const { tgSend } = require('../lib/telegram');
    const { error } = await conConsola(async () => {
      assert.ok(await tgSend(1, 'entra', [[{ text: 'a', callback_data: 'a'.repeat(64) }, { text: 'web', url: 'u' }]]));
      assert.strictEqual(await tgSend(1, 'no entra', [[{ text: 'a', callback_data: 'a'.repeat(65) }]]), null);
      assert.strictEqual(await tgSend(1, 'no entra', [[{ text: 'a', callback_data: 'ñ'.repeat(33) }]]), null);
    });
    assert.strictEqual(error.filter(x => /BUTTON_DATA_INVALID/.test(x)).length, 2);
  }],
]);
