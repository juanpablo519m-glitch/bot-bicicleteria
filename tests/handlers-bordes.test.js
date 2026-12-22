'use strict';
// El bot de la bicicleteria, CASOS DE BORDE: productos con la planilla a medio llenar (sin marca, modelo, tipo, ubicacion ni numero de serie),
// sesiones corruptas, botones armados a mano y datos incompletos. Lo que importa: nada se rompe, no se inventa un dato y el stock no se toca.
// Telegram y la planilla de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/handlers-bordes.test.js
const { sim, assert, axios, cache, processUpdate, persona, bici, acc, mov, factura, sesion, porSerie, stockDe, sesionDe, como, todo, conAxios, conConsola } = require('./ayudas');

const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
/** Productos a medio llenar, como los deja alguien que carga la planilla a mano. */
const huecos = () => [
  bici({ numero_serie: 'N2', marca: '', modelo: '', tipo: '', ubicacion: '', rodado: '', talle: '', color: '', estado_unidad: '', foto_url: 'FOTO-N2' }),
  bici({ numero_serie: 'N3', marca: '', modelo: '', tipo: '', ubicacion: 'local', rodado: '', talle: '', color: '', stock_actual: 0, estado_unidad: 'vendido' }),
  { marca: 'Soloma', tipo: 'accesorio', stock_actual: 1, ubicacion: 'local', estado_unidad: 'disponible' },                              // sin numero de serie
  { marca: 'Sinserie', tipo: 'accesorio', stock_actual: 0, estado_unidad: 'vendido' },                                                   // agotado y sin numero de serie
];

