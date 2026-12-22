'use strict';
// lib/operacion.js (la operacion anotada): LOS MUTANTES QUE SE ESCAPABAN (tema turbo-botnode-3, 04/12/2026; 93,8 % -> la meta es 95 %). Planilla y Telegram de mentira; todo inventado.
// Lo que se prueba, por conducta (lo que queda anotado en la sesion y lo que el bot le dice a quien toca):
//  - el nombre de quien hace la operacion (op.quien): el de SU renglon de USUARIOS (no el primero) y vacio si ya no esta;
//  - la ventana de media hora del "¿es OTRA?": un minuto antes de los 30 se pregunta; a los 30 justos ya no (reloj congelado), y la pregunta lleva sus dos botones con su
//    texto exacto;
//  - sin boton ni texto de retomada, la operacion los guarda vacios; la fase de cada paso ("en-curso", "reintentar", "nada", "cerrada");
//  - un reintento cuyo anotado no se confirma queda abierto con la fase "reintentar" (no vacia);
//  - marcasDeOperaciones solo toca las operaciones de ESE producto;
//  - esperarEnCurso: false si una sigue en curso al vencer el tope, true cuando se suelta, y suelta su reloj.
// Vivos EQUIVALENTES (explicados): los dos `return ''` de preguntaRepetida (la clave que no corresponde): esa clave solo se compara con la de la ultima operacion que
// termino (`f.clave === clave`), que nunca es "Stryker was here!": vacia o con otro texto, el resultado es el mismo (no es repetida).
// Correr desde bot-node:  node tests/correr.js turbo3-operacion
const { sim, assert, cache, persona, acc, sesion, sesionDe, datosDe, como, conAxios, conConsola, axios } = require('./ayudas');
const { tomarOperacion, conOperacion, reservar, enCurso, finDe, esperarEnCurso, marcasDeOperaciones } = require('../lib/operacion');
const { guardarSesion, opAbierta } = require('../lib/sesiones');

