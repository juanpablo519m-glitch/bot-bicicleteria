'use strict';
// LA OPERACION ANOTADA, parte 10 (ronda 16 de la auditoria del stock, 25/11/2026; revisor nuevo r15, sondas P1-P4 y Q1 -pasan a ser estas pruebas-). DECISION
// DE RAIZ del director: "LA DECISION DEL ADMIN SE ANOTA EN EL RENGLON ANTES DE TOCAR EL STOCK":
//  (a) antes de escribir STOCK, el renglon de VENTAS de ESA venta recibe "bajar pedido por <admin>: STOCK decía N" (tenga o no operacion abierta); si no se puede,
//      el stock no se toca.  (b) el resultado: con 'dudoso', "No sé si quedó escrito" (nunca "No pude").  (c) la pregunta y Revisar leen esa nota del renglon,
//      no la memoria: con un Bajar pedido sin resultado, el stock de ahora contra el N de antes y "✅ Quedó bajado: anotarlo" / "⬇️ No bajó: bajar ahora".
//  (d) lo que se dice del stock sale de lo decidido (stockRetomado), nunca de un texto fijo.  (e) el renglon se marca por su numero o su identidad, nunca "el
//      primero igual".  (f) el usuario inactivo: se dice la verdad.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-10
const { sim, assert, cache, persona, acc, sesion, stockDe, sesionDe, como, conConsola, conAxios, axios, processUpdate } = require('./ayudas');
const { HEADERS, refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventaRetenida, ventasRetenidas, olvidarRetenidas } = require('../lib/venta-retenidas');

