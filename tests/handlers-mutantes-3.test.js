'use strict';
// El bot de la bicicleteria, VENTAS, FACTURAS Y ADMIN: la venta rapida de un producto (desde su ficha), la venta con factura, "Registrar Venta" sin
// producto, los datos de factura sueltos, el panel admin, la carga por factura de proveedor (foto o a mano) y la transferencia entre local y galpon.
// REGLA DE LA CASA: la venta baja el stock SOLO al confirmar. Cada escenario graba TODO lo que el bot contesta, la sesion y las filas que quedan, y lo
// compara con su dorado (tests/fixtures/handlers-mutantes-3/); ver tests/ayudas-mutantes.js. Todo inventado.
// Correr desde bot-node:  node tests/handlers-mutantes-3.test.js
const { dorados, persona, bici, acc, cuadro, sesion, sim, axios, cache, conAxios, botonMonto } = require('./ayudas-mutantes');

const jp = () => persona('administrador', { telegram_id: 301, nombre: 'Juan Pablo' });
const apr = () => persona('aprobador', { telegram_id: 304, nombre: 'Aprobadora' });
const emp = () => persona('operador', { telegram_id: 302, nombre: 'Empleado' });
const STOCK = () => [
  bici({ numero_serie: 'B01', stock_actual: 2, estado_unidad: 'disponible' }),
  bici({ numero_serie: 'B02', marca: 'Giant', modelo: 'Talon', rodado: 29, talle: 'M', color: 'Rojo', stock_actual: 1, ubicacion: 'galpon', precio_max: 0, descripcion: 'Aluminio' }),
  bici({ numero_serie: 'B03', marca: 'Giant', modelo: 'Talon', rodado: 29, talle: 'L', color: 'Rojo', stock_actual: 0, estado_unidad: 'vendido' }),
  bici({ numero_serie: 'B04', marca: 'Trek', modelo: 'Loki', rodado: '', talle: '', color: '', stock_actual: 1, estado_unidad: '', precio_max: 412500 }),
  acc({ numero_serie: 'A01', stock_actual: 5 }),
  acc({ numero_serie: 'A02', marca: 'Bell', modelo: 'Casco Pro', tipo: '', stock_actual: 2, estado_unidad: '', precio_max: '' }),
  cuadro({ numero_serie: 'C01', stock_actual: 1 }),
];
const base = (g, extra = {}) => g.planilla({ USUARIOS: [jp(), apr(), emp()], STOCK: STOCK(), VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });
const CLIENTE = 'Ana Perez, Calle 1, 12345678, B, 280000, Efectivo, ana@example.invalid, 1155550000';
/** Lo que cambio EN LA PLANILLA mientras tanto (ronda 4: la venta lee la fila real de STOCK, no el cache): el stock de esa serie, o (sin stock) su fila sacada. */
const enLaPlanilla = (serie, stock) => {
  const h = sim.hojas.STOCK;
  const i = h.findIndex(r => r[h[0].indexOf('numero_serie')] === serie);
  if (stock === undefined) h.splice(i, 1); else h[i][h[0].indexOf('stock_actual')] = stock;
};

