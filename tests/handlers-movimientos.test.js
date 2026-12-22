'use strict';
// El bot de la bicicleteria, lado MOVIMIENTOS DE STOCK: producto nuevo, entrada o salida de uno que ya existe, transferencias, la lista de
// pendientes y la APROBACION o el RECHAZO de un admin. La regla de la casa: el stock solo cambia cuando un admin aprueba. Telegram y la
// planilla de mentira (tests/simulador.js); todo inventado. Parte 1 de 2 (aprobar, rechazar, pendientes; la parte 2 es handlers-movimientos-2: producto nuevo,
// movimientos de uno que existe y transferencias). Partida en la ronda 5 (24/11/2026): entera tardaba 34 s con un tope de 60 s. Correr desde bot-node:  node tests/correr.js handlers-movimientos
const { sim, assert, cache, persona, bici, acc, cuadro, mov, factura, sesion, porSerie, stockDe, sesionDe, datosDe, como, todo } = require('./ayudas');

const NUEVO = 'bicicleta, Raleigh, 7.0, 300000, 1, 29, 17, Negro, , 1, Compra Dal Santo';     // 11 campos: serie vacia = automatica
const CATALOGO = [{ codigo_proveedor: 'BIN7.0-29C', costo: '100000', proveedor: 'Dal Santo', detalle_original: 'Raleigh 7.0 29' }];
const historial = () => sim.filas('HISTORIAL');
const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
/** Un equipo: un operador, un admin, un aprobador, otro operador y un admin dado de baja. */
const equipo = () => ({ op: persona('operador'), jp: persona('administrador'), apr: persona('aprobador'), otro: persona('operador'), baja: persona('administrador', { activo: 'FALSE' }) });
const usuarios = e => [e.op, e.jp, e.apr, e.otro, e.baja];

