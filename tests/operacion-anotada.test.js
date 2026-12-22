'use strict';
// LA OPERACION ANOTADA (ronda 7 de la auditoria del stock, 24/11/2026, decision del director): R1 (se anota en la planilla ANTES de escribir y se borra al
// terminar), R2 (nadie la pisa: lo que toque primero la termina; "a medias" sin Cancelar y con aviso a los admins) y R5 (ningun toque sin respuesta, ningun
// "✅" antes de Google). Las sondas R6-1, R6-5, R6-6 y R6-7 del revisor r6 (que FALLABAN) quedan aca como pruebas. Planilla y Telegram de mentira; todo inventado.
// Correr desde bot-node:  node tests/correr.js operacion-anotada
const { sim, assert, axios, persona, acc, sesion, stockDe, sesionDe, datosDe, como, conAxios, conConsola, processUpdate } = require('./ayudas');
const { guardarSesion } = require('../lib/sesiones');

const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const SIM = { get: axios.get, put: axios.put };
const cae = (...hojas) => ({ put: (u, b, o) => (hojas.some(h => enHoja(u, h)) ? Promise.reject(rechazo()) : SIM.put(u, b, o)), get: (u, o) => (hojas.some(h => enHoja(u, h)) ? Promise.reject(rechazo()) : SIM.get(u, o)) });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });
const vrap = O => O.toca('vrap_A01').then(() => O.dice('Ana, Efectivo'));
const TERMINAR = ['op_terminar', 'op_revisar'];
const VC = { numero_serie: 'A01', descripcion: 'Bell Casco', nombre: 'Ana', domicilio: 'C1', dni_cuit: '20123456789', tipo: 'B', precio: 15000, forma_pago: 'Efectivo', mail: '', telefono: '' };

