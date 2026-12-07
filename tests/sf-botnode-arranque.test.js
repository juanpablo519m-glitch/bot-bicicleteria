'use strict';
// lib/arranque.js: lo que dejaba escapar la mutacion (Stryker, 07/12/2026). vigilarAjenas suelta lo que el arranque retenia para la operacion de CADA usuario cuya
// operacion termino, mirando SOLO la operacion de ese usuario: que otro usuario tenga una operacion con el mismo id (escrita a mano, o un choque) no la mantiene retenida.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js sf-botnode-arranque
const { sim, assert, acc, persona, sesion } = require('./ayudas');
const { tgSend } = require('../lib/telegram');
const { vigilarAjenas } = require('../lib/arranque');
const { ventaRetenida, retenerDeOperaciones } = require('../lib/venta-retenidas');
const { horaDe } = require('../lib/marca');

const T = '20-11-2026 10:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const STOCK_DE_OP = { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T };
const opDe = (id, extra = {}) => ({ id, estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida de Bell Casco Sport a Ana', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: 'P-otro', latido: Date.now(), ...extra });
const esperar = ms => new Promise(r => require('timers').setTimeout(r, ms));

sim.correr([
  ['dos usuarios con el MISMO id de operacion: cuando termina la de uno, se suelta lo que se le retenia aunque la del otro siga viva', async () => {
    const u1 = persona('operador'), u2 = persona('operador');
    const op1 = opDe('OP-igual0000001', { stock: STOCK_DE_OP }), op2 = opDe('OP-igual0000001');
    await sim.planilla({ USUARIOS: [u1, u2], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [],
      SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: op1 }), sesion(u2, 'VRAP_CONF', { ...VR, op: op2 })] });
    retenerDeOperaciones([op1], horaDe);   // (lo que hizo el arranque con la de u1)
    assert.strictEqual(ventaRetenida('A01').abierta, true, 'precondicion: retenida para la operacion de u1');
    const retomados = [];
    const vigilancia = vigilarAjenas([String(u1.telegram_id), String(u2.telegram_id)], { processUpdate: async u => { retomados.push(u.callback_query.from.id); }, tgSend, ms: 20 });
    await esperar(150);
    assert.strictEqual(ventaRetenida('A01').abierta, true, 'las dos siguen vivas: sigue retenida');
    const fila = sim.hojas.SESIONES.find(r => String(r[0]) === String(u1.telegram_id));   // el otro proceso termino la de u1
    fila[1] = ''; fila[2] = '{}';
    await esperar(250);
    assert.strictEqual(ventaRetenida('A01'), undefined, 'la de u1 termino: su producto queda libre, la de u2 (con el mismo id) no la sostiene');
    assert.deepStrictEqual(retomados, [], 'la de u2 sigue viva en otro proceso: no se retoma');
    const fila2 = sim.hojas.SESIONES.find(r => String(r[0]) === String(u2.telegram_id));   // y la de u2 deja de latir: se retoma y la vigilancia termina
    const d = JSON.parse(fila2[2]); d.op.latido = Date.now() - 61000; fila2[2] = JSON.stringify(d);
    await Promise.race([vigilancia, esperar(1500)]);
    assert.deepStrictEqual(retomados, [String(u2.telegram_id)]);
  }],
]);
