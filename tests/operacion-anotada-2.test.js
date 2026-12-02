'use strict';
// LA OPERACION ANOTADA, parte 2 (ronda 7 de la auditoria del stock, 24/11/2026, decision del director): R3 (al ARRANCAR se retoman las operaciones abiertas y se
// rearman las ventas a verificar), "EL BOT SE CAE EN EL MEDIO" y "UN DEPLOY A MITAD DE UNA VENTA" (lib/arranque.js), R4 (el id de la operacion en VENTAS, si la
// pestana tiene la columna), las sondas R6-2, R6-3 y R6-4 del revisor r6, la serie "0045" y "Pendiente " (los POSIBLES del revisor), y las piezas sueltas
// (sesiones, puerta, operacion). EL REINICIO: la planilla se fotografia en el instante en que el bot "muere" y el bot arranca de nuevo con esa foto (lo que vivia
// en su memoria se pierde). Planilla y Telegram de mentira; todo inventado.
// Correr desde bot-node:  node tests/correr.js operacion-anotada-2
const { sim, assert, axios, cache, persona, acc, bici, sesion, stockDe, sesionDe, datosDe, como, conAxios, conConsola, processUpdate, revisaYDecide } = require('./ayudas');
const { HEADERS, state, upsertRow, appendRow, reescribirCelda } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar, alApagar } = require('../lib/arranque');
const { ventaRetenida, leerMarca, MARCA } = require('../lib/venta-retenidas');
const { tomarOperacion, conOperacion, enCurso } = require('../lib/operacion');
const { datosDeSesion, guardarSesion, opAbierta } = require('../lib/sesiones');
const { revisarOp } = require('../lib/operacion-puerta');
const { horaDeCelda } = require('../lib/utils');

const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const SIM = { get: axios.get, put: axios.put };
const esperar = ms => new Promise(r => require('timers').setTimeout(r, ms));
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });
const vrap = O => O.toca('vrap_A01').then(() => O.dice('Ana, Efectivo'));
const TERMINAR = ['op_terminar', 'op_revisar'];
const delApagado = dicho => dicho.log.filter(l => l.startsWith('[apagado]'));
/** La foto de la planilla en este instante (la que ve el bot al arrancar de nuevo). */
const foto = () => { const out = {}; for (const h of Object.keys(HEADERS)) out[h] = JSON.parse(JSON.stringify((sim.hojas[h] || []).slice(1))); return out; };
/** El bot arranca de nuevo con esa foto (lib/arranque.js). Devuelve lo de arrancar. */
const reinicio = async (f, usuarios) => { await sim.planilla({ ...f, USUARIOS: usuarios }); const { vigilancia, ajenas, ...r } = await arrancar({ refreshCache: () => assert.fail('la planilla ya estaba'), processUpdate, tgSend }); await sim.esperarRed(); assert.deepStrictEqual(ajenas, []); await vigilancia; return r; };
/** Una escritura que se CUELGA en `hoja` (el proceso muere ahi): saca la foto en ese instante. despues: si la escritura se aplica antes de colgarse. */
function colgarEn(hoja, aplicada = false) {
  const c = { foto: null };
  const colgado = new Promise((_, mal) => { c.soltar = () => mal(rechazo()); });
  colgado.catch(() => {});
  c.axios = { put: async (u, b, o) => { if (!enHoja(u, hoja) || c.foto) return SIM.put(u, b, o); if (aplicada) await SIM.put(u, b, o); c.foto = foto(); return colgado; } };
  c.llego = async () => { while (!c.foto) await esperar(5); };
  return c;
}

