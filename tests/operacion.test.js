'use strict';
// LA OPERACION (lib/operacion.js), ronda 5 de la auditoria del stock (24/11/2026; sondas Z1 y Z1c del revisor r5, que FALLABAN: el doble toque de Confirmar en un
// producto nuevo creaba DOS productos y dos movimientos). Cada confirmacion que escribe se TOMA antes del primer await: el segundo toque recibe "ya lo estoy
// haciendo" (o "ya fue procesada") y no escribe nada. Sus ids viajan con ella al reintentar. Planilla y Telegram de mentira; todo inventado.
// Correr desde bot-node:  node tests/correr.js operacion
const { sim, assert, axios, cache, processUpdate, persona, acc, sesion, stockDe, sesionDe, datosDe, como, conAxios, conConsola } = require('./ayudas');
const { tomarOperacion, conOperacion, enCurso, finDe, textoExpirada, EXPIRADA } = require('../lib/operacion');
const guardarSesionDe = (u, estado, datos) => require('../lib/sesiones').guardarSesion(u.telegram_id, estado, datos).then(() => sim.esperarRed());

const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const datosNuevo = { id: 'A02', tipo: 'accesorio', marca: 'Zefal', modelo: 'Inflador', precio: 1000, precioMin: 900, precioCosto: 500, codigoProv: '', stMin: '1', rodado: '', talle: '', color: '', cantidad: 3, referencia: 'F1' };
const dosToques = (u, boton) => Promise.all([processUpdate(sim.boton(u.telegram_id, boton)), processUpdate(sim.boton(u.telegram_id, boton))]).then(() => sim.esperarRed());

