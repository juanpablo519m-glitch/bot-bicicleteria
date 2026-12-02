'use strict';
// LA OPERACION ANOTADA, parte 11 (25/11/2026; revisor nuevo r17, APROBADO_CON_NOTAS -sus sondas K1-K7 pasan a ser estas pruebas-; el director: "arreglalo SIN
// otra ronda, cada punto con su prueba"):
//  M1  la marca se cambia sobre la descripcion RECORTADA (un espacio o un salto al final, editado a mano, la dejaban sin cambiar) y se COMPRUEBA que el texto
//      nuevo quedo como tiene que quedar: si no, "no se pudo anotar" y el stock no se toca.
//  M2  "✅ Quedó bajado: anotarlo" solo si STOCK dice AHORA MENOS que el numero anotado en el pedido; si no, "no bajó" y se ofrece bajar.
//  B1  dos renglones marcados IDENTICOS: la decision va a TODOS.   B2  el inactivo con una venta: lo de 🔒 Cerrar, con el texto del inactivo adelante.
//  B3  un stock no entero ("5.5") en la marca y en el pedido tambien se lee.   (duda 2) sin renglon ni operacion, nada dice "queda anotado".
//  POSIBLE: la huella suma antes, queda y quien la vendio.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-11
const { sim, assert, cache, persona, acc, sesion, stockDe, sesionDe, como, conConsola, conAxios, axios, processUpdate, revisaYDecide } = require('./ayudas');
const { refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventaRetenida, ventasRetenidas, olvidarRetenidas, retenerVenta } = require('../lib/venta-retenidas');

