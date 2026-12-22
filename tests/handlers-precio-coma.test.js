'use strict';
// El precio con COMA DECIMAL en lo que se escribe separado por comas ("99,5", "1.250,50", "$ 99,5"). Antes la coma del precio partia el campo: el "5" o el "50"
// quedaba como forma de pago o como mail, y el precio salia cortado ("99"). Ahora el importe queda entero y cada dato en su lugar, en los tres lugares donde
// se escribe un precio separado por comas: la venta con factura, los datos de factura sueltos y "Registrar Venta" (venta sin producto).
// Telegram y la planilla de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/handlers-precio-coma.test.js
const { sim, assert, persona, acc, factura, datosDe, como, sesionDe, todo, botonMonto, elDe } = require('./ayudas');

const ADM = () => persona('administrador');
// Con coma decimal Y una forma de pago despues (venta, Registrar Venta) el bot NO adivina centavos o cuotas: PREGUNTA (23/11/2026, lib/importes.js). Aca se escribe, se comprueba si
// pregunto (o no) y, si pregunto, se contesta "centavos" (el importe unido). En los datos de factura sueltos nunca pregunta.
const diceMonto = async (a, texto, debePreguntar) => {
  await a.dice(texto);
  assert.strictEqual(/No estoy seguro del monto/.test(a.texto()), debePreguntar, `${debePreguntar ? 'debia preguntar' : 'no debia preguntar'}: ${texto} -> ${a.texto()}`);
  if (debePreguntar) await a.toca(botonMonto(a, 'junto'));
};
const CASOS = [
  // [lo que se escribe como precio, lo que debe quedar guardado]
  ['99,5', '99.5'],
  ['1.250,50', '1250.50'],
  ['$ 99,5', '99.5'],
  ['$99,5', '99.5'],
  ['$ 1.250,5', '1250.5'],
  ['280000', '280000'],           // lo de siempre sigue igual
  ['1.250', '1250'],              // el punto es de miles (como siempre)
  ['$ 15.000', '15000'],
];

