'use strict';
// LAS PREGUNTAS DE LOS FORMULARIOS, DE PUNTA A PUNTA (22/12/2026): los botones que contestan una duda, lo que vence a los 30 minutos, lo que se cierra al hacer otra cosa y
// un Confirmar de otro dia. Con la planilla y el Telegram de mentira. Todo inventado.
const { sim, assert, persona, bici, acc, mov, sesion, stockDe, sesionDe, datosDe, como, elDe, todo } = require('./ayudas');
const { horaDentroDe } = require('../lib/utils');

const admin = () => persona('administrador');
const estado = u => (sesionDe(u) || {}).estado || '';
const armar = (u, mas) => sim.planilla({ STOCK: [bici(), bici({ marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02', talle: 18, color: 'Rojo', precio_max: 900000 }), acc()], USUARIOS: [u, admin()], MOVIMIENTOS_PENDIENTES: [mov(), mov({ id_movimiento: 'MOV-2' })], ...mas });
const venta = async (u, tipo, texto, mas) => { await armar(u, mas); const q = como(u); await q.toca('venta_rapida', tipo); await q.dice(texto); return q; };
const estadoDelMov = id => sim.filas('MOVIMIENTOS_PENDIENTES').find(m => m.id_movimiento === id).estado;
const hace = (u, seg) => { sesionDe(u).ts = horaDentroDe(-seg); };
const DIA = 86400;

sim.correr([
  ['la unidad que no calza se elige con su botón y recién ahí se ofrece confirmar', async () => {
    const u = persona('operador'), q = await venta(u, 'vr_bici', 'Ana, Raleigh Mojave 2.0 talle 19, 300000, efectivo');
    assert.match(q.texto(), /¿Cuál se lleva\?/);
    assert.ok(!q.botones().includes('vr_ok'));
    await q.toca(elDe(q, /Raleigh Mojave/));
    assert.match(q.texto(), /Bajo 1 de Raleigh Mojave 2\.0 \(B01\) del stock/);
    await q.toca('vr_ok');
    assert.strictEqual(stockDe('B01'), 0);
  }],
  ['"es otra" vende sin bajar stock, y la vista lo dice', async () => {
    const u = persona('operador'), q = await venta(u, 'vr_bici', 'Ana, Raleigh Mojave 2.0 talle 19, 300000, efectivo');
    await q.toca(elDe(q, /Es otra/));
    assert.match(q.texto(), /No bajo el stock/);
    await q.toca('vr_ok');
    assert.strictEqual(stockDe('B01'), 1);
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 1);
  }],
  ['tres dudas seguidas: el monto, la forma de pago y la unidad; cada botón deja lo ya elegido', async () => {
    const u = persona('operador'), q = await venta(u, 'vr_bici', 'Ana, Raleigh Mojave 2.0 roja, 300000, trueque 280000');
    await q.toca(elDe(q, /280\.000/));
    assert.match(q.texto(), /¿Cómo pagó\?/);
    await q.toca(elDe(q, /Transferencia/));
    assert.match(q.texto(), /¿Cuál se lleva\?/);
    await q.toca(elDe(q, /Raleigh/));
    assert.deepStrictEqual([datosDe(u).precio, datosDe(u).forma_pago, datosDe(u).serie].map(String), ['280000', 'Transferencia', 'B01']);
  }],
  ['los centavos elegidos no se pierden en la pregunta que sigue', async () => {
    const u = persona('operador'), q = await venta(u, 'vr_bici', 'Ana, Raleigh Mojave 2.0 talle 19, 280000,12, efectivo');
    await q.toca(q.botones().find(b => b.startsWith('monto_junto_')));
    assert.match(q.texto(), /¿Cuál se lleva\?/);
    await q.toca(elDe(q, /Raleigh/));
    assert.strictEqual(String(datosDe(u).precio).replace(',', '.'), '280000.12');
    assert.strictEqual(datosDe(u).forma_pago, 'efectivo');
  }],
  ['el botón de una pregunta que ya no está avisa y no toca nada', async () => {
    const u = persona('operador'), q = await venta(u, 'vr_bici', 'Ana, Raleigh Mojave 2.0 talle 19, 300000, efectivo'), viejo = elDe(q, /Raleigh/);
    await new Promise(r => setTimeout(r, 3));   // (el identificador de cada pregunta es su instante)
    await q.dice('Beto, Raleigh Mojave 2.0 talle 21, 300000, efectivo');
    await q.tocaCrudo(viejo);
    assert.match(q.texto(), /Esa pregunta ya no está/);
    assert.ok(!q.botones().includes('vr_ok'));
  }],
  ['la referencia con una duda se deja como está con su botón', async () => {
    const u = persona('operador');
    await armar(u);
    const q = como(u);
    await q.toca('movimiento', 'mov_exist', 'mov_e');
    await q.dice('casco sport', '2', 'remito de mañana');
    assert.match(q.texto(), /todavía no pasó/);
    await q.toca(elDe(q, /Es así: seguir/));
    assert.strictEqual(estado(u), 'MOV_CONF');
    assert.strictEqual(datosDe(u).referencia, 'remito de mañana');
  }],
  ['con la pantalla de Confirmar abierta: "dale" no confirma y no la pierde; "no" la cierra', async () => {
    const u = persona('operador'), q = await venta(u, 'vr_bici', 'Ana, Raleigh Mojave 2.0, 300000, efectivo');
    await q.dice('dale');
    assert.match(q.texto(), /Todavía no guardé nada/);
    assert.strictEqual(estado(u), 'VR_CONF');
    await q.dice('no');
    assert.strictEqual(q.texto(), '↩️ Listo, lo cerré sin guardar nada.');
    assert.strictEqual(estado(u), '');
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 0);
  }],
  ['lo que escriba con una venta por confirmar no la cambia ni la cierra, y su ✅ escribe la original una sola vez', async () => {
    const ENTRAR = [
      ['VENTAS_BICICLETAS', async (q) => { await q.toca('venta_rapida', 'vr_bici'); await q.dice('Ana, Raleigh Mojave 2.0, 300000, efectivo'); }, f => f.precio, 'Raleigh Mojave 2.0 a Ana por $300000'],
      ['VENTAS_BICICLETAS', async (q) => { await q.toca('vrap_B01'); await q.dice('Ana, efectivo'); }, f => f.precio, 'Raleigh Mojave 2.0 R29 T17 Negro a Ana por $300.000'],
      ['FACTURAS', async (q) => { await q.toca('vender_B01'); await q.dice('Ana, Calle 1, 12345678, B, 300000, efectivo'); }, f => f.precio_venta, 'Raleigh Mojave 2.0 R29 T17 Negro a Ana por $300000'],
    ];
    const TEXTOS = ['son 12000 cada uno', 'pedro, kenda camara 29, 8000, efectivo', 'pedro, 200000, efectivo', 'dejo una seña de 5000', 'vuelto 5000', 'calle 1234', 'son 3', 'hola', 'me equivoqué, son 280000'];
    for (const [hoja, entrar, precio, cual] of ENTRAR) for (const nuevo of [false, true]) {
      const u = persona('operador');
      await armar(u);
      const q = como(u);
      await entrar(q);
      const pantalla = q.crudos(), antes = sesionDe(u).estado + JSON.stringify(datosDe(u));
      for (const t of TEXTOS) {
        await q.dice(t);
        assert.strictEqual(q.texto(), `No tomé lo que escribiste. Sigue sin confirmar la venta de ${cual}: tocá ✅ Confirmar, o ❌ Cancelar y cargala de nuevo.`, t);
        assert.deepStrictEqual(q.crudos(), pantalla, t);   // (los mismos botones, con su marca)
        assert.strictEqual(estado(u) + JSON.stringify(datosDe(u)), antes, t);
      }
      assert.strictEqual(stockDe('B01'), 1);
      const [ok] = nuevo ? q.crudos() : pantalla;
      await Promise.all([q.tocaCrudo(ok), q.tocaCrudo(ok)]);
      await q.tocaCrudo(ok);
      assert.strictEqual(stockDe('B01'), 0, hoja);
      assert.deepStrictEqual(sim.filas(hoja).map(f => [Number(precio(f)), f.cliente || f.nombre_cliente || f.nombre]), [[300000, 'Ana']], hoja);
    }
  }],
  ['"cerrala", "cerrar", "borrala" y "anular la venta" cierran la venta por confirmar y lo dicen, en las tres', async () => {
    const ENTRAR = [['venta_rapida', 'vr_bici', 'Ana, Raleigh Mojave 2.0, 300000, efectivo'], ['vrap_B01', 'Ana, efectivo'], ['vender_B01', 'Ana, Calle 1, 12345678, B, 300000, efectivo']];
    for (const entrar of ENTRAR) for (const t of ['cerrala', 'cerrar', 'borrala', 'anular la venta']) {
      const u = persona('operador');
      await armar(u);
      const q = como(u);
      await q.toca(...entrar.slice(0, -1));
      await q.dice(entrar[entrar.length - 1]);
      const [ok] = q.crudos();
      await q.dice(t);
      assert.deepStrictEqual([q.texto(), estado(u)], ['↩️ Listo, lo cerré sin guardar nada.', ''], `${entrar[0]} ${t}`);
      await q.tocaCrudo(ok);
      assert.deepStrictEqual([stockDe('B01'), sim.filas('VENTAS_BICICLETAS').length, sim.filas('FACTURAS').length], [1, 0, 0], `${entrar[0]} ${t}`);
    }
  }],
  ['"15000 cada uno" sin decir cuántos: con el botón baja y cobra lo que tocó', async () => {
    for (const [boton, quedan, precio] of [[/^3 unidades/, 3, 45000], [/^1 \(/, 1, 15000]]) {
      const u = persona('operador'), q = await venta(u, 'vr_acc', 'Ana, Bell Casco Sport (3), 15000 cada uno, efectivo'), habia = stockDe('A01');
      assert.match(q.texto(), /¿Cuántas son\?/);
      await q.toca(elDe(q, boton));
      if (!q.botones().includes('vr_ok')) await q.toca(elDe(q, /A01/));
      await q.toca('vr_ok');
      assert.strictEqual(habia - stockDe('A01'), quedan);
      assert.deepStrictEqual(sim.filas('VENTAS_ACCESORIOS').map(f => Number(f.precio)), [precio]);
    }
  }],
  ['sin nada abierto, "no", "cancelar" y "me equivoque" no cierran nada: no se entienden', async () => {
    for (const t of ['no', 'cancelar', 'me equivoque']) {
      const u = persona('operador');
      await armar(u);
      const q = como(u);
      await q.dice(t);
      assert.match(q.texto(), /^No entendí ese mensaje/, t);
    }
  }],
  ['"✅ Es así: seguir" sigue con lo escrito', async () => {
    const u = admin();
    await armar(u);
    const q = como(u);
    await q.toca('adm_user');
    await q.dice('555, Ana Luego, operador');
    await q.toca(elDe(q, /Es así: seguir/));
    await q.toca('useralta_ok');
    assert.strictEqual(sim.filas('USUARIOS')[2].nombre, 'Ana Luego');
  }],
  ['un rechazo: el motivo se muestra y se rechaza con su botón; con dos motivos vale el último', async () => {
    const u = admin();
    await armar(u);
    const q = como(u);
    await q.toca('rej_MOV-1');
    await q.dice('vino rota');
    const [primero] = q.crudos();
    assert.strictEqual(estadoDelMov('MOV-1'), 'pendiente');
    await q.dice('la cantidad está mal');
    assert.match(q.texto(), /por: «la cantidad está mal»\?$/);
    await q.tocaCrudo(primero);                       // (el boton del primer motivo no rechaza)
    assert.match(q.texto(), /es de otra carga/);
    assert.strictEqual(estadoDelMov('MOV-1'), 'pendiente');
    await q.toca('rejok');
    const fila = sim.filas('MOVIMIENTOS_PENDIENTES')[0];
    assert.deepStrictEqual([fila.estado, fila.motivo_rechazo], ['rechazado', 'la cantidad está mal']);
  }],
  ['un rechazo se cierra con "aprobalo", con "↩️ No, volver" y si hace otra cosa', async () => {
    const u = admin();
    await armar(u);
    const q = como(u);
    await q.toca('rej_MOV-1');
    await q.dice('aprobalo');
    assert.match(q.texto(), /^↩️ No rechacé nada: el movimiento sigue pendiente\.$/);
    await q.toca('rej_MOV-1');
    await q.dice('vino rota');
    await q.toca('main_menu');
    assert.strictEqual(estado(u), '');
    await q.toca('rej_MOV-1', 'pendientes');
    assert.strictEqual(estado(u), '');
    await q.dice('vino rota');
    assert.deepStrictEqual(['MOV-1', 'MOV-2'].map(estadoDelMov), ['pendiente', 'pendiente']);
  }],
  ['el movimiento que ya no está cuando escribe el motivo', async () => {
    const u = admin();
    await armar(u, { SESIONES: [sesion(u, 'WAIT_REJ', { movId: 'MOV-9' })] });
    const q = como(u);
    await q.dice('vino rota');
    assert.strictEqual(q.texto(), 'Movimiento no encontrado.');
    assert.strictEqual(estado(u), '');
  }],
  ['a los 30 minutos un rechazo y un alta vencen: ni el texto ni el botón hacen nada', async () => {
    const u = admin();
    await armar(u);
    const q = como(u);
    await q.toca('rej_MOV-1');
    hace(u, 29 * 60);
    await q.dice('vino rota');
    assert.strictEqual(estado(u), 'WAIT_REJ_CONF');
    hace(u, 32 * 60);
    await q.toca('rejok');
    assert.strictEqual(q.texto(), '⏰ Pasaron más de 30 minutos: no rechacé nada: el movimiento sigue pendiente. Si hace falta, empezá de nuevo desde el menú.');
    assert.deepStrictEqual([estado(u), estadoDelMov('MOV-1')], ['', 'pendiente']);
    await q.toca('adm_user');
    hace(u, 32 * 60);
    await q.dice('555,Beto,operador');
    assert.match(q.texto(), /^⏰ Pasaron más de 30 minutos: no agregué a nadie\./);
    assert.strictEqual(sim.filas('USUARIOS').length, 2);
  }],
  ['un alta mal escrita deja de lado la pantalla de antes; la buena se confirma con su botón', async () => {
    const u = admin();
    await armar(u);
    const q = como(u);
    await q.toca('adm_user');
    await q.dice('555,Beto,administrador');
    const [vieja] = q.crudos();
    await q.dice('555,Beto,jefe');
    await q.tocaCrudo(vieja);
    assert.strictEqual(sim.filas('USUARIOS').length, 2);
    await q.toca('adm_user');
    await q.dice('555,Beto,operador');
    await q.toca('useralta_ok');
    assert.deepStrictEqual(sim.filas('USUARIOS').slice(2).map(f => [String(f.telegram_id), f.nombre, f.rol]), [['555', 'Beto', 'operador']]);
  }],
  ['si otro admin lo agregó mientras tanto, el botón no lo duplica', async () => {
    const u = admin(), otro = admin();
    await armar(u, { USUARIOS: [u, otro] });
    const q = como(u), o = como(otro);
    await q.toca('adm_user');
    await q.dice('555,Beto,operador');
    await o.toca('adm_user');
    await o.dice('555,Beto,aprobador');
    await o.toca('useralta_ok');
    await q.toca('useralta_ok');
    assert.strictEqual(q.texto(), 'Ya existe ID 555.');
    assert.deepStrictEqual(sim.filas('USUARIOS').slice(2).map(f => f.rol), ['aprobador']);
  }],
  ['un Confirmar de otro día no escribe: se muestra de nuevo con la fecha de hoy y se confirma ahí', async () => {
    const u = persona('operador'), q = await venta(u, 'vr_bici', 'Ana, Raleigh Mojave 2.0, 300000, efectivo');
    const [viejo] = q.crudos();
    hace(u, DIA);
    await q.toca('vr_ok');
    const ayer = horaDentroDe(-DIA).slice(0, 10), hoy = horaDentroDe(0).slice(0, 10);
    assert.ok(q.texto().startsWith(`📅 <b>Esto quedó sin confirmar el ${ayer}</b> y no lo guardé: la venta de Raleigh Mojave 2.0 a Ana.`), q.texto());
    assert.ok(q.texto().endsWith(`Si lo confirmás ahora, queda con la fecha de hoy (${hoy}).`));
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 0);
    await q.tocaCrudo(viejo);                         // (el boton de ayer ya no es el de esta pantalla)
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 0);
    await q.toca('vr_ok');
    const [fila] = sim.filas('VENTAS_BICICLETAS');
    assert.ok(String(fila.fecha).startsWith(hoy), fila.fecha);
    assert.strictEqual(stockDe('B01'), 0);
  }],
  ['los demás formularios abiertos se cierran con "cancelar" sin guardar', async () => {
    const u = admin();
    for (const botones of [['vrap_B01'], ['vender_B01'], ['factura'], ['movimiento', 'mov_nuevo'], ['movimiento', 'mov_exist', 'mov_e'], ['transf2', 't2_or_local', 't2_cat_todo'], ['fact_prov', 'fact_prov_texto'], ['adm_user']]) {
      await armar(u);
      const q = como(u);
      await q.toca(...botones);
      assert.notStrictEqual(estado(u), '', botones.join());
      await q.dice('cancelar');
      assert.strictEqual(q.texto(), '↩️ Listo, lo cerré sin guardar nada.', botones.join());
      assert.strictEqual(estado(u), '', botones.join());
    }
    assert.ok(!/✅ <b>/.test(todo(como(u))));
  }],
  ['si el movimiento ya no está cuando toca "Sí, rechazar", lo dice y no rechaza otro', async () => {
    const u = persona('aprobador');
    await armar(u, { SESIONES: [sesion(u, 'WAIT_REJ_CONF', { movId: 'MOV-9', motivo: 'llegó roto' })] });
    const q = como(u);
    await q.toca('rejok');
    assert.match(q.texto(), /Movimiento no encontrado/);
    assert.ok(sim.filas('MOVIMIENTOS_PENDIENTES').every(m => m.estado !== 'rechazado'));
  }],
  ['una operación a medias de antes del botón (el texto la confirmaba) se termina con lo que decía, y una que no se entiende no agrega a nadie', async () => {
    const u = admin(), ts = horaDentroDe(-60);
    const op = (est, texto) => ({ id: 'OP-bbbbbbbbbbb1', estado: est, boton: '', texto, que: 'lo que quedó a medias', clave: '', intentos: 1, desde: ts, fase: 'reintentar', ts, dueno: '', quien: 'Ana' });
    const retoma = async (est, texto, datos = {}) => {
      await armar(u, { USUARIOS: [u, admin()], SESIONES: [sesion(u, est, { ...datos, op: op(est, texto) })] });
      const q = como(u);
      await q.toca('op_terminar');
      return q;
    };
    await retoma('WAIT_REJ', 'llegó roto', { movId: 'MOV-2' });
    assert.strictEqual(estadoDelMov('MOV-2'), 'rechazado');
    assert.strictEqual(estado(u), '');
    await retoma('ADM_USER', '555,Beto,operador');
    assert.deepStrictEqual(sim.filas('USUARIOS').slice(2).map(f => [String(f.telegram_id), f.nombre, f.rol]), [['555', 'Beto', 'operador']]);
    const q = await retoma('ADM_USER', 'agregalo a Beto');
    assert.strictEqual(q.texto(), 'No entendí los datos de ese usuario y no lo agregué. Empezá de nuevo desde ⚙️ Admin.');
    assert.strictEqual(sim.filas('USUARIOS').length, 2);
    assert.ok(!datosDe(u).op);
    assert.strictEqual(estado(u), '');
  }],
]);
