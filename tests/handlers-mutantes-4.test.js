'use strict';
// El bot de la bicicleteria, LO QUE NO DEBE PASAR: los botones que se tocan en el turno equivocado (cada boton solo vale en su paso: fuera de turno no
// hace nada), los datos que se cargan a medias, y las cuentas finas de aprobar (un movimiento que no es entrada ni salida no mueve el stock; un estado que no
// es "vendido" no se pisa). REGLA DE LA CASA: el stock solo cambia cuando un admin APRUEBA. Cada escenario graba TODO lo que el bot contesta y lo compara con su
// dorado (tests/fixtures/handlers-mutantes-4/); ver tests/ayudas-mutantes.js. Todo inventado.
// Correr desde bot-node:  node tests/handlers-mutantes-4.test.js
//
// EQUIVALENTES que quedan vivos en lib/handlers.js tras las suites handlers-mutantes-1 a 5 (sin prueba posible; por que):
//  - los `|| ''` que Stryker cambia por "Stryker was here!" cuando el valor solo se compara contra una lista o contra otro texto (10, 11, 12, 27, 48, 50...):
//    el texto nuevo no es "vendido", ni un estado, ni un tipo: el resultado es el mismo.
//  - toLowerCase -> toUpperCase en 62:18, 108, 137, 886 (se comparan los dos lados ya en minuscula o ambos pasan por la misma funcion).
//  - 11:30, 11:71 y 191:18 (trim): `mismaSerie` y la frase ya se limpian antes; 62:40 `/\s+/` -> `/\s/`: el filtro de mas de 2 letras saca lo que sobra.
//  - maximumFractionDigits (78, 79, 337, 1079, 1080): el precio ya paso por round5000 o por el reemplazo de puntos: siempre entero.
//  - 496:20 y 496:68 `> 5` -> `>= 5`: con exactamente 5 el "y N mas" da 5 - 5 = 0, igual.
//  - 523:9 `< 0` -> `<= 0`: poner 0 donde ya hay 0; 524:57 `nuevoStock > 0 && ...` y `>= 0`: la rama del 0 ya se resolvio antes, no hay stock negativo.
//  - `dniIdx >= 2` -> `> 2` (597, 999, y 594:33 y 993:37 del lugar del precio): con el DNI justo en el tercer lugar la rama del DNI y la posicional dan los
//    mismos campos, y el lugar del precio es el mismo (2 + 3 = 5; 2 + 2 = 4). (Los demas cambios de esa condicion los atrapa handlers-precio-coma.)
//  - 609:78, 699:75, 939:62, 1012:74 (`',' -> '.'`): el texto ya se partio por coma, el precio nunca trae una; 602:36, 699:38 y 1002:41 (`|| '0'`):
//    el precio vacio da 0 igual mas abajo; 701:24 `idx++` del rodado: despues no se usa.
//  - 609:24 y 1012:24 (el `.trim()` del precio): cada campo ya salio recortado del split por coma.
//  - 685:20 y 685:46: el largo minimo de 3 campos descarta las lineas vacias de todos modos.
//  - 721:22 (`fileInfo?.result`): getFile siempre responde un objeto; 735:73 ('[]' contra ''): ninguno de los dos tiene productos.
//  - 15:23/16:23 (filtrar las sesiones sin telegram_id): la busqueda posterior por id ya las ignora; 49:62, 156:23, 183:92, 207:86, 303:92: ramas por defecto que
//    no se ven en ningun mensaje ni en lo que se guarda.
//  - 726:53 (el '/' de la fecha): now() ya la da con guiones y no hay '/' que cambiar; 1046:39 y 1185:39 (startsWith('venta_ok_') con ''): el slice de una serie vacia da lo mismo que null.
const { dorados, persona, bici, acc, cuadro, mov, factura, sesion, sim, cache } = require('./ayudas-mutantes');

