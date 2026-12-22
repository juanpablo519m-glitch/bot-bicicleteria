'use strict';
// "REGISTRAR VENTA" DEL MENU, ronda 3 de la auditoria del stock (24/11/2026; las sondas R6a y R6b de la revision 2, que FALLABAN antes): la pantalla de Confirmar
// dice SIEMPRE que va a pasar con el stock ("Bajo N de <producto> (serie)" o "No bajo el stock") y el Confirmar hace eso y nada mas; "dos", "tres"... se leen; un
// numero que puede ser el rodado ("26 Camara Kenda") se PREGUNTA. Planilla y Telegram de mentira; todo inventado. Correr desde bot-node:  node tests/correr.js handlers-venta-cantidad
const { sim, assert, axios, processUpdate, persona, acc, bici, sesion, stockDe, sesionDe, datosDe, como, todo, conAxios } = require('./ayudas');

const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const espera = ms => new Promise(r => setTimeout(r, ms));
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const STOCK = () => [acc({ numero_serie: 'A07', marca: 'Kenda', modelo: 'Camara', stock_actual: 30 }), acc({ numero_serie: 'A01', stock_actual: 5 })];
const abrir = async (O, datos, tipo = 'vr_acc') => { pasaUnMinuto(); await O.toca('venta_rapida', tipo); await O.dice(datos); };

