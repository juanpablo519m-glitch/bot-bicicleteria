'use strict';
// LA SESION ILEGIBLE, LA RELECTURA Y LOS CASOS DE BORDE (09/12/2026, ronda 1 del revisor; encargo bici-sesion-rota, tema cien-botnode). Todo inventado.
// La fila rota se vuelve a leer de la planilla (por si la arreglaron a mano) y eso tiene que ser SEGURO:
//  - UNA sola relectura en curso para todos (dos toques juntos comparten la misma, no leen dos veces);
//  - solo la pide el que toca CON una fila rota (los demas no leen nada), y con un respiro de 10 s (no una por toque);
//  - al volver, reemplaza SOLO las filas que en el cache SIGUEN ilegibles: si ya se leen (otro toque la arreglo, o el usuario ya abrio una operacion) lo leido se descarta
//    (antes una relectura tardia, con la planilla vieja, borraba del cache una operacion "Venta a medias" y el boton siguiente la PISABA en la planilla);
//  - si la relectura falla deja una linea en el registro y el cache queda como estaba;
//  - un usuario con DOS filas, una que se lee con una operacion abierta y otra rota: no se le dice "La retomo" (la puerta no lo atiende), el producto sigue retenido y a los
//    admins se les dice la verdad; "🔒 Cerrar" de un admin dice el motivo real; con dos filas que se leen todo sigue igual que antes (sin leer nada de mas).
// Correr desde bot-node:  node tests/correr.js sesion-ilegible-relectura
const { sim, assert, axios, cache, persona, acc, sesion, como, conAxios, conConsola, stockDe, processUpdate } = require('./ayudas');
const { refreshCache, state } = require('../lib/sheets');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { olvidarAvisos, releerIlegibles } = require('../lib/sesion-ilegible');
const { ventaRetenida, olvidarRetenidas } = require('../lib/venta-retenidas');

let reloj = Date.now();
Date.now = () => reloj;   // (la prueba mueve el reloj: la relectura tiene un respiro de 10 s)
const pasan = ms => { reloj += ms; };
const realST = setTimeout;
const espera = ms => new Promise(r => realST(r, ms));
const T = '20-11-2026 10:00:00';
const CORTADO = '{"op":{"id":"OP-1","que":"la venta","boton":"vrap_ok_A01"},"nota":"Ana';
const rota = (u, datos = CORTADO) => ({ telegram_id: u.telegram_id, estado: 'VRAP_CONF', datos, ts: '' });
const textos = u => sim.mensajesA(u.telegram_id).map(m => m.text);
const TEXTO_USUARIO = '⚠️ No pude leer tu operación en curso en la planilla (los datos de tu sesión quedaron ilegibles) y no la piso: podría ser una venta o un movimiento a medias. Avisale a un admin para que la revise; hasta entonces no puedo atenderte.';
const lecturas = () => sim.llamadas.filter(l => l.metodo === 'get' && decodeURIComponent(l.url).includes('/values/SESIONES!')).length;
const filaPlanilla = u => sim.hojas.SESIONES.find(r => String(r[0]) === String(u.telegram_id));
const planillaDe = u => sim.filas('SESIONES').filter(f => String(f.telegram_id) === String(u.telegram_id)).map(f => [f.estado, f.datos]);
const cacheDe = u => cache.sesiones.filter(s => String(s.telegram_id) === String(u.telegram_id)).map(s => [s.estado, s.datos]);
const arregla = u => { const f = filaPlanilla(u); f[1] = ''; f[2] = ''; };   // (el admin deja vacias «estado» y «datos»)
/** Hace que la PROXIMA lectura entera de SESIONES tarde `ms` en volver (Google lento): devuelve lo que leyo en su momento. */
const lecturaLenta = ms => { const get = axios.get; let hecha = false; axios.get = (url, o) => { const p = get(url, o); if (hecha || !decodeURIComponent(url).includes('/values/SESIONES!')) return p; hecha = true; return p.then(r => new Promise(ok => realST(() => ok(r), ms))); }; return () => { axios.get = get; }; };
async function base(usuarios, sesiones, extra = {}) {
  olvidarAvisos();
  await sim.planilla({ USUARIOS: usuarios, SESIONES: sesiones, STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [], ...extra });
}

