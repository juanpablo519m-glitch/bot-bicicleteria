'use strict';
// NADA SE ANUNCIA SIN GOOGLE (revision r3 de la auditoria del stock, 24/11/2026; la sonda X5 FALLABA antes): el alta de un movimiento (Confirmar y "Sumar"), el alta
// de un producto nuevo con su movimiento y el renglon de VENTAS (y FACTURAS) se ESPERAN. Si no quedaron, se dice: ni "✅ enviado" ni "registrada", ni aviso a los
// admins. Y el id de un movimiento nuevo es UNICO (dos altas en el mismo milisegundo daban el mismo). Planilla y Telegram de mentira; todo inventado.
// Correr desde bot-node:  node tests/correr.js handlers-altas-esperadas
const { sim, assert, axios, cache, persona, acc, mov, sesion, stockDe, sesionDe, datosDe, porSerie, como, todo, conAxios, conConsola } = require('./ayudas');
const M = require('../lib/stock-movimientos');

const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const fallaPut = (...hojas) => { const original = axios.put; return { put: (u, b, o) => (hojas.some(h => enHoja(u, h)) ? Promise.reject(rechazo()) : original(u, b, o)) }; };
/** La primera escritura a esa hoja LLEGA a Google pero la respuesta se pierde (sonda del revisor r4). */
const llegaYFalla = hoja => { const o = axios.put; let una = false; return { put: async (u, b, op) => { if (!una && enHoja(u, hoja)) { una = true; await o(u, b, op); throw rechazo(); } return o(u, b, op); } }; };
/** Igual, y DESPUES de que llego ya no se puede leer esa hoja: la respuesta queda DUDOSA (ni releyendo se sabe). */
const llegaYCae = hoja => {
  const o = { put: axios.put, get: axios.get };
  let cayo = false;
  return {
    put: async (u, b, op) => { if (!cayo && enHoja(u, hoja)) { cayo = true; await o.put(u, b, op); throw rechazo(); } return o.put(u, b, op); },
    get: (u, op) => (cayo && enHoja(u, hoja) ? Promise.reject(rechazo()) : o.get(u, op)),
  };
};
/** La escritura en esa hoja NO llega y despues no se puede leer: DUDOSA. */
const noLlegaYCae = hoja => {
  const o = { put: axios.put, get: axios.get };
  let cayo = false;
  return {
    put: (u, b, op) => { if (enHoja(u, hoja)) { cayo = true; return Promise.reject(rechazo()); } return o.put(u, b, op); },
    get: (u, op) => (cayo && enHoja(u, hoja) ? Promise.reject(rechazo()) : o.get(u, op)),
  };
};
const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const datosMov = { tipo: 'entrada', id_producto: 'A01', numero_serie: 'A01', cantidad: 2, referencia: 'F1', marca: 'Bell', modelo: 'Casco Sport' };
const datosNuevo = { id: 'A02', tipo: 'accesorio', marca: 'Zefal', modelo: 'Inflador', precio: 1000, precioMin: 900, precioCosto: 500, codigoProv: '', stMin: '1', rodado: '', talle: '', color: '', cantidad: 3, referencia: 'F1' };
const datosFactura = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', nombre: 'Ana', domicilio: 'Calle 1', dni_cuit: '12345678', tipo: 'B', precio: '15000', forma_pago: 'Efectivo', mail: '', telefono: '' };