sim.correr([
  ['R6b. "dos Bell Casco Sport": la pantalla dice "Bajo 2 de Bell Casco Sport (A01)" ANTES del boton y Confirmar baja 2', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [] });
    await abrir(O, 'Ana, dos Bell Casco Sport, 30000, Efectivo');
    assert.strictEqual(O.texto(), '💰 <b>Confirmar venta:</b>\n\n👤 Ana\n📦 dos Bell Casco Sport\n💵 $30000 — Efectivo\n\n📦 Bajo 2 de Bell Casco Sport (A01) del stock.\n🔎 n.º A01');
    assert.deepStrictEqual(O.botones(), ['vr_ok', 'vr_edit', 'main_menu']);
    assert.deepStrictEqual([sesionDe(op).estado, datosDe(op).serie, datosDe(op).cantidad], ['VR_CONF', 'A01', 2]);
    await O.toca('vr_ok');
    assert.match(O.texto(), /Venta registrada[\s\S]*📦 Stock: Bell Casco Sport \(A01\) queda en 3\./);
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [3, 1]);
    // sin producto que coincida, la pantalla lo dice tambien
    await abrir(O, 'Ana, Inflador Zefal, 30000, Efectivo');
    assert.match(O.texto(), /\n\n⚠️ No bajo el stock: no encontré UN solo producto a la venta que coincida con esa descripción/);
  }],

  ['R6a. "26 Camara Kenda" (hay 30): el 26 puede ser el rodado -> PREGUNTA la cantidad; "1 (el 26 es el rodado)" baja 1, "26 unidades" baja 26', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [] });
    await abrir(O, 'Ana, 26 Camara Kenda, 8000, Efectivo');
    assert.strictEqual(O.texto(), '❓ <b>¿Cuántas son?</b>\n\nEn «26 Camara Kenda» el 26 puede ser la cantidad o el rodado de <b>Kenda Camara</b> (A07).\nTocá lo que es, o escribí los datos de nuevo.');
    assert.deepStrictEqual(O.botones(), ['vrcant_26', 'vrcant_1', 'main_menu']);
    assert.deepStrictEqual(O.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text), ['26 unidades', '1 (el 26 es el rodado)', '❌ Cancelar']);
    assert.strictEqual(sesionDe(op).estado, 'VR_DATA', 'todavia no hay nada para confirmar');
    await O.toca('vr_ok');   // un Confirmar viejo no hace nada
    assert.deepStrictEqual([stockDe('A07'), ventas().length], [30, 0]);
    await O.toca('vrcant_1');
    assert.match(O.texto(), /📦 Bajo 1 de Kenda Camara \(A07\) del stock\.\n🔎 n\.º A07$/);
    await O.toca('vr_ok');
    assert.deepStrictEqual([stockDe('A07'), ventas().length], [29, 1]);
    await abrir(O, 'Ana, 26 Camara Kenda, 8000, Efectivo');
    await O.toca('vrcant_26');
    assert.match(O.texto(), /📦 Bajo 26 de Kenda Camara \(A07\) del stock\.\n🔎 n\.º A07$/);
    await O.toca('vr_ok');
    assert.strictEqual(stockDe('A07'), 3);
  }],

  ['la respuesta a "¿Cuántas son?": un boton de OTRA pregunta, o con el producto ya vendido, no vale; uno sin pregunta abierta no hace nada; escribir de nuevo reemplaza la pregunta', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [] });
    await abrir(O, 'Ana, 26 Camara Kenda, 8000, Efectivo');
    await O.toca('vrcant_7');
    assert.strictEqual(O.texto(), '⚠️ Ese botón ya no vale (es de otra pregunta, o el producto ya no está a la venta). Escribí los datos de nuevo.');
    await O.dice('Ana, 2 Camara Kenda, 8000, Efectivo');   // escribe de nuevo: sin duda
    assert.match(O.texto(), /Bajo 2 de Kenda Camara/);
    await abrir(O, 'Ana, 26 Camara Kenda, 8000, Efectivo');
    sim.hojas.STOCK.splice(1, 1);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A07', marca: 'Kenda', modelo: 'Camara', stock_actual: 0, estado_unidad: 'vendido' })], VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_DATA', datosDe(op))] });
    await O.toca('vrcant_1');
    assert.match(O.texto(), /Ese botón ya no vale/);
    await sim.planilla({ USUARIOS: [op], STOCK: [], VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_DATA', { tipo: 'accesorio', cantDuda: { tipo: 'accesorio', nombre: 'A', descripcion: '26 X', precio: '1', forma_pago: 'E', serie: 'A07', numero: 26 } })] });
    await O.toca('vrcant_1');
    assert.match(O.texto(), /Ese botón ya no vale/, 'el producto ya no esta');
    await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_DATA', { tipo: 'accesorio' })] });
    await O.toca('vrcant_1');
    assert.deepStrictEqual(O.recibidos(), [], 'sin pregunta abierta: nada');
    await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_CONF', { tipo: 'accesorio', cantDuda: { serie: 'A07', numero: 26 } })] });
    await O.toca('vrcant_1');
    assert.deepStrictEqual(O.recibidos(), [], 'en otro paso: nada');
  }],

  ['la cantidad que no se entiende se pregunta ANTES de la pantalla de Confirmar (con una bici, el 29 del principio es el rodado: no se pregunta)', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [...STOCK(), bici({ numero_serie: 'B01' })], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
    await abrir(O, 'Ana, 40 Camara Kenda, 8000, Efectivo');
    assert.match(O.texto(), /No entendí la cantidad<\/b> de «40 Camara Kenda» \(de Kenda Camara hay 30\)\./);
    assert.deepStrictEqual([O.botones(), sesionDe(op).estado], [['main_menu'], 'VR_DATA']);
    await abrir(O, 'Ana, 29 Raleigh Mojave 2.0, 300000, Efectivo', 'vr_bici');
    assert.match(O.texto(), /Bajo 1 de Raleigh Mojave 2\.0 \(B01\) del stock\./);
  }],

  ['una confirmacion de ANTES de este cambio (la pantalla no decia que iba a bajar): no vende, pide los datos de nuevo', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_CONF', { tipo: 'accesorio', nombre: 'Ana', descripcion: '2 Bell Casco Sport', precio: '1000', forma_pago: 'Efectivo' })] });
    await O.toca('vr_ok');
    assert.strictEqual(O.texto(), '⚠️ Esa confirmación es de antes y no decía qué stock iba a bajar. Mandame los datos de nuevo: <code>Nombre cliente, Descripción, Precio, Forma de pago</code>');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(op).estado, datosDe(op)], [5, 0, 'VR_DATA', { tipo: 'accesorio' }]);
    await O.dice('Ana, 2 Bell Casco Sport, 1000, Efectivo');
    assert.match(O.texto(), /Bajo 2 de Bell Casco Sport/);
  }],

  ['un DOBLE TOQUE de Confirmar sin producto (no baja stock) registra la venta UNA vez', async () => {
    pasaUnMinuto();
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: STOCK(), VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VR_CONF', { tipo: 'accesorio', nombre: 'Ana', descripcion: 'Inflador Zefal', precio: '1000', forma_pago: 'Efectivo', serie: '', cantidad: 1 })] });
    const original = axios.put;
    await conAxios({ put: async (u, b, o) => { await espera(20); return original(u, b, o); } }, async () => {
      await Promise.all([processUpdate(sim.boton(op.telegram_id, 'vr_ok')), processUpdate(sim.boton(op.telegram_id, 'vr_ok'))]);
      await espera(100); await sim.esperarRed();
    });
    assert.strictEqual(ventas().length, 1);
    assert.strictEqual((todo(O).match(/Venta registrada/g) || []).length, 1);
  }],
]);
