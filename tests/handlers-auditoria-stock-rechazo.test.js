'use strict';
// LA AUDITORIA DEL STOCK DEL BOT VIEJO (24/11/2026), parte 6 (producto nuevo rechazado y bicis de a una unidad). Es una parte de tests/handlers-auditoria-stock.test.js (partida el 02/12/2026: sola tardaba 30 s y pasaba el tope
// de 60 s del corredor con la PC cargada); lo que prueba y por que esta explicado alla. Planilla y Telegram de mentira (tests/simulador.js); todo inventado, ninguna clave.
// Correr desde bot-node:  node tests/correr.js handlers-auditoria-stock-rechazo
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
  // ── 6. PRODUCTO NUEVO RECHAZADO Y BICIS DE A UNA ──────────────────────────────────────────────────────────────────────────────────────────
  ['6a. un producto NUEVO cuyo movimiento se RECHAZA no queda en STOCK con stock 0: la fila se vacia (y sale del cache); el resto del STOCK no se toca', async () => {
    pasaUnMinuto();
    const op = persona('operador'), adm = persona('administrador'), o = como(op), a = como(adm);
    await sim.planilla({ USUARIOS: [op, adm], STOCK: [bici({ numero_serie: 'B01' }), acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice('bicicleta, Giant, Talon 29, 280000, 1, 29, M, Rojo, B77, 1, Compra ABC');
    await o.toca('movnew_ok');
    assert.strictEqual(stockDe('B77'), 0, 'mientras esta pendiente existe, con stock 0');
    await a.toca(`rej_${movs()[0].id_movimiento}`);
    await a.dice('no lo quiero'); await a.toca('rejok');
    assert.strictEqual(porSerie().B77, undefined, 'rechazado: ya no esta');
    assert.deepStrictEqual(Object.keys(porSerie()).sort(), ['A01', 'B01']);
    assert.ok(!cache.stock.some(p => p.numero_serie === 'B77'), 'ni en el cache');
    assert.strictEqual(movs()[0].estado, 'rechazado');
    assert.strictEqual(historial()[0].estado, 'rechazado', 'el rechazo queda en HISTORIAL');
    await sim.correrDiferidos();
    assert.strictEqual(porSerie().B77, undefined, 'el reordenado de 2 s despues tampoco la trae de vuelta');
  }],

  ['6b. lo que NO se vacia al rechazar: un producto de antes (aunque este agotado), uno con stock, uno con otro movimiento de esa serie, o con la fecha cambiada; una salida rechazada no toca nada', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    const t = '01-10-2026 10:00:00';
    await sim.planilla({ USUARIOS: [adm], STOCK: [
      acc({ numero_serie: 'A01', stock_actual: 0, estado_unidad: 'vendido', fecha_ingreso: '01-01-2026 09:00:00', ultima_actualizacion: '01-01-2026 09:00:00' }),   // de antes, agotado
      acc({ numero_serie: 'A02', stock_actual: 4, fecha_ingreso: t, ultima_actualizacion: t }),                                                                       // con stock
      acc({ numero_serie: 'A03', stock_actual: 0, estado_unidad: 'vendido', fecha_ingreso: t, ultima_actualizacion: t }),                                              // con otro movimiento
      acc({ numero_serie: 'A04', stock_actual: 0, estado_unidad: 'vendido', fecha_ingreso: t, ultima_actualizacion: '02-10-2026 11:00:00' }),                           // lo toco alguien despues
      acc({ numero_serie: 'A05', stock_actual: 0, estado_unidad: 'vendido', fecha_ingreso: t, ultima_actualizacion: t })],                                             // la salida
      MOVIMIENTOS_PENDIENTES: ['A01', 'A02', 'A03', 'A04'].map((s, i) => mov({ id_movimiento: `MOV-${i + 1}`, numero_serie: s, id_producto: s, cantidad: 1, fecha_creacion: t }))
        .concat([mov({ id_movimiento: 'MOV-5', numero_serie: 'A03', id_producto: 'A03', cantidad: 1, fecha_creacion: '02-10-2026 10:00:00' }),
          mov({ id_movimiento: 'MOV-6', numero_serie: 'A05', id_producto: 'A05', tipo: 'salida', cantidad: 1, fecha_creacion: t })]), HISTORIAL: [] });
    for (const n of [1, 2, 3, 4, 6]) { await a.toca(`rej_MOV-${n}`); await a.dice('no va'); await a.toca('rejok'); }
    assert.deepStrictEqual(Object.keys(porSerie()).sort(), ['A01', 'A02', 'A03', 'A04', 'A05']);
    assert.deepStrictEqual(movs().map(m => m.estado), ['rechazado', 'rechazado', 'rechazado', 'rechazado', 'pendiente', 'rechazado']);
  }],

  ['6c. el producto nuevo rechazado tambien se reconoce si el movimiento solo trae id_producto (sin numero_serie), y si el otro movimiento de esa serie tambien; y uno cuyo producto ya no esta no rompe', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    const t = '01-10-2026 10:00:00';
    const nuevo = (serie, o = {}) => acc({ numero_serie: serie, stock_actual: 0, estado_unidad: 'disponible', fecha_ingreso: t, ultima_actualizacion: t, ...o });
    await sim.planilla({ USUARIOS: [adm], STOCK: [nuevo('A10'), nuevo('A11')], MOVIMIENTOS_PENDIENTES: [
      mov({ id_movimiento: 'MOV-1', numero_serie: '', id_producto: 'A10', cantidad: 1, fecha_creacion: t }),                       // solo id_producto: se vacia
      mov({ id_movimiento: 'MOV-2', numero_serie: 'A11', id_producto: 'A11', cantidad: 1, fecha_creacion: t }),
      mov({ id_movimiento: 'MOV-3', numero_serie: '', id_producto: 'A11', cantidad: 2, fecha_creacion: t }),                       // otro movimiento de A11 (solo con id_producto): A11 queda
      mov({ id_movimiento: 'MOV-4', numero_serie: 'A99', id_producto: 'A99', cantidad: 1, fecha_creacion: t })], HISTORIAL: [] });   // A99 no esta en STOCK
    await a.toca('rej_MOV-1'); await a.dice('no va'); await a.toca('rejok');
    await a.toca('rej_MOV-2'); await a.dice('no va'); await a.toca('rejok');
    await a.toca('rej_MOV-4'); await a.dice('no va'); await a.toca('rejok');
    assert.deepStrictEqual(Object.keys(porSerie()).sort(), ['A11']);
    assert.match(a.texto(), /rechazado/);
  }],

  ['6d. una BICI (o cuadro) es de a UNA unidad: un producto nuevo con cantidad mayor a 1 se rechaza; sumarle a una existente no se ofrece, no se acepta la cantidad y, si igual llega la aprobacion, no se aprueba', async () => {
    pasaUnMinuto();
    const op = persona('operador'), adm = persona('administrador'), o = como(op), a = como(adm);
    await sim.planilla({ USUARIOS: [op, adm], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 }), cuadro({ numero_serie: 'C01' }), acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    // producto nuevo: 3 bicis (o cuadros) en una fila no
    for (const tipo of ['bicicleta', 'Cuadro']) {
      await o.toca('movimiento', 'mov_nuevo');
      await o.dice(`${tipo}, Giant, Talon, 280000, 1, 29, M, Rojo, , 3, Compra`);
      assert.match(o.texto(), /se cargan de a UNA, cada una con su número de serie/, tipo);
    }
    assert.deepStrictEqual(Object.keys(porSerie()).sort(), ['A01', 'B01', 'C01'], 'no se creo nada');
    // con la serie de una bici que ya existe (mismos datos): solo se ofrece crear con serie nueva, no sumar
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice('bicicleta, Raleigh, Mojave 2.0, 300000, 1, 29, 17, Negro, B01, 1, Compra');
    assert.match(o.texto(), /Ya existe este producto en stock/);
    assert.deepStrictEqual(o.botones(), ['movnew_auto', 'main_menu']);
    // en cambio un accesorio igual si ofrece sumar
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice('accesorio, Bell, Casco Sport, 15000, 1, , , , A01, 2, Compra');
    assert.deepStrictEqual(o.botones(), ['movsum_A01', 'movnew_auto', 'main_menu']);
    // entrada de una bici que existe (mov_exist): no se le suman unidades
    await o.toca('movimiento', 'mov_exist', 'mov_e');
    await o.dice('raleigh', '2');
    assert.match(o.texto(), /Raleigh Mojave 2\.0<\/b> \(B01\) es una bici \(o cuadro\) con su propio número de serie: no se le suman unidades/);
    await o.dice('1');
    assert.match(o.texto(), /no se le suman unidades/, 'ni 1: ya hay una');
    // la salida de una bici si se pide
    await o.toca('movimiento', 'mov_exist', 'mov_s');
    await o.dice('raleigh', '1');
    assert.strictEqual(o.texto(), 'Referencia/documento:');
    // un pendiente que igual llegue (escrito a mano en la planilla): no se aprueba, el stock sigue en 1
    await S.appendRow('MOVIMIENTOS_PENDIENTES', mov({ id_movimiento: 'MOV-8', numero_serie: 'B01', id_producto: 'B01', tipo: 'entrada', cantidad: 2 }));
    await S.appendRow('MOVIMIENTOS_PENDIENTES', mov({ id_movimiento: 'MOV-9', numero_serie: 'C01', id_producto: 'C01', tipo: 'entrada', cantidad: 1 }));
    await sim.esperarRed();
    await a.toca('apr_MOV-8');
    assert.match(a.texto(), /<b>B01<\/b> es una bici \(o cuadro\) con su propio número de serie: no se le suman unidades \(quedaría con 3\)\. No aprobé el movimiento <b>MOV-8<\/b>/);
    await a.toca('apr_MOV-9');
    assert.match(a.texto(), /quedaría con 2/);
    assert.deepStrictEqual([stockDe('B01'), stockDe('C01')], [1, 1]);
  }],

  ['6e. una bici ya vendida (stock 0) puede volver con una entrada de 1 (una devolucion): vuelve a "disponible"; la salida de la unica bici la deja "vendido"', async () => {
    pasaUnMinuto();
    const op = persona('operador'), adm = persona('administrador'), o = como(op), a = como(adm);
    await sim.planilla({ USUARIOS: [op, adm], STOCK: [bici({ numero_serie: 'B01', stock_actual: 0, estado_unidad: 'vendido' }), bici({ numero_serie: 'B02', marca: 'Giant', stock_actual: 1 })],
      SESIONES: [sesion(op, 'MOV_PROD_PICK', { tipo: 'entrada' })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-2', numero_serie: 'B02', id_producto: 'B02', tipo: 'salida', cantidad: 1 })], HISTORIAL: [] });
    await o.toca('mp_pick_B01');            // un boton viejo de una lista donde todavia figuraba
    await o.dice('1', 'Devolucion');
    assert.match(o.texto(), /Confirmar/);
    await o.toca('mov_ok');
    await a.toca(`apr_${movs().find(m => m.id_movimiento !== 'MOV-2').id_movimiento}`);
    assert.deepStrictEqual([stockDe('B01'), porSerie().B01.estado_unidad], [1, 'disponible']);
    await a.toca('apr_MOV-2');
    assert.deepStrictEqual([stockDe('B02'), porSerie().B02.estado_unidad], [0, 'vendido']);
  }],

]);
