'use strict';
// LA AUDITORIA DEL STOCK DEL BOT VIEJO (24/11/2026), parte 3 (aprobar: las escrituras que fallan). Es una parte de tests/handlers-auditoria-stock.test.js (partida el 02/12/2026: sola tardaba 30 s y pasaba el tope
// de 60 s del corredor con la PC cargada); lo que prueba y por que esta explicado alla. Planilla y Telegram de mentira (tests/simulador.js); todo inventado, ninguna clave.
// Correr desde bot-node:  node tests/correr.js handlers-auditoria-stock-aprobar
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
  // ── 3. APROBAR: LAS ESCRITURAS QUE FALLAN ─────────────────────────────────────────────────────────────────────────────────────────────────
  ['3a. aprobar con el STOCK que no se pudo escribir: NO dice "Stock actualizado", el movimiento queda A MEDIO APROBAR con su stock de antes (ronda 4), el cache vuelve a lo real y Revisar suma UNA vez', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-1', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    await conConsola(() => conAxios(fallanEscrituras('STOCK'), () => a.toca('apr_MOV-1')));
    assert.ok(!/Stock actualizado/.test(todo(a)), 'no puede decir que actualizo');
    assert.match(a.texto(), /No pude escribir el stock de <b>A01<\/b> \(Google no contestó\): sigue en 5\. El movimiento <b>MOV-1<\/b> quedó a medio aprobar: tocá 🔄 Revisar de nuevo/);
    assert.strictEqual(stockDe('A01'), 5, 'en la planilla no cambio');
    assert.strictEqual(cache.stock[0].stock_actual, '5', 'el cache tampoco: vuelve a lo que habia');
    assert.deepStrictEqual([movs()[0].estado, String(movs()[0].stock_antes)], ['aprobando', '5']);
    assert.deepStrictEqual(historial(), []);
    // reintenta (ahora Google contesta): se suma una vez
    await a.toca('apr_MOV-1');
    assert.strictEqual(stockDe('A01'), 7);
    assert.strictEqual(movs()[0].estado, 'aprobado');
    assert.strictEqual(historial().length, 1);
    assert.match(a.texto(), /aprobado\.\nStock actualizado/);
  }],

  ['3b. si el STOCK "fallo" pero Google lo aplico igual (se perdio la respuesta), no se repite: se mira la planilla de verdad y se sigue como si hubiera salido', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-1', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    const original = axios.put;
    const seAplicaYSeCae = { put: async (url, body, opts) => { const r = await original(url, body, opts); if (enHoja(url, 'STOCK')) throw rechazo(); return r; } };
    await conConsola(() => conAxios(seAplicaYSeCae, () => a.toca('apr_MOV-1')));
    assert.strictEqual(stockDe('A01'), 7, 'una sola vez');
    assert.strictEqual(movs()[0].estado, 'aprobado');
    assert.strictEqual(historial().length, 1);
    assert.match(a.texto(), /aprobado\.\nStock actualizado/);
  }],

  ['3c. si el STOCK no salio y ni siquiera se puede comprobar: queda A MEDIO APROBAR (no "rechazalo"), con el boton "Revisar de nuevo" que relee la planilla y decide con la regla', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-31', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    const getOriginal = axios.get, putOriginal = axios.put;
    let caido = false;   // Google se cae al escribir el STOCK: ni la escritura ni la lectura que comprueba salen
    const seCae = { put: (url, b, o) => (enHoja(url, 'STOCK') ? (caido = true, Promise.reject(rechazo())) : putOriginal(url, b, o)), get: (url, o) => (caido && decodeURIComponent(url).includes('/values/STOCK!A:Z') ? Promise.reject(rechazo()) : getOriginal(url, o)) };
    await conConsola(() => conAxios(seCae, () => a.toca('apr_MOV-31')));
    assert.ok(!/Stock actualizado|rechazalo/.test(todo(a)));
    assert.match(a.texto(), /No pude confirmar con Google si quedó escrito el stock de <b>A01<\/b>\. El movimiento <b>MOV-31<\/b> quedó a medio aprobar \(el stock de antes era 5\)\. Tocá 🔄 Revisar de nuevo: relee la planilla y, si el stock ya está en 7, solo lo cierra \(no suma dos veces\); si sigue en 5, lo aplica; si dice otra cosa, no toca nada y te avisa\./);
    assert.deepStrictEqual(a.botones(), ['apr_MOV-31', 'pendientes', 'main_menu']);
    assert.deepStrictEqual([movs()[0].estado, String(movs()[0].stock_antes), stockDe('A01')], ['aprobando', '5', 5], 'la fase 1 quedo en la planilla');
    // sigue caido: revisar no toca nada
    await conConsola(() => conAxios({ get: (url, o) => (decodeURIComponent(url).includes('/values/STOCK!A:Z') ? Promise.reject(rechazo()) : getOriginal(url, o)) }, () => a.toca('apr_MOV-31')));
    assert.match(a.texto(), /No pude leer la planilla \(Google no contestó\), así que no toqué nada del movimiento <b>MOV-31<\/b>/);
    // Google volvio: el stock sigue en 5 (lo de antes) -> lo aplica, UNA vez
    await a.toca('apr_MOV-31');
    assert.match(a.texto(), /aprobado\.\nStock actualizado/);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, historial().length], [7, 'aprobado', 1]);
  }],

  ['3d. si el STOCK salio pero el movimiento no se pudo marcar aprobado: lo dice (el stock SI quedo), no avisa al operador ni escribe HISTORIAL; aunque se recargue el cache (o se reinicie), revisarlo lo CIERRA sin sumar de nuevo', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-32', numero_serie: 'A01', id_producto: 'A01', cantidad: 2, telegram_id_operador: 777 })], HISTORIAL: [] });
    const original = axios.put;
    const noMarcaAprobado = { put: (url, b, o) => (enHoja(url, 'MOVIMIENTOS_PENDIENTES') && JSON.stringify(b).includes('"aprobado"') ? Promise.reject(rechazo()) : original(url, b, o)) };
    await conConsola(() => conAxios(noMarcaAprobado, () => a.toca('apr_MOV-32')));
    assert.ok(!/aprobado\.\nStock actualizado/.test(todo(a)));
    assert.match(a.texto(), /Movimiento <b>MOV-32<\/b>: el stock de <b>A01<\/b> SÍ quedó en 7, pero no pude marcarlo aprobado en la planilla\. Tocá 🔄 Revisar de nuevo: ve que el stock ya está y solo lo cierra \(no suma dos veces\)\./);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, historial().length], [7, 'aprobando', 0], 'el HISTORIAL va recien con la marca: si no, revisarlo lo repetiria');
    assert.strictEqual(sim.mensajesA(777).length, 0, 'al operador no se le dice "aprobado" si no quedo aprobado');
    await S.refreshCache(); await sim.esperarRed();                      // la recarga de cada 20 s (o un reinicio): la planilla dice "aprobando"
    assert.strictEqual(cache.movimientos[0].estado, 'aprobando');
    await a.toca('apr_MOV-32');                                            // revisar: 5 + 2 = 7 ya esta -> solo lo cierra
    assert.match(a.texto(), /aprobado\.\nStock actualizado/);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, historial().length], [7, 'aprobado', 1], 'no se sumo dos veces');
    assert.match(sim.mensajesA(777)[0].text, /fue aprobado por/);
    // y si ni la fase 1 sale ("aprobando"): no se toco nada, sigue pendiente
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-34', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    await conConsola(() => conAxios(fallanEscrituras('MOVIMIENTOS_PENDIENTES'), () => a.toca('apr_MOV-34')));
    assert.match(a.texto(), /No pude empezar la aprobación del movimiento <b>MOV-34<\/b> \(Google no contestó\): no toqué el stock de <b>A01<\/b> \(sigue en 5\) y el movimiento sigue pendiente\. Tocá Aprobar de nuevo\./);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, cache.movimientos[0].estado], [5, 'pendiente', 'pendiente']);
  }],

  ['3e. si lo que no salio es el renglon de HISTORIAL: el stock y el movimiento quedan bien, y se avisa que falta ese renglon', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-33', numero_serie: 'A01', id_producto: 'A01', cantidad: 2, telegram_id_operador: 778 })], HISTORIAL: [] });
    await conConsola(() => conAxios(fallanEscrituras('HISTORIAL'), () => a.toca('apr_MOV-33')));
    assert.match(a.texto(), /Movimiento <b>MOV-33<\/b> aprobado: el stock de <b>A01<\/b> quedó en 7\.\n⚠️ No pude escribir su renglón en HISTORIAL\.$/);
    assert.strictEqual(stockDe('A01'), 7);
    assert.strictEqual(movs()[0].estado, 'aprobado');
    assert.deepStrictEqual(historial(), []);
    assert.match(sim.mensajesA(778)[0].text, /fue aprobado por/, 'el movimiento SI quedo aprobado: el operador se entera');
  }],

  ['3f. dos admins aprueban a la vez: lo mismo UNA vez; dos movimientos del mismo producto se suman los dos; y si uno desaparece mientras espera su turno, se avisa', async () => {
    pasaUnMinuto();
    const j = persona('administrador'), r = persona('administrador');
    await sim.planilla({ USUARIOS: [j, r], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [
      mov({ id_movimiento: 'MOV-1', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 }), mov({ id_movimiento: 'MOV-2', numero_serie: 'A01', id_producto: 'A01', cantidad: 3 })], HISTORIAL: [] });
    await Promise.all([processUpdate(sim.boton(j.telegram_id, 'apr_MOV-1')), processUpdate(sim.boton(r.telegram_id, 'apr_MOV-1'))]);
    await sim.esperarRed();
    assert.strictEqual(stockDe('A01'), 7, 'el mismo movimiento, una sola vez');
    assert.match(sim.ultimo(r.telegram_id).text, /ya fue aprobado/);
    await Promise.all([processUpdate(sim.boton(j.telegram_id, 'apr_MOV-2')), processUpdate(sim.boton(r.telegram_id, 'apr_MOV-2'))]);
    await sim.esperarRed();
    assert.strictEqual(stockDe('A01'), 10);
    // dos movimientos distintos del mismo producto a la vez: se suman los dos
    await sim.planilla({ USUARIOS: [j, r], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [
      mov({ id_movimiento: 'MOV-1', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 }), mov({ id_movimiento: 'MOV-2', numero_serie: 'A01', id_producto: 'A01', cantidad: 3 })], HISTORIAL: [] });
    await Promise.all([processUpdate(sim.boton(j.telegram_id, 'apr_MOV-1')), processUpdate(sim.boton(r.telegram_id, 'apr_MOV-2'))]);
    await sim.esperarRed();
    assert.strictEqual(stockDe('A01'), 10, 'los dos, sin pisarse');
    // el segundo desaparece de la planilla mientras espera su turno (mientras el primero escribe el stock)
    await sim.planilla({ USUARIOS: [j, r], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [
      mov({ id_movimiento: 'MOV-1', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 }), mov({ id_movimiento: 'MOV-2', numero_serie: 'A01', id_producto: 'A01', cantidad: 3 })], HISTORIAL: [] });
    const original = axios.put;
    let saco = false;
    const lo = { put: (url, body, opts) => { if (!saco && enHoja(url, 'STOCK')) { saco = true; cache.movimientos.splice(cache.movimientos.findIndex(m => m.id_movimiento === 'MOV-2'), 1); } return original(url, body, opts); } };
    await conAxios(lo, async () => { await Promise.all([processUpdate(sim.boton(j.telegram_id, 'apr_MOV-1')), processUpdate(sim.boton(r.telegram_id, 'apr_MOV-2'))]); await sim.esperarRed(); });
    assert.ok(saco);
    assert.strictEqual(stockDe('A01'), 7);
    assert.strictEqual(sim.ultimo(r.telegram_id).text, 'Movimiento no encontrado.');
  }],

]);