const T = '20-11-2026 10:00:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-rrrrrrrrrrr1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}, stock = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA, ...stock })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
async function reinicio(envolver = f => f()) {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => envolver(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 })));
  await sim.esperarRed();
}
const enPlanilla = u => JSON.parse((sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u.telegram_id)) || {}).datos || '{}').op;
const textos = id => sim.mensajesA(id).map(m => m.text);
const falla = (re, conCuerpo = false) => { const put = axios.put; return { put: (url, b, ...r) => (re.test(decodeURIComponent(url) + (conCuerpo ? JSON.stringify(b) : '')) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };
const MARCA = 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)';
const RENGLON = { fecha: T, nombre: 'Ana', descripcion: MARCA, precio: '15000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '' };
const boton = (A, a) => A.botones().find(x => x.startsWith(`vdec_${a}_`));
/** "Bajar" con la escritura de STOCK que Google APLICA pero cuya respuesta se pierde, y STOCK que despues no se puede releer: 'dudoso'. */
async function bajarDudoso(A) {
  let escrito = false;
  const put = axios.put, get = axios.get;
  await conConsola(() => conAxios({
    put: async (url, body, ...r) => { if (/STOCK!/.test(decodeURIComponent(url)) && !escrito) { await put(url, body, ...r); escrito = true; throw new Error('respuesta perdida'); } return put(url, body, ...r); },
    get: (url, ...r) => (escrito && /STOCK/.test(decodeURIComponent(url)) ? Promise.reject(new Error('sin leer')) : get(url, ...r)),
  }, () => A.toca(boton(A, 'b'))));
}

sim.correr([
  ['P1. venta de un renglon (su operacion ya cerrada, sin la columna): "Bajar" dudoso -Google lo aplico y la respuesta se perdio-: "No sé si quedó escrito"; Revisar lee la nota del renglon y NO baja dos veces', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON] });
    await reinicio();
    await A.toca('vver_A01');
    await bajarDudoso(A);
    assert.strictEqual(stockDe('A01'), 4, 'precondicion: Google lo aplico');
    assert.strictEqual(A.texto(), `❓ No sé si quedó escrito el stock de <b>A01</b> (Google no contestó después de mandarlo). En su renglón quedó anotado que tocaste ⬇️ Bajar cuando STOCK decía 5: tocá 🔄 Revisar venta en un rato, te muestro el número de ahora y elegís (no lo bajo solo).`);
    assert.strictEqual(ventas()[0].descripcion, `Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4; bajar pedido por ${ad.nombre}: STOCK decía 5)`, 'la nota, ANTES del stock');
    await A.toca('vver_A01');
    assert.match(A.texto(), new RegExp(`^⬇️ ${ad.nombre} ya tocó Bajar en esta venta cuando STOCK decía 5: no sé si quedó escrito\\.\\n❓ <b>Venta a verificar</b>`));
    assert.match(A.texto(), /📦 STOCK dice AHORA <b>4<\/b>/);
    assert.deepStrictEqual(A.botones().map(x => x.slice(0, 7)), ['vdec_a_', 'vdec_b_', 'vdec_c_', 'main_me']);
    assert.deepStrictEqual(sim.ultimo(ad.telegram_id).reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 2), ['✅ Quedó bajado: anotarlo (queda 4)', '⬇️ No bajó: bajar ahora (queda 3)']);
    await A.toca(boton(A, 'a'));
    assert.match(A.texto(), /^✅ Anotado: bajé <b>A01<\/b> de 5 a 4 /);
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, ventaRetenida('A01')], [4, 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', undefined]);
  }],

  ['P2. "Bajar" bajo el stock y no pudo anotar el resultado: un REINICIO no lo pierde (lee la nota del renglon) y no lo vuelve a ofrecer como si nada; sin poder anotar el pedido, no toca el stock', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON] });
    await reinicio();
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => A.toca(boton(A, 'b'))));
    assert.strictEqual(A.texto(), '❌ No pude anotar tu decisión en su renglón de VENTAS (Google no contestó): no toqué el stock. Tocá 🔄 Revisar venta de nuevo en un rato.');
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion], [5, MARCA]);
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS.*stock verificado/, true), () => A.toca(boton(A, 'b'))));
    assert.match(A.texto(), /^⚠️ Bajé <b>A01<\/b> a 4, pero no pude anotarlo \(Google no contestó\): sigue retenida\./);
    assert.strictEqual(stockDe('A01'), 4);
    await reinicio();
    await A.toca('vver_A01');
    assert.match(A.texto(), /ya tocó Bajar en esta venta cuando STOCK decía 5/);
    assert.deepStrictEqual(A.botones().map(x => x.slice(0, 7)), ['vdec_a_', 'vdec_b_', 'vdec_c_', 'main_me']);
    await A.toca(boton(A, 'a'));
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, ventaRetenida('A01')], [4, 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', undefined]);
  }],

  ['P3. "Cerrar sin tocar" y la retomada que no puede escribir su renglon: lo que se dice del stock es lo decidido ("no se tocó"), no "ya bajó"', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await reinicio(f => conAxios(falla(/VENTAS_ACCESORIOS/), f));
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => A.toca(boton(A, 'c'))));
    assert.deepStrictEqual([stockDe('A01'), enPlanilla(u).verificada.r], [5, 'sin-tocar']);
    assert.match(U.texto(), /^⚠️ <b>Venta a medias<\/b>/);
    assert.ok(U.texto().includes('\n📦 El stock de A01 no se tocó (un admin cerró la venta sin tocarlo).\n'), U.texto());
    assert.ok(!textos(u.telegram_id).some(t => t.includes('ya bajó')), 'nunca "ya bajó" de un stock que no se toco');
  }],

  ['P4. su renglon ya estaba SIN la marca: se marca por su identidad exacta -nunca "el primero que empieza igual" (otro producto)-; entre dos IGUALES, uno solo', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    const limpio = { ...RENGLON, descripcion: 'Bell Casco Sport', operador: u.nombre };
    const otro = { ...limpio, descripcion: 'Bell Casco Sport XL' };
    await base([u, ad], { VENTAS_ACCESORIOS: [otro, limpio, { ...limpio }], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true, quien: u.nombre }) })] });
    await reinicio();
    await conConsola(() => A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`));
    await sim.esperarRed();
    assert.deepStrictEqual(ventas().map(f => f.descripcion), ['Bell Casco Sport XL', MARCA, 'Bell Casco Sport'], 'el XL no se toca; de los dos iguales, uno');
    await reinicio();
    assert.strictEqual(ventasRetenidas('A01').length, 1, 'un reinicio la vuelve a retener');
  }],

  ['(e) el renglon de ESA venta: dos marcados distintos que pueden ser el suyo -y quien la vendio no desempata- no se elige; sin poder leer VENTAS no se decide nada', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON, { ...RENGLON, nombre: 'Beto', operador: 'Beto' }] });
    await reinicio();
    olvidarRetenidas();
    require('../lib/venta-retenidas').retenerVenta('A01', { ts: T, fecha: T, cantidad: 1, antes: 5, queda: 4, hoja: 'VENTAS_ACCESORIOS', quien: 'Carla' });
    await A.toca('vver_A01');
    assert.strictEqual(A.texto(), '⚠️ Hay más de un renglón marcado de <b>A01</b> que puede ser el de esta venta, y son distintos: no elijo yo. Corregilo a mano en VENTAS (no toqué nada).');
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON] });
    await reinicio();
    const get = axios.get;
    await conConsola(() => conAxios({ get: (url, ...r) => (/VENTAS_ACCESORIOS/.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado')) : get(url, ...r)) }, () => A.toca('vver_A01')));
    assert.strictEqual(A.texto(), '⚠️ No pude leer el renglón de la venta de <b>A01</b> en VENTAS (Google no contestó): no decidí nada. Probá de nuevo en un rato.');
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion], [5, MARCA]);
  }],

  ['(e) con el "Sí, ya está" entre dos candidatos: si son DISTINTOS (no hay cual elegir) o no se puede leer VENTAS, no se marca ninguno y la operacion sigue abierta', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    const limpio = { ...RENGLON, descripcion: 'Bell Casco Sport', operador: u.nombre };
    await base([u, ad], { VENTAS_ACCESORIOS: [limpio, { ...limpio, precio: '14000' }], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true, quien: u.nombre }) })] });
    await reinicio();
    await conConsola(() => A.toca(`opdec_${u.telegram_id}_VENTAS_ACCESORIOS_si`));
    await sim.esperarRed();
    assert.deepStrictEqual([ventas().map(f => f.descripcion), sesionDe(u).estado], [['Bell Casco Sport', 'Bell Casco Sport'], 'VRAP_CONF'], 'distintos: ninguno');
    // (su stock ya decidido -"ya estaba"- y su renglon de un "Si" anterior: sin poder leer VENTAS no lo da por anotado)
    const U = como(u);
    await base([u, ad], { VENTAS_ACCESORIOS: [{ ...limpio, descripcion: MARCA }], SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true, quien: u.nombre, verificada: { r: 'ya-bajo', por: 'Juan', hecho: true }, decisiones: { VENTAS_ACCESORIOS: 'si' } }) })] });
    state.cacheReady = true; state.sesionesCargadas = true; await refreshCache();
    const get = axios.get;
    await conConsola(() => conAxios({ get: (url, ...r) => (/VENTAS_ACCESORIOS/.test(decodeURIComponent(url)) ? Promise.reject(new Error('simulado')) : get(url, ...r)) }, () => U.toca('op_terminar')));
    assert.deepStrictEqual([ventas()[0].descripcion, sesionDe(u).estado, stockDe('A01')], [MARCA, 'VRAP_CONF', 5]);
  }],

  ['(4) "Bajar" que Google confirmo que NO se escribio: queda el pedido en el renglon y Revisar ofrece "No bajó: bajar ahora" (con el numero a la vista)', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [RENGLON] });
    await reinicio();
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/values\/STOCK!/), () => A.toca(boton(A, 'b'))));
    assert.strictEqual(A.texto(), '❌ No pude escribir el stock de <b>A01</b> (Google no contestó; lo releí y sigue en 5): no bajó. Tocá 🔄 Revisar venta en un rato: te muestro el número de ahora y elegís.');
    await A.toca('vver_A01');
    // (r17, M2: STOCK dice lo mismo que cuando se pidio: "no bajó" -sin "anotarlo"- y se ofrece bajar)
    assert.match(A.texto(), /cuando STOCK decía 5, y ahora dice 5: no bajó\.[\s\S]*STOCK dice AHORA <b>5<\/b>/);
    assert.deepStrictEqual(A.botones().map(x => x.slice(0, 7)), ['vdec_b_', 'vdec_c_', 'main_me']);
    await A.toca(boton(A, 'b'));
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, ventaRetenida('A01')], [4, 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', undefined]);
  }],

  ['(6) "🔒 Cerrar" de un usuario que sigue en USUARIOS pero INACTIVO: se dice la verdad (no puede terminarla él) y se ofrece Revisar venta', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    u.activo = 'FALSE';
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    state.cacheReady = true; state.sesionesCargadas = true; await refreshCache();
    await A.toca(`opcer_${u.telegram_id}`);
    // (r17, B2: con su venta, lo mismo que la de un ex empleado -la pregunta de Revisar, con el numero- con el texto del inactivo adelante)
    assert.match(A.texto(), new RegExp(`^ℹ️ ${u.nombre} está inactivo: no puede terminar su operación \\(la venta rápida\\)\\.\\n❓ <b>Venta a verificar</b>`));
    assert.deepStrictEqual(A.botones().map(x => x.slice(0, 7)), ['vdec_b_', 'vdec_y_', 'vdec_c_', 'main_me']);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) })] });
    state.cacheReady = true; state.sesionesCargadas = true; await refreshCache();
    await A.toca(`opcer_${u.telegram_id}`);
    assert.match(A.texto(), /^ℹ️ operador \d+ está inactivo: no puede terminar su operación \(la venta rápida\)\.\n🔒 <b>la venta rápida<\/b> de Rafa/);
    assert.deepStrictEqual(A.botones()[0], `opcerc_${u.telegram_id}_OP-rrrrrrrrrrr1`);
  }],

  ['Q1. con la columna id_operacion (STOCK y VENTAS): el "Bajar" dudoso lo prueba su id; Revisar lo anota solo', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [{ ...RENGLON, id_operacion: 'OP-zzzzzzzzzzz1' }] });
    for (const h of ['STOCK', 'VENTAS_ACCESORIOS']) sim.hojas[h][0][HEADERS[h].length] = 'id_operacion';
    sim.hojas.VENTAS_ACCESORIOS[1][HEADERS.VENTAS_ACCESORIOS.length] = 'OP-zzzzzzzzzzz1';
    await refreshCache();
    await reinicio();
    await A.toca('vver_A01');
    await bajarDudoso(A);
    assert.match(A.texto(), /^❓ No sé si quedó escrito/);
    await A.toca('vver_A01');
    assert.match(A.texto(), /^✅ Verificado por su id: la fila de <b>A01<\/b> tiene la marca de esa venta/);
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01')], [4, undefined]);
  }],
]);