const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-kkkkkkkkkkk1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}, stock = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA, ...stock })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}
const textos = id => sim.mensajesA(id).map(m => m.text);
const falla = re => { const put = axios.put; return { put: (url, b, ...r) => (re.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };
const MARCA = 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)';
const VERIFICADA = 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)';
const RENGLON = { fecha: T, nombre: 'Ana', descripcion: MARCA, precio: '15000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '' };
const boton = (A, a) => A.botones().find(x => x.startsWith(`vdec_${a}_`));
const textosDeBotones = id => sim.ultimo(id).reply_markup.inline_keyboard.flat().map(b => b.text);

sim.correr([
  ['M1 (K1). la descripcion con un ESPACIO al final (editada a mano): "Bajar" deja su pedido y despues la marca verificada; un reinicio no vuelve a preguntar', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: `${MARCA} ` }] });
    await reinicio();
    await A.toca('vver_A01');
    await A.toca(boton(A, 'b'));
    assert.match(A.texto(), /^✅ Anotado: bajé <b>A01<\/b> de 5 a 4/);
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion], [4, VERIFICADA]);
    await reinicio();
    assert.strictEqual(ventasRetenidas('A01').length, 0, 'no se vuelve a retener');
  }],

  ['M1 (K1b). con un SALTO de linea al final y "Bajar" dudoso: el pedido queda escrito y Revisar lo lee', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: `${MARCA}\n` }] });
    await reinicio();
    await A.toca('vver_A01');
    let escrito = false;
    const put = axios.put, get = axios.get;
    await conConsola(() => conAxios({
      put: async (url, body, ...r) => { if (/STOCK!/.test(decodeURIComponent(url)) && !escrito) { await put(url, body, ...r); escrito = true; throw new Error('perdida'); } return put(url, body, ...r); },
      get: (url, ...r) => (escrito && /STOCK/.test(decodeURIComponent(url)) ? Promise.reject(new Error('sin leer')) : get(url, ...r)),
    }, () => A.toca(boton(A, 'b'))));
    assert.strictEqual(ventas()[0].descripcion, `Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4; bajar pedido por ${ad.nombre}: STOCK decía 5)`);
    await A.toca('vver_A01');
    assert.deepStrictEqual(A.botones().map(x => x.slice(0, 7)), ['vdec_a_', 'vdec_b_', 'vdec_c_', 'main_me'], 'bajo (4 < 5): anotarlo o bajar');
  }],

  ['M1. el pedido que despues de escrito NO se podria leer (STOCK con un numero raro): cuenta como "no se pudo anotar" y el stock no se toca', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON] }, { stock_actual: 'Infinity' });
    await reinicio();
    await A.toca('vver_A01');
    await A.toca(boton(A, 'b'));
    assert.strictEqual(A.texto(), '❌ No pude anotar tu decisión en su renglón de VENTAS: después de cambiarla, su marca no se lee. No toqué el stock: corregilo a mano.');
    assert.deepStrictEqual([sim.filas('STOCK')[0].stock_actual, ventas()[0].descripcion], ['Infinity', MARCA]);
  }],

  ['M2 (K3b, K7). un "Bajar" pedido con STOCK que ahora dice lo mismo (o mas) que entonces: "no bajó", sin "anotarlo"; se ofrece bajar', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON] });
    await reinicio();
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/values\/STOCK!/), () => A.toca(boton(A, 'b'))));
    await A.toca('vver_A01');
    assert.match(A.texto(), new RegExp(`^⬇️ ${ad.nombre} ya tocó Bajar en esta venta cuando STOCK decía 5, y ahora dice 5: no bajó\\.\\n`));
    assert.match(A.texto(), /\nSi hace falta, ⬇️ bajalo ahora; si no, cerrala sin tocar\.$/);
    assert.deepStrictEqual(textosDeBotones(ad.telegram_id), ['⬇️ Bajar ahora (queda 4)', '✖️ Cerrar sin tocar', '🏠 Menú']);
    // ("anotarlo" de una pregunta vieja no vale: se vuelve a preguntar)
    const viejo = A.botones()[0].replace('vdec_b_', 'vdec_a_');
    await A.toca(viejo);
    assert.match(A.texto(), /^🔄 El stock de <b>A01<\/b> \(o la venta\) cambió/);
    await A.toca(boton(A, 'b'));
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, ventaRetenida('A01')], [4, VERIFICADA, undefined]);
  }],

  ['B1 (K2). dos renglones marcados IDENTICOS (copiados a mano): la decision queda en los DOS; un reinicio no vuelve a preguntar', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON, { ...RENGLON }] });
    await reinicio();
    await A.toca('vver_A01');
    await A.toca(boton(A, 'b'));
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion)], [4, [VERIFICADA, VERIFICADA]]);
    await reinicio();
    assert.strictEqual(ventasRetenidas('A01').length, 0);
  }],

  ['B2 (K4). 🔒 Cerrar de un INACTIVO con su venta (stock PROBADO, le falta el renglon): lo mismo que con un ex empleado, con el texto del inactivo adelante', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    u.activo = 'FALSE';
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stockHecho: { p: P, antes: 5, queda: 4, por: 'google' } }) })] }, { stock_actual: 4 });
    state.cacheReady = true; state.sesionesCargadas = true; await refreshCache();
    await A.toca(`opcer_${u.telegram_id}`);
    await sim.esperarRed();
    assert.ok(textos(ad.telegram_id).some(t => t.startsWith(`ℹ️ ${u.nombre} está inactivo: no puede terminar su operación (la venta rápida).\n🔒 Su stock ya está resuelto (ya bajó: lo prueba su id o lo anotó el bot al bajarlo)`)), textos(ad.telegram_id).slice(-2).join(' || '));
    assert.deepStrictEqual([sesionDe(u).estado, ventas().length, stockDe('A01')], ['', 1, 4], 'la termino: su renglon, sin tocar el stock');
  }],

  ['B3 (K6). un stock NO entero ("5.5") en la marca y en el pedido: la venta se sigue reteniendo y el pedido se lee', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, descripcion: 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5.5 a 4.5)' }] }, { stock_actual: '5.5' });
    await reinicio();
    assert.strictEqual(ventasRetenidas('A01').length, 1, 'la marca con 5.5 se lee');
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/values\/STOCK!/), () => A.toca(boton(A, 'b'))));
    assert.strictEqual(ventas()[0].descripcion, `Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5.5 a 4.5; bajar pedido por ${ad.nombre}: STOCK decía 5.5)`);
    await reinicio();
    assert.strictEqual(ventasRetenidas('A01').length, 1, 'tras el reinicio, sigue retenida');
    await A.toca('vver_A01');
    assert.match(A.texto(), /cuando STOCK decía 5\.5, y ahora dice 5\.5: no bajó\./);
  }],

  ['(duda 2) sin renglon ni operacion donde anotarlo, nada dice "queda anotado"', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad]);
    retenerVenta('A01', { op: 'OP-ninguna0000', ts: T, fecha: T, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS' });
    await A.toca('vver_A01');
    assert.ok(!/queda anotado/.test(A.texto()), A.texto());
    assert.match(A.texto(), /\nNo tengo prueba de si esa venta ya lo bajó: decidí vos mirando el número\.\n\(No encuentro su renglón en VENTAS ni su operación: lo que elijas no queda escrito en ningún lado y no ofrezco Bajar\. Si hace falta, corregilo a mano\.\)$/);
    await revisaYDecide(A, 'A01', 'y');
    assert.strictEqual(A.texto(), '✅ Ya estaba bajado; no toqué <b>A01</b> (sigue en 5).\n(No encontré su renglón en VENTAS ni su operación: no quedó escrito en ningún lado.)\nYa se puede vender y trasladar <b>A01</b>.');
  }],

  ['(POSIBLE) la huella cambia tambien con antes, queda y quien la vendio', async () => {
    const { huella } = require('../lib/venta-operacion');
    const v = { op: 'OP-1', fecha: T, cantidad: 1, antes: 5, queda: 4, quien: 'Rafa' }, p = { stock_actual: '5', ultima_actualizacion: T };
    for (const otra of [{ antes: 6 }, { queda: 3 }, { quien: 'Beto' }]) assert.notStrictEqual(huella(v, p), huella({ ...v, ...otra }, p), JSON.stringify(otra));
  }],
]);