sim.correr([
  ['X5. el alta de un movimiento que NO quedo en la planilla: no dice "enviado", no avisa a los admins, el cache no lo muestra, y Confirmar vuelve a andar', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    await sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_CONF', datosMov)] });
    await conConsola(() => conAxios(fallaPut('MOVIMIENTOS_PENDIENTES'), () => O.toca('mov_ok')));
    assert.strictEqual(O.texto(), '❌ No pude anotar el movimiento en la planilla (Google no contestó): no se envió para aprobación. Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero).');
    assert.deepStrictEqual(O.botones(), ['op_terminar', 'op_revisar']);
    assert.deepStrictEqual([A.recibidos().length, movs().length, cache.movimientos.length, sesionDe(op).estado], [0, 0, 0, 'MOV_CONF']);
    await O.toca('mov_ok');   // Google volvio
    assert.match(O.texto(), /^✅ Movimiento <b>MOV-\d+<\/b> enviado para aprobación\.$/);
    assert.deepStrictEqual([movs().length, A.recibidos().length], [1, 1]);
  }],

  ['"Sumar" a un producto que ya existe: si no quedo, lo dice y el boton vuelve a andar; si quedo, dice que el stock se suma recien con la aprobacion', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    await sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_NUEVO_CONF', { ...datosNuevo, id: 'A01' })] });
    await conConsola(() => conAxios(fallaPut('MOVIMIENTOS_PENDIENTES'), () => O.toca('movsum_A01')));
    assert.match(O.texto(), /^❌ No pude anotar el movimiento en la planilla \(Google no contestó\): no se envió para aprobación\./);
    assert.deepStrictEqual([A.recibidos().length, movs().length, sesionDe(op).estado], [0, 0, 'MOV_NUEVO_CONF']);
    await O.toca('movsum_A01');
    assert.match(O.texto(), /^✅ Entrada de <b>3<\/b> uds para <b>A01<\/b> enviada para aprobación \(el stock se suma cuando un admin la apruebe\)\.\nMovimiento <b>MOV-\d+<\/b>\.$/);
    assert.deepStrictEqual([stockDe('A01'), movs().length, A.recibidos().length], [5, 1, 1]);
  }],

  ['producto NUEVO: si el STOCK no sale no se crea nada; si sale pero el movimiento no, se saca su fila (o se avisa que quedo; repetir no la duplica); nada de "creado" ni avisos', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    const abierta = () => sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_NUEVO_CONF', datosNuevo)] });
    await abierta();
    await conConsola(() => conAxios(fallaPut('STOCK'), () => O.toca('movnew_ok')));
    assert.strictEqual(O.texto(), '❌ No pude dar de alta el producto <b>A02</b> en STOCK (Google no contestó): no se creó nada. Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero).');
    assert.deepStrictEqual(O.botones(), ['op_terminar', 'op_revisar']);
    assert.deepStrictEqual([porSerie().A02, cache.stock.some(s => s.numero_serie === 'A02'), movs().length, A.recibidos().length, sesionDe(op).estado], [undefined, false, 0, 0, 'MOV_NUEVO_CONF']);
    await conConsola(() => conAxios(fallaPut('MOVIMIENTOS_PENDIENTES'), () => O.toca('movnew_ok')));
    assert.strictEqual(O.texto(), '❌ No pude anotar el movimiento del producto nuevo <b>A02</b> (Google no contestó): no se envió para aprobación y saqué su fila de STOCK. Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero).');
    assert.deepStrictEqual([porSerie().A02, movs().length, A.recibidos().length, sesionDe(op).estado], [undefined, 0, 0, 'MOV_NUEVO_CONF']);
    await O.toca('movnew_ok');
    assert.match(O.texto(), /^✅ Producto <b>A02<\/b> creado y movimiento <b>MOV-\d+<\/b> enviado para aprobación\.$/);
    assert.deepStrictEqual([stockDe('A02'), movs().length, A.recibidos().length], [0, 1, 1]);
    // ni la fila se pudo sacar: se avisa y la confirmacion queda abierta (ronda 4: repetirla ya no duplica la fila, la encuentra)
    await abierta();
    const post = axios.post;
    await conConsola(() => conAxios({ ...fallaPut('MOVIMIENTOS_PENDIENTES'), post: (u, b, o) => (/batchClear/.test(u) ? Promise.reject(rechazo()) : post(u, b, o)) }, () => O.toca('movnew_ok')));
    assert.match(O.texto(), /no se envió para aprobación\. ⚠️ Su fila quedó en STOCK con stock 0 \(si no la terminás, sacala a mano\)\. Quedó como operación sin terminar: tocá ✅ Terminar en un rato \(si tocás otra cosa, la termino primero\)\.$/);
    assert.deepStrictEqual([stockDe('A02'), sesionDe(op).estado], [0, 'MOV_NUEVO_CONF']);
    await O.toca('movnew_ok');
    assert.match(O.texto(), /^✅ Producto <b>A02<\/b> creado y movimiento/);
    assert.deepStrictEqual([sim.filas('STOCK').filter(f => f.numero_serie === 'A02').length, movs().length], [1, 1]);
  }],

  ['las VENTAS: si el stock bajo pero su renglon (VENTAS, FACTURAS) no quedo, NO dice "registrada": "a medias", y se confirma de nuevo (ronda 5: no "anotala a mano") (las tres ventas)', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    const STOCK = () => [acc({ numero_serie: 'A01', stock_actual: 5 })];
    // Registrar venta del menu (ronda 16, (d) del director: lo que se dice del stock sale de lo que se hizo de verdad -stockRetomado-, nunca de un texto fijo)
    await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_CONF', { tipo: 'accesorio', nombre: 'Ana', descripcion: '2 Bell Casco Sport', precio: '1000', forma_pago: 'Efectivo', serie: 'A01', cantidad: 2 })] });
    await conConsola(() => conAxios(fallaPut('VENTAS_ACCESORIOS'), () => O.toca('vr_ok')));
    assert.strictEqual(O.texto(), '⚠️ <b>Venta a medias</b>\n👤 Ana\n📦 2 Bell Casco Sport\n💵 $1000 — Efectivo\n\n📦 El stock de A01 bajó ahora de 5 a 3.\n❌ No pude confirmar que quedó anotada en VENTAS_ACCESORIOS (Google no contestó). Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero). El stock no se descuenta otra vez y lo que ya quedó no se repite. NO la cargues de nuevo.');
    assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').length], [3, 0]);
    // venta con factura: falta la FACTURA, o la VENTA, o las dos
    for (const [hojas, dice] of [[['FACTURAS'], 'FACTURAS'], [['VENTAS_ACCESORIOS'], 'VENTAS_ACCESORIOS'], [['FACTURAS', 'VENTAS_ACCESORIOS'], 'FACTURAS ni en VENTAS_ACCESORIOS']]) {
      await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [], FACTURAS: [], SESIONES: [sesion(op, 'VENTA_CONF', datosFactura)] });
      await conConsola(() => conAxios(fallaPut(...hojas), () => O.toca('venta_ok_A01')));
      assert.strictEqual(O.texto(), `⚠️ <b>Venta a medias</b>\n📦 Bell Casco Sport\n👤 Ana\n💵 $15000 — Efectivo\n\n📦 El stock de A01 bajó ahora de 5 a 4.\n❌ No pude confirmar que quedó anotada en ${dice} (Google no contestó). Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero). El stock no se descuenta otra vez y lo que ya quedó no se repite. NO la cargues de nuevo.`);
      assert.strictEqual(stockDe('A01'), 4);
    }
    // venta rapida
    await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VRAP_CONF', { numero_serie: 'A01', descripcion: 'Bell Casco Sport', nombre: 'Ana', forma_pago: 'Efectivo', precio: 15000 })] });
    await conConsola(() => conAxios(fallaPut('VENTAS_ACCESORIOS'), () => O.toca('vrap_ok_A01')));
    assert.strictEqual(O.texto(), '⚠️ <b>Venta a medias</b>\n📦 Bell Casco Sport\n👤 Ana\n💰 $15.000 — Efectivo\n\n📦 El stock de A01 bajó ahora de 5 a 4.\n❌ No pude confirmar que quedó anotada en VENTAS_ACCESORIOS (Google no contestó). Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero). El stock no se descuenta otra vez y lo que ya quedó no se repite. NO la cargues de nuevo.');
    assert.ok(!/registrada/.test(todo(O)));
  }],

  ['Y6 (ronda 4). la fila del movimiento LLEGO pero la respuesta se perdio: se relee, la encuentra y dice "enviado" (una sola fila, los admins avisados)', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    await sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_CONF', datosMov)] });
    await conConsola(() => conAxios(llegaYFalla('MOVIMIENTOS_PENDIENTES'), () => O.toca('mov_ok')));
    assert.match(O.texto(), /^✅ Movimiento <b>MOV-\d+<\/b> enviado para aprobación\.$/);
    assert.deepStrictEqual([movs().length, cache.movimientos.length, cache.movimientos[0].id_movimiento, A.recibidos().length, sesionDe(op).estado], [1, 1, movs()[0].id_movimiento, 1, '']);
  }],

  ['respuesta DUDOSA (ni se puede releer): lo dice y guarda el id; Confirmar de nuevo mira ANTES de anotar -> "ya estaba" (sin otra fila), o lo anota con el MISMO id', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    const abierta = () => sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_CONF', datosMov)] });
    await abierta();
    await conConsola(() => conAxios(llegaYCae('MOVIMIENTOS_PENDIENTES'), () => O.toca('mov_ok')));
    assert.strictEqual(O.texto(), '⚠️ No pude confirmar con Google si el movimiento quedó anotado (ni pude leer la planilla). Quedó como operación sin terminar: con ✅ Terminar me fijo, por su id, si ya está (no se duplica).');
    assert.deepStrictEqual(O.botones(), ['op_terminar', 'op_revisar']);
    const id = datosDe(op).op.movId;
    // (ronda 7, R2) dudoso: no se anuncia como enviado, pero a los admins se les dice que quedo sin terminar (que no lo carguen de nuevo)
    assert.deepStrictEqual([movs().length, movs()[0].id_movimiento, A.recibidos().length], [1, id, 1], 'llego, pero no se sabe: no se anuncia');
    assert.strictEqual(A.texto(), `⚠️ ${op.nombre}: no pude confirmar con Google si quedó el movimiento (entrada de 2 de A01). Quedó anotada como operación sin terminar: la completo apenas Google conteste (no la carguen de nuevo).`);
    const get0 = axios.get;
    await conConsola(() => conAxios({ get: (u, o) => (enHoja(u, 'MOVIMIENTOS_PENDIENTES') ? Promise.reject(rechazo()) : get0(u, o)) }, () => O.toca('mov_ok')));   // ni ahora se puede leer: no se escribe a ciegas
    assert.match(O.texto(), /^⚠️ No pude confirmar con Google si el movimiento quedó anotado/);
    assert.strictEqual(movs().length, 1);
    await O.toca('mov_ok');
    assert.strictEqual(O.texto(), `✅ El movimiento <b>${id}</b> ya estaba anotado en la planilla (no lo dupliqué).`);
    assert.deepStrictEqual([movs().length, A.recibidos().length, sesionDe(op).estado], [1, 3, '']);   // (los dos dudosos y, al final, el movimiento)
    // no llego: Confirmar lo anota con el MISMO id
    await abierta();
    await conConsola(() => conAxios(noLlegaYCae('MOVIMIENTOS_PENDIENTES'), () => O.toca('mov_ok')));
    const id2 = datosDe(op).op.movId;
    await O.toca('mov_ok');
    assert.deepStrictEqual([movs().length, movs()[0].id_movimiento], [1, id2]);
    assert.strictEqual(O.texto(), `✅ Movimiento <b>${id2}</b> enviado para aprobación.`);
  }],

  ['Z2 (ronda 5). solo por SU id: una entrada nueva IGUAL a otra que sigue pendiente (mismo operador, producto, cantidad y referencia) no se toma por la vieja; si no llego, se dice y Confirmar la anota', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    await sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_CONF', datosMov)],
      MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-VIEJO', tipo: 'entrada', numero_serie: 'A01', id_producto: 'A01', cantidad: 2, referencia_doc: 'F1', hash_duplicado: 'A01-entrada-2-F1', telegram_id_operador: op.telegram_id })] });
    await conConsola(() => conAxios(fallaPut('MOVIMIENTOS_PENDIENTES'), () => O.toca('mov_ok')));
    assert.strictEqual(O.texto(), '❌ No pude anotar el movimiento en la planilla (Google no contestó): no se envió para aprobación. Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero).');
    assert.strictEqual(movs().length, 1, 'no se dio por anotada con la vieja');
    const id = datosDe(op).op.movId;
    await O.toca('mov_ok');
    assert.strictEqual(O.texto(), `✅ Movimiento <b>${id}</b> enviado para aprobación.`);
    assert.deepStrictEqual(movs().map(m => m.id_movimiento), ['MOV-VIEJO', id]);
    await A.toca('apr_MOV-VIEJO'); await A.toca(`apr_${id}`);
    assert.strictEqual(stockDe('A01'), 9, '5 + 2 + 2');
  }],

  ['"Sumar": la fila llego con la respuesta perdida -> "enviada"; dudosa -> Sumar de nuevo -> "ya estaba"', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op);
    const abierta = () => sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_NUEVO_CONF', { ...datosNuevo, id: 'A01' })] });
    await abierta();
    await conConsola(() => conAxios(llegaYFalla('MOVIMIENTOS_PENDIENTES'), () => O.toca('movsum_A01')));
    assert.match(O.texto(), /^✅ Entrada de <b>3<\/b> uds para <b>A01<\/b> enviada para aprobación/);
    assert.strictEqual(movs().length, 1);
    await abierta();
    await conConsola(() => conAxios(llegaYCae('MOVIMIENTOS_PENDIENTES'), () => O.toca('movsum_A01')));
    assert.match(O.texto(), /^⚠️ No pude confirmar con Google si el movimiento quedó anotado/);
    assert.deepStrictEqual(O.botones(), ['op_terminar', 'op_revisar']);
    await O.toca('movsum_A01');
    assert.match(O.texto(), /^✅ El movimiento <b>MOV-\d+<\/b> ya estaba anotado/);
    assert.strictEqual(movs().length, 1);
  }],

  ['Y7 (ronda 4). producto NUEVO: la fila de STOCK llego con la respuesta perdida -> sigue (UNA fila A02); dudosa -> Confirmar de nuevo con la MISMA serie, sin otra fila', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op), A = como(a1);
    const abierta = (d = datosNuevo) => sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_NUEVO_CONF', d)] });
    const a02 = () => sim.filas('STOCK').filter(f => f.numero_serie === 'A02').length;
    await abierta();
    await conConsola(() => conAxios(llegaYFalla('STOCK'), () => O.toca('movnew_ok')));
    assert.match(O.texto(), /^✅ Producto <b>A02<\/b> creado y movimiento <b>MOV-\d+<\/b> enviado para aprobación\.$/);
    assert.deepStrictEqual([a02(), movs().length, A.recibidos().length], [1, 1, 1]);
    // serie automatica + STOCK dudoso: el reintento usa LA MISMA serie (no calcula otra) y no agrega otra fila
    await abierta({ ...datosNuevo, id: 'A05', auto: true });
    await conConsola(() => conAxios(llegaYCae('STOCK'), () => O.toca('movnew_ok')));
    assert.strictEqual(O.texto(), '⚠️ No pude confirmar con Google si el producto <b>A02</b> quedó en STOCK (ni pude leer la planilla). Quedó como operación sin terminar: con ✅ Terminar me fijo, por su id, si ya está (no se duplica).');
    assert.deepStrictEqual(O.botones(), ['op_terminar', 'op_revisar']);
    await O.toca('movnew_auto');
    assert.match(O.texto(), /^✅ Producto <b>A02<\/b> creado y movimiento/);
    assert.deepStrictEqual([a02(), movs().length], [1, 1]);
  }],

  ['producto NUEVO, el movimiento DUDOSO: NO se saca la fila (el movimiento pudo quedar) y Confirmar de nuevo no duplica ni el producto ni el movimiento; si la serie la tomo OTRO producto, no se crea', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador'), O = como(op);
    await sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_NUEVO_CONF', datosNuevo)] });
    await conConsola(() => conAxios(llegaYCae('MOVIMIENTOS_PENDIENTES'), () => O.toca('movnew_ok')));
    assert.strictEqual(O.texto(), '⚠️ No pude confirmar con Google si el movimiento del producto nuevo <b>A02</b> quedó anotado (ni pude leer la planilla). Quedó como operación sin terminar: con ✅ Terminar me fijo, por su id, si ya está (no se duplica).');
    assert.deepStrictEqual([stockDe('A02'), movs().length], [0, 1], 'la fila del producto queda');
    await O.toca('movnew_ok');
    assert.match(O.texto(), /^✅ Producto <b>A02<\/b> creado y movimiento <b>MOV-\d+<\/b> enviado para aprobación\.$/);
    assert.deepStrictEqual([sim.filas('STOCK').filter(f => f.numero_serie === 'A02').length, movs().length], [1, 1]);
    // la serie del reintento ya es de OTRO producto (otra marca/modelo)
    await sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01' }), acc({ numero_serie: 'A02', marca: 'Otra', modelo: 'Cosa' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_NUEVO_CONF', { ...datosNuevo, op: { serie: 'A02', movId: 'MOV-1', ts: 'x' } })] });
    await O.toca('movnew_ok');
    assert.match(O.texto(), /^❌ El número de serie <code>A02<\/code> ya existe en STOCK/);
    assert.deepStrictEqual([sim.filas('STOCK').length, movs().length], [2, 0]);
  }],

  ['el id de un movimiento nuevo es UNICO: en el mismo milisegundo, "-2", "-3"; tambien si ya esta en la planilla', async () => {
    await sim.planilla({ MOVIMIENTOS_PENDIENTES: [] });
    const fijo = Date.now;
    Date.now = () => 1700000000000;
    try {
      cache.movimientos.push({ id_movimiento: 'MOV-1700000000000-2' });
      assert.deepStrictEqual([M.nuevoIdMovimiento(), M.nuevoIdMovimiento(), M.nuevoIdMovimiento()], ['MOV-1700000000000', 'MOV-1700000000000-3', 'MOV-1700000000000-4']);
    } finally { Date.now = fijo; }
    assert.match(M.nuevoIdMovimiento(), /^MOV-\d+$/);
  }],
]);
