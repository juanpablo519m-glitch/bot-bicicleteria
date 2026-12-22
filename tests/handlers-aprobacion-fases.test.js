'use strict';
// APROBAR Y RECHAZAR POR TELEGRAM, ronda 3 de la auditoria del stock (24/11/2026; las sondas R3, R4, R5 y el "dudoso" de la revision 2, que FALLABAN antes):
// NADA SE ANUNCIA HASTA QUE GOOGLE CONFIRMO, Y LA PLANILLA ES LA MEMORIA. La aprobacion queda en dos fases en la planilla ("aprobando" con el stock de antes); lo que
// quedo a medio aprobar se ve en Pendientes con "🔄 Revisar de nuevo" y se resuelve con la regla aunque el bot se haya reiniciado; el rechazo que no quedo se dice y
// el operador no se entera; un Telegram colgado no frena la venta del mismo producto. Planilla y Telegram de mentira; todo inventado.
// Correr desde bot-node:  node tests/correr.js handlers-aprobacion-fases
const { sim, assert, axios, cache, processUpdate, persona, acc, mov, sesion, stockDe, sesionDe, como, todo, conAxios, conConsola } = require('./ayudas');

const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const historial = () => sim.filas('HISTORIAL');
const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const espera = ms => new Promise(r => setTimeout(r, ms));
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const fallaPut = (cuando) => { const original = axios.put; return { put: (u, b, o) => (cuando(u, b) ? Promise.reject(rechazo()) : original(u, b, o)) }; };
const deHoja = hoja => u => enHoja(u, hoja);
const esMarca = estado => (u, b) => enHoja(u, 'MOVIMIENTOS_PENDIENTES') && JSON.stringify(b).includes(`"${estado}"`);
/** Un reinicio del bot: se pierde todo lo de memoria y el cache se vuelve a leer de la planilla (la que quedo). */
const reinicio = async (usuarios) => sim.planilla({ USUARIOS: usuarios, STOCK: sim.filas('STOCK'), MOVIMIENTOS_PENDIENTES: movs(), HISTORIAL: historial() });

