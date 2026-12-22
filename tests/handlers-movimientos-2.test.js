'use strict';
// El bot de la bicicleteria, lado MOVIMIENTOS DE STOCK: producto nuevo, entrada o salida de uno que ya existe, transferencias, la lista de
// pendientes y la APROBACION o el RECHAZO de un admin. La regla de la casa: el stock solo cambia cuando un admin aprueba. Telegram y la
// planilla de mentira (tests/simulador.js); todo inventado. Parte 2 de 2 (producto nuevo, movimientos de uno que existe y transferencias; la parte 1 es
// handlers-movimientos: aprobar, rechazar, pendientes). Partida en la ronda 5 (24/11/2026). Correr desde bot-node:  node tests/correr.js handlers-movimientos-2
const { sim, assert, cache, persona, bici, acc, cuadro, mov, factura, sesion, porSerie, stockDe, sesionDe, datosDe, como, todo } = require('./ayudas');

const NUEVO = 'bicicleta, Raleigh, 7.0, 300000, 1, 29, 17, Negro, , 1, Compra Dal Santo';     // 11 campos: serie vacia = automatica
const CATALOGO = [{ codigo_proveedor: 'BIN7.0-29C', costo: '100000', proveedor: 'Dal Santo', detalle_original: 'Raleigh 7.0 29' }];
const historial = () => sim.filas('HISTORIAL');
const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
/** Un equipo: un operador, un admin, un aprobador, otro operador y un admin dado de baja. */
const equipo = () => ({ op: persona('operador'), jp: persona('administrador'), apr: persona('aprobador'), otro: persona('operador'), baja: persona('administrador', { activo: 'FALSE' }) });
const usuarios = e => [e.op, e.jp, e.apr, e.otro, e.baja];

