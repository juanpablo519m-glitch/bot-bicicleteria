'use strict';
// EL PRODUCTO DE UNA SERIE REPETIDA CUYA FILA CORRIGEN A MITAD DE CAMINO (revision del 22/12/2026): su nombre en el bot ("A01#427a") sale de lo que la fila dice, asi que
// corregir la serie o el talle en la planilla hace que no se lo encuentre AUNQUE SIGA AHI. No es "el producto no esta": no se cierra ni se deshace nada por eso.
const { sim, assert, axios, cache, persona, bici, acc, mov, como, sesionDe, conAxios, conConsola } = require('./ayudas');
const { refreshCache } = require('../lib/sheets');
const { avisoDeAprobacion, avisoDeRechazo, pedirMotivo } = require('../lib/aprobacion-avisos');

const jp = () => persona('administrador');
const kenda = o => acc({ marca: 'Kenda', modelo: 'Camara', stock_actual: 8, ...o });
const stock = () => sim.filas('STOCK').map(f => [f.marca, f.numero_serie, String(f.stock_actual), f.estado_unidad]);
const estadoDelMov = () => sim.filas('MOVIMIENTOS_PENDIENTES')[0].estado;
const elDe = (q, que) => q.ultimo().reply_markup.inline_keyboard.flat().find(b => b.text.includes(que)).callback_data;
/** Alguien corrige esa celda de STOCK a mano (fila: 1 = la primera de productos) y el bot vuelve a leer la planilla. */
async function corrigen(fila, campo, valor) {
  const h = sim.hojas.STOCK;
  h[fila][h[0].indexOf(campo)] = valor;
  await refreshCache(); await sim.esperarRed();
}
/** Google no contesta (o contesta tarde) lo que escriba algo que calce con `que`; devuelve lo que quedo sin mandar. */
async function sinEscribir(que, fn) {
  const { post, put } = axios, tarde = [];
  const corta = f => async (url, body, o) => {
    if (/sheets\.googleapis/.test(url) && que.test(decodeURIComponent(url) + JSON.stringify(body || ''))) { tarde.push(() => f(url, body, o)); throw new Error('timeout'); }
    return f(url, body, o);
  };
  await conConsola(() => conAxios({ post: corta(post), put: corta(put) }, fn));
  return tarde;
}

