'use strict';
// lib/atencion.js: LOS MUTANTES QUE SE ESCAPABAN (tema turbo-botnode-3, 04/12/2026; 81,2 % -> la meta es 95 %). Todo inventado: planilla y Telegram de mentira.
// Lo que se prueba, por conducta (lo que contesta el bot y lo que queda en memoria), nunca por el texto del codigo:
//  - el texto EXACTO de "vas muy rapido" (las otras suites lo comparan con la propia constante);
//  - el arranque del proceso: ni "arrancando" ni "apagando" (esta prueba va PRIMERA: despues de sim.planilla, reiniciar() ya los pone en false);
//  - retomarDe / usuarioDelSistema / cerrarDe / botonesDelSistema: forma exacta, el nombre y el rol del usuario del sistema, el chat propio vs. el del admin;
//  - los toques en curso: se sacan del conjunto al terminar, reiniciar() los olvida, esperarEnVuelo dice false si vencio el tope y suelta su reloj.
// Vivos EQUIVALENTES: ninguno (el conjunto de toques en curso no se ve de afuera, asi que se lo mira con un espia a Set.add).
// Correr desde bot-node:  node tests/correr.js turbo3-atencion
const { sim, assert, cache, persona, como, processUpdate, sesion } = require('./ayudas');
const atencion = require('../lib/atencion');
const { state } = require('../lib/sheets');

const { atender, esperarEnVuelo, arrancando, apagar, reiniciar, retomarDe, usuarioDelSistema, cerrarDe, botonesDelSistema, DEL_ARRANQUE } = atencion;
const enviadosA = uid => sim.mensajesA(uid).map(m => m.text);
/** Una promesa que se resuelve cuando el test quiere (un toque que "tarda"). */
const pendiente = () => { let fin; const p = new Promise(r => { fin = r; }); return { p, fin }; };

