'use strict';
// UNA SOLA FILA POR PRODUCTO (revision del 24/11/2026 de la auditoria del stock: las sondas P1-P5 del revisor, mas lo que decidio el director de raiz): aprobar, rechazar y vender
// (con factura, rapida y la del menu) y trasladar corren de a UNA por producto, esperan a Google, y si una escritura falla se lo dicen (nunca "queda en N" sin haberlo escrito).
//   P1 rechazo de otro admin mientras la aprobacion espera a Google; P2 rechazo de un movimiento que quedo a medio aprobar (ronda 3: se revisa); P3 venta del mismo producto mientras una aprobacion
//   espera y despues falla (se RESTA lo sumado, no se pisa); P4 "3 Bell Casco Sport" baja 3 (y si no se entiende, pregunta); P5 marca y modelo como palabras enteras.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js handlers-stock-fila
const { sim, assert, axios, cache, processUpdate, persona, bici, acc, mov, sesion, porSerie, stockDe, sesionDe, como, todo, elDe, conAxios, conConsola } = require('./ayudas');
const S = require('../lib/sheets');

const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const historial = () => sim.filas('HISTORIAL');
const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const espera = ms => new Promise(r => setTimeout(r, ms));
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const fallaPut = (...hojas) => { const original = axios.put; return { put: (url, b, o) => (hojas.some(h => enHoja(url, h)) ? Promise.reject(rechazo()) : original(url, b, o)) }; };
/** Todo cae: no escribe el STOCK y DESPUES ya no se puede leer la planilla completa (la lectura que comprueba que paso; la de antes, que lee el stock real, si sale). */
const todoCaidoEnStock = () => {
  const g = axios.get, p = axios.put;
  let cayo = false;
  return {
    put: (u, b, o) => { if (!enHoja(u, 'STOCK')) return p(u, b, o); cayo = true; return Promise.reject(rechazo()); },
    get: (u, o) => (cayo && decodeURIComponent(u).includes('/values/STOCK!A:Z') ? Promise.reject(rechazo()) : g(u, o)),
  };
};
const datosFactura = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', nombre: 'Ana', domicilio: 'Calle 1', dni_cuit: '12345678', tipo: 'B', precio: '15000', forma_pago: 'Efectivo', mail: '', telefono: '' };