sim.correr([
  // ── 1. RECHAZAR UN MOVIMIENTO VIEJO DE UNA SERIE REPETIDA ──
  ['rechazar una entrada vieja que solo dice la serie, y la serie la tienen dos: queda rechazada y NO manda a sacar de STOCK un producto de verdad', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [acc({ stock_actual: 0, estado_unidad: 'vendido' }), kenda()], MOVIMIENTOS_PENDIENTES: [mov({ id_producto: 'A01', numero_serie: 'A01' })], HISTORIAL: [] });
    await j.toca('rej_MOV-1');
    assert.strictEqual(j.texto(), 'Motivo del rechazo:');
    await j.dice('no va'); await j.toca('rejok');
    assert.strictEqual(j.texto(), '❌ Movimiento <b>MOV-1</b> rechazado.');
    assert.deepStrictEqual([estadoDelMov(), ...stock()], ['rechazado', ['Bell', 'A01', '0', 'vendido'], ['Kenda', 'A01', '8', 'disponible']]);
  }],

  // ── 2. "APROBANDO" Y LE CORRIGEN LA FILA ──
  ['el stock ya se sumo, falta cerrarlo y corrigen la serie: Revisar dice que la fila pudo cambiar, cuanto habia antes, y que se mire el stock; rechazarlo tambien', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [acc(), kenda()], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    const apodo = cache.stock[1].numero_serie, h = sim.hojas.MOVIMIENTOS_PENDIENTES, m = mov({ id_producto: apodo, numero_serie: apodo });
    h.push(h[0].map(k => m[k] ?? ''));
    await refreshCache(); await sim.esperarRed();
    await sinEscribir(/aprobado/, () => j.toca('apr_MOV-1'));
    assert.match(j.texto(), /SÍ quedó en 10, pero no pude marcarlo aprobado/);
    await corrigen(2, 'numero_serie', 'A09');
    const FILA = 'No encuentro en STOCK el producto que tenía repetida la serie <b>A01</b>: a su fila le pudieron cambiar la serie u otro dato, así que puede seguir ahí.';
    await j.toca('apr_MOV-1');
    assert.strictEqual(j.texto(), `⚠️ ${FILA} No toqué nada del movimiento <b>MOV-1</b>: sigue a medio aprobar.\nCuando empezó, su stock era <b>8</b> y el movimiento es entrada de <b>2</b>. Antes de rechazarlo mirá en la planilla cuánto dice ahora: si ya cambió, el rechazo no lo vuelve atrás (corregilo a mano).`);
    assert.deepStrictEqual(j.botones(), ['rej_MOV-1', 'pendientes', 'main_menu']);
    await j.toca('rej_MOV-1');
    assert.strictEqual(j.texto(), `⚠️ ${FILA}\nCuando empezó, su stock era <b>8</b> y el movimiento es entrada de <b>2</b>. Antes de rechazarlo mirá en la planilla cuánto dice ahora: si ya cambió, el rechazo no lo vuelve atrás (corregilo a mano).\n\nMotivo del rechazo:`);
    assert.strictEqual(estadoDelMov(), 'aprobando');
    await j.dice('ya no'); await j.toca('rejok');
    assert.strictEqual(j.texto(), `❌ Movimiento <b>MOV-1</b> rechazado.\n⚠️ Estaba a medio aprobar. ${FILA} Cuando empezó, su stock era <b>8</b> y el movimiento es entrada de <b>2</b>: si ya había cambiado, quedó cambiado. Miralo en la planilla y corregilo a mano si hace falta.`);
    assert.deepStrictEqual([estadoDelMov(), ...stock()], ['rechazado', ['Bell', 'A01', '5', 'disponible'], ['Kenda', 'A09', '10', 'disponible']]);
  }],

  ['un movimiento PENDIENTE de un producto al que le corrigieron la fila: no se aprueba, no se toca nada y se dice que cargarlo de nuevo', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [acc(), kenda()], MOVIMIENTOS_PENDIENTES: [mov({ id_producto: 'A01#ffff', numero_serie: 'A01#ffff' })], HISTORIAL: [] });
    await j.toca('apr_MOV-1');
    assert.strictEqual(j.texto(), '⚠️ No encuentro en STOCK el producto que tenía repetida la serie <b>A01</b>: a su fila le pudieron cambiar la serie u otro dato, así que puede seguir ahí. No aprobé el movimiento <b>MOV-1</b> ni toqué el stock: sigue pendiente. Rechazalo y cargalo de nuevo eligiendo el producto.');
    assert.deepStrictEqual([estadoDelMov(), ...stock().map(f => f[2])], ['pendiente', '5', '8']);
    await j.toca('rej_MOV-1'); await j.dice('de nuevo'); await j.toca('rejok');
    assert.strictEqual(j.texto(), '❌ Movimiento <b>MOV-1</b> rechazado.');
  }],

  ['los textos: el stock de antes sin anotar se dice asi; lo escrito a mano va escapado; un producto de una serie propia que se borro sigue diciendo lo de siempre', () => {
    const roto = mov({ numero_serie: '', id_producto: 'A<1#0a1b', tipo: 'entra<da', cantidad: '2>', stock_antes: ' ' });
    const DATO = 'Cuando empezó no quedó anotado cuánto stock tenía, y el movimiento es entra&lt;da de <b>2&gt;</b>';
    assert.ok(pedirMotivo('fila-cambiada', roto).includes(`la serie <b>A&lt;1</b>: a su fila`), pedirMotivo('fila-cambiada', roto));
    assert.ok(pedirMotivo('fila-cambiada', roto).includes(`${DATO}. Antes`));
    assert.ok(avisoDeAprobacion({ r: 'sin-producto', mov: roto, serie: 'A<1#0a1b', estado: 'aprobando' }, {}).admin.texto.includes(DATO));
    assert.ok(avisoDeRechazo({ r: 'rechazado', mov: roto, historial: true, sacado: null, traba: 'fila-cambiada' }, { nombre: 'Ana' }, 'x').admin.texto.includes(`${DATO}: si ya`));
    for (const t of ['sin-producto', 'cambio-tipo', false]) assert.strictEqual(pedirMotivo(t, roto), 'Motivo del rechazo:');
    assert.match(avisoDeAprobacion({ r: 'sin-producto', mov: mov(), serie: 'B01', estado: 'aprobando' }, {}).admin.texto, /^❌ No encontré el producto <b>B01<\/b>/);
  }],

  // ── 3. UNA VENTA ABIERTA QUE YA ANOTO QUE IBA A BAJAR EL STOCK ──
  ...[
    ['no salio, y corrigen la serie', false, 'numero_serie', 'B07', ['Trek', 'B07', '1', 'disponible']],
    ['Google la aplico tarde, y corrigen la serie', true, 'numero_serie', 'B07', ['Trek', 'B07', '0', 'vendido']],
    ['Google la aplico tarde, y corrigen el talle', true, 'talle', '19', ['Trek', 'B01', '0', 'vendido']],
  ].map(([caso, tarde, campo, valor, queda]) => [`la venta que quedo abierta (${caso}): Terminar NO la cierra como "no se encontró": la anota a verificar y les avisa a los admins, y Revisar la cierra`, async () => {
    const u = jp(), otro = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u, otro], STOCK: [bici({ marca: 'Trek', color: 'Rojo' }), bici()], VENTAS_BICICLETAS: [], FACTURAS: [] });
    await j.toca('vrap_B01'); await j.toca(elDe(j, 'Trek')); await j.dice('Ana, Efectivo');
    const apodo = cache.stock[0].numero_serie;
    const [guardada] = await sinEscribir(/STOCK!.*vendido/, () => j.toca('vrap_ok'));
    assert.match(j.texto(), /No pude escribir el stock/);
    if (tarde) await guardada();
    await corrigen(1, campo, valor);
    await j.toca('op_terminar');
    const NO_ESTA = 'No encuentro su fila en STOCK: le pudieron cambiar la serie u otro dato, o la borraron. Hay que mirar su stock en la planilla a mano.';
    for (const t of [j.texto(), como(otro).texto()]) assert.ok(/^⚠️ <b>Venta a verificar<\/b>/.test(t) && t.includes(`bajó de 1 a 0. ${NO_ESTA} La anoté igual en VENTAS_BICICLETAS`), t);
    assert.deepStrictEqual(como(otro).botones(), [`vver_${apodo}`, 'main_menu']);
    assert.deepStrictEqual(stock(), [queda, ['Raleigh', 'B01', '1', 'disponible']]);
    const ventas = sim.filas('VENTAS_BICICLETAS');
    assert.deepStrictEqual([ventas.length, /verificar stock/.test(ventas[0].descripcion), sesionDe(u).estado], [1, true, '']);
    // el otro admin la cierra: el stock no se toca y la venta sigue siendo una
    await como(otro).toca(`vver_${apodo}`);
    assert.ok(como(otro).texto().includes('\n📦 No encuentro su fila en STOCK: le pudieron cambiar la serie u otro dato, o la borraron. Antes de cerrarla mirá en la planilla cuánto dice su stock.\n'), como(otro).texto());
    await como(otro).toca(como(otro).botones().find(b => b.startsWith('vdec_c_')));
    assert.ok(como(otro).texto().startsWith(`✅ Anotado: la cerré sin tocar el stock de <b>${apodo}</b> (no encuentro su fila en STOCK). Si hace falta, corregilo a mano.`), como(otro).texto());
    assert.deepStrictEqual([stock()[0], sim.filas('VENTAS_BICICLETAS').length], [queda, 1]);
  }]),

  ['lo mismo si borran la fila de un producto con su propia serie; y la venta que NUNCA llego a anotar su stock se cierra como siempre', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [bici(), acc()], VENTAS_BICICLETAS: [], FACTURAS: [] });
    await j.toca('vrap_B01'); await j.dice('Ana, Efectivo');
    await sinEscribir(/STOCK!.*vendido/, () => j.toca('vrap_ok'));
    sim.hojas.STOCK.splice(1, 1);
    await refreshCache(); await sim.esperarRed();
    await j.toca('op_terminar');
    assert.match(j.texto(), /^⚠️ <b>Venta a verificar<\/b>[\s\S]*No encuentro su fila en STOCK/);
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 1);
    await j.toca('vrap_A01'); await j.dice('Ana, Efectivo');
    sim.hojas.STOCK.splice(1, 1);
    await j.toca('vrap_ok');
    assert.strictEqual(j.texto(), '❌ No se encontró el producto.');
    assert.strictEqual(sesionDe(u).estado, '');
  }],
]);
