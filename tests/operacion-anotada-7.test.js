'use strict';
// LA OPERACION ANOTADA, parte 7 (ronda 12 de la auditoria del stock, 25/11/2026; revisor nuevo r12, sondas Z1, Z2 y Z3; DECISION DE RAIZ del director:
// "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA"):
//  (1) "Revisar venta" NUNCA decide bajar o no por su cuenta, salvo con la prueba del id_operacion en la fila: le muestra al admin el producto, la venta y el
//      stock de AHORA (leido recien) con "Bajar N (queda X)", "Ya estaba bajado (queda Y)" y "Cerrar sin tocar". El boton lleva la huella de lo mostrado: al
//      tocarlo, en la fila del producto se relee y, si cambio, se vuelve a preguntar.
//  (2) todo lo que toca una operacion pasa por la fila del producto y relee su estado ADENTRO (Revisar y Terminar a la vez: uno espera).
//  (3) la decision del admin se anota primero y cierra: ninguna retomada la pisa.
//  (4) la operacion de un ex empleado (con o sin stock) tiene "🔒 Cerrar" para los admins; el aviso dice la verdad.
//  (5) ninguna rama tira sobre undefined (sin op.stock se pregunta); "no pude leer STOCK" solo cuando no se pudo leer.
//  (6) "Ya se puede vender" solo si no queda otra venta a verificar.  (7) la foto respeta lo tomado.
// Planilla y Telegram de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js operacion-anotada-7
const { sim, assert, cache, persona, acc, sesion, stockDe, sesionDe, como, conConsola, conAxios, axios, processUpdate } = require('./ayudas');
const { HEADERS, refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { ventaRetenida, ventasRetenidas, olvidarRetenidas } = require('../lib/venta-retenidas');
const { decidirVenta } = require('../lib/venta-operacion');

const T = '20-11-2026 10:00:00', T2 = '20-11-2026 10:05:00', VIEJA = '19-11-2026 09:00:00';
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const opDe = (extra = {}) => ({ id: 'OP-aaaaaaaaaaa1', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T }, ...extra });
const base = (usuarios, extra = {}) => sim.planilla({ USUARIOS: usuarios, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5, ultima_actualizacion: VIEJA })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], SESIONES: [], ...extra });
const ventas = () => sim.filas('VENTAS_ACCESORIOS');
const MARCADA = (fecha = T) => ({ fecha, nombre: 'Ana', descripcion: 'Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)', precio: '15000', forma_pago: 'Efectivo', operador: 'Rafa', factura_realizada: '' });
const ponerStock = (campo, valor) => { sim.hojas.STOCK[1][HEADERS.STOCK.indexOf(campo) >= 0 ? HEADERS.STOCK.indexOf(campo) : HEADERS.STOCK.length] = valor; };
const conColumna = async (hojas = ['STOCK']) => { for (const h of hojas) sim.hojas[h][0][HEADERS[h].length] = 'id_operacion'; await refreshCache(); };
async function reinicio() {
  state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas();
  await conConsola(() => arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }));
  await sim.esperarRed();
}
async function entradaDeUno(id = 'MOV-9') {
  sim.hojas.MOVIMIENTOS_PENDIENTES.push(['MOV-x', 'entrada', 'pendiente', 'A01', 'A01', '1', 'entrada 1u A01', 'Devolucion', '', '3', 'Operador', '', '', '21-11-2026 10:00:00', '', '', '', '', ''].map((x, i) => (i === 0 ? id : x)));
  await refreshCache(); await sim.esperarRed();
}
const enPlanilla = u => JSON.parse((sim.filas('SESIONES').find(s => String(s.telegram_id) === String(u.telegram_id)) || {}).datos || '{}').op;
const textos = id => sim.mensajesA(id).map(m => m.text);
const textosDeBotones = id => sim.ultimo(id).reply_markup.inline_keyboard.flat().map(b => b.text);
/** Las escrituras (PUT) a lo que cumpla `re` fallan (con conCuerpo, mirando tambien lo que se escribe). */
const falla = (re, conCuerpo = false) => { const put = axios.put; return { put: (url, b, ...r) => (re.test(decodeURIComponent(url) + (conCuerpo ? JSON.stringify(b) : '')) ? Promise.reject(new Error('simulado')) : put(url, b, ...r)) }; };
/** Toca el boton de la decision `a` ('b' bajar, 'y' ya estaba, 'c' cerrar sin tocar) de la ultima pregunta que recibio ese admin. */
async function decide(A, a) {
  const b = A.botones().find(x => x.startsWith(`vdec_${a}_`));
  assert.ok(b, `no tiene el boton ${a}: ${A.botones()}`);
  await A.toca(b);
  return b;
}
const esperar = ms => new Promise(r => setTimeout(r, ms));
const PREGUNTA = (venta, ahora) => `❓ <b>Venta a verificar</b>: <b>Bell Casco Sport</b> (A01)\n🧾 La venta: ${venta}. Cuando se vendió, STOCK decía 5 y tenía que quedar en 4.\n${ahora}\nNo tengo prueba de si esa venta ya lo bajó: decidí vos mirando el número. Lo que elijas queda anotado y no se vuelve a preguntar.`;

