'use strict';
// CONDUCTA del bot de la bicicleteria: un empleado (operador) y los dos admins usan el bot como en la vida real, y se controla LA regla de la casa:
// el stock solo cambia cuando un admin APRUEBA. Telegram y la planilla de mentira (tests/simulador.js); todo inventado.
// Correr desde bot-node:  node tests/handlers-conducta.test.js
const { sim, assert, persona, bici, acc, porSerie, como, todo } = require('./ayudas');

const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const historial = () => sim.filas('HISTORIAL');
/** El stock de cada producto, tal cual esta en la planilla. */
const foto = () => Object.fromEntries(sim.filas('STOCK').map(f => [f.numero_serie, Number(f.stock_actual)]));
// (el bot frena a quien manda mas de 30 mensajes por minuto: un empleado que carga todo esto de corrido pasaria el tope; se adelanta el reloj un minuto)
const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const equipo = () => ({ emp: persona('operador', { nombre: 'Empleado' }), jp: persona('administrador', { nombre: 'Juan Pablo' }), rafa: persona('administrador', { nombre: 'Rafael' }) });

sim.correr([
  ['un EMPLEADO carga productos nuevos, entradas, salidas y transferencias, manda fotos y busca: NADA de eso mueve el stock hasta que un admin aprueba', async () => {
    const { emp, jp, rafa } = equipo(), e = como(emp);
    await sim.planilla({ USUARIOS: [emp, jp, rafa], STOCK: [bici({ numero_serie: 'B01', stock_actual: 2 }), acc({ numero_serie: 'A01', stock_actual: 5 }), acc({ numero_serie: 'A02', modelo: 'Luz', stock_actual: 7 })], VENTAS_ACCESORIOS: [] });
    const antes = foto();
    // busca y mira
    await e.toca('stock');
    await e.dice('casco');
    await e.toca('ficha_A01');
    // pide una ENTRADA y una SALIDA de productos que ya existen
    pasaUnMinuto();
    await e.toca('movimiento', 'mov_exist', 'mov_e');
    await e.dice('casco', '10', 'Remito 1');
    await e.toca('mov_ok');
    await e.toca('movimiento', 'mov_exist', 'mov_s');
    await e.dice('luz', '3', 'Rotura');
    await e.toca('mov_ok');
    // da de alta un producto nuevo y suma entradas a uno existente
    pasaUnMinuto();
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Giant, Talon, 280000, 1, 29, M, Rojo, , 4, Compra Giant');   // (una bici va de a UNA unidad por fila: lo de varias unidades es un accesorio)
    await e.toca('movnew_ok');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Bell, Casco Sport, 15000, 1, , , , A01, 6, Compra');   // (sumarle a una bici ya no se ofrece: una bici es UNA unidad)
    await e.toca('movsum_A01');
    // transfiere (solo cambia la ubicacion) y manda una foto
    pasaUnMinuto();
    await e.toca('transf2', 't2_or_local', 't2_cat_acc');
    await e.dice('luz');
    await e.toca('t2_ok');
    await e.toca('foto_B01');
    await e.manda({ photo: [{ file_id: 'FOTO-EMPLEADO' }] });
    // intenta aprobar sus propios pedidos y cargar una factura de proveedor
    pasaUnMinuto();
    for (const m of movs()) await e.toca(`apr_${m.id_movimiento}`);
    await e.toca('fact_prov', 'fact_prov_foto', 'fprov_ok');
    // ---- NADA se movio ----
    const despues = foto();
    for (const serie of Object.keys(antes)) assert.strictEqual(despues[serie], antes[serie], `el stock de ${serie} no tenia que cambiar`);
    assert.strictEqual(despues.A03, 0, 'el producto nuevo existe pero con stock 0 hasta que se apruebe');
    assert.deepStrictEqual(historial().map(h => [h.tipo, h.estado, h.id_producto, h.referencia_doc]), [['transferencia', 'realizado', 'A02', 'local → galpon']], 'el traslado es inmediato pero deja su renglon en HISTORIAL (nada mas)');
    assert.deepStrictEqual(movs().map(m => [m.tipo, m.numero_serie, String(m.cantidad), m.estado]), [['entrada', 'A01', '10', 'pendiente'], ['salida', 'A02', '3', 'pendiente'], ['entrada', 'A03', '4', 'pendiente'], ['entrada', 'A01', '6', 'pendiente']]);
    assert.strictEqual(porSerie().A02.ubicacion, 'galpon', 'la transferencia si es inmediata: solo cambia la ubicacion');
    assert.strictEqual(porSerie().B01.foto_url, 'FOTO-EMPLEADO');
    // Juan Pablo y Rafael se enteran de cada pedido
    for (const admin of [jp, rafa]) assert.strictEqual(como(admin).recibidos().filter(m => /⚠️/.test(m.text)).length, 4);
    // ---- el admin aprueba y recien ahi cambia, exactamente lo pedido ----
    const j = como(jp);
    for (const m of movs().slice(0, 3)) await j.toca(`apr_${m.id_movimiento}`);
    assert.deepStrictEqual([foto().A01, foto().A02, foto().A03, foto().B01], [15, 4, 4, 2]);
    // Rafael rechaza el que queda: el stock sigue igual
    const r = como(rafa), ultimo = movs()[3].id_movimiento;
    await r.toca(`rej_${ultimo}`);
    await r.dice('ese ya lo cargamos'); await r.toca('rejok');
    assert.strictEqual(foto().B01, 2);
    assert.deepStrictEqual(movs().map(m => m.estado), ['aprobado', 'aprobado', 'aprobado', 'rechazado']);
    assert.deepStrictEqual(historial().map(h => h.estado), ['realizado', 'aprobado', 'aprobado', 'aprobado', 'rechazado']);
    assert.match(todo(e), /Tu movimiento <b>MOV-\d+<\/b> fue rechazado por Rafael\.\nMotivo: ese ya lo cargamos/);
    assert.match(todo(e), /fue aprobado por Juan Pablo/);
    // un boton viejo no aprueba dos veces
    await r.toca(`apr_${movs()[0].id_movimiento}`);
    assert.strictEqual(foto().A01, 15);
  }],

  ['los DOS admins aprueban al mismo tiempo lo mismo: el stock sube UNA sola vez, y el segundo se entera de quien lo hizo', async () => {
    const { emp, jp, rafa } = equipo();
    await sim.planilla({ USUARIOS: [emp, jp, rafa], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })] });
    await como(emp).toca('movimiento', 'mov_exist', 'mov_e');
    await como(emp).dice('casco', '10', 'Remito 1');
    await como(emp).toca('mov_ok');
    const id = movs()[0].id_movimiento;
    const { processUpdate } = require('../lib/handlers');
    await Promise.all([processUpdate(sim.boton(jp.telegram_id, `apr_${id}`)), processUpdate(sim.boton(rafa.telegram_id, `apr_${id}`))]);
    await sim.esperarRed();
    assert.strictEqual(foto().A01, 15);
    assert.strictEqual(historial().length, 1);
    const avisos = [jp, rafa].map(a => como(a).recibidos().filter(m => /ya fue aprobado/.test(m.text)).length);
    assert.strictEqual(avisos[0] + avisos[1], 1, 'uno aprobo y el otro recibio "ya fue aprobado"');
  }],

  ['un movimiento hecho por un ADMIN tambien espera: el stock no cambia hasta que ese (u otro) admin lo aprueba', async () => {
    const { jp, rafa } = equipo(), j = como(jp);
    await sim.planilla({ USUARIOS: [jp, rafa], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })] });
    await j.toca('movimiento', 'mov_exist', 'mov_s');
    await j.dice('casco', '2', 'Merma');
    await j.toca('mov_ok');
    assert.strictEqual(foto().A01, 5);
    assert.ok(todo(como(rafa)).includes('Nuevo movimiento de Juan Pablo'));
    await como(rafa).toca('pendientes');
    await como(rafa).toca(`apr_${movs()[0].id_movimiento}`);
    assert.strictEqual(foto().A01, 3);
  }],

  ['la VENTA, en cambio, descuenta al confirmar (no espera aprobacion: es lo que se vende en el mostrador) y no se puede repetir', async () => {
    const { emp } = equipo(), e = como(emp);
    await sim.planilla({ USUARIOS: [emp], STOCK: [acc({ numero_serie: 'A01', stock_actual: 2 })], VENTAS_ACCESORIOS: [] });
    await e.toca('vrap_A01');
    await e.dice('Cliente, Efectivo');
    assert.strictEqual(foto().A01, 2, 'sin confirmar no se descuenta');
    await e.toca('vrap_ok_A01', 'vrap_ok_A01');
    assert.strictEqual(foto().A01, 1, 'el segundo toque no vende de nuevo');
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 1);
  }],
]);
