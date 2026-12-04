'use strict';
// Pruebas de lib/dueno.js (UNA SOLA MANO: el dueno y el latido de cada operacion anotada), 04/12/2026, "turbo1": llevar la pieza a 95 % o mas de Stryker.
// Lo que faltaba medir: el id del proceso, los tiempos (20 s de latido, 60 s de vencimiento y el borde justo), que el latido y el soltar toquen SOLO las
// operaciones abiertas de ESTE proceso (no las de otro proceso, ni las sin dueno, ni una sesion sin operacion, ni una sesion ya cerrada) y que el latido NO
// espere a Google (se manda en segundo plano cada 20 s: esperarlo trabaria el intervalo). Planilla y Telegram de mentira (tests/simulador.js); todo inventado.
// Correr desde bot-node:  node tests/correr.js turbo1-dueno
const { sim, assert, persona, acc, sesion, como, conConsola } = require('./ayudas');
const { PROCESO, LATIDO_MS, VENCE_MS, firmar, ajenaViva, latirMisOperaciones, soltarLasMias } = require('../lib/dueno');

const T = '20-11-2026 10:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const opDe = (id, extra = {}) => ({ id, estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 0, desde: T, fase: 'reintentar', ts: T, dueno: '', ...extra });
const base = (usuarios, SESIONES) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES });
/** La fila de SESIONES de la planilla (no del cache) de ese usuario: { estado, op }. */
const enPlanilla = u => { const f = sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u.telegram_id)); return { estado: f.estado, op: JSON.parse(f.datos || '{}').op }; };
/** Corre fn con Date.now() clavado en `ahora` (y lo deja como estaba). */
async function conReloj(ahora, fn) {
  const real = Date.now;
  Date.now = () => ahora;
  try { return await fn(); } finally { Date.now = real; }
}
/** Cuatro gentes con una sesion cada una + una mas con la operacion de ESTE proceso pero ya cerrada (estado vacio). */
async function sesionesMezcladas() {
  const mia = persona('operador'), otro = persona('operador'), sin = persona('operador'), vacia = persona('operador'), cerrada = persona('operador'), segunda = persona('operador');
  await base([mia, otro, sin, vacia, cerrada, segunda], [
    sesion(mia, 'VRAP_CONF', { ...VR, op: opDe('OP-mia000000001', { dueno: PROCESO, latido: 1 }) }),
    sesion(otro, 'VRAP_CONF', { ...VR, op: opDe('OP-otro00000001', { dueno: 'P-otro', latido: 1 }) }),
    sesion(sin, 'VRAP_CONF', { ...VR, op: opDe('OP-sin000000001', { dueno: '', latido: 1 }) }),
    sesion(vacia, 'VRAP_CONF', { ...VR }),
    sesion(cerrada, '', { ...VR, op: opDe('OP-cerrada00001', { dueno: PROCESO, latido: 1 }) }),
    sesion(segunda, 'VRAP_CONF', { ...VR, op: opDe('OP-mia000000002', { dueno: PROCESO, latido: 1 }) }),
  ]);
  return { mia, otro, sin, vacia, cerrada, segunda };
}