sim.correr([
  ['R1. la venta se ANOTA en SESIONES (con su hora y que va a bajar el stock) ANTES de escribir STOCK, y se BORRA al terminar', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await base([op]);
    await vrap(O);
    let alEscribirStock = null;
    await conAxios({ put: (u, b, o) => { if (enHoja(u, 'STOCK') && !alEscribirStock) alEscribirStock = JSON.parse(sim.filas('SESIONES').find(f => String(f.telegram_id) === String(op.telegram_id)).datos).op; return SIM.put(u, b, o); } }, () => O.toca('vrap_ok_A01'));
    assert.deepStrictEqual([alEscribirStock.estado, alEscribirStock.boton.replace(/~[0-9a-f]{6}$/, ''), alEscribirStock.fase, alEscribirStock.stock.serie, alEscribirStock.stock.antes, alEscribirStock.stock.queda, typeof alEscribirStock.ts], ['VRAP_CONF', 'vrap_ok_A01', 'en-curso', 'A01', 5, 4, 'string']);
    assert.match(O.texto(), /^✅ <b>Venta rápida registrada<\/b>/);
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [4, 1]);
    const fila = sim.filas('SESIONES').find(f => String(f.telegram_id) === String(op.telegram_id));
    assert.deepStrictEqual([fila.estado, fila.datos], ['', '{}'], 'termino: se borro de la planilla');
  }],

  ['R1. si NO se puede anotar la operacion (Google no contesta SESIONES), no se escribe NADA y se dice; la confirmacion sigue abierta', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await base([op]);
    await vrap(O);
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'SESIONES') ? Promise.reject(rechazo()) : SIM.put(u, b, o)) }, () => O.toca('vrap_ok_A01')));
    assert.strictEqual(O.texto(), '❌ No pude anotar la operación en la planilla (Google no contestó): no hice nada. Tocá Confirmar de nuevo en un rato.');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado, datosDe(op).op], [5, 0, 'VRAP_CONF', undefined]);
    await O.toca('vrap_ok_A01');
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [4, 1]);
  }],

  ['R2 / R6-1 / R6-6. "Venta a medias": SIN Cancelar, los admins avisados; Cancelar, una busqueda o aprobar NO la pierden: la TERMINAN primero (sin bajar el stock dos veces)', async () => {
    for (const comoSigue of ['main_menu', 'stock', 'apr']) {
      pasaUnMinuto();
      const op = persona('administrador'), a1 = persona('administrador'), O = como(op), A = como(a1);
      await base([op, a1], { MOVIMIENTOS_PENDIENTES: [{ id_movimiento: 'MOV-1', tipo: 'entrada', estado: 'pendiente', id_producto: 'A01', numero_serie: 'A01', cantidad: 1, referencia_doc: 'F', telegram_id_operador: 9, nombre_operador: 'X', fecha_creacion: '01-10-2026 10:00:00' }], SESIONES: [sesion(op, 'VENTA_CONF', VC)] });
      await conConsola(() => conAxios(cae('VENTAS_ACCESORIOS'), () => O.toca('venta_ok_A01')));
      assert.match(O.texto(), /^⚠️ <b>Venta a medias<\/b>/);
      assert.deepStrictEqual(O.botones(), TERMINAR, 'sin Cancelar');
      assert.match(A.texto(), new RegExp(`^⚠️ <b>Venta a medias</b> \\(de ${op.nombre}\\)[\\s\\S]*no la carguen de nuevo`));
      assert.deepStrictEqual([stockDe('A01'), sim.filas('FACTURAS').length, ventas().length, datosDe(op).op.fase], [4, 1, 0, 'reintentar']);
      await O.toca(comoSigue === 'apr' ? 'apr_MOV-1' : comoSigue);
      const dicho = O.recibidos().slice(-2).map(m => m.text);
      assert.match(dicho[0], /^🔄 Tenés una operación sin terminar: <b>la venta con factura de Bell Casco a Ana<\/b>\. La termino primero/);
      assert.match(dicho[1], /^✅ <b>Terminé la venta que quedó a medias<\/b> \(es la misma: no es otra venta\)/);   // (ronda 11, (F): es LA MISMA)
      assert.deepStrictEqual([stockDe('A01'), sim.filas('FACTURAS').length, ventas().length, sesionDe(op).estado, movs()[0].estado], [4, 1, 1, '', 'pendiente'], `${comoSigue}: terminada, y lo que toco no se hizo`);
    }
  }],

  ['R2. si todavia no se puede terminar, queda ABIERTA con [Terminar] [Revisar] (no hay Cancelar que la pierda); Revisar no toca nada; nadie pisa su sesion', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await base([op]);
    await vrap(O);
    await conConsola(() => conAxios(cae('VENTAS_ACCESORIOS'), async () => {
      await O.toca('vrap_ok_A01');
      await O.toca('main_menu');
      assert.match(O.recibidos().slice(-2)[0].text, /^🔄 Tenés una operación sin terminar/);
      assert.match(O.texto(), /^⚠️ <b>Venta a medias<\/b>/);
      assert.deepStrictEqual(O.botones(), TERMINAR);
      await O.dice('casco');
      assert.match(O.texto(), /^⚠️ <b>Venta a medias<\/b>/, 'una busqueda tampoco la abandona');
    }));
    assert.deepStrictEqual([await guardarSesion(op.telegram_id, '', {}), sesionDe(op).estado], [false, 'VRAP_CONF'], 'sesiones.js no deja pisarla');
    await O.toca('op_revisar');
    assert.match(O.texto(), /^🔎 <b>Operación sin terminar<\/b>: la venta rápida de Bell Casco Sport a Ana\nEmpezó: .* · intentos: 3\nts: \d{2}-\d{2}-\d{4} [\d:]{8}\n📦 El stock de A01 ya bajó \(de 5 a 4\): falta anotarla\.\n\nCon ✅ Terminar miro en la planilla, por su id/);
    assert.deepStrictEqual([O.botones(), stockDe('A01'), ventas().length], [TERMINAR, 4, 0], 'Revisar no toca nada');
    await O.toca('op_terminar');
    assert.match(O.texto(), /^✅ <b>Terminé la venta que quedó a medias<\/b>[\s\S]*📦 El stock de A01 ya había bajado; ahora STOCK dice 4\.$/);   // (ronda 11, (F))
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado], [4, 1, '']);
    await O.toca('op_terminar');
    assert.strictEqual(O.texto(), 'ℹ️ No tenés ninguna operación sin terminar.');
    await O.toca('op_revisar');
    assert.strictEqual(O.texto(), 'ℹ️ No tenés ninguna operación sin terminar.');
  }],

  ['R6-7 / R2. un movimiento DUDOSO: los admins avisados; otro toque lo termina ("ya estaba"); cargado de NUEVO igual se pregunta "¿es OTRA?" (no se duplica)', async () => {
    pasaUnMinuto();
    const op = persona('operador'), adm = persona('administrador'), O = como(op), A = como(adm);
    await base([op, adm]);
    const cargar = async () => { await O.toca('movimiento', 'mov_exist', 'mov_e'); await O.dice('casco'); await O.dice('3'); await O.dice('Factura 9'); };
    await cargar();
    let llego = false;
    await conConsola(() => conAxios({
      put: async (u, b, o) => { if (!llego && enHoja(u, 'MOVIMIENTOS_PENDIENTES')) { llego = true; await SIM.put(u, b, o); throw rechazo(); } return SIM.put(u, b, o); },
      get: (u, o) => (llego && enHoja(u, 'MOVIMIENTOS_PENDIENTES') ? Promise.reject(rechazo()) : SIM.get(u, o)),
    }, () => O.toca('mov_ok')));
    assert.match(O.texto(), /^⚠️ No pude confirmar con Google si el movimiento quedó anotado/);
    assert.match(A.texto(), /no pude confirmar con Google si quedó el movimiento \(entrada de 3 de A01\)/);
    await O.toca('stock');
    assert.match(O.texto(), /^✅ El movimiento <b>MOV-[\d-]+<\/b> ya estaba anotado en la planilla \(no lo dupliqué\)\.$/);
    await O.toca('mov_ok');
    assert.match(O.texto(), /^ℹ️ Eso ya está hecho: el movimiento \(entrada de 3 de A01\) terminó a las/);
    await cargar(); await O.toca('mov_ok');
    assert.match(O.texto(), /^⚠️ Esto es igual a el movimiento \(entrada de 3 de A01\)[\s\S]*¿Es OTRA\?/);
    assert.strictEqual(movs().length, 1, 'una entrada de 3, un movimiento');
  }],

  ['R5 / R6-5. ningun toque sin respuesta: un Confirmar ya hecho dice que ya esta; el doble toque "⏳ Ya lo estoy haciendo"; cualquier cosa mientras se hace, lo mismo', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    const conf = sesion(op, 'MOV_CONF', { tipo: 'entrada', id_producto: 'A01', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco', cantidad: 2, referencia: 'F1' });
    await base([op], { SESIONES: [conf] });
    await O.toca('mov_ok');
    const antes = O.recibidos().length;
    await O.toca('mov_ok');
    assert.deepStrictEqual([O.recibidos().length - antes, movs().length], [1, 1]);
    assert.match(O.texto(), /^ℹ️ Eso ya está hecho: el movimiento \(entrada de 2 de A01\)/);
    for (const boton of ['transf_ok', 't2_ok', 'fact_ok', 'fprov_ok', 'vr_ok', 'movnew_ok', 'movsum_A01']) {
      const n = O.recibidos().length;
      await O.toca(boton);
      assert.strictEqual(O.recibidos().length, n + 1, `${boton} contesta`);
    }
    await base([op], { SESIONES: [conf] });
    let suelta;
    const frena = new Promise(r => { suelta = r; });
    await conConsola(() => conAxios({ put: async (u, b, o) => { if (enHoja(u, 'MOVIMIENTOS_PENDIENTES')) await frena; return SIM.put(u, b, o); } }, async () => {
      const primero = processUpdate(sim.boton(op.telegram_id, 'mov_ok'));
      await new Promise(r => setTimeout(r, 40));
      await O.toca('mov_ok');
      assert.strictEqual(O.texto(), '⏳ Ya lo estoy haciendo: el movimiento (entrada de 2 de A01). Esperá la respuesta (no hace falta tocar de nuevo).');
      await O.dice('hola');
      assert.strictEqual(O.texto(), '⏳ Ya lo estoy haciendo: el movimiento (entrada de 2 de A01). Esperá la respuesta (no hace falta tocar de nuevo).');
      suelta();
      await primero;
      await sim.esperarRed();
    }));
    assert.deepStrictEqual([movs().length, /^✅ Movimiento/.test(O.texto())], [1, true]);
  }],

  ['R5 (punto 8). marcar factura, agregar usuario y COMPRAS: nada de "✅" sin Google; lo que no quedo se termina con Terminar SIN duplicar', async () => {
    pasaUnMinuto();
    const jp = persona('administrador'), J = como(jp), rafa = persona('aprobador'), R = como(rafa);
    await base([jp, rafa], { FACTURAS: [{ id_factura: 'FAC-1', nombre: 'Ana', factura_realizada: '' }] });
    await conConsola(() => conAxios(cae('FACTURAS'), () => J.toca('factok_FAC-1')));
    assert.match(J.texto(), /^❌ No pude marcar la factura <b>FAC-1<\/b>/);
    await J.toca('factok_FAC-1');
    assert.match(J.texto(), /^✅ Factura <b>FAC-1<\/b> marcada como realizada\./);
    // un usuario: no quedo -> sin ✅, abierta; Terminar lo agrega UNA vez
    await J.toca('admin', 'adm_user');
    await J.dice('555,Nuevo,operador');
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'USUARIOS') ? Promise.reject(rechazo()) : SIM.put(u, b, o)) }, () => J.toca('useralta_ok')));   // (no llego y se pudo releer: "no")
    assert.match(J.texto(), /^❌ No pude dar de alta a Nuevo \(Google no contestó\)\. Quedó como operación sin terminar/);
    assert.deepStrictEqual([J.botones(), sim.filas('USUARIOS').length, R.recibidos().length], [TERMINAR, 2, 0], 'no llego (y se pudo releer): sin aviso a los admins');
    await J.toca('op_terminar');
    await J.toca('op_terminar');
    assert.deepStrictEqual([sim.filas('USUARIOS').filter(u => String(u.telegram_id) === '555').length, J.texto()], [1, 'ℹ️ No tenés ninguna operación sin terminar.']);
    // dudoso: llego y no se pudo releer -> "pude?"; Terminar lo ve y no lo duplica
    await J.toca('admin', 'adm_user');
    let llego = false;
    await J.dice('556,Otro,operador');
    await conConsola(() => conAxios({ put: async (u, b, o) => { if (!llego && enHoja(u, 'USUARIOS')) { llego = true; await SIM.put(u, b, o); throw rechazo(); } return SIM.put(u, b, o); }, get: (u, o) => (llego && enHoja(u, 'USUARIOS') ? Promise.reject(rechazo()) : SIM.get(u, o)) }, () => J.toca('useralta_ok')));
    assert.match(J.texto(), /^⚠️ No pude confirmar con Google si pude dar de alta a Otro/);
    assert.strictEqual(R.texto(), `⚠️ ${jp.nombre}: no pude confirmar con Google si quedó el alta de Otro. Quedó anotada como operación sin terminar: la completo apenas Google conteste (no la carguen de nuevo).`, 'dudoso: los otros admins avisados (R2)');
    await J.dice('cualquier cosa');
    assert.deepStrictEqual([sim.filas('USUARIOS').filter(u => String(u.telegram_id) === '556').length, J.texto()], [1, '✅ Usuario Otro (operador) agregado.']);
    // COMPRAS: 3 productos (dos iguales), el segundo no sale -> sin ✅; Terminar escribe SOLO el que falta
    await J.toca('fact_prov', 'fact_prov_texto');
    await J.dice('accesorio, Bell, Casco, 2, 1000,\naccesorio, Zefal, Inflador, 1, 500,\naccesorio, Bell, Casco, 2, 1000,');
    await J.toca('fprov_local');
    let n = 0;
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'COMPRAS') && ++n === 2 ? Promise.reject(rechazo()) : SIM.put(u, b, o)) }, () => J.toca('fprov_ok')));
    assert.match(J.texto(), /^❌ No pude confirmar que quedaron todos los productos en COMPRAS/);
    assert.deepStrictEqual(sim.filas('COMPRAS').map(c => c.modelo), ['Casco', 'Casco']);
    await J.toca('op_terminar');
    assert.match(J.texto(), /^✅ <b>3 producto\(s\)<\/b> guardados en la hoja <b>COMPRAS<\/b>/);
    assert.deepStrictEqual(sim.filas('COMPRAS').map(c => c.modelo).sort(), ['Casco', 'Casco', 'Inflador']);
    // sin poder leer COMPRAS al terminar: no escribe a ciegas
    // (ronda 10: si la carga caia en el MISMO segundo que la anterior, sus renglones eran candidatos y el bot -bien- le preguntaba a un admin. Ronda 11: correr
    // Date.now no alcanzaba -la hora sale de new Date(), utils.js horaDentroDe-, y fallaba 1 de 3: los renglones de la carga anterior pasan a otra hora)
    const iFecha = require('../lib/sheets').HEADERS.COMPRAS.indexOf('fecha');
    for (const fila of sim.hojas.COMPRAS.slice(1)) fila[iFecha] = '01-01-2026 10:00:00';
    await J.toca('fact_prov', 'fact_prov_texto');
    await J.dice('accesorio, Bell, Luz, 1, 1000,');
    await J.toca('fprov_local');
    await conConsola(() => conAxios(cae('COMPRAS'), () => J.toca('fprov_ok')));
    await conConsola(() => conAxios({ get: (u, o) => (enHoja(u, 'COMPRAS') ? Promise.reject(rechazo()) : SIM.get(u, o)) }, () => J.toca('op_terminar')));
    assert.match(J.texto(), /^⚠️ No pude confirmar con Google qué productos quedaron en COMPRAS/);
    await J.toca('op_terminar');
    assert.deepStrictEqual(sim.filas('COMPRAS').filter(c => c.modelo === 'Luz').length, 1);
  }],
]);
