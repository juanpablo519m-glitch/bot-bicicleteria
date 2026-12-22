'use strict';
// El bot de la bicicleteria, MOVIMIENTOS: producto nuevo + entrada, entrada/salida de uno que ya existe, transferencias, la lista de pendientes y la
// aprobacion o el rechazo de un admin. REGLA DE LA CASA: el stock solo cambia cuando un admin APRUEBA (cada escenario lo deja a la vista: la hoja
// STOCK se graba antes y despues de aprobar). Cada escenario graba TODO lo que el bot contesta y lo compara con su dorado
// (tests/fixtures/handlers-mutantes-2/); ver tests/ayudas-mutantes.js. Todo inventado. Correr desde bot-node:  node tests/handlers-mutantes-2.test.js
const { dorados, persona, bici, acc, cuadro, mov, factura, sesion, sim, cache } = require('./ayudas-mutantes');

const jp = () => persona('administrador', { telegram_id: 301, nombre: 'Juan Pablo' });
const rafa = () => persona('administrador', { telegram_id: 303, nombre: 'Rafael' });
const apr = () => persona('aprobador', { telegram_id: 304, nombre: 'Aprobadora' });
const emp = () => persona('operador', { telegram_id: 302, nombre: 'Empleado' });
const baja = () => persona('administrador', { telegram_id: 306, nombre: 'Admin de baja', activo: 'FALSE' });
const equipo = () => [jp(), rafa(), apr(), emp(), baja()];

const CATALOGO = [
  { codigo_proveedor: 'BIN7.0-29C', costo: '100000', proveedor: 'Dal Santo', detalle_original: 'Bici Raleigh 7.0 R29 C' },
  { codigo_proveedor: 'STK-100', costo: '50000,5', proveedor: 'Stark', detalle_original: 'Bici Stark 100' },
];
const STOCK = () => [
  bici({ tipo: 'accesorio', numero_serie: 'B01', stock_actual: 2 }),
  bici({ tipo: 'accesorio', numero_serie: 'B02', marca: 'Giant', modelo: 'Talon', rodado: 29, talle: 'M', color: 'Rojo', stock_actual: 1, ubicacion: 'galpon', codigo_proveedor: 'BIN7.0-29C', ficha_tecnica: 'Aluminio', foto_url: 'FOTO-B02' }),
  bici({ numero_serie: 'B03', marca: 'Giant', modelo: 'Talon', rodado: 29, talle: 'L', color: 'Rojo', stock_actual: 0, estado_unidad: 'vendido' }),
  acc({ numero_serie: 'A01', stock_actual: 5 }),
  acc({ numero_serie: 'A02', marca: 'Bell', modelo: 'Casco Pro', stock_actual: 0, estado_unidad: 'vendido' }),
  cuadro({ numero_serie: 'C01', stock_actual: 1 }),
  cuadro({ numero_serie: 'C02', modelo: 'Cuadro 26', stock_actual: 0, estado_unidad: 'vendido' }),
];
const base = (g, extra = {}) => g.planilla({ USUARIOS: equipo(), STOCK: STOCK(), CATALOGO_PROVEEDORES: CATALOGO, ...extra });

