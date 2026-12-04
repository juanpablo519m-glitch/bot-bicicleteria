'use strict';
// lib/venta-retenidas.js, TURBO 2 (04/12/2026): la venta "a verificar" que RETIENE su producto. Stryker lo midio en 92,7 % (29 vivos); estas pruebas atrapan 23 que cambian lo que el bot hace:
//  - la misma venta retenida otra vez se reemplaza y NO pierde el id de su operacion (rearmada de un renglon sin la columna id_operacion, o al reves); dos ventas de la misma hora pero
//    de OTRA cantidad son dos; una con id y otra sin id, de la misma hora y cantidad, son la misma;
//  - soltar una venta de un producto que no retiene nada no rompe;
//  - lo que el arranque retiene para una operacion abierta conserva su "pisada";
//  - al rearmar desde la planilla, el renglon de una operacion que un admin YA resolvio (mismo id, o sin id: la misma hora Y la misma serie) no se retiene, y el de otra hora u otra serie si;
//  - si una hoja no se puede leer, el registro lo dice con su nombre (rearmar y buscar el renglon);
//  - el renglon de la venta se busca PRIMERO en su hoja (con el mismo renglon en las dos hojas);
//  - "Bajar" deja en la marca el nombre del admin sin ";", "(" ni ")" y sin espacios de las puntas; si Google no escribio, lo que la venta sabe de su renglon NO cambia.
// Los 6 vivos que quedan son EQUIVALENTES (cada uno, explicado):
//  - L29 `desc ?? ''` -> `?? "Stryker was here!"`: solo se llega ahi con una descripcion sin marca (o ninguna), y una descripcion sin marca no se reescribe nunca (la marca es lo que la hace una venta a verificar).
//  - L30 `.toLowerCase()` -> `.toUpperCase()`: la clave solo se compara con otra clave hecha igual.
//  - L85 `if (lista.length)` -> `true`: deja una lista vacia en lugar de borrar la clave; ventasRetenidas / ventaRetenida / soltarVenta dan lo mismo con una lista vacia que sin clave.
//  - L94 `verificadas = []` -> `["Stryker was here"]`: un texto no tiene `id` ni `ts`: ni op === o.id ni mismaHora(fecha, undefined) dan verdadero.
//  - L171 `(b === v.hoja)` -> `false` en el comparador de `sort`: con DOS hojas, V8 llama al comparador como (la segunda, la primera) y `0 - (a === hoja)` ordena igual que `(b === hoja) - (a === hoja)`:
//    las dos hojas quedan en el mismo orden (los otros cinco cambios del comparador SI se atrapan con el caso de las dos hojas).
//  - L195 `.catch(() => null)` -> `() => undefined`: `filas ? ... : null` los trata igual.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js turbo2-venta-retenidas
const { sim, assert, axios, persona, acc, conAxios, conConsola } = require('./ayudas');
const R = require('../lib/venta-retenidas');