sim.correr([
  ['R3 / R6-3. EL BOT SE CAE con el stock ya bajado y sin el renglon de VENTAS: al arrancar la RETOMA (le avisa) y la termina UNA vez (su nota del bot confirmada por Google es prueba; ronda 14); el Confirmar viejo dice que ya esta; cargada de nuevo, pregunta "¿es OTRA?"', async () => {
    pasaUnMinuto();
    const op = persona('operador'), adm = persona('administrador'), O = como(op), A = como(adm);
    await base([op, adm]);
    await vrap(O);
    const c = colgarEn('VENTAS_ACCESORIOS');
    const corrida = conConsola(() => conAxios(c.axios, () => O.toca('vrap_ok_A01')));
    await c.llego();
    c.soltar(); await corrida.catch(() => {});
    const alMorir = datosDeSesion({ datos: c.foto.SESIONES.find(f => String(f[0]) === String(op.telegram_id))[2] }).op;
    assert.deepStrictEqual([alMorir.estado, alMorir.fase, alMorir.stockHecho.antes, alMorir.stockHecho.queda, Number(c.foto.STOCK[0][HEADERS.STOCK.indexOf('stock_actual')])], ['VRAP_CONF', 'en-curso', 5, 4, 4], 'al morir: la operacion ANOTADA (y que el stock ya bajo)');
    const r = await reinicio(c.foto, [op, adm]);
    assert.deepStrictEqual(r, { retomadas: 1, sinLeer: [] });
    const dichos = O.recibidos().map(m => m.text);
    assert.strictEqual(dichos[0], '🔄 Me reinicié mientras hacía la venta rápida de Bell Casco Sport a Ana. La retomo: miro en la planilla, por su id, lo que quedó y completo solo lo que falta.');
    // (ronda 14: aca SI hay prueba -la nota "ya bajo" la escribio el bot al bajarlo y Google la confirmo (stockHecho.por 'google')-: la termina sin preguntar)
    assert.strictEqual(alMorir.stockHecho.por, 'google');
    assert.match(dichos[dichos.length - 1], /^✅ <b>Terminé la venta que quedó a medias<\/b> \(es la misma: no es otra venta\)/);   // (ronda 11, (F))
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado, sesionDe(op).datos, A.recibidos().length], [4, 1, '', '{}', 0], 'UNA venta: el stock no bajo dos veces y la operacion se borro');
    await O.toca('vrap_ok_A01');   // el Confirmar que tenia en pantalla
    assert.match(O.texto(), /^ℹ️ Eso ya está hecho: la venta rápida de Bell Casco Sport a Ana terminó a las \d{2}:\d{2}:\d{2}\. No lo hago de nuevo\.$/);
    await vrap(O); await O.toca('vrap_ok_A01');   // la carga de nuevo, igual
    assert.match(O.texto(), /^⚠️ Esto es igual a la venta rápida de Bell Casco Sport a Ana, que terminé a las/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [4, 1]);
    await O.toca('op_otra');   // "Sí, es otra": otro cliente que se llama igual
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [3, 2]);
  }],

  // (ronda 11, (A) del director: sin la columna id_operacion nada prueba que no llego -"stock igual al de antes" ya no es prueba-: queda A VERIFICAR para un admin)
  ['R3. se cae ANTES de que STOCK se escriba (sin la columna: queda A VERIFICAR, no lo baja sola) o con STOCK ESCRITO pero sin anotarlo (lo ve por su marca en STOCK y no lo baja de nuevo)', async () => {
    for (const aplicada of [false, true]) {
      pasaUnMinuto();
      const op = persona('operador'), O = como(op);
      await base([op]);
      await vrap(O);
      const c = colgarEn('STOCK', aplicada);
      const corrida = conConsola(() => conAxios(c.axios, () => O.toca('vrap_ok_A01')));
      await c.llego();
      c.soltar(); await corrida.catch(() => {});
      const alMorir = datosDeSesion({ datos: c.foto.SESIONES.find(f => String(f[0]) === String(op.telegram_id))[2] }).op;
      assert.deepStrictEqual([alMorir.stock.antes, alMorir.stock.queda, alMorir.stockHecho, Number(c.foto.STOCK[0][HEADERS.STOCK.indexOf('stock_actual')])], [5, 4, undefined, aplicada ? 4 : 5]);
      assert.deepStrictEqual(await reinicio(c.foto, [op]), { retomadas: 1, sinLeer: [] });
      // (ronda 14, sonda H1 del revisor r13: escrita y reconocida por su marca de HORA tampoco es prueba: a verificar, sin descontarla de nuevo)
      assert.match(O.texto(), /^⚠️ <b>Venta a verificar<\/b>/);
      assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado], [aplicada ? 4 : 5, 1, ''], aplicada ? 'escrita: no la descuenta dos veces' : 'sin escribir: a verificar (la decide un admin)');
    }
  }],

  ['UN DEPLOY A MITAD DE UNA VENTA (SIGTERM): espera a que termine y sale; si no termina a tiempo, sale igual, la venta queda ANOTADA y al arrancar se completa UNA vez', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await base([op]);
    await vrap(O);
    // termina a tiempo
    const servidor = { cerrado: false, close(cb) { this.cerrado = true; cb(); } };
    const salidas = [];
    const lenta = conAxios({ put: async (u, b, o) => { if (enHoja(u, 'VENTAS_ACCESORIOS')) await esperar(60); return SIM.put(u, b, o); } }, () => O.toca('vrap_ok_A01'));
    while (!enCurso(op.telegram_id)) await esperar(2);
    const dicho = await conConsola(() => alApagar(servidor, codigo => salidas.push([codigo, ventas().length]), 900)());
    await lenta;
    assert.deepStrictEqual([servidor.cerrado, salidas, delApagado(dicho)], [true, [[0, 1]], ['[apagado] me piden que pare: espero los toques y las operaciones en curso', '[apagado] terminaron todas']], 'salio DESPUES de anotar la venta');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado], [4, 1, '']);
    // no termina a tiempo (Google colgado): sale igual; la venta queda anotada y se retoma al arrancar
    pasaUnMinuto();
    await base([op]);
    await vrap(O);
    const c = colgarEn('VENTAS_ACCESORIOS');
    const corrida = conConsola(() => conAxios(c.axios, () => O.toca('vrap_ok_A01')));
    await c.llego();
    const dicho2 = await conConsola(() => alApagar(servidor, codigo => salidas.push([codigo]), 30)());
    const alSalir = foto();
    c.soltar(); await corrida.catch(() => {});
    assert.deepStrictEqual([salidas[1], delApagado(dicho2)[1]], [[0], '[apagado] quedaron operaciones sin terminar: estan anotadas y se retoman al arrancar']);
    assert.deepStrictEqual(await reinicio(alSalir, [op]), { retomadas: 1, sinLeer: [] });
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado], [4, 1, '']);
  }],

  ['R3. el arranque: si no puede releer VENTAS avisa a los ADMINS (su retenida no esta); una operacion que no se puede retomar no frena a las demas; sin abiertas no hace nada', async () => {
    pasaUnMinuto();
    const op = persona('operador'), op2 = persona('operador'), adm = persona('administrador'), apagado = persona('aprobador'), A = como(adm);
    apagado.activo = 'FALSE';
    const abierta = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo', op: { id: 'OP-1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta X', clave: '', intentos: 1, fase: 'reintentar', ts: '01-01-2026 10:00:00' } };
    await base([op, op2, adm, apagado], { SESIONES: [sesion(op, 'VRAP_CONF', abierta), sesion(op2, 'VRAP_CONF', { ...abierta, op: { ...abierta.op, id: 'OP-2', que: 'la venta Y' } }), sesion(adm, '', {})] });
    sim.fallarLectura.add('VENTAS_BICICLETAS');
    const retomo = [];
    const r = await conConsola(() => arrancar({ refreshCache: () => assert.fail('no'), tgSend, processUpdate: async u => { retomo.push(u.callback_query.from.id); throw new Error('se rompio'); } }));
    assert.deepStrictEqual([retomo, A.texto(), sim.mensajesA(apagado.telegram_id).length], [[String(op.telegram_id), String(op2.telegram_id)],
      '⚠️ Me reinicié y no pude releer VENTAS_BICICLETAS: si había una venta a verificar ahí, su producto NO quedó retenido. Mirá los renglones marcados «⚠️ verificar stock» antes de vender ese producto.', 0]);
    assert.strictEqual((await conConsola(() => arrancar({ refreshCache: () => {}, tgSend, processUpdate: async () => {} }))).log.length, 0);
    // sin la planilla cargada: la carga primero
    state.cacheReady = false;
    let cargo = 0;
    await sim.planilla({ USUARIOS: [op], STOCK: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
    state.cacheReady = false;
    assert.deepStrictEqual(await arrancar({ refreshCache: async () => { cargo++; state.cacheReady = true; }, tgSend, processUpdate }).then(({ vigilancia, ...r }) => r), { retomadas: 0, sinLeer: [], ajenas: [] });
    assert.strictEqual(cargo, 1);
  }],

  ['R6-2. una venta A VERIFICAR (bici) sobrevive al REINICIO: se rearma desde su renglon marcado y nadie la vende de nuevo; resuelta, su marca cambia y otro reinicio ya no la retiene', async () => {
    pasaUnMinuto();
    const op1 = persona('operador'), op2 = persona('operador'), adm = persona('administrador'), O1 = como(op1), O2 = como(op2), A = como(adm);
    const vb = { numero_serie: 'B01', descripcion: 'Bici', nombre: 'Ana', forma_pago: 'Efectivo', precio: 15000 };
    const todos = [op1, op2, adm];
    await sim.planilla({ USUARIOS: todos, STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [], MOVIMIENTOS_PENDIENTES: [], SESIONES: [sesion(op1, 'VRAP_CONF', vb)] });
    let caido = false;
    await conConsola(() => conAxios({
      put: (u, b, o) => { if (!caido && enHoja(u, 'STOCK')) { caido = true; return Promise.reject(rechazo()); } return SIM.put(u, b, o); },
      get: (u, o) => (caido && enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : SIM.get(u, o)),
    }, () => O1.toca('vrap_ok_B01')));
    assert.match(O1.texto(), /Venta a verificar/);
    const renglon = sim.filas('VENTAS_BICICLETAS')[0];
    assert.deepStrictEqual(leerMarca(renglon.descripcion), { serie: 'B01', cantidad: 1, antes: 1, queda: 0 }, 'la marca lleva todo lo que hace falta para resolverla');
    await reinicio(foto(), todos);
    assert.deepStrictEqual(Object.keys(ventaRetenida('B01')).sort(), ['antes', 'cantidad', 'fecha', 'hoja', 'queda', 'quien', 'ts'], 'rearmada desde la planilla (ronda 14: con quien la vendio)');
    await O2.toca('vrap_B01'); await O2.dice('Beto, Efectivo'); await O2.toca('vrap_ok_B01');
    assert.match(O2.texto(), /tiene una venta a verificar/);
    assert.deepStrictEqual([sim.filas('VENTAS_BICICLETAS').length, stockDe('B01')], [1, 1], 'nadie la vende de nuevo');
    // (otro renglon de la misma hora, sin marca, no la confunde)
    sim.hojas.VENTAS_BICICLETAS.splice(1, 0, sim.hojas.VENTAS_BICICLETAS[1].map((v, i) => (HEADERS.VENTAS_BICICLETAS[i] === 'descripcion' ? 'Otra cosa' : v)));
    await revisaYDecide(A, 'B01', 'b');   // (ronda 12: sin la prueba del id, Revisar pregunta con el stock de ahora y el admin decide)
    assert.match(A.texto(), /^✅ Anotado: bajé <b>B01<\/b> de 1 a 0 \(lo decidiste vos mirando el número\)\./);
    assert.ok(!A.texto().includes('No pude cambiar la marca'));
    assert.deepStrictEqual([stockDe('B01'), sim.filas('VENTAS_BICICLETAS')[1].descripcion.includes(MARCA), /\(stock verificado por admin: no había bajado; lo bajó\)$/.test(sim.filas('VENTAS_BICICLETAS')[1].descripcion), sim.filas('VENTAS_BICICLETAS')[0].descripcion, ventaRetenida('B01')], [0, false, true, 'Otra cosa', undefined]);
    await reinicio(foto(), todos);
    assert.strictEqual(ventaRetenida('B01'), undefined, 'otro reinicio ya no la retiene');
    // (ronda 11) si su renglon ya no esta, no hay nada que anotar (lo retenido vivia solo en la memoria): queda libre; si no se pudo escribir, sigue retenida
    // (operacion-anotada-6)
    await sim.planilla({ USUARIOS: todos, STOCK: [bici({ numero_serie: 'B02', stock_actual: 1 })], VENTAS_BICICLETAS: [{ fecha: 46000.5, nombre: 'Ana', descripcion: `Bici (${MARCA}: B02, 1 de 1 a 0)` }], VENTAS_ACCESORIOS: [], MOVIMIENTOS_PENDIENTES: [] });
    assert.deepStrictEqual(ventaRetenida('B02'), { ts: '09-12-2025 12:00:00', fecha: '09-12-2025 12:00:00', cantidad: 1, antes: 1, queda: 0, hoja: 'VENTAS_BICICLETAS', quien: '' }, 'la fecha de Google (numero) pasada a su hora (ronda 14: quien, el operador del renglon; aca vacio)');
    sim.hojas.VENTAS_BICICLETAS.length = 1;
    // (ronda 16, (a) del director: sin su renglon -ni operacion- no hay donde anotar un "Bajar" antes de tocar el stock: no se ofrece; se cierra sin tocar)
    await conConsola(() => revisaYDecide(A, 'B02', 'c'));
    // (r17, duda 2: sin renglon ni operacion no quedo escrito en ningun lado: no dice "Anotado")
    assert.match(A.texto(), /^✅ La cerré sin tocar el stock de <b>B02<\/b> \(sigue en 1\)\. Si hace falta, corregilo a mano\.\n\(No encontré su renglón en VENTAS ni su operación: no quedó escrito en ningún lado\.\)\nYa se puede vender y trasladar <b>B02<\/b>\.$/);
    assert.deepStrictEqual([stockDe('B02'), ventaRetenida('B02')], [1, undefined]);
  }],

  ['R6-4. la escritura de STOCK "no salio", Google la aplica TARDE y OTRA venta del mismo producto pisa su marca antes del reintento: no se descuenta dos veces', async () => {
    pasaUnMinuto();
    const op1 = persona('operador'), op2 = persona('operador'), O1 = como(op1), O2 = como(op2);
    await base([op1, op2]);
    await vrap(O1);
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : SIM.put(u, b, o)) }, () => O1.toca('vrap_ok_A01')));
    assert.deepStrictEqual([O1.botones(), stockDe('A01')], [TERMINAR, 5]);
    const H = HEADERS.STOCK;
    sim.hojas.STOCK[1][H.indexOf('stock_actual')] = '4'; sim.hojas.STOCK[1][H.indexOf('ultima_actualizacion')] = datosDe(op1).op.ts;   // (la aplico tarde)
    pasaUnMinuto();
    await vrap(O2); await O2.toca('vrap_ok_A01');
    await O1.toca('op_terminar');
    // (ronda 14, sonda H2 del revisor r13: la marca de O1 se reconocio por la HORA -no es prueba-: su venta queda A VERIFICAR, sin descontarla otra vez)
    assert.match(O1.texto(), /^⚠️ <b>Venta a verificar<\/b>/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [3, 2]);
  }],

  ['venta: sin poder ANOTAR que va a bajar el stock no lo baja; y el reintento que no puede leer STOCK queda ABIERTO con [Terminar] (no sabe si bajo)', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await base([op]);
    await vrap(O);
    let n = 0;
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'SESIONES') && ++n === 2 ? Promise.reject(rechazo()) : SIM.put(u, b, o)) }, () => O.toca('vrap_ok_A01')));
    assert.strictEqual(O.texto(), '❌ No pude anotar la venta en la planilla antes de bajar el stock (Google no contestó): no toqué nada. Tocá Confirmar de nuevo en un rato.');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado, datosDe(op).op], [5, 0, 'VRAP_CONF', undefined]);
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : SIM.put(u, b, o)) }, () => O.toca('vrap_ok_A01')));
    await conConsola(() => conAxios({ get: (u, o) => (enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : SIM.get(u, o)) }, () => O.toca('op_terminar')));
    assert.deepStrictEqual([O.texto(), O.botones()], ['⚠️ No pude leer STOCK en la planilla (Google no contestó): no sé todavía si el stock bajó. Quedó como operación sin terminar: con ✅ Terminar miro su marca; si no puedo probar que no bajó, la decide un admin (no se descuenta dos veces).', TERMINAR]);
    await O.toca('op_terminar');
    // (ronda 11, (A): sin la columna nada prueba que su escritura no llego: a verificar, la decide un admin)
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado, Boolean(ventaRetenida('A01'))], [5, 1, '', true]);
  }],

  ['R4. el id de la operacion en VENTAS: con la columna "id_operacion" en H1 se escribe y el reintento reconoce SU renglon por el id; sin la columna, como antes (A:G)', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await base([op]);
    sim.hojas.VENTAS_ACCESORIOS[0].push('id_operacion');
    await vrap(O);
    await conConsola(() => conAxios({ put: async (u, b, o) => { const r = await SIM.put(u, b, o); if (enHoja(u, 'VENTAS_ACCESORIOS')) throw rechazo(); return r; } }, () => O.toca('vrap_ok_A01')));
    assert.match(O.texto(), /^✅ <b>Venta rápida registrada<\/b>/);
    assert.deepStrictEqual([ventas().length, /^OP-[0-9a-f]{12}$/.test(ventas()[0].id_operacion)], [1, true], 'llego aunque Google no contesto: lo reconoce por su id, no lo repite');
    // otro renglon de la misma hora con OTRO id no es el suyo
    assert.strictEqual(require('../lib/alta-unica').esEstaVenta('OP-9', 'x', 'y', 'z', 'w')({ id_operacion: 'OP-8' }), false);
    await base([op]);
    await vrap(O); await O.toca('vrap_ok_A01');
    assert.deepStrictEqual([sim.hojas.VENTAS_ACCESORIOS[1].length, ventas()[0].id_operacion], [HEADERS.VENTAS_ACCESORIOS.length, undefined], 'sin la columna no se escribe la H');
  }],

  ['POSIBLES del revisor: la serie "0045" va como TEXTO (no como el numero 45); un movimiento "Pendiente " escrito a mano aparece en Pendientes', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), A = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [{ id_movimiento: 'MOV-7', tipo: 'entrada', estado: ' Pendiente ', id_producto: 'A01', numero_serie: 'A01', cantidad: 1 }], HISTORIAL: [] });
    sim.llamadas.length = 0;
    await appendRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: 'MOV-8', numero_serie: '0045', cantidad: '0' }, { esperar: true });
    const enviado = sim.llamadas.filter(l => l.metodo === 'put' && enHoja(l.url, 'MOVIMIENTOS_PENDIENTES')).map(l => l.body.values[0]).pop();
    assert.ok(enviado.includes("'0045") && enviado.includes('0') && !enviado.includes("'0"), JSON.stringify(enviado));
    await A.toca('pendientes');
    assert.ok(sim.mensajesA(adm.telegram_id).some(m => m.text.startsWith('📋 <b>Movimiento pendiente</b>\n\nID: MOV-7')));
  }],

  ['las piezas: SESIONES (datos rotos, nadie pisa una operacion abierta, sesion nueva esperando), la puerta (Revisar), la operacion (lo que cambia en el cache, cortes) y reescribirCelda', async () => {
    pasaUnMinuto();
    const op = persona('operador');
    assert.deepStrictEqual([datosDeSesion({ datos: '5' }), datosDeSesion({ datos: 'null' }), datosDeSesion(null)], [{}, {}, {}]);
    await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'X', { a: 1 })], VENTAS_ACCESORIOS: [] });
    assert.strictEqual(opAbierta(op.telegram_id), null);
    // la operacion: info() es la del cache (y la suya si el cache la perdio); un trabajo que la deja 'nada' y se corta vuelve como estaba
    const t = tomarOperacion(op.telegram_id, 'X', 'x_ok');
    assert.deepStrictEqual([opAbierta(op.telegram_id).boton, t.info().fase], ['x_ok', 'en-curso']);
    const r = await conConsola(() => guardarSesion(op.telegram_id, '', {}));
    assert.deepStrictEqual([r.error, sesionDe(op).estado], [[`[sesion] ${op.telegram_id} tiene una operacion abierta: no se pisa (se queria dejar "")`], 'X']);
    cache.sesiones.find(s => String(s.telegram_id) === String(op.telegram_id)).datos = '{}';
    assert.strictEqual(t.info().boton, 'x_ok', 'sin la del cache, la suya');
    t.soltar();
    await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'X', { a: 1 })] });
    await assert.rejects(conOperacion(op.telegram_id, 'X', () => {}, async o => { o.nada(); throw new Error('se corto'); }), /se corto/);
    assert.deepStrictEqual([sesionDe(op).estado, datosDe(op), enCurso(op.telegram_id)], ['X', { a: 1 }, null]);
    // la puerta: Revisar cuenta lo que se sabe
    assert.match(revisarOp({ que: 'la venta', desde: 'd', intentos: 2, ts: 't', stock: { serie: 'A01' } }), /\n📦 Intenté bajar el stock de A01 y Google no lo confirmó/);
    assert.strictEqual(revisarOp({ que: 'el alta', desde: 'd', intentos: 1 }), '🔎 <b>Operación sin terminar</b>: el alta\nEmpezó: d · intentos: 1\n\n\nCon ✅ Terminar miro en la planilla, por su id, lo que quedó y completo solo lo que falta (nunca lo repito).');
    // una sesion NUEVA esperando a Google
    const nuevo = persona('operador');
    assert.strictEqual(await upsertRow('SESIONES', { telegram_id: nuevo.telegram_id, estado: 'Y', datos: '{}', ts: 'x' }, 'telegram_id', { esperar: true }), true);
    assert.strictEqual(sim.filas('SESIONES').filter(f => String(f.telegram_id) === String(nuevo.telegram_id)).length, 1);
    // reescribirCelda: sin la fila no toca nada
    assert.strictEqual(await reescribirCelda('VENTAS_ACCESORIOS', () => true, 'descripcion', () => 'x'), null);   // (ronda 11: null = no esta; false = no salio)
    // una pestana de VENTAS sin titulos: escribe las columnas de siempre (sin la opcional)
    sim.hojas.VENTAS_ACCESORIOS.length = 0;
    assert.strictEqual(await appendRow('VENTAS_ACCESORIOS', { fecha: 'f', nombre: 'n', id_operacion: 'OP-1' }, { esperar: true }), true);
    assert.strictEqual(sim.hojas.VENTAS_ACCESORIOS[sim.hojas.VENTAS_ACCESORIOS.length - 1].length, HEADERS.VENTAS_ACCESORIOS.length);
    // la hora de una celda: el texto tal cual; el numero de Google, a su hora
    assert.deepStrictEqual([horaDeCelda('01-02-2026 10:00:00'), horaDeCelda(46000), horaDeCelda(undefined), leerMarca(undefined)], ['01-02-2026 10:00:00', '09-12-2025 00:00:00', '', null]);
  }],

  ['COMPRAS: el reintento compara aunque a la pestana le falte un titulo (lo que no esta cuenta como vacio)', async () => {
    pasaUnMinuto();
    const jp = persona('administrador'), J = como(jp);
    await base([jp]);
    await J.toca('fact_prov', 'fact_prov_texto');
    await J.dice('accesorio, Bell, Casco, 2, 1000,\naccesorio, Zefal, Inflador, 1, 500,');
    await J.toca('fprov_local');
    let n = 0;
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'COMPRAS') && ++n === 2 ? Promise.reject(rechazo()) : SIM.put(u, b, o)) }, () => J.toca('fprov_ok')));
    sim.hojas.COMPRAS[0][HEADERS.COMPRAS.indexOf('rodado')] = 'rodado_viejo';
    await J.toca('op_terminar');
    assert.match(J.texto(), /^✅ <b>2 producto\(s\)<\/b> guardados en la hoja <b>COMPRAS<\/b>/);
    assert.deepStrictEqual(sim.filas('COMPRAS').map(c => c.modelo).sort(), ['Casco', 'Inflador']);
  }],
]);
