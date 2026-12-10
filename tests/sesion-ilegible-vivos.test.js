'use strict';
// LA SESION ILEGIBLE, LOS VIVOS QUE DEJO STRYKER en los archivos tocados (10/12/2026). Todo inventado.
//  - lib/venta-avisos.js, la pregunta de "Revisar venta": con el stock de ahora IGUAL a lo que se vendio alcanza (no dice "no alcanza para bajar"); con menos, si lo dice.
//  - lib/operacion.js marcasDeOperaciones: la serie del producto y la de la operacion se comparan sin mayusculas ni espacios, y una sesion CERRADA (sin estado) no se marca.
// Correr desde bot-node:  node tests/correr.js sesion-ilegible-vivos
const { sim, assert, persona, sesion, cache } = require('./ayudas');
const V = require('../lib/venta-avisos');
const { marcasDeOperaciones } = require('../lib/operacion');
const { datosDeSesion } = require('../lib/sesiones');

const stock = serie => ({ serie, cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: { numero_serie: serie }, antes: 5, queda: 4, marca: '20-11-2026 10:00:00' });
const pisada = u => datosDeSesion(cache.sesiones.find(s => String(s.telegram_id) === String(u.telegram_id))).op.stock.pisada;

sim.correr([
  ['la pregunta de Revisar venta: con el stock de ahora IGUAL a lo vendido no dice "no alcanza para bajar"; con menos, si', () => {
    const q = actual => ({ r: 'preguntar', v: { cantidad: 2, fecha: '20-11-2026 10:00:00', antes: 5, queda: 3 }, huella: '0123456789', actual, producto: 'Bell Casco', quien: '', opciones: ['b', 'y', 'c'] });
    assert.ok(V.ventaResuelta(q(2), 'A01').texto.includes('STOCK dice AHORA <b>2</b> (lo acabo de leer).\n'));
    assert.ok(!V.ventaResuelta(q(2), 'A01').texto.includes('no alcanza'));
    assert.ok(V.ventaResuelta(q(1), 'A01').texto.includes('STOCK dice AHORA <b>1</b> (lo acabo de leer): no alcanza para bajar 2.'));
  }],

  ['marcasDeOperaciones compara las series sin mayusculas ni espacios (la del producto y la de la operacion) y no marca una sesion cerrada (sin estado)', async () => {
    const a = persona('operador'), b = persona('operador'), c = persona('operador');
    await sim.planilla({ USUARIOS: [a, b, c], SESIONES: [sesion(a, 'VRAP_CONF', { op: { id: 'OP-A', stock: stock(' a01 ') } }), sesion(b, 'VRAP_CONF', { op: { id: 'OP-B', stock: stock('B02') } }), sesion(c, '', { op: { id: 'OP-C', stock: stock('A01') } })] });
    const ok = await marcasDeOperaciones({ numero_serie: ' A01', ultima_actualizacion: '19-11-2026 09:00:00' }, 'OP-OTRA');
    assert.strictEqual(ok, true);
    assert.strictEqual(pisada(a), true, 'la de " a01 " es la misma serie que " A01"');
    assert.strictEqual(pisada(b), undefined, 'la de otro producto no');
    assert.strictEqual(pisada(c), undefined, 'una sesion cerrada (sin estado) no se marca');
  }],
]);