sim.correr([
  // ── (1) TELEGRAM PRIMERO: LA PREGUNTA, CON EL NUMERO A LA VISTA ───────────────────────────────────────────────────────────────────────────
  ['(1) Revisar venta NO decide: pregunta con el producto, la venta y el stock de AHORA (texto exacto y botones); sin stock suficiente no ofrece bajar; sin producto, solo cerrar', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [MARCADA()] });
    await reinicio();
    await A.toca('vver_A01');
    // (ronda 14, punto 5 del revisor r13: dice de quien es tambien sin su operacion abierta: el operador de su renglon)
    assert.strictEqual(A.texto(), PREGUNTA('1 u. de Rafa, del 20-11-2026 10:00:00', '📦 STOCK dice AHORA <b>5</b> (lo acabo de leer).'));
    assert.deepStrictEqual(textosDeBotones(ad.telegram_id), ['⬇️ Bajar 1 (queda 4)', '✅ Ya estaba bajado (queda 5)', '✖️ Cerrar sin tocar', '🏠 Menú']);
    const [b, y, c, menu] = A.botones();
    assert.match(b, /^vdec_b_[0-9a-f]{10}_A01$/);
    assert.deepStrictEqual([y, c, menu], [b.replace('vdec_b_', 'vdec_y_'), b.replace('vdec_b_', 'vdec_c_'), 'main_menu'], 'los tres llevan la misma huella');
    assert.deepStrictEqual([stockDe('A01'), Boolean(ventaRetenida('A01')), ventas()[0].descripcion], [5, true, MARCADA().descripcion], 'mirar no toca nada');
    // (la de una operacion abierta dice de quien es)
    const u = persona('operador');
    await base([ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    ponerStock('stock_actual', 0);
    await reinicio();
    await A.toca('vver_A01');
    assert.strictEqual(A.texto(), PREGUNTA('1 u. de Rafa, del 20-11-2026 10:00:00', '📦 STOCK dice AHORA <b>0</b> (lo acabo de leer): no alcanza para bajar 1.'));
    assert.deepStrictEqual(textosDeBotones(ad.telegram_id), ['✅ Ya estaba bajado (queda 0)', '✖️ Cerrar sin tocar', '🏠 Menú']);
    // (el producto ya no esta en STOCK: solo cerrar)
    await base([ad], { STOCK: [], VENTAS_ACCESORIOS: [MARCADA()] });
    await reinicio();
    await A.toca('vver_A01');
    assert.match(A.texto(), /\n📦 No encuentro su fila en STOCK: le pudieron cambiar la serie u otro dato, o la borraron\. Antes de cerrarla mirá en la planilla cuánto dice su stock\.\n/);
    assert.match(A.texto(), /^❓ <b>Venta a verificar<\/b>: <b>A01<\/b> \(A01\)/);
    assert.deepStrictEqual(textosDeBotones(ad.telegram_id), ['✖️ Cerrar sin tocar', '🏠 Menú']);
  }],

  ['(1) "Bajar": lo decide el admin; si el stock cambio desde la pregunta, NO hace nada y vuelve a preguntar con el numero nuevo; el boton viejo despues no hace nada', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [MARCADA()] });
    await reinicio();
    await A.toca('vver_A01');
    const viejo = A.botones()[0];
    ponerStock('stock_actual', 6);   // (alguien lo corrigio a mano mientras tanto)
    await A.toca(viejo);
    assert.match(A.texto(), /^🔄 El stock de <b>A01<\/b> \(o la venta\) cambió desde que te pregunté: no hice nada\. Mirá el número de ahora y decidí de nuevo\.\n\n❓ <b>Venta a verificar<\/b>/);
    assert.match(A.texto(), /📦 STOCK dice AHORA <b>6<\/b>/);
    assert.deepStrictEqual(textosDeBotones(ad.telegram_id).slice(0, 2), ['⬇️ Bajar 1 (queda 5)', '✅ Ya estaba bajado (queda 6)']);
    assert.strictEqual(stockDe('A01'), 6);
    await decide(A, 'b');
    assert.strictEqual(A.texto(), '✅ Anotado: bajé <b>A01</b> de 6 a 5 (lo decidiste vos mirando el número).\nYa se puede vender y trasladar <b>A01</b>.');
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, ventaRetenida('A01')], [5, 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', undefined]);
    await A.toca(viejo);
    assert.match(A.texto(), /^ℹ️ No tengo ninguna venta a verificar de <b>A01<\/b>/);
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventaRetenida('A01')], [5, undefined], 'el reinicio no la vuelve a retener');
  }],

  ['(1) "Ya estaba bajado" y "Cerrar sin tocar": no tocan el stock y quedan anotados en su renglon; el admin que no es admin no decide', async () => {
    for (const [a, texto, marca] of [['y', '✅ Anotado: ya estaba bajado; no toqué <b>A01</b> (sigue en 5).', 'ya había bajado'], ['c', '✅ Anotado: la cerré sin tocar el stock de <b>A01</b> (sigue en 5). Si hace falta, corregilo a mano.', 'cerrada sin tocar el stock']]) {
      const ad = persona('administrador'), op = persona('operador'), A = como(ad);
      await base([ad, op], { VENTAS_ACCESORIOS: [MARCADA()] });
      await reinicio();
      await A.toca('vver_A01');
      await como(op).toca(A.botones()[0]);
      assert.strictEqual(como(op).texto(), 'Sin permiso.');
      await decide(A, a);
      assert.strictEqual(A.texto(), `${texto}\nYa se puede vender y trasladar <b>A01</b>.`);
      assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, ventaRetenida('A01')], [5, `Bell Casco Sport (stock verificado por admin: ${marca})`, undefined]);
    }
  }],

  ['(1) con la columna: la fila con el id de SU operacion PRUEBA que bajo: Revisar no pregunta, lo anota y cierra su operacion; con el id de otra, pregunta igual', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await conColumna(['STOCK']);
    ponerStock('stock_actual', 4); ponerStock('id_operacion', 'OP-aaaaaaaaaaa1');
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));   // (la retomada no pudo escribir su renglon: sigue abierta)
    assert.ok(ventaRetenida('A01'), 'precondicion');
    await A.toca('vver_A01');
    assert.match(textos(ad.telegram_id).find(t => /^✅ Verificado por su id/.test(t)), /^✅ Verificado por su id: la fila de <b>A01<\/b> tiene la marca de esa venta, así que el stock ya había bajado \(STOCK dice 4\)\. No hacía falta preguntarte\.\nYa se puede vender y trasladar <b>A01<\/b>\.\nAhora termino su operación \(su renglón queda «stock verificado por admin»\)\.$/);
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(u).estado, ventaRetenida('A01')], [4, ['Bell Casco Sport (stock verificado por admin: ya había bajado)'], '', undefined]);
    assert.match(U.texto(), /^✅ <b>Terminé la venta que quedó a medias<\/b>/);
    // (con el id de OTRA operacion: Revisar no lo toma como prueba de nada; pregunta)
    await base([ad], { VENTAS_ACCESORIOS: [MARCADA()] });
    await conColumna(['STOCK']);
    ponerStock('id_operacion', 'OP-otra0000000');
    await reinicio();
    await A.toca('vver_A01');
    assert.match(A.texto(), /^❓ <b>Venta a verificar<\/b>/);
  }],

  // ── (2) Y (3): TODO EN LA FILA DEL PRODUCTO; LA DECISION SE ANOTA PRIMERO ─────────────────────────────────────────────────────────────────
  ['Z3. Revisar (decidiendo) y Terminar a la vez sobre la venta dudosa abierta (sin la columna): uno espera; el stock baja UNA vez; +1; reinicio: 5', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    assert.deepStrictEqual([Boolean(enPlanilla(u)), Boolean(ventaRetenida('A01')), ventas().length], [true, true, 0], 'precondicion: abierta, dudosa y sin renglon');
    await A.toca('vver_A01');
    await conConsola(() => Promise.all([decide(A, 'b'), U.toca('op_terminar')]));
    await sim.esperarRed();
    if (ventaRetenida('A01')) { await A.toca('vver_A01'); await decide(A, 'b'); }   // (si Terminar llego primero, la pregunta se repite con el numero de ahora)
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), Boolean(enPlanilla(u)), ventaRetenida('A01')], [4, ['Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)'], false, undefined]);
    assert.ok(!textos(ad.telegram_id).some(t => /Termino ahora su venta/.test(t)), 'nada de lo que ya no es verdad');
    await entradaDeUno();
    await A.toca('apr_MOV-9');
    assert.strictEqual(stockDe('A01'), 5);
    await reinicio();
    assert.strictEqual(ventaRetenida('A01'), undefined);
    await A.toca('vver_A01');
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [5, 1], '5 - 1 + 1 = 5');
  }],

  ['(2) mientras un admin decide, la operacion queda TOMADA: Terminar recibe "⏳ Ya lo estoy haciendo" y despues la termina con lo que decidio; y al reves, Revisar espera a la retomada', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    await A.toca('vver_A01');
    const h = A.botones()[0].split('_')[2];
    sim.demora.lectura = 40;
    let decision;
    try {
      decision = decidirVenta('A01', 'b', h, 'Juan');
      await esperar(10);
      await U.toca('op_terminar');
    } finally { sim.demora.lectura = 5; }
    assert.strictEqual(U.texto(), '⏳ Ya lo estoy haciendo: la revisión de tu venta (la está decidiendo un admin). Esperá la respuesta (no hace falta tocar de nuevo).');
    const r = await decision;
    assert.deepStrictEqual([r.r, r.cerrar, stockDe('A01'), enPlanilla(u).verificada.r, enPlanilla(u).verificada.hecho], ['bajo', String(u.telegram_id), 4, 'bajo', true]);
    await U.toca('op_terminar');
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(u).estado], [4, ['Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)'], '']);
    // (al reves: la retomada tiene la operacion; el admin que decide recibe "se está terminando" y no toca nada)
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    await A.toca('vver_A01');
    const h2 = A.botones()[0].split('_')[2];
    sim.demora.escritura = 40;
    let terminar;
    try {
      terminar = U.toca('op_terminar');
      await esperar(10);
      const r2 = await decidirVenta('A01', 'b', h2, 'Juan');
      assert.strictEqual(r2.r, 'en-curso');
    } finally { sim.demora.escritura = 5; }
    await terminar;
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(u).estado, Boolean(ventaRetenida('A01'))], [5, ['Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)'], '', true]);
  }],

  ['(3) la decision se anota PRIMERO: "Bajar" con STOCK que (comprobado) no se escribio deja su pedido anotado -ronda 16- y sigue a verificar; la retomada no baja ni la pisa; Revisar vuelve a preguntar con el numero', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/values\/STOCK!/), () => decide(A, 'b')));
    assert.strictEqual(A.texto(), '❌ No pude escribir el stock de <b>A01</b> (Google no contestó; lo releí y sigue en 5): no bajó. Tocá 🔄 Revisar venta en un rato: te muestro el número de ahora y elegís.');
    // (ronda 16, (b) del director: COMPROBADO que no se escribio -lo releyo en 5-: el pedido QUEDA anotado con el numero que vio; Revisar lo muestra y ofrece "No
    // bajó: bajar ahora" -posible (4) del revisor r15-)
    assert.deepStrictEqual([stockDe('A01'), Boolean(ventaRetenida('A01')), enPlanilla(u).dudosa, enPlanilla(u).verificada.hecho, enPlanilla(u).verificada.n], [5, true, true, false, 5]);
    await U.toca('op_terminar');
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(u).estado, Boolean(ventaRetenida('A01'))], [5, 0, 'VRAP_CONF', true], 'no bajo ni la cerro: espera al admin');
    await A.toca('vver_A01');
    assert.match(A.texto(), /cuando STOCK decía 5, y ahora dice 5: no bajó\.[\s\S]*STOCK dice AHORA <b>5<\/b>/);   // (r17, M2)
    await decide(A, 'b');
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), ventaRetenida('A01')], [4, ['Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)'], undefined]);
    // (la decision no se pudo anotar en su operacion: no toca el stock)
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => reinicio()));
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/SESIONES.*verificada/, true), () => decide(A, 'b')));
    assert.strictEqual(A.texto(), '❌ No pude anotar tu decisión en su operación (Google no contestó): no toqué el stock. Tocá 🔄 Revisar venta de nuevo en un rato.');
    assert.deepStrictEqual([stockDe('A01'), Boolean(ventaRetenida('A01')), enPlanilla(u).verificada], [5, true, undefined]);
  }],

  ['(3) bajo el stock pero no pudo anotar que lo hizo: sigue retenida; (ronda 16) su pedido quedo en el renglon y la vez siguiente "anotarlo" no baja de nuevo', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [MARCADA()] });
    await reinicio();
    await A.toca('vver_A01');
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS.*stock verificado/, true), () => decide(A, 'b')));
    assert.strictEqual(A.texto(), '⚠️ Bajé <b>A01</b> a 4, pero no pude anotarlo (Google no contestó): sigue retenida. Tu Bajar quedó anotado en su renglón: con 🔄 Revisar venta lo anotás sin bajarlo de nuevo.');
    assert.deepStrictEqual([stockDe('A01'), Boolean(ventaRetenida('A01'))], [4, true]);
    await A.toca('vver_A01');
    await decide(A, 'a');
    assert.strictEqual(A.texto(), '✅ Anotado: bajé <b>A01</b> de 5 a 4 (lo decidiste vos mirando el número).\nYa se puede vender y trasladar <b>A01</b>.');
    assert.deepStrictEqual([stockDe('A01'), ventas()[0].descripcion, ventaRetenida('A01')], [4, 'Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', undefined]);
  }],

  // ── (4) EL EX EMPLEADO ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['Z1. ex empleado: el admin decide, su renglon no se puede escribir -> el aviso del reinicio dice la verdad (ya decidido, falta el renglon) con 🔒 Cerrar; Cerrar la termina', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ dudosa: true }) })] });
    await reinicio();
    assert.strictEqual(A.texto(), '⚠️ Me reinicié y la venta rápida de Rafa quedó sin terminar, pero ya no está en USUARIOS: no se la retomo ni le escribo. <b>A01</b> queda retenido hasta que un admin decida su stock: tocá 🔄 Revisar venta o 🔒 Cerrar y te muestro el número de ahora (decidís vos).');
    assert.deepStrictEqual(A.botones(), ['vver_A01', `opcer_${ido.telegram_id}`, 'main_menu']);
    await A.toca('vver_A01');
    const antes = sim.mensajesA(ad.telegram_id).length;
    await conConsola(() => conAxios(falla(/VENTAS_ACCESORIOS/), () => decide(A, 'b')));
    assert.deepStrictEqual([stockDe('A01'), ventas().length, Boolean(enPlanilla(ido)), ventaRetenida('A01')], [4, 0, true, undefined]);
    const despues = sim.mensajesA(ad.telegram_id).slice(antes).map(m => sim.botonesDe(m));
    assert.ok(despues.some(b => b.includes(`opcer_${ido.telegram_id}`)) && !despues.some(b => b.includes('op_terminar')), 'lo que le llega al admin de la operacion de otro: 🔒 Cerrar, no "✅ Terminar"');
    await reinicio();
    assert.strictEqual(textos(ad.telegram_id).filter(t => /ya no está en USUARIOS/.test(t)).slice(-1)[0], '⚠️ Me reinicié y la venta rápida de Rafa quedó sin terminar, pero ya no está en USUARIOS: no se la retomo ni le escribo. Su stock ya está resuelto (lo decidió un admin): falta terminarla. Tocá 🔒 Cerrar y la termino anotando lo que falta, sin tocar el stock.');
    assert.deepStrictEqual([A.botones(), ventaRetenida('A01')], [[`opcer_${ido.telegram_id}`, 'main_menu'], undefined]);
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => [f.descripcion, f.operador]), sesionDe(ido).estado], [4, [['Bell Casco Sport (stock verificado por admin: no había bajado; lo bajó)', 'Rafa']], '']);
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.strictEqual(A.texto(), 'ℹ️ Esa operación ya no está abierta (ya se cerró).');
  }],

  ['(4) ex empleado con el stock YA bajado (probado): no se retiene (no hay duda), Cerrar la termina; sin stock: el aviso lo dice y Cerrar la cierra SIN TOCAR nada (operacion-anotada-8)', async () => {
    const ido = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stockHecho: { p: P, antes: 5, queda: 4, por: 'google' } }) })] });
    ponerStock('stock_actual', 4);
    await reinicio();
    assert.match(A.texto(), /Su stock ya está resuelto \(ya bajó: lo prueba su id o lo anotó el bot al bajarlo\): falta terminarla\. Tocá 🔒 Cerrar/);
    assert.strictEqual(ventaRetenida('A01'), undefined);
    await A.toca(`opcer_${ido.telegram_id}`);
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(ido).estado], [4, ['Bell Casco Sport'], '']);
    // (una que no toca el stock: se dice y Cerrar la muestra; "Cerrar sin tocar" la cierra sin vender ni escribir nada)
    await base([ad], { SESIONES: [sesion(ido, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined }) })] });
    await reinicio();
    assert.match(A.texto(), /No tocó el stock\. Con 🔒 Cerrar te la muestro y la cerrás sin tocar nada\.$/);
    assert.deepStrictEqual(A.botones(), [`opcer_${ido.telegram_id}`, 'main_menu']);
    await A.toca(`opcer_${ido.telegram_id}`);
    await A.toca(A.botones()[0]);
    assert.deepStrictEqual([stockDe('A01'), ventas().length, sesionDe(ido).estado], [5, 0, '']);
  }],

  // ── (5) NADA REVIENTA; LOS TEXTOS DICEN LO QUE PASO ────────────────────────────────────────────────────────────────────────────────────────
  ['Z2. sin la columna: dos candidatos en STOCK al arrancar, "No, falta" y la retomada no se pudo anotar -> la operacion conserva su stock y pasa a verificar; Revisar y Terminar no revientan', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad), U = como(u);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ ambigua: 'STOCK', preguntada: true }) })] });
    await reinicio();
    await conConsola(() => conAxios(falla(/SESIONES.*en-curso/, true), () => A.toca(`opdec_${u.telegram_id}_STOCK_no`)));
    assert.deepStrictEqual([Boolean(enPlanilla(u).stock), enPlanilla(u).dudosa, enPlanilla(u).ambigua], [true, true, undefined], 'conserva su stock: lo decide un admin con el numero');
    await A.toca('vver_A01');
    assert.match(A.texto(), /^❓ <b>Venta a verificar<\/b>/);
    await U.toca('op_terminar');
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(u).estado, Boolean(ventaRetenida('A01'))], [5, ['Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)'], '', true]);
    await A.toca('vver_A01');
    await decide(A, 'b');
    assert.strictEqual(stockDe('A01'), 4);
  }],

  ['(5) una operacion a verificar SIN op.stock (la dejo asi una version anterior): la retomada no revienta, arma la pregunta con la fila de ahora', async () => {
    const u = persona('operador'), ad = persona('administrador'), A = como(ad);
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined, dudosa: true }) })] });
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), sesionDe(u).estado, Boolean(ventaRetenida('A01'))], [5, ['Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)'], '', true]);
    await A.toca('vver_A01');
    assert.match(A.texto(), /STOCK dice AHORA <b>5<\/b>/);
    // (y una "verificada" vieja sin los datos de su venta: vuelve a preguntar, no inventa)
    await base([u, ad], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe({ stock: undefined, verificada: { r: 'bajo', por: 'Juan' } }) })] });
    await reinicio();
    assert.deepStrictEqual([stockDe('A01'), ventas().map(f => f.descripcion), Boolean(ventaRetenida('A01'))], [5, ['Bell Casco Sport (⚠️ verificar stock: A01, 1 de 5 a 4)'], true]);
  }],

  ['(5) otra venta que no pudo ANOTARLE a la abierta lo que vio en STOCK no dice "no pude leer STOCK": dice lo que paso', async () => {
    const u = persona('operador'), otro = persona('operador'), O = como(otro);
    await base([u, otro], { SESIONES: [sesion(u, 'VRAP_CONF', { ...VR, op: opDe() })] });
    await O.toca('vrap_A01'); await O.dice('Beto, Efectivo');
    await conConsola(() => conAxios(falla(/SESIONES.*pisada/, true), () => O.toca('vrap_ok_A01')));
    assert.strictEqual(O.texto(), '⚠️ Leí STOCK, pero no pude anotarle a otra operación abierta de este producto lo que vi (Google no contestó): para no pisarla, no vendí nada y la venta sigue abierta. Tocá Confirmar de nuevo en un rato.');
    assert.deepStrictEqual([stockDe('A01'), ventas().length], [5, 0]);
  }],

  // ── (6) Y (7) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['(6) con OTRA venta a verificar del mismo producto, no dice "Ya se puede vender": dice que queda otra y ofrece Revisar', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [MARCADA(), MARCADA(T2)] });
    await reinicio();
    assert.strictEqual(ventasRetenidas('A01').length, 2);
    await A.toca('vver_A01');
    await decide(A, 'y');
    assert.strictEqual(A.texto(), '✅ Anotado: ya estaba bajado; no toqué <b>A01</b> (sigue en 5).\n⚠️ Todavía hay otra venta a verificar de <b>A01</b>: tocá 🔄 Revisar venta.');
    assert.deepStrictEqual(A.botones(), ['vver_A01', 'main_menu']);
    await A.toca('vver_A01');
    await decide(A, 'y');
    assert.match(A.texto(), /\nYa se puede vender y trasladar <b>A01<\/b>\.$/);
  }],

  ['(7) la foto respeta lo tomado: con una venta a verificar no toca la fila de STOCK', async () => {
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [MARCADA()] });
    await reinicio();
    await A.toca('foto_A01');
    await A.manda({ photo: [{ file_id: 'F1' }] });
    assert.strictEqual(A.texto(), '⏸️ No guardé la foto de <b>A01</b>: tiene una venta a verificar o un movimiento a medio aprobar, y hasta que se resuelva no toco su fila. Probá de nuevo después.');
    assert.deepStrictEqual([sim.filas('STOCK')[0].foto_url || '', sim.filas('STOCK')[0].ultima_actualizacion], ['', VIEJA]);
    await A.toca('vver_A01'); await decide(A, 'y');
    await A.toca('foto_A01');
    await A.manda({ photo: [{ file_id: 'F1' }] });
    assert.match(A.texto(), /^✅ Foto guardada/);
  }],

  ['las piezas: la huella cambia con el stock, la hora y la venta; un vdec_ roto no decide nada', async () => {
    const { huella } = require('../lib/venta-operacion');
    const v = { op: 'OP-1', fecha: T, cantidad: 1 }, p = { stock_actual: '5', ultima_actualizacion: T };
    assert.match(huella(v, p), /^[0-9a-f]{10}$/);
    assert.notStrictEqual(huella(v, p), huella(v, { ...p, stock_actual: '6' }));
    assert.notStrictEqual(huella(v, p), huella(v, { ...p, ultima_actualizacion: T2 }));
    assert.notStrictEqual(huella(v, p), huella({ ...v, op: 'OP-2' }, p));
    assert.notStrictEqual(huella(v, p), huella(v, null));
    assert.strictEqual(huella({ fecha: T, cantidad: 1 }, p), huella({ fecha: T, cantidad: 1 }, { ...p }));
    const ad = persona('administrador'), A = como(ad);
    await base([ad], { VENTAS_ACCESORIOS: [MARCADA()] });
    await reinicio();
    await A.toca('vdec_x_0123456789_A01');
    assert.match(A.texto(), /^ℹ️ No tengo ninguna venta a verificar de <b>x_0123456789_A01<\/b>/);
    assert.deepStrictEqual([stockDe('A01'), Boolean(ventaRetenida('A01'))], [5, true]);
  }],
]);
