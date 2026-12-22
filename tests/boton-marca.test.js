'use strict';
// UN BOTON VIEJO NO ACTUA SOBRE LA OPERACION DE AHORA (auditoria del bot en uso, 21/12/2026, puntos 1 y 3): cada boton que confirma lleva la marca de SU carga
// (lib/boton-marca.js) y uno de otra carga -o de antes de la marca- contesta y no toca nada. Correr desde bot-node:  node tests/correr.js boton-marca
const { sim, assert, persona, bici, acc, sesion, sesionDe, datosDe, stockDe, como, conConsola } = require('./ayudas');
const { ESTADO_DE, estadoDeBoton, partir, marcar, conMarca, botonesConMarca, botonAjeno, cerradaSinGuardar } = require('../lib/boton-marca');

const STOCK = () => [
  acc({ numero_serie: 'A01', stock_actual: 5 }),
  acc({ numero_serie: 'A50', marca: 'Kenda', modelo: 'Camara 29', stock_actual: 9, ubicacion: 'local' }),
  bici({ numero_serie: 'B01' }), bici({ numero_serie: 'B07', marca: 'Vairo', modelo: 'XR 40' }),
];
const armar = async (extra = {}) => {
  const j = persona('administrador');
  await sim.planilla({ USUARIOS: [j], STOCK: STOCK(), ...extra });
  return { j, o: como(j) };
};
const FACTURA_IA = (marca, n) => JSON.stringify([{ marca, modelo: 'Cubierta', cantidad: n, precio_unitario: '100' }]);
/** Lo que hay escrito en las hojas que tocan estos botones. */
const escrito = () => JSON.stringify(['STOCK', 'MOVIMIENTOS_PENDIENTES', 'HISTORIAL', 'FACTURAS', 'COMPRAS', 'VENTAS_BICICLETAS', 'VENTAS_ACCESORIOS'].map(h => sim.filas(h)));