sim.correr([
  ['una busqueda recorre sin romperse los productos sin marca, modelo, tipo ni serie; y los accesorios agotados SIN serie se ofrecen para una entrada', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [...huecos(), bici({ numero_serie: 'B01' })] });
    await j.toca('stock');
    await j.dice('zzzz');
    assert.match(j.texto(), /No encontré "zzzz"/);
    await j.dice('/start');
    await j.toca('movimiento', 'mov_exist', 'mov_e');
    await j.dice('sinserie');
    assert.match(j.texto(), /Producto: <b>Sinserie <\/b>\n¿Cuántas unidades\?/, 'la entrada de un accesorio agotado sin serie se puede cargar');
    await j.toca('movimiento', 'mov_exist', 'mov_s');
    await j.dice('sinserie');
    assert.match(j.texto(), /No encontré "sinserie"/, 'en una SALIDA el agotado no aparece');
  }],

  ['un producto a medio llenar se muestra con lo que tiene: detalle, foto sin modelo, lista, variantes y unidades', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [...huecos(), bici({ numero_serie: 'B01' })] });
    sim.llamadas.length = 0;
    await j.toca('prod_N2');
    assert.strictEqual(sim.llamadas.find(l => /sendPhoto$/.test(l.url)).body.caption, '', 'la foto sale sin epigrafe, no con "undefined"');
    assert.match(j.texto(), /📦 <b><\/b>\n📍 local \| Stock: 1 \| disponible/);
    await j.toca('ficha_N2');
    assert.match(j.texto(), /<b><\/b> — Detalle completo\n\n🏷️ Tipo: n\/n\n🔢 Serie: N2/);
    await j.toca('grp_N2');
    assert.match(j.texto(), /^📦 <b><\/b> — 1 variante\(s\)/);
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 1), ['N2 (local)']);
    await j.toca('vgrp_N2');
    assert.match(j.texto(), /<b><\/b> — 1 unidades/);   // sin marca ni modelo: nada (antes un espacio de relleno)
    assert.deepStrictEqual(j.botones().slice(0, 1), ['prod_N2']);
    assert.match(j.ultimo().reply_markup.inline_keyboard[0][0].text, /N2 — local/, 'sin ubicacion: "local"');
    await j.toca('stock');
    await j.dice('o');                                                 // varios resultados, entre ellos el de marca vacia
    assert.match(j.texto(), /resultados para "o"/);
    await j.toca('ficha_B01');
    await j.toca('ficha_');                                            // un producto sin serie: el boton no lleva nada y toma el primero sin serie
    assert.match(j.texto(), /<b>Soloma<\/b> — Detalle completo\n\n🏷️ Tipo: accesorio\n🔢 Serie: n\/n/);
  }],

  ['un producto sin modelo que ya se vendio: el aviso de "sin stock" no dice "undefined"', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: huecos() });
    await j.toca('vrap_N3');
    assert.match(j.texto(), /Sin stock: <b> <\/b> \(N3\)/);
    assert.doesNotMatch(j.texto(), /undefined/);
  }],

  ['un boton de Telegram sin nombre ni dato (raro, pero llega) y una sesion con el JSON roto no rompen al bot: se anota, se le dice y NO se pisa (desde el 09/12/2026: antes seguia el flujo con los datos vacios y la pisaba)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], SESIONES: [{ telegram_id: jp.telegram_id, estado: 'MOV_REF', datos: '{esto no es json', ts: '' }] });
    const dicho = await conConsola(async () => { await j.dice('hola'); });
    assert.ok(dicho.error.some(l => /\[sesion\] datos corruptos para \d+: .* \| \{esto no es json/.test(l)), dicho.error.join(' | '));
    assert.match(j.texto(), /No pude leer tu operación en curso en la planilla/, 'se le dice que su sesion no se pudo leer (el detalle: tests/sesion-ilegible-conducta.test.js)');
    assert.deepStrictEqual(sim.filas('SESIONES').map(f => [f.estado, f.datos]), [['MOV_REF', '{esto no es json']], 'la fila no se pisa');
    await processUpdate({ update_id: 5, callback_query: { id: 'cb-raro', from: { id: jp.telegram_id }, message: { message_id: 1, chat: { id: jp.telegram_id } } } });
    await sim.esperarRed();
    assert.ok(sim.llamadas.some(l => /answerCallbackQuery$/.test(l.url) && l.body.callback_query_id === 'cb-raro'), 'igual se contesta el boton');
  }],

  ['el numero de serie automatico y la comparacion de series toleran productos sin serie; una serie vacia no se confunde con otra', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [...huecos(), bici({ numero_serie: 'B01' }), bici({ numero_serie: 'BX', modelo: 'Raro' })] });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('otro, Raleigh, 7.0, 300000, 1, 29, 17, Negro, , 1, Compra');       // ni bici ni cuadro ni accesorio: serie "P01"
    assert.match(j.texto(), /Serie: <b>P01<\/b> \(auto\)/);
    await j.toca('movnew_ok');
    assert.ok(porSerie().P01);
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('bicicleta, Raleigh, 7.0, 300000, 1, 29, 17, Negro, , 1, Compra');
    assert.match(j.texto(), /Serie: <b>B02<\/b> \(auto\)/, 'B01 existe y "BX" no es un numero: sigue B02');
    // un nuevo producto sin nada (marca, modelo, talle, color) con la serie de uno vacio igual: coincide
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('accesorio, , , 0, 1, , , , N2, 1, ref');
    assert.match(j.texto(), /Ya existe este producto en stock/);
    assert.doesNotMatch(j.texto(), /undefined/);
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('accesorio, Otra, Cosa, 0, 1, , , , N2, 1, ref');
    assert.match(j.texto(), /ya existe pero corresponde a otro producto \( \)/);
    assert.strictEqual(sim.filas('STOCK').filter(f => f.numero_serie === 'N2').length, 1);
  }],

  ['la entrada de UNA unidad sumada a un producto lo dice en singular; un producto nuevo sin talle ni color avisa a los admins sin "undefined"', async () => {
    const op = persona('operador'), jp = persona('administrador'), o = como(op);
    await sim.planilla({ USUARIOS: [op, jp], STOCK: [bici({ numero_serie: 'B05', modelo: '7.0', talle: '', color: '' })] });
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice('bicicleta, Raleigh, 7.0, 300000, 1, 29, , , B05, 1, Compra');
    assert.match(o.texto(), /Ya existe este producto en stock:<\/b>\n\nSerie: <code>B05<\/code>\nRaleigh 7\.0\nStock actual/);
    await o.toca('movsum_B05');
    assert.match(o.texto(), /Entrada de <b>1<\/b> ud para <b>B05<\/b> enviada para aprobación \(el stock se suma cuando un admin la apruebe\)/);
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice('bicicleta, Giant, Talon, 100000, 1, 29, , , , 1, Compra');
    await o.toca('movnew_ok');
    assert.ok(todo(como(jp)).includes('Producto: B06 Giant Talon\nCantidad: 1'));
    assert.strictEqual(stockDe('B05'), 1, 'el stock no se movio');
  }],

  ['aprobar una SALIDA con la cantidad ilegible NO se aprueba (ni resta nada ni inventa un numero: se avisa); rechazar un movimiento con todos los campos vacios queda en HISTORIAL sin romper', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 3 })], MOVIMIENTOS_PENDIENTES: [
      mov({ id_movimiento: 'M1', tipo: 'salida', cantidad: 'x' }),
      { id_movimiento: 'M2', estado: 'pendiente' },
    ] });
    await j.toca('apr_M1');
    assert.strictEqual(stockDe('B01'), 3);
    assert.match(j.texto(), /La cantidad del movimiento <b>M1<\/b> es "<code>x<\/code>": tiene que ser un número entero mayor a 0/);
    assert.strictEqual(sim.filas('MOVIMIENTOS_PENDIENTES')[0].estado, 'pendiente');
    await j.toca('rej_M2');
    await j.dice('sin datos'); await j.toca('rejok');
    assert.deepStrictEqual(sim.filas('HISTORIAL').map(h => [h.id_movimiento, h.estado, h.tipo, h.nombre_operador, h.motivo_rechazo]), [['M2', 'rechazado', '', '', 'sin datos']]);
    assert.strictEqual(j.recibidos().length, 4, 'el aviso de la cantidad, "Motivo del rechazo", ¿lo rechazo por...? y rechazado');
  }],

  ['una factura pendiente sin fecha se muestra sin romper (la fecha vacia)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], FACTURAS: [factura({ fecha: '' })] });
    await j.toca('fact_pend');
    assert.match(j.texto(), /Precio: \$300000\nFecha: $/);
    await j.toca('pendientes');
    assert.match(j.texto(), /Fecha: $/);
  }],

  ['"Recargar datos" y /refresh cuentan los productos que tienen numero de serie O marca (los dos tipos de fila a medio llenar cuentan)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [...huecos(), bici({ numero_serie: 'B01' })] });
    await j.toca('adm_reload');
    assert.match(j.texto(), /Stock: 5 productos/);
    await j.dice('/refresh');
    assert.match(j.texto(), /Stock: 5 productos/);
  }],

  ['CARGA MANUAL por factura con datos a medias: sin marca ni modelo, y sin precio (un precio que es solo un punto no se entiende)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], COMPRAS: [] });
    await j.toca('fact_prov', 'fact_prov_texto');
    await j.dice('accesorio, , , 2, ., ');
    assert.match(j.texto(), /👉 no entendí el precio \./);
    await j.dice('accesorio, , , 2, , ');
    await j.toca('fprov_igual');
    assert.match(j.texto(), /1\. <b><\/b> \(accesorio\)\n   2u × \$0/);
    await j.toca('fprov_local', 'fprov_ok');
    assert.deepStrictEqual(sim.filas('COMPRAS').map(c => [c.tipo, c.marca, c.modelo, String(c.cantidad), String(c.precio_unitario)]), [['accesorio', '', '', '2', '0']]);
  }],

  ['la IA no deberia fallar subiendo a Drive, pero si la subida "rechaza" de golpe, la factura se lee igual (sin link)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp] });
    sim.telegram.ocr = JSON.stringify([{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 1, precio_unitario: '1000', rodado: '' }]);
    const sheets = require('../lib/sheets'), subir = sheets.uploadToDrive;
    sheets.uploadToDrive = async () => { throw new Error('rechazo inesperado'); };
    try {
      await j.toca('fact_prov', 'fact_prov_foto');
      await j.manda({ photo: [{ file_id: 'F' }] });
    } finally { sheets.uploadToDrive = subir; }
    assert.match(j.texto(), /Detecté 1 producto/);
    assert.doesNotMatch(j.texto(), /Drive/);
  }],

  ['TRANSFERIR PRODUCTO con productos a medio llenar: una categoria que no existe vale "todos"; los de marca, modelo o tipo vacios no rompen la busqueda; las listas rotulan sin rodado', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [...huecos(), acc({ numero_serie: 'A01' }), acc({ numero_serie: 'A02', modelo: 'Luz', talle: '', color: '' })] });
    await j.toca('transf2', 't2_or_local', 't2_cat_otro');
    assert.deepStrictEqual(Object.keys(JSON.parse(sesionDe(jp).datos)).sort(), ['cat', 'destino', 'origen']);
    assert.strictEqual(JSON.parse(sesionDe(jp).datos).cat, '');
    await j.dice('casco');
    assert.match(j.texto(), /Confirmar transferencia:<\/b>\n📦 Bell Casco Sport \(A01\)/);
    await j.toca('transf2', 't2_or_local', 't2_cat_bici');
    await j.dice('zzzz');
    assert.match(j.texto(), /No encontré "zzzz" en local/);
    await j.toca('transf2', 't2_or_local', 't2_cat_todo');
    await j.dice('a');                                                  // muchos: se elige
    assert.match(j.texto(), /Encontré \d+ coincidencias/);
    assert.ok(j.ultimo().reply_markup.inline_keyboard.flat().some(b => b.text === 'Bell Casco Sport (A01)'));
    await j.toca('t2_pick_A02');
    assert.match(j.texto(), /📦 Bell Luz \(A02\)\n📍 local → galpon/);
    await j.toca('transf2', 't2_or_local', 't2_cat_todo');
    await j.dice('n3');
    assert.match(j.texto(), /📦 {3}\(N3\)/);
  }],

  ['TRANSFERENCIA (flujo del movimiento) de un producto sin ubicacion: dice "sin ubicación"; las listas de varias coincidencias rotulan sin rodado', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [...huecos(), acc({ numero_serie: 'A01' }), acc({ numero_serie: 'A02', modelo: 'Luz' })] });
    await j.toca('movimiento', 'mov_exist', 'mov_transf');
    await j.dice('n2');
    assert.match(j.texto(), /Ubicación actual: sin ubicación/);
    await j.toca('main_menu', 'movimiento', 'mov_exist', 'mov_transf');
    await j.dice('bell');
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 2), ['Bell Casco Sport (A01)', 'Bell Luz (A02)']);
    await j.toca('main_menu', 'movimiento', 'mov_exist', 'mov_e');
    await j.dice('bell');
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 2), ['Bell Casco Sport (A01)', 'Bell Luz (A02)']);
  }],

  ['unidades de una variante sin ubicacion cargada se rotulan "local"; las variantes de un modelo sin marca se agrupan igual', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', ubicacion: '' }), bici({ numero_serie: 'B02', ubicacion: '' }), bici({ numero_serie: 'B03', marca: '', modelo: 'Mojave 2.0', ubicacion: '' })] });
    await j.toca('vgrp_B01');
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 2), ['B01 — local', 'B02 — local']);
    await j.toca('grp_B03');
    assert.match(j.texto(), /<b>Mojave 2\.0 R29<\/b> — 1 variante/);
    // buscando por serie salen los dos modelos (el de marca vacia tambien): la lista ubica en "local" a los que no tienen ubicacion
    await j.toca('stock');
    await j.dice('b0');
    const rotulos = j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text);
    assert.ok(rotulos.includes('Raleigh Mojave 2.0 R29 — 2 colores (local)'), rotulos.join(' | '));
    assert.ok(rotulos.includes('Mojave 2.0 R29 (local)'), rotulos.join(' | '));
    // y buscando el modelo (sin el de marca vacia) las dos unidades iguales se juntan con su ubicacion "local"
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', ubicacion: '' }), bici({ numero_serie: 'B02', ubicacion: '' })] });
    await j.toca('stock');
    await j.dice('mojave');
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 1), ['R29 T:17 - Negro — 2 uds (local)']);
  }],

  ['una venta confirmada sin numero de serie ni en la venta abierta ni en el boton no vende nada: no se encuentra el producto', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], FACTURAS: [], SESIONES: [sesion(jp, 'VENTA_CONF', { descripcion: 'Algo', nombre: 'Ana', precio: '1' })] });
    await j.toca('venta_ok');
    assert.match(j.texto(), /No se encontró el producto en stock/);
    assert.strictEqual(stockDe('B01'), 1);
    assert.strictEqual(sim.filas('FACTURAS').length, 0);
  }],

  ['FACTURA con DNI en la ultima posicion o sin precio: se piden los datos que faltan', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })] });
    await j.toca('vender_B01');
    await j.dice('Ana, Calle 1, x, y, z, 12345678');
    assert.match(j.texto(), /El tipo de factura debe ser A, B o C/);
    await j.dice('Ana, Calle 1, sin dni, B, , Efectivo');
    assert.match(j.texto(), /El precio no es válido/, 'un precio vacio no queda en 0: se vuelve a pedir');
    await j.toca('factura');
    await j.dice('Ana, Calle 1, sin dni, A, Trek, ');
    assert.match(j.texto(), /El precio no es válido/);
    await j.toca('factura');
    await j.dice('Ana, Calle 1, sin dni, A, Trek, 500');
    assert.match(j.texto(), /Precio: \$500$/);
  }],

  ['VENTAS sobre productos a medio llenar: con stock y estado vacio queda "disponible"; la venta abierta sin serie no vende nada; sin ninguna serie no vende a un producto "vacio"', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 2, estado_unidad: '' }), acc({ numero_serie: 'A01', stock_actual: 3 })], FACTURAS: [], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    await j.toca('vender_B01');
    await j.dice('Ana, Calle 1, 12345678, B, 280000, Efectivo');
    await j.toca('venta_ok_B01');
    assert.deepStrictEqual([stockDe('B01'), porSerie().B01.estado_unidad], [1, 'disponible']);
    // venta rapida: la sesion sin numero de serie (el bot nunca la deja asi)
    await sim.planilla({ USUARIOS: [jp], STOCK: [acc({ numero_serie: 'A01', stock_actual: 3 })], VENTAS_ACCESORIOS: [], SESIONES: [sesion(jp, 'VRAP_CONF', { descripcion: 'Casco', nombre: 'Ana', forma_pago: 'Efectivo', precio: 0 })] });
    await j.toca('vrap_ok_A01');
    assert.strictEqual(stockDe('A01'), 3);
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 0);
  }],

  ['el aviso a los admins al CREAR un producto y al pedir un movimiento no le llega a quien lo pidio ni a un admin inactivo (el aviso es de a uno, por orden)', async () => {
    const op = persona('aprobador'), jp = persona('administrador'), baja = persona('aprobador', { activo: false });
    await sim.planilla({ USUARIOS: [op, jp, baja], STOCK: [acc({ numero_serie: 'A01' })] });
    await como(op).toca('movimiento', 'mov_exist', 'mov_e');
    await como(op).dice('casco', '2', 'Remito');
    await como(op).toca('mov_ok');
    assert.strictEqual(como(baja).recibidos().length, 0);
    assert.strictEqual(como(jp).recibidos().length, 1);
    assert.strictEqual(movs().length, 1);
  }],
]);