const jp = () => persona('administrador', { telegram_id: 301, nombre: 'Juan Pablo' });
const rafa = () => persona('administrador', { telegram_id: 303, nombre: 'Rafael' });
const apr = () => persona('aprobador', { telegram_id: 304, nombre: 'Aprobadora' });
const emp = () => persona('operador', { telegram_id: 302, nombre: 'Empleado' });
const sinId = () => ({ telegram_id: '', nombre: 'Fila sin id', rol: 'administrador', activo: 'TRUE', fecha_alta: '' });
const STOCK = () => [
  bici({ numero_serie: 'B01', stock_actual: 2, estado_unidad: 'disponible' }),
  bici({ numero_serie: 'B00', marca: 'Giant', modelo: 'Talon', rodado: 29, talle: 'M', color: 'Rojo', stock_actual: 1, codigo_proveedor: 'BIN7.0-29C', ficha_tecnica: '', foto_url: '' }),
  bici({ tipo: 'accesorio', numero_serie: 'B02', marca: 'Giant', modelo: 'Talon', rodado: 29, talle: 'M', color: 'Rojo', stock_actual: 1, ubicacion: 'galpon', codigo_proveedor: 'BIN7.0-29C', ficha_tecnica: 'Aluminio', foto_url: 'FOTO-B02' }),
  bici({ tipo: 'accesorio', numero_serie: 'B03', marca: 'Trek', modelo: 'Loki', rodado: 27.5, talle: 'L', color: 'Verde', stock_actual: 1, ubicacion: '', estado_unidad: 'reservado' }),
  bici({ numero_serie: 'B04', marca: 'Giant', modelo: 'Atlas', rodado: 29, talle: 'M', color: 'Azul', stock_actual: 1 }),
  bici({ numero_serie: 'B05', marca: 'Giant', modelo: 'Atlas', rodado: 29, talle: 'M', color: 'Azul', stock_actual: 1, ubicacion: 'galpon' }),
  bici({ numero_serie: 'B06 ', marca: 'Cube', modelo: 'Aim', rodado: 29, talle: 'S', color: 'Gris', stock_actual: 2 }),
  acc({ numero_serie: 'A01', stock_actual: 5, precio_max: 15000.75 }),
  acc({ numero_serie: 'A02', marca: 'Bell', modelo: 'Casco Pro', stock_actual: 3, precio_max: 300000.5, tipo: '' }),
  acc({ numero_serie: '', marca: '', modelo: 'Fantasma', stock_actual: 2 }),
  cuadro({ numero_serie: 'C01', stock_actual: 1 }),
];
const CATALOGO = [{ codigo_proveedor: 'BIN7.0-29C', costo: '100000', proveedor: 'Dal Santo', detalle_original: 'Bici 7.0 R29 C' }];
const base = (g, extra = {}) => g.planilla({ USUARIOS: [jp(), rafa(), apr(), emp(), sinId()], STOCK: STOCK(), CATALOGO_PROVEEDORES: CATALOGO, VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });

// Los datos de sesion con TODO lo que cualquier paso podria necesitar: asi cada boton "fuera de turno" tiene con que trabajar si por error se atendiera.
const DATOS = { id: 'B09', auto: false, tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Mojave 2.0', precio: '300000', precioMin: '250000', precioCosto: '100000', codigoProv: '', stMin: '1', rodado: '29', talle: '17', color: 'Negro', cantidad: 2, referencia: 'Remito', numero_serie: 'B01', id_producto: 'B01', destino: 'galpon', origen: 'local', ubic_actual: 'local', ubicacion: 'local', driveUrl: null, productos: [{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 1, precio_unitario: '1000', rodado: '' }], descripcion: 'Raleigh Mojave 2.0', nombre: 'Ana', domicilio: 'Calle 1', dni_cuit: '12345678', forma_pago: 'Efectivo', mail: '', telefono: '', movId: 'M1', cat: 'bicicleta' };
// Cada boton con el paso donde SI vale (los demas pasos lo ignoran).
const BOTON_DE = {
  mov_nuevo: 'MOV_INICIO', mov_exist: 'MOV_INICIO', mov_transf: 'MOV_TIPO', mov_e: 'MOV_TIPO', mov_s: 'MOV_TIPO',
  movsum_B01: 'MOV_NUEVO_CONF', movnew_ok: 'MOV_NUEVO_CONF', movnew_auto: 'MOV_NUEVO_CONF',
  mt_pick_B01: 'MOV_TRANSF_PICK', transf_local: 'MOV_TRANSF_DEST', transf_galpon: 'MOV_TRANSF_DEST', transf_ok: 'MOV_TRANSF_CONF',
  mp_pick_B01: 'MOV_PROD_PICK', mov_ok: 'MOV_CONF', fact_ok: 'FACT_CONF',
  fprov_local: 'FACT_PROV_UBIC', fprov_galpon: 'FACT_PROV_UBIC', fprov_ok: 'FACT_PROV_CONF',
  t2_or_local: 'TRANSF2_ORIGEN', t2_or_galpon: 'TRANSF2_ORIGEN', t2_cat_bici: 'TRANSF2_CAT', t2_pick_B01: 'TRANSF2_PICK', t2_ok: 'TRANSF2_CONF',
  vr_edit: 'VR_CONF', vr_ok: 'VR_CONF', venta_edit: 'VENTA_CONF', venta_ok_B01: 'VENTA_CONF', vrap_ok_B01: 'VRAP_CONF',
};
const CLIENTE = 'Ana Perez, Calle 1, 12345678, B, 280000, Efectivo, ana@example.invalid, 1155550000';
const PASOS = [...new Set(Object.values(BOTON_DE))];
const ajena = ['ficha_NO-HAY', 'prod_NO-HAY'];

dorados('handlers-mutantes-4', [
  ['cada boton solo vale en SU paso: tocado sin haber empezado o en otro paso no hace nada (ni mueve el stock ni guarda nada)', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    for (const [boton, paso] of Object.entries(BOTON_DE)) {
      for (const estado of ['', paso === 'MOV_INICIO' ? 'MOV_TIPO' : 'MOV_INICIO']) {
        cache.sesiones = estado ? [{ telegram_id: 301, estado, datos: JSON.stringify(DATOS) }] : [];
        await j.toca(boton);
      }
    }
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES', 'VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS', 'FACTURAS', 'COMPRAS', 'USUARIOS');
  }],

  ['en cada paso, un boton de otra cosa (que no es el de ese paso) no se toma por el del paso: la sesion y las planillas quedan como estaban', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    for (const paso of PASOS) {
      for (const boton of ajena) {
        cache.sesiones = [{ telegram_id: 301, estado: paso, datos: JSON.stringify(DATOS) }];
        await j.toca(boton);
      }
    }
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES', 'VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS', 'FACTURAS', 'COMPRAS');
  }],

  ['un ADMIN que carga un movimiento no se avisa a si mismo: el aviso va a los OTROS admins y aprobadores activos (no a un renglon sin id ni a uno de baja)', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('movimiento', 'mov_exist', 'mov_e');
    await j.dice('casco sport', '3', 'Remito 1');
    await j.toca('mov_ok');
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('accesorio, Bell, Luz, 15000, , , , , , 4, Remito 2');
    await j.toca('movnew_ok');
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('accesorio, Giant, Talon, 300000, 1, 29, M, Rojo, B02, 2, Remito 3');
    await j.toca('movsum_B02');
    g.hojas('MOVIMIENTOS_PENDIENTES', 'STOCK');
  }],

  ['producto nuevo con la serie de uno que ya existe: solo si TODO coincide (marca, modelo, talle y color, sin mirar mayusculas) ofrece sumar; si difiere una sola cosa es "otro producto"; sin stock minimo queda en 1', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    for (const [titulo, linea] of [
      ['igual en todo', 'accesorio, Giant, Talon, 300000, 1, 29, M, Rojo, B02, 1, Remito'],
      ['igual con otras mayusculas', 'accesorio, GIANT, talon, 300000, 1, 29, m, rojo, B02, 1, Remito'],
      ['difiere la marca', 'accesorio, Trek, Talon, 300000, 1, 29, M, Rojo, B02, 1, Remito'],
      ['difiere el modelo', 'accesorio, Giant, Atlas, 300000, 1, 29, M, Rojo, B02, 1, Remito'],
      ['difiere el talle', 'accesorio, Giant, Talon, 300000, 1, 29, L, Rojo, B02, 1, Remito'],
      ['difiere el color', 'accesorio, Giant, Talon, 300000, 1, 29, M, Azul, B02, 1, Remito'],
      ['sin talle ni color (la existente los tiene)', 'accesorio, Giant, Talon, 300000, 1, 29, , , B02, 1, Remito'],
    ]) {
      g.nota(titulo);
      await e.toca('movimiento', 'mov_nuevo');
      await e.dice(linea);
    }
    g.nota('sin stock minimo: queda en 1 en la sesion y en la planilla');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('accesorio, Bell, Luz, 15000, , , , , A55, 4, Remito 2');
    await e.toca('movnew_ok');
    g.nota('con codigo de proveedor: hereda la ficha y la foto del que las tiene (no del primero con ese codigo)');
    await e.toca('movimiento', 'mov_nuevo');
    await e.dice('bicicleta, Raleigh, 7.0, 0, 1, 29, 17, Negro, B77, 1, Compra, bin7.0-29c');
    await e.toca('movnew_ok');
    g.hojas('STOCK', 'MOVIMIENTOS_PENDIENTES');
  }],

  ['transferir con el flujo de movimientos un producto sin ubicacion cargada: dice "sin ubicación"', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('movimiento', 'mov_exist', 'mov_transf');
    await e.dice('loki');
    await e.toca('transf_local');
    await e.toca('movimiento', 'mov_exist', 'mov_transf');
    await e.dice('a');
    await e.toca('mt_pick_B03');
    await e.toca('transf_galpon');
    await e.toca('transf_ok');
    await sim.correrDiferidos();
    g.hojas('STOCK', 'VISTA_BICIS');
  }],

  ['transferir PRODUCTO (local <-> galpon): una busqueda con UN solo resultado guarda su rodado, talle y color; y la vista se rearma al transferir', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('transf2', 't2_or_local', 't2_cat_bici');
    await e.dice('mojave');
    await e.toca('t2_ok');
    await sim.correrDiferidos();
    g.hojas('STOCK', 'VISTA_BICIS');
  }],

  ['APROBAR: un movimiento que no es entrada ni salida (transferencia, sin tipo) no mueve el stock; un estado que no es "vendido" (reservado) no se pisa; la vista se rearma', async (g) => {
    await base(g, {
      MOVIMIENTOS_PENDIENTES: [
        mov({ id_movimiento: 'M1', numero_serie: 'B01', id_producto: 'B01', tipo: 'transferencia', cantidad: 1 }),
        mov({ id_movimiento: 'M2', numero_serie: 'B04', id_producto: 'B04', tipo: '', cantidad: 1 }),
        mov({ id_movimiento: 'M3', numero_serie: 'B03', id_producto: 'B03', tipo: 'entrada', cantidad: 2 }),
        mov({ id_movimiento: 'M4', numero_serie: 'B05', id_producto: 'B05', tipo: 'salida', cantidad: 1 }),
        mov({ id_movimiento: 'M5', numero_serie: 'B06 ', id_producto: 'B06 ', tipo: 'salida', cantidad: 1 }),
      ],
    });
    const j = g.como(jp(), 'JuanPablo');
    for (const m of ['M1', 'M2', 'M3', 'M4', 'M5']) {
      await j.toca(`apr_${m}`);
      await sim.correrDiferidos();
      g.hojas('STOCK', 'VISTA_BICIS');
    }
    g.hojas('MOVIMIENTOS_PENDIENTES', 'HISTORIAL');
  }],

  ['"Pendientes" con exactamente 5 movimientos y 5 facturas no dice que falten; el aprobador marca facturas; el alta de un usuario administrador vale', async (g) => {
    const cinco = (i) => i + 1;
    await base(g, {
      MOVIMIENTOS_PENDIENTES: Array.from({ length: 5 }, (_, i) => mov({ id_movimiento: `M${cinco(i)}` })),
      FACTURAS: Array.from({ length: 5 }, (_, i) => factura({ id_factura: `F${cinco(i)}` })),
    });
    const a = g.como(apr(), 'Aprobadora');
    await a.toca('pendientes');
    await a.toca('fact_pend');
    await a.toca('factok_F1');
    await base(g, { FACTURAS: Array.from({ length: 5 }, (_, i) => factura({ id_factura: `F${cinco(i)}` })) });
    await a.toca('fact_pend');
    g.hojas('FACTURAS');
    g.nota('7 movimientos y 1 factura / 1 movimiento y 8 facturas: el "y N mas" cuenta solo lo que sobra de cada uno');
    await base(g, { MOVIMIENTOS_PENDIENTES: Array.from({ length: 7 }, (_, i) => mov({ id_movimiento: `N${i}` })), FACTURAS: [factura({ id_factura: 'G0' })] });
    await a.toca('pendientes');
    await base(g, { MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'P0' })], FACTURAS: Array.from({ length: 8 }, (_, i) => factura({ id_factura: `H${i}` })) });
    await a.toca('pendientes');
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('adm_user');
    await j.dice('9003, Nueva Admin, administrador');
    await j.toca('useralta_ok');
    g.hojas('USUARIOS');
    // el panel admin: la cuenta de productos de la planilla no cuenta filas fantasma (sin serie ni marca)
    await j.toca('adm_reload');
  }],

  ['venta con factura y venta rapida con precios con decimales (el sugerido se muestra con coma), sin DNI reconocible (mail y telefono opcionales), y con la serie escrita con espacios', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('vender_A01');
    await e.dice('Ana, Calle 1, 12345678, B, 280000, Efectivo');
    await e.toca('venta_edit');
    await e.toca('vender_A02');
    await e.dice('Beto, Calle 2, 12345, C, 99000, Efectivo');                       // sin DNI reconocible, 6 datos
    await e.toca('venta_ok_A02');
    await e.toca('vender_A01');
    await e.dice('Cata, Calle 3, 12345, C, 15000, Efectivo, cata@example.invalid, 1155550000');   // sin DNI reconocible, con mail y telefono
    await e.toca('venta_ok_A01');
    await e.toca('vrap_A01');
    await e.dice('Dora, Efectivo');
    await e.toca('vrap_ok_A01');
    await e.toca('vrap_A02');
    await e.dice('Eli, Efectivo');
    await e.toca('vrap_ok_A02');
    g.nota('la serie del producto tiene un espacio al final (dato sucio de la planilla)');
    await e.toca('vender_B06 ');
    await e.dice(CLIENTE);
    await e.toca('venta_ok_B06');
    await e.toca('vrap_B06 ');
    await e.dice('Fede, Efectivo');
    await e.toca('vrap_ok_B06');
    await sim.correrDiferidos();
    g.hojas('STOCK', 'FACTURAS', 'VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS', 'VISTA_BICIS');
  }],

  ['el DNI o el CUIT se reconoce solo si es el campo ENTERO (no si esta dentro de otro texto ni tiene cifras de mas); en "Registrar Venta" el precio 0 vale', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    for (const linea of [
      'Ana 20-12345678-9, Calle 1, 12345678, B, Casco, 1000',
      '20-12345678-90, Calle 1, 12345678, B, Casco, 1000',
      'Ana, Calle 11-1234567-8 piso, 12345678, B, Casco, 1000',
      'Ana, Calle 1, 1234567890, 12345678, B, Casco, 1000',
      'Ana, Calle 1, 12345678 piso, 20-12345678-9, B, Casco, 1000',
      'Ana, Calle 1, 20-12345678-9, B, Casco, 1000',
      'Ana, Calle 1, 1234567, A, Casco, 1000',
      'Ana, Calle 1, 123456, A, Casco, 1000',
      'Ana, Calle 1, 123456789, A, Casco, 1000',
    ]) {
      await j.toca('factura');
      await j.dice(linea);
    }
    await j.toca('venta_rapida', 'vr_acc');
    await j.dice('Juan, Casco, 0, Efectivo');
    await j.toca('vr_ok');
    g.hojas('VENTAS_ACCESORIOS');
  }],
]);
