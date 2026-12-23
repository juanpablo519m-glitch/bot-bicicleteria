'use strict';
// REGLAS DE LA CHARLA QUE NINGUNA PRUEBA MIRABA EN lib/handlers.js (22/12/2026, mutantes que escapaban): la nota de voz que no pide nada, lo que quedo a medias y se
// retoma, lo que vence a los 30 minutos, otro motivo con el rechazo a la vista y un nombre con comas. Con la planilla y el Telegram de mentira. Todo inventado.
const { sim, assert, persona, bici, acc, mov, sesion, stockDe, sesionDe, datosDe, como, todo, conConsola } = require('./ayudas');
const { horaDentroDe } = require('../lib/utils');

const admin = () => persona('administrador');
const estado = u => (sesionDe(u) || {}).estado || '';
const armar = (u, mas) => sim.planilla({ STOCK: [bici(), acc()], USUARIOS: [u, admin()], MOVIMIENTOS_PENDIENTES: [mov(), mov({ id_movimiento: 'MOV-2' })], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [], ...mas });
const estadoDelMov = id => sim.filas('MOVIMIENTOS_PENDIENTES').find(m => m.id_movimiento === id).estado;
const hace = (u, seg) => { sesionDe(u).ts = horaDentroDe(-seg); };
/** Una operacion que quedo anotada sin terminar (se cayo en el medio): se retoma con el primer toque. */
const operacion = (est, boton, texto) => {
  const ts = horaDentroDe(-60);
  return { id: 'OP-cccccccccccc', estado: est, boton, texto, que: 'lo que quedó a medias', clave: '', intentos: 1, desde: ts, fase: 'reintentar', ts, dueno: '', quien: 'Ana' };
};

sim.correr([
  ['una nota de voz que nombra un menú pero no lo pide no abre nada, y ofrece solo el Menú', async () => {
    const u = persona('operador');
    await armar(u);
    const q = como(u);
    sim.telegram.transcripcion = 'no quiero registrar nada';
    await q.manda({ voice: { file_id: 'v1' } });
    assert.match(q.texto(), /no abrí nada/);
    assert.deepStrictEqual(q.crudosConTexto(), [{ text: '🏠 Menú', callback_data: 'main_menu' }]);
    assert.strictEqual(estado(u), '');
  }],
  ['una nota de voz que busca algo, con una venta sin confirmar, muestra lo que hay (no se toma como texto de la venta)', async () => {
    const u = persona('operador');
    await armar(u, { SESIONES: [sesion(u, 'VR_CONF', { tipo: 'accesorio', nombre: 'Ana', descripcion: 'Casco Sport', precio: '15000', forma_pago: 'Efectivo', serie: 'A01', cantidad: 1 })] });
    const q = como(u);
    sim.telegram.transcripcion = 'casco';
    await q.manda({ voice: { file_id: 'v1' } });
    assert.match(todo(q), /Casco Sport/);
    assert.ok(!/No tomé lo que escribiste/.test(todo(q)), todo(q));
  }],
  ['lo que quedó a medias se termina con el primer toque, aunque sea de hace rato y el botón tocado sea de una serie repetida', async () => {
    const u = admin();
    await armar(u, {
      STOCK: [bici({ numero_serie: 'DUP' }), bici({ numero_serie: 'DUP', modelo: 'Talon' })],
      SESIONES: [sesion(u, 'WAIT_REJ_CONF', { movId: 'MOV-2', motivo: 'llegó roto', op: operacion('WAIT_REJ_CONF', 'rejok', '') })],
    });
    hace(u, 3600);
    const q = como(u);
    const consola = await conConsola(() => q.toca('vrap_DUP'));
    assert.strictEqual(estadoDelMov('MOV-2'), 'rechazado', todo(q));
    assert.ok(!/Pasaron más de 30 minutos/.test(todo(q)), todo(q));
    assert.ok(!consola.error.some(x => x.includes('[sesion]')), consola.error.join('\n'));
    assert.strictEqual(estado(u), '');
  }],
  ['con un rechazo viejo abierto, /start y 🏠 Menú llevan al menú sin avisar que venció', async () => {
    for (const hacer of [q => q.dice('/start'), q => q.toca('main_menu')]) {
      const u = admin();
      await armar(u, { SESIONES: [sesion(u, 'WAIT_REJ', { movId: 'MOV-2' })] });
      hace(u, 3600);
      const q = como(u);
      await hacer(q);
      assert.ok(!/Pasaron más de 30 minutos/.test(todo(q)), todo(q));
      assert.strictEqual(estado(u), '');
      assert.strictEqual(estadoDelMov('MOV-2'), 'pendiente');
    }
  }],
  ['con el rechazo a la vista, escribir otro motivo (aunque diga "no") lo cambia y no rechaza', async () => {
    const u = admin();
    await armar(u, { SESIONES: [sesion(u, 'WAIT_REJ_CONF', { movId: 'MOV-2', motivo: 'llegó roto' })] });
    const q = como(u);
    await q.dice('no vino la caja completa');
    assert.strictEqual(datosDe(u).motivo, 'no vino la caja completa', todo(q));
    assert.strictEqual(estado(u), 'WAIT_REJ_CONF');
    assert.strictEqual(estadoDelMov('MOV-2'), 'pendiente');
  }],
  ['un alta vieja a medias que no se entiende se termina sin preguntar nada, sin agregar a nadie, y se empieza de nuevo desde Admin', async () => {
    const u = admin();
    await armar(u, { SESIONES: [sesion(u, 'ADM_USER', { op: operacion('ADM_USER', '', 'cancelar') })] });
    const q = como(u);
    await q.toca('op_terminar');
    assert.strictEqual(q.texto(), 'No entendí los datos de ese usuario y no lo agregué. Empezá de nuevo desde ⚙️ Admin.');
    assert.strictEqual(sim.filas('USUARIOS').length, 2);
    assert.strictEqual(estado(u), '');   // (lo que escriba ahora no es un alta: el mensaje dice "Empezá de nuevo")
    assert.ok(!datosDe(u).op);
    await q.toca('adm_user');
    await q.dice('555,Beto,operador');
    assert.match(q.texto(), /¿Le doy acceso al bot a <b>Beto<\/b>/);
  }],
  ['en los datos de factura, un nombre con comas y números sueltos queda entero en el nombre (no se junta como si fueran pesos)', async () => {
    const u = admin();
    await armar(u, { SESIONES: [sesion(u, 'FACT_DATA', {})] });
    const q = como(u);
    await q.dice('Rodados Sur, 100, 50, Calle Falsa 9, 30-12345678-9, B, Mojave, 150000');
    assert.match(q.texto(), /Cliente: Rodados Sur, 100, 50\nDomicilio: Calle Falsa 9\nDNI\/CUIT: 30-12345678-9\nTipo: B/, todo(q));
  }],
]);
