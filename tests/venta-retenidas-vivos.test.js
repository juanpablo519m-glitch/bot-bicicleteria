'use strict';
// lib/venta-retenidas.js, lo que dejaba escapar la mutacion (Stryker, 22/12/2026): el id de la operacion escrito con espacios en la planilla, el renglon de la venta que se busca primero en su
// hoja (y cada hoja se lee una sola vez) y la fila que ya trae su numero (no se vuelve a leer la planilla). Planilla de mentira; todo inventado.
// Correr desde bot-node:  node tests/correr.js venta-retenidas-vivos
const { sim, assert, persona, acc, conConsola } = require('./ayudas');
const R = require('../lib/venta-retenidas');

const F = '20-11-2026 10:00:00';
const marca = (serie, cantidad = 1, antes = 5, queda = 4) => `Bell Casco Sport (⚠️ verificar stock: ${serie}, ${cantidad} de ${antes} a ${queda})`;
const renglon = (serie, o = {}) => ({ fecha: F, nombre: 'Ana', descripcion: marca(serie), precio: '15000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '', ...o });
const base = (ACC = [], BIC = []) => sim.planilla({ USUARIOS: [persona('administrador')], STOCK: [acc({ numero_serie: 'A01' })], VENTAS_ACCESORIOS: ACC, VENTAS_BICICLETAS: BIC });
const venta = (o = {}) => ({ fecha: F, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS', ...o });
/** Cuantas veces se leyo esa hoja de la planilla. */
const lecturasTotal = () => sim.llamadas.filter(l => l.metodo === 'get').length;
const lecturas = hoja => sim.llamadas.filter(l => l.metodo === 'get' && decodeURIComponent(l.url).includes(`/values/${hoja}!`)).length;

sim.correr([
  ['el id de la operacion escrito con espacios en la planilla se guarda sin ellos al rearmar las ventas retenidas', async () => {
    await base([]);
    sim.hojas.VENTAS_ACCESORIOS[0][7] = 'id_operacion';
    sim.hojas.VENTAS_ACCESORIOS.push([F, 'Ana', marca('A01'), '15000', 'Efectivo', 'Rafa', '', '  OP-7 ']);
    await require('../lib/sheets').refreshCache();
    R.olvidarRetenidas();
    await R.rearmarRetenidas();
    assert.deepStrictEqual(R.ventasRetenidas('A01').map(v => v.op), ['OP-7']);
    R.olvidarRetenidas();
  }],
  ['el renglon de la venta se busca primero en SU hoja: con el mismo renglon en las dos, devuelve el de la suya, sea cual sea', async () => {
    await base([renglon('A01')], [renglon('A01')]);
    for (const hoja of ['VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS']) {
      const ren = await R.renglonDe('A01', venta({ hoja }));
      assert.strictEqual(ren.hoja, hoja, hoja);
    }
  }],
  ['si la venta no dice una hoja de las conocidas se busca en las dos, en su orden, y cada hoja se lee una sola vez', async () => {
    await base([], [renglon('A01')]);
    for (const hoja of [undefined, 'OTRA', 'VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS']) {
      const antesAcc = lecturas('VENTAS_ACCESORIOS'), antesBic = lecturas('VENTAS_BICICLETAS'), antesTodas = lecturasTotal();
      const ren = await R.renglonDe('A01', venta({ hoja }));
      assert.strictEqual(lecturasTotal() - antesTodas, hoja === 'VENTAS_BICICLETAS' ? 1 : 2, `solo se leen las hojas conocidas, hoja ${hoja}`);
      assert.strictEqual(ren.hoja, 'VENTAS_BICICLETAS', String(hoja));
      assert.strictEqual(lecturas('VENTAS_ACCESORIOS') - antesAcc, hoja === 'VENTAS_BICICLETAS' ? 0 : 1, `accesorios, hoja ${hoja}`);
      assert.strictEqual(lecturas('VENTAS_BICICLETAS') - antesBic, 1, `bicicletas, hoja ${hoja}`);
    }
    await base([], []);
    for (const hoja of ['VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS']) {
      const antesAcc = lecturas('VENTAS_ACCESORIOS'), antesBic = lecturas('VENTAS_BICICLETAS');
      assert.strictEqual(await R.renglonDe('A01', venta({ hoja })), null, 'ni en una ni en otra');
      assert.deepStrictEqual([lecturas('VENTAS_ACCESORIOS') - antesAcc, lecturas('VENTAS_BICICLETAS') - antesBic], [1, 1], `cada hoja una vez, hoja ${hoja}`);
    }
  }],
  ['una fila que ya trae su numero de renglon no se busca de nuevo en la planilla: se verifica aunque Google no conteste; sin numero, si hay que leer', async () => {
    await base([renglon('A01', { descripcion: 'Bell Casco Sport' })]);
    const esEsta = f => f.descripcion === 'Bell Casco Sport';
    sim.fallarLectura.add('VENTAS_ACCESORIOS');
    try {
      await conConsola(async () => {
        assert.strictEqual(await R.verificarRenglon('VENTAS_ACCESORIOS', renglon('A01', { descripcion: 'Bell Casco Sport', _rowNum: 2 }), esEsta, 'bajo'), true, 'con su numero');
        assert.strictEqual(await R.verificarRenglon('VENTAS_ACCESORIOS', renglon('A01', { descripcion: 'Bell Casco Sport' }), esEsta, 'bajo'), false, 'sin numero hay que leer, y Google no contesta');
      });
    } finally { sim.fallarLectura.delete('VENTAS_ACCESORIOS'); }
  }],
]);