sim.correr([
  ['PRODUCTO NUEVO por un operador: queda en STOCK con stock 0 y un movimiento PENDIENTE; el stock no se mueve; avisa solo a los admins/aprobadores activos', async () => {
    const e = equipo(), o = como(e.op);
    await sim.planilla({ USUARIOS: usuarios(e), STOCK: [bici({ numero_serie: 'B05', modelo: 'Otra' })] });
    await o.toca('movimiento', 'mov_nuevo');
    assert.match(o.texto(), /Nuevo producto \+ entrada de stock/);
    await o.dice(NUEVO);
    assert.match(o.texto(), /📦 <b>Confirmar nuevo producto:<\/b>\nSerie: <b>B06<\/b> \(auto\)\nTipo: bicicleta \| Raleigh 7\.0 R29 T17 Negro\nPrecio: \$300000 \| Stock mín: 1\n\n📥 Entrada: 1 unidades\nRef: Compra Dal Santo/);
    assert.deepStrictEqual(o.botones(), ['movnew_ok', 'main_menu']);
    assert.strictEqual(sim.filas('STOCK').length, 1, 'todavia no se creo nada');
    await o.toca('movnew_ok');
    assert.match(o.texto(), /Producto <b>B06<\/b> creado y movimiento <b>MOV-\d+<\/b> enviado para aprobación/);
    const nuevo = porSerie().B06;
    assert.deepStrictEqual([nuevo.marca, nuevo.modelo, String(nuevo.stock_actual), nuevo.estado_unidad, String(nuevo.precio_max), nuevo.ubicacion], ['Raleigh', '7.0', '0', 'disponible', '300000', 'local']);
    assert.deepStrictEqual(movs().map(m => [m.tipo, m.estado, m.numero_serie, String(m.cantidad), m.nombre_operador]), [['entrada', 'pendiente', 'B06', '1', e.op.nombre]]);
    assert.strictEqual(historial().length, 0);
    assert.ok(todo(como(e.jp)).includes(`Nuevo producto + entrada de ${e.op.nombre}`));
    assert.ok(todo(como(e.apr)).includes('Producto: B06 Raleigh 7.0 T17 Negro'));
    assert.strictEqual(como(e.otro).recibidos().length, 0, 'otro operador no recibe avisos de aprobacion');
    assert.strictEqual(como(e.baja).recibidos().length, 0, 'un admin dado de baja tampoco');
    assert.ok(!todo(o).includes('Nuevo producto + entrada de ' + e.op.nombre), 'ni se avisa a si mismo');
    assert.deepStrictEqual(como(e.jp).botones(), ['pendientes']);
    await sim.correrDiferidos();                                       // el reordenado de STOCK y la vista de bicis, que van 2 s despues
    assert.ok(porSerie().B06);
  }],

  ['el movimiento de un producto nuevo se APRUEBA: recien ahi el stock sube (y pasa a HISTORIAL); antes de eso, nada', async () => {
    const e = equipo(), o = como(e.op), j = como(e.jp);
    await sim.planilla({ USUARIOS: usuarios(e), STOCK: [] });
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice(NUEVO.replace('bicicleta', 'accesorio').replace(', 1, Compra', ', 3, Compra').replace('B01', 'A01'));   // (varias unidades: un accesorio; una bici es de a UNA)
    await o.toca('movnew_ok');
    assert.strictEqual(stockDe('A01'), 0, 'antes de aprobar: 0');
    await j.toca('pendientes');
    assert.match(j.texto(), /Movimiento pendiente/);
    assert.match(j.texto(), /Tipo: entrada\nProducto: A01\nCantidad: 3\nRef: Compra Dal Santo\nOperador: operador/);
    const idMov = movs()[0].id_movimiento;
    assert.deepStrictEqual(j.botones(), [`apr_${idMov}`, `rej_${idMov}`]);
    await j.toca(`apr_${idMov}`);
    assert.strictEqual(stockDe('A01'), 3);
    assert.strictEqual(porSerie().A01.estado_unidad, 'disponible');
    assert.strictEqual(movs()[0].estado, 'aprobado');
    assert.deepStrictEqual(historial().map(h => [h.estado, h.id_producto, String(h.cantidad)]), [['aprobado', 'A01', '3']]);
    assert.match(j.texto(), /aprobado\.\nStock actualizado/);
    assert.match(todo(o), new RegExp(`Tu movimiento <b>${idMov}</b> fue aprobado por ${e.jp.nombre}`));
  }],

  ['y se RECHAZA con un motivo: el producto nuevo no queda en STOCK, queda en HISTORIAL como rechazado y el operador recibe el motivo', async () => {
    const e = equipo(), o = como(e.op), j = como(e.jp);
    await sim.planilla({ USUARIOS: usuarios(e), STOCK: [] });
    await o.toca('movimiento', 'mov_nuevo');
    await o.dice(NUEVO);
    await o.toca('movnew_ok');
    const idMov = movs()[0].id_movimiento;
    await j.toca(`rej_${idMov}`);
    assert.strictEqual(j.texto(), 'Motivo del rechazo:');
    assert.strictEqual(movs()[0].estado, 'pendiente', 'hasta que escribe el motivo, sigue pendiente');
    await j.dice('el proveedor no lo mando'); await j.toca('rejok');
    assert.match(j.texto(), new RegExp(`Movimiento <b>${idMov}</b> rechazado`));
    assert.strictEqual(porSerie().B01, undefined, 'el producto nuevo rechazado no queda en STOCK con stock 0 (auditoria 24/11)');
    assert.deepStrictEqual([movs()[0].estado, movs()[0].motivo_rechazo, movs()[0].nombre_aprobador], ['rechazado', 'el proveedor no lo mando', e.jp.nombre]);
    assert.deepStrictEqual(historial().map(h => [h.estado, h.motivo_rechazo, h.nombre_operador]), [['rechazado', 'el proveedor no lo mando', e.op.nombre]]);
    assert.match(todo(o), /fue rechazado por .*\nMotivo: el proveedor no lo mando/);
  }],

  ['un operador NO puede aprobar, rechazar ni ver los pendientes aunque toque el boton: el stock no cambia', async () => {
    const e = equipo(), o = como(e.op);
    await sim.planilla({ USUARIOS: usuarios(e), STOCK: [bici({ stock_actual: 1 })], MOVIMIENTOS_PENDIENTES: [mov({ cantidad: 5 })], FACTURAS: [factura()] });
    for (const boton of ['apr_MOV-1', 'rej_MOV-1', 'pendientes', 'fact_pend', 'factok_FAC-1']) {
      await o.toca(boton);
      assert.strictEqual(o.texto(), 'Sin permiso.', boton);
    }
    assert.strictEqual(stockDe('B01'), 1);
    assert.strictEqual(movs()[0].estado, 'pendiente');
    assert.strictEqual(sim.filas('FACTURAS')[0].factura_realizada, '');
  }],

  ['un aprobador (no admin) si aprueba y rechaza', async () => {
    const apr = persona('aprobador'), a = como(apr);
    await sim.planilla({ USUARIOS: [apr], STOCK: [bici({ tipo: 'accesorio', stock_actual: 1 })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'MOV-1' }), mov({ id_movimiento: 'MOV-2', cantidad: 4 })] });
    await a.toca('apr_MOV-1');
    assert.strictEqual(stockDe('B01'), 3);
    await a.toca('rej_MOV-2');
    await a.dice('no corresponde'); await a.toca('rejok');
    assert.strictEqual(stockDe('B01'), 3);
    assert.deepStrictEqual(movs().map(m => m.estado), ['aprobado', 'rechazado']);
  }],

  ['las cuentas de aprobar: una SALIDA resta (agotado = "vendido"; una salida de MAS que el stock NO se aprueba, no se recorta a 0); una entrada sobre agotado lo deja "disponible"; sin estado cargado queda "disponible"', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [
      acc({ numero_serie: 'S1', stock_actual: 5 }), acc({ numero_serie: 'S2', stock_actual: 2 }), acc({ numero_serie: 'S3', stock_actual: 0, estado_unidad: 'vendido' }),
      acc({ numero_serie: 'S4', stock_actual: 3, estado_unidad: '' }), acc({ numero_serie: 'S5', stock_actual: 4 }), acc({ numero_serie: 'S6', stock_actual: '', estado_unidad: '' }),
    ], MOVIMIENTOS_PENDIENTES: [
      mov({ id_movimiento: 'M1', numero_serie: 'S1', id_producto: 'S1', tipo: 'salida', cantidad: 2 }),
      mov({ id_movimiento: 'M2', numero_serie: 'S2', id_producto: 'S2', tipo: 'salida', cantidad: 9 }),
      mov({ id_movimiento: 'M3', numero_serie: 'S3', id_producto: 'S3', tipo: 'entrada', cantidad: 2 }),
      mov({ id_movimiento: 'M4', numero_serie: 'S4', id_producto: 'S4', tipo: 'entrada', cantidad: 1 }),
      mov({ id_movimiento: 'M5', numero_serie: 'S5', id_producto: 'S5', tipo: 'transferencia', cantidad: 'x' }),
      mov({ id_movimiento: 'M6', numero_serie: 'S6', id_producto: 'S6', tipo: 'entrada', cantidad: '' }),
    ] });
    await j.toca('apr_M1', 'apr_M2', 'apr_M3', 'apr_M4', 'apr_M5', 'apr_M6');
    const s = porSerie();
    assert.deepStrictEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6'].map(k => [Number(s[k].stock_actual), s[k].estado_unidad]),
      [[3, 'disponible'], [2, 'disponible'], [2, 'disponible'], [4, 'disponible'], [4, 'disponible'], [0, 'vendido']]);
  }],

  ['aprobar: se busca por numero_serie (o, si falta, por id_producto); sin ninguno de los dos, o si el producto ya no esta, NO se aprueba y se dice por que', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ tipo: 'accesorio', numero_serie: 'B01', stock_actual: 1 })], MOVIMIENTOS_PENDIENTES: [
      mov({ id_movimiento: 'M1', numero_serie: '', id_producto: 'b01', cantidad: 1, telegram_id_operador: '' }),
      mov({ id_movimiento: 'M2', numero_serie: '', id_producto: '' }),
      mov({ id_movimiento: 'M3', numero_serie: 'B99', id_producto: 'B99' }),
    ] });
    await j.toca('apr_M1');
    assert.strictEqual(stockDe('B01'), 2, 'por el id_producto, sin distinguir mayusculas');
    assert.deepStrictEqual(historial().map(h => h.id_producto), ['b01']);
    await j.toca('apr_M2');
    assert.match(j.texto(), /No encontré el producto <b>\(sin número de serie\)<\/b> en STOCK, así que no aprobé el movimiento <b>M2<\/b>: sigue pendiente/);
    await j.toca('apr_M3');
    assert.match(j.texto(), /<b>B99<\/b>/);
    assert.deepStrictEqual(movs().map(m => m.estado), ['aprobado', 'pendiente', 'pendiente']);
    assert.strictEqual(historial().length, 1);
    await j.toca('apr_NO-HAY');
    assert.match(j.texto(), /Movimiento no encontrado/);
    // en el historial, sin id_producto ni numero_serie en el movimiento viejo no revienta
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ tipo: 'accesorio', numero_serie: 'B01' })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M4', id_producto: '', numero_serie: 'B01' })] });
    await j.toca('apr_M4');
    assert.deepStrictEqual(historial().map(h => h.id_producto), ['B01']);
  }],

  ['aprobar o rechazar algo que ya no esta pendiente se avisa con su estado y quien lo hizo; no se toca nada', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ stock_actual: 1 })], MOVIMIENTOS_PENDIENTES: [
      mov({ id_movimiento: 'M1', estado: 'aprobado', nombre_aprobador: 'Rafael' }), mov({ id_movimiento: 'M2', estado: 'rechazado' }), mov({ id_movimiento: 'M3', estado: '' }),
    ] });
    await j.toca('apr_M1');
    assert.match(j.texto(), /El movimiento <b>M1<\/b> ya fue aprobado por Rafael\. No se tocó nada/);
    await j.toca('apr_M2');
    assert.match(j.texto(), /ya fue rechazado\. No se tocó nada/);
    await j.toca('rej_M1');
    assert.match(j.texto(), /ya fue aprobado por Rafael/);
    await j.toca('apr_M3');
    assert.match(j.texto(), /ya no está pendiente\. No se tocó nada/);
    assert.strictEqual(stockDe('B01'), 1);
    assert.strictEqual(historial().length, 0);
    await j.toca('rej_NO-HAY');
    assert.match(j.texto(), /Movimiento no encontrado/);
  }],

  ['rechazar: si mientras escribia el motivo otro admin lo aprobo o desaparecio, no se rechaza y se le dice', async () => {
    const jp = persona('administrador'), j = como(jp), jp2 = persona('administrador'), k = como(jp2), jp3 = persona('administrador'), z = como(jp3);
    await sim.planilla({ USUARIOS: [jp, jp2, jp3], STOCK: [bici({ tipo: 'accesorio' })], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1' }), mov({ id_movimiento: 'M2' })],
      SESIONES: [sesion(jp, 'WAIT_REJ', { movId: 'M1' }), sesion(jp3, 'WAIT_REJ', { movId: 'NO-HAY' })] });
    await k.toca('apr_M1');
    await j.dice('tarde'); await j.toca('rejok');
    assert.match(j.texto(), /ya fue aprobado por/);
    assert.strictEqual(movs()[0].estado, 'aprobado');
    await z.dice('no importa');
    assert.match(z.texto(), /Movimiento no encontrado/);
    assert.strictEqual(historial().filter(h => h.estado === 'rechazado').length, 0);
  }],

  ['el rechazo de un movimiento sin operador registrado no manda aviso; el aviso de aprobar tampoco', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici()], MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1', telegram_id_operador: '' }), mov({ id_movimiento: 'M2', telegram_id_operador: '' })] });
    await j.toca('rej_M1');
    await j.dice('no va'); await j.toca('rejok');
    assert.strictEqual(j.recibidos().length, 3, '"Motivo del rechazo", ¿lo rechazo por...? y la confirmacion: ningun aviso a un operador inexistente');
    await j.toca('apr_M2');
    assert.strictEqual(j.recibidos().length, 4);
  }],

  ['"Pendientes": sin nada lo dice; con mas de 5 muestra 5 movimientos y 5 facturas y cuenta cuantos faltan', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp] });
    await j.toca('pendientes');
    assert.match(j.texto(), /No hay pendientes/);
    await j.toca('fact_pend');
    assert.match(j.texto(), /No hay facturas pendientes/);
    const muchos = n => Array.from({ length: n }, (_, i) => i + 1);
    await sim.planilla({ USUARIOS: [jp], MOVIMIENTOS_PENDIENTES: muchos(7).map(i => mov({ id_movimiento: `M${i}` })),
      FACTURAS: [...muchos(6).map(i => factura({ id_factura: `F${i}`, factura_realizada: i % 2 ? '' : 'FALSE' })), factura({ id_factura: 'F9', factura_realizada: 'SI' }), factura({ id_factura: 'F10', factura_realizada: 'false', fecha: '' })] });
    await j.toca('pendientes');
    const textos = j.recibidos().map(m => m.text);
    assert.strictEqual(textos.filter(t => /Movimiento pendiente/.test(t)).length, 5);
    assert.strictEqual(textos.filter(t => /Factura pendiente/.test(t)).length, 5);
    assert.match(textos[textos.length - 1], /\.\.\. y 4 más en la planilla/);
    assert.match(textos.find(t => /Factura pendiente/.test(t)), /Cliente: Ana Perez\nDomicilio: Calle 1\nDNI\/CUIT: 20-12345678-9\nTipo: B\nDescripción: Mojave\nPrecio: \$300000\nFecha: 01-10-2026/);
    await j.toca('fact_pend');
    const t2 = j.recibidos().map(m => m.text);
    assert.match(t2[t2.length - 1], /\.\.\. y 2 más en la planilla/);
    // solo movimientos pendientes (sin facturas): no hay "mas" de facturas
    await sim.planilla({ USUARIOS: [jp], MOVIMIENTOS_PENDIENTES: [mov()] });
    await j.toca('pendientes');
    assert.strictEqual(j.recibidos().length, 1);
  }],

  ['marcar una factura como realizada: la marca "SI"; si ya no esta en la planilla, lo dice', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], FACTURAS: [factura()] });
    await j.toca('factok_FAC-1');
    assert.match(j.texto(), /Factura <b>FAC-1<\/b> marcada como realizada/);
    assert.strictEqual(sim.filas('FACTURAS')[0].factura_realizada, 'SI');
    await j.toca('factok_FAC-9');
    assert.match(j.texto(), /No pude marcar la factura <b>FAC-9<\/b> \(no está en la planilla, o Google no contestó\)\. No se marcó nada: probá de nuevo/);
  }],

]);
