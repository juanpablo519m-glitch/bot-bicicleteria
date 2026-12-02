'use strict';
// El bot de la bicicleteria, lado VENTAS Y FACTURAS: la venta rapida de un producto (desde su ficha), la venta con factura, "Registrar Venta"
// sin producto, y los datos de factura sueltos; mas agregar o cambiar la foto de un producto. Telegram y la planilla de mentira
// (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/handlers-ventas.test.js
const { sim, assert, axios, cache, persona, bici, acc, cuadro, sesion, porSerie, stockDe, sesionDe, como, todo, conAxios, conConsola } = require('./ayudas');

const ventasB = () => sim.filas('VENTAS_BICICLETAS');
const ventasA = () => sim.filas('VENTAS_ACCESORIOS');
const facturas = () => sim.filas('FACTURAS');
const CLIENTE = 'Ana Perez, Calle 1, 12345678, B, 280000, Efectivo, ana@example.invalid, 1155550000';

sim.correr([
  ['VENTA RAPIDA desde la ficha: pide nombre y forma de pago, confirma y recien ahi baja el stock (de 5 a 4); queda en VENTAS del tipo que es y con el operador', async () => {
    const op = persona('operador'), o = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [] });
    await o.toca('vrap_A01');
    assert.match(o.texto(), /⚡ <b>Venta rápida<\/b>\n📦 Bell Casco Sport\n💰 Precio sugerido: \$15\.000/);
    assert.strictEqual(stockDe('A01'), 5);
    await o.dice('Juan Pérez, Efectivo, 3 cuotas');
    assert.match(o.texto(), /Confirmar venta rápida:<\/b>\n\n📦 Bell Casco Sport\n👤 Juan Pérez\n💰 \$15\.000 — Efectivo, 3 cuotas/);
    assert.deepStrictEqual(o.botones(), ['vrap_ok_A01', 'main_menu']);
    assert.strictEqual(stockDe('A01'), 5, 'hasta confirmar, el stock no se toca');
    await o.toca('vrap_ok_A01');
    assert.match(o.texto(), /Venta rápida registrada<\/b>\n\n📦 Bell Casco Sport\n👤 Juan Pérez\n💰 \$15\.000 — Efectivo, 3 cuotas/);
    assert.deepStrictEqual(o.botones(), ['stock', 'main_menu']);
    assert.strictEqual(stockDe('A01'), 4);
    assert.deepStrictEqual(ventasA().map(v => [v.nombre, v.descripcion, String(v.precio), v.forma_pago, v.operador]), [['Juan Pérez', 'Bell Casco Sport', '15000', 'Efectivo, 3 cuotas', op.nombre]]);
  }],

  ['VENTA RAPIDA de la ultima unidad: queda "vendido"; una bici o un cuadro va a VENTAS_BICICLETAS; sin precio cargado dice "sin precio"', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 }), cuadro({ numero_serie: 'C01', precio_max: '' }), acc({ numero_serie: 'A01', tipo: '', precio_max: 0, estado_unidad: '', stock_actual: 2 })], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    await j.toca('vrap_B01');
    await j.dice('Beto, Debito');
    await j.toca('vrap_ok_B01');
    assert.deepStrictEqual([stockDe('B01'), porSerie().B01.estado_unidad], [0, 'vendido']);
    await j.toca('vrap_C01');
    assert.match(j.texto(), /Precio sugerido: sin precio cargado/);
    await j.dice('Carla, Efectivo');
    assert.match(j.texto(), /💰 sin precio — Efectivo/);
    await j.toca('vrap_ok_C01');
    assert.match(j.texto(), /💰 sin precio — Efectivo/);
    assert.deepStrictEqual(ventasB().map(v => [v.nombre, String(v.precio)]), [['Beto', '300000'], ['Carla', '']]);
    // un accesorio sin tipo cargado y sin estado: va a accesorios, y sigue "disponible"
    await j.toca('vrap_A01');
    await j.dice('Dora, Efectivo');
    await j.toca('vrap_ok_A01');
    assert.deepStrictEqual([stockDe('A01'), porSerie().A01.estado_unidad], [1, 'disponible']);
    assert.strictEqual(ventasA().length, 1);
  }],

  ['VENTA RAPIDA: un producto que no existe o que ya se vendio no se vende; faltan datos se avisa; sin confirmar no pasa nada', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 0, estado_unidad: 'vendido' }), bici({ numero_serie: 'B02', marca: '', modelo: '', rodado: '', talle: '', color: '', stock_actual: 1 })] });
    await j.toca('vrap_NO-ESTA');
    assert.match(j.texto(), /Producto no encontrado/);
    await j.toca('vrap_B01');
    assert.match(j.texto(), /Sin stock: <b>Raleigh Mojave 2\.0<\/b> \(B01\) ya figura vendida o sin unidades\. No registré ninguna venta/);
    await j.toca('vrap_B02');
    await j.dice('Solo nombre');
    assert.match(j.texto(), /Mandá nombre y forma de pago separados por coma/);
    assert.strictEqual(sesionDe(jp).estado, 'VRAP_DATA');
    // el boton de confirmar de una venta que no esta abierta
    await j.toca('vrap_ok_B02');
    assert.match(j.texto(), /^⚠️ Esa confirmación ya no está abierta \(ya se hizo, o se cerró\)\. Antes de cargar la venta de nuevo, fijate en VENTAS que no esté\.$/);
    assert.strictEqual(stockDe('B02'), 1);
  }],

  ['VENTA RAPIDA: el "Confirmar" de otra venta no vende ese producto con los datos de la abierta; sin numero en el boton usa el de la venta abierta; producto o stock que cambiaron se avisan', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [acc({ numero_serie: 'A01', stock_actual: 3 }), acc({ numero_serie: 'A02', modelo: 'Luz', stock_actual: 3 })], VENTAS_ACCESORIOS: [] });
    await j.toca('vrap_A01');
    await j.dice('Ana, Efectivo');
    await j.toca('vrap_ok_A02');
    assert.match(j.texto(), /Ese botón es de una venta anterior \(<b>A02<\/b>\)\. La venta abierta ahora es la de <b>Bell Casco Sport<\/b>/);
    assert.strictEqual(stockDe('A02'), 3);
    await j.toca('vrap_ok');                                           // un boton sin numero: vale el de la venta abierta
    assert.strictEqual(stockDe('A01'), 2);
    // la venta abierta de un producto que desaparecio de STOCK
    await sim.planilla({ USUARIOS: [jp], SESIONES: [sesion(jp, 'VRAP_CONF', { numero_serie: 'FANTASMA', descripcion: 'Algo', nombre: 'Ana', forma_pago: 'Efectivo', precio: 0 })] });
    await j.toca('vrap_ok_FANTASMA');
    assert.match(j.texto(), /No se encontró el producto/);
    // y una que se vendio mientras tanto
    await sim.planilla({ USUARIOS: [jp], STOCK: [acc({ numero_serie: 'A01', stock_actual: 0, estado_unidad: 'vendido' })], SESIONES: [sesion(jp, 'VRAP_CONF', { numero_serie: 'A01', descripcion: 'Casco', nombre: 'Ana', forma_pago: 'Efectivo', precio: 5000 })], VENTAS_ACCESORIOS: [] });
    await j.toca('vrap_ok_A01');
    assert.match(j.texto(), /Sin stock/);
    assert.strictEqual(ventasA().length, 0);
    // y un descripcion vacia en el aviso de "otra venta"
    await sim.planilla({ USUARIOS: [jp], SESIONES: [sesion(jp, 'VRAP_CONF', { numero_serie: 'A01', nombre: 'Ana', forma_pago: 'x', precio: 0 })] });
    await j.toca('vrap_ok_A09');
    assert.match(j.texto(), /La venta abierta ahora es la de <b>otro producto<\/b>/);
  }],

  ['VENTA con factura: datos del cliente (con o sin DNI en su lugar), confirmacion, y al confirmar baja el stock, queda la FACTURA pendiente y la venta', async () => {
    const op = persona('operador'), o = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], FACTURAS: [], VENTAS_BICICLETAS: [] });
    await o.toca('vender_B01');
    assert.match(o.texto(), /Registrar Venta<\/b>\n📦 Raleigh Mojave 2\.0 R29 T17 Negro\n\nMandame los datos separados por coma:\n<code>Nombre, Domicilio, DNI\/CUIT, Tipo \(A\/B\/C\), Precio \(sugerido: \$300\.000\), Forma de pago, Mail, Teléfono<\/code>/);
    await o.dice('Ana, Calle 1');
    assert.match(o.texto(), /Faltan datos\. Mandame al menos los 6/);
    await o.dice(CLIENTE);
    assert.match(o.texto(), /Confirmar venta:<\/b>\n\n📦 Raleigh Mojave 2\.0 R29 T17 Negro\n👤 Ana Perez\n🏠 Calle 1\n🪪 12345678\n🧾 Factura tipo B\n💵 \$280000 — Efectivo\n📧 ana@example\.invalid\n📞 1155550000/);
    assert.deepStrictEqual(o.botones(), ['venta_ok_B01', 'venta_edit', 'main_menu']);
    assert.strictEqual(stockDe('B01'), 1);
    await o.toca('venta_ok_B01');
    assert.match(o.texto(), /Venta registrada<\/b>\n\n📦 Raleigh Mojave 2\.0 R29 T17 Negro\n👤 Ana Perez\n💵 \$280000 — Efectivo\n\n📋 Factura pendiente en Google Sheets/);
    assert.deepStrictEqual([stockDe('B01'), porSerie().B01.estado_unidad], [0, 'vendido']);
    assert.deepStrictEqual(facturas().map(f => [f.nombre, f.dni_cuit, f.tipo, String(f.precio_venta), f.numero_serie, f.mail, f.factura_realizada]), [['Ana Perez', '12345678', 'B', '280000', 'B01', 'ana@example.invalid', '']]);
    assert.deepStrictEqual(ventasB().map(v => [v.nombre, v.operador]), [['Ana Perez', op.nombre]]);
  }],

  ['VENTA con factura: el nombre con coma (apellido, nombre) se arma solo porque el DNI marca donde termina; sin DNI reconocible se toma el orden de siempre', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' }), acc({ numero_serie: 'A01' })] });
    await j.toca('vender_B01');
    await j.dice('Perez, Ana, Calle 1, 20-12345678-9, b, 280000, Efectivo');
    assert.match(j.texto(), /👤 Perez, Ana\n🏠 Calle 1\n🪪 20-12345678-9\n🧾 Factura tipo B\n💵 \$280000 — Efectivo$/);
    await j.toca('venta_edit');
    assert.match(j.texto(), /Datos anteriores:<\/i>\n<code>Perez, Ana, Calle 1, 20-12345678-9, B, 280000, Efectivo, , <\/code>/);
    // sin un DNI de 7-8 digitos o CUIT: el orden fijo
    await j.dice('Ana, Calle 1, sin dni, C, 1.500, Tarjeta');
    assert.match(j.texto(), /👤 Ana\n🏠 Calle 1\n🪪 sin dni\n🧾 Factura tipo C\n💵 \$1500 — Tarjeta/);
    // el DNI en la primera o segunda posicion no cuenta (seria el nombre o el domicilio)
    await j.toca('venta_edit');
    await j.dice('12345678, Calle 1, 99999999, A, 100, Efectivo');
    assert.match(j.texto(), /👤 12345678\n🏠 Calle 1\n🪪 99999999\n🧾 Factura tipo A\n💵 \$100 — Efectivo/);
    // datos de menos al final: un precio vacio no queda en 0 (se vuelve a pedir); con un 0 escrito, la forma de pago queda vacia
    await j.toca('venta_edit');
    await j.dice('Ana, Calle 1, 12345678, B, , ');
    assert.match(j.texto(), /El precio no es válido/);
    await j.dice('Ana, Calle 1, 12345678, B, 0, ');
    assert.match(j.texto(), /El precio no es válido/);   // (24/11, auditoria del stock: un 0 no es un precio)
  }],

  ['VENTA con factura: tipo de factura que no es A, B o C, o precio que no es un numero, no avanza', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })] });
    await j.toca('vender_B01');
    await j.dice('Ana, Calle 1, 12345678, X, 1000, Efectivo');
    assert.match(j.texto(), /El tipo de factura debe ser A, B o C/);
    await j.dice('Ana, Calle 1, 12345678, B, mucho, Efectivo');
    assert.match(j.texto(), /El precio no es válido/);
    await j.dice('Ana, Calle 1, 12345678, B, -5, Efectivo');
    assert.match(j.texto(), /El precio no es válido/);
    assert.strictEqual(sesionDe(jp).estado, 'VENTA_DATA');
    assert.strictEqual(facturas().length, 0);
  }],

  ['VENTA con factura: producto que no existe o sin stock no se abre; sin precio sugerido no lo ofrece; "Editar" sin el producto tampoco lo muestra', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 0, estado_unidad: 'vendido' }), bici({ numero_serie: 'B02', precio_max: '', marca: 'Sin', modelo: '', rodado: '', talle: '', color: '' })] });
    await j.toca('vender_NO-ESTA');
    assert.match(j.texto(), /Producto no encontrado/);
    await j.toca('vender_B01');
    assert.match(j.texto(), /Sin stock/);
    await j.toca('vender_B02');
    assert.match(j.texto(), /📦 Sin\n/);
    assert.doesNotMatch(j.texto(), /sugerido/);
    await j.dice('Ana, Calle 1, 12345678, B, 100, Efectivo');
    await sim.planilla({ USUARIOS: [jp], SESIONES: [sesion(jp, 'VENTA_CONF', { numero_serie: 'FANTASMA', descripcion: 'Algo', nombre: 'Ana', domicilio: 'x', dni_cuit: '1', tipo: 'B', precio: '10', forma_pago: 'Efectivo' })] });
    await j.toca('venta_edit');
    assert.doesNotMatch(j.texto(), /sugerido/);
    assert.match(j.texto(), /Datos anteriores:<\/i>\n<code>Ana, x, 1, B, 10, Efectivo, , <\/code>/);
  }],

  ['VENTA con factura: confirmar dos veces, con el boton de otra venta, o de algo que se vendio / desaparecio, no vende dos veces', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], FACTURAS: [], VENTAS_BICICLETAS: [] });
    await j.toca('vender_B01');
    await j.dice(CLIENTE);
    await j.toca('venta_ok_B01', 'venta_ok_B01');
    assert.match(j.texto(), /^ℹ️ Eso ya está hecho: la venta con factura de Raleigh Mojave 2\.0 R29 T17 Negro a Ana Perez terminó a las \d{2}:\d{2}:\d{2}\. No lo hago de nuevo\.$/);   // (ronda 7: el Confirmar viejo dice que ya esta)
    assert.strictEqual(facturas().length, 1);
    // el boton sin numero (venta_ok a secas) vale el de la venta abierta
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 2 })], FACTURAS: [], SESIONES: [sesion(jp, 'VENTA_CONF', { numero_serie: 'B01', descripcion: 'Mojave', nombre: 'Ana', domicilio: 'x', dni_cuit: '1', tipo: 'B', precio: '10', forma_pago: 'Efectivo', mail: '', telefono: '' })] });
    await j.toca('venta_ok');
    assert.strictEqual(stockDe('B01'), 1);
    assert.strictEqual(porSerie().B01.estado_unidad, 'disponible', 'queda a la venta mientras haya unidades');
    // otra venta
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })], SESIONES: [sesion(jp, 'VENTA_CONF', { numero_serie: 'B01', descripcion: 'Mojave', nombre: 'Ana', precio: '1' })] });
    await j.toca('venta_ok_B09');
    assert.match(j.texto(), /Ese botón es de una venta anterior \(<b>B09<\/b>\)/);
    // el producto ya no esta
    await sim.planilla({ USUARIOS: [jp], SESIONES: [sesion(jp, 'VENTA_CONF', { numero_serie: 'FANTASMA', descripcion: 'Mojave', nombre: 'Ana', precio: '1' })] });
    await j.toca('venta_ok_FANTASMA');
    assert.match(j.texto(), /No se encontró el producto en stock\. Recargá los datos/);
    assert.strictEqual(sesionDe(jp).estado, '');
    // se vendio mientras tanto
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 0, estado_unidad: 'vendido' })], FACTURAS: [], SESIONES: [sesion(jp, 'VENTA_CONF', { numero_serie: 'B01', descripcion: 'Mojave', nombre: 'Ana', precio: '1' })] });
    await j.toca('venta_ok_B01');
    assert.match(j.texto(), /Sin stock/);
    assert.strictEqual(facturas().length, 0);
    // una venta abierta sin numero de serie guardado y el boton con serie: vale el del boton
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], FACTURAS: [], VENTAS_BICICLETAS: [], SESIONES: [sesion(jp, 'VENTA_CONF', { descripcion: 'Mojave', nombre: 'Ana', precio: '1' })] });
    await j.toca('venta_ok_B01');
    assert.strictEqual(stockDe('B01'), 0);
    // y un accesorio / cuadro / sin tipo, para la hoja de ventas
    await sim.planilla({ USUARIOS: [jp], STOCK: [cuadro({ numero_serie: 'C01', estado_unidad: '' }), acc({ numero_serie: 'A01', tipo: '' })], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [], FACTURAS: [] });
    await j.toca('vender_C01');
    await j.dice('Ana, Calle 1, 12345678, B, 10, Efectivo');
    await j.toca('venta_ok_C01');
    await j.toca('vender_A01');
    await j.dice('Ana, Calle 1, 12345678, B, 10, Efectivo');
    await j.toca('venta_ok_A01');
    assert.deepStrictEqual([ventasB().length, ventasA().length], [1, 1]);
  }],

  ['REGISTRAR VENTA (sin producto): accesorio o bici, datos separados por coma (la forma de pago puede llevar comas), confirmar, editar; NO toca el stock', async () => {
    const op = persona('operador'), o = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ stock_actual: 5 })], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
    await o.toca('venta_rapida');
    assert.deepStrictEqual(o.botones(), ['vr_acc', 'vr_bici', 'main_menu']);
    await o.toca('vr_bici');
    assert.match(o.texto(), /Venta de bicicleta<\/b>/);
    await o.dice('Ana, Mojave usada');
    assert.match(o.texto(), /Faltan datos\. Necesito: Nombre cliente, Descripción, Precio, Forma de pago/);
    await o.dice('Ana, Mojave usada, mucho, Efectivo');
    assert.match(o.texto(), /El precio no es válido/);
    await o.dice('Ana, Mojave usada, 120.000, Efectivo, 2 cuotas, sin interes');
    assert.match(o.texto(), /Confirmar venta:<\/b>\n\n👤 Ana\n📦 Mojave usada\n💵 \$120000 — Efectivo, 2 cuotas, sin interes/);
    await o.toca('vr_edit');
    assert.match(o.texto(), /Editar venta<\/b>[\s\S]*Datos anteriores:<\/i>\n<code>Ana, Mojave usada, 120000, Efectivo, 2 cuotas, sin interes<\/code>/);
    await o.dice('Ana, Mojave usada, 100000, Efectivo');
    await o.toca('vr_ok');
    assert.match(o.texto(), /Venta registrada<\/b>\n👤 Ana\n📦 Mojave usada\n💵 \$100000 — Efectivo/);
    assert.deepStrictEqual(o.botones(), ['venta_rapida', 'main_menu']);
    assert.deepStrictEqual(ventasB().map(v => [v.nombre, String(v.precio), v.operador]), [['Ana', '100000', op.nombre]]);
    assert.strictEqual(stockDe('A01'), 5, 'esta venta no tiene producto: no toca el stock');
    await o.toca('vr_acc');
    await o.dice('Beto, Casco, 5000, Efectivo');
    await o.toca('vr_ok');
    assert.strictEqual(ventasA().length, 1);
  }],

  ['FACTURA suelta (Cargar Datos Factura): datos de 6 a 8 campos, el DNI marca el nombre con coma, y se guarda pendiente de realizar; precio y tipo se controlan', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], FACTURAS: [] });
    await j.toca('factura');
    assert.match(j.texto(), /Datos para factura<\/b>/);
    await j.dice('Ana, Calle 1');
    assert.match(j.texto(), /Faltan datos\. Mandá al menos los 6 campos/);
    await j.dice('Juan García, Av. Corrientes 123, 20-12345678-9, B, Trek Mountain Pro 29, 150000, juan@example.invalid, 1155667788');
    assert.match(j.texto(), /Confirmar datos:<\/b>\nCliente: Juan García\nDomicilio: Av\. Corrientes 123\nDNI\/CUIT: 20-12345678-9\nTipo: B\nDescripción: Trek Mountain Pro 29\nPrecio: \$150000\nMail: juan@example\.invalid\nTeléfono: 1155667788/);
    await j.toca('fact_ok');
    assert.match(j.texto(), /Datos de factura guardados/);
    assert.deepStrictEqual(facturas().map(f => [f.nombre, f.tipo, f.descripcion_producto, String(f.precio_venta), f.mail, String(f.telefono), f.factura_realizada]), [['Juan García', 'B', 'Trek Mountain Pro 29', '150000', 'juan@example.invalid', '1155667788', '']]);
    // nombre con coma y sin mail ni telefono
    await j.toca('factura');
    await j.dice('Perez, Ana, Calle 1, 12345678, c, Trek, 1.000');
    assert.match(j.texto(), /Cliente: Perez, Ana\nDomicilio: Calle 1\nDNI\/CUIT: 12345678\nTipo: C\nDescripción: Trek\nPrecio: \$1000$/);
    await j.toca('fact_ok');
    // sin un DNI reconocible: el orden fijo, con mail y telefono al final
    await j.toca('factura');
    await j.dice('Ana, Calle 1, sin dni, A, Trek, 500, a@example.invalid, 123');
    assert.match(j.texto(), /Cliente: Ana\nDomicilio: Calle 1\nDNI\/CUIT: sin dni\nTipo: A\nDescripción: Trek\nPrecio: \$500\nMail: a@example\.invalid\nTeléfono: 123/);
    // un precio vacio no queda en 0: se vuelve a pedir; con un 0 escrito vale
    await j.toca('factura');
    await j.dice('Ana, Calle 1, 12345678, B, , ');
    assert.match(j.texto(), /El precio no es válido/);
    await j.dice('Ana, Calle 1, 12345678, B, , 0');
    assert.match(j.texto(), /El precio no es válido/);   // (24/11, auditoria del stock: un 0 no es un precio)
    await j.toca('factura');
    await j.dice('Ana, Calle 1, 12345678, B, Trek, mucho');
    assert.match(j.texto(), /El precio no es válido/);
    await j.dice('Ana, Calle 1, 12345678, Z, Trek, 100');
    assert.match(j.texto(), /El tipo debe ser A, B o C/);
    await j.dice('Ana, Calle 1, 12345678');
    assert.match(j.texto(), /Faltan datos/);
    assert.strictEqual(facturas().length, 2);
    // un dato que falta en el DNI-con-orden: el 4to, 5to y 6to campo vacios
    await j.dice('Ana, Calle 1, 12345678, , , ');
    assert.match(j.texto(), /El tipo debe ser A, B o C/);
  }],

  ['FOTO de un producto: se sube a Drive y en la planilla queda la referencia de Telegram; desde un archivo (png o sin tipo) tambien; sin Drive igual se guarda', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' }), bici({ numero_serie: 'B02', marca: 'Venzo', modelo: '' })] });
    sim.llamadas.length = 0;
    await j.toca('foto_B01');
    assert.match(j.texto(), /Mandame la foto para <b>Raleigh Mojave 2\.0<\/b> \(B01\)/);
    assert.deepStrictEqual(j.botones(), ['ficha_B01']);
    await j.manda({ document: { file_id: 'DOC-PNG', mime_type: 'image/png' } });
    assert.strictEqual(porSerie().B01.foto_url, 'DOC-PNG');
    assert.ok(sim.llamadas.some(l => /upload\/drive/.test(l.url) && /producto_B01_\d+\.png/.test(String(l.body))), 'subio un png');
    assert.match(j.texto(), /Foto guardada para <b>Raleigh Mojave 2\.0<\/b>\.\n🔗 <a href="https:\/\/drive\.example\.invalid\/archivo">Ver en Drive<\/a>/);
    assert.deepStrictEqual(j.botones(), ['ficha_B01', 'main_menu']);
    await j.toca('foto_B02');
    await j.manda({ document: { file_id: 'DOC-SIN-TIPO' } });
    assert.ok(sim.llamadas.some(l => /upload\/drive/.test(l.url) && /producto_B02_\d+\.jpg/.test(String(l.body))), 'sin tipo: jpg');
    assert.match(j.texto(), /Foto guardada para <b>Venzo <\/b>\./);
    // si Telegram no da la ruta del archivo no se sube a Drive, pero la referencia se guarda igual
    await j.toca('foto_B01');
    sim.llamadas.length = 0;
    const post = axios.post;
    await conAxios({ post: async (url, body, ...r) => (/getFile$/.test(url) ? { data: { ok: true, result: {} } } : post(url, body, ...r)) }, () => j.manda({ photo: [{ file_id: 'FOTO-NUEVA' }] }));
    assert.strictEqual(porSerie().B01.foto_url, 'FOTO-NUEVA');
    assert.ok(!sim.llamadas.some(l => /upload\/drive/.test(l.url)));
    assert.doesNotMatch(j.texto(), /Ver en Drive/);
    // y si Drive falla, tambien (el aviso al admin sale por su cuenta)
    await j.toca('foto_B01');
    await conConsola(() => conAxios({ post: async (url, body, ...r) => { if (/upload\/drive/.test(url)) throw new Error('Drive caido'); return post(url, body, ...r); } }, () => j.manda({ photo: [{ file_id: 'FOTO-3' }] })));
    assert.strictEqual(porSerie().B01.foto_url, 'FOTO-3');
    assert.doesNotMatch(j.texto(), /Ver en Drive/);
  }],

  ['FOTO: sin producto no se abre; si lo sacaron de STOCK mientras tanto no se guarda; sin foto (texto, o un boton) pide la imagen; "Cancelar" vuelve a la ficha', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })] });
    await j.toca('foto_NO-ESTA');
    assert.match(j.texto(), /Producto no encontrado/);
    await j.toca('foto_B01');
    await j.dice('hola');
    assert.match(j.texto(), /Necesito una foto\. Enviá la imagen del producto/);
    assert.deepStrictEqual(j.botones(), ['ficha_B01']);
    await j.manda({ sticker: { file_id: 'S' } });                       // un mensaje que no es foto ni archivo
    assert.match(j.texto(), /Necesito una foto/);
    await j.toca('vender_B01');                                         // tocar otro boton NO cae en "necesito una foto"
    assert.match(j.texto(), /Registrar Venta/);
    // el producto desaparecio mientras se mandaba la foto
    await sim.planilla({ USUARIOS: [jp], SESIONES: [sesion(jp, 'FOTO_WAIT', { numero_serie: 'FANTASMA', marca: 'X' })] });
    await j.manda({ photo: [{ file_id: 'F' }] });
    assert.match(j.texto(), /No pude guardar la foto de <b>FANTASMA<\/b> \(no está en STOCK, o Google no contestó\)\. Probá de nuevo/);
  }],
]);
