'use strict';
// lib/venta-operacion.js, LA FÁBRICA DE STRYKER (07/12/2026, revisión del grupo bot-node): la marca de `x0 && operacionPorId(v.op)` decía que era
// equivalente y NO lo es. Una venta dudosa retenida, sin renglón en VENTAS, cuya operación desaparece (la terminó otro proceso) MIENTRAS se lee STOCK:
// con `x0 &&` no queda operación y el admin no ve "Bajar" (no hay renglón ni operación donde anotarlo); con `x0 ||` se le ofrecía. Correr: cd bot-node && node tests/correr.js sf-botnode-venta-operacion-x0
const { sim, assert, cache, persona, acc, sesion, conConsola, conAxios, axios, processUpdate } = require('./ayudas');
const { refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { olvidarRetenidas } = require('../lib/venta-retenidas');
const { resolverVenta } = require('../lib/venta-operacion');
const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-aaaaaaaaaaa1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const falla = re => { const put = axios.put; return { put: (url, b, ...r) => (re.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}
sim.correr([
  ['la operacion desaparece (la termino otro proceso) mientras se lee STOCK: sin donde anotar, no se ofrece Bajar', async () => {
    const u = persona('operador'), ad = persona('administrador');
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    const get = axios.get;
    let borro = false;
    const r = await conAxios({ get: (url, ...a) => { if (/STOCK/.test(decodeURIComponent(url)) && !borro) { borro = true; cache.sesiones = cache.sesiones.filter(s => String(s.telegram_id) !== String(u.telegram_id)); } return get(url, ...a); } }, () => resolverVenta('A01', 'Juan'));
    assert.deepStrictEqual([borro, r.r, r.opciones, r.sinDonde], [true, 'preguntar', ['y', 'c'], true], JSON.stringify([borro, r.r, r.opciones, r.sinDonde]));
  }],
]);