dorados('handlers-mutantes-2', [
  ['producto nuevo: el formulario, lo que falta, la cantidad y el precio que no sirven, y la serie que ya existe en otro producto', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('mov_nuevo');                  // sin haber empezado: no hace nada
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('bicicleta, Giant');
    await e.dice('bicicleta, Giant, Talon, 280000, 1, 29, M, Rojo, , 0, Compra');
    await e.dice('bicicleta, Giant, Talon, 280000, 1, 29, M, Rojo, , abc, Compra');
    await e.dice('bicicleta, Giant, Talon, trescientos, 1, 29, M, Rojo, , 1, Compra');
    await e.dice('bicicleta, Giant, Talon, 1200, 1, 29, M, Rojo, , 1, Compra');       // redondea a 0: se acepta (como siempre), queda en 0
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('bicicleta, Giant, Atlas, 280000, 1, 29, M, Rojo, B01, 1, Compra');   // la serie B01 es de otro producto
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Giant, Atlas, 1.234.567,89, 2, 29, M, Rojo, B77, 3');       // sin referencia, precio con puntos y coma
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Bell, Casco, 0, , , , , , 1');                               // sin stock minimo, rodado, talle, color
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('cuadro, Raleigh, Cuadro 29, 90000, 1, 29, XL, Gris, , 1, Compra, ');     // serie automatica de cuadro
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('otro, Varios, Cosa, 100, 1, , , , , 2, Compra');                         // tipo que no es ninguno de los tres: serie con P
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES');
  }],

  ['producto nuevo confirmado: se da de alta con stock 0, el movimiento queda PENDIENTE y los demas admins reciben el aviso (el de baja, no)', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Trek, Marlin, 280000, 2, 29, M, Rojo, , 3, Compra Trek');
    await e.toca('movnew_ok');
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Bell, Luz, 15000, 1, , , Negro, A77, 10, Remito 5');           // serie propia
    await e.toca('movnew_ok');
    await e.toca('movnew_ok');                                                              // un segundo toque: ya no hay flujo
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Bell, Luz, 15000, 1, , , Negro, A77, 10, Remito 5');           // ahora la serie A77 ya existe: es el mismo producto
    await sim.correrDiferidos();
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES', 'SESIONES');
  }],

  ['producto nuevo con codigo de proveedor: el precio sale del catalogo (con el recargo del proveedor), hereda ficha y foto, y avisa si el codigo no esta', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('bicicleta, Raleigh, 7.0, 0, 1, 29, 17, Negro, , 1, Compra Dal Santo, BIN7.0-29C');
    await e.toca('movnew_ok');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('bicicleta, Stark, Cien, 0, 1, 26, 17, Azul, , 1, Compra, STK-100');
    await e.toca('movnew_ok');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('bicicleta, Stark, Doscientos, 0, 1, 26, 17, Azul, , 1, Compra, NO-ESTA');   // codigo que no esta: usa el precio escrito (0)
    await e.toca('movnew_ok');
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES');
  }],

  ['producto que ya existe en stock: ofrece sumar o crear con serie nueva; sumar manda una ENTRADA pendiente; la serie que alguien creo mientras tanto no se repite', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Raleigh, Mojave 2.0, 300000, 1, 29, 17, Negro, B01, 2, Remito 9');
    await e.toca('movsum_B01');
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Raleigh, Mojave 2.0, 300000, 1, 29, 17, Negro, B01, 1, Remito 10');
    await e.toca('movnew_auto');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Raleigh, Mojave 2.0, 300000, 1, 29, 17, Negro, B01, 1, Remito 11');
    await e.toca('movnew_ok');                          // la serie B01 existe: no se crea con esa
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Bell, Casco Sport, 15000, 1, , , , A01, 1, Remito 12');
    await e.toca('movsum_A01');
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES');
    // el boton de sumar sin haber empezado el flujo no hace nada
    await e.toca('movsum_B01');
    // la serie escrita a mano se controla otra vez al confirmar: si otro dio de alta esa misma mientras tanto, no se repite
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('bicicleta, Cube, Aim, 400000, 1, 29, M, Verde, B55, 1, Remito 13');
    cache.stock.push({ tipo: 'bicicleta', marca: 'Otra', modelo: 'Cosa', numero_serie: 'b55', _rowNum: 99 });
    await e.toca('movnew_ok');
    await e.toca('movnew_auto');
  }],

  ['entrada o salida de un producto que ya existe: busca (una, varias o ninguna coincidencia), pide cantidad y referencia, confirma; nada mueve el stock', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('mov_exist');                           // sin haber empezado
    await e.toca('movimiento', 'mov_exist');
    await e.toca('mov_e');
    await e.dice('zzzzz');
    await e.dice('talon');                               // dos coincidencias (la vendida tambien, porque es una ENTRADA... pero es una bici)
    await e.toca('mp_pick_B02');
    await e.dice('cero');
    await e.dice('0');
    await e.dice('-3');
    await e.dice('4');
    await e.dice('Remito 77');
    await e.toca('mov_ok');
    await e.toca('mov_ok');                              // doble toque
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES');
    await e.toca('movimiento', 'mov_exist', 'mov_s');
    await e.dice('casco');                               // una sola con stock (la otra esta vendida): una ENTRADA mostraria las dos
    await e.dice('2');
    await e.dice('Venta mostrador');
    await e.toca('main_menu');                           // cancela antes de confirmar
    await e.toca('movimiento', 'mov_exist', 'mov_e');
    await e.dice('casco');                               // para una ENTRADA un accesorio agotado si aparece
    await e.toca('mp_pick_NO-HAY');
    await e.toca('mp_pick_A02');                         // ya no esta en el estado de elegir
    await e.toca('movimiento', 'mov_exist', 'mov_e');
    await e.dice('cuadro');                              // un cuadro agotado NO se ofrece (solo los accesorios), aunque sea una entrada
    await e.toca('main_menu');
    await e.toca('movimiento', 'mov_exist', 'mov_e');
    await e.dice('casco');
    await e.toca('mp_pick_A02');
    await e.dice('6');
    await e.dice('Remito 78');
    await e.toca('mov_ok');
    await e.toca('movimiento', 'mov_exist', 'mov_s');
    await e.dice('raleigh');
    await e.toca('mp_pick_B01');
    await e.dice('1');
    await e.dice('Rotura');
    await e.toca('mov_ok');
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES');
  }],

  ['transferencia con el flujo de movimientos: busca el producto, elige el destino, confirma; si ya no esta en STOCK no transfiere nada', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('movimiento', 'mov_exist', 'mov_transf');
    await e.dice('zzzzz');
    await e.dice('casco sport');
    await e.toca('transf_galpon');
    await e.toca('transf_ok');
    g.hojas('STOCK');
    await e.toca('movimiento', 'mov_exist', 'mov_transf');
    await e.dice('raleigh');                              // una sola bici disponible de Raleigh (B01)... y el cuadro no
    await e.toca('transf_local');
    await e.toca('transf_ok');
    await e.toca('movimiento', 'mov_exist', 'mov_transf');
    await e.dice('giant');
    await e.toca('transf_local');
    await e.toca('movimiento', 'mov_exist', 'mov_transf');
    await e.dice('bell');
    await e.toca('mt_pick_NO-HAY');
    await e.toca('movimiento', 'mov_exist', 'mov_transf');
    await e.dice('a');                                    // varias coincidencias
    await e.toca('mt_pick_NO-HAY');
    await e.toca('mt_pick_B02');
    await e.toca('transf_galpon');
    // el producto desaparece de STOCK antes de confirmar (de la planilla: ronda 4, el traslado la lee)
    sim.hojas.STOCK.splice(1);
    await e.toca('transf_ok');
  }],

  ['"Pendientes": solo para admin y aprobador; sin nada lo dice; con mas de 5 movimientos o facturas muestra 5 de cada una y cuenta lo que falta', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('pendientes');
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('pendientes');
    await j.toca('fact_pend');
    const muchos = (n) => Array.from({ length: n }, (_, i) => i + 1);
    await base(g, {
      MOVIMIENTOS_PENDIENTES: [...muchos(7).map((i) => mov({ id_movimiento: `M${i}`, cantidad: i })), mov({ id_movimiento: 'M8', estado: 'aprobado' }), mov({ id_movimiento: '', estado: 'pendiente' })],
      FACTURAS: [...muchos(6).map((i) => factura({ id_factura: `F${i}`, factura_realizada: i % 2 ? '' : 'FALSE' })), factura({ id_factura: 'F9', factura_realizada: 'SI' }), factura({ id_factura: 'F10', factura_realizada: 'false', fecha: '' }), factura({ id_factura: 'F11', factura_realizada: ' false ' }), factura({ id_factura: 'F12', factura_realizada: '  ' })],
    });
    const a = g.como(apr(), 'Aprobadora');
    await a.toca('pendientes');
    await a.toca('fact_pend');
    await e.toca('fact_pend');
    // solo facturas, o solo movimientos
    await base(g, { FACTURAS: [factura({ id_factura: 'F1' })] });
    await j.toca('pendientes');
    await base(g, { MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M1' })] });
    await j.toca('pendientes');
    await j.toca('fact_pend');
  }],

  ['APROBAR: el stock cambia recien aca (una entrada suma, una salida resta sin bajar de cero, agotado = vendido, una entrada sobre agotado lo deja disponible) y queda en HISTORIAL', async (g) => {
    await base(g, {
      MOVIMIENTOS_PENDIENTES: [
        mov({ id_movimiento: 'M1', numero_serie: 'B01', id_producto: 'B01', tipo: 'entrada', cantidad: 3, telegram_id_operador: 302, nombre_operador: 'Empleado' }),
        mov({ id_movimiento: 'M2', numero_serie: 'B02', id_producto: 'B02', tipo: 'salida', cantidad: 5, telegram_id_operador: 302, nombre_operador: 'Empleado' }),
        mov({ id_movimiento: 'M3', numero_serie: 'B03', id_producto: 'B03', tipo: 'entrada', cantidad: 2, telegram_id_operador: 302, nombre_operador: 'Empleado' }),
        mov({ id_movimiento: 'M4', numero_serie: 'A01', id_producto: 'A01', tipo: 'salida', cantidad: 2, telegram_id_operador: 302, nombre_operador: 'Empleado' }),
        mov({ id_movimiento: 'M5', numero_serie: 'C01', id_producto: 'C01', tipo: 'transferencia', cantidad: 'x', telegram_id_operador: '' }),
        mov({ id_movimiento: 'M6', numero_serie: 'A01', id_producto: 'A01', tipo: 'entrada', cantidad: '' }),
        mov({ id_movimiento: 'M7', numero_serie: '', id_producto: 'a01', tipo: 'entrada', cantidad: 1 }),
      ],
    });
    g.hojas('STOCK');
    const e = g.como(emp(), 'Empleado');
    await e.toca('apr_M1');                           // el operador NO aprueba
    g.hojas('STOCK');
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('apr_M1', 'apr_M2', 'apr_M3', 'apr_M4', 'apr_M5', 'apr_M6', 'apr_M7');
    await sim.correrDiferidos();
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES', 'HISTORIAL');
  }],

  ['APROBAR lo que no se puede: un boton viejo, un movimiento ya procesado, un producto que ya no esta; no se toca nada', async (g) => {
    await base(g, {
      MOVIMIENTOS_PENDIENTES: [
        mov({ id_movimiento: 'M1', estado: 'aprobado', nombre_aprobador: 'Rafael' }),
        mov({ id_movimiento: 'M2', estado: 'rechazado' }),
        mov({ id_movimiento: 'M3', estado: '' }),
        mov({ id_movimiento: 'M4', numero_serie: 'B99', id_producto: 'B99' }),
        mov({ id_movimiento: 'M5', numero_serie: '', id_producto: '' }),
        mov({ id_movimiento: 'M6', estado: ' Pendiente ', numero_serie: 'b01' }),
        mov({ id_movimiento: 'M7', estado: ' Aprobado ', nombre_aprobador: 'Rafael' }),
      ],
    });
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('apr_M1', 'apr_M2', 'apr_M3', 'apr_M4', 'apr_M5', 'apr_M7', 'rej_M7', 'apr_NO-HAY');
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES', 'HISTORIAL');
    await j.toca('apr_M6');
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES', 'HISTORIAL');
    await j.toca('apr_M6');                            // otro toque
    await g.como(rafa(), 'Rafael').toca('apr_M6');     // y otro admin
    g.hojas('STOCK');
  }],

  ['RECHAZAR: pide el motivo, no cambia el stock, avisa al operador con el motivo; uno ya procesado o que desaparecio no se rechaza', async (g) => {
    await base(g, {
      MOVIMIENTOS_PENDIENTES: [
        mov({ id_movimiento: 'M1', numero_serie: 'B01', id_producto: 'B01', telegram_id_operador: 302, nombre_operador: 'Empleado', cantidad: 4 }),
        mov({ id_movimiento: 'M2', estado: 'aprobado', nombre_aprobador: 'Rafael' }),
        mov({ id_movimiento: 'M3', telegram_id_operador: '', tipo: '', cantidad: '', referencia_doc: '', nombre_operador: '', id_producto: '', fecha_creacion: '' }),
        mov({ id_movimiento: 'M4' }),
      ],
      SESIONES: [sesion(rafa(), 'WAIT_REJ', { movId: 'M4' }), sesion(apr(), 'WAIT_REJ', { movId: 'NO-HAY' })],
    });
    const e = g.como(emp(), 'Empleado');
    await e.toca('rej_M1');                           // el operador no rechaza
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('rej_NO-HAY');
    await j.toca('rej_M2');
    await j.toca('rej_M1');
    g.hojas('MOVIMIENTOS_PENDIENTES');
    await j.dice('el proveedor no lo mando'); await j.toca('rejok');
    await j.toca('rej_M3');
    await j.dice('no corresponde'); await j.toca('rejok');
    // mientras Rafael escribia el motivo de M4, Juan Pablo lo aprobo; y a la Aprobadora le desaparecio el suyo
    await j.toca('apr_M4');
    await g.como(rafa(), 'Rafael').dice('tarde');
    await g.como(rafa(), 'Rafael').toca('rejok');
    await g.como(apr(), 'Aprobadora').dice('no importa');
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES', 'HISTORIAL');
  }],

  ['facturas pendientes: "Datos OK" marca la factura como realizada (solo admin y aprobador); si ya no esta en la planilla no marca nada', async (g) => {
    await base(g, { FACTURAS: [factura({ id_factura: 'F1' }), factura({ id_factura: 'F2', nombre: 'Beto', precio_venta: 99000, fecha: '02-10-2026 09:00:00' })] });
    const e = g.como(emp(), 'Empleado');
    await e.toca('factok_F1');
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('fact_pend');
    await j.toca('factok_F1');
    await j.toca('factok_NO-HAY');
    g.hojas('FACTURAS');
    await j.toca('fact_pend');
  }],
]);
