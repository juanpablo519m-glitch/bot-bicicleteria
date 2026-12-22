'use strict';
// lib/handlers.js (de "producto nuevo" para abajo), CIMA DE STRYKER (01/12/2026): lo que quedaba vivo despues de las pasadas del 25/11. Pruebas de conducta (lo que ve quien
// escribe por Telegram) con la planilla y el Telegram de mentira (tests/simulador.js); todo inventado. La planilla real y Telegram NUNCA se tocan.
// Correr desde bot-node:  node tests/correr.js cima-bici-handlers-2
const { sim, assert, axios, persona, bici, acc, mov, sesion, sesionDe, datosDe, como, conAxios, conConsola, todo, elDe } = require('./ayudas');
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
/** La escritura en esa hoja NO llega y despues no se puede leer: la respuesta queda DUDOSA (ni releyendo se sabe). */
const noLlegaYCae = hoja => {
  const o = { put: axios.put, get: axios.get };
  let cayo = false;
  return {
    put: (u, b, op) => { if (enHoja(u, hoja)) { cayo = true; return Promise.reject(rechazo()); } return o.put(u, b, op); },
    get: (u, op) => (cayo && enHoja(u, hoja) ? Promise.reject(rechazo()) : o.get(u, op)),
  };
};
const fallaPut = (...hojas) => { const original = axios.put; return { put: (url, b, o) => (hojas.some(h => enHoja(url, h)) ? Promise.reject(rechazo()) : original(url, b, o)) }; };
const datosNuevo = { id: 'A02', tipo: 'accesorio', marca: 'Zefal', modelo: 'Inflador', precio: 1000, precioMin: 900, precioCosto: 500, codigoProv: '', stMin: '1', rodado: '', talle: '', color: '', cantidad: 3, referencia: 'F1' };