sim.correr([
  ['PRODUCTO NUEVO: si faltan datos, la cantidad no es un numero, o el precio no es un numero, no se avanza', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], CATALOGO_PROVEEDORES: CATALOGO });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('bicicleta, Raleigh, 7.0');
    assert.match(j.texto(), /Necesito al menos 11 campos/);
    await j.dice(NUEVO.replace(', 1, Compra', ', 0, Compra'));
    assert.match(j.texto(), /La cantidad debe ser un número mayor a 0/);
    await j.dice(NUEVO.replace(', 1, Compra', ', dos, Compra'));
    assert.match(j.texto(), /La cantidad debe ser un número mayor a 0/);
    await j.dice(NUEVO.replace('300000', 'trescientos'));
    assert.match(j.texto(), /El precio no es válido/);
    // un precio POSITIVO nunca termina en $0 sin avisar: si el redondeo a 5000 (decision del 09/04, commit 2bef92a) da 0, se guarda tal cual lo escribio y la
    // confirmacion lo muestra; "0" sigue siendo "sin precio" ($0), como antes
    for (const [escrito, mostrado, guardado] of [['1200', '1200', '1200'], ['2.400', '2400', '2400'], ['1', '1', '1'], ['2499', '2499', '2499'], ['2500', '5000', '5000'], ['0', '0', '0']]) {
      await j.toca('movimiento', 'mov_nuevo');
      await j.dice(NUEVO.replace('300000', escrito));
      assert.doesNotMatch(j.texto(), /El precio no es válido/, `precio "${escrito}"`);
      assert.ok(j.texto().includes(`Precio: $${mostrado} |`), `precio "${escrito}": ${j.texto()}`);
      assert.strictEqual(sesionDe(jp).estado, 'MOV_NUEVO_CONF', `precio "${escrito}"`);
      assert.strictEqual(datosDe(jp).precio, guardado, `precio "${escrito}"`);
    }
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice(NUEVO.replace('300000', 'trescientos'));
    assert.match(j.texto(), /El precio no es válido/);
    assert.strictEqual(sesionDe(jp) && sesionDe(jp).estado, 'MOV_NUEVO', 'sigue esperando los datos');
    assert.strictEqual(sim.filas('STOCK').length, 0);
  }],

  ['PRODUCTO NUEVO: un precio NEGATIVO no es valido nunca (ni con un codigo de proveedor, que lo pisaria): se vuelve a pedir y no se guarda nada', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], CATALOGO_PROVEEDORES: CATALOGO });
    // (esta linea se separa por comas: aca el precio nunca lleva decimales)
    for (const negativo of ['-280000', '-1', '-2.400']) {
      await j.toca('movimiento', 'mov_nuevo');
      await j.dice(NUEVO.replace('300000', negativo));
      assert.match(j.texto(), /El precio no es válido/, `precio "${negativo}"`);
      assert.strictEqual(sesionDe(jp).estado, 'MOV_NUEVO', `precio "${negativo}"`);
      await j.dice(NUEVO.replace('300000', negativo) + ', BIN7.0-29C');
      assert.match(j.texto(), /El precio no es válido/, `precio "${negativo}" con codigo`);
      assert.strictEqual(sesionDe(jp).estado, 'MOV_NUEVO', `precio "${negativo}" con codigo`);
    }
    assert.strictEqual(sim.filas('STOCK').length, 0);
  }],

  ['PRODUCTO NUEVO: el precio acepta puntos de miles y coma, se redondea a 5000; el precio 0 se escribe (vacio, se pregunta); sin referencia dice "Sin referencia"', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [] });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('accesorio, Bell, Luz, 12.340, , , , , , 1,');
    assert.match(j.texto(), /Serie: <b>A01<\/b> \(auto\)\nTipo: accesorio \| Bell Luz\nPrecio: \$10000 \| Stock mín: 1\n\n📥 Entrada: 1 unidades\nRef: Sin referencia/);
    await j.toca('movnew_ok');
    assert.strictEqual(String(porSerie().A01.precio_max), '10000');
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('otro, Sin, Precio, , 2, , , , , 4, Compra');
    assert.match(j.texto(), /No entiendo el precio, que está vacío \(si no lo sabés, poné 0\)/);
    await j.dice('otro, Sin, Precio, 0, 2, , , , , 4, Compra');
    assert.match(j.texto(), /Serie: <b>P01<\/b> \(auto\)\nTipo: otro \| Sin Precio\nPrecio: \$0 \| Stock mín: 2/);
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('cuadro, Raleigh, Cuadro 29, 100000, 1, , XL, Gris, , 1, Compra');
    assert.match(j.texto(), /Serie: <b>C01<\/b> \(auto\)/);
  }],

  ['PRODUCTO NUEVO: con codigo de proveedor el precio sale del catalogo (costo, maximo y minimo); si el codigo no esta, vale el precio escrito', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [], CATALOGO_PROVEEDORES: CATALOGO });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice(`${NUEVO}, BIN7.0-29C`);
    assert.match(j.texto(), /Costo: \$105\.000 \| Máx: \$170\.000 \| Mín: \$140\.000\n<i>📋 Dal Santo — Raleigh 7\.0 29<\/i> \| Stock mín: 1/);
    await j.toca('movnew_ok');
    const p = porSerie().B01;
    assert.deepStrictEqual([String(p.precio_costo), String(p.precio_max), String(p.precio_min), p.codigo_proveedor], ['105000', '170000', '140000', 'BIN7.0-29C']);
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice(`${NUEVO}, NO-ESTA`);
    assert.match(j.texto(), /Precio: \$300000 \| Stock mín: 1/);
  }],

  ['PRODUCTO NUEVO: copia la ficha tecnica y la foto de otro producto con el mismo codigo de proveedor', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], CATALOGO_PROVEEDORES: CATALOGO, STOCK: [
      bici({ numero_serie: 'B01', codigo_proveedor: 'bin7.0-29c', ficha_tecnica: 'Marco de aluminio', foto_url: '' }),
      bici({ numero_serie: 'B02', codigo_proveedor: 'OTRO', ficha_tecnica: 'no', foto_url: 'no' }), bici({ numero_serie: 'B03', codigo_proveedor: '' }),
    ] });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice(`${NUEVO}, BIN7.0-29C`);
    await j.toca('movnew_ok');
    const nuevo = porSerie().B04;
    assert.deepStrictEqual([nuevo.ficha_tecnica, nuevo.foto_url], ['Marco de aluminio', '']);
    // y uno con foto
    await sim.planilla({ USUARIOS: [jp], CATALOGO_PROVEEDORES: CATALOGO, STOCK: [bici({ numero_serie: 'B01', codigo_proveedor: 'BIN7.0-29C', ficha_tecnica: '', foto_url: 'FOTO' })] });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice(`${NUEVO}, BIN7.0-29C`);
    await j.toca('movnew_ok');
    assert.deepStrictEqual([porSerie().B02.ficha_tecnica, porSerie().B02.foto_url], ['', 'FOTO']);
  }],

  ['PRODUCTO NUEVO con una serie escrita: si ya existe con los mismos datos ofrece SUMAR (un movimiento de entrada pendiente), no crear otra fila', async () => {
    const e = equipo(), o = como(e.op);
    await sim.planilla({ USUARIOS: usuarios(e), STOCK: [bici({ tipo: 'accesorio', numero_serie: 'B05', modelo: '7.0', stock_actual: 4 })] });   // (sumar unidades: un accesorio; una bici es de a UNA)
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice('accesorio, Raleigh, 7.0, 300000, 1, 29, 17, Negro, b05, 2, Compra');
    assert.match(o.texto(), /Ya existe este producto en stock:<\/b>\n\nSerie: <code>B05<\/code>\nRaleigh 7\.0 — Talle 17 — Negro\nStock actual: <b>4<\/b> uds/);
    assert.deepStrictEqual(o.botones(), ['movsum_B05', 'movnew_auto', 'main_menu']);
    assert.match(o.ultimo().reply_markup.inline_keyboard[0][0].text, /Sumar 2 uds al stock de B05/);
    await o.toca('movsum_B05');
    assert.match(o.texto(), /Entrada de <b>2<\/b> uds para <b>B05<\/b> enviada para aprobación \(el stock se suma cuando un admin la apruebe\)\.\nMovimiento <b>MOV-\d+<\/b>\./);
    assert.strictEqual(stockDe('B05'), 4, 'hasta que se apruebe, el stock sigue igual');
    assert.strictEqual(sim.filas('STOCK').length, 1);
    assert.deepStrictEqual(movs().map(m => [m.tipo, m.estado, m.numero_serie, String(m.cantidad)]), [['entrada', 'pendiente', 'B05', '2']]);
    assert.ok(todo(como(e.jp)).includes('Entrada de stock de') && todo(como(e.jp)).includes('Producto: B05 Raleigh 7.0'));
    assert.strictEqual(como(e.otro).recibidos().length, 0);
    // la entrada que sumaria 1 sola no dice "uds"
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice('accesorio, Raleigh, 7.0, 300000, 1, 29, 17, Negro, B05, 1, Compra');
    assert.match(o.ultimo().reply_markup.inline_keyboard[0][0].text, /Sumar 1 ud al stock de B05/);
  }],

  ['PRODUCTO NUEVO: una serie que ya es de OTRO producto es un error (no se pisa); producto sin talle ni color, y sin stock cargado, se avisa igual', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B05', modelo: '7.0' }), { tipo: 'accesorio', numero_serie: 'A09', stock_actual: '' }] });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('bicicleta, Giant, Talon, 280000, 1, 29, M, Rojo, B05, 1, Compra');
    assert.match(j.texto(), /El número de serie <code>B05<\/code> ya existe pero corresponde a otro producto \(Raleigh 7\.0\)/);
    assert.deepStrictEqual(j.botones(), ['mov_nuevo', 'main_menu']);
    assert.strictEqual(sesionDe(jp).estado, '', 'se limpia la sesion');
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('accesorio, , , 0, 1, , , , A09, 1, Compra');            // todo vacio salvo la serie: mismo producto (sin marca, modelo, talle ni color)
    assert.match(j.texto(), /Ya existe este producto en stock:<\/b>\n\nSerie: <code>A09<\/code>\n \nStock actual: <b>0<\/b> uds/);
  }],

  ['"Crear con serie nueva (auto)" y la serie automatica se calculan AL CONFIRMAR: si otro dio de alta algo mientras tanto, no se repite', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B05' })] });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice(NUEVO);                                               // propone B06
    await processUpdate0(jp, 'B06');                                   // mientras tanto alguien da de alta B06
    await j.toca('movnew_ok');
    assert.deepStrictEqual(sim.filas('STOCK').map(f => f.numero_serie), ['B05', 'B06', 'B07'], 'el de afuera quedo con B06 y el nuestro se creo con B07');
    assert.strictEqual(movs()[0].numero_serie, 'B07');
  }],

  ['confirmar con una serie ESCRITA que mientras tanto se ocupo: error, no se crea nada, y se puede pedir una automatica', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [] });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('bicicleta, Raleigh, 7.0, 300000, 1, 29, 17, Negro, X77, 1, Compra');
    await processUpdate0(jp, 'X77');
    await j.toca('movnew_ok');
    assert.match(j.texto(), /El número de serie <code>X77<\/code> ya existe en STOCK\. Cada unidad va con su propia serie/);
    assert.deepStrictEqual(j.botones(), ['movnew_auto', 'main_menu']);
    assert.strictEqual(movs().length, 0);
    await j.toca('movnew_auto');
    assert.deepStrictEqual(sim.filas('STOCK').map(f => f.numero_serie).sort(), ['B01', 'X77']);
  }],

  ['los botones de un flujo viejo (con la sesion ya cambiada) no hacen nada: ni crean ni suman', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici()] });
    for (const b of ['movsum_B01', 'movnew_ok', 'movnew_auto', 'mov_nuevo', 'mov_exist', 'mov_transf', 'mt_pick_B01', 'transf_local', 'transf_ok', 'mov_e', 'mp_pick_B01', 'mov_ok', 'fact_ok', 'fprov_local', 'fprov_ok', 't2_or_local', 't2_cat_bici', 't2_pick_B01', 't2_ok', 'vr_edit', 'vr_ok', 'venta_edit']) await j.toca(b);
    assert.strictEqual(j.recibidos().filter(m => !/Cargando/.test(m.text)).length, j.recibidos().length);
    assert.strictEqual(sim.filas('STOCK').length, 1);
    assert.strictEqual(movs().length, 0);
    assert.strictEqual(stockDe('B01'), 1);
  }],

  ['"Registrar Movimiento": sin permiso (un rol que no es operador, aprobador ni administrador) no se abre', async () => {
    const mir = persona('mirón'), m = como(mir);
    await sim.planilla({ USUARIOS: [mir] });
    await m.toca('movimiento');
    assert.strictEqual(m.texto(), 'Sin permiso.');
  }],

  ['MOVIMIENTO de un producto que existe (entrada): se busca, se elige la cantidad y la referencia, se confirma y queda PENDIENTE (el stock no cambia)', async () => {
    const e = equipo(), o = como(e.op);
    await sim.planilla({ USUARIOS: usuarios(e), STOCK: [acc({ stock_actual: 5 }), bici({ numero_serie: 'B01' })] });
    await o.toca('movimiento', 'mov_exist');
    assert.match(o.texto(), /Tipo de movimiento/);
    assert.deepStrictEqual(o.botones(), ['mov_e', 'mov_s', 'mov_transf', 'main_menu']);
    await o.toca('mov_e');
    await o.dice('casco');
    assert.match(o.texto(), /Producto: <b>Bell Casco Sport<\/b>\n¿Cuántas unidades\?/);
    await o.dice('abc');
    assert.strictEqual(o.texto(), 'Ingresá un número entero (ej: 3):');
    await o.dice('0');
    assert.strictEqual(o.texto(), 'Ingresá un número entero (ej: 3):');
    await o.dice('3');
    assert.strictEqual(o.texto(), 'Referencia/documento:');
    await o.dice('Remito 22');
    assert.match(o.texto(), /Confirmar:<\/b>\nTipo: entrada\nProducto: A01 - Bell Casco Sport\nCantidad: 3\nRef: Remito 22/);
    await o.toca('mov_ok');
    assert.match(o.texto(), /Movimiento <b>MOV-\d+<\/b> enviado para aprobación/);
    assert.strictEqual(stockDe('A01'), 5);
    assert.deepStrictEqual(movs().map(m => [m.tipo, m.estado, m.numero_serie, String(m.cantidad), m.referencia_doc, m.descripcion_movimiento]), [['entrada', 'pendiente', 'A01', '3', 'Remito 22', 'entrada 3u A01']]);
    assert.match(todo(como(e.jp)), /Nuevo movimiento de .*:\nentrada 3x A01\nRef: Remito 22/);
    assert.strictEqual(como(e.otro).recibidos().length, 0);
    assert.strictEqual(como(e.baja).recibidos().length, 0);
  }],

  ['MOVIMIENTO de salida: no ofrece lo agotado; sin resultados lo dice; con varios coincidencias hay que elegir uno (y un boton viejo de uno que ya no esta, no)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' }), bici({ numero_serie: 'B02', talle: 19 }), bici({ numero_serie: 'B03', marca: 'Venzo', modelo: 'Loki', rodado: '', stock_actual: 0, estado_unidad: 'vendido' })] });
    await j.toca('movimiento', 'mov_exist', 'mov_s');
    await j.dice('loki');
    assert.match(j.texto(), /No encontré "loki"\. Intentá con otro nombre/);
    await j.dice('mojave');
    assert.match(j.texto(), /2 coincidencias\. ¿Cuál es\?/);
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 2), ['Raleigh Mojave 2.0 R29 (B01)', 'Raleigh Mojave 2.0 R29 (B02)']);
    await j.toca('mp_pick_NO-ESTA');
    assert.match(j.texto(), /No encontrado/);
    await j.toca('mp_pick_B02');
    assert.match(j.texto(), /Producto: <b>Raleigh Mojave 2\.0<\/b>\n¿Cuántas unidades\?/);
    await j.dice('1', 'Venta mostrador');
    await j.toca('mov_ok');
    assert.deepStrictEqual(movs().map(m => [m.tipo, m.numero_serie]), [['salida', 'B02']]);
    assert.strictEqual(stockDe('B02'), 1, 'la salida tambien espera la aprobacion');
    // el movimiento sin id_producto ni numero_serie en la sesion se guarda con lo que haya
    await sim.planilla({ USUARIOS: [jp], SESIONES: [sesion(jp, 'MOV_CONF', { tipo: 'entrada', cantidad: 1, referencia: 'x' })] });
    await j.toca('mov_ok');
    assert.deepStrictEqual(movs().map(m => [m.id_producto, m.numero_serie, m.estado]), [['', '', 'pendiente']]);
  }],

  ['TRANSFERENCIA (el flujo del movimiento): se busca, se elige destino, se confirma y cambia SOLO la ubicacion; el stock queda igual', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 }), bici({ numero_serie: 'B02', talle: 19, ubicacion: '' }), acc({ numero_serie: 'A01' })] });
    await j.toca('movimiento', 'mov_exist', 'mov_transf');
    await j.dice('zzzz');
    assert.match(j.texto(), /No encontré "zzzz"/);
    await j.dice('casco');
    assert.match(j.texto(), /Producto: <b>Bell Casco Sport<\/b>\nUbicación actual: local\n\n¿A dónde lo transferís\?/);
    assert.deepStrictEqual(j.botones(), ['transf_local', 'transf_galpon', 'main_menu']);
    await j.toca('transf_galpon');
    assert.match(j.texto(), /Confirmar transferencia:<\/b>\nProducto: A01 - Bell Casco Sport\nDe: local → A: galpon/);
    await j.toca('transf_ok');
    assert.match(j.texto(), /Bell Casco Sport<\/b> transferido a <b>galpon<\/b>/);
    assert.deepStrictEqual([porSerie().A01.ubicacion, stockDe('A01')], ['galpon', 5]);
    // varias coincidencias: se elige; sin ubicacion cargada dice "sin ubicación"; el destino "local"
    await j.toca('movimiento', 'mov_exist', 'mov_transf');
    await j.dice('mojave');
    assert.match(j.texto(), /2 coincidencias/);
    await j.toca('mt_pick_NO-ESTA');
    assert.match(j.texto(), /No encontrado/);
    await j.toca('mt_pick_B02');
    assert.match(j.texto(), /Ubicación actual: sin ubicación/);
    await j.toca('transf_local', 'transf_ok');
    assert.strictEqual(porSerie().B02.ubicacion, 'local');
    await sim.correrDiferidos();
  }],

  ['TRANSFERENCIA: si el producto ya no esta en STOCK al confirmar, no transfiere nada y lo dice', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], SESIONES: [sesion(jp, 'MOV_TRANSF_CONF', { numero_serie: 'FANTASMA', marca: 'X', modelo: 'Y', ubic_actual: 'local', destino: 'galpon' })] });
    await j.toca('transf_ok');
    assert.match(j.texto(), /No encontré ese producto en STOCK.*No se transfirió nada/);
    assert.strictEqual(sim.filas('STOCK').length, 0);
  }],

  ['la transferencia de punta a punta (Transferir Producto): origen, tipo, busqueda tolerante a errores, y cambia solo la ubicacion', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1, color: '', talle: '' }), bici({ numero_serie: 'B02', talle: 19, descripcion: 'x' }), acc({ numero_serie: 'A01', ubicacion: 'galpon' }), cuadro({ numero_serie: 'C01' })] });
    await j.toca('transf2');
    assert.deepStrictEqual(j.botones(), ['t2_or_local', 't2_or_galpon', 'main_menu']);
    await j.toca('t2_or_local');
    assert.match(j.texto(), /De local → galpon<\/b>\n¿Qué tipo de producto\?/);
    assert.deepStrictEqual(j.botones(), ['t2_cat_bici', 't2_cat_cuad', 't2_cat_acc', 't2_cat_todo', 'main_menu']);
    await j.toca('t2_cat_bici');
    await j.dice('mojabe');                                            // un error de tipeo
    assert.match(j.texto(), /Encontré 2 coincidencias/);
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 2), ['Raleigh Mojave 2.0 R29 (B01)', 'Raleigh Mojave 2.0 R29 T:19 Negro (B02)']);
    await j.toca('t2_pick_NO-ESTA');
    assert.match(j.texto(), /Producto no encontrado/);
    await j.toca('t2_pick_B02');
    assert.match(j.texto(), /Confirmar transferencia:<\/b>\n📦 Raleigh Mojave 2\.0 R29 \(B02\)\n📐 Talle: 19\n🎨 Color: Negro\n📍 local → galpon/);
    await j.toca('t2_ok');
    assert.match(j.texto(), /Raleigh Mojave 2\.0 R29<\/b> transferido a <b>galpon<\/b>/);
    assert.deepStrictEqual(j.botones(), ['transf2', 'main_menu']);
    assert.deepStrictEqual([porSerie().B02.ubicacion, stockDe('B02')], ['galpon', 1]);
    // una sola coincidencia va directo a confirmar; "todos" no filtra por tipo; los que no estan en el origen no salen
    await j.toca('transf2', 't2_or_local', 't2_cat_todo');
    await j.dice('raleigh');
    assert.match(j.texto(), /Encontré 2 coincidencias/);            // la bici que sigue en local y el cuadro
    await j.toca('transf2', 't2_or_galpon', 't2_cat_acc');
    await j.dice('bell');
    assert.match(j.texto(), /Confirmar transferencia:<\/b>\n📦 Bell Casco Sport \(A01\)\n📍 galpon → local/);
    await j.toca('t2_ok');
    assert.strictEqual(porSerie().A01.ubicacion, 'local');
    await j.toca('transf2', 't2_or_local', 't2_cat_cuad');
    await j.dice('zzz');
    assert.match(j.texto(), /No encontré "zzz" en local\. Intentá con otro nombre/);
    await j.dice('raleigh');
    assert.match(j.texto(), /Confirmar transferencia:<\/b>\n📦 Raleigh Cuadro 29 R29 \(C01\)\n📐 Talle: XL\n🎨 Color: Gris/);
    await sim.correrDiferidos();
  }],

  ['la transferencia de Transferir Producto sobre un producto con descripcion y otro que ya no esta: lo dice y no transfiere', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' }), bici({ numero_serie: 'B02', talle: 19 })], SESIONES: [sesion(jp, 'TRANSF2_PICK', { origen: 'local', destino: 'galpon', cat: '' })] });
    cache.stock.find(p => p.numero_serie === 'B01').descripcion = 'detalle';      // la columna "descripcion" existe en la planilla real (no en HEADERS del simulador)
    await j.toca('t2_pick_B01');
    assert.match(j.texto(), /📝 detalle/);
    await sim.planilla({ USUARIOS: [jp], SESIONES: [sesion(jp, 'TRANSF2_CONF', { numero_serie: 'FANTASMA', marca: 'X', modelo: 'Y', rodado: '', destino: 'galpon' })] });
    await j.toca('t2_ok');
    assert.match(j.texto(), /No encontré ese producto en STOCK.*No se transfirió nada/);
  }],
]);

/** Alguien da de alta ese numero de serie "en el medio": entra directo al cache y a la planilla. */
async function processUpdate0(u, serie) {
  const otro = persona('administrador'), b = como(otro);
  cache.usuarios.push({ ...otro });
  await b.toca('main_menu');
  const { appendRow } = require('../lib/sheets');
  await appendRow('STOCK', { tipo: 'bicicleta', marca: 'Otra', modelo: 'Distinta', numero_serie: serie, ubicacion: 'local', stock_actual: '0', estado_unidad: 'disponible' });
  await sim.esperarRed();
}
