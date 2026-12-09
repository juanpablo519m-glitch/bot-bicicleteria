'use strict';
// lib/venta-operacion.js, LA FABRICA DE STRYKER (09/12/2026): el `^` de la expresion de atenderRevision NO era equivalente. El numero de serie es texto de la planilla: un boton
// "vver_<serie>" cuya serie contiene algo con forma de "vdec_b_<10 hex>_..." tiene que MIRAR (la serie entera), nunca DECIDIR: sin el `^` la expresion lo encontraba en el medio y
// "Bajar" bajaba el stock de otra serie. Planilla y Telegram de mentira; todo inventado. Correr desde bot-node:  node tests/correr.js sf-botnode-venta-operacion-ancla
const { sim, assert, cache, persona, acc, stockDe, como, conConsola } = require('./ayudas');
const { refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { processUpdate } = require('../lib/handlers');
const { ventasRetenidas, olvidarRetenidas } = require('../lib/venta-retenidas');
const { atenderRevision } = require('../lib/venta-operacion');

const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const MARCA = 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)';
const RENGLON = { fecha: T, nombre: 'Ana', descripcion: MARCA, precio: '15000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '' };
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}

sim.correr([
  ['un "vver_" cuya serie TIENE la forma de un "vdec_b_<huella>_A01" mira la serie entera: no decide nada ni baja el stock de A01', async () => {
    const ad = persona('administrador'), A = como(ad);
    await sim.planilla({ USUARIOS: [ad], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [RENGLON], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [] });
    await reinicio();
    await A.toca('vver_A01');
    const bajar = A.botones().find(x => x.startsWith('vdec_b_'));
    assert.match(bajar, /^vdec_b_[0-9a-f]{10}_A01/, `el boton de Bajar de verdad: ${A.botones()}`);
    // la serie de la planilla "ZZ" + el boton real de Bajar: la unica forma de que baje el stock es leerlo "en el medio"
    const r = await atenderRevision(`vver_ZZ${bajar}`, ad.nombre);
    assert.strictEqual(r.serie, `ZZ${bajar}`, 'la serie es TODO lo que sigue a "vver_" (no se saca la parte con forma de decision)');
    assert.strictEqual(stockDe('A01'), 5, 'el stock de A01 no se toco');
    assert.strictEqual(ventasRetenidas('A01').length, 1, 'la venta de A01 sigue retenida (nadie decidio nada)');
    // y el boton de verdad, sin nada delante, SI decide (lo que el `^` no impide)
    await A.toca(bajar);
    assert.strictEqual(stockDe('A01'), 4, 'el boton real baja el stock');
  }],
]);
