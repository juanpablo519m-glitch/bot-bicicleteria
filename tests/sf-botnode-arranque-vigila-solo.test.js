'use strict';
// lib/arranque.js, LA FABRICA DE STRYKER (09/12/2026): el `.filter(x => quedan.includes(x.uid))` de `const ops = abiertas()...` en vigilarAjenas NO era equivalente. vigilarAjenas mira SOLO
// a los usuarios que le pasan: la operacion abierta de OTRO usuario (que nadie le pidio vigilar) ni se retoma ni la mantiene vigilando. Sin el filtro, `ops` traia la de ese otro:
// la retomaba (si no era de un proceso vivo) o se quedaba esperandola para siempre (si lo era). Determinista: ms chico, sin esperar tiempos reales mas alla de unos ticks.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js sf-botnode-arranque-vigila-solo
const { sim, assert, acc, persona, sesion } = require('./ayudas');
const { tgSend } = require('../lib/telegram');
const { vigilarAjenas } = require('../lib/arranque');

const T = '20-11-2026 10:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const opDe = (id, extra = {}) => ({ id, estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida de Bell Casco Sport a Ana', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: 'P-otro', latido: Date.now(), ...extra });
const esperar = ms => new Promise(r => require('timers').setTimeout(r, ms));
const planilla = (u1, u2, op1, op2) => sim.planilla({ USUARIOS: [u1, u2], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [],
  SESIONES: [sesion(u1, 'VRAP_CONF', { ...VR, op: op1 }), sesion(u2, 'VRAP_CONF', { ...VR, op: op2 })] });
/** Termina la operacion de ese usuario en la planilla (lo que hace el otro proceso al soltarla). */
const terminar = u => { const fila = sim.hojas.SESIONES.find(r => String(r[0]) === String(u.telegram_id)); fila[1] = ''; fila[2] = '{}'; };
/** Vigila SOLO a u1 (ms chico) y le termina la operacion antes del primer tick: { retomados, termino } (termino: la vigilancia acabo antes de 2 s). */
async function vigilarA(u1, u2) {
  const retomados = [];
  const vigilancia = vigilarAjenas([String(u1.telegram_id)], { processUpdate: async u => { retomados.push(u.callback_query.from.id); }, tgSend, ms: 10 });
  terminar(u1);
  const termino = await Promise.race([vigilancia.then(() => true), esperar(2000).then(() => false)]);
  return { retomados, termino, mensajesDeU2: sim.mensajesA(u2.telegram_id).length };
}

sim.correr([
  ['vigilar solo a A: la operacion abierta de B (de nadie vivo) NO se retoma, ni se le escribe, cuando termina la de A', async () => {
    const u1 = persona('operador'), u2 = persona('operador');
    await planilla(u1, u2, opDe('OP-vigila-a-0001'), opDe('OP-vigila-b-0001', { dueno: '' }));   // (B: sin dueno vivo, "retomable")
    const r = await vigilarA(u1, u2);
    assert.deepStrictEqual([r.termino, r.retomados, r.mensajesDeU2], [true, [], 0], JSON.stringify(r));
  }],

  ['vigilar solo a A: la operacion de B, de OTRO proceso vivo, no mantiene la vigilancia: termina cuando termina la de A', async () => {
    const u1 = persona('operador'), u2 = persona('operador');
    await planilla(u1, u2, opDe('OP-vigila-a-0002'), opDe('OP-vigila-b-0002'));   // (las dos de otro proceso vivo)
    const r = await vigilarA(u1, u2);
    assert.deepStrictEqual([r.termino, r.retomados], [true, []], JSON.stringify(r));
  }],
]);
