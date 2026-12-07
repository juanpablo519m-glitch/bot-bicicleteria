'use strict';
// lib/venta-pasos.js: lo que dejaba escapar la mutacion (Stryker, 07/12/2026).
//  - una venta RETOMADA que ya no encuentra su producto (o se quedo sin stock) se CIERRA sin tocar nada: solo un "tomado" la deja abierta;
//  - cuando un admin ya toco "Bajar" y falta anotarlo, a los admins les llega el aviso con su texto y el boton de "Revisar venta".
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js sf-botnode-venta-pasos
const { sim, assert, cache, persona, acc, sesion, stockDe, sesionDe, como, conConsola, conAxios, axios, processUpdate, revisaYDecide } = require('./ayudas');
const { refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { olvidarRetenidas } = require('../lib/venta-retenidas');

const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-ccccccccccc1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa', ...extra });
const base = (usuarios, extra = {}, stock = [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })]) => sim.planilla({ USUARIOS: usuarios, STOCK: stock, MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}
const falla = re => { const put = axios.put; return { put: (url, b, ...r) => (re.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };
const enPlanilla = u => JSON.parse((sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u.telegram_id)) || {}).datos || '{}').op;

sim.correr([
  ['una venta RETOMADA cuyo producto ya no esta en STOCK se cierra sin tocar nada (no queda abierta para siempre) y se le dice al operador', async () => {
    const u = persona('operador');
    await base([u], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] }, [acc({ numero_serie: 'A09', stock_actual: 5 })]);
    await reinicio();
    assert.strictEqual(sesionDe(u).estado, '', 'cerrada: ya no hay nada que retomar');
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 0);
    assert.strictEqual(stockDe('A09'), 5);
  }],

  ['una venta RETOMADA de un producto agotado se cierra sin tocar nada', async () => {
    const u = persona('operador');
    await base([u], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] }, [acc({ numero_serie: 'A01', stock_actual: 0, estado_unidad: 'vendido', ultima_actualizacion: VIEJA })]);
    await reinicio();
    assert.strictEqual(sesionDe(u).estado, '');
    assert.strictEqual(stockDe('A01'), 0);
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 0);
  }],

  ['cuando un admin toco "Bajar" y falta anotarlo, la venta del operador espera y a los ADMINS les llega el aviso con el boton de Revisar venta', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true, stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T } }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    let notas = 0;
    const put = axios.put, segunda = { put: (url, b, ...r) => (/SESIONES/.test(decodeURIComponent(url)) && JSON.stringify(b).includes('verificada') && ++notas === 2 ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) };
    await conConsola(() => conAxios(segunda, () => revisaYDecide(A, 'A01', 'b')));
    assert.strictEqual(enPlanilla(u).verificada.hecho, false, 'precondicion: el Bajar quedo anotado a medias');
    const antes = A.recibidos().length;
    await U.toca('op_terminar');
    assert.match(U.texto(), /^⏸️ Tu venta espera que un admin termine de anotar su stock/);
    const nuevos = A.recibidos().slice(antes);
    const aviso = nuevos.find(m => /Venta a verificar/.test(m.text));
    assert.ok(aviso, `el admin recibio: ${nuevos.map(m => m.text).join(' // ')}`);
    assert.strictEqual(aviso.text, `⚠️ <b>Venta a verificar</b> (de ${u.nombre}): ya tocaste ⬇️ Bajar y falta anotar que quedó. Tocá 🔄 Revisar venta.`);
    assert.deepStrictEqual(sim.botonesDe(aviso), ['vver_A01', 'main_menu']);
  }],
]);
