'use strict';
// lib/operacion-ambigua.js (dos candidatos: el bot le pregunta a un admin): LOS MUTANTES QUE SE ESCAPABAN (tema turbo-botnode-3, 04/12/2026; 87,8 % -> la meta es 95 %).
// Planilla y Telegram de mentira; todo inventado. Se prueba lo que el bot dice y los botones con su texto EXACTO:
//  - la pregunta: al admin (con los dos botones y el menu) y a quien la hizo si no es admin (el aviso "les pregunte a los admins..." con el menu); a los admins, los botones;
//  - la respuesta: el boton se entiende solo entero (ni con algo antes ni con algo despues) y solo si la operacion esta esperando ESA hoja; el "anotado" sin la nota
//    del stock en las demas hojas (solo STOCK la lleva).
// Vivos EQUIVALENTES (explicado): el `|| []` de `/^opdec_.../.exec(cb) || []`: sin calce, `[, uid, hoja, resp] = []` y `= ["otra cosa"]` dejan las tres en undefined (el
// destructuring toma los lugares 1, 2 y 3), asi que el texto de reserva no cambia nada.
// Correr desde bot-node:  node tests/correr.js turbo3-operacion-ambigua
const { sim, assert, persona, sesion, sesionDe } = require('./ayudas');
const { preguntarAmbigua, decidirAmbigua, botonesAmbigua } = require('../lib/operacion-ambigua');

const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];
const op = (extra = {}) => ({ id: 'OP-1', que: 'la compra de Bell', estado: 'COMPRA_CONF', fase: 'reintentar', ambigua: 'COMPRAS', preguntada: true, ...extra });
/** Los mensajes que el bot mando y las veces que retomo, para mirarlos. */
function espias() {
  const dicho = [], avisos = [], retomadas = [];
  return { dicho, avisos, retomadas, ctx: (extra = {}) => ({ esAdmin: true, chatId: 7, tgSend: async (chat, texto, botones) => { dicho.push([chat, texto, botones]); }, retomar: async uid => { retomadas.push(uid); return 'retomada'; }, ...extra }) };
}

