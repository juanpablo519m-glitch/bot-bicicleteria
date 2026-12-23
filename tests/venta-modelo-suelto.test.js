'use strict';
// EL MODELO A MEDIAS Y SIN LA MARCA EN "REGISTRAR VENTA" (23/12/2026, o488): "mojave", "mojave azul" o "marlin azul" llegaban a Confirmar con "No bajo el stock", habiendo una
// Raleigh Mojave 2.0 a la venta. Ahora se muestran las que hay, con la salida de que es otra. Todo inventado.
const { sim, assert, persona, bici, acc, cuadro, como, sesionDe, stockDe, elDe } = require('./ayudas');
const { buscarUnidad, yaVendida } = require('../lib/venta-descripcion');

async function vende(STOCK, descripcion, tipo = 'vr_bici') {
  const u = persona('operador');
  await sim.planilla({ STOCK, USUARIOS: [u, persona('administrador')], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
  const q = como(u);
  await q.toca('venta_rapida', tipo);
  await q.dice(`Ana, ${descripcion}, 15000, efectivo`);
  return { q, u };
}
const deLaLista = q => q.crudosConTexto().map(b => b.text).filter(t => /n\.º/.test(t)).map(t => /n\.º (\S+)/.exec(t)[1]);
const pregunta = ({ q, u }, series, que) => {
  assert.strictEqual(sesionDe(u).estado, 'VR_DATA', `${que}: ${q.texto()}`);
  assert.match(q.texto(), /¿Cuál se lleva\?/, que);
  assert.deepStrictEqual(deLaLista(q), series, que);
  assert.ok(elDe(q, /Es otra: registrala sin bajar el stock/), que);
};
const sinBajar = ({ q, u }, que) => {
  assert.strictEqual(sesionDe(u).estado, 'VR_CONF', `${que}: ${q.texto()}`);
  assert.match(q.texto(), /No bajo el stock/, que);
};
const BICIS = [bici(), bici({ marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02', color: 'Rojo' })];

sim.correr([
  ['una palabra del modelo alcanza para mostrar las que hay, diga el color o el talle que diga', async () => {
    for (const d of ['mojave', 'mojave azul', 'la mojave', 'mojave talle 19', 'mojave usada']) pregunta(await vende(BICIS, d), ['B01'], d);
    pregunta(await vende(BICIS, 'marlin azul'), ['B02'], 'marlin azul');
    pregunta(await vende([cuadro({ modelo: 'Mojave' }), acc()], 'mojave azul'), ['C01'], 'un cuadro');
  }],
  ['la que toca es la que baja', async () => {
    const { q, u } = await vende(BICIS, 'mojave');
    await q.tocaCrudo(elDe(q, /B01/));
    assert.strictEqual(sesionDe(u).estado, 'VR_CONF');
    assert.match(q.texto(), /Bajo 1 de Raleigh Mojave 2\.0 \(B01\)/);
    await q.toca('vr_ok');
    assert.strictEqual(stockDe('B01'), 0);
    assert.strictEqual(stockDe('B02'), 1);
  }],
  ['si no comparte ninguna palabra del modelo, sigue como siempre', async () => {
    for (const d of ['Venzo Loki', 'la 2.0', 'bici azul', 'una bicicleta 29', 'Raleigh azul']) sinBajar(await vende(BICIS, d), d);
    sinBajar(await vende([bici({ modelo: 'XT 9' })], 'bici xt azul'), 'una palabra de dos letras');
    sinBajar(await vende([bici({ modelo: 'Talle M Azul R29' })], 'venzo azul talle s r29'), 'el color, el rodado y "talle" no son del modelo');
  }],
  ['un nombre que termina o empieza como un rodado es del modelo', async () => {
    pregunta(await vende([bici({ modelo: 'XR29 Pro' })], 'la xr29'), ['B01'], 'xr29');
    pregunta(await vende([bici({ modelo: 'R290 Pro' })], 'la r290'), ['B01'], 'r290');
  }],
  ['un accesorio no: "casco nutcase" es otro casco', async () => {
    for (const d of ['casco nutcase', 'casco']) sinBajar(await vende([acc()], d, 'vr_acc'), d);
  }],
  ['si hay una que se parece mas (el modelo entero, o la marca y parte del modelo), solo se muestra esa', async () => {
    pregunta(await vende([bici(), bici({ marca: 'Zion', modelo: 'Mojave', numero_serie: 'B03' })], 'mojave azul'), ['B03'], 'el modelo entero');
    pregunta(await vende([bici(), bici({ marca: 'Zion', modelo: 'Mojave Pro', numero_serie: 'B03' })], 'zion mojave azul'), ['B03'], 'la marca');
  }],
  ['no cambia lo que se da por vendido: "mojave" no es LA vendida, y las que explican todo son las de antes', async () => {
    await vende([bici({ stock_actual: 0, estado_unidad: 'vendido' })], 'x');
    assert.strictEqual(yaVendida({ tipo: 'bicicleta', descripcion: 'mojave' }), undefined);
    await vende(BICIS, 'x');
    const { exactas, parecidas, calzan } = buscarUnidad('bicicleta', 'mojave');
    assert.deepStrictEqual([exactas, parecidas.map(p => p.numero_serie), calzan], [[], ['B01'], []]);
  }],
]);
