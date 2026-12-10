'use strict';
// LA SESION ILEGIBLE, DE PUNTA A PUNTA (09/12/2026, decision del director "lo ilegible corta, nunca se toma por vacio"; encargo bici-sesion-rota, tema cien-botnode).
// Un usuario con la fila de SESIONES rota (el JSON cortado: una operacion a medias) escribe o toca un boton. Se prueba lo que ve cada uno y lo que queda escrito:
//  - EL USUARIO: recibe SIEMPRE el mismo aviso (su operacion en curso no se pudo leer; que avise a un admin), sin botones; nada se atiende (ni el stock ni las ventas se tocan);
//  - LA PLANILLA: la fila queda byte por byte como estaba (nadie la pisa);
//  - LOS ADMINS (los activos, y el de la configuracion solo si no hay ninguno): UN aviso por fila rota, no uno por mensaje; si no le llego a ninguno, se reintenta; arreglada
//    a mano en la planilla se vuelve a leer sola (sin reiniciar), y si se rompe de nuevo se avisa de nuevo; al arrancar tambien se avisa (una fila rota de antes del reinicio);
//  - los demas usuarios siguen atendiendose igual. Todo inventado: ningun dato ni clave real.
// Correr desde bot-node:  node tests/correr.js sesion-ilegible-conducta
const { sim, assert, axios, cache, persona, acc, sesion, como, conAxios, conConsola, stockDe, processUpdate } = require('./ayudas');
const { refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { olvidarAvisos } = require('../lib/sesion-ilegible');
const { olvidarRetenidas } = require('../lib/venta-retenidas');

const TEXTO_USUARIO = '⚠️ No pude leer tu operación en curso en la planilla (los datos de tu sesión quedaron ilegibles) y no la piso: podría ser una venta o un movimiento a medias. Avisale a un admin para que la revise; hasta entonces no puedo atenderte.';
// (el reloj de la prueba lo mueve ella: la relectura tiene un respiro de 10 s y el reintento del aviso, de 60 s; lib/sesion-ilegible.js)
let reloj = Date.now();
Date.now = () => reloj;
const pasan = ms => { reloj += ms; };
const aviso = (u, motivo = 'no es un JSON válido') => `⚠️ <b>Sesión ilegible</b>: la fila de SESIONES de <b>${u.nombre}</b> (telegram_id ${u.telegram_id}) tiene datos que no se leen (${motivo}). No la piso ni la borro, y hasta que se arregle no atiendo a esa persona. Si tenía una venta o un movimiento a medias, NO la puedo retomar ni retener su producto: mirá VENTAS_BICICLETAS, VENTAS_ACCESORIOS y MOVIMIENTOS_PENDIENTES antes de borrarla. Para arreglarla: en la hoja SESIONES, dejá vacías las celdas «estado» y «datos» de esa fila; la vuelvo a leer sola cuando esa persona escriba de nuevo, sin reiniciar. Este aviso sale una sola vez por fila mientras el bot siga prendido (si se reinicia con la fila todavía rota, avisa de nuevo).`;
const CORTADO = '{"op":{"id":"OP-1","que":"la venta rápida de Bell Casco","boton":"vrap_ok_A01"},"nombre":"Ana';   // (la operacion, cortada a la mitad)
const rota = (u, datos = CORTADO) => ({ telegram_id: u.telegram_id, estado: 'VRAP_CONF', datos, ts: '' });
const textos = u => sim.mensajesA(u.telegram_id).map(m => m.text);
const filaDe = u => sim.filas('SESIONES').filter(f => String(f.telegram_id) === String(u.telegram_id));
const SIM_POST = axios.post;
const rechazo = () => Object.assign(new Error('simulado: Telegram no contesta'), { response: { status: 500, data: { description: 'simulado' } } });

/** La planilla con esa gente y el stock de un casco; el bot "recien arrancado" (no se acuerda de nadie al que ya haya avisado). */
async function base(usuarios, sesiones) {
  olvidarAvisos();
  await sim.planilla({ USUARIOS: usuarios, SESIONES: sesiones, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
}

sim.correr([
  ['un usuario con la sesion rota: recibe el aviso en cada mensaje y boton (sin botones), NADA se atiende ni se escribe, y los admins reciben UN solo aviso (no uno por mensaje)', async () => {
    const adm = persona('administrador'), apr = persona('aprobador'), inactivo = persona('administrador', { activo: 'FALSE' }), otro = persona('operador'), u = persona('operador');
    await base([adm, apr, inactivo, otro, u], [rota(u)]);
    const antes = JSON.stringify(filaDe(u));
    let dicho;
    dicho = await conConsola(async () => {
      await como(u).dice('hola');
      assert.deepStrictEqual(textos(u), [TEXTO_USUARIO]);
      assert.deepStrictEqual(sim.ultimo(u.telegram_id).reply_markup, { inline_keyboard: [] }, 'sin botones: no hay nada que tocar');
      for (const a of [adm, apr]) assert.deepStrictEqual(textos(a), [aviso(u)], 'a cada admin activo, una vez');
      assert.deepStrictEqual([textos(inactivo), textos(otro)], [[], []], 'ni al inactivo ni al operador');
      await como(u).dice('otra vez');
      await como(u).toca('vrap_ok_A01');
      await como(u).toca('main_menu');
      await como(u).toca('op_terminar');
      await como(u).manda({ photo: [{ file_id: 'F' }] });
    });
    assert.deepStrictEqual(textos(u), Array(6).fill(TEXTO_USUARIO), 'cada mensaje y cada boton, el mismo aviso');
    for (const a of [adm, apr]) assert.deepStrictEqual(textos(a), [aviso(u)], 'los admins no recibieron ninguno mas');
    assert.strictEqual(sim.llamadas.filter(l => /answerCallbackQuery$/.test(l.url)).length, 3, 'los tres botones se contestaron');
    assert.strictEqual(JSON.stringify(filaDe(u)), antes, 'la fila de la planilla, intacta');
    assert.deepStrictEqual([filaDe(u)[0].estado, filaDe(u)[0].datos], ['VRAP_CONF', CORTADO]);
    assert.strictEqual(stockDe('A01'), 5, 'el stock no se toco');
    assert.deepStrictEqual([sim.filas('VENTAS_ACCESORIOS').length, sim.filas('MOVIMIENTOS_PENDIENTES').length], [0, 0], 'no se anoto nada');
    const avisos = dicho.error.filter(l => l.includes('se les avisa a los admins'));
    assert.deepStrictEqual(avisos, [`[sesion] ${u.telegram_id}: su fila de SESIONES no se puede leer (no es un JSON válido): se les avisa a los admins`], 'el registro dice el usuario y el motivo, una vez');
    assert.ok(!dicho.error.filter(l => !l.includes('datos corruptos')).join('\n').includes('OP-1'), 'los datos solo salen en el rastro viejo de handlers (cortado a 120), no en lo nuevo');
  }],

  ['el motivo va en el aviso: una fila que se lee pero no es un objeto dice "no es un objeto"', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [rota(u, '[1,2]')]);
    await conConsola(async () => { await como(u).dice('hola'); });
    assert.deepStrictEqual(textos(adm), [aviso(u, 'no es un objeto')]);
    assert.deepStrictEqual(textos(u), [TEXTO_USUARIO]);
  }],

  ['si el que tiene la sesion rota es admin, recibe el aviso a los admins Y el suyo; los demas usuarios se atienden igual y el aviso sale aunque no escriba el de la fila rota', async () => {
    const jp = persona('administrador'), rafa = persona('administrador'), v = persona('operador');
    await base([jp, rafa, v], [rota(jp)]);
    await conConsola(async () => { await como(v).dice('talon'); });   // (otro usuario escribe: la fila rota de jp se avisa igual)
    assert.deepStrictEqual(textos(v), ['No entendí ese mensaje. Usá el menú 👇'], 'v se atiende normal');
    assert.deepStrictEqual([textos(jp), textos(rafa)], [[aviso(jp)], [aviso(jp)]]);
    await conConsola(async () => { await como(jp).dice('hola'); });
    assert.deepStrictEqual(textos(jp), [aviso(jp), TEXTO_USUARIO]);
    assert.deepStrictEqual(textos(rafa), [aviso(jp)], 'a rafa no se le repite');
  }],

  ['la fila rota de alguien que ya no esta en USUARIOS tambien se avisa (sin su nombre, con su telegram_id) y a el no se le dice nada mas que lo de siempre ("No estas registrado")', async () => {
    const adm = persona('administrador'), ido = persona('operador');
    await base([adm], [rota(ido)]);
    await conConsola(async () => { await como(ido).dice('hola'); });
    assert.deepStrictEqual(textos(adm), [aviso(ido).replace(`<b>${ido.nombre}</b> `, '')]);
    assert.deepStrictEqual(textos(ido), ['No estás registrado. Contactá al administrador.']);
  }],

  ['sin admins activos en USUARIOS el aviso va al admin de la configuracion; con dos filas repetidas rotas del mismo usuario es UN solo aviso', async () => {
    const u = persona('operador');
    await base([u], [rota(u), rota(u, 'null')]);
    await conConsola(async () => { await como(u).dice('hola'); await como(u).dice('hola'); });
    assert.deepStrictEqual(sim.mensajesA('1').map(m => m.text), [aviso(u)]);
  }],

  ['si el aviso no le llega a NINGUN admin (Telegram caido) no cuenta como avisado: el mensaje siguiente lo reintenta, y una vez que llego no se repite', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [rota(u)]);
    await conConsola(async () => {
      await conAxios({ post: (url, body, o) => (String(body.chat_id) === String(adm.telegram_id) ? Promise.reject(rechazo()) : SIM_POST(url, body, o)) }, () => como(u).dice('hola'));
      assert.deepStrictEqual(textos(adm), [], 'no le llego');
      assert.deepStrictEqual(textos(u), [TEXTO_USUARIO], 'al usuario se le dijo igual');
      await como(u).dice('hola otra vez');
      assert.deepStrictEqual(textos(adm), [], 'con respiro: no se reintenta en cada toque');
      pasan(59999);
      await como(u).dice('casi');
      assert.deepStrictEqual(textos(adm), [], 'a los 59,999 s todavia no');
      pasan(1);
      await como(u).dice('hola otra vez');
      assert.deepStrictEqual(textos(adm), [aviso(u)], 'a los 60 s, ahora si');
      pasan(120000);
      await como(u).dice('y otra');
    });
    assert.deepStrictEqual(textos(adm), [aviso(u)], 'y no se repite');
  }],

  ['arreglada a mano en la planilla (celdas vacias) se vuelve a leer SOLA en el mensaje siguiente, sin reiniciar: el usuario se atiende normal y nadie recibe otro aviso; si se rompe de nuevo, se avisa de nuevo', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [rota(u)]);
    await conConsola(async () => { await como(u).dice('hola'); });
    assert.deepStrictEqual(textos(u), [TEXTO_USUARIO]);
    const f = sim.hojas.SESIONES.find(r => String(r[0]) === String(u.telegram_id));
    f[1] = ''; f[2] = '';   // (el admin deja vacias «estado» y «datos»)
    await como(u).dice('hola');
    assert.deepStrictEqual(textos(u), [TEXTO_USUARIO, TEXTO_USUARIO], 'dentro del respiro de la relectura (10 s) no vuelve a leer: sigue como estaba');
    pasan(11000);
    await como(u).dice('hola');
    assert.deepStrictEqual(textos(u), [TEXTO_USUARIO, TEXTO_USUARIO, 'No entendí ese mensaje. Usá el menú 👇'], 'ya se atiende');
    assert.deepStrictEqual(textos(adm), [aviso(u)], 'ningun aviso mas');
    // se rompe de nuevo (el cache de este proceso, por ejemplo despues de un reinicio que la lea rota)
    const enCache = cache.sesiones.find(s => String(s.telegram_id) === String(u.telegram_id));
    enCache.estado = 'MOV_REF'; enCache.datos = '{otra vez roto';
    f[1] = 'MOV_REF'; f[2] = '{otra vez roto';
    pasan(11000);
    await conConsola(async () => { await como(u).dice('hola'); });
    assert.deepStrictEqual(textos(u).slice(3), [TEXTO_USUARIO]);
    assert.deepStrictEqual(textos(adm), [aviso(u), aviso(u)], 'se rompio de nuevo: se avisa de nuevo');
  }],

  ['con DOS filas rotas, arreglar una la hace olvidar sola (aunque la otra siga rota): si se rompe de nuevo, se avisa de nuevo; la otra no se repite', async () => {
    const adm = persona('administrador'), a = persona('operador'), b = persona('operador');
    await base([adm, a, b], [rota(a), rota(b)]);
    await conConsola(async () => { await como(a).dice('hola'); });
    assert.deepStrictEqual(textos(adm), [aviso(a), aviso(b)], 'las dos, en orden de fila');
    const f = sim.hojas.SESIONES.find(r => String(r[0]) === String(a.telegram_id));
    f[1] = ''; f[2] = '';
    pasan(11000);
    await conConsola(async () => { await como(b).dice('hola'); });   // (se vuelve a leer la de a... solo la rota: b sigue rota; a se lee de nuevo cuando escribe)
    await como(a).dice('hola');
    assert.deepStrictEqual(textos(a), [TEXTO_USUARIO, 'No entendí ese mensaje. Usá el menú 👇'], 'a ya se atiende');
    const enCache = cache.sesiones.find(s => String(s.telegram_id) === String(a.telegram_id));
    enCache.estado = 'MOV_REF'; enCache.datos = '{otra vez';
    f[1] = 'MOV_REF'; f[2] = '{otra vez';   // (y la planilla, que es lo que se vuelve a leer)
    pasan(11000);
    await conConsola(async () => { await como(b).dice('hola'); });
    assert.deepStrictEqual(textos(adm), [aviso(a), aviso(b), aviso(a)], 'a se rompio de nuevo: se avisa; b no se repite');
  }],

  ['olvidarAvisos: despues de un reinicio (la memoria en blanco) la fila que sigue rota se avisa de nuevo', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [rota(u)]);
    await conConsola(async () => { await como(u).dice('hola'); await como(u).dice('hola'); });
    assert.deepStrictEqual(textos(adm), [aviso(u)]);
    olvidarAvisos();
    await conConsola(async () => { await como(u).dice('hola'); });
    assert.deepStrictEqual(textos(adm), [aviso(u), aviso(u)]);
  }],

  ['si Google no deja releer SESIONES, sigue rota: el usuario no se atiende y los admins reciben igual su aviso', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [rota(u)]);
    sim.fallarLectura.add('SESIONES');
    const dicho = await conConsola(async () => { await como(u).dice('hola'); });
    assert.ok(dicho.error.includes('[sesion] no pude releer SESIONES en la planilla (simulador: fallo la lectura de SESIONES): el cache sigue como estaba'), dicho.error.join(' | '));
    assert.deepStrictEqual(textos(u), [TEXTO_USUARIO]);
    assert.deepStrictEqual(textos(adm), [aviso(u)]);
    assert.deepStrictEqual(filaDe(u).map(f => [f.estado, f.datos]), [['VRAP_CONF', CORTADO]]);
  }],

  ['AL ARRANCAR: una fila rota de antes del reinicio se les avisa a los admins una vez (y el mensaje que llega despues no lo repite); sin filas rotas no hay aviso', async () => {
    const adm = persona('administrador'), apr = persona('aprobador'), u = persona('operador'), v = persona('operador');
    await base([adm, apr, u, v], [rota(u), sesion(v, 'MENU', {})]);
    state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas(); olvidarAvisos();   // (un reinicio: la memoria en blanco)
    sim.telegram.enviados.length = 0;
    await conConsola(async () => {
      await arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 });
      for (const a of [adm, apr]) assert.deepStrictEqual(textos(a), [aviso(u)], 'al arrancar, a cada admin');
      assert.deepStrictEqual([textos(u), textos(v)], [[], []], 'los usuarios no reciben nada solos');
      await como(u).dice('hola');
    });
    assert.deepStrictEqual(textos(u), [TEXTO_USUARIO]);
    for (const a of [adm, apr]) assert.deepStrictEqual(textos(a), [aviso(u)], 'el mensaje de despues no repite el aviso');
    assert.strictEqual(JSON.stringify(filaDe(u).map(f => f.datos)), JSON.stringify([CORTADO]), 'la fila intacta');
  }],
]);