sim.correr([
  ['"Sumar" una entrada: si Google no la escribio, el operador lo ve pero a los admins NO se les avisa; si quedo DUDOSA (ni se pudo releer), ademas se les avisa a los admins que no se cargue de nuevo', async () => {
    const op = persona('operador'), adm = persona('administrador'), O = como(op), A = como(adm);
    const abierta = () => sim.planilla({ USUARIOS: [op, adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_NUEVO_CONF', { ...datosNuevo, id: 'A01' })] });
    await abierta();
    await conConsola(() => conAxios(fallaPut('MOVIMIENTOS_PENDIENTES'), () => O.toca('movsum_A01')));
    assert.match(O.texto(), /^❌ No pude anotar el movimiento en la planilla/);
    assert.strictEqual(A.recibidos().length, 0, 'sin dudas: a los admins no les llega nada');
    await abierta();
    await conConsola(() => conAxios(noLlegaYCae('MOVIMIENTOS_PENDIENTES'), () => O.toca('movsum_A01')));
    assert.match(O.texto(), /^⚠️ No pude confirmar con Google si el movimiento quedó anotado/);
    assert.match(todo(A), /no pude confirmar con Google si quedó/);
    assert.match(todo(A), /no la carguen de nuevo/);
  }],

  ['producto NUEVO: si la fila de STOCK o la del movimiento quedan DUDOSAS (ni se pudo releer), a los admins se les avisa que no se cargue de nuevo; si Google claramente no escribio, no', async () => {
    const op = persona('operador'), adm = persona('administrador'), O = como(op), A = como(adm);
    const abierta = () => sim.planilla({ USUARIOS: [op, adm], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_NUEVO_CONF', datosNuevo)] });
    for (const hoja of ['STOCK', 'MOVIMIENTOS_PENDIENTES']) {
      await abierta();
      const antes = A.recibidos().length;
      await conConsola(() => conAxios(noLlegaYCae(hoja), () => O.toca('movnew_ok')));
      assert.match(O.texto(), /^⚠️ No pude confirmar con Google si /, hoja);
      const nuevos = A.recibidos().slice(antes).map(m => m.text).join('\n');
      assert.match(nuevos, /no pude confirmar con Google si quedó/, `${hoja}: se les avisa a los admins`);
      assert.match(nuevos, /no la carguen de nuevo/, hoja);
    }
    await abierta();
    const antes = A.recibidos().length;
    await conConsola(() => conAxios(fallaPut('STOCK'), () => O.toca('movnew_ok')));
    assert.match(O.texto(), /^❌ No pude dar de alta el producto/);
    assert.strictEqual(A.recibidos().length, antes, 'sin dudas, a los admins no les llega nada');
  }],

  ['una ENTRADA sobre una bici que ya esta cargada: no se le suman unidades; el aviso nombra la bici con lo que tenga (sin sobrar un espacio si falta el modelo) y deja el boton Cancelar', async () => {
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01', modelo: '', stock_actual: 1 })], SESIONES: [sesion(op, 'MOV_CANT', { tipo: 'entrada', id_producto: 'B01', numero_serie: 'B01', marca: 'Raleigh', modelo: '' })] });
    await O.dice('1');
    assert.match(O.texto(), /^❌ <b>Raleigh<\/b> \(B01\) es una bici \(o cuadro\) con su propio número de serie: no se le suman unidades\./);
    assert.deepStrictEqual(O.ultimo().reply_markup.inline_keyboard.flat().map(b => [b.text, b.callback_data]), [['❌ Cancelar', 'main_menu']]);
    assert.strictEqual(sesionDe(op).estado, 'MOV_CANT', 'la sesion sigue donde estaba');
    // con marca y modelo, van separados por un espacio
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], SESIONES: [sesion(op, 'MOV_CANT', { tipo: 'entrada', id_producto: 'B01', numero_serie: 'B01', marca: 'Raleigh', modelo: 'Mojave 2.0' })] });
    await O.dice('1');
    assert.match(O.texto(), /^❌ <b>Raleigh Mojave 2\.0<\/b> \(B01\) es una bici/);
  }],

  ['aprobar un movimiento cuyo stock SI quedo pero no se pudo marcar "aprobado" (sin cerrar): el admin ve el aviso y su pantalla anterior se cierra, igual que cuando se aprueba entero', async () => {
    const adm = persona('administrador'), A = como(adm);
    const marcaAprobado = (u, b) => enHoja(u, 'MOVIMIENTOS_PENDIENTES') && JSON.stringify(b).includes('"aprobado"');
    const original = axios.put;
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-5', id_producto: 'A01', numero_serie: 'A01', cantidad: 2 })], HISTORIAL: [], SESIONES: [sesion(adm, 'WAIT_SEARCH', {})] });
    await conConsola(() => conAxios({ put: (u, b, o) => (marcaAprobado(u, b) ? Promise.reject(rechazo()) : original(u, b, o)) }, () => A.toca('apr_MOV-5')));
    assert.match(A.texto(), /el stock de <b>A01<\/b> SÍ quedó en 7, pero no pude marcarlo aprobado/);
    assert.strictEqual(sesionDe(adm).estado, '', 'la pantalla anterior se cerro');
  }],

  ['revisar una venta a verificar: la vista de bicis se rearma solo cuando la decision del admin salio bien (empieza con ✅), no al preguntarle ni cuando fallo', async () => {
    const op = persona('operador'), adm = persona('administrador'), O = como(op), A = como(adm);
    const vistas = () => sim.llamadas.filter(l => /VISTA_BICIS/.test(decodeURIComponent(l.url) + JSON.stringify(l.body || ''))).length;
    await sim.planilla({ USUARIOS: [op, adm], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 }), bici({ numero_serie: 'B02', stock_actual: 1 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_BICICLETAS: [], FACTURAS: [], SESIONES: [sesion(op, 'VRAP_CONF', { numero_serie: 'B01', descripcion: 'Bici', nombre: 'Ana', forma_pago: 'Efectivo', precio: 15000 })] });
    await conConsola(() => conAxios(noLlegaYCae('STOCK'), () => O.toca('vrap_ok_B01')));
    await sim.correrDiferidos();
    const base = vistas();
    // sin poder leer STOCK: el aviso empieza con ⚠️ y no se rearma nada
    await conConsola(() => conAxios({ get: () => Promise.reject(rechazo()) }, () => A.toca('vver_B01')));
    assert.match(A.texto(), /^⚠️ No pude leer STOCK/);
    await sim.correrDiferidos();
    assert.strictEqual(vistas(), base, 'una revision que no salio no rearma la vista');
    // la pregunta (con el stock de ahora) tampoco
    await A.toca('vver_B01');
    await sim.correrDiferidos();
    assert.strictEqual(vistas(), base, 'la pregunta no rearma la vista');
    // la decision que salio bien (✅): si
    await A.toca(A.botones().find(b => b.startsWith('vdec_b_')));
    assert.match(A.texto(), /^✅ Anotado: bajé <b>B01<\/b>/);
    await sim.correrDiferidos();
    assert.ok(vistas() > base, 'la decision que salio bien rearma la vista de bicis');
  }],

  ['rechazar un movimiento cuando Google no confirma el cierre: queda abierto con el MOTIVO que escribio el admin, y en su proximo toque se retoma con ese motivo (sin rechazar de nuevo)', async () => {
    const adm = persona('administrador'), A = como(adm);
    const put = axios.put;
    const cierraMal = { put: (u, b, o) => (/SESIONES/.test(decodeURIComponent(u)) && b.values && b.values[0] && b.values[0][1] === '' ? Promise.reject(rechazo()) : put(u, b, o)) };
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-5', id_producto: 'A01', numero_serie: 'A01', cantidad: 2 })], HISTORIAL: [], SESIONES: [sesion(adm, 'WAIT_REJ', { movId: 'MOV-5' })] });
    await A.dice('No lo necesitamos');
    await conConsola(() => conAxios(cierraMal, () => A.toca('rejok')));
    assert.match(A.recibidos().slice(-2)[0].text, /^❌ Movimiento <b>MOV-5<\/b> rechazado\./);
    assert.match(A.texto(), /^⚠️ Google no confirmó que cerré el rechazo del movimiento MOV-5/);
    assert.strictEqual(datosDe(adm).motivo, 'No lo necesitamos', 'la operacion abierta guarda el motivo');
    assert.strictEqual(sim.filas('MOVIMIENTOS_PENDIENTES')[0].motivo_rechazo, 'No lo necesitamos');
    await A.toca('main_menu');
    assert.match(A.texto(), /^⚠️ El movimiento <b>MOV-5<\/b> ya fue rechazado por /, 'se retoma con el motivo y ve que ya estaba');
  }],

  ['datos de FACTURA: si la fila queda DUDOSA (ni se pudo releer), a los admins se les avisa que no se cargue de nuevo; si Google claramente no escribio, no', async () => {
    const op = persona('operador'), adm = persona('administrador'), O = como(op), A = como(adm);
    const datosFactura = { nombre: 'Ana', domicilio: 'Calle 1', dni_cuit: '12345678', tipo: 'B', descripcion: 'Bell Casco Sport', precio: '15000', mail: '', telefono: '' };
    const abierta = () => sim.planilla({ USUARIOS: [op, adm], STOCK: [acc()], FACTURAS: [], SESIONES: [sesion(op, 'FACT_CONF', datosFactura)] });
    await abierta();
    await conConsola(() => conAxios(fallaPut('FACTURAS'), () => O.toca('fact_ok')));
    assert.match(O.texto(), /^❌ No pude guardar los datos de la factura/);
    assert.strictEqual(A.recibidos().length, 0, 'sin dudas: a los admins no les llega nada');
    await abierta();
    await conConsola(() => conAxios(noLlegaYCae('FACTURAS'), () => O.toca('fact_ok')));
    assert.match(O.texto(), /^⚠️ No pude confirmar con Google si los datos de la factura quedaron guardados/);
    assert.match(todo(A), /no pude confirmar con Google si quedó/);
    assert.match(todo(A), /no la carguen de nuevo/);
  }],

  ['venta rapida con un numero suelto despues del precio y un mail ("15000, 5, juan@example.invalid"): el 5 NO son centavos (sobra la forma de pago), el precio queda 15000', async () => {
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc()], SESIONES: [sesion(op, 'VR_DATA', { tipo: 'accesorio' })] });
    await O.dice('Ana, Bell Casco Sport, 15000, 5, juan@example.invalid');
    assert.match(O.texto(), /No conozco «5, juan@example\.invalid» como forma de pago/);
    await O.toca(elDe(O, /Dejarla como la escribí/));
    assert.match(O.texto(), /💵 \$15000 — 5, juan@example\.invalid/);
  }],

  ['"¿Cuantas son?": un boton que no es ninguno de los dos que se ofrecieron avisa que ya no vale y deja el boton Cancelar', async () => {
    const op = persona('operador'), O = como(op);
    const cantDuda = { tipo: 'accesorio', nombre: 'Ana', descripcion: '26 Casco Sport', precio: '15000', forma_pago: 'Efectivo', serie: 'A01', numero: 26 };
    await sim.planilla({ USUARIOS: [op], STOCK: [acc()], SESIONES: [sesion(op, 'VR_DATA', { tipo: 'accesorio', cantDuda })] });
    await O.toca('vrcant_7');
    assert.match(O.texto(), /^⚠️ Ese botón ya no vale/);
    assert.deepStrictEqual(O.ultimo().reply_markup.inline_keyboard.flat().map(b => [b.text, b.callback_data]), [['❌ Cancelar', 'main_menu']]);
    // un toque que solo CONTIENE ese texto (empieza o sigue con otra cosa) no es la respuesta: no contesta nada
    for (const raro of ['xvrcant_26', 'vrcant_26\nsobra']) {
      const antes = O.recibidos().length;
      await O.toca(raro);
      assert.strictEqual(O.recibidos().length, antes, `${JSON.stringify(raro)} no contesta nada`);
    }
  }],

  ['venta rapida: "Editar" ofrece el boton Cancelar, y si el producto ya no esta al confirmar se dice y la venta NO se registra', async () => {
    const op = persona('operador'), O = como(op);
    const venta = { tipo: 'accesorio', nombre: 'Ana', descripcion: 'Casco Sport', precio: '15000', forma_pago: 'Efectivo', serie: 'A01', cantidad: 1 };
    await sim.planilla({ USUARIOS: [op], STOCK: [acc()], VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_CONF', venta)] });
    await O.toca('vr_edit');
    assert.match(O.texto(), /^✏️ <b>Editar venta<\/b>/);
    assert.deepStrictEqual(O.ultimo().reply_markup.inline_keyboard.flat().map(b => [b.text, b.callback_data]), [['❌ Cancelar', 'main_menu']]);
    await sim.planilla({ USUARIOS: [op], STOCK: [], VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_CONF', venta)] });
    await conConsola(() => O.toca('vr_ok'));
    assert.strictEqual(O.texto(), '❌ No se encontró el producto.');
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 0);
    // una confirmacion de antes (sin la cantidad): no se registra nada, se piden los datos de nuevo y queda el boton Cancelar
    const { cantidad, ...vieja } = venta;
    await sim.planilla({ USUARIOS: [op], STOCK: [acc()], VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_CONF', vieja)] });
    await O.toca('vr_ok');
    assert.match(O.texto(), /^⚠️ Esa confirmación es de antes y no decía qué stock iba a bajar/);
    assert.deepStrictEqual([O.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text), O.botones()], [['❌ Cancelar'], ['main_menu']]);
    assert.deepStrictEqual([sesionDe(op).estado, datosDe(op)], ['VR_DATA', { tipo: 'accesorio' }]);
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 0);
  }],

  ['venta rapida de una BICI (Confirmar): baja el stock y 2 segundos despues se rearma la vista de bicis', async () => {
    const op = persona('operador'), O = como(op);
    const vistas = () => sim.llamadas.filter(l => /VISTA_BICIS/.test(decodeURIComponent(l.url) + JSON.stringify(l.body || ''))).length;
    const venta = { tipo: 'bicicleta', nombre: 'Ana', descripcion: 'Raleigh Mojave 2.0', precio: '300000', forma_pago: 'Efectivo', serie: 'B01', cantidad: 1 };
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01' }), bici({ numero_serie: 'B02' })], VENTAS_BICICLETAS: [], SESIONES: [sesion(op, 'VR_CONF', venta)] });
    const antes = vistas();
    await O.toca('vr_ok');
    assert.match(O.texto(), /✅ <b>Venta registrada<\/b>/);
    await sim.correrDiferidos();
    assert.ok(vistas() > antes, 'se rearmo la vista de bicis');
  }],

  ['carga por factura de proveedor: si no se pueden confirmar los renglones en COMPRAS, queda como operacion sin terminar y a los admins se les avisa que no se cargue de nuevo', async () => {
    const op = persona('operador'), adm = persona('administrador'), O = como(op), A = como(adm);
    const datos = { productos: [{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 2, precio_unitario: '15000', rodado: '' }], ubicacion: 'local', driveUrl: null };
    for (const [nombre, falla] of [['no llego', fallaPut('COMPRAS')], ['dudoso', noLlegaYCae('COMPRAS')]]) {
      await sim.planilla({ USUARIOS: [op, adm], STOCK: [acc()], COMPRAS: [], SESIONES: [sesion(op, 'FACT_PROV_CONF', datos)] });
      const antes = A.recibidos().length;
      await conConsola(() => conAxios(falla, () => O.toca('fprov_ok')));
      assert.match(O.texto(), /COMPRAS/, nombre);
      assert.deepStrictEqual(O.botones(), ['op_terminar', 'op_revisar'], nombre);
      const nuevos = A.recibidos().slice(antes).map(m => m.text).join('\n');
      assert.match(nuevos, /no pude confirmar con Google si quedó/, `${nombre}: se les avisa a los admins`);
    }
  }],

  ['venta con factura con el nombre con coma y SIN forma de pago ("Juan, Perez, Calle 1, 12345678, B, 280000"): se pregunta con que pago, nunca un relleno', async () => {
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01' })], SESIONES: [sesion(op, 'VENTA_DATA', { numero_serie: 'A01', descripcion: 'Bell Casco Sport' })] });
    await O.dice('Juan, Perez, Calle 1, 12345678, B, 280000');
    assert.match(O.texto(), /Falta la forma de pago/);
    await O.toca(elDe(O, /Efectivo/));
    assert.match(O.texto(), /👤 Juan, Perez\n/);
    assert.match(O.texto(), /💵 \$280000 — Efectivo$/m);
    assert.strictEqual(datosDe(op).forma_pago, 'Efectivo');
    assert.strictEqual(sesionDe(op).estado, 'VENTA_CONF');
  }],

  ['transferir (por origen): un producto al que le falta la marca, el modelo o la serie no aparece como coincidencia de cualquier texto', async () => {
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'S1', marca: '', modelo: '' }), acc({ numero_serie: 'S2', marca: 'Neu', modelo: '' }), acc({ numero_serie: '', marca: 'Neu2', modelo: 'Yy' })], SESIONES: [sesion(op, 'TRANSF2_BUSCA', { origen: 'local', destino: 'galpon', cat: '' })] });
    await O.dice('stryker was here');
    assert.match(O.texto(), /^❌ No encontré "stryker was here" en local\./);
  }],

  ['"Confirmar" de una venta (con factura o rapida) cuando la sesion es OTRA cosa, aunque tenga otra serie: dice que esa confirmacion ya no esta abierta, no que "es de una venta anterior"', async () => {
    const op = persona('operador'), O = como(op);
    for (const [estado, boton] of [['MOV_INICIO', 'venta_ok_A01'], ['MOV_INICIO', 'vrap_ok_A01'], ['VRAP_CONF', 'venta_ok_A01'], ['VENTA_CONF', 'vrap_ok_A01']]) {
      await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01' }), acc({ numero_serie: 'A02' })], VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, estado, { numero_serie: 'A02', descripcion: 'Otro' })] });
      await O.toca(boton);
      assert.match(O.texto(), /^⚠️ Esa confirmación ya no está abierta/, `${estado} + ${boton}`);
    }
  }],

  ['guardar la foto de un producto no se anota como operacion en la planilla (repetirla da lo mismo): aunque SESIONES no deje anotar nada, la foto queda guardada', async () => {
    const op = persona('operador'), O = como(op);
    const put = axios.put;
    const sinAnotar = { put: (u, b, o) => (/SESIONES/.test(decodeURIComponent(u)) && String(b.values && b.values[0] && b.values[0][2]).includes('"op"') ? Promise.reject(rechazo()) : put(u, b, o)) };
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01', foto_url: '' })], SESIONES: [sesion(op, 'FOTO_WAIT', { numero_serie: 'B01', marca: 'Raleigh', modelo: 'Mojave 2.0' })] });
    await conConsola(() => conAxios(sinAnotar, () => O.manda({ photo: [{ file_id: 'chica' }, { file_id: 'grande' }] })));
    assert.match(O.texto(), /^✅ Foto guardada para <b>Raleigh Mojave 2\.0<\/b>/);
    assert.strictEqual(sim.filas('STOCK')[0].foto_url, 'grande');
    assert.strictEqual(sesionDe(op).estado, '', 'la sesion se cerro');
  }],

  ['la foto de un producto: si Google no confirma la escritura en STOCK, o el producto esta a medio aprobar, se dice (con el boton Menu) y NO se guarda la foto', async () => {
    const op = persona('operador'), O = como(op);
    const datos = { numero_serie: 'B01', marca: 'Raleigh', modelo: 'Mojave 2.0' };
    const menu = () => O.ultimo().reply_markup.inline_keyboard.flat().map(b => [b.text, b.callback_data]);
    const put = axios.put;
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01', foto_url: '' })], SESIONES: [sesion(op, 'FOTO_WAIT', datos)] });
    await conConsola(() => conAxios({ put: (u, b, o) => (enHoja(u, 'STOCK') ? Promise.reject(rechazo()) : put(u, b, o)) }, () => O.manda({ photo: [{ file_id: 'F1' }] })));
    assert.match(O.texto(), /^❌ No pude guardar la foto de <b>B01<\/b>/);
    assert.deepStrictEqual(menu(), [['🏠 Menú', 'main_menu']]);
    assert.strictEqual(sim.filas('STOCK')[0].foto_url || '', '');
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01', foto_url: '' })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-7', estado: 'aprobando', stock_antes: 1, id_producto: 'B01', numero_serie: 'B01' })], SESIONES: [sesion(op, 'FOTO_WAIT', datos)] });
    await O.manda({ photo: [{ file_id: 'F1' }] });
    assert.match(O.texto(), /^⏸️ No guardé la foto de <b>B01<\/b>/);
    assert.deepStrictEqual(menu(), [['🏠 Menú', 'main_menu']]);
    assert.strictEqual(sim.filas('STOCK')[0].foto_url || '', '');
  }],

  ['una transferencia por busqueda ("Confirmar" de mov_transf): el renglon de HISTORIAL lleva un id "TRF-<numero>" y el producto cambia de lugar', async () => {
    const op = persona('operador'), O = como(op);
    const datos = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', ubic_actual: 'local', destino: 'galpon' };
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_TRANSF_CONF', datos)] });
    await O.toca('transf_ok');
    const h = sim.filas('HISTORIAL');
    assert.strictEqual(h.length, 1);
    assert.match(h[0].id_movimiento, /^TRF-\d+$/);
    assert.deepStrictEqual([h[0].tipo, h[0].id_producto, h[0].referencia_doc], ['transferencia', 'A01', 'local → galpon']);
    assert.strictEqual(sim.filas('STOCK')[0].ubicacion, 'galpon');
    assert.match(O.texto(), /transferido a <b>galpon<\/b>/);
  }],
]);