sim.correr([
  ['AL ARRANCAR EL PROCESO no esta "arrancando" ni "apagando": con la planilla cargada, un mensaje se atiende (esta prueba corre primera, antes de cualquier planilla)', async () => {
    state.cacheReady = true; state.sesionesCargadas = true;
    const visto = [];
    const toque = atender(async u => { visto.push(u.message.text); return 'atendido'; })(sim.texto(901, 'hola'));
    assert.strictEqual(await toque, 'atendido');
    await sim.esperarRed();
    assert.deepStrictEqual(visto, ['hola'], 'se atendio: no estaba arrancando');
    assert.deepStrictEqual(enviadosA(901), [], 'y no se le dijo ni "arrancando" ni "reiniciando"');
    state.cacheReady = false; state.sesionesCargadas = false;
  }],

  ['"VAS MUY RAPIDO": el toque 31 del minuto recibe ese texto exacto y no se atiende', async () => {
    const u = persona('operador'), U = como(u);
    await sim.planilla({ USUARIOS: [u] });
    for (let i = 0; i < 30; i++) await processUpdate(sim.texto(u.telegram_id, 'hola'));
    await sim.esperarRed();
    const antes = U.recibidos().length;
    const consola = console.warn; console.warn = () => {};
    try { await U.dice('hola'); } finally { console.warn = consola; }
    assert.strictEqual(U.recibidos().length - antes, 1);
    assert.strictEqual(U.texto(), '✋ Vas muy rápido: esperá un momento y probá de nuevo.');
  }],

  ['LOS TRES AVISOS tienen su texto exacto: arrancando, sin planilla y reiniciando', async () => {
    const u = persona('operador'), U = como(u);
    await sim.planilla({ USUARIOS: [u] });
    arrancando(true);
    await U.dice('hola');
    assert.strictEqual(U.texto(), '⏳ Estoy arrancando / no puedo leer la planilla todavía: probá de nuevo en un ratito.');
    arrancando(false);
    apagar();
    await U.dice('hola');
    assert.strictEqual(U.texto(), '🔄 Me estoy reiniciando: probá de nuevo en un minuto.');
    reiniciar();
    await U.dice('hola');
    assert.ok(!/arrancando|reiniciando/.test(U.texto()), 'reiniciar() deja todo como al empezar');
  }],

  ['retomarDe: el toque con que el arranque retoma una operacion, con su forma exacta (el chat, el boton, la marca)', () => {
    const t = retomarDe(7);
    assert.deepStrictEqual(t, { [DEL_ARRANQUE]: true, callback_query: { id: null, from: { id: '7', first_name: '' }, message: { chat: { id: '7' } }, data: 'op_terminar' } });
    const ajeno = retomarDe(7, 9);
    assert.deepStrictEqual([ajeno.callback_query.from.id, ajeno.callback_query.message.chat.id], ['7', '9'], 'el chat es el del admin que la pidio');
  }],

  ['usuarioDelSistema: el usuario "de mentira" de quien ya no esta en USUARIOS, solo si la retomada la pidio un admin', () => {
    cache.sesiones = [sesion({ telegram_id: 55 }, 'VRAP_CONF', { op: { id: 'OP-1', quien: 'Pepe Ficticio' } })];
    // el toque lo hace el propio usuario (chat = el): no es "de un admin"
    assert.strictEqual(usuarioDelSistema(retomarDe(55)), null);
    // un toque que no es del arranque: nada (aunque el chat sea otro)
    assert.strictEqual(usuarioDelSistema({ callback_query: { from: { id: '55' }, message: { chat: { id: '9' } } } }), null);
    // el pedido de un admin (chat 9): el usuario del sistema, con el nombre que la operacion guardo
    assert.deepStrictEqual(usuarioDelSistema(retomarDe(55, 9)), { telegram_id: '55', nombre: 'Pepe Ficticio', rol: 'operador', activo: 'FALSE', fecha_alta: '' });
    // sin operacion (o sin su nombre): un nombre que lo dice
    cache.sesiones = [];
    assert.deepStrictEqual(usuarioDelSistema(retomarDe(56, 9)), { telegram_id: '56', nombre: 'usuario 56 (ya no está en USUARIOS)', rol: 'operador', activo: 'FALSE', fecha_alta: '' });
    cache.sesiones = [sesion({ telegram_id: 57 }, 'VRAP_CONF', { op: { id: 'OP-2' } })];
    assert.strictEqual(usuarioDelSistema(retomarDe(57, 9)).nombre, 'usuario 57 (ya no está en USUARIOS)');
  }],

  ['cerrarDe: los botones "🔒 Cerrar" (de esa operacion) y "🏠 Menú", con su texto exacto', () => {
    assert.deepStrictEqual(cerrarDe(42), [[{ text: '🔒 Cerrar', callback_data: 'opcer_42' }], [{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
  }],

  ['botonesDelSistema: la fila con "✅ Terminar" o "🔎 Revisar" (aunque tenga otro boton al lado) pasa a "🔒 Cerrar"; las demas filas quedan; sin botones, nada', () => {
    const cambiar = botonesDelSistema(42), cerrar = cerrarDe(42)[0];
    const otra = [{ text: 'x', callback_data: 'main_menu' }];
    assert.deepStrictEqual(cambiar([[{ text: 't', callback_data: 'op_terminar' }, { text: 'r', callback_data: 'op_revisar' }], otra]), [cerrar, otra]);
    assert.deepStrictEqual(cambiar([[{ text: 't', callback_data: 'op_terminar' }]]), [cerrar], 'solo Terminar');
    assert.deepStrictEqual(cambiar([[{ text: 'r', callback_data: 'op_revisar' }]]), [cerrar], 'solo Revisar');
    assert.deepStrictEqual(cambiar([[{ text: 't', callback_data: 'op_terminar' }, { text: 'x', callback_data: 'otra' }]]), [cerrar], 'Terminar con otro boton: se reemplaza la fila');
    assert.deepStrictEqual(cambiar([otra]), [otra]);
    assert.strictEqual(cambiar(undefined), undefined);
    assert.strictEqual(cambiar(null), null);
  }],

  ['los toques en curso: el que termino se SACA del conjunto (no queda ocupando memoria)', async () => {
    const u = persona('operador');
    await sim.planilla({ USUARIOS: [u] });
    const anotados = [], agregar = Set.prototype.add;
    Set.prototype.add = function (x) { if (x instanceof Promise) anotados.push([this, x]); return agregar.call(this, x); };
    let toque;
    try { toque = atender(async () => 'listo')(sim.texto(u.telegram_id, 'hola')); } finally { Set.prototype.add = agregar; }
    assert.strictEqual(anotados.length, 1);
    assert.strictEqual(anotados[0][1], toque, 'el que entra es el propio toque');
    assert.ok(anotados[0][0].has(toque), 'mientras corre esta en curso');
    assert.strictEqual(await toque, 'listo');
    await sim.esperarRed();
    assert.ok(!anotados[0][0].has(toque), 'al terminar se saca');
    // y uno que falla tambien
    const fallo = [], agregar2 = Set.prototype.add;
    Set.prototype.add = function (x) { if (x instanceof Promise) fallo.push([this, x]); return agregar2.call(this, x); };
    let malo;
    try { malo = atender(async () => { throw new Error('boom'); })(sim.texto(u.telegram_id, 'hola')); } finally { Set.prototype.add = agregar2; }
    await assert.rejects(malo, /boom/);
    await sim.esperarRed();
    assert.ok(!fallo[0][0].has(malo), 'el que fallo tambien se saca');
  }],

  ['esperarEnVuelo: false si un toque sigue en curso al vencer el tope, true cuando terminan; reiniciar() los olvida; y suelta su reloj', async () => {
    const u = persona('operador');
    await sim.planilla({ USUARIOS: [u] });
    const lento = pendiente();
    const toque = atender(() => lento.p)(sim.texto(u.telegram_id, 'hola'));
    assert.strictEqual(await esperarEnVuelo(30), false, 'sigue en curso: no termino a tiempo');
    lento.fin('ok');
    assert.strictEqual(await toque, 'ok');
    assert.strictEqual(await esperarEnVuelo(30), true, 'ya termino todo');
    // reiniciar(): lo que quedaba en curso era del proceso anterior
    const colgado = pendiente();
    atender(() => colgado.p)(sim.texto(u.telegram_id, 'hola'));
    assert.strictEqual(await esperarEnVuelo(30), false);
    reiniciar();
    assert.strictEqual(await esperarEnVuelo(30), true, 'despues de reiniciar no queda nada en curso');
    colgado.fin('ok');
    await sim.esperarRed();
    // el reloj del tope se cancela al terminar (no queda un temporizador colgado)
    const crear = global.setTimeout, cancelar = global.clearTimeout, creados = [], cancelados = [];
    global.setTimeout = (fn, ms, ...a) => { const h = crear(fn, ms, ...a); if (ms === 777) creados.push(h); return h; };
    global.clearTimeout = h => { cancelados.push(h); return cancelar(h); };
    try { assert.strictEqual(await esperarEnVuelo(777), true); } finally { global.setTimeout = crear; global.clearTimeout = cancelar; }
    assert.strictEqual(creados.length, 1);
    assert.ok(cancelados.includes(creados[0]), 'cancelo su reloj');
  }],
]);