sim.correr([
  ['los botones: "✅ Sí, ya está" / "✍️ No, falta" con la hoja y el usuario, mas el menu (texto exacto)', () => {
    assert.deepStrictEqual(botonesAmbigua(5, 'COMPRAS'), [[{ text: '✅ Sí, ya está', callback_data: 'opdec_5_COMPRAS_si' }, { text: '✍️ No, falta', callback_data: 'opdec_5_COMPRAS_no' }], ...MENU]);
  }],

  ['preguntarAmbigua con el que la hizo ADMIN: la pregunta le llega a el con los botones; a los admins tambien; la operacion queda esperando', async () => {
    const e = espias(), reintentos = [];
    await preguntarAmbigua({ que: 'la compra de Bell', reintentar: async c => { reintentos.push(c); } }, 'COMPRAS', { uid: 5, nombre: 'Ana', esAdmin: true, chatId: 5, tgSend: async (...a) => { e.dicho.push(a); }, avisarAdmins: async (...a) => { e.avisos.push(a); } });
    const duda = 'no puedo saber si sus productos ya están en COMPRAS para la compra de Bell: en COMPRAS hay DOS candidatos iguales (sin la columna id_operacion la reconozco por la hora y los datos) y no elijo yo.';
    assert.deepStrictEqual(reintentos, [{ ambigua: 'COMPRAS', preguntada: true }]);
    assert.deepStrictEqual(e.dicho, [[5, `⏸️ Quedó esperando: ${duda} Decime vos:`, botonesAmbigua(5, 'COMPRAS')]]);
    assert.deepStrictEqual(e.avisos, [[`❓ <b>Ana</b>: ${duda} Mirá la planilla y decime:`, botonesAmbigua(5, 'COMPRAS')]]);
  }],

  ['preguntarAmbigua con el que la hizo NO admin: se le dice que les pregunto a los admins (con el menu) y a los admins les llegan los botones; otra hoja dice "su renglon"', async () => {
    const e = espias();
    await preguntarAmbigua({ que: 'la venta rápida', reintentar: async () => {} }, 'VENTAS_ACCESORIOS', { uid: 6, nombre: 'Beto', esAdmin: false, chatId: 6, tgSend: async (...a) => { e.dicho.push(a); }, avisarAdmins: async (...a) => { e.avisos.push(a); } });
    const duda = 'no puedo saber si su renglón ya está en VENTAS_ACCESORIOS para la venta rápida: en VENTAS_ACCESORIOS hay DOS candidatos iguales (sin la columna id_operacion la reconozco por la hora y los datos) y no elijo yo.';
    assert.deepStrictEqual(e.dicho, [[6, `⏸️ Quedó esperando: ${duda} Les pregunté a los admins: apenas uno conteste, la termino. No la cargues de nuevo.`, MENU]]);
    assert.deepStrictEqual(e.avisos, [[`❓ <b>Beto</b>: ${duda} Mirá la planilla y decime:`, botonesAmbigua(6, 'VENTAS_ACCESORIOS')]]);
  }],

  ['decidirAmbigua: el que no es admin recibe "Sin permiso." y no se toca nada', async () => {
    const u = persona('operador'), e = espias();
    await sim.planilla({ SESIONES: [sesion(u, 'COMPRA_CONF', { op: op() })] });
    const antes = sesionDe(u).datos;
    await decidirAmbigua(`opdec_${u.telegram_id}_COMPRAS_si`, e.ctx({ esAdmin: false }));
    assert.deepStrictEqual(e.dicho, [[7, 'Sin permiso.', undefined]]);
    assert.deepStrictEqual([e.retomadas, sesionDe(u).datos], [[], antes]);
  }],

  ['decidirAmbigua con la respuesta de una hoja que NO es STOCK: la anota en la operacion ("si" / "no"), lo dice sin la nota del stock y la retoma', async () => {
    for (const [resp, dice] of [['si', 'ya estaba'], ['no', 'faltaba']]) {
      const u = persona('operador'), e = espias();
      await sim.planilla({ SESIONES: [sesion(u, 'COMPRA_CONF', { op: op() })] });
      const r = await decidirAmbigua(`opdec_${u.telegram_id}_COMPRAS_${resp}`, e.ctx());
      assert.strictEqual(r, 'retomada');
      assert.deepStrictEqual(e.dicho, [[7, `✅ Anotado: ${dice}. Termino la compra de Bell.`, MENU]]);
      assert.deepStrictEqual(e.retomadas, [String(u.telegram_id)]);
      const guardada = JSON.parse(sesionDe(u).datos).op;
      assert.deepStrictEqual([guardada.decisiones, guardada.ambigua, guardada.preguntada, guardada.dudosa], [{ COMPRAS: resp }, undefined, undefined, undefined]);
    }
  }],

  ['decidirAmbigua con una pregunta de STOCK que haya quedado de antes: la deja A VERIFICAR (dudosa, tambien con el "si") y dice que el stock se decide con Revisar venta', async () => {
    for (const resp of ['si', 'no']) {
      const u = persona('operador'), e = espias();
      await sim.planilla({ SESIONES: [sesion(u, 'VRAP_CONF', { op: op({ ambigua: 'STOCK', que: 'la venta rápida' }) })] });
      await decidirAmbigua(`opdec_${u.telegram_id}_STOCK_${resp}`, e.ctx());
      assert.deepStrictEqual(e.dicho, [[7, `✅ Anotado: ${resp === 'si' ? 'ya estaba' : 'faltaba'}. Termino la venta rápida. Su stock lo decidís con 🔄 Revisar venta: te muestro el número de ahora.`, MENU]]);
      const guardada = JSON.parse(sesionDe(u).datos).op;
      assert.deepStrictEqual([guardada.dudosa, guardada.decisiones, guardada.ambigua], [true, undefined, undefined]);
    }
  }],

  ['decidirAmbigua: el boton se entiende solo entero (ni con algo antes ni con algo despues) y solo si la operacion espera ESA hoja: si no, "esa pregunta ya no esta" y no se toca nada', async () => {
    const u = persona('operador'), YA_NO = 'ℹ️ Esa pregunta ya no está: la operación ya terminó, o ya contestó otro admin.';
    await sim.planilla({ SESIONES: [sesion(u, 'COMPRA_CONF', { op: op() })] });
    const antes = sesionDe(u).datos;
    for (const cb of [`x${'opdec_'}${u.telegram_id}_COMPRAS_si`, `opdec_${u.telegram_id}_COMPRAS_sixx`, `opdec_${u.telegram_id}_COMPRAS_si\nsobra`, `opdec_${u.telegram_id}_FACTURAS_si`, `opdec_${u.telegram_id}_COMPRAS_quizas`]) {
      const e = espias();
      await decidirAmbigua(cb, e.ctx());
      assert.deepStrictEqual(e.dicho, [[7, YA_NO, MENU]], cb);
      assert.deepStrictEqual([e.retomadas, sesionDe(u).datos], [[], antes], cb);
    }
    // sin operacion (ya termino)
    const otra = persona('operador'), e = espias();
    await sim.planilla({ SESIONES: [sesion(otra, '', {})] });
    await decidirAmbigua(`opdec_${otra.telegram_id}_COMPRAS_si`, e.ctx());
    assert.deepStrictEqual(e.dicho, [[7, YA_NO, MENU]]);
  }],

  ['decidirAmbigua: si Google no confirma la respuesta, el cache vuelve a como estaba, se dice y no se retoma', async () => {
    const u = persona('operador'), e = espias();
    await sim.planilla({ SESIONES: [sesion(u, 'COMPRA_CONF', { op: op() })] });
    const antes = sesionDe(u).datos, axios = require('axios'), put = axios.put, e0 = console.error;
    axios.put = (url, b, o) => (decodeURIComponent(url).includes('/values/SESIONES!') ? Promise.reject(new Error('simulado')) : put(url, b, o));
    console.error = () => {};
    try { await decidirAmbigua(`opdec_${u.telegram_id}_COMPRAS_si`, e.ctx()); } finally { axios.put = put; console.error = e0; }
    assert.deepStrictEqual(e.dicho, [[7, '❌ No pude anotar tu respuesta en la planilla (Google no contestó): tocá de nuevo en un rato.', botonesAmbigua(u.telegram_id, 'COMPRAS')]]);
    assert.deepStrictEqual([e.retomadas, sesionDe(u).datos], [[], antes]);
  }],
]);