sim.correr([
  ['tomarOperacion (ronda 7): la toma la deja EN CURSO en el acto (con su op en la sesion del cache); la segunda vez "en-curso" con su que; otra confirmacion "expirada"; el reintento es la misma (sus ids); datos rotos', async () => {
    const op = persona('operador');
    await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'MOV_CONF', { x: 1, tipo: 'entrada', cantidad: 2, numero_serie: 'A01', referencia: 'F1' })] });
    assert.deepStrictEqual(tomarOperacion(op.telegram_id, 'OTRA'), { r: 'expirada' });
    const t = tomarOperacion(op.telegram_id, 'MOV_CONF', 'mov_ok');
    const en = datosDe(op).op;
    assert.deepStrictEqual([t.r, t.datos.x, t.reintento, sesionDe(op).estado, en.fase, en.boton, en.que, en.clave, en.intentos], ['ok', 1, false, 'MOV_CONF', 'en-curso', 'mov_ok', 'el movimiento (entrada de 2 de A01)', 'mov|a01|entrada|2|f1', 1], 'en curso, sin esperar a Google');
    assert.deepStrictEqual(tomarOperacion(op.telegram_id, 'MOV_CONF'), { r: 'en-curso', que: 'el movimiento (entrada de 2 de A01)' });
    assert.deepStrictEqual(enCurso(op.telegram_id), { que: 'el movimiento (entrada de 2 de A01)', hecho: enCurso(op.telegram_id).hecho });
    await t.fijarIds({ movId: () => 'M-1' });
    await t.fijarIds({ movId: () => 'M-2' });
    assert.strictEqual(t.id('movId'), 'M-1', 'un id se arma UNA vez');
    assert.match(t.id('ts'), /^\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}$/, 'la hora siempre');
    assert.strictEqual(await t.anotar(), true);
    assert.strictEqual(sim.filas('SESIONES').map(f => JSON.parse(f.datos).op.movId)[0], 'M-1', 'anotada en la planilla');
    await t.reintentar({ y: 2 });
    assert.deepStrictEqual([sesionDe(op).estado, datosDe(op).op.fase, datosDe(op).op.y, t.fase], ['MOV_CONF', 'reintentar', 2, 'reintentar']);
    t.soltar();
    assert.strictEqual(enCurso(op.telegram_id), null);
    const t2 = tomarOperacion(op.telegram_id, 'MOV_CONF', 'otro_boton');
    await t2.fijarIds({ movId: () => 'otro' });
    assert.deepStrictEqual([t2.reintento, t2.id('movId'), datosDe(op).op.intentos, datosDe(op).op.boton, t2.idOp], [true, 'M-1', 2, 'mov_ok', en.id], 'el reintento es la misma operacion');
    t2.nada();
    await t2.volver();
    assert.deepStrictEqual([sesionDe(op).estado, datosDe(op).op], ['MOV_CONF', undefined], 'nada: la confirmacion como estaba, sin operacion');
    t2.soltar();
    cache.sesiones.find(s => String(s.telegram_id) === String(op.telegram_id)).datos = '{roto';
    const t3 = tomarOperacion(op.telegram_id, 'MOV_CONF');
    assert.deepStrictEqual([t3.r, t3.datos, t3.reintento], ['ok', {}, false]);
    await t3.cerrar();
    t3.soltar();
    assert.deepStrictEqual([sesionDe(op).estado, sesionDe(op).datos], ['', '{}'], 'termino: se borra');
    assert.deepStrictEqual(tomarOperacion('999', 'MOV_CONF'), { r: 'expirada' }, 'sin sesion');
  }],

  ['conOperacion: dice por que no (en curso con su que, expirada -con su texto, o "ya esta hecho" si termino-), la cierra, la deja abierta si se corta, suelta aunque el trabajo falle; sin poder anotarla no hace nada', async () => {
    const op = persona('operador');
    await sim.esperarRed(); await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'X', {})] });
    const dichos = [];
    const avisar = (t, b) => { dichos.push(b ? [t, b] : t); };
    let adentro;
    const corriendo = conOperacion(op.telegram_id, 'X', avisar, () => new Promise(r => { adentro = r; }));
    await conOperacion(op.telegram_id, 'X', avisar, () => assert.fail('no corre'));
    await sim.esperarRed();
    adentro('listo');
    assert.strictEqual(await corriendo, 'listo');
    assert.deepStrictEqual([sesionDe(op).estado, finDe(op.telegram_id).que, finDe(op.telegram_id).conProblema], ['', 'la operación', false], 'termino: cerrada y recordada');
    await conOperacion(op.telegram_id, 'X', avisar, () => assert.fail('no corre'), { expirada: 'otra' });
    await conOperacion(op.telegram_id, 'Y', avisar, () => assert.fail('no corre'), { expirada: 'otra' });
    assert.strictEqual(dichos[2], 'otra', 'lo que termino era OTRA confirmacion (otro estado): su texto, no "ya esta hecho"');
    assert.deepStrictEqual(dichos[0], '⏳ Ya lo estoy haciendo: la operación. Esperá la respuesta (no hace falta tocar de nuevo).');
    assert.match(dichos[1], /^ℹ️ Eso ya está hecho: la operación terminó a las \d{2}:\d{2}:\d{2}\. No lo hago de nuevo\.$/);
    assert.strictEqual(textoExpirada('999'), EXPIRADA);
    // se corta en el medio: queda ABIERTA (pudo quedar algo escrito); sin anotar (la foto), se cierra
    await sim.esperarRed(); await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'X', {})] });
    await assert.rejects(conOperacion(op.telegram_id, 'X', avisar, async () => { throw new Error('se cayo'); }), /se cayo/);
    assert.deepStrictEqual([sesionDe(op).estado, datosDe(op).op.fase, enCurso(op.telegram_id)], ['X', 'reintentar', null]);
    await sim.esperarRed(); await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'X', {})] });
    await assert.rejects(conOperacion(op.telegram_id, 'X', avisar, async () => { throw new Error('se cayo'); }, { anotar: false }), /se cayo/);
    assert.deepStrictEqual([sesionDe(op).estado, sim.filas('SESIONES').some(f => f.datos.includes('"op"'))], ['', false], 'sin anotar no queda nada en la planilla');
    // 'nada' con otro estado
    await sim.esperarRed(); await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'X', { a: 1 })] });
    await conOperacion(op.telegram_id, 'X', avisar, async (o) => { o.nada('Z', { b: 2 }); });
    assert.deepStrictEqual([sesionDe(op).estado, datosDe(op)], ['Z', { b: 2 }]);
    // sin poder anotarla (Google no contesta a SESIONES): no corre el trabajo y lo dice; un REINTENTO sigue abierto como estaba
    await sim.esperarRed(); await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'X', { a: 1 })] });
    const p = axios.put;
    const sinSesiones = { put: (u, b, o) => (enHoja(u, 'SESIONES') ? Promise.reject(rechazo()) : p(u, b, o)) };
    await conConsola(() => conAxios(sinSesiones, () => conOperacion(op.telegram_id, 'X', avisar, () => assert.fail('no corre'))));
    assert.deepStrictEqual([dichos[dichos.length - 1], sesionDe(op).estado, datosDe(op)], ['❌ No pude anotar la operación en la planilla (Google no contestó): no hice nada. Tocá Confirmar de nuevo en un rato.', 'X', { a: 1 }]);
    await sim.esperarRed(); await sim.planilla({ USUARIOS: [op], SESIONES: [sesion(op, 'X', { a: 1, op: { id: 'OP-1', estado: 'X', boton: 'x_ok', que: 'la equis', clave: '', intentos: 1, fase: 'reintentar', ts: '01-01-2026 10:00:00' } })] });
    await conConsola(() => conAxios(sinSesiones, () => conOperacion(op.telegram_id, 'X', avisar, () => assert.fail('no corre'))));
    // (ronda 10: lo que Google no confirmo no esta hecho -el cache es lo que dice la planilla-: este intento no quedo anotado, sigue en 1)
    assert.deepStrictEqual([datosDe(op).op.fase, datosDe(op).op.intentos, datosDe(op).op.que], ['reintentar', 1, 'la equis'], 'el reintento sigue abierto');
  }],

  ['"¿es OTRA?" (ronda 7, sondas R6-3 y R6-7): la que termino DESPUES DE UN PROBLEMA (en un reintento) y se carga de nuevo igual, se pregunta; "Sí, es otra" la hace; pasada media hora, o sin problema, no se pregunta', async () => {
    const op = persona('operador'), O = como(op);
    const mov = { tipo: 'entrada', id_producto: 'A01', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco', cantidad: 2, referencia: 'F1' };
    // sin problema: dos iguales seguidas se cargan las dos (pueden ser dos entradas de verdad)
    await sim.planilla({ USUARIOS: [op], STOCK: [acc()], MOVIMIENTOS_PENDIENTES: [], SESIONES: [sesion(op, 'MOV_CONF', mov)] });
    await O.toca('mov_ok');
    await guardarSesionDe(op, 'MOV_CONF', mov); await O.toca('mov_ok');
    assert.strictEqual(movs().length, 2);
    // la primera termino en un REINTENTO: la igual se pregunta
    await sim.planilla({ USUARIOS: [op], STOCK: [acc()], MOVIMIENTOS_PENDIENTES: [], SESIONES: [sesion(op, 'MOV_CONF', { ...mov, op: { boton: 'mov_ok', movId: 'MOV-9', ts: '01-01-2026 10:00:00', intentos: 1 } })] });
    await O.toca('mov_ok');
    assert.deepStrictEqual(movs().map(m => m.id_movimiento), ['MOV-9']);
    await guardarSesionDe(op, 'MOV_CONF', mov); await O.toca('mov_ok');
    assert.match(O.texto(), /^⚠️ Esto es igual a el movimiento \(entrada de 2 de A01\), que terminé a las \d{2}:\d{2}:\d{2} \(había quedado sin terminar y la terminé después\)\. ¿Es OTRA\?/);
    assert.deepStrictEqual([O.botones(), movs().length, datosDe(op).repetida], [['op_otra', 'main_menu'], 1, { boton: `mov_ok~${datosDe(op).carga}`, texto: '' }]);
    await O.toca('mov_ok');   // el mismo Confirmar de nuevo: pregunta otra vez
    assert.deepStrictEqual([movs().length, O.botones()], [1, ['op_otra', 'main_menu']]);
    await O.toca('op_otra');
    assert.deepStrictEqual([movs().length, sesionDe(op).estado], [2, ''], '"Sí, es otra": se carga');
    await O.toca('op_otra');
    assert.strictEqual(O.texto(), 'Esa pregunta ya no está: confirmá de nuevo.');
    // pasada media hora ya no se pregunta
    await sim.planilla({ USUARIOS: [op], STOCK: [acc()], MOVIMIENTOS_PENDIENTES: [], SESIONES: [sesion(op, 'MOV_CONF', { ...mov, op: { boton: 'mov_ok', movId: 'MOV-9', ts: '01-01-2026 10:00:00', intentos: 1 } })] });
    await O.toca('mov_ok');
    adelanto += 31 * 60000;
    await guardarSesionDe(op, 'MOV_CONF', mov); await O.toca('mov_ok');
    assert.strictEqual(movs().length, 2);
  }],

  ['Z1. producto nuevo con serie AUTOMATICA, Confirmar tocado dos veces a la vez: UN producto y UN movimiento', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador');
    await sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_NUEVO_CONF', { ...datosNuevo, auto: true })] });
    await dosToques(op, 'movnew_ok');
    assert.deepStrictEqual([sim.filas('STOCK').filter(f => f.marca === 'Zefal').map(f => f.numero_serie), movs().length], [['A02'], 1]);
    assert.strictEqual(sim.mensajesA(op.telegram_id).filter(m => /^✅ Producto/.test(m.text)).length, 1);
  }],

  ['Z1c. el REINTENTO de un producto nuevo (con sus ids) tocado dos veces a la vez: una fila A02 y un movimiento, con SU id', async () => {
    pasaUnMinuto();
    const op = persona('operador'), a1 = persona('administrador');
    await sim.planilla({ USUARIOS: [op, a1], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [],
      SESIONES: [sesion(op, 'MOV_NUEVO_CONF', { ...datosNuevo, op: { boton: 'movnew_ok', serie: 'A02', movId: 'MOV-77', ts: '24-11-2026 10:00:00' } })] });
    await dosToques(op, 'movnew_ok');
    assert.deepStrictEqual([sim.filas('STOCK').filter(f => f.numero_serie === 'A02').length, movs().map(m => m.id_movimiento)], [1, ['MOV-77']]);
  }],

  ['el doble toque de una VENTA (y de un movimiento): vende y anota UNA vez; el segundo recibe "ya lo estoy haciendo" o "ya fue procesada"', async () => {
    pasaUnMinuto();
    const op = persona('operador');
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [], MOVIMIENTOS_PENDIENTES: [],
      SESIONES: [sesion(op, 'VRAP_CONF', { numero_serie: 'A01', descripcion: 'Casco', nombre: 'Ana', forma_pago: 'Efectivo', precio: 15000 })] });
    await dosToques(op, 'vrap_ok_A01');
    assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').length], [4, 1]);
    // el segundo toque mientras el primero espera a Google: la sesion ya esta tomada (no entra; si la hubiera leido antes, "ya lo estoy haciendo"): un movimiento
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], SESIONES: [sesion(op, 'MOV_CONF', { tipo: 'entrada', id_producto: 'A01', numero_serie: 'A01', cantidad: 2, referencia: 'F1' })] });
    const O = como(op);
    const lento = axios.put;
    let suelta;
    const frena = new Promise(r => { suelta = r; });
    await conConsola(() => conAxios({ put: async (u, b, o) => { if (enHoja(u, 'MOVIMIENTOS_PENDIENTES')) await frena; return lento(u, b, o); } }, async () => {
      const primero = O.toca('mov_ok');
      await new Promise(r => setTimeout(r, 30));
      await O.toca('mov_ok');
      assert.ok(!/✅/.test(O.texto()));
      suelta();
      await primero;
    }));
    assert.strictEqual(movs().length, 1);
  }],

  ['los datos de factura sueltos: con SU id; si no se confirma se dice y Confirmar de nuevo no la duplica', async () => {
    pasaUnMinuto();
    const jp = persona('administrador'), J = como(jp);
    const conf = () => sim.planilla({ USUARIOS: [jp], FACTURAS: [], SESIONES: [sesion(jp, 'FACT_CONF', { nombre: 'Ana', domicilio: 'Calle', dni_cuit: '1', tipo: 'B', descripcion: 'Casco', precio: 1000 })] });
    await conf();
    const put0 = axios.put;   // (el de verdad del simulador: adentro del cambio, axios.put es el cambio mismo)
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'FACTURAS') ? Promise.reject(rechazo()) : put0(u, b, o)) }, () => J.toca('fact_ok')));
    assert.strictEqual(J.texto(), '❌ No pude guardar los datos de la factura (Google no contestó). Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero).');
    assert.deepStrictEqual([J.botones(), sim.filas('FACTURAS').length], [['op_terminar', 'op_revisar'], 0]);
    const id = datosDe(jp).op.factura;
    await J.toca('fact_ok');
    assert.deepStrictEqual([J.texto(), sim.filas('FACTURAS').map(f => f.id_factura)], ['✅ Datos de factura guardados. Revisá la hoja FACTURAS en Google Sheets.', [id]]);
    // llego pero no se sabe: Confirmar de nuevo la encuentra
    await conf();
    const g = axios.get, p = axios.put;
    let cayo = false;
    await conConsola(() => conAxios({ put: async (u, b, o) => { if (!cayo && enHoja(u, 'FACTURAS')) { cayo = true; await p(u, b, o); throw rechazo(); } return p(u, b, o); }, get: (u, o) => (cayo && enHoja(u, 'FACTURAS') ? Promise.reject(rechazo()) : g(u, o)) }, () => J.toca('fact_ok')));
    assert.match(J.texto(), /^⚠️ No pude confirmar con Google si los datos de la factura quedaron guardados \(ni pude leer la planilla\)/);
    await J.toca('fact_ok');
    assert.deepStrictEqual([J.texto(), sim.filas('FACTURAS').length], ['✅ Datos de factura guardados. Revisá la hoja FACTURAS en Google Sheets.', 1]);
  }],
]);