// el reloj: congelado cuando la prueba lo pide
const realNow = Date.now;
let congelado = null;
Date.now = () => (congelado === null ? realNow() : congelado);
const MEDIA_HORA = 30 * 60 * 1000;
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const teclado = quien => { const m = sim.ultimo(quien.telegram_id); return m && m.reply_markup ? m.reply_markup.inline_keyboard.map(f => f.map(b => `${b.text}|${b.callback_data}`)) : []; };
const MOV = { tipo: 'entrada', id_producto: 'A01', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco', cantidad: 2, referencia: 'F1' };
const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const guardar = (u, estado, datos) => guardarSesion(u.telegram_id, estado, datos).then(() => sim.esperarRed());
/** Un movimiento que termino en un REINTENTO (con problema) a las `t0`, y despues se carga igual: lo que el bot contesta a los `despues` ms. */
async function cargarDeNuevoA(t0, despues) {
  const op = persona('operador'), O = como(op);
  await sim.planilla({ USUARIOS: [op], STOCK: [acc()], MOVIMIENTOS_PENDIENTES: [], SESIONES: [sesion(op, 'MOV_CONF', { ...MOV, op: { boton: 'mov_ok', movId: 'MOV-9', ts: '01-01-2026 10:00:00', intentos: 1 } })] });
  congelado = t0;
  await O.toca('mov_ok');
  assert.deepStrictEqual(movs().map(m => m.id_movimiento), ['MOV-9']);
  assert.strictEqual(finDe(op.telegram_id).ms, t0, 'termino a esa hora');
  congelado = t0 + despues;
  await guardar(op, 'MOV_CONF', MOV);
  await O.toca('mov_ok');
  return { op, O, preguntado: /¿Es OTRA\?/.test(O.texto()), cargados: movs().length };
}

sim.correr([
  ['op.quien: el nombre de SU renglon de USUARIOS (no el del primero) y vacio si ya no esta', async () => {
    const a = persona('operador'), b = persona('operador'), fuera = { telegram_id: 4242 };
    await sim.planilla({ USUARIOS: [a, b], SESIONES: [sesion(a, 'MOV_CONF', MOV), sesion(b, 'MOV_CONF', MOV), sesion(fuera, 'MOV_CONF', MOV)] });
    const tb = tomarOperacion(b.telegram_id, 'MOV_CONF', 'mov_ok');
    assert.strictEqual(opAbierta(b.telegram_id).quien, b.nombre);
    tb.soltar();
    const tf = tomarOperacion(fuera.telegram_id, 'MOV_CONF', 'mov_ok');
    assert.strictEqual(opAbierta(fuera.telegram_id).quien, '', 'ya no esta en USUARIOS');
    tf.soltar();
  }],

  ['"¿es OTRA?": un ms antes de los 30 minutos se pregunta (con sus dos botones, texto exacto); a los 30 justos ya no: se carga', async () => {
    const t0 = realNow();
    const antes = await cargarDeNuevoA(t0, MEDIA_HORA - 1);
    assert.strictEqual(antes.preguntado, true, 'a 29 min 59,999 s se pregunta');
    assert.strictEqual(antes.cargados, 1, 'y no se cargo');
    assert.deepStrictEqual(teclado(antes.op), [['✅ Sí, es otra|op_otra'], [`❌ No, era esa|main_menu~${datosDe(antes.op).carga}`]]);
    const justo = await cargarDeNuevoA(t0, MEDIA_HORA);
    assert.strictEqual(justo.preguntado, false, 'a los 30 minutos justos ya no se pregunta');
    assert.strictEqual(justo.cargados, 2, 'se cargo la segunda');
    congelado = null;
  }],

  ['sin boton ni texto con que retomarla, la operacion los guarda VACIOS', async () => {
    const op = persona('operador');
    await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'MOV_CONF', MOV)] });
    const dicho = [];
    await conOperacion(op.telegram_id, 'MOV_CONF', t => { dicho.push(t); }, async h => { await h.reintentar(); });
    assert.deepStrictEqual(dicho, []);
    const guardada = datosDe(op).op;
    assert.deepStrictEqual([guardada.boton, guardada.texto, guardada.fase], ['', '', 'reintentar']);
    // y en la planilla
    assert.deepStrictEqual([JSON.parse(sim.filas('SESIONES')[0].datos).op.boton, JSON.parse(sim.filas('SESIONES')[0].datos).op.texto], ['', '']);
  }],

  ['tomarOperacion sin boton ni texto: la operacion queda con los dos vacios (no con otro texto)', async () => {
    const op = persona('operador');
    await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'MOV_CONF', MOV)] });
    const h = tomarOperacion(op.telegram_id, 'MOV_CONF');
    assert.deepStrictEqual([opAbierta(op.telegram_id).boton, opAbierta(op.telegram_id).texto], ['', '']);
    h.soltar();
  }],

  ['la fase de la operacion en cada paso: "en-curso", "reintentar", "nada" y "cerrada"', async () => {
    const op = persona('operador');
    await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'MOV_CONF', MOV)] });
    const h = tomarOperacion(op.telegram_id, 'MOV_CONF', 'mov_ok');
    assert.strictEqual(h.fase, 'en-curso');
    await h.anotar();
    await h.reintentar();
    assert.strictEqual(h.fase, 'reintentar');
    h.nada();
    assert.strictEqual(h.fase, 'nada');
    assert.strictEqual(await h.cerrar(), true);
    assert.strictEqual(h.fase, 'cerrada');
    assert.strictEqual(sesionDe(op).estado, '');
    h.soltar();
  }],

  ['un reintento cuyo anotado Google NO confirma: se dice, no se hace nada y queda abierto con la fase "reintentar"', async () => {
    const op = persona('operador');
    await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'MOV_CONF', { ...MOV, op: { boton: 'mov_ok', movId: 'MOV-9', ts: '01-01-2026 10:00:00', intentos: 1, fase: 'reintentar' } })] });
    const dicho = [];
    let cayo = false;
    const put = axios.put;
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'SESIONES') && !cayo && (cayo = true) ? Promise.reject(rechazo()) : put(u, b, o)) }, () => conOperacion(op.telegram_id, 'MOV_CONF', t => { dicho.push(t); }, async () => { throw new Error('no deberia correr el trabajo'); }, { cb: 'mov_ok' })));
    assert.deepStrictEqual(dicho, ['❌ No pude anotar la operación en la planilla (Google no contestó): no hice nada. Tocá Confirmar de nuevo en un rato.']);
    const guardada = datosDe(op).op;
    assert.deepStrictEqual([sesionDe(op).estado, guardada.fase, guardada.movId, movs().length], ['MOV_CONF', 'reintentar', 'MOV-9', 0]);
    assert.strictEqual(enCurso(op.telegram_id), null, 'y la suelta');
  }],

  ['marcasDeOperaciones: solo anota ("pisada") las operaciones abiertas de ESE producto, no las de otro', async () => {
    const u1 = persona('operador'), u2 = persona('operador');
    const stock = serie => ({ serie, cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: { numero_serie: serie }, antes: 5, queda: 4, marca: '20-11-2026 10:00:00' });
    await sim.planilla({ USUARIOS: [u1, u2], SESIONES: [sesion(u1, 'VRAP_CONF', { op: { id: 'OP-A', stock: stock('A01') } }), sesion(u2, 'VRAP_CONF', { op: { id: 'OP-B', stock: stock('B02') } })] });
    const ok = await marcasDeOperaciones({ numero_serie: 'A01', ultima_actualizacion: '19-11-2026 09:00:00' }, 'OP-OTRA');
    assert.strictEqual(ok, true);
    assert.strictEqual(opAbierta(u1.telegram_id).stock.pisada, true, 'la de A01: su hora ya no prueba nada');
    assert.strictEqual(opAbierta(u2.telegram_id).stock.pisada, undefined, 'la de B02 no se toca');
  }],

  ['esperarEnCurso: false si una operacion sigue en curso al vencer el tope, true cuando se suelta (o no hay), y suelta su reloj', async () => {
    assert.strictEqual(await esperarEnCurso(30), true, 'nada en curso');
    const soltar = reservar(98765, 'la venta');
    assert.strictEqual(await esperarEnCurso(40), false, 'sigue en curso: no termino a tiempo');
    const espera = esperarEnCurso(500);   // (un tope largo: termina antes porque la sueltan)
    soltar();
    assert.strictEqual(await Promise.race([espera, new Promise(r => setTimeout(() => r('se colgo'), 300))]), true, 'apenas se suelta, termino');
    const crear = global.setTimeout, cancelar = global.clearTimeout, creados = [], cancelados = [];
    global.setTimeout = (fn, ms, ...a) => { const h = crear(fn, ms, ...a); if (ms === 777) creados.push(h); return h; };
    global.clearTimeout = h => { cancelados.push(h); return cancelar(h); };
    try { assert.strictEqual(await esperarEnCurso(777), true); } finally { global.setTimeout = crear; global.clearTimeout = cancelar; }
    assert.strictEqual(creados.length, 1);
    assert.ok(cancelados.includes(creados[0]), 'cancelo su reloj');
  }],
]);