// (para el caso de las dos filas: una operacion abierta que ya bajo el stock)
const VR = { numero_serie: 'A01', descripcion: 'Bell Casco Sport', precio: 15000, nombre: 'Ana', forma_pago: 'Efectivo' };
const P = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', tipo: 'accesorio' };
const OP = { id: 'OP-dddddddddd01', estado: 'VRAP_CONF', boton: 'vrap_ok_A01', texto: '', que: 'la venta rápida de Bell Casco Sport a Ana', clave: '', intentos: 1, desde: T, fase: 'reintentar', ts: T, dueno: '', quien: 'Rafa',
  stock: { serie: 'A01', cantidad: 1, hoja: 'VENTAS_ACCESORIOS', p: P, antes: 5, queda: 4, marca: T } };

sim.correr([
  ['dos toques juntos del mismo usuario comparten UNA sola relectura (aunque Google tarde) y el cache queda igual que la planilla; solo la pide quien tiene la fila rota', async () => {
    const adm = persona('administrador'), u = persona('operador'), otro = persona('operador');
    await base([adm, u, otro], [rota(u)]);
    await conConsola(async () => { await processUpdate(sim.texto(u.telegram_id, 'hola')); await sim.esperarRed(); });   // (la primera relectura: sigue rota)
    arregla(u);
    pasan(11000);
    const antes = lecturas();
    const restaurar = lecturaLenta(300);
    try { await Promise.all([processUpdate(sim.boton(u.telegram_id, 'op_revisar')), processUpdate(sim.boton(u.telegram_id, 'op_terminar'))]); } finally { restaurar(); }
    await sim.esperarRed();
    assert.strictEqual(lecturas() - antes, 1, 'una sola lectura para los dos toques (que no escriben nada)');
    assert.strictEqual(textos(u).filter(t => t === TEXTO_USUARIO).length, 1, 'los dos toques ya se atendieron normal');
    // dos toques juntos que si escriben: el cache queda igual que la planilla (antes el segundo pisaba en el cache lo que el primero escribio)
    await Promise.all([processUpdate(sim.boton(u.telegram_id, 'stock')), processUpdate(sim.boton(u.telegram_id, 'op_revisar'))]);
    await sim.esperarRed();
    assert.deepStrictEqual(cacheDe(u), planillaDe(u), 'el cache queda igual que la planilla');
    // otro usuario que toca no lee nada
    const despues = lecturas();
    await como(otro).toca('op_revisar');
    assert.strictEqual(lecturas(), despues, 'quien no tiene la fila rota no relee la planilla (un toque que no escribe)');
  }],

  ['LA CARRERA DEL REVISOR: la relectura tardia no borra la operacion que el usuario abrio mientras tanto ni deja que el boton siguiente la pise (antes: stock 4, 0 ventas y la operacion perdida)', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [rota(u, '{"op":{"id":"OP-1"')]);
    const { post, put } = axios;
    let fallarVentas = false;
    const conVentas = f => (url, ...a) => (fallarVentas && decodeURIComponent(url).includes('VENTAS_ACCESORIOS') ? Promise.reject(Object.assign(new Error('simulado 400'), { response: { status: 400, data: { error: { message: 'simulado' } } } })) : f(url, ...a));
    await conConsola(async () => {
      await processUpdate(sim.texto(u.telegram_id, 'hola')); await sim.esperarRed();   // sigue rota
      arregla(u);
      pasan(11000);
      const restaurar = lecturaLenta(300);
      const viejo = processUpdate(sim.boton(u.telegram_id, 'op_revisar'));   // la relectura, lenta
      await espera(30);
      const nuevo = processUpdate(sim.boton(u.telegram_id, 'vrap_A01'));      // otro toque mientras tanto: comparte la misma
      await Promise.all([viejo, nuevo]); restaurar(); await sim.esperarRed();
      await processUpdate(sim.texto(u.telegram_id, 'Ana, Efectivo')); await sim.esperarRed();
      axios.post = conVentas(post); axios.put = conVentas(put); fallarVentas = true;
      await processUpdate(sim.boton(u.telegram_id, 'vrap_ok_A01')); await sim.esperarRed();   // el stock baja y la venta no se anota: operacion abierta
      fallarVentas = false; axios.post = post; axios.put = put;
      assert.ok(planillaDe(u).some(([, d]) => d.includes('"op"')), 'precondicion: la operacion quedo abierta en la planilla');
      pasan(11000);
      await processUpdate(sim.boton(u.telegram_id, 'stock')); await sim.esperarRed();   // el boton siguiente
    });
    Object.assign(axios, { post, put });
    // el boton siguiente TERMINA la operacion abierta (la puerta: lo suyo), no la pisa: la venta queda anotada, una vez
    assert.deepStrictEqual([stockDe('A01'), sim.filas('VENTAS_ACCESORIOS').length], [4, 1], 'el stock bajo una vez y su venta quedo anotada (antes: 0 ventas, la operacion perdida)');
    assert.deepStrictEqual(cacheDe(u), planillaDe(u), 'el cache y la planilla dicen lo mismo');
  }],

  ['la relectura tiene un respiro de 10 s: dentro del respiro no vuelve a leer (ni con muchos toques), pasado el respiro si; una que ya esta en curso la comparte quien llegue', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [rota(u)]);
    const antes = lecturas();
    await conConsola(async () => { await como(u).dice('uno'); });
    assert.strictEqual(lecturas() - antes, 1);
    for (let i = 0; i < 3; i++) await conConsola(async () => { await como(u).dice('de nuevo'); });
    pasan(9999);
    await conConsola(async () => { await como(u).dice('casi'); });
    assert.strictEqual(lecturas() - antes, 1, 'a los 9,999 s todavia no');
    pasan(1);
    await conConsola(async () => { await como(u).dice('ahora'); });
    assert.strictEqual(lecturas() - antes, 2, 'a los 10 s si');
  }],

  ['releerIlegibles reemplaza SOLO las filas que siguen ilegibles al volver: la que otro arreglo en el cache mientras Google tardaba se descarta, y las que se leen no se tocan', async () => {
    const x = persona('operador'), y = persona('operador'), z = persona('operador');
    await base([x, y, z], [rota(x), rota(y), sesion(z, 'Z-PLANILLA', {})]);
    arregla(x); filaPlanilla(x)[1] = 'X-NUEVA'; filaPlanilla(x)[2] = '{"x":1}';
    cache.sesiones.find(s => String(s.telegram_id) === String(z.telegram_id)).estado = 'Z-CACHE';
    const restaurar = lecturaLenta(200);
    const p = releerIlegibles();
    await espera(40);
    const fila = cache.sesiones.find(s => String(s.telegram_id) === String(y.telegram_id));
    fila.estado = 'Y-ABIERTA'; fila.datos = JSON.stringify({ op: { id: 'OP-9' } });   // (mientras tanto, y abrio una operacion)
    await p; restaurar();
    assert.deepStrictEqual(cacheDe(x), [['X-NUEVA', '{"x":1}']], 'x seguia rota: se reemplaza por lo leido');
    assert.deepStrictEqual(cacheDe(y), [['Y-ABIERTA', '{"op":{"id":"OP-9"}}']], 'y ya se lee: lo leido (la planilla vieja, rota) se descarta');
    assert.deepStrictEqual(cacheDe(z), [['Z-CACHE', '{}']], 'z se lee: no se toca aunque la planilla diga otra cosa');
    assert.strictEqual(cache.sesiones.length, 3);
  }],

  ['un usuario con DOS filas que se leen (como la planilla real: una con el flujo y otra vacia) se atiende igual que antes: ni relee la planilla, ni avisa a nadie, y su sesion se escribe', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [{ telegram_id: u.telegram_id, estado: 'VENTA_DATA', datos: '{"nombre":"Ana"}', ts: '' }, { telegram_id: u.telegram_id, estado: '', datos: '{}', ts: '' }]);
    const antes = lecturas();
    await como(u).dice('hola');
    assert.strictEqual(lecturas(), antes, 'no relee nada');
    assert.deepStrictEqual(textos(adm), [], 'no avisa a nadie');
    assert.ok(!textos(u).includes(TEXTO_USUARIO), 'se atiende');
    assert.ok(textos(u).length >= 1, 'y contesta algo');
  }],

  ['si la relectura falla deja UNA linea en el registro con el motivo y el cache queda como estaba (tambien la de lib/sesiones.js releerSesiones, la del arranque)', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [rota(u)]);
    const { releerSesiones } = require('../lib/sesiones');
    sim.fallarLectura.add('SESIONES');
    const copia = JSON.stringify(cache.sesiones);
    let r;
    const dicho = await conConsola(async () => { r = await releerSesiones([String(u.telegram_id)]); });
    assert.strictEqual(r, false);
    assert.deepStrictEqual(dicho.error, ['[sesion] no pude releer SESIONES en la planilla (simulador: fallo la lectura de SESIONES): el cache sigue como estaba']);
    assert.strictEqual(JSON.stringify(cache.sesiones), copia);
  }],

  ['DOS FILAS, una con operacion abierta y otra rota: al arrancar no se le dice "La retomo" (la puerta no lo atiende), su producto sigue retenido, a los admins se les dice la verdad (hay una operacion y no se retoma) y el usuario recibe el aviso de siempre', async () => {
    const adm = persona('administrador'), u = persona('operador');
    await base([adm, u], [sesion(u, 'VRAP_CONF', { ...VR, op: OP }), rota(u)]);
    state.cacheReady = false; state.sesionesCargadas = false; cache.sesiones = []; cache.usuarios = []; olvidarRetenidas(); olvidarAvisos();   // (un reinicio)
    sim.telegram.enviados.length = 0;
    let r;
    await conConsola(async () => { r = await arrancar({ refreshCache, processUpdate, tgSend, reintentoMs: 10 }); });
    assert.strictEqual(r.retomadas, 0, 'no se retoma');
    assert.deepStrictEqual(textos(u), [], 'y no se le dice "La retomo"');
    assert.strictEqual(ventaRetenida('A01').abierta, true, 'su producto quedo retenido');
    assert.strictEqual(textos(adm).length, 1);
    assert.match(textos(adm)[0], /Tiene la venta rápida de Bell Casco Sport a Ana sin terminar en otra fila que sí se lee \(lo que tenga retenido sigue retenido\), pero no la retomo hasta que se arregle esta fila\. Para arreglarla/);
    assert.doesNotMatch(textos(adm)[0], /NO la puedo retomar ni retener/);
    await conConsola(async () => { await como(u).dice('hola'); });
    assert.deepStrictEqual(textos(u), [TEXTO_USUARIO]);
    assert.strictEqual(textos(adm).length, 1, 'ni el mensaje lo repite');
  }],

  ['el aviso a los admins dice "tiene una operacion en otra fila" SOLO si ESE usuario la tiene en una fila que se lee y abierta (con estado): la operacion de otro usuario, o en una fila cerrada (sin estado), no cuenta', async () => {
    const adm = persona('administrador'), a = persona('operador'), b = persona('operador'), c = persona('operador'), d = persona('operador');
    // a: rota, y otro usuario (b) tiene una operacion abierta; c: rota y su otra fila, que se lee, esta cerrada (sin estado); d: rota y su otra fila tiene la operacion abierta
    await base([adm, a, b, c, d], [rota(a), sesion(b, 'VRAP_CONF', { op: OP }), rota(c), sesion(c, '', { op: OP }), rota(d), sesion(d, 'VRAP_CONF', { op: OP })]);
    await conConsola(async () => { await como(a).toca('op_revisar'); });
    const dice = u => textos(adm).find(t => t.includes(`(telegram_id ${u.telegram_id})`));
    assert.match(dice(a), /NO la puedo retomar ni retener su producto/, 'a no tiene operacion propia');
    assert.match(dice(c), /NO la puedo retomar ni retener su producto/, 'la de c esta en una fila cerrada');
    assert.match(dice(d), /Tiene la venta rápida de Bell Casco Sport a Ana sin terminar en otra fila que sí se lee/);
  }],

  ['"🔒 Cerrar sin tocar" de un admin sobre un usuario con la fila rota dice el MOTIVO REAL (no "Google no contesto") y no escribe nada', async () => {
    const adm = persona('administrador'), ido = persona('operador');   // (ido: ya no esta en USUARIOS)
    await base([adm], [sesion(ido, 'VRAP_CONF', { ...VR, op: { ...OP, stock: undefined } }), rota(ido)]);
    const antes = JSON.stringify([planillaDe(ido), cacheDe(ido)]);
    await conConsola(async () => { await como(adm).toca(`opcerc_${ido.telegram_id}_${OP.id}`); });
    const m = sim.ultimo(adm.telegram_id);
    assert.strictEqual(m.text, '❌ No pude cerrarla porque la fila de SESIONES de ese usuario no se puede leer (no es un JSON válido). Dejá vacías «estado» y «datos» de esa fila en la planilla y probá de nuevo.');
    assert.deepStrictEqual(m.reply_markup.inline_keyboard, [[{ text: '🔒 Cerrar', callback_data: `opcer_${ido.telegram_id}` }], [{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
    assert.strictEqual(JSON.stringify([planillaDe(ido), cacheDe(ido)]), antes, 'nada escrito');
  }],
]);