const F = '20-11-2026 10:00:00', F2 = '20-11-2026 11:30:00';
const marca = (serie, cantidad = 1, antes = 5, queda = 4) => `Bell Casco Sport (⚠️ verificar stock: ${serie}, ${cantidad} de ${antes} a ${queda})`;
const renglon = (serie, o = {}) => ({ fecha: F, nombre: 'Ana', descripcion: marca(serie), precio: '15000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '', ...o });
const base = (ACC = [], BIC = []) => sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01' })], VENTAS_ACCESORIOS: ACC, VENTAS_BICICLETAS: BIC });
const venta = (o = {}) => ({ fecha: F, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS', ...o });
/** Hace fallar (Google no contesta) las escrituras a esa hoja; el resto va al simulador. */
const fallanLosPut = (hoja) => { const put = axios.put; return { put: (url, b, ...r) => (decodeURIComponent(url).includes(`/values/${hoja}!`) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };

sim.correr([
  ['la MISMA venta retenida otra vez se reemplaza y no pierde el id de su operacion (con o sin id en cualquiera de las dos)', () => {
    R.olvidarRetenidas();
    R.retenerVenta('A01', venta());
    R.retenerVenta('A01', venta({ op: 'OP-1' }));
    assert.deepStrictEqual(R.ventasRetenidas('A01').map((v) => v.op), ['OP-1'], 'una sola: la sin id y la con id de la misma hora y cantidad son la misma venta');
    R.retenerVenta('A01', venta());   // (rearmada de un renglon sin la columna: no le borra el id)
    assert.deepStrictEqual(R.ventasRetenidas('A01').map((v) => v.op), ['OP-1'], 'sigue con su id');
    R.retenerVenta('A01', venta({ op: 'OP-2', fecha: F2 }));
    R.retenerVenta('A01', venta({ fecha: F2 }));
    assert.deepStrictEqual(R.ventasRetenidas('A01').map((v) => v.op), ['OP-1', 'OP-2']);
    R.olvidarRetenidas();
  }],

  ['dos ventas de la misma hora pero de OTRA cantidad (sin id) son dos; de la misma cantidad, una', () => {
    R.olvidarRetenidas();
    R.retenerVenta('A01', venta({ cantidad: 1 }));
    R.retenerVenta('A01', venta({ cantidad: 2 }));
    assert.deepStrictEqual(R.ventasRetenidas('A01').map((v) => v.cantidad), [1, 2]);
    R.retenerVenta('A01', venta({ cantidad: 2 }));
    assert.strictEqual(R.ventasRetenidas('A01').length, 2);
    R.olvidarRetenidas();
  }],

  ['soltar una venta de un producto que no retiene nada no rompe; soltar la ultima lo deja libre', () => {
    R.olvidarRetenidas();
    assert.doesNotThrow(() => R.soltarVenta('NO-HAY', {}));
    const v = venta({ op: 'OP-1' });
    R.retenerVenta('A01', v);
    R.soltarVenta('A01', R.ventaRetenida('A01'));
    assert.deepStrictEqual(R.ventasRetenidas('A01'), []);
  }],

  ['lo que el arranque retiene para una operacion abierta lleva su "pisada" (y sin pisada, no la lleva)', () => {
    R.olvidarRetenidas();
    const stock = (serie, extra) => ({ serie, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS', ...extra });
    R.retenerDeOperaciones([{ id: 'OP-9', ts: F, quien: 'Rafa', stock: stock('A02', { pisada: true }) }, { id: 'OP-8', ts: F, quien: 'Rafa', stock: stock('A03') }], () => F);
    assert.strictEqual(R.ventaRetenida('A02').pisada, true);
    assert.strictEqual(R.ventaRetenida('A02').abierta, true);
    assert.ok(!('pisada' in R.ventaRetenida('A03')), 'sin pisada, sin esa clave');
    R.olvidarRetenidas();
  }],

  ['rearmar desde la planilla: el renglon de una operacion que un admin ya resolvio no se retiene (por id, o por la hora Y la serie); el de otra hora u otra serie, si', async () => {
    await base([renglon('A01'), renglon('A02'), renglon('A01', { fecha: F2 })]);
    R.olvidarRetenidas();
    const sinLeer = await R.rearmarRetenidas([{ id: 'OP-V', ts: F, stock: { serie: ' a01 ' } }]);
    assert.deepStrictEqual(sinLeer, []);
    assert.deepStrictEqual(['A01', 'A02'].map((s) => R.ventasRetenidas(s).map((v) => v.fecha)), [[F2], [F]], 'A01 de las 10:00 esta resuelta; A02 (otra serie) y A01 de las 11:30 (otra hora) siguen retenidas');
    // sin verificadas, todas
    R.olvidarRetenidas();
    await R.rearmarRetenidas();
    assert.deepStrictEqual(['A01', 'A02'].map((s) => R.ventasRetenidas(s).length), [2, 1]);
    R.olvidarRetenidas();
  }],

  ['rearmar con un renglon CON id: lo resuelve el id de la operacion (no la hora)', async () => {
    await base([]);
    sim.hojas.VENTAS_ACCESORIOS[0][7] = 'id_operacion';
    sim.hojas.VENTAS_ACCESORIOS.push([F, 'Ana', marca('A01'), '15000', 'Efectivo', 'Rafa', '', 'OP-V'], [F, 'Ana', marca('A01'), '15000', 'Efectivo', 'Rafa', '', 'OP-OTRA']);
    await require('../lib/sheets').refreshCache();
    R.olvidarRetenidas();
    await R.rearmarRetenidas([{ id: 'OP-V', ts: F, stock: { serie: 'A01' } }]);
    assert.deepStrictEqual(R.ventasRetenidas('A01').map((v) => v.op), ['OP-OTRA'], 'la misma hora y serie pero con otro id: es otra venta');
    R.olvidarRetenidas();
  }],

  ['si una hoja no se puede leer, el registro lo dice con su nombre (al rearmar y al buscar el renglon)', async () => {
    await base([renglon('A01')]);
    R.olvidarRetenidas();
    sim.fallarLectura.add('VENTAS_ACCESORIOS');
    let sinLeer;
    const al = await conConsola(async () => { sinLeer = await R.rearmarRetenidas(); });
    assert.deepStrictEqual(sinLeer, ['VENTAS_ACCESORIOS']);
    assert.ok(al.error.some((t) => t.startsWith('[retenidas] no pude leer VENTAS_ACCESORIOS: simulador: fallo la lectura de VENTAS_ACCESORIOS')), al.error.join(' | '));
    sim.fallarLectura.add('VENTAS_ACCESORIOS');
    let ren;
    const aca = await conConsola(async () => { ren = await R.renglonDe('A01', venta()); });
    assert.strictEqual(ren, undefined);
    assert.ok(aca.error.some((t) => t.startsWith('[retenidas] no pude leer VENTAS_ACCESORIOS: ')), aca.error.join(' | '));
  }],

  ['el renglon de la venta se busca PRIMERO en su hoja (el mismo renglon en las dos hojas)', async () => {
    await base([renglon('A01')], [renglon('A01')]);
    assert.strictEqual((await R.renglonDe('A01', venta({ hoja: 'VENTAS_ACCESORIOS' }))).hoja, 'VENTAS_ACCESORIOS');
    assert.strictEqual((await R.renglonDe('A01', venta({ hoja: 'VENTAS_BICICLETAS' }))).hoja, 'VENTAS_BICICLETAS');
    assert.strictEqual((await R.renglonDe('A01', venta({ hoja: undefined }))).hoja, 'VENTAS_ACCESORIOS', 'sin hoja, el orden de siempre');
  }],

  ['"Bajar" anota el nombre del admin sin ";", "(" ni ")" y sin espacios de las puntas', async () => {
    await base([renglon('A01')]);
    const ren = await R.renglonDe('A01', venta());
    assert.strictEqual(await R.anotarPedido(ren, '  Ana (Rafa); jefe ', 5), true);
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS')[0].descripcion, 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4; bajar pedido por Ana Rafa jefe: STOCK decía 5)');
    assert.deepStrictEqual(R.leerMarca(ren.fila.descripcion).pedido, { por: 'Ana Rafa jefe', n: 5 }, 'y lo que la venta sabe de su renglon es lo que quedo');
  }],

  ['"Bajar" cuando Google no escribio: lo que la venta sabe de su renglon NO cambia', async () => {
    await base([renglon('A01')]);
    const ren = await R.renglonDe('A01', venta());
    const antes = ren.fila.descripcion;
    const r = await conConsola(() => conAxios(fallanLosPut('VENTAS_ACCESORIOS'), async () => { assert.strictEqual(await R.anotarPedido(ren, 'Ana', 5), false); }));
    assert.ok(r.error.length > 0);
    assert.strictEqual(ren.fila.descripcion, antes);
    assert.strictEqual(ren.filas[0].descripcion, antes);
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS')[0].descripcion, antes, 'la planilla tampoco');
  }],
]);