// Por cada boton: como se llega a su pantalla con la carga 1 y con la 2, y como se ve que la 2 quedo hecha
const CASOS = [
  { base: 'vr_ok', ir: async (o, k) => { await o.toca('venta_rapida', 'vr_acc'); await o.dice(k === 1 ? 'Ana, Bell Casco Sport, 15000, Efectivo' : 'Beto, Kenda Camara 29, 5000, Efectivo'); },
    listo: () => assert.deepStrictEqual([stockDe('A01'), stockDe('A50')], [5, 8]) },
  { base: 'mov_ok', ir: async (o, k) => { await o.toca('movimiento', 'mov_exist', 'mov_e'); await o.dice(k === 1 ? 'Bell Casco' : 'Kenda Camara', String(k + 1), `Factura ${k}`); },
    listo: () => assert.deepStrictEqual(sim.filas('MOVIMIENTOS_PENDIENTES').map(m => [m.numero_serie, Number(m.cantidad)]), [['A50', 3]]) },
  { base: 'transf_ok', ir: async (o, k) => { await o.toca('movimiento', 'mov_exist', 'mov_transf'); await o.dice(k === 1 ? 'Bell Casco' : 'Kenda Camara'); await o.toca('transf_galpon'); },
    listo: () => assert.deepStrictEqual(sim.filas('STOCK').filter(f => f.ubicacion === 'galpon').map(f => f.numero_serie), ['A50']) },
  { base: 't2_ok', ir: async (o, k) => { await o.toca('transf2', 't2_or_local', 't2_cat_todo'); await o.dice(k === 1 ? 'Raleigh' : 'Vairo'); },
    listo: () => assert.deepStrictEqual(sim.filas('STOCK').filter(f => f.ubicacion === 'galpon').map(f => f.numero_serie), ['B07']) },
  { base: 'fact_ok', ir: async (o, k) => { await o.toca('factura'); await o.dice(`Cliente ${k}, Calle 1, 20-12345678-9, B, Casco, 15000`); },
    listo: () => assert.deepStrictEqual(sim.filas('FACTURAS').map(f => f.nombre), ['Cliente 2']) },
  { base: 'fprov_ok', ir: async (o, k) => { await o.toca('fact_prov', 'fact_prov_foto'); sim.telegram.ocr = FACTURA_IA(`Marca${k}`, k); await o.manda({ photo: [{ file_id: `f${k}` }] }); await o.toca('fprov_local'); },
    listo: () => assert.deepStrictEqual(sim.filas('COMPRAS').map(f => f.marca), ['Marca2']) },
  { base: 'fprov_local', ir: async (o, k) => { await o.toca('fact_prov', 'fact_prov_foto'); sim.telegram.ocr = FACTURA_IA(`Marca${k}`, k); await o.manda({ photo: [{ file_id: `f${k}` }] }); },
    listo: (o) => assert.match(o.texto(), /Marca2/) },
  { base: 'movnew_ok', ir: async (o, k) => { await o.toca('movimiento', 'mov_nuevo'); await o.dice(`accesorio, Marca${k}, Luz, 5000, 1, , , , N0${k}, ${k}, Fact ${k}`); },
    listo: () => assert.deepStrictEqual(sim.filas('MOVIMIENTOS_PENDIENTES').map(m => m.numero_serie), ['N02']) },
  { base: 'movnew_auto', ir: async (o, k) => { await o.toca('movimiento', 'mov_nuevo'); await o.dice(k === 1 ? 'accesorio, Bell, Casco Sport, 15000, 1, , , , A01, 5, F1' : 'accesorio, Kenda, Camara 29, 5000, 1, , , , A50, 20, F2'); },
    listo: () => assert.deepStrictEqual(sim.filas('STOCK').filter(f => f.marca === 'Kenda').length, 2) },
  { base: 'movsum_A01', nueva: 'movsum_A50', ir: async (o, k) => { await o.toca('movimiento', 'mov_nuevo'); await o.dice(k === 1 ? 'accesorio, Bell, Casco Sport, 15000, 1, , , , A01, 5, F1' : 'accesorio, Kenda, Camara 29, 5000, 1, , , , A50, 20, F2'); },
    listo: () => assert.deepStrictEqual(sim.filas('MOVIMIENTOS_PENDIENTES').map(m => [m.numero_serie, Number(m.cantidad), m.id_producto, m.descripcion_movimiento, m.hash_duplicado]), [['A50', 20, 'A50', 'entrada 20u A50', 'A50-entrada-20-F2']]) },
  { base: 'vrap_ok', ir: async (o, k) => { await o.toca('vrap_A01'); await o.dice(`Cliente ${k}, Efectivo`); },
    listo: () => assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').map(f => f.nombre)], [4, ['Cliente 2']]) },
  { base: 'venta_ok', ir: async (o, k) => { await o.toca('vender_B01'); await o.dice(`Cliente ${k}, Calle 1, 20-12345678-9, B, 300000, Efectivo`); },
    listo: () => assert.deepStrictEqual([stockDe('B01'), sim.filas('FACTURAS').map(f => f.nombre)], [0, ['Cliente 2']]) },
];

const pruebas = CASOS.flatMap(({ base, nueva = base, ir, listo }) => [
  [`${base}: el boton de la carga 1 con la 2 abierta dice que es de otra carga y no toca nada; el de la 2 la hace`, async () => {
    const { j, o } = await armar();
    await ir(o, 1);
    const viejo = o.crudos().find(b => partir(b).cb === base);
    assert.ok(partir(viejo).marca, `lleva la marca de su carga (${viejo})`);
    await ir(o, 2);
    const nuevo = o.crudos().find(b => partir(b).cb === nueva);
    assert.notStrictEqual(partir(nuevo).marca, partir(viejo).marca);
    const antes = escrito(), ses = JSON.stringify(sesionDe(j));
    await o.tocaCrudo(viejo);
    assert.match(o.texto(), /^⚠️ Ese botón es de otra carga: no toqué nada\.\nLa que tenés abierta es <b>.+<\/b>: usá los botones de su propio mensaje\.$/);
    assert.deepStrictEqual(o.botones(), [], 'sin Menu: seria el Cancelar de la que tiene abierta');
    assert.deepStrictEqual([escrito(), JSON.stringify(sesionDe(j))], [antes, ses]);
    await o.tocaCrudo(nuevo);
    listo(o);
  }],
  [`${base}: el que ya estaba mandado (sin marca) tampoco hace nada, aunque la carga de ahora sea de antes`, async () => {
    const { j, o } = await armar();
    await ir(o, 1);
    const antes = escrito();
    await o.tocaCrudo(base);
    assert.match(o.texto(), /^⚠️ Ese botón es de otra carga: no toqué nada\./);
    // la sesion que quedo abierta de antes de la marca: ni su propio boton (no se puede saber de cual es)
    const f = sesionDe(j), { carga, ...sinMarca } = datosDe(j);
    assert.ok(carga);
    f.datos = JSON.stringify(sinMarca);
    await o.tocaCrudo(base);
    assert.match(o.texto(), /^⚠️ Ese botón es de antes de una actualización del bot: no puedo saber de qué carga es y no toqué nada\. Cargala de nuevo desde el menú\.$/);
    assert.deepStrictEqual(o.botones(), ['main_menu']);
    assert.strictEqual(escrito(), antes);
  }],
]).concat([
  ['una operacion que quedo SIN TERMINAR se retoma aunque su boton sea de antes de la marca', async () => {
    const j = persona('administrador');
    await sim.planilla({ USUARIOS: [j], STOCK: STOCK() });
    const o = como(j);
    await CASOS[1].ir(o, 2);
    const d = datosDe(j);
    delete d.carga;
    sesionDe(j).datos = JSON.stringify({ ...d, op: { id: 'OP-1', estado: 'MOV_CONF', boton: 'mov_ok', texto: '', que: 'el movimiento', clave: 'x', intentos: 1, desde: '01-10-2026 10:00:00', ts: '01-10-2026 10:00:00', movId: 'MOV-9', fase: 'reintentar' } });
    await conConsola(() => o.tocaCrudo('mov_ok'));
    assert.deepStrictEqual(sim.filas('MOVIMIENTOS_PENDIENTES').map(m => [m.id_movimiento, m.numero_serie]), [['MOV-9', 'A50']]);
  }],
  ['un boton de una carga ya cerrada, sin ninguna abierta: dice que esa confirmacion ya no esta (como siempre)', async () => {
    const { o } = await armar();
    await CASOS[1].ir(o, 2);
    const viejo = o.crudos()[0];
    await o.toca('main_menu');
    await o.tocaCrudo(viejo);
    assert.match(o.texto(), /ya fue procesada o expiró/);
    assert.strictEqual(sim.filas('MOVIMIENTOS_PENDIENTES').length, 0);
  }],
  ['una marca por carga: el mismo dato cargado dos veces tiene dos marcas, y la serie nueva que se ofrece despues sigue siendo de la misma', async () => {
    const { j, o } = await armar();
    await CASOS[7].ir(o, 1);
    const marca = datosDe(j).carga;
    sim.hojas.STOCK.push(sim.hojas.STOCK[1].slice());
    const { cache } = require('../lib/sheets');
    cache.stock.push({ ...cache.stock[0], numero_serie: 'N01' });
    await o.toca('movnew_ok');
    assert.match(o.texto(), /ya existe en STOCK/);
    assert.deepStrictEqual(o.crudos(), [`movnew_auto~${marca}`, `main_menu~${marca}`]);
    assert.strictEqual(datosDe(j).carga, marca);
  }],
  ...CASOS.map(({ base, ir }) => [`el "❌ Cancelar" de la carga 1 con la 2 abierta no la cierra y lo dice; el suyo, si (${base})`, async () => {
    const { j, o } = await armar();
    const cancelar = () => o.crudos().find(b => partir(b).cb === 'main_menu');
    await ir(o, 1);
    const viejo = cancelar();
    assert.ok(partir(viejo).marca, viejo);
    await ir(o, 2);
    const suyo = cancelar(), ses = JSON.stringify(sesionDe(j));
    await o.tocaCrudo(viejo);
    assert.match(o.texto(), /^⚠️ Ese botón es de otra carga: no toqué nada\.\nLa que tenés abierta es <b>.+<\/b>: usá los botones de su propio mensaje\.$/);
    assert.strictEqual(JSON.stringify(sesionDe(j)), ses);
    await o.tocaCrudo(suyo);
    assert.match(o.texto(), /^Hola <b>/);
    assert.strictEqual(sesionDe(j).estado, '');
    await o.tocaCrudo(viejo);
    assert.match(o.texto(), /^Hola <b>/, 'sin nada abierto, un Cancelar viejo es el Menú');
  }]),
  ['un "🏠 Menú" de mas arriba, un Cancelar de antes de la marca o /start cierran la carga abierta como siempre, pero lo DICEN', async () => {
    const { j, o } = await armar();
    for (const cerrar of [() => o.tocaCrudo('main_menu'), () => o.dice('/start')]) {
      await CASOS[0].ir(o, 1);
      await cerrar();
      assert.match(o.texto(), /^ℹ️ Cerré sin guardar <b>la venta de Bell Casco Sport a Ana<\/b>, que estaba sin confirmar\.\n\nHola <b>/);
      assert.strictEqual(sesionDe(j).estado, '');
      await cerrar();
      assert.match(o.texto(), /^Hola <b>/, 'ya no hay nada abierto');
    }
  }],
  ['la factura de proveedor: despues de elegir donde ingresa, el Cancelar de su vista previa sigue siendo el suyo', async () => {
    const { j, o } = await armar();
    await CASOS[6].ir(o, 1);
    const cancelar = o.crudos().find(b => partir(b).cb === 'main_menu');
    await o.toca('fprov_local');
    assert.strictEqual(sesionDe(j).estado, 'FACT_PROV_CONF');
    await o.tocaCrudo(cancelar);
    assert.match(o.texto(), /^Hola <b>/);
    assert.strictEqual(sesionDe(j).estado, '');
  }],
  ['un Cancelar viejo no cierra lo que se esta cargando ahora, aunque todavia no llego a su confirmacion; el Menú si', async () => {
    const { j, o } = await armar();
    await CASOS[0].ir(o, 1);
    const viejo = o.crudos().find(b => partir(b).cb === 'main_menu');
    await o.tocaCrudo(viejo);
    await o.toca('vender_B01');
    const estado = sesionDe(j).estado;
    assert.ok(estado);
    await o.tocaCrudo(viejo);
    assert.strictEqual(o.texto(), '⚠️ Ese ❌ Cancelar es de otra carga, que ya está cerrada: no toqué nada. Lo que estás cargando ahora sigue abierto: seguí con eso, o cerralo con 🏠 Menú.');
    assert.deepStrictEqual(o.crudos(), ['main_menu']);
    assert.strictEqual(sesionDe(j).estado, estado, 'sigue esperando los datos');
    await o.toca('main_menu');
    assert.strictEqual(sesionDe(j).estado, '');
  }],
  ['el Confirmar de una venta no lleva la serie (ya esta en la sesion): los de antes, con la serie y su marca, siguen confirmando', async () => {
    for (const [k, serie, listo] of [[10, 'A01', () => assert.strictEqual(stockDe('A01'), 4)], [11, 'B01', () => assert.strictEqual(stockDe('B01'), 0)]]) {
      const { o } = await armar();
      await CASOS[k].ir(o, 2);
      const boton = o.crudos()[0], { cb, marca } = partir(boton);
      assert.strictEqual(boton, `${CASOS[k].base}~${marca}`);
      await o.tocaCrudo(`${cb}_${serie}~${marca}`);
      listo();
    }
  }],
  ['las piezas: que estado confirma cada boton, partir, marcar y los botones de una pantalla', () => {
    assert.deepStrictEqual(['vr_ok', 'mov_ok', 'transf_ok', 't2_ok', 'fact_ok', 'fprov_ok', 'fprov_local', 'fprov_galpon', 'movnew_ok', 'movnew_auto', 'movsum_X', 'venta_ok', 'venta_ok_X', 'vrap_ok', 'vrap_ok_X'].map(estadoDeBoton),
      ['VR_CONF', 'MOV_CONF', 'MOV_TRANSF_CONF', 'TRANSF2_CONF', 'FACT_CONF', 'FACT_PROV_CONF', 'FACT_PROV_UBIC', 'FACT_PROV_UBIC', 'MOV_NUEVO_CONF', 'MOV_NUEVO_CONF', 'MOV_NUEVO_CONF', 'VENTA_CONF', 'VENTA_CONF', 'VRAP_CONF', 'VRAP_CONF']);
    for (const b of ['', 'main_menu', 'vrap_A01', 'vender_B01', 'xvr_ok', 'vr_okx', 'amovsum_1', 'xventa_ok', 'xvrap_ok_1', 'op_terminar', undefined]) assert.strictEqual(estadoDeBoton(b), undefined, String(b));
    assert.strictEqual(ESTADO_DE.length, 14);
    assert.strictEqual(estadoDeBoton('fprov_igual'), 'FACT_PROV_DUDA');
    assert.deepStrictEqual(partir('movsum_A~01~ab12cd'), { cb: 'movsum_A~01', marca: 'ab12cd' });
    assert.deepStrictEqual(partir('vr_ok'), { cb: 'vr_ok', marca: '' });
    assert.deepStrictEqual(partir('prod_X~ab12cd'), { cb: 'prod_X~ab12cd', marca: '' }, 'un boton que no lleva marca queda entero');
    // (de punta a punta: ninguno se reconoce con algo pegado adelante, ni los que no llevan nada atras con algo pegado atras)
    const exactos = ['vr_ok', 'mov_ok', 'transf_ok', 't2_ok', 'fact_ok', 'fprov_ok', 'fprov_local', 'fprov_galpon', 'fprov_igual', 'movnew_ok', 'movnew_auto', 'venta_ok', 'vrap_ok'];
    for (const b of [...exactos.flatMap(x => [`x${x}`, `${x}x`]), 'xmovsum_1', 'xventa_ok_1', 'xvrap_ok_1']) assert.strictEqual(estadoDeBoton(b), undefined, b);
    assert.deepStrictEqual(partir('movsum_A~ab12cd9'), { cb: 'movsum_A~ab12cd9', marca: '' }, 'la marca es lo ultimo, y son seis');
    assert.deepStrictEqual(partir('vr_ok~ab12c'), { cb: 'vr_ok~ab12c', marca: '' });
    assert.strictEqual(marcar('vr_ok', 'ab12cd'), 'vr_ok~ab12cd');
    assert.strictEqual(marcar('main_menu', 'ab12cd'), 'main_menu');
    const a = conMarca('VR_CONF', { x: 1, carga: 'vieja1' }), b = conMarca('VR_CONF', { x: 1 });
    assert.match(a.carga, /^[0-9a-f]{6}$/);
    assert.notStrictEqual(a.carga, b.carga);
    assert.strictEqual(a.x, 1);
    assert.deepStrictEqual(conMarca('VR_DATA', { x: 1 }), { x: 1 });
    assert.deepStrictEqual(botonesConMarca([[{ text: 'Si', callback_data: 'vr_ok' }, { text: 'No', callback_data: 'main_menu' }], [{ text: 'Web', url: 'u' }]], 'ab12cd'),
      [[{ text: 'Si', callback_data: 'vr_ok~ab12cd' }, { text: 'No', callback_data: 'main_menu' }], [{ text: 'Web', url: 'u' }]]);
    assert.strictEqual(botonesConMarca(undefined, 'ab12cd'), undefined);
    const cancelar = [[{ text: '❌ Cancelar', callback_data: 'main_menu' }, { text: '🏠 Menú', callback_data: 'main_menu' }, { text: 'x ❌', callback_data: 'main_menu' }, { text: '❌ Rechazar', callback_data: 'rej_1' }]];
    assert.deepStrictEqual(botonesConMarca(cancelar, 'ab12cd')[0].map(b => b.callback_data), ['main_menu~ab12cd', 'main_menu', 'main_menu', 'rej_1'], 'el Cancelar de una confirmacion lleva su marca; el Menú no');
    assert.deepStrictEqual(botonesConMarca(cancelar, undefined), cancelar, 'sin ninguna carga abierta no hay marca que poner');
    assert.deepStrictEqual(partir('main_menu~ab12cd'), { cb: 'main_menu', marca: 'ab12cd' });
    for (const b of ['xmain_menu~ab12cd', 'main_menux~ab12cd']) assert.deepStrictEqual(partir(b), { cb: b, marca: '' });
  }],
  ['botonAjeno: solo mira los botones con marca en SU estado', () => {
    const d = { descripcion: 'Casco', nombre: 'Ana', carga: 'ab12cd' };
    assert.strictEqual(botonAjeno('vr_ok~ab12cd', 'VR_CONF', d), null);
    assert.strictEqual(botonAjeno('vr_ok~0012cd', 'MOV_CONF', d), null, 'otro estado: lo contesta su camino de siempre');
    assert.strictEqual(botonAjeno('main_menu', 'VR_CONF', d), null);
    assert.strictEqual(botonAjeno('main_menu~ab12cd', 'VR_CONF', d), null, 'su propio Cancelar');
    assert.strictEqual(botonAjeno('main_menu~000000', '', {}), null, 'un Cancelar viejo sin nada abierto es un Menú');
    assert.match(botonAjeno('main_menu~000000', 'VR_CONF', d).texto, /otra carga.*\nLa que tenés abierta es <b>la venta de Casco a Ana<\/b>/);
    assert.strictEqual(cerradaSinGuardar('main_menu', 'VR_CONF', d), 'ℹ️ Cerré sin guardar <b>la venta de Casco a Ana</b>, que estaba sin confirmar.\n\n');
    assert.strictEqual(cerradaSinGuardar('', 'FACT_PROV_UBIC', { productos: [{}], carga: 'ab12cd' }), 'ℹ️ Cerré sin guardar <b>la carga de 1 producto(s) en COMPRAS</b>, que estaba sin confirmar.\n\n');
    assert.deepStrictEqual([cerradaSinGuardar('main_menu~ab12cd', 'VR_CONF', d), cerradaSinGuardar('main_menu', 'VR_DATA', {})], ['', ''], 'su propio Cancelar, o nada abierto: no hay nada que decir');
    const raro = { descripcion: 'Casco <b> & Cia', nombre: 'Ana <', carga: 'ab12cd' };
    assert.match(botonAjeno('vr_ok~000000', 'VR_CONF', raro).texto, /es <b>la venta de Casco &lt;b&gt; &amp; Cia a Ana &lt;<\/b>:/, 'un nombre con < no rompe el mensaje');
    assert.match(cerradaSinGuardar('main_menu', 'VR_CONF', raro), /<b>la venta de Casco &lt;b&gt; &amp; Cia a Ana &lt;<\/b>/);
    const donde = { productos: [{}], carga: 'ab12cd', antes: ['000001', '000002'], ubicacion: 'galpon' };
    for (const x of ['fprov_local~ab12cd', 'fprov_galpon~000001', 'main_menu~000002', 'fprov_ok~ab12cd']) assert.strictEqual(botonAjeno(x, 'FACT_PROV_CONF', donde), null, x);
    assert.match(botonAjeno('fprov_ok~000001', 'FACT_PROV_CONF', donde).texto, /quedó vieja/);
    for (const x of ['fprov_local~000003', 'main_menu~000003', 'fprov_ok~000003']) assert.match(botonAjeno(x, 'FACT_PROV_CONF', donde).texto, /otra carga/, x);
    assert.strictEqual(botonAjeno('fprov_ok~000003', 'FACT_PROV_UBIC', donde), null);
    assert.match(botonAjeno('fprov_igual~000000', 'FACT_PROV_DUDA', { productos: [{}], carga: 'ab12cd' }).texto, /la carga de 1 producto/);
    assert.match(botonAjeno('vr_ok~000000', 'VR_CONF', d).texto, /La que tenés abierta es <b>la venta de Casco a Ana<\/b>/);
    assert.match(botonAjeno('vr_ok', 'VR_CONF', { ...d, carga: undefined }).texto, /antes de una actualización/);
    assert.match(botonAjeno('fprov_local~000000', 'FACT_PROV_UBIC', { productos: [{}, {}], carga: 'ab12cd' }).texto, /es <b>la carga de 2 producto\(s\) en COMPRAS<\/b>/);
  }],
]);
sim.correr(pruebas);
