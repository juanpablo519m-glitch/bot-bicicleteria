'use strict';
// Lo que el revisor de bot-node (23/11/2026, rondas 1 y 2) encontro en los importes y en los nombres, probado con Telegram y la planilla de mentira (tests/simulador.js); todo inventado:
//  - un monto que puede ser centavos O cuotas ("280000, 12, cuotas sin interes", "99, 5, Efectivo", "280000, 12" con la cuenta justa) NO se adivina: se pregunta con los dos
//    importes; cada boton lleva el identificador de SU pregunta y uno viejo o sin pregunta avisa (nada callado);
//  - un precio vacio o que no es un numero normal ("1e5", "0x10", "Infinity", negativo) no se acepta: se vuelve a pedir; no queda en 0;
//  - en la venta, lo que no es un mail ni un telefono despues de la forma de pago va sumado a la forma de pago;
//  - un precio de 1 a 2499 (que el redondeo a 5000 dejaba en "$0") se muestra tal cual en la ficha y en el detalle;
//  - el rodado sale UNA sola vez en el nombre si el modelo ya lo dice ("Loki R27.5", "R 29") y la columna rodado tambien;
//  - la carga manual de productos (factura de proveedor) entiende la coma decimal del precio sin confundirla con el rodado.
// REGLA DE LA CASA: el stock solo cambia cuando un admin APRUEBA. Correr desde bot-node:  node tests/correr.js handlers-importes
const { sim, assert, persona, bici, acc, datosDe, como, sesionDe, todo, botonMonto, elDe } = require('./ayudas');

const ADM = () => persona('administrador');
const sinStockCambiado = (serie, n) => assert.strictEqual(Number(sim.filas('STOCK').find((f) => f.numero_serie === serie).stock_actual), n, 'el stock no se toco');
const YA_NO_ESTA = 'Esa pregunta ya no está: escribí los datos de nuevo.';
const alta = async (adm, extra = {}) => sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], FACTURAS: [], VENTAS_ACCESORIOS: [], ...extra });