sim.correr([
  ['P1. un admin RECHAZA mientras la aprobacion de otro espera a Google: el boton de rechazar espera su turno, y al llegar el movimiento ya esta aprobado (no queda "rechazado" con el stock sumado)', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), a2 = persona('administrador'), A = como(a1), B = como(a2);
    await sim.planilla({ USUARIOS: [a1, a2], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-41', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [] });
    const original = axios.put;
    await conAxios({ put: async (u, b, o) => { if (enHoja(u, 'STOCK')) await espera(200); return original(u, b, o); } }, async () => {
      const aprobando = A.toca('apr_MOV-41');
      await sim.esperarRed();   // (hasta que la aprobacion ya espera a Google, sin contar milisegundos)
      await B.toca('rej_MOV-41');           // espera la fila del producto (ronda 3): cuando le toca, ya esta aprobado y no le pide el motivo
      await aprobando;
    });
    assert.strictEqual(stockDe('A01'), 7);
    assert.strictEqual(movs()[0].estado, 'aprobado');
    assert.deepStrictEqual(historial().map(h => h.estado), ['aprobado'], 'ningun renglon "rechazado"');
    assert.match(B.texto(), /ya fue aprobado/);
    assert.notStrictEqual((sesionDe(a2) || {}).estado, 'WAIT_REJ', 'no le pidio el motivo');
  }],

  ['P2. un movimiento que quedo A MEDIO APROBAR ("aprobando" en la planilla: el stock se sumo pero no se pudo marcar aprobado) no se rechaza -ni con el boton ni con un motivo ya escrito-: se revisa, y la revision lo cierra sin sumar de nuevo', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), a2 = persona('administrador'), a3 = persona('administrador'), A = como(a1), B = como(a2), C = como(a3);
    await sim.planilla({ USUARIOS: [a1, a2, a3], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-42', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [],
      SESIONES: [sesion(a3, 'WAIT_REJ', { movId: 'MOV-42' })] });
    const original = axios.put;   // sale la fase 1 ("aprobando") y el STOCK; no sale la marca de "aprobado"
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'MOVIMIENTOS_PENDIENTES') && JSON.stringify(b).includes('"aprobado"') ? Promise.reject(rechazo()) : original(u, b, o)) }, () => A.toca('apr_MOV-42')));
    await S.refreshCache(); await sim.esperarRed();                       // la recarga trae lo que dice la planilla
    assert.deepStrictEqual([cache.movimientos[0].estado, cache.movimientos[0].stock_antes], ['aprobando', '5']);
    await B.toca('rej_MOV-42');
    assert.match(B.texto(), /quedó a medio aprobar: no se puede rechazar así/);
    assert.deepStrictEqual(B.botones(), ['apr_MOV-42', 'pendientes', 'main_menu'], 'el boton es "Revisar de nuevo"');
    assert.strictEqual((sesionDe(a2) || {}).estado || '', '', 'ni siquiera le pide el motivo');
    await C.dice('error mio'); await C.toca('rejok');                                       // el motivo estaba escrito a medias: tampoco
    assert.match(C.texto(), /quedó a medio aprobar/);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, historial().length], [7, 'aprobando', 0]);
    await B.toca('apr_MOV-42');                                           // revisar: el stock ya esta en 5 + 2 -> solo lo cierra
    assert.match(B.texto(), /aprobado\.\nStock actualizado\./);
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado], [7, 'aprobado']);
    assert.deepStrictEqual(historial().map(h => h.estado), ['aprobado']);
  }],

  ['P3. una venta del MISMO producto mientras una aprobacion espera y despues FALLA: la venta espera su turno y, con el producto TOMADO (ronda 4), se frena hasta Revisar; despues 5 + 2 - 1 = 6', async () => {
    pasaUnMinuto();
    const a1 = persona('administrador'), op = persona('administrador'), A = como(a1), O = como(op);
    await sim.planilla({ USUARIOS: [a1, op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-43', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 })], HISTORIAL: [], VENTAS_ACCESORIOS: [] });
    const original = axios.put;
    let primera = true;
    await conConsola(() => conAxios({ put: async (u, b, o) => { if (enHoja(u, 'STOCK') && primera) { primera = false; await espera(200); throw rechazo(); } return original(u, b, o); } }, async () => {
      const aprobando = A.toca('apr_MOV-43');
      await sim.esperarRed();   // (idem: la aprobacion ya espera a Google)
      await O.toca('vrap_A01');
      await O.dice('Ana, Efectivo');
      await O.toca('vrap_ok_A01');          // espera: la aprobacion todavia esta escribiendo
      await aprobando;
    }));
    assert.match(A.texto(), /No pude escribir el stock de <b>A01<\/b> \(Google no contestó\): sigue en 5/);
    // ronda 4: la aprobacion que no escribio queda "aprobando" (con su stock de antes): el producto queda TOMADO y la venta se frena (sigue abierta) hasta Revisar
    assert.deepStrictEqual([stockDe('A01'), cache.stock[0].stock_actual, movs()[0].estado, sim.filas('VENTAS_ACCESORIOS').length], [5, '5', 'aprobando', 0]);
    assert.match(O.texto(), /tiene el movimiento <b>MOV-43<\/b> a medio aprobar/);
    await A.toca('apr_MOV-43');   // Revisar: sigue en 5 -> lo aplica
    await O.toca('vrap_ok_A01');
    assert.deepStrictEqual([stockDe('A01'), movs()[0].estado, sim.filas('VENTAS_ACCESORIOS').length], [6, 'aprobado', 1], '5 + 2 - 1');
    assert.match(O.texto(), /Venta rápida registrada/);
  }],

  ['P4. "Registrar venta" del menu LEE la cantidad escrita: "3 Bell Casco Sport" baja 3 ("3x" y "3 x" tambien); sin numero, 1; la venta registra lo escrito', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 20 })], VENTAS_ACCESORIOS: [] });
    const vende = async (texto) => { pasaUnMinuto(); await O.toca('venta_rapida', 'vr_acc'); await O.dice(`Ana, ${texto}, 30000, Efectivo`); await O.toca('vr_ok'); return O.texto(); };
    assert.match(await vende('3 Bell Casco Sport'), /Bell Casco Sport \(A01\) queda en 17\./);
    assert.strictEqual(stockDe('A01'), 17);
    await vende('2x Bell Casco Sport');
    await vende('4 x Bell Casco Sport');
    assert.strictEqual(stockDe('A01'), 11);
    await vende('Bell Casco Sport');
    assert.strictEqual(stockDe('A01'), 10);
    assert.deepStrictEqual(sim.filas('VENTAS_ACCESORIOS').map(v => v.descripcion), ['3 Bell Casco Sport', '2x Bell Casco Sport', '4 x Bell Casco Sport', 'Bell Casco Sport']);
    await sim.correrDiferidos();
  }],

  ['P4b. si la cantidad NO se entiende (0, mas de las que hay, varias bicis) PREGUNTA antes de la pantalla de Confirmar: no registra nada ni toca el stock, y se escribe de nuevo; sin producto que coincida registra y avisa', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 }), bici({ numero_serie: 'B01' })], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
    // (el Confirmar que se toca igual -sin pantalla de Confirmar- no hace nada, pero contesta: ronda 7, ningun toque sin respuesta)
    const intenta = async (tipo, texto) => { pasaUnMinuto(); await O.toca('venta_rapida', tipo); await O.dice(`Ana, ${texto}, 30000, Efectivo`); const dicho = O.texto(); await O.toca('vr_ok'); return /^⚠️ Esa confirmación ya no está abierta/.test(O.texto()) ? dicho : O.texto(); };
    assert.match(await intenta('vr_acc', '9 Bell Casco Sport'), /No entendí la cantidad<\/b> de «9 Bell Casco Sport» \(de Bell Casco Sport hay 5\)\./);
    assert.deepStrictEqual(O.botones(), ['main_menu']);
    assert.strictEqual(sesionDe(op).estado, 'VR_DATA', 'la venta sigue abierta para escribirla de nuevo (no hay pantalla de Confirmar)');
    assert.match(await intenta('vr_acc', '0 Bell Casco Sport'), /No entendí la cantidad<\/b> de «0 Bell Casco Sport» \(de Bell Casco Sport hay 5\)\.\nEscribí los datos de nuevo con la cantidad al principio/);
    assert.match(await intenta('vr_acc', '0 Casco inexistente'), /No entendí la cantidad<\/b> de «0 Casco inexistente»\.\nEscribí/);
    assert.match(await intenta('vr_bici', '2 Raleigh Mojave 2.0'), /\(de Raleigh Mojave 2\.0 hay 1 y una bici es una sola unidad\)/);
    assert.deepStrictEqual([stockDe('A01'), stockDe('B01')], [5, 1]);
    assert.deepStrictEqual([sim.filas('VENTAS_ACCESORIOS').length, sim.filas('VENTAS_BICICLETAS').length], [0, 0]);
    pasaUnMinuto(); await O.toca('venta_rapida', 'vr_acc'); await O.dice('Ana, 9 Bell Casco Sport, 30000, Efectivo');
    await O.dice('Ana, 2 Bell Casco Sport, 30000, Efectivo');            // se escribe de nuevo y ahi si llega a la pantalla de Confirmar
    assert.match(O.texto(), /Bajo 2 de Bell Casco Sport \(A01\) del stock\./);
    await O.toca('main_menu');
    // sin producto que coincida: la venta se registra y avisa que no toco el stock (aunque diga 3)
    assert.match(await intenta('vr_acc', '3 Casco inexistente'), /No bajé el stock: no encontré UN solo producto/);
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 1);
    assert.strictEqual(stockDe('A01'), 5);
  }],

  ['P5. "Registrar venta" busca marca y modelo como PALABRAS enteras: una bici de modelo "M" no es "Raleigh Mojave 29"; con mas de una o ninguna exacta no toca el stock y avisa', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01', marca: 'Raleigh', modelo: 'M' })], VENTAS_BICICLETAS: [] });
    await O.toca('venta_rapida', 'vr_bici');
    await O.dice('Ana, Raleigh Mojave 29 usada, 300000, Efectivo');
    await O.toca('vr_ok');
    assert.strictEqual(stockDe('B01'), 1, 'la "M" estaba dentro de "Mojave": no es la misma bici');
    assert.match(O.texto(), /No bajé el stock/);
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 1);
    pasaUnMinuto();
    await O.toca('venta_rapida', 'vr_bici');
    await O.dice('Ana, Raleigh M usada, 300000, Efectivo');
    assert.match(O.texto(), /¿Cuál se lleva\?/, '"usada" no figura en STOCK: se pregunta cual es, no se baja la unica en silencio');
    await O.toca(elDe(O, /B01/));
    await O.toca('vr_ok');
    assert.strictEqual(stockDe('B01'), 0);
    assert.match(O.texto(), /Raleigh M \(B01\) queda en 0\./);
  }],

  ['la venta CON FACTURA, la RAPIDA y la del MENU no se pisan entre si: dos confirmaciones del mismo producto a la vez venden cada una lo suyo; un doble toque vende UNA vez aunque queden unidades', async () => {
    pasaUnMinuto();
    const u1 = persona('operador'), u2 = persona('operador'), u3 = persona('operador');
    await sim.planilla({ USUARIOS: [u1, u2, u3], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [], FACTURAS: [],
      SESIONES: [sesion(u1, 'VENTA_CONF', datosFactura), sesion(u2, 'VRAP_CONF', { numero_serie: 'A01', descripcion: 'Bell Casco Sport', nombre: 'Beto', forma_pago: 'Efectivo', precio: 15000 }),
        sesion(u3, 'VR_CONF', { tipo: 'accesorio', nombre: 'Cata', descripcion: '2 Bell Casco Sport', precio: '30000', forma_pago: 'Efectivo', serie: 'A01', cantidad: 2 })] });
    await Promise.all([processUpdate(sim.boton(u1.telegram_id, 'venta_ok_A01')), processUpdate(sim.boton(u2.telegram_id, 'vrap_ok_A01')), processUpdate(sim.boton(u3.telegram_id, 'vr_ok'))]);
    await sim.esperarRed();
    assert.strictEqual(stockDe('A01'), 1, '5 - 1 - 1 - 2, sin pisarse');
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 3);
    assert.strictEqual(sim.filas('FACTURAS').length, 1);
    // doble toque (llegan los dos con la venta abierta): vende una sola vez aunque queden unidades
    await sim.planilla({ USUARIOS: [u1], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [], FACTURAS: [], SESIONES: [sesion(u1, 'VENTA_CONF', datosFactura)] });
    await Promise.all([processUpdate(sim.boton(u1.telegram_id, 'venta_ok_A01')), processUpdate(sim.boton(u1.telegram_id, 'venta_ok_A01'))]);
    await sim.esperarRed();
    assert.strictEqual(stockDe('A01'), 4);
    assert.strictEqual(sim.filas('FACTURAS').length, 1);
    assert.match(todo(como(u1)), /ya fue procesada o expiró|Ya lo estoy haciendo: la venta con factura/);
    // dos ventas del menu de 3: la primera espera su turno detras de una aprobacion lenta y se lleva 3; cuando le toca a la segunda ya no alcanza (el chequeo de antes de esperar
    // pasaba: la segunda no sabia que la primera todavia no habia corrido). Avisa que ya no hay y no se registra
    const adm = persona('administrador');
    await sim.planilla({ USUARIOS: [u1, u2, adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 4 })], VENTAS_ACCESORIOS: [], HISTORIAL: [], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-46', numero_serie: 'A01', id_producto: 'A01', cantidad: 1 })],
      SESIONES: [sesion(u1, 'VR_CONF', { tipo: 'accesorio', nombre: 'Ana', descripcion: '3 Bell Casco Sport', precio: '1000', forma_pago: 'Efectivo', serie: 'A01', cantidad: 3 }), sesion(u2, 'VR_CONF', { tipo: 'accesorio', nombre: 'Beto', descripcion: '3 Bell Casco Sport', precio: '1000', forma_pago: 'Efectivo', serie: 'A01', cantidad: 3 })] });
    const original = axios.put;
    await conAxios({ put: async (u, b, o) => { if (enHoja(u, 'STOCK')) await espera(150); return original(u, b, o); } }, async () => {
      const aprobando = processUpdate(sim.boton(adm.telegram_id, 'apr_MOV-46'));
      await sim.esperarRed();   // (idem: la aprobacion ya espera a Google)
      const venta1 = processUpdate(sim.boton(u1.telegram_id, 'vr_ok'));
      await sim.esperarRed();   // (idem: la primera venta ya espera su turno)
      const venta2 = processUpdate(sim.boton(u2.telegram_id, 'vr_ok'));
      await Promise.all([aprobando, venta1, venta2]);
    });
    await sim.esperarRed();
    assert.strictEqual(stockDe('A01'), 2, '4 + 1 - 3');
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 1);
    assert.match(sim.ultimo(u2.telegram_id).text, /Sin stock: <b>Bell Casco Sport<\/b> \(A01\)/);
  }],

  ['una venta que NO pudo escribir el stock no se registra y NO dice "queda en N": avisa y se puede confirmar de nuevo; si ni se puede comprobar, la anota marcada "verificar stock"', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    const abierta = () => sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [], FACTURAS: [], SESIONES: [sesion(op, 'VRAP_CONF', { numero_serie: 'A01', descripcion: 'Bell Casco Sport', nombre: 'Ana', forma_pago: 'Efectivo', precio: 15000 })] });
    await abierta();
    await conConsola(() => conAxios(fallaPut('STOCK'), () => O.toca('vrap_ok_A01')));
    assert.match(O.texto(), /No pude escribir el stock de <b>Bell Casco Sport<\/b> \(A01\) \(Google no contestó\): sigue en 5\. La venta quedó como operación sin terminar: tocá ✅ Terminar/);
    assert.ok(!/queda en|registrada<\/b>/.test(todo(O)));
    assert.deepStrictEqual([stockDe('A01'), cache.stock[0].stock_actual, sim.filas('VENTAS_ACCESORIOS').length, sesionDe(op).estado], [5, '5', 0, 'VRAP_CONF']);
    await O.toca('vrap_ok_A01');                                          // Google contesta
    // (ronda 11, (A) del director: sin la columna id_operacion nada prueba que su escritura no llego tarde: no baja sola, queda A VERIFICAR para un admin)
    assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').length, sesionDe(op).estado], [5, 1, '']);
    assert.match(O.texto(), /^⚠️ <b>Venta a verificar<\/b>/);
    // ni se puede comprobar
    await abierta();
    await conConsola(() => conAxios(todoCaidoEnStock(), () => O.toca('vrap_ok_A01')));
    // (ronda 4: una venta dudosa nunca se da por "no quedo": se anota igual, marcada, y la ven los admins -tests/handlers-venta-real.test.js-)
    assert.match(O.texto(), /^⚠️ <b>Venta a verificar<\/b>[\s\S]*No pude confirmar con Google si el stock de <b>Bell Casco Sport<\/b> \(A01\) bajó de 5 a 4\. La anoté igual en VENTAS_ACCESORIOS/);
    assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').length, sesionDe(op).estado], [5, 1, '']);
    // y la venta con factura y la del menu dicen lo mismo
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [], FACTURAS: [], SESIONES: [sesion(op, 'VENTA_CONF', datosFactura)] });
    await conConsola(() => conAxios(fallaPut('STOCK'), () => O.toca('venta_ok_A01')));
    assert.match(O.texto(), /La venta quedó como operación sin terminar/);
    assert.strictEqual(sim.filas('FACTURAS').length, 0);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_CONF', { tipo: 'accesorio', nombre: 'Ana', descripcion: 'Bell Casco Sport', precio: '1000', forma_pago: 'Efectivo', serie: 'A01', cantidad: 1 })] });
    await conConsola(() => conAxios(fallaPut('STOCK'), () => O.toca('vr_ok')));
    assert.match(O.texto(), /La venta quedó como operación sin terminar/);
    assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').length], [5, 0]);
  }],

  ['un TRASLADO que Google no escribe se lo dice (el producto sigue donde estaba y no deja renglon); si lo hizo pero no pudo anotar el renglon, lo dice tambien; los dos caminos', async () => {
    pasaUnMinuto();
    const op = persona('operador'), o = como(op);
    const abierta = (estado, datos) => sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [], SESIONES: [sesion(op, estado, datos)] });
    const t2 = { origen: 'local', destino: 'galpon', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', rodado: '' };
    await abierta('TRANSF2_CONF', t2);
    await conConsola(() => conAxios(fallaPut('STOCK'), () => o.toca('t2_ok')));
    assert.match(o.texto(), /No pude escribir el traslado de <b>Bell Casco Sport<\/b> \(Google no contestó\): sigue en <b>local<\/b>/);
    assert.deepStrictEqual([porSerie().A01.ubicacion, cache.stock[0].ubicacion, historial().length], ['local', 'local', 0]);
    await abierta('TRANSF2_CONF', t2);
    await conConsola(() => conAxios(fallaPut('HISTORIAL'), () => o.toca('t2_ok')));
    assert.match(o.texto(), /transferido a <b>galpon<\/b>\.\n⚠️ No pude anotar el renglón del traslado en HISTORIAL\./);
    assert.strictEqual(porSerie().A01.ubicacion, 'galpon');
    await abierta('MOV_TRANSF_CONF', { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', ubic_actual: 'local', destino: 'galpon' });
    await conConsola(() => conAxios(fallaPut('STOCK'), () => o.toca('transf_ok')));
    assert.match(o.texto(), /No pude escribir el traslado/);
    assert.strictEqual(porSerie().A01.ubicacion, 'local');
    // ronda 3: la respuesta se pierde con el traslado HECHO -> relee la planilla y no dice "sigue en local"
    await abierta('TRANSF2_CONF', t2);
    const original = axios.put;
    await conConsola(() => conAxios({ put: async (u, b, p) => { const r = await original(u, b, p); if (enHoja(u, 'STOCK')) throw rechazo(); return r; } }, () => o.toca('t2_ok')));
    assert.match(o.texto(), /✅ <b>Bell Casco Sport<\/b> transferido a <b>galpon<\/b>\.$/);
    assert.deepStrictEqual([porSerie().A01.ubicacion, historial().length], ['galpon', 1]);
    // ...y si ni se puede leer: no dice ni una cosa ni la otra, manda a mirar
    await abierta('TRANSF2_CONF', t2);
    await conConsola(() => conAxios(todoCaidoEnStock(), () => o.toca('t2_ok')));
    assert.strictEqual(o.texto(), '⚠️ No pude confirmar con Google si <b>Bell Casco Sport</b> quedó en <b>galpon</b> (ni pude leer la planilla). Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero).');
    assert.strictEqual(historial().length, 0);
  }],

  ['rechazar un producto NUEVO cuya fila no se pudo sacar de STOCK: lo dice (queda con stock 0); y si el movimiento desaparece mientras el rechazo espera su turno, avisa', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a = persona('administrador'), a2 = persona('administrador'), o = como(op), A = como(a);   // (a2: aprobar otro movimiento cierra el rechazo propio)
    await sim.planilla({ USUARIOS: [op, a], STOCK: [], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice('accesorio, Giant, Luz, 8000, 1, , , Negro, , 1, Compra');
    await o.toca('movnew_ok');
    const id = movs()[0].id_movimiento;
    const postOriginal = axios.post;
    await conConsola(() => conAxios({ post: (u, b, op2) => (/values:batchClear/.test(u) ? Promise.reject(rechazo()) : postOriginal(u, b, op2)) }, async () => { await A.toca(`rej_${id}`); await A.dice('no va'); await A.toca('rejok'); }));
    assert.match(A.texto(), /rechazado\.\n⚠️ No pude sacar de STOCK la fila del producto nuevo <b>A01<\/b> \(queda con stock 0\): sacala a mano\./);
    assert.strictEqual(movs()[0].estado, 'rechazado');
    assert.ok(porSerie().A01);
    // el movimiento desaparece de la planilla (se recargo) mientras el rechazo espera
    await sim.planilla({ USUARIOS: [a, a2], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-44', numero_serie: 'A01', id_producto: 'A01', cantidad: 2 }), mov({ id_movimiento: 'MOV-45', numero_serie: 'A01', id_producto: 'A01', cantidad: 1 })], HISTORIAL: [],
      SESIONES: [sesion(a2, 'WAIT_REJ_CONF', { movId: 'MOV-45', motivo: 'tarde' })] });
    const original = axios.put;
    let saco = false;
    await conAxios({ put: async (u, b, p) => { if (!saco && enHoja(u, 'STOCK')) { saco = true; await espera(80); cache.movimientos.splice(cache.movimientos.findIndex(m => m.id_movimiento === 'MOV-45'), 1); } return original(u, b, p); } }, async () => {
      await Promise.all([processUpdate(sim.boton(a.telegram_id, 'apr_MOV-44')), (async () => { await sim.esperarQue(() => saco, "la aprobacion llego a escribir STOCK"); await processUpdate(sim.boton(a2.telegram_id, 'rejok')); })()]);
      await sim.esperarRed();
    });
    assert.ok(saco);
    assert.ok(todo(como(a2)).includes('Movimiento no encontrado.'));
  }],

  ['la serie AUTOMATICA no reutiliza una que ya figura en HISTORIAL: un producto nuevo rechazado (su fila se vacio) no devuelve su serie', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a = persona('administrador'), o = como(op), A = como(a);
    await sim.planilla({ USUARIOS: [op, a], STOCK: [bici({ numero_serie: 'B01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    const nuevo = async () => { pasaUnMinuto(); await o.toca('movimiento', 'mov_nuevo'); await o.dice('bicicleta, Giant, Talon, 280000, 1, 29, M, Rojo, , 1, Compra'); return o.texto().match(/Serie: <b>(\w+)<\/b>/)[1]; };
    assert.strictEqual(await nuevo(), 'B02');
    await o.toca('movnew_ok');
    await A.toca(`rej_${movs()[0].id_movimiento}`); await A.dice('no va'); await A.toca('rejok');
    assert.strictEqual(porSerie().B02, undefined, 'se vacio la fila');
    assert.strictEqual(await nuevo(), 'B03', 'la B02 figura en HISTORIAL (rechazada): no se reutiliza');
    // y con una serie vieja que solo esta en HISTORIAL
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [{ id_movimiento: 'H1', tipo: 'entrada', estado: 'aprobado', id_producto: 'B09' }] });
    assert.strictEqual(await nuevo(), 'B10');
    // la confirmacion la vuelve a calcular (si otro se llevo la serie mientras tanto)
    await o.toca('movnew_ok');
    assert.ok(porSerie().B10);
  }],
]);