dorados('handlers-mutantes-3', [
  ['"Registrar Venta" sin producto: tipo, datos (con la forma de pago con comas), editar, confirmar y los errores; solo se anota, no toca el stock', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('venta_rapida');
    await e.toca('vr_acc');
    await e.dice('Juan Perez, Casco, 15000');
    await e.dice('Juan Perez, Casco, mucho, Efectivo');
    await e.dice('Juan Perez, Casco, -5, Efectivo');
    await e.dice('Juan Perez, Casco nutcase, 15.000,50, Efectivo, 3 cuotas');   // centavos o cuotas: pregunta (23/11)
    await e.toca(botonMonto(e, 'junto'));
    await e.toca('vr_edit');
    await e.dice('Juan Perez, Casco nutcase, 15000, Debito');
    await e.toca('vr_ok');
    await e.toca('vr_ok');                       // otro toque: ya no hay venta abierta
    await e.toca('venta_rapida');
    await e.toca('vr_bici');
    await e.dice(' , Bici usada, 100000, Efectivo');
    await e.dice('Beto, Bici usada, 100000, Efectivo');
    await e.toca('vr_ok');
    await e.toca('vr_edit');                     // sin venta abierta
    g.hojas('VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS', 'STOCK');
  }],

  ['VENTA RAPIDA desde la ficha: nombre y forma de pago, confirma y recien ahi baja el stock; la ultima unidad queda vendida; sin precio dice "sin precio"', async (g) => {
    await base(g);
    const o = g.como(emp(), 'Empleado');
    await o.toca('vrap_A01');
    g.hojas('STOCK');
    await o.dice('Juan Perez');
    await o.dice('Juan Perez, Efectivo, 3 cuotas');
    g.hojas('STOCK');
    await o.toca('vrap_ok_A01');
    await o.toca('vrap_ok_A01');
    await o.toca('vrap_B02');                    // la ultima unidad, sin precio cargado
    await o.dice('Beto, Debito');
    await o.toca('vrap_ok_B02');
    await o.toca('vrap_B04');                    // sin estado cargado: sigue disponible
    await o.dice('Carla, Efectivo');
    await o.toca('vrap_ok_B04');
    await o.toca('vrap_A02');                    // accesorio sin tipo ni precio
    await o.dice('Dora, Efectivo');
    await o.toca('vrap_ok_A02');
    await o.toca('vrap_C01');                    // un cuadro va a ventas de bicis
    await o.dice('Eli, Efectivo');
    await o.toca('vrap_ok_C01');
    g.hojas('STOCK', 'VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS');
  }],

  ['VENTA RAPIDA que no se puede: producto que no existe, ya vendido, boton de otra venta, boton sin venta abierta, el producto que cambia mientras tanto', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('vrap_NO-ESTA');
    await j.toca('vrap_B03');
    await j.toca('vrap_ok_B02');                 // nada abierto
    await j.toca('vrap_A01');
    await j.dice('Juan Perez, Efectivo');
    await j.toca('vrap_ok_B01');                 // el boton de OTRA venta: avisa y deja la abierta
    await j.toca('vrap_ok');                     // sin numero en el boton: usa el de la venta abierta
    g.hojas('STOCK', 'VENTAS_ACCESORIOS');
    await j.toca('vrap_A01');
    await j.dice('Otra, Efectivo');
    enLaPlanilla('A01', 0);      // mientras tanto, otro la vendio
    await j.toca('vrap_ok_A01');
    await j.toca('vrap_A01');
    await j.dice('Otra, Efectivo');
    enLaPlanilla('A01');   // o la sacaron de la planilla
    await j.toca('vrap_ok_A01');
    g.hojas('STOCK', 'VENTAS_ACCESORIOS');
  }],

  ['VENTA CON FACTURA: los datos del cliente (el DNI en cualquier lugar), editar, confirmar baja el stock y deja la factura pendiente; los errores', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('vender_NO-ESTA');
    await e.toca('vender_B03');
    await e.toca('vender_B01');
    await e.dice('Ana, Calle 1');
    await e.dice('Ana Perez, Calle 1, 12345678, X, 280000, Efectivo');
    await e.dice('Ana Perez, Calle 1, 12345678, B, mucho, Efectivo');
    await e.dice('Ana Perez, Calle 1, 12345678, B, -1, Efectivo');
    await e.dice(CLIENTE);
    await e.toca('venta_edit');
    await e.dice('Ana Perez, Calle 1, 20-12345678-9, b, 280.000, Efectivo');
    g.hojas('STOCK');
    await e.toca('venta_ok_B01');
    await e.toca('venta_ok_B01');                // otro toque
    g.hojas('STOCK', 'FACTURAS', 'VENTAS_BICICLETAS');
    await e.toca('vender_B02');                  // sin precio sugerido; nombre con coma antes del DNI
    await e.dice('Perez, Ana, Calle 1, 12.345.678, c, 99,5, Debito, 3 cuotas');
    await e.dice('Perez, Ana, Calle 1, 12345678, c, 99,5, Debito');   // centavos o cuotas: pregunta (23/11)
    await e.toca(botonMonto(e, 'junto'));
    await e.toca('venta_ok');                 // sin numero en el boton: usa el de la venta abierta
    await e.toca('vender_A01');                  // accesorio: va a ventas de accesorios; sin mail ni telefono
    await e.dice('Beto, Calle 2, 30111222, A, 15000, Efectivo');
    await e.toca('venta_ok_A01');
    await e.toca('vender_C01');
    await e.dice('Cata, Calle 3, 30111222, A, , Efectivo');                   // precio vacio: no queda en 0, se vuelve a pedir (23/11, ronda 2)
    await e.dice('Cata, Calle 3, 30111222, A, 0, Efectivo');
    await e.toca('venta_ok_C01');
    await e.toca('vender_B04');
    await e.dice('Dani, Calle 3, 30111222, A, 15000, Efectivo, dani@example.invalid, +54 9 11 5555-0000');
    await e.toca('venta_edit');
    await e.dice('Dani, Calle 3, 30111222, A, 15000, Efectivo, dani@example.invalid, +54 9 11 5555-0000');
    await e.toca('venta_ok_B04');
    g.hojas('STOCK', 'FACTURAS', 'VENTAS_BICICLETAS', 'VENTAS_ACCESORIOS');
  }],

  ['VENTA CON FACTURA que no se puede: boton de otra venta, sin venta abierta, producto vendido o desaparecido mientras tanto', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('venta_ok_B01');
    await e.toca('vender_B01');
    await e.dice(CLIENTE);
    await e.toca('venta_ok_B02');
    enLaPlanilla('B01', 0);
    await e.toca('venta_ok_B01');
    await e.toca('vender_B02');
    await e.dice(CLIENTE);
    enLaPlanilla('B02');
    await e.toca('venta_ok_B02');
    // una sesion sin serie (el bot nunca la deja asi): la serie del boton no alcanza, no se vende nada
    await g.planilla({ USUARIOS: [jp(), emp()], STOCK: STOCK(), FACTURAS: [], VENTAS_BICICLETAS: [], SESIONES: [sesion(emp(), 'VENTA_CONF', { descripcion: 'Bici', nombre: 'Ana', domicilio: 'Calle', dni_cuit: '1', tipo: 'B', precio: '1000', forma_pago: 'Efectivo' })] });
    await g.como(emp(), 'Empleado').toca('venta_ok_b04');
    g.hojas('STOCK', 'FACTURAS');
  }],

  ['datos de factura sueltos (Panel Admin > Cargar Datos Factura): formato con el DNI en cualquier lugar, tipo, precio, confirmar; los errores', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('admin');
    await j.toca('factura');
    await j.dice('Ana, Calle');
    await j.dice('Ana Perez, Calle 1, 12345678, X, Casco, 15000');
    await j.dice('Ana Perez, Calle 1, 12345678, B, Casco, mucho');
    await j.dice('Ana Perez, Calle 1, 12345678, B, Casco, -3');
    await j.dice('Ana Perez, Calle 1, 12345678, b, Casco nutcase, 15.000,50, ana@example.invalid, 1155550000');
    await j.toca('fact_ok');
    await j.toca('fact_ok');                         // otro toque
    await j.toca('factura');
    await j.dice('Perez, Ana, Calle 1, 20-12345678-9, A, Bici, 100000');
    await j.toca('fact_ok');
    await j.toca('factura');
    await j.dice('Beto, Calle 2, 12345, C, Cosa, 100');                   // sin DNI reconocible: va por orden
    await j.toca('fact_ok');
    await j.toca('factura');
    await j.dice('Dora, Calle 2, 30111222, C');                           // sin descripcion ni precio (son 4: faltan)
    await j.dice('Dora, Calle 2, 30111222, C, , ');                       // seis campos, descripcion y precio vacios: el precio vacio se vuelve a pedir
    await j.dice('Dora, Calle 2, 30111222, C, , 0');                      // con un 0 escrito, vale
    await j.toca('fact_ok');
    g.hojas('FACTURAS');
    const e = g.como(emp(), 'Empleado');
    await e.toca('factura');                         // la carga de la factura suelta no pide permiso de admin en el boton
  }],

  ['PANEL ADMIN: solo un administrador lo abre; recargar datos; agregar usuarios (formato, rol, ya existe); el operador y el aprobador no obtienen nada', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('admin');
    for (const q of [g.como(emp(), 'Empleado'), g.como(apr(), 'Aprobadora')]) await q.toca('admin', 'adm_reload', 'adm_user', 'fact_prov', 'fact_prov_foto', 'fact_prov_texto');
    await j.toca('adm_reload');
    await j.toca('adm_user');
    await j.dice('9001,Rafa');
    await j.dice('9001, Rafa, jefe');
    await j.dice('302, Otro, operador');
    await j.toca('adm_user');
    await j.dice('9001, Rafa, aprobador');
    await j.toca('useralta_ok');
    await j.toca('adm_user');
    await j.dice('9002, Nora, operador, de mas');
    g.hojas('USUARIOS');
  }],

  ['CARGA POR FACTURA DE PROVEEDOR con la IA: foto o PDF, se guarda en Drive, se elige la ubicacion y va a COMPRAS (pendiente); el stock no se toca', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    const PRODUCTOS = [{ tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Scout 2.0', cantidad: 2, precio_unitario: '150000', rodado: '26' }, { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 3, precio_unitario: '15000', rodado: '' }];
    await j.toca('fact_prov');
    await j.toca('fact_prov_foto');
    await j.dice('hola');
    sim.telegram.ocr = '```json\n' + JSON.stringify(PRODUCTOS) + '\n```';
    await g.espiando(() => j.manda({ photo: [{ file_id: 'chica' }, { file_id: 'grande' }] }));
    await j.toca('fprov_galpon');
    await j.toca('fprov_ok');
    g.hojas('COMPRAS', 'STOCK');
    // documento (imagen): toma el tipo y la extension del archivo; Drive caido: sigue sin link
    await j.toca('fact_prov', 'fact_prov_foto');
    const post = axios.post;
    const conRuta = (ruta, drive = true) => ({ post: async (url, body, ...r) => (/getFile$/.test(url) ? { data: { ok: true, result: { file_path: ruta } } } : (!drive && url.includes('/upload/drive') ? Promise.reject(new Error('Drive caido')) : post(url, body, ...r))) });
    await g.consola(() => conAxios(conRuta('docs/factura.', false), () => j.manda({ document: { file_id: 'DOC', mime_type: 'image/png' } })));
    await j.toca('fprov_local');
    await j.toca('fprov_ok');
    await j.toca('fact_prov', 'fact_prov_foto');
    await g.espiando(() => conAxios(conRuta('docs/escaneo.png'), () => j.manda({ document: { file_id: 'DOC2' } })));
    await j.toca('fprov_local');
    await j.toca('fprov_ok');
    g.hojas('COMPRAS');
  }],

  ['CARGA POR FACTURA que falla: sin archivo, la IA caida o sin nada, nada legible, JSON roto o una lista enorme; la carga sigue esperando la foto y no se toca nada', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    const post = axios.post;
    await j.toca('fact_prov', 'fact_prov_foto');
    await conAxios({ post: async (url, body, ...r) => (/getFile$/.test(url) ? { data: { ok: true } } : post(url, body, ...r)) }, () => j.manda({ photo: [{ file_id: 'F' }] }));
    await j.toca('fact_prov_foto');
    await g.consola(() => conAxios({ post: async (url, body, ...r) => { if (/groq/.test(url)) throw new Error('Groq caido'); return post(url, body, ...r); } }, () => j.manda({ photo: [{ file_id: 'F' }] })));
    for (const ocr of ['no veo ningun producto', '[{"tipo": "bicicleta", "marca": ]', '[]']) {
      await j.toca('fact_prov_foto');
      sim.telegram.ocr = ocr;
      await g.consola(() => j.manda({ photo: [{ file_id: 'F' }] }));
    }
    await j.toca('fact_prov_foto');
    await conAxios({ post: async (url, body, ...r) => (/groq/.test(url) ? { data: { choices: [] } } : post(url, body, ...r)) }, () => j.manda({ photo: [{ file_id: 'F' }] }));
    await j.toca('fact_prov_foto');
    sim.telegram.ocr = JSON.stringify(Array.from({ length: 120 }, (_, i) => ({ tipo: 'accesorio', marca: `Marca ${i}`, modelo: `Modelo largo numero ${i}`, cantidad: 1, precio_unitario: '1000', rodado: '' })));
    await j.manda({ photo: [{ file_id: 'F' }] });
    g.hojas('COMPRAS');
  }],

  ['CARGA MANUAL por factura: un producto por linea; el tipo que no esta en la lista es bicicleta; el que no cierra se pregunta; los botones fuera de turno no hacen nada', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('fact_prov', 'fact_prov_texto');
    await j.dice('uno, dos\ntres');
    await j.dice(['bicicleta, Raleigh, Scout 2.0, 2, 150.000, 26', 'accesorio, Bell, Casco Nutcase, 3, 15000,', 'Giant, Talon, 1, 200000, 29', 'bicicleta, Trek, Marlin, descripcion larga, 1, 250000, 27.5', 'solo, dos', 'Venzo, Loki, , ', '', 'otro, Caja, Chica, x, , ', 'CUADRO, Raleigh, Cuadro 29, 2, 90,5, 29'].join('\n'));
    await j.dice(['bicicleta, Raleigh, Scout 2.0, 2, 150.000, 26', 'accesorio, Bell, Casco Nutcase, 3, 15000,', 'Giant, Talon, 1, 200000, 29', 'bicicleta, Trek, Marlin, descripcion larga, 1, 250000, 27.5', 'Venzo, Loki, , ', '', 'otro, Caja, Chica, x, , ', 'CUADRO, Raleigh, Cuadro 29, 2, 90,5, 29'].join('\n'));
    await j.toca('fprov_igual');
    await j.toca('fprov_local');
    await j.toca('fprov_ok');
    g.hojas('COMPRAS');
    await j.toca('fact_prov_texto');
    await j.dice(Array.from({ length: 100 }, (_, i) => `accesorio, Marca ${i}, Modelo largo numero ${i}, 1, 1000, `).join('\n'));
    // una sesion con productos a medias (como los deja la IA): se guarda lo que haya
    await g.planilla({ USUARIOS: [jp()], COMPRAS: [], SESIONES: [sesion(jp(), 'FACT_PROV_CONF', { ubicacion: 'local', driveUrl: null, productos: [{ tipo: 'otro' }, { tipo: 'bicicleta', marca: 'Solo', cantidad: 0, precio_unitario: '', rodado: null }] })] });
    await g.como(jp(), 'JuanPablo').toca('fprov_ok');
    g.hojas('COMPRAS');
    // sin driveUrl en la sesion la deja nula; los botones de ubicacion o guardado fuera de turno no hacen nada
    await g.planilla({ USUARIOS: [jp()], COMPRAS: [], SESIONES: [sesion(jp(), 'FACT_PROV_UBIC', { productos: [{ tipo: 'otro', marca: 'A', modelo: 'B', cantidad: 1, precio_unitario: '1', rodado: '' }] })] });
    await g.como(jp(), 'JuanPablo').toca('fprov_galpon');
    await g.planilla({ USUARIOS: [jp()], COMPRAS: [] });
    await g.como(jp(), 'JuanPablo').toca('fprov_galpon', 'fprov_ok');
  }],

  ['TRANSFERIR PRODUCTO (local <-> galpon): origen, tipo, busqueda con errores de tipeo (una, varias o ninguna), confirmar; si ya no esta en STOCK no transfiere nada', async (g) => {
    await base(g, { STOCK: [...STOCK(), bici({ numero_serie: 'B05', marca: 'Giant', modelo: 'Talon', rodado: 29, talle: 'S', color: 'Azul', stock_actual: 1, ubicacion: 'galpon' }), acc({ numero_serie: 'A03', marca: 'Bell', modelo: 'Luz', color: 'Negro', talle: 'U', stock_actual: 4, ubicacion: 'galpon', descripcion: 'Con pilas' })] });
    const e = g.como(emp(), 'Empleado');
    await e.toca('transf2');
    await e.toca('t2_or_galpon');
    await e.toca('t2_cat_bici');
    await e.dice('zzzzz');
    await e.dice('giant');                       // dos bicis de Giant en el galpon (B02 y B05)
    await e.toca('t2_pick_NO-HAY');
    await e.toca('t2_pick_B05');
    await e.toca('t2_ok');
    await e.toca('t2_ok');
    g.hojas('STOCK');
    await e.toca('transf2', 't2_or_local');
    await e.toca('t2_cat_acc');
    await e.dice('cask');                        // un error de tipeo
    await e.toca('t2_ok');
    await e.toca('transf2', 't2_or_galpon');
    await e.toca('t2_cat_todo');
    await e.dice('luz');
    await e.toca('t2_ok');
    await e.toca('transf2', 't2_or_galpon');
    await e.toca('t2_cat_cuad');
    await e.dice('raleigh');
    await e.toca('transf2', 't2_or_local');
    await e.toca('t2_cat_todo');
    await e.dice('trek');                        // una sola, sin rodado ni talle ni color
    await e.toca('t2_cat_bici');                 // fuera de turno
    await e.toca('t2_ok');
    await e.toca('transf2', 't2_or_galpon');
    await e.toca('t2_cat_acc');
    await e.dice('bell');
    await e.toca('t2_pick_A03');
    cache.stock.splice(cache.stock.findIndex((p) => p.numero_serie === 'A03'), 1);
    await e.toca('t2_ok');
    g.hojas('STOCK');
  }],
]);