sim.correr([
  ['el proceso tiene su id al azar (P- y 8 cifras en hexadecimal), el latido es cada 20 s y vence a los 60 s', () => {
    assert.match(PROCESO, /^P-[0-9a-f]{8}$/);
    assert.strictEqual(LATIDO_MS, 20000);
    assert.strictEqual(VENCE_MS, 60000);
    assert.ok(LATIDO_MS * 2 < VENCE_MS, 'un latido perdido no alcanza para dar por muerto al proceso');
  }],

  ['firmar: la operacion queda con SU dueno y el latido de ahora, sin perder lo que ya tenia', async () => {
    const f = await conReloj(1_700_000_000_000, () => firmar({ id: 'OP-x', que: 'algo', dueno: 'P-otro', latido: 5 }));
    assert.deepStrictEqual(f, { id: 'OP-x', que: 'algo', dueno: PROCESO, latido: 1_700_000_000_000 });
  }],

  ['ajenaViva: es de OTRO proceso con el latido de hace menos de 60 s; justo a los 60 s ya no, y la propia, la sin dueno o la sin latido nunca', async () => {
    const AHORA = 1_700_000_000_000;
    await conReloj(AHORA, () => {
      assert.strictEqual(ajenaViva({ dueno: 'P-otro', latido: AHORA }), true);
      assert.strictEqual(ajenaViva({ dueno: 'P-otro', latido: AHORA - (VENCE_MS - 1) }), true, 'a 59,999 s: viva');
      assert.strictEqual(ajenaViva({ dueno: 'P-otro', latido: AHORA - VENCE_MS }), false, 'justo a los 60 s: vencida');
      assert.strictEqual(ajenaViva({ dueno: 'P-otro', latido: AHORA - VENCE_MS - 1 }), false);
      assert.strictEqual(ajenaViva({ dueno: 'P-otro', latido: String(AHORA) }), true, 'el latido que vuelve de la planilla como texto tambien cuenta');
      assert.strictEqual(ajenaViva({ dueno: PROCESO, latido: AHORA }), false, 'la de este proceso no es ajena');
      assert.strictEqual(ajenaViva({ dueno: '', latido: AHORA }), false, 'sin dueno: es de quien la tome');
      assert.strictEqual(ajenaViva({ latido: AHORA }), false);
      assert.strictEqual(ajenaViva({ dueno: 'P-otro' }), false, 'sin latido no se puede creer que este viva');
    });
  }],

  ['latirMisOperaciones: renueva el latido de las operaciones abiertas de ESTE proceso (y deja lo demas como estaba); no toca las de otro proceso, las sin dueno, las sesiones sin operacion ni las ya cerradas', async () => {
    const g = await sesionesMezcladas();
    const antes = Date.now();
    await latirMisOperaciones();
    await sim.esperarRed();
    for (const u of [g.mia, g.segunda]) {
      const { estado, op } = enPlanilla(u);
      assert.strictEqual(estado, 'VRAP_CONF', 'sigue abierta');
      assert.strictEqual(op.dueno, PROCESO);
      assert.ok(op.latido >= antes && op.latido <= Date.now(), `latio de verdad: ${op.latido}`);
      assert.strictEqual(op.que, 'la venta rápida', 'el resto de la operacion queda');
    }
    assert.deepStrictEqual(enPlanilla(g.otro).op, opDe('OP-otro00000001', { dueno: 'P-otro', latido: 1 }), 'la de otro proceso, intacta');
    assert.deepStrictEqual(enPlanilla(g.sin).op, opDe('OP-sin000000001', { dueno: '', latido: 1 }), 'la sin dueno, intacta');
    assert.strictEqual(enPlanilla(g.vacia).op, undefined, 'una sesion sin operacion no se inventa una');
    assert.deepStrictEqual([enPlanilla(g.cerrada).estado, enPlanilla(g.cerrada).op.latido], ['', 1], 'la sesion cerrada no se reabre ni late');
  }],

  ['latirMisOperaciones NO espera a Google (corre cada 20 s en segundo plano): vuelve enseguida aunque la planilla tarde, y la planilla se asienta despues', async () => {
    const g = await sesionesMezcladas();
    sim.demora.escritura = 250;
    try {
      const ini = Date.now();
      await latirMisOperaciones();
      const tardo = Date.now() - ini;
      assert.ok(tardo < 300,`no espero a la planilla (tardo ${tardo} ms con la escritura a 250 ms; dos operaciones esperando serian 500)`);
      assert.strictEqual(enPlanilla(g.mia).op.latido, 1, 'la planilla todavia no se entero');
      await sim.esperarRed();
      assert.ok(enPlanilla(g.mia).op.latido > 1 && enPlanilla(g.segunda).op.latido > 1, 'pero termino de escribirse');
    } finally { sim.demora.escritura = 5; }
  }],

  ['soltarLasMias: les saca el dueno a las de este proceso (esperando a Google) y deja igual a las de otro, las sin dueno, las sin operacion y las cerradas', async () => {
    const g = await sesionesMezcladas();
    sim.demora.escritura = 60;
    try {
      await soltarLasMias();   // (sin esperarRed: tiene que esperar a Google por su cuenta)
      assert.deepStrictEqual([enPlanilla(g.mia).op.dueno, enPlanilla(g.segunda).op.dueno], ['', ''], 'ya sin dueno cuando vuelve');
    } finally { sim.demora.escritura = 5; }
    await sim.esperarRed();
    assert.strictEqual(enPlanilla(g.mia).estado, 'VRAP_CONF', 'sigue abierta, lista para que el proceso nuevo la retome');
    assert.strictEqual(enPlanilla(g.otro).op.dueno, 'P-otro');
    assert.strictEqual(enPlanilla(g.sin).op.latido, 1);
    assert.strictEqual(enPlanilla(g.vacia).op, undefined);
    assert.deepStrictEqual([enPlanilla(g.cerrada).estado, enPlanilla(g.cerrada).op.dueno], ['', PROCESO], 'la cerrada, como estaba');
    await conConsola(() => soltarLasMias());   // (ya no tiene ninguna: no hace nada)
    assert.ok(como(g.mia));
  }],
]);