sim.correr([
  ['VENTA CON FACTURA con un monto dudoso ("280000, 12, cuotas sin interes"): se PREGUNTA con los dos importes, no se anota nada y la sesion espera la respuesta', async () => {
    const adm = ADM(), a = como(adm);
    await alta(adm);
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 280000, 12, cuotas sin interes');
    assert.match(a.texto(), /No estoy seguro del monto/);
    assert.match(a.texto(), /Ana Perez, Calle 1, 12345678, B, 280000, 12, cuotas sin interes/, 'repite lo que escribio');
    assert.match(a.texto(), /\$280000,12 — el 12 son los centavos/);
    assert.match(a.texto(), /\$280000 — el 12 es otro dato/);
    const id = datosDe(adm).montoDuda.id;
    assert.match(id, /^[0-9a-z]+$/);
    assert.deepStrictEqual(a.botones(), [`monto_junto_${id}`, `monto_suelto_${id}`, 'main_menu']);
    assert.strictEqual(datosDe(adm).montoDuda.texto, 'Ana Perez, Calle 1, 12345678, B, 280000, 12, cuotas sin interes');
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_DATA', 'sigue esperando los datos');
    assert.deepStrictEqual(sim.filas('FACTURAS').concat(sim.filas('VENTAS_ACCESORIOS')), [], 'no se anota nada');
    sinStockCambiado('A01', 5);
  }],

  ['VENTA CON FACTURA: elige "centavos" (junto) y sigue con el importe unido; elige "otro dato" (suelto) y el 5 queda donde lo escribio, y "Efectivo" (que no es un mail) se suma a la forma de pago', async () => {
    const adm = ADM(), a = como(adm);
    await alta(adm);
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 1099, 5, Efectivo');
    await a.toca(botonMonto(a, 'junto'));
    let d = datosDe(adm);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF', a.texto());
    assert.deepStrictEqual([d.precio, d.forma_pago, d.mail, d.nombre, d.numero_serie], ['1099.5', 'Efectivo', '', 'Ana Perez', 'A01']);
    assert.ok(!('montoDuda' in d), 'la duda no queda en la venta');
    assert.match(a.texto(), /💵 \$1099,5 — Efectivo/);
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 1099, 5, Efectivo');
    await a.toca(botonMonto(a, 'suelto'));
    d = datosDe(adm);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF', a.texto());
    assert.deepStrictEqual([d.precio, d.forma_pago, d.mail], ['1099', '5, Efectivo', '']);   // lo que no es un mail ni un telefono, a la forma de pago (como la venta rapida)
    assert.match(a.texto(), /💵 \$1099 — 5, Efectivo/);
    assert.doesNotMatch(a.texto(), /📧/);
    assert.ok(!('montoDuda' in d));
    sinStockCambiado('A01', 5);
  }],

  ['VENTA CON FACTURA: un mail y un telefono de verdad quedan en su lugar; un campo que no es ni lo uno ni lo otro va a la forma de pago', async () => {
    const adm = ADM(), a = como(adm);
    await alta(adm);
    for (const [linea, forma, mail, tel] of [
      ['Ana Perez, Calle 1, 12345678, B, 280000, Visa, ana@example.invalid, 1155550000', 'Visa', 'ana@example.invalid', '1155550000'],
      ['Ana Perez, Calle 1, 12345678, B, 280000, Visa, 1155550000', 'Visa', '', '1155550000'],
      ['Ana Perez, Calle 1, 12345678, B, 280000, Visa, 3 cuotas, 1155550000', 'Visa, 3 cuotas', '', '1155550000'],
      ['Ana Perez, Calle 1, 12345678, B, 280000, Visa, sin interes', 'Visa, sin interes', '', ''],
    ]) {
      await a.toca('vender_A01');
      await a.dice(linea);
      const d = datosDe(adm);
      assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF', `${linea}: ${a.texto()}`);
      assert.deepStrictEqual([d.forma_pago, d.mail, d.telefono], [forma, mail, tel], linea);
    }
  }],

  ['VENTA CON FACTURA: dos importes de siete cifras: se pregunta cual es el precio, el segundo no se guarda callado como telefono', async () => {
    const adm = ADM(), a = como(adm);
    await alta(adm);
    for (const linea of ['3000000, 2800000, Efectivo', '3000000, Efectivo, 2800000']) {
      await a.toca('vender_A01');
      await a.dice(`Ana Perez, Calle 1, 12345678, B, ${linea}`);
      assert.match(a.texto(), /¿Cuál es el precio\?/, linea);
      assert.notStrictEqual(sesionDe(adm).estado, 'VENTA_CONF', linea);
    }
  }],

  ['VENTA CON FACTURA: si en vez de elegir escribe los datos de nuevo, se toman esos (la pregunta vieja no estorba ni queda guardada)', async () => {
    const adm = ADM(), a = como(adm);
    await alta(adm);
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 1099, 5, Efectivo');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 1099, Efectivo');
    const d = datosDe(adm);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF');
    assert.deepStrictEqual([d.precio, d.forma_pago], ['1099', 'Efectivo']);
    assert.ok(!('montoDuda' in d));
  }],

  ['los botones de la pregunta del monto: sin pregunta abierta, de otra pregunta o de una venta que ya siguio, CONTESTAN que la pregunta ya no esta (nada callado) y no tocan nada', async () => {
    const adm = ADM(), a = como(adm);
    await alta(adm);
    // 1) sin ninguna venta abierta
    await a.toca('monto_junto_abc');
    assert.strictEqual(a.texto(), YA_NO_ESTA);
    await a.toca('monto_suelto_abc');
    assert.strictEqual(a.texto(), YA_NO_ESTA);
    // 2) con la venta abierta pero sin pregunta
    await a.toca('vender_A01');
    await a.toca('monto_junto_abc');
    assert.strictEqual(a.texto(), YA_NO_ESTA);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_DATA');
    // 3) con una pregunta abierta, el boton de OTRA pregunta (otro identificador)
    await a.dice('Ana Perez, Calle 1, 12345678, B, 1099, 5, Efectivo');
    const id = datosDe(adm).montoDuda.id;
    const viejo = botonMonto(a, 'junto');   // (el boton de ESTA pregunta, antes de que un aviso lo tape)
    await a.toca(`monto_junto_${id}x`);
    assert.strictEqual(a.texto(), YA_NO_ESTA);
    await a.toca('monto_suelto_');
    assert.strictEqual(a.texto(), YA_NO_ESTA);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_DATA', 'la pregunta sigue abierta');
    assert.strictEqual(datosDe(adm).montoDuda.id, id);
    // 4) la venta ya siguio (la pregunta se contesto): el boton viejo avisa
    await a.toca(viejo);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF');
    await a.toca(viejo);
    assert.strictEqual(a.texto(), YA_NO_ESTA);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF');
    assert.strictEqual(datosDe(adm).precio, '1099.5');
    assert.deepStrictEqual(sim.filas('FACTURAS').concat(sim.filas('VENTAS_ACCESORIOS')), []);
    // 5) en otro flujo con estado propio (datos de factura), tampoco hace nada raro
    await a.toca('factura');
    await a.toca(viejo);
    assert.strictEqual(a.texto(), YA_NO_ESTA);
    assert.strictEqual(sesionDe(adm).estado, 'FACT_DATA');
  }],

  ['REGISTRAR VENTA (sin producto) con un monto dudoso ("15000, 3, cuotas"): pregunta; "centavos" lo une, "otro dato" deja las cuotas en la forma de pago (con sus comas)', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], VENTAS_ACCESORIOS: [] });
    await a.toca('venta_rapida', 'vr_acc');
    await a.dice('Juan Perez, Casco, 15000, 3, cuotas');
    assert.match(a.texto(), /No estoy seguro del monto/);
    assert.match(a.texto(), /\$15000,3 — el 3 son los centavos/);
    assert.match(a.texto(), /\$15000 — el 3 es otro dato/);
    const id = datosDe(adm).montoDuda.id;
    assert.deepStrictEqual(a.botones(), [`monto_junto_${id}`, `monto_suelto_${id}`, 'main_menu']);
    assert.strictEqual(sesionDe(adm).estado, 'VR_DATA');
    assert.deepStrictEqual(sim.filas('VENTAS_ACCESORIOS'), []);
    await a.toca(botonMonto(a, 'suelto'));
    let d = datosDe(adm);
    assert.strictEqual(sesionDe(adm).estado, 'VR_CONF', a.texto());
    assert.deepStrictEqual([d.nombre, d.descripcion, d.precio, d.forma_pago, d.tipo], ['Juan Perez', 'Casco', '15000', '3, cuotas', 'accesorio']);
    assert.ok(!('montoDuda' in d));
    await a.toca('vr_edit');
    await a.dice('Juan Perez, Casco, 15000, 3, cuotas');
    await a.toca(botonMonto(a, 'junto'));
    d = datosDe(adm);
    assert.strictEqual(sesionDe(adm).estado, 'VR_CONF', a.texto());
    assert.deepStrictEqual([d.precio, d.forma_pago], ['15000.3', 'cuotas']);
    await a.toca('vr_ok');
    assert.deepStrictEqual(sim.filas('VENTAS_ACCESORIOS').map((f) => [f.precio, f.forma_pago]), [['15000,3', 'cuotas']]);
  }],

  ['CUENTA JUSTA DE CAMPOS: una "forma de pago" que es solo cifras ("12", "5") no es forma de pago: se pregunta, en la venta con factura y en Registrar Venta', async () => {
    const adm = ADM(), a = como(adm);
    await alta(adm);
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 280000, 12');
    assert.match(a.texto(), /No estoy seguro del monto/);
    assert.match(a.texto(), /\$280000,12 — el 12 son los centavos/);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_DATA');
    await a.toca(botonMonto(a, 'suelto'));    // el 12 es otro dato: no es una forma de pago conocida, asi que pregunta con que pago
    assert.match(a.texto(), /No conozco «12» como forma de pago/);
    await a.toca(elDe(a, /Dejarla como la escribí/));
    assert.deepStrictEqual([sesionDe(adm).estado, datosDe(adm).precio, datosDe(adm).forma_pago], ['VENTA_CONF', '280000', '12']);
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 280000, 12');
    await a.toca(botonMonto(a, 'junto'));     // centavos y sin forma de pago: faltan datos (no se inventa una)
    assert.match(a.texto(), /Faltan datos/);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_DATA');
    await a.toca('venta_rapida', 'vr_acc');
    await a.dice('Cliente, Casco, 5000, 12');
    assert.match(a.texto(), /No estoy seguro del monto/);
    assert.match(a.texto(), /\$5000,12 — el 12 son los centavos/);
    await a.toca(botonMonto(a, 'suelto'));
    await a.toca(elDe(a, /Dejarla como la escribí/));
    assert.deepStrictEqual([sesionDe(adm).estado, datosDe(adm).precio, datosDe(adm).forma_pago], ['VR_CONF', '5000', '12']);
    assert.deepStrictEqual(sim.filas('FACTURAS').concat(sim.filas('VENTAS_ACCESORIOS')), []);
  }],

  ['lo que NO es dudoso no pregunta: datos de factura (el mail y el telefono van despues), un mail o un telefono despues del numero suelto, un precio escrito con punto decimal', async () => {
    const adm = ADM(), a = como(adm);
    await alta(adm);
    await a.toca('factura');
    await a.dice('Ana Perez, Calle 1, 12345678, B, Casco, 280000, 12');
    assert.strictEqual(sesionDe(adm).estado, 'FACT_CONF', a.texto());
    assert.strictEqual(datosDe(adm).precio, '280000.12');
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 280000, 12 cuotas, ana@example.invalid');
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_CONF', a.texto());
    assert.deepStrictEqual([datosDe(adm).precio, datosDe(adm).forma_pago, datosDe(adm).mail], ['280000', '12 cuotas', 'ana@example.invalid']);
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 99.5, Efectivo');
    assert.deepStrictEqual([sesionDe(adm).estado, datosDe(adm).precio, datosDe(adm).forma_pago], ['VENTA_CONF', '99.5', 'Efectivo']);
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 1.250, Efectivo');
    assert.deepStrictEqual([sesionDe(adm).estado, datosDe(adm).precio], ['VENTA_CONF', '1250']);
    await a.toca('venta_rapida', 'vr_acc');
    await a.dice('Juan Perez, Casco, 1250.50, Efectivo');
    assert.deepStrictEqual([sesionDe(adm).estado, datosDe(adm).precio], ['VR_CONF', '1250.50']);
    assert.doesNotMatch(todo(a), /No estoy seguro del monto/);
  }],

  ['un precio VACIO no queda en 0: se vuelve a pedir (venta con factura, Registrar Venta y datos de factura); un 0 escrito tampoco (no es un precio)', async () => {
    const adm = ADM(), a = como(adm);
    await alta(adm);
    await a.toca('vender_A01');
    await a.dice('Ana Perez, Calle 1, 12345678, B, , Efectivo');
    assert.match(a.texto(), /El precio no es válido/);
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_DATA');
    await a.dice('Ana Perez, Calle 1, 12345678, B, 0, Efectivo');
    assert.match(a.texto(), /El precio no es válido/);   // (un 0 no es un precio: una venta a $0 es un error de tipeo)
    assert.strictEqual(sesionDe(adm).estado, 'VENTA_DATA');
    await a.toca('venta_rapida', 'vr_acc');
    await a.dice('Juan Perez, Casco, , Efectivo');   // (los campos vacios no cuentan: faltan datos, no se anota un 0)
    assert.match(a.texto(), /Faltan datos/);
    assert.strictEqual(sesionDe(adm).estado, 'VR_DATA');
    await a.dice('Juan Perez, Casco, , Efectivo, Visa');   // (queda "Efectivo" de precio)
    assert.match(a.texto(), /El precio no es válido/);
    await a.dice('Juan Perez, Casco, ');
    assert.match(a.texto(), /Faltan datos/);
    await a.toca('factura');
    await a.dice('Ana Perez, Calle 1, 12345678, B, Casco, ');
    assert.match(a.texto(), /El precio no es válido/);
    assert.strictEqual(sesionDe(adm).estado, 'FACT_DATA');
    await a.dice('Ana Perez, Calle 1, 12345678, B, Casco');
    assert.match(a.texto(), /Faltan datos/);
    await a.dice('Ana Perez, Calle 1, 12345678, B, Casco, 0');
    assert.match(a.texto(), /El precio no es válido/);   // (24/11, auditoria del stock: un 0 no es un precio)
    assert.strictEqual(sesionDe(adm).estado, 'FACT_DATA');
    assert.deepStrictEqual(sim.filas('FACTURAS').concat(sim.filas('VENTAS_ACCESORIOS')), [], 'no se anota nada sin confirmar');
  }],

  ['un precio que no es un numero normal ("1e5", "0x10", "Infinity", negativo) no se acepta en ningun lado: se vuelve a pedir', async () => {
    for (const raro of ['1e5', '1E5', '0x10', 'Infinity', '-Infinity', 'NaN', '-5', '1.5e3', '12.34.5']) {
      const adm = ADM(), a = como(adm);
      await alta(adm);
      await a.toca('vender_A01');
      await a.dice(`Ana Perez, Calle 1, 12345678, B, ${raro}, Efectivo`);
      assert.match(a.texto(), /El precio no es válido/, `venta con factura: ${raro}`);
      assert.strictEqual(sesionDe(adm).estado, 'VENTA_DATA', raro);
      await a.toca('venta_rapida', 'vr_acc');
      await a.dice(`Juan Perez, Casco, ${raro}, Efectivo`);
      assert.match(a.texto(), /El precio no es válido/, `Registrar Venta: ${raro}`);
      await a.toca('factura');
      await a.dice(`Ana Perez, Calle 1, 12345678, B, Casco, ${raro}`);
      assert.match(a.texto(), /El precio no es válido/, `datos de factura: ${raro}`);
      assert.deepStrictEqual(sim.filas('FACTURAS').concat(sim.filas('VENTAS_ACCESORIOS')), []);
    }
  }],

  ['CARGA MANUAL de productos: el precio con coma decimal ("150.000,50") queda entero y NO se come el rodado; sin coma decimal, precio y rodado como siempre', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], COMPRAS: [] });
    await a.toca('fact_prov_texto');
    await a.dice('bicicleta, Raleigh, Mojave, 2, 150.000,50, 29\naccesorio, Bell, Casco, 3, 15000, \naccesorio, Bell, Luz, 2, 99,5,\nbicicleta, Giant, Talon, 1, 2500, 26\nbicicleta, Giant, Atx, 1, 1.250, 50, 27.5');
    assert.strictEqual(a.texto(), '📦 <b>5 producto(s) a cargar:</b>\n\n'
      + '1. <b>Raleigh Mojave</b> (bicicleta) R29\n   2u × $150000,50\n\n'
      + '2. <b>Bell Casco</b> (accesorio)\n   3u × $15000\n\n'
      + '3. <b>Bell Luz</b> (accesorio)\n   2u × $99,5\n\n'
      + '4. <b>Giant Talon</b> (bicicleta) R26\n   1u × $2500\n\n'
      + '5. <b>Giant Atx</b> (bicicleta) R27.5\n   1u × $1250,50\n\n¿Dónde ingresan estos productos?');
    await a.toca('fprov_local', 'fprov_ok');
    assert.deepStrictEqual(sim.filas('COMPRAS').map((f) => [f.modelo, f.precio_unitario, f.rodado]), [['Mojave', '150000,50', '29'], ['Casco', '15000', ''], ['Luz', '99,5', ''], ['Talon', '2500', '26'], ['Atx', '1250,50', '27.5']]);
  }],

  ['FICHA y DETALLE: un precio de 1 a 2499 (el redondeo a 5000 lo dejaba en "$0") se muestra tal cual; uno normal, redondeado; sin precio, "-" y "n/n"', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [
      bici({ numero_serie: 'P1', marca: 'Chica', modelo: 'Barata', precio_max: 1100, precio_min: 900 }),
      bici({ numero_serie: 'P2', marca: 'Normal', modelo: 'Cara', precio_max: 302000, precio_min: 250000 }),
      bici({ numero_serie: 'P3', marca: 'Sin', modelo: 'Precio', precio_max: '', precio_min: 0 }),
    ] });
    await a.toca('prod_P1');
    assert.match(a.texto(), /💰 Precio: \$1\.100 \| Mín: \$900\n?/);
    await a.toca('ficha_P1');
    assert.match(a.texto(), /💰 Precio máx: \$1\.100 \| Mín: \$900\n/);
    await a.toca('prod_P2');
    assert.match(a.texto(), /💰 Precio: \$300\.000 \| Mín: \$250\.000/);
    await a.toca('ficha_P2');
    assert.match(a.texto(), /💰 Precio máx: \$300\.000 \| Mín: \$250\.000\n/);
    await a.toca('prod_P3');
    assert.match(a.texto(), /💰 Precio: - \| Mín: -/);
    await a.toca('ficha_P3');
    assert.match(a.texto(), /💰 Precio máx: n\/n \| Mín: n\/n\n/);
  }],

  ['RODADO UNA SOLA VEZ: con el modelo "Loki R27.5" y la columna rodado 27.5, el detalle, las variantes, la lista y las unidades dicen "R27.5" una vez (y "R 29" con espacio, y "29.0", tambien)', async () => {
    const adm = ADM(), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [
      bici({ numero_serie: 'L1', marca: 'Venzo', modelo: 'Loki R27.5', rodado: '27.5', talle: 'M', color: 'Rojo' }),
      bici({ numero_serie: 'L2', marca: 'Venzo', modelo: 'Loki R27.5', rodado: '27.5', talle: 'M', color: 'Rojo' }),
      bici({ numero_serie: 'Z1', marca: 'Venzo', modelo: 'Zeta r26', rodado: '', talle: 'S', color: 'Azul' }),
      bici({ numero_serie: 'K1', marca: 'Venzo', modelo: 'Kimba', rodado: '29', talle: 'M', color: 'Negro' }),
      bici({ numero_serie: 'G1', marca: 'Venzo', modelo: 'Gamma R 29', rodado: '29', talle: 'M', color: 'Gris' }),
      bici({ numero_serie: 'H1', marca: 'Venzo', modelo: 'Hache r29', rodado: '29.0', talle: 'M', color: 'Gris' }),
    ] });
    await a.toca('prod_L1');
    assert.match(a.texto(), /^📦 <b>Venzo Loki<\/b> R27\.5\n/);
    assert.doesNotMatch(a.texto(), /R27\.5 R27\.5/);
    await a.toca('prod_Z1');
    assert.match(a.texto(), /^📦 <b>Venzo Zeta<\/b> R26\n/, 'sin la columna, el rodado que dice el modelo se muestra una vez, como "R26"');
    await a.toca('prod_G1');
    assert.match(a.texto(), /^📦 <b>Venzo Gamma<\/b> R29\n/, 'R 29 con espacio');
    await a.toca('prod_H1');
    assert.match(a.texto(), /^📦 <b>Venzo Hache<\/b> R29\.0\n/, '29.0 es el mismo rodado que r29');
    await a.toca('stock');
    await a.dice('loki');
    assert.match(a.texto(), /<b>Venzo Loki R27\.5<\/b> — 1 variante\(s\)/);
    assert.doesNotMatch(a.texto(), /R27\.5 R27\.5/);
    await a.dice('venzo');
    const rotulos = a.ultimo().reply_markup.inline_keyboard.flat().map((b) => b.text);
    assert.ok(rotulos.includes('Venzo Loki R27.5 — 2 colores (local)'), rotulos.join(' | '));
    assert.ok(rotulos.includes('Venzo Zeta R26 (local)'), 'sin la columna rodado, el modelo lo dice y sale una vez: ' + rotulos.join(' | '));
    assert.ok(rotulos.includes('Venzo Gamma R29 (local)') && rotulos.includes('Venzo Hache R29.0 (local)'), rotulos.join(' | '));
    assert.ok(!rotulos.some((r) => /R27\.5 R27\.5|R 29|r29/.test(r)), rotulos.join(' | '));
    await a.toca('vgrp_L1');
    assert.match(a.texto(), /<b>Venzo Loki R27\.5 Rojo<\/b> — 2 unidades/);
    assert.doesNotMatch(a.texto(), /R27\.5 R27\.5/);
  }],
]);
