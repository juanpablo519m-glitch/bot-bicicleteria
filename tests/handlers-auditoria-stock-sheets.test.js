'use strict';
// LA AUDITORIA DEL STOCK DEL BOT VIEJO (24/11/2026), las piezas de lib/sheets.js que esta auditoria dejo (esperar, leerFilaReal, vaciarFila). Es una parte de tests/handlers-auditoria-stock.test.js (partida el 02/12/2026: sola tardaba 30 s y pasaba el tope
// de 60 s del corredor con la PC cargada); lo que prueba y por que esta explicado alla. Planilla y Telegram de mentira (tests/simulador.js); todo inventado, ninguna clave.
// Correr desde bot-node:  node tests/correr.js handlers-auditoria-stock-sheets
const { sim, assert, axios, cache, persona, bici, acc, cuadro, mov, sesion, porSerie, stockDe, como, todo, conAxios, conConsola } = require('./ayudas');
const S = require('../lib/sheets');
const { processUpdate } = require('../lib/handlers');

const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const historial = () => sim.filas('HISTORIAL');
// Cada prueba usa gente nueva y un reloj que adelanta un minuto: el bot frena a quien manda mas de 30 mensajes por minuto
const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const rechazo = (code = 'ECONNABORTED') => Object.assign(new Error('simulado: Google no contesto'), { code });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
/** Un PUT que falla para esas hojas (Google no contesto); el resto va al simulador. */
const fallanEscrituras = (...hojas) => { const original = axios.put; return { put: (url, body, opts) => (hojas.some(h => enHoja(url, h)) ? Promise.reject(rechazo()) : original(url, body, opts)) }; };


sim.correr([
  // ── LAS PIEZAS DE lib/sheets.js ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['sheets: appendRow y upsertRow con `esperar` dicen si SALIO (true / false); sin `esperar` siguen en segundo plano; un upsert de una fila que ya no esta en la planilla es false', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [] });
    const h = (id) => ({ id_movimiento: id, tipo: 'entrada', estado: 'aprobado' });
    assert.strictEqual(await S.appendRow('HISTORIAL', h('H1'), { esperar: true }), true);
    assert.strictEqual(await S.appendRow('HISTORIAL', h('H2')), undefined, 'sin esperar: no devuelve nada');
    await sim.esperarRed();
    assert.deepStrictEqual(historial().map(x => x.id_movimiento), ['H1', 'H2']);
    assert.strictEqual(await conConsola(() => conAxios(fallanEscrituras('HISTORIAL'), async () => { assert.strictEqual(await S.appendRow('HISTORIAL', h('H3'), { esperar: true }), false); })).then(d => d.error.length), 1);
    assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'A01', stock_actual: '9' }, 'numero_serie', { esperar: true }), true);
    assert.strictEqual(stockDe('A01'), 9);
    assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'A01', stock_actual: '8' }, 'numero_serie'), true, 'sin esperar: true enseguida');
    await sim.esperarRed();
    assert.strictEqual(stockDe('A01'), 8);
    assert.deepStrictEqual(await conConsola(() => conAxios(fallanEscrituras('STOCK'), async () => { assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'A01', stock_actual: '1' }, 'numero_serie', { esperar: true }), false); })).then(d => d.error.length), 1);
    // la fila desaparecio de la planilla (alguien la borro a mano) despues de leerse el cache
    sim.hojas.STOCK.splice(1, 1);
    const d = await conConsola(async () => { assert.strictEqual(await S.upsertRow('STOCK', { numero_serie: 'A01', stock_actual: '2' }, 'numero_serie', { esperar: true }), false); });
    assert.ok(d.error.some(x => /ya no está en la planilla/.test(x)));
  }],

  ['sheets: leerFilaReal lee la fila de esa clave TAL COMO ESTA en la planilla (null si no esta; tira el error si no puede leer); vaciarFila deja en blanco la fila y la saca del cache', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 }), acc({ numero_serie: 'A02', modelo: 'Luz', stock_actual: 6 }), acc({ numero_serie: 'A03', modelo: 'Timbre', stock_actual: 7 })] });
    sim.hojas.STOCK[1][5] = 50;                           // cambio a mano: el cache todavia dice 5
    assert.strictEqual((await S.leerFilaReal('STOCK', 'numero_serie', ' A01 ')).stock_actual, '50');
    assert.strictEqual(await S.leerFilaReal('STOCK', 'numero_serie', 'NO-HAY'), null);
    sim.fallarLectura.add('STOCK');
    await assert.rejects(() => S.leerFilaReal('STOCK', 'numero_serie', 'A01'), /fallo la lectura/);
    // vaciarFila: alguien ordeno a mano (la fila ya no es la del cache) y igual se vacia la REAL
    sim.hojas.STOCK.splice(1, 0, ['accesorio', 'Otra', 'Marca', 'X1', 'local', 99, 1, 'disponible']);
    assert.strictEqual(await S.vaciarFila('STOCK', 'numero_serie', 'A02'), true);
    assert.deepStrictEqual(Object.keys(porSerie()).sort(), ['A01', 'A03', 'X1']);
    assert.ok(!cache.stock.some(p => p.numero_serie === 'A02'), 'sale del cache');
    assert.strictEqual(porSerie().X1.stock_actual, 99, 'la fila de al lado, intacta');
    // una clave que ya no esta en el cache pero si en la planilla (recarga en el medio): tambien se vacia
    cache.stock.splice(cache.stock.findIndex(p => p.numero_serie === 'A03'), 1);
    assert.strictEqual(await S.vaciarFila('STOCK', 'numero_serie', 'A03'), true);
    assert.deepStrictEqual(Object.keys(porSerie()).sort(), ['A01', 'X1']);
    // una que no esta en ningun lado: false, sin escribir nada
    const antes = sim.llamadas.length;
    assert.strictEqual(await S.vaciarFila('STOCK', 'numero_serie', 'NADA'), false);
    assert.ok(!sim.llamadas.slice(antes).some(l => l.metodo !== 'get'), 'solo leyo');
    // si Google no contesta: false y lo dice
    const postOriginal = axios.post;
    const d = await conConsola(() => conAxios({ post: (url, body, opts) => (/values:batchClear/.test(url) ? Promise.reject(rechazo()) : postOriginal(url, body, opts)) }, async () => { assert.strictEqual(await S.vaciarFila('STOCK', 'numero_serie', 'A01'), false); }));
    assert.ok(d.error.some(x => /\[bg vaciar\] STOCK/.test(x)));
  }],
]);