sim.correr([
  ['R3. un RECHAZO que no quedo en la planilla: se le dice al admin, el operador NO se entera, no hay renglon; sigue pendiente y despues se puede aprobar', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), a2 = persona('administrador'), op = persona('operador'), A = como(a1), B = como(a2), O = como(op);
    await sim.planilla({ USUARIOS: [a1, a2, op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-R3', tipo: 'salida', numero_serie: 'A01', id_producto: 'A01', cantidad: 2, telegram_id_operador: op.telegram_id })], HISTORIAL: [] });
    await conConsola(() => conAxios(fallaPut(deHoja('MOVIMIENTOS_PENDIENTES')), async () => { await B.toca('rej_MOV-R3'); await B.dice('no corresponde'); await B.toca('rejok'); }));
    assert.match(B.texto(), /No pude marcar el movimiento <b>MOV-R3<\/b> como rechazado \(Google no contestó\): sigue pendiente y no le avisé a nadie\. Rechazalo de nuevo\./);
    assert.deepStrictEqual(O.recibidos(), [], 'el operador no se entera de un rechazo que no quedo');
    assert.deepStrictEqual([movs()[0].estado, historial().length, (sesionDe(a2) || {}).estado], ['pendiente', 0, '']);
    await reinicio([a1, a2, op]);
    await A.toca('apr_MOV-R3');
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado], [3, 'aprobado']);
    // y el que si quedo: el operador se entera con el motivo
    await sim.planilla({ USUARIOS: [a1, op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-R3b', tipo: 'salida', numero_serie: 'A01', id_producto: 'A01', telegram_id_operador: op.telegram_id })], HISTORIAL: [] });
    await A.toca('rej_MOV-R3b'); await A.dice('mal cargado'); await A.toca('rejok');
    assert.match(A.texto(), /Movimiento <b>MOV-R3b<\/b> rechazado\./);
    assert.match(O.texto(), /fue rechazado por .*\nMotivo: mal cargado/);
    // un motivo para un movimiento que ya no esta
    await sim.planilla({ USUARIOS: [a1], STOCK: [], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(a1, 'WAIT_REJ', { movId: 'MOV-NO' })] });
    await A.dice('tarde');
    assert.strictEqual(A.texto(), 'Movimiento no encontrado.');
    assert.strictEqual(sesionDe(a1).estado, '');
  }],

  ['R4. stock escrito + movimiento sin marcar + REINICIO: la segunda aprobacion NO suma de nuevo (la planilla dice "aprobando" con el stock de antes: solo lo cierra)', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), a2 = persona('administrador'), A = como(a1), B = como(a2);
    await sim.planilla({ USUARIOS: [a1, a2], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-R4', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    await conConsola(() => conAxios(fallaPut(esMarca('aprobado')), () => A.toca('apr_MOV-R4')));
    assert.match(A.texto(), /SÍ quedó en 7, pero no pude marcarlo aprobado/);
    assert.deepStrictEqual(A.botones(), ['apr_MOV-R4', 'pendientes', 'main_menu']);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, String(movs()[0].stock_antes)], [7, 'aprobando', '5']);
    await reinicio([a1, a2]);
    // en Pendientes se ve, a medio aprobar, con el boton de revisar (no Aprobar/Rechazar)
    await B.toca('pendientes');
    assert.match(B.texto(), /^⏳ <b>Movimiento a medio aprobar<\/b>\n\nID: MOV-R4\n/);
    assert.deepStrictEqual(B.botones(), ['apr_MOV-R4']);
    await B.toca('apr_MOV-R4');
    assert.match(B.texto(), /aprobado\.\nStock actualizado\./);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, historial().map(h => h.estado)], [7, 'aprobado', ['aprobado']]);
  }],

  ['R4b. a medio aprobar y el stock lo cambio OTRA cosa en el medio: no toca y dice lo que ve; el stock "de antes" se aplica una vez', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), A = como(a1);
    await sim.planilla({ USUARIOS: [a1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 4 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-R4b', estado: 'aprobando', stock_antes: 5, numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    await A.toca('apr_MOV-R4b');
    assert.match(A.texto(), /cuando empezó, el stock de <b>A01<\/b> era 5 \(tenía que quedar en 7\) y ahora STOCK dice 4\./);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, historial().length], [4, 'aprobando', 0]);
    // el boton de rechazar de un mensaje viejo tampoco: se revisa
    await A.toca('rej_MOV-R4b');
    assert.match(A.texto(), /quedó a medio aprobar: no se puede rechazar así/);
    assert.notStrictEqual((sesionDe(a1) || {}).estado, 'WAIT_REJ');
  }],

  ['"dudoso": el boton "🔄 Revisar de nuevo" (no "rechazalo"); con Google de vuelta relee y, si el stock sigue como antes, lo aplica UNA vez', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), A = como(a1);
    await sim.planilla({ USUARIOS: [a1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-D', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    const original = { put: axios.put, get: axios.get };
    let caido = false;
    await conConsola(() => conAxios({
      put: (u, b, o) => (enHoja(u, 'STOCK') ? (caido = true, Promise.reject(rechazo())) : original.put(u, b, o)),
      get: (u, o) => (caido && enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : original.get(u, o)),
    }, () => A.toca('apr_MOV-D')));
    assert.match(A.texto(), /quedó a medio aprobar \(el stock de antes era 5\)\. Tocá 🔄 Revisar de nuevo/);
    assert.ok(!/rechazalo/.test(todo(A)));
    await A.toca(A.botones()[0]);
    assert.match(A.texto(), /aprobado\.\nStock actualizado\./);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, historial().length], [7, 'aprobado', 1]);
  }],

  ['X1 (revision r3). "dudoso" con el stock SI escrito: el producto queda TOMADO; la venta se frena (al operador sin boton, al admin con "Revisar"); revisar no suma de nuevo', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), op = persona('operador'), A = como(a1), O = como(op);
    await sim.planilla({ USUARIOS: [a1, op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-X1', numero_serie: 'A01', id_producto: 'A01', cantidad: 1 })], HISTORIAL: [], VENTAS_ACCESORIOS: [] });
    const original = { put: axios.put, get: axios.get };
    let caido = false;
    await conConsola(() => conAxios({
      put: async (u, b, o) => { if (!caido && enHoja(u, 'STOCK')) { caido = true; await original.put(u, b, o); throw rechazo(); } return original.put(u, b, o); },
      get: (u, o) => (caido === true && enHoja(u, 'STOCK') ? (caido = 'leido', Promise.reject(rechazo())) : original.get(u, o)),
    }, () => A.toca('apr_MOV-X1')));
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado], [6, 'aprobando']);
    await O.toca('vrap_A01'); await O.dice('Ana, Efectivo'); await O.toca('vrap_ok_A01');
    assert.strictEqual(O.texto(), '⏳ <b>Bell Casco Sport</b> (A01) tiene el movimiento <b>MOV-X1</b> a medio aprobar: hasta que un admin lo resuelva (🔄 Revisar de nuevo) no se vende. No toqué nada.');
    assert.deepStrictEqual(O.botones(), ['main_menu']);
    assert.strictEqual(sesionDe(op).estado, 'VRAP_CONF', 'la venta queda abierta para cuando se resuelva');
    await A.toca('vrap_A01'); await A.dice('Beto, Efectivo'); await A.toca('vrap_ok_A01');
    assert.deepStrictEqual(A.botones(), ['apr_MOV-X1', 'pendientes', 'main_menu'], 'al admin, el boton para revisarlo');
    assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').length], [6, 0]);
    await A.toca('apr_MOV-X1');                                        // revisar: 5 + 1 ya esta -> solo cierra
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, historial().length], [6, 'aprobado', 1]);
    await O.toca('vrap_ok_A01');                                       // ahora si se vende
    assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').length], [5, 1], '5 + 1 - 1');
  }],

  ['X2 (revision r3). "dudoso" con el stock NO escrito + otra entrada del mismo producto: la otra se frena (TOMADO) hasta revisar; despues van las dos: 5 + 1 + 1', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), A = como(a1);
    await sim.planilla({ USUARIOS: [a1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-X2a', numero_serie: 'A01', id_producto: 'A01', cantidad: 1 }), mov({ id_movimiento: 'MOV-X2b', numero_serie: 'A01', id_producto: 'A01', cantidad: 1 })], HISTORIAL: [] });
    const original = { put: axios.put, get: axios.get };
    let caido = false;
    await conConsola(() => conAxios({
      put: (u, b, o) => (!caido && enHoja(u, 'STOCK') ? (caido = true, Promise.reject(rechazo())) : original.put(u, b, o)),
      get: (u, o) => (caido === true && enHoja(u, 'STOCK') ? (caido = 'leido', Promise.reject(rechazo())) : original.get(u, o)),
    }, () => A.toca('apr_MOV-X2a')));
    await reinicio([a1]);
    await A.toca('apr_MOV-X2b');
    assert.match(A.texto(), /^⏳ <b>A01<\/b> tiene el movimiento <b>MOV-X2a<\/b> a medio aprobar: hasta resolverlo no apruebo otro movimiento de ese producto/);
    assert.deepStrictEqual(A.botones(), ['apr_MOV-X2a', 'pendientes', 'main_menu']);
    assert.strictEqual(stockDe('A01'), 5);
    await A.toca('apr_MOV-X2a');                                       // revisar: sigue en 5 -> aplica
    await A.toca('apr_MOV-X2b');
    assert.deepStrictEqual([stockDe('A01'), movs().map(m => m.estado), historial().length], [7, ['aprobado', 'aprobado'], 2]);
  }],

  ['X3 (revision r3). reinicio entre la fase 2 y la 3 (planilla: "aprobando" antes 5, STOCK 6) + una salida del mismo producto: la salida espera; revisar cierra; queda 5 + 1 - 1; tampoco se traslada', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), op = persona('operador'), A = como(a1), O = como(op);
    await sim.planilla({ USUARIOS: [a1, op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 6 })], HISTORIAL: [],
      MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-X3a', estado: 'aprobando', stock_antes: 5, numero_serie: 'A01', id_producto: 'A01', cantidad: 1 }), mov({ id_movimiento: 'MOV-X3b', tipo: 'salida', numero_serie: 'A01', id_producto: 'A01', cantidad: 1 })],
      SESIONES: [sesion(op, 'TRANSF2_CONF', { origen: 'local', destino: 'galpon', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', rodado: '' }), sesion(a1, 'TRANSF2_CONF', { origen: 'local', destino: 'galpon', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', rodado: '' })] });
    await A.toca('apr_MOV-X3b');
    assert.match(A.texto(), /tiene el movimiento <b>MOV-X3a<\/b> a medio aprobar/);
    await O.toca('t2_ok');
    assert.strictEqual(O.texto(), '⏳ <b>Bell Casco Sport</b> (A01) tiene el movimiento <b>MOV-X3a</b> a medio aprobar: hasta que un admin lo resuelva (🔄 Revisar de nuevo) no se traslada. No toqué nada.');
    await A.toca('t2_ok');
    assert.deepStrictEqual(A.botones(), ['apr_MOV-X3a', 'pendientes', 'main_menu']);
    assert.deepStrictEqual([sim.filas('STOCK')[0].ubicacion, historial().length], ['local', 0]);
    await A.toca('apr_MOV-X3a');
    await A.toca('apr_MOV-X3b');
    assert.deepStrictEqual([stockDe('A01'), movs().map(m => m.estado)], [5, ['aprobado', 'aprobado']]);
  }],

  ['falta la columna T en la pestana: la aprobacion lo dice claro y no toca nada; "dudoso" de la fase 1 dice que el stock NO se toco', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), A = como(a1);
    await sim.planilla({ USUARIOS: [a1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-T', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    sim.columnasMax.MOVIMIENTOS_PENDIENTES = 19;
    await conConsola(() => A.toca('apr_MOV-T'));
    assert.match(A.texto(), /^❌ Falta la columna T en MOVIMIENTOS_PENDIENTES \(ahí anoto el stock de antes de cada aprobación\): no aprobé el movimiento <b>MOV-T<\/b> ni toqué el stock\./);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado], [5, 'pendiente']);
    delete sim.columnasMax.MOVIMIENTOS_PENDIENTES;
    const original = axios.put;
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'MOVIMIENTOS_PENDIENTES') && JSON.stringify(b).includes('"aprobando"') ? (sim.fallarLectura.add('MOVIMIENTOS_PENDIENTES'), Promise.reject(rechazo())) : original(u, b, o)) }, () => A.toca('apr_MOV-T')));
    assert.match(A.texto(), /quedó marcado "aprobando"\. El stock de <b>A01<\/b> NO se tocó \(sigue en 5\)\./);
    assert.deepStrictEqual(A.botones(), ['apr_MOV-T', 'pendientes', 'main_menu']);
    await A.toca('apr_MOV-T');
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado], [7, 'aprobado']);
  }],

  ['Pendientes lista lo pendiente con Aprobar/Rechazar; un aprobar o rechazar de alguien sin permiso, o de un movimiento que no esta, no toca nada', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), op = persona('operador'), A = como(a1), O = como(op);
    await sim.planilla({ USUARIOS: [a1, op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-P', numero_serie: 'A01', id_producto: 'A01' }), mov({ id_movimiento: 'MOV-Y', estado: 'aprobado' })], HISTORIAL: [] });
    await A.toca('pendientes');
    assert.match(A.texto(), /^📋 <b>Movimiento pendiente<\/b>\n\nID: MOV-P\n/);
    assert.deepStrictEqual(A.botones(), ['apr_MOV-P', 'rej_MOV-P']);
    await O.toca('apr_MOV-P'); await O.toca('rej_MOV-P');
    assert.deepStrictEqual(O.recibidos().map(m => m.text), ['Sin permiso.', 'Sin permiso.']);
    await A.toca('apr_MOV-NO');
    assert.strictEqual(A.texto(), 'Movimiento no encontrado.');
    await A.toca('rej_MOV-NO');
    assert.strictEqual(A.texto(), 'Movimiento no encontrado.');
    await A.toca('rej_MOV-Y');
    assert.match(A.texto(), /ya fue aprobado/);
    assert.strictEqual(stockDe('A01'), 5);
  }],

  ['Y4 (revision r4). un movimiento escrito a mano con tipo "Entrada" se aprueba SUMANDO; uno con un tipo que no se entiende no se aprueba ni toca nada', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), A = como(a1);
    await sim.planilla({ USUARIOS: [a1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-Y4', tipo: 'Entrada', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 }), mov({ id_movimiento: 'MOV-Y4b', tipo: 'devolucion', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    await A.toca('apr_MOV-Y4');
    assert.deepStrictEqual([A.texto(), stockDe('A01'), movs()[0].estado], ['✅ Movimiento <b>MOV-Y4</b> aprobado.\nStock actualizado.', 7, 'aprobado']);
    await A.toca('apr_MOV-Y4b');
    assert.match(A.texto(), /^❌ El tipo del movimiento <b>MOV-Y4b<\/b> es "<code>devolucion<\/code>": tiene que ser entrada o salida\. No lo aprobé ni toqué el stock/);
    assert.deepStrictEqual([stockDe('A01'), movs()[1].estado], [7, 'pendiente']);
  }],

  ['POSIBLE 7 (revision r4). un "aprobando" cuyo producto ya no esta: Revisar ofrece Rechazar, y el rechazo anda (con el porque); uno que se puede terminar no se rechaza', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), op = persona('operador'), A = como(a1), O = como(op);
    await sim.planilla({ USUARIOS: [a1, op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [],
      MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-P7', estado: 'aprobando', stock_antes: 5, numero_serie: 'X9', id_producto: 'X9', cantidad: 1, telegram_id_operador: op.telegram_id }), mov({ id_movimiento: 'MOV-P7b', estado: 'aprobando', stock_antes: 5, numero_serie: 'A01', id_producto: 'A01', cantidad: 1 })] });
    await A.toca('apr_MOV-P7');
    assert.match(A.texto(), /sigue a medio aprobar\. Revisá el número de serie en la planilla o rechazalo/);
    assert.deepStrictEqual(A.botones(), ['rej_MOV-P7', 'pendientes', 'main_menu']);
    await A.toca('rej_MOV-P7');
    assert.strictEqual(A.texto(), 'Motivo del rechazo:');
    await A.dice('el producto no existe'); await A.toca('rejok');
    assert.strictEqual(A.texto(), '❌ Movimiento <b>MOV-P7</b> rechazado.\n(Estaba a medio aprobar, pero su producto <b>X9</b> ya no está en STOCK: no había stock que deshacer.)');
    assert.deepStrictEqual([movs()[0].estado, O.texto()], ['rechazado', '❌ Tu movimiento <b>MOV-P7</b> fue rechazado por ' + a1.nombre + '.\nMotivo: el producto no existe']);
    await A.toca('rej_MOV-P7b');   // se puede terminar (stock 5 = antes): se revisa, no se rechaza
    assert.match(A.texto(), /^⚠️ El movimiento <b>MOV-P7b<\/b> quedó a medio aprobar: no se puede rechazar así/);
    assert.strictEqual(movs()[1].estado, 'aprobando');
  }],

  ['R5. Telegram COLGADO con el aviso de una aprobacion: la venta del mismo producto no queda esperando (los avisos van fuera de la fila); todo pedido a Telegram lleva tope de 15 s', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), op = persona('operador');
    await sim.planilla({ USUARIOS: [a1, op], STOCK: [acc({ numero_serie: 'A05', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-R5', numero_serie: 'A05', id_producto: 'A05', cantidad: 2 })], HISTORIAL: [], VENTAS_ACCESORIOS: [] });
    const original = axios.post;
    let colgado = false;
    const topes = new Set();
    await conAxios({ post: (u, b, o) => { if (/api\.telegram\.org/.test(u)) topes.add(o && o.timeout); return /sendMessage/.test(u) && /aprobado/.test(b && b.text) ? (colgado = true, new Promise(() => {})) : original(u, b, o); } }, async () => {
      processUpdate(sim.boton(a1.telegram_id, 'apr_MOV-R5'));   // queda colgado en el aviso final ("aprobado")
      for (let i = 0; i < 200 && !colgado; i++) await espera(5);
      await processUpdate(sim.boton(op.telegram_id, 'vrap_A05')); await processUpdate(sim.texto(op.telegram_id, 'Ana, Efectivo'));
      const r = await Promise.race([processUpdate(sim.boton(op.telegram_id, 'vrap_ok_A05')).then(() => 'termino'), espera(900).then(() => 'COLGADA')]);
      assert.strictEqual(r, 'termino');
      await sim.esperarRed();
    });
    assert.ok(colgado);
    assert.deepStrictEqual([stockDe('A05'), movs()[0].estado], [6, 'aprobado'], '5 + 2 - 1');
    assert.deepStrictEqual([...topes], [15000]);
  }],
]);