sim.correr([
  ['VENTA CON FACTURA: el precio con coma decimal queda entero y la forma de pago, el mail y el telefono en su lugar', async () => {
    for (const [escrito, esperado] of CASOS) {
      const adm = ADM(), a = como(adm);
      await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], FACTURAS: [], VENTAS_ACCESORIOS: [] });
      await a.toca('vender_A01');
      await diceMonto(a, `Ana Perez, Calle 1, 12345678, B, ${escrito}, Tarjeta, ana@example.invalid, 1155550000`, escrito.includes(','));
      const d = datosDe(adm);
      assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF', `${escrito}: ${a.texto()}`);
      assert.deepStrictEqual([d.precio, d.forma_pago, d.mail, d.telefono, d.tipo, d.dni_cuit, d.nombre, d.domicilio],
        [esperado, 'Tarjeta', 'ana@example.invalid', '1155550000', 'B', '12345678', 'Ana Perez', 'Calle 1'], `precio escrito: ${escrito}`);
      assert.match(a.texto(), new RegExp(`💵 \\$${esperado.replace('.', ',')} — Tarjeta\\n📦 Bajo 1 del stock: n\\.º A01\\.\\n📧 ana@example\\.invalid\\n📞 1155550000`), escrito);
    }
  }],

  ['VENTA CON FACTURA, sin mail ni telefono y con el nombre con coma: igual (el DNI se busca como campo entero)', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], FACTURAS: [], VENTAS_ACCESORIOS: [] });
    await a.toca('vender_A01');
    await diceMonto(a, 'Perez, Ana, Calle 1, 20-12345678-9, A, $ 99,5, Efectivo', true);
    const d = datosDe(adm);
    assert.deepStrictEqual([d.nombre, d.dni_cuit, d.tipo, d.precio, d.forma_pago, d.mail, d.telefono], ['Perez, Ana', '20-12345678-9', 'A', '99.5', 'Efectivo', '', '']);
    await a.toca('venta_ok_A01');
    const f = sim.filas('FACTURAS')[0];
    assert.deepStrictEqual([f.precio_venta, f.forma_pago, f.mail], ['99,5', 'Efectivo', '']);   // a la planilla va con coma (es_AR): un numero, no un texto que parece fecha
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS')[0].precio, '99,5');
  }],

  ['DATOS DE FACTURA sueltos: el precio con coma decimal queda entero y el mail y el telefono en su lugar', async () => {
    for (const [escrito, esperado] of CASOS) {
      const adm = ADM(), a = como(adm);
      await sim.planilla({ USUARIOS: [adm], FACTURAS: [] });
      await a.toca('factura');
      await a.dice(`Ana Perez, Calle 1, 12345678, B, Casco, ${escrito}, ana@example.invalid, 1155550000`);
      const d = datosDe(adm);
      assert.strictEqual(sesionDe(adm).estado, 'FACT_CONF', `${escrito}: ${a.texto()}`);
      assert.deepStrictEqual([d.precio, d.mail, d.telefono, d.descripcion, d.tipo], [esperado, 'ana@example.invalid', '1155550000', 'Casco', 'B'], `precio escrito: ${escrito}`);
    }
    // y se guarda con el precio entero
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], FACTURAS: [] });
    await a.toca('factura');
    await a.dice('Ana Perez, Calle 1, 12345678, B, Casco, 1.250,50, ana@example.invalid');
    await a.toca('fact_ok');
    const f = sim.filas('FACTURAS')[0];
    assert.deepStrictEqual([f.precio_venta, f.mail, f.telefono], ['1250,50', 'ana@example.invalid', '']);
  }],

  ['REGISTRAR VENTA (sin producto): el precio con coma decimal queda entero y la forma de pago completa (con sus comas) en su lugar', async () => {
    for (const [escrito, esperado] of CASOS) {
      const adm = ADM(), a = como(adm);
      await sim.planilla({ USUARIOS: [adm], VENTAS_ACCESORIOS: [] });
      await a.toca('venta_rapida', 'vr_acc');
      await diceMonto(a, `Juan Perez, Casco, ${escrito}, Tarjeta, 3 cuotas`, escrito.includes(','));
      const d = datosDe(adm);
      assert.strictEqual(sesionDe(adm).estado, 'VR_CONF', `${escrito}: ${a.texto()}`);
      assert.deepStrictEqual([d.nombre, d.descripcion, d.precio, d.forma_pago], ['Juan Perez', 'Casco', esperado, 'Tarjeta, 3 cuotas'], `precio escrito: ${escrito}`);
    }
  }],

  ['SIN coma decimal NO se une nada: un numero suelto despues del precio es la forma de pago (cuotas), el mail o lo que siga; con la cantidad justa de campos tampoco', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], FACTURAS: [], VENTAS_ACCESORIOS: [] });
    // venta con factura: 8 campos justos (precio, forma de pago "12 cuotas", mail, telefono)
    await a.toca('vender_A01');
    await a.dice('Juan, Calle 1, 12345678, B, 280000, 12 cuotas, juan@example.invalid, 1155667788');
    let d = datosDe(adm);
    assert.deepStrictEqual([d.precio, d.forma_pago, d.mail, d.telefono], ['280000', '12 cuotas', 'juan@example.invalid', '1155667788']);
    // venta con factura: un "12" en el ultimo campo (la cuenta justa) NO es una forma de pago segura: el bot pregunta (ronda 2, 23/11); si dice que es otro dato, es la forma de pago
    await a.toca('vender_A01');
    await a.dice('Juan, Calle 1, 12345678, B, 280000, 12');
    assert.match(a.texto(), /No estoy seguro del monto/);
    await a.toca(botonMonto(a, 'suelto'));
    await a.toca(elDe(a, /Dejarla como la escribí/));   // ("12" no es una forma de pago conocida: pregunta)
    d = datosDe(adm);
    assert.deepStrictEqual([d.precio, d.forma_pago, d.mail], ['280000', '12', '']);
    // Registrar Venta: "2" es el lugar de la descripcion y "50" el del precio (4 campos justos): no se leen como 2,50. (22/12/2026: y una descripcion que es solo "2" no arma la venta)
    await a.toca('venta_rapida', 'vr_acc');
    await a.dice('Cliente, 2, 50, Efectivo');
    assert.match(a.texto(), /donde va la descripción dice solo «2»/);
    assert.strictEqual(sesionDe(adm).estado, 'VR_DATA');
    // y el precio en el ultimo lugar, solo con un 12 despues (cifras, sin forma de pago): pregunta; si dice que es otro dato, es la forma de pago
    await a.toca('venta_rapida', 'vr_acc');
    await a.dice('Cliente, Casco, 5000, 12');
    assert.match(a.texto(), /No estoy seguro del monto/);
    await a.toca(botonMonto(a, 'suelto'));
    await a.toca(elDe(a, /Dejarla como la escribí/));   // ("12" no es una forma de pago conocida: pregunta)
    d = datosDe(adm);
    assert.deepStrictEqual([d.precio, d.forma_pago], ['5000', '12']);
    // datos de factura: un 12 en el lugar del mail no es nada: es el decimal del precio
    await a.toca('factura');
    await a.dice('Ana, Calle 1, 12345678, B, Casco, 99,5');
    d = datosDe(adm);
    assert.deepStrictEqual([d.precio, d.mail, d.telefono], ['99.5', '', '']);
  }],

  ['CON coma decimal y SIN mail ni telefono (lo mas comun): lo que sigue puede ser la forma de pago o las cuotas, asi que PREGUNTA y, si elige centavos, une; con campos de mas (sin duda) une sola', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], FACTURAS: [], VENTAS_ACCESORIOS: [] });
    for (const [linea, precio, forma, pregunta] of [
      ['Ana, Calle 1, 12345678, B, 99,5, Efectivo', '99.5', 'Efectivo', true],
      ['Ana, Calle 1, 12345678, B, 99,5, 3 cuotas', '99.5', '3 cuotas', true],
      ['Ana, Calle 1, 12345678, B, 99,5, Efectivo, ana@example.invalid', '99.5', 'Efectivo', true],
      ['Perez, Ana, Calle 1, 12345678, B, 1.250,50, Efectivo', '1250.50', 'Efectivo', true],
      ['Ana, Calle 1, 12345, B, 99,5, Efectivo', '99.5', 'Efectivo', true],        // sin DNI reconocible
      ['Ana, Calle 1, 12345678, B, 99,5, 12, ana@example.invalid, 1155550000', '99.5', '12', false],   // 8 campos... con la coma: 9, sobra uno: no hay duda
    ]) {
      await a.toca('vender_A01');
      await diceMonto(a, linea, pregunta);
      if (forma === '12') await a.toca(elDe(a, /Dejarla como la escribí/));   // ("12" no es una forma de pago conocida: pregunta)
      const d = datosDe(adm);
      assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF', linea);
      assert.deepStrictEqual([d.precio, d.forma_pago], [precio, forma], linea);
    }
  }],

  ['DATOS DE FACTURA: el lugar del precio sigue al DNI (con el nombre con coma el DNI esta mas adelante) y, sin DNI reconocible, es el sexto campo', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], FACTURAS: [] });
    for (const [linea, esperado] of [
      ['Perez, Ana, Calle 1, 12345678, B, Casco, 99,5', ['Perez, Ana', '12345678', '99.5', '', '']],
      ['Perez, Ana, Calle 1, 12345678, B, Casco, 99,5, ana@example.invalid', ['Perez, Ana', '12345678', '99.5', 'ana@example.invalid', '']],
      ['Perez, Ana, Calle 1, 12345678, B, Casco, 99,5, ana@example.invalid, 1155550000', ['Perez, Ana', '12345678', '99.5', 'ana@example.invalid', '1155550000']],
      ['Ana, Calle 1, 12345, B, Casco, 99,5', ['Ana', '12345', '99.5', '', '']],                                    // sin DNI reconocible: posicional
      ['Ana, Calle 1, 12345, B, Casco, 99,5, ana@example.invalid, 1155550000', ['Ana', '12345', '99.5', 'ana@example.invalid', '1155550000']],
      ['Ana, Calle 1, 12345678, B, Casco, 99,5', ['Ana', '12345678', '99.5', '', '']],                              // el DNI justo en el tercer lugar
    ]) {
      await a.toca('factura');
      await a.dice(linea);
      const d = datosDe(adm);
      assert.strictEqual(sesionDe(adm).estado, 'FACT_CONF', linea);
      assert.deepStrictEqual([d.nombre, d.dni_cuit, d.precio, d.mail, d.telefono], esperado, linea);
    }
  }],

  ['VENTA CON FACTURA: el lugar del precio sigue al DNI (nombre con coma) y, sin DNI reconocible, es el quinto campo', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], FACTURAS: [] });
    for (const [linea, esperado] of [
      ['Perez, Ana, Calle 1, 12345678, B, 99,5, Efectivo', ['Perez, Ana', '12345678', '99.5', 'Efectivo', '']],
      ['Perez, Ana, Calle 1, 12345678, B, 99,5, Efectivo, ana@example.invalid, 1155550000', ['Perez, Ana', '12345678', '99.5', 'Efectivo', 'ana@example.invalid']],
      ['Ana, Calle 1, 12345, B, 99,5, Efectivo', ['Ana', '12345', '99.5', 'Efectivo', '']],                        // sin DNI reconocible
      ['Ana, Calle 1, 12345, B, 99,5, Efectivo, ana@example.invalid, 1155550000', ['Ana', '12345', '99.5', 'Efectivo', 'ana@example.invalid']],
      ['Ana, Calle 1, 12345678, B, 99,5, Efectivo', ['Ana', '12345678', '99.5', 'Efectivo', '']],
    ]) {
      await a.toca('vender_A01');
      await diceMonto(a, linea, true);
      const d = datosDe(adm);
      assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF', linea);
      assert.deepStrictEqual([d.nombre, d.dni_cuit, d.precio, d.forma_pago, d.mail], esperado, linea);
    }
  }],

  ['DE PUNTA A PUNTA: una venta con decimales va a la planilla como NUMERO (con coma, como la lee es_AR) y el reporte del dia la suma bien', async () => {
    const R = require('../lib/reportes');
    const { getToken } = require('../lib/sheets');
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 9 }), acc({ numero_serie: 'A02', stock_actual: 9 })], FACTURAS: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
    await a.toca('vender_A01');
    await diceMonto(a, 'Ana, Calle 1, 12345678, B, 99,5, Efectivo', true);
    await a.toca('venta_ok_A01');
    await a.toca('venta_rapida', 'vr_acc');
    await diceMonto(a, 'Beto, Casco, 15.000,50, Efectivo', true);
    await a.toca('vr_ok');
    await a.toca('vender_A02');
    await a.dice('Cata, Calle 2, 12345678, B, 280000, Tarjeta');
    await a.toca('venta_ok_A02');
    const filas = sim.filas('VENTAS_ACCESORIOS');
    assert.deepStrictEqual(filas.map(f => f.precio), ['99,5', '15000,50', '280000']);        // ni "'99.5" ni "15000.50"
    assert.deepStrictEqual(sim.filas('FACTURAS').map(f => f.precio_venta), ['99,5', '280000']);
    const ventas = await R.ventasDelDia({ getToken, SHEET_ID: process.env.SHEET_ID });
    assert.strictEqual(ventas.length, 3);
    assert.deepStrictEqual(ventas.map(v => R.parsePrecio(v.precio)), [99.5, 15000.5, 280000]);
    assert.match(R.armarReporte([], ventas, R.ahoraAR().dia), /\$295\.100/);   // 99,5 + 15.000,50 + 280.000
  }],

  ['EDITAR: los "datos anteriores" muestran el precio con coma decimal, y mandarlos tal cual deja la venta igual (si no, el punto se leeria como separador de miles)', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [] });
    await a.toca('vender_A01');
    await diceMonto(a, 'Ana Perez, Calle 1, 12345678, B, 1.250,50, Tarjeta, ana@example.invalid, 1155550000', true);
    const antes = datosDe(adm);
    await a.toca('venta_edit');
    const anterior = a.texto().match(/<code>(Ana Perez[^<]*)<\/code>/)[1];
    assert.match(anterior, /, 1250,50, /);
    await diceMonto(a, anterior, true);
    assert.deepStrictEqual({ ...datosDe(adm), carga: antes.carga }, antes);   // (la marca de la carga es otra: lib/boton-marca.js)
    // lo mismo en "Registrar Venta"
    await a.toca('venta_rapida', 'vr_acc');
    await diceMonto(a, 'Juan Perez, Casco, $ 15.000,5, Tarjeta, 3 cuotas', true);
    const antesVr = datosDe(adm);
    await a.toca('vr_edit');
    const anteriorVr = a.texto().match(/<code>(Juan Perez[^<]*)<\/code>/)[1];
    assert.match(anteriorVr, /, 15000,5, /);
    await diceMonto(a, anteriorVr, true);
    assert.deepStrictEqual({ ...datosDe(adm), carga: antesVr.carga }, antesVr);
  }],

  ['FACTURAS PENDIENTES ("Pendientes" y "Facturas"): el precio se muestra con coma, como en las confirmaciones (un numero 99.5 de la planilla, un texto "99,5" o un entero)', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], MOVIMIENTOS_PENDIENTES: [], FACTURAS: [factura({ id_factura: 'F1', precio_venta: 99.5 }), factura({ id_factura: 'F2', precio_venta: '15000,50' }), factura({ id_factura: 'F3', precio_venta: 280000 })] });
    for (const boton of ['pendientes', 'fact_pend']) {
      await a.toca(boton);
      const dicho = todo(a);
      for (const esperado of ['Precio: $99,5\n', 'Precio: $15000,50\n', 'Precio: $280000\n']) assert.ok(dicho.includes(esperado), `${boton}: ${esperado}`);
      assert.ok(!/Precio: \$99\.5/.test(dicho), boton);
    }
  }],

  ['un precio NEGATIVO no es valido nunca: ni en la venta con factura, ni en los datos de factura, ni en Registrar Venta (con coma, con "$" o sin nada)', async () => {
    for (const negativo of ['-280000', '-5', '$ -5', '-99,5', '-1.250,50']) {
      const adm = ADM(), a = como(adm);
      await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], FACTURAS: [], VENTAS_ACCESORIOS: [] });
      await a.toca('vender_A01');
      await a.dice(`Ana Perez, Calle 1, 12345678, B, ${negativo}, Efectivo`);
      assert.match(a.texto(), /El precio no es válido/, `venta con factura: ${negativo}`);
      assert.notStrictEqual(sesionDe(adm).estado, 'VENTA_CONF', negativo);
      await a.toca('factura');
      await a.dice(`Ana Perez, Calle 1, 12345678, B, Casco, ${negativo}`);
      assert.match(a.texto(), /El precio no es válido/, `datos de factura: ${negativo}`);
      assert.notStrictEqual(sesionDe(adm).estado, 'FACT_CONF', negativo);
      await a.toca('venta_rapida', 'vr_acc');
      await a.dice(`Juan Perez, Casco, ${negativo}, Efectivo`);
      assert.match(a.texto(), /El precio no es válido/, `Registrar Venta: ${negativo}`);
      assert.notStrictEqual(sesionDe(adm).estado, 'VR_CONF', negativo);
      assert.strictEqual(sim.filas('FACTURAS').length + sim.filas('VENTAS_ACCESORIOS').length, 0, 'no se anota nada');
    }
  }],

  ['un precio que no es numero sigue rechazado (con coma o sin ella, o solo el signo $)', async () => {
    for (const malo of ['abc', '$', '--5', '12a,5', '12 34', '1 5000']) {
      const adm = ADM(), a = como(adm);
      await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })] });
      await a.toca('vender_A01');
      await a.dice(`Ana Perez, Calle 1, 12345678, B, ${malo}, Efectivo`);
      assert.match(todo(a), /precio no es válido|Faltan datos/, malo);
      assert.notStrictEqual(sesionDe(adm).estado, 'VENTA_CONF', malo);
    }
  }],
]);
