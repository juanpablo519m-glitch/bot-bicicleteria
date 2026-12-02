'use strict';
// lib/sheets.js, decision por decision: los reintentos de Google (el interceptor de verdad), el token, la recarga del cache, escribir y
// actualizar filas, ordenar STOCK, armar VISTA_BICIS, el precio por codigo de proveedor y el aviso de Drive. Planilla y Telegram de mentira
// (tests/simulador.js); los fallos se arman cambiando axios por un momento. Correr desde bot-node:  node tests/sheets-decisiones.test.js
const assert = require('assert');
const sim = require('./simulador');
const axios = require('axios');
const S = require('../lib/sheets');
const { cache, state, refreshCache, appendRow, upsertRow, sortStock, rebuildVistaBicis, calcularPrecios, loadSheet, getToken, uploadToDrive } = S;

const bici = o => ({ tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Mojave', numero_serie: 'B01', ubicacion: 'local', stock_actual: 1, stock_minimo: 1, estado_unidad: 'disponible', precio_max: 300000, ...o });
const series = () => sim.filas('STOCK').map(f => f.numero_serie);
const dormir = ms => new Promise(r => setTimeout(r, ms));
const G = 'https://sheets.googleapis.com/v4/spreadsheets/X';
/** Anota lo que sale por console.error / warn / log mientras corre fn (y lo devuelve). `lanzar`: si el texto del log coincide, tira error (para probar las trampas). */
async function conConsola(fn, lanzar) {
  const guardado = { error: console.error, warn: console.warn, log: console.log }, dicho = { error: [], warn: [], log: [] };
  for (const k of Object.keys(dicho)) console[k] = (...a) => { const t = a.join(' '); if (lanzar && lanzar.test(t)) throw new Error('log roto a proposito'); dicho[k].push(t); };
  try { await fn(); } finally { Object.assign(console, guardado); }
  return dicho;
}
/** Cambia axios.get/post/put por un momento. */
async function conAxios(cambios, fn) {
  const guardado = { get: axios.get, post: axios.post, put: axios.put };
  Object.assign(axios, cambios);
  try { return await fn(); } finally { Object.assign(axios, guardado); }
}
const falla = (message, response) => Object.assign(new Error(message), response ? { response } : {});

// ── el interceptor de verdad: axios.request con un adaptador que falla como Google ─────────────────────────────────────
// Las esperas largas (10 s...) las deja "anotadas" el simulador (correrDiferidos las corre): aca se mide cuanto pidio esperar.
async function pedir(secuencia, pedido) {
  const guardado = axios.defaults.adapter, setT = global.setTimeout, esperas = [], usos = [];
  let i = 0;
  axios.defaults.adapter = async (config) => {
    usos.push(config.url);
    const paso = secuencia[i++];
    if (paso === 'ok') return { data: 'listo', status: 200, statusText: 'OK', headers: {}, config };
    if (paso === 'propio') throw new Error('error que no es de axios');
    throw new axios.AxiosError(paso.mensaje || 'fallo', paso.code, config, {}, paso.status ? { status: paso.status, data: {}, headers: {}, config } : undefined);
  };
  let resultado;
  const dicho = await conConsola(async () => {
    // (el simulador deja las esperas largas anotadas: las "corre" sola, sin esperar de verdad)
    global.setTimeout = (fn, ms, ...a) => { if (ms >= 1000) { esperas.push(ms); return setT(fn, 0, ...a); } return setT(fn, ms, ...a); };
    try { resultado = { ok: (await axios.request(pedido)).data }; } catch (e) { resultado = { error: e }; }
  });
  global.setTimeout = setT; axios.defaults.adapter = guardado;
  return { resultado, esperas, usos, dicho };
}

sim.correr([
  ['reintentos de verdad: un 429 espera 10 y 20 s, repite y sale bien; lo dice en el log', async () => {
    const r = await pedir([{ status: 429 }, { status: 429 }, 'ok'], { method: 'get', url: G + '/values/STOCK!A:Z' });
    assert.deepStrictEqual(r.resultado, { ok: 'listo' });
    assert.deepStrictEqual(r.esperas, [10000, 20000]);
    assert.strictEqual(r.usos.length, 3);
    assert.match(r.dicho.log[0], /Google pidio esperar \(limite por minuto\): reintento en 10 s/);
  }],

  ['reintentos de verdad: tres 429 seguidos y el cuarto ya falla (no insiste para siempre)', async () => {
    const r = await pedir([{ status: 429 }, { status: 429 }, { status: 429 }, { status: 429 }], { method: 'get', url: G + '/values/STOCK!A:Z' });
    assert.deepStrictEqual(r.esperas, [10000, 20000, 30000]);
    assert.strictEqual(r.resultado.error.response.status, 429);
  }],

  ['reintentos de verdad: una falla momentanea (503) repite a los 2 s y se puede repetir al escribir valores; una sin respuesta (con codigo, o solo mensaje) tambien una vez', async () => {
    let r = await pedir([{ status: 503 }, 'ok'], { method: 'post', url: G + '/values:batchUpdate', data: {} });
    assert.deepStrictEqual([r.resultado, r.esperas], [{ ok: 'listo' }, [2000]]);
    assert.match(r.dicho.log[0], /fallo un momento \(503\): reintento en 2 s/);
    r = await pedir([{ code: 'ECONNRESET', mensaje: 'aborted' }, 'ok'], { method: 'put', url: G + '/values/STOCK!H5?valueInputOption=RAW', data: {} });
    assert.match(r.dicho.log[0], /fallo un momento \(ECONNRESET\)/);
    r = await pedir([{ mensaje: 'socket hang up' }, 'ok'], { method: 'get', url: G + '/values/STOCK!A:Z' });
    assert.match(r.dicho.log[0], /fallo un momento \(socket hang up\)/);
    assert.deepStrictEqual(r.resultado, { ok: 'listo' });
  }],

  ['reintentos de verdad: lo que agrega (append), lo que no es de Google y un error que no es de axios NO se repiten', async () => {
    let r = await pedir([{ status: 500 }, 'ok'], { method: 'post', url: G + ':batchUpdate', data: {} });
    assert.strictEqual(r.resultado.error.response.status, 500);
    assert.strictEqual(r.usos.length, 1);
    r = await pedir([{ status: 503 }, 'ok'], { method: 'get', url: 'https://api.telegram.org/botX/getMe' });
    assert.strictEqual(r.usos.length, 1);
    r = await pedir(['propio', 'ok'], { method: 'get', url: G + '/values/STOCK!A:Z' });
    assert.match(r.resultado.error.message, /no es de axios/);
    assert.strictEqual(r.usos.length, 1);
  }],

  ['esperaGoogle / esFallaPasajera / sePuedeRepetir toleran pedidos y errores incompletos (sin config, sin url, sin metodo, sin error)', async () => {
    assert.strictEqual(S.esperaGoogle(new Error('x'), undefined), null);
    assert.strictEqual(S.esperaGoogle(new Error('x'), {}), null);
    assert.strictEqual(S.esperaGoogle(undefined, { url: G + '/values/A' }), null);
    assert.strictEqual(S.esFallaPasajera(undefined), false);
    assert.strictEqual(S.esFallaPasajera({}), false);
    assert.strictEqual(S.esFallaPasajera({ code: 'ECONNRESET' }), true);
    assert.strictEqual(S.esFallaPasajera({ message: 'socket hang up' }), true);
    assert.strictEqual(S.sePuedeRepetir(undefined), true);                       // sin pedido: un "get" sin url (no hay nada que repetir mal)
    assert.strictEqual(S.sePuedeRepetir({ method: 'post', url: G + '/values:batchClear' }), true);
    assert.strictEqual(S.sePuedeRepetir({ method: 'post' }), false);             // un post sin url no es de valores
    assert.strictEqual(S.sePuedeRepetir({ method: 'put', url: 'https://x/otro' }), false);
  }],

  ['getToken pide el permiso una vez y lo reusa; si vence, o es otro alcance, lo pide de nuevo', async () => {
    await sim.planilla({});
    const pedidos = () => sim.llamadas.filter(l => l.url.startsWith('https://oauth2.googleapis.com/token')).length;
    sim.llamadas.length = 0;
    const t1 = await getToken('alcance-propio'), t2 = await getToken('alcance-propio');
    assert.strictEqual(t1, t2);
    assert.strictEqual(pedidos(), 1);
    await getToken('otro-alcance');
    assert.strictEqual(pedidos(), 2);
    const real = Date.now;
    Date.now = () => real() + 2 * 3600 * 1000;       // pasaron dos horas
    try { await getToken('alcance-propio'); } finally { Date.now = real; }
    assert.strictEqual(pedidos(), 3);
  }],

  ['loadSheet: hoja vacia o solo con encabezados da lista vacia; una fila nula, corta o con numeros se lee igual', async () => {
    const datos = values => ({ get: async () => ({ data: values === undefined ? {} : { values } }) });
    assert.deepStrictEqual(await conAxios(datos(undefined), () => loadSheet('STOCK')), []);
    assert.deepStrictEqual(await conAxios(datos([['a', 'b']]), () => loadSheet('STOCK')), []);
    const filas = await conAxios(datos([['a', 'b', 'c'], null, ['x'], [1, 2.5, null]]), () => loadSheet('STOCK'));
    assert.deepStrictEqual(filas, [{ _rowNum: 2, a: '', b: '', c: '' }, { _rowNum: 3, a: 'x', b: '', c: '' }, { _rowNum: 4, a: '1', b: '2.5', c: '' }]);
  }],

  ['refreshCache: si entra una escritura mientras lee una hoja, deja el cache como esta (ya la tiene) y lo dice', async () => {
    await sim.planilla({ STOCK: [bici()] });
    sim.demora.lectura = 40;
    const recarga = refreshCache();
    await dormir(10);
    await appendRow('FACTURAS', { id_factura: 'F1', nombre: 'Ana' });
    const dicho = await conConsola(async () => { await recarga; });
    await sim.esperarRed();
    assert.ok(dicho.log.some(l => /FACTURAS: hubo una escritura durante la lectura, se relee en la próxima/.test(l)));
    assert.ok(cache.facturas.some(f => f.id_factura === 'F1'), 'la factura recien escrita no se pierde');
    assert.ok(state.cacheReady);
  }],

  ['refreshCache: dos recargas a la vez (el intervalo y un admin) hacen UNA sola lectura', async () => {
    await sim.planilla({ STOCK: [bici()] });
    sim.llamadas.length = 0;
    await Promise.all([refreshCache(), refreshCache()]);
    assert.strictEqual(sim.llamadas.filter(l => /\/values\/STOCK!/.test(l.url)).length, 1);
  }],

  ['upsertRow sobre una hoja que quedo sin ninguna fila en la planilla (ni encabezados) no escribe: no encuentra la clave', async () => {
    await sim.planilla({ STOCK: [bici()] });
    sim.hojas.STOCK = [];
    const dicho = await conConsola(async () => { await upsertRow('STOCK', { numero_serie: 'B01', stock_actual: '9' }, 'numero_serie'); await sim.esperarRed(); });
    assert.ok(dicho.error.some(l => /B01 ya no está en la planilla/.test(l)));
  }],

  ['refreshCache: si falla CATALOGO_PROVEEDORES o una hoja, las demas cargan igual y el motivo queda en el log', async () => {
    await sim.planilla({ STOCK: [bici()], USUARIOS: [{ telegram_id: 5, nombre: 'Ana', rol: 'operador', activo: 'TRUE' }] });
    sim.fallarLectura.add('CATALOGO_PROVEEDORES');
    sim.fallarLectura.add('FACTURAS');
    const dicho = await conConsola(() => refreshCache());
    assert.ok(dicho.error.some(l => /CATALOGO_PROVEEDORES falló: simulador/.test(l)));
    assert.ok(dicho.error.some(l => /FACTURAS falló/.test(l)));
    assert.strictEqual(cache.usuarios.length, 1);
    assert.strictEqual(cache.stock.length, 1);
  }],

  ['refreshCache: el autocorrector pone "vendido" al que quedo sin stock y "disponible" al que tiene; el de una fila SIN serie va por su numero de fila y, si Google falla, lo dice', async () => {
    await sim.planilla({ STOCK: [
      bici({ numero_serie: 'B01', stock_actual: 0, estado_unidad: 'disponible' }),
      bici({ numero_serie: 'B02', stock_actual: 2, estado_unidad: 'vendido' }),
      bici({ numero_serie: 'B03', stock_actual: 1, estado_unidad: '' }),
      bici({ numero_serie: 'B04', stock_actual: 0, estado_unidad: '' }),
      { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', numero_serie: '', stock_actual: 0, estado_unidad: 'disponible' },
    ] });
    const porSerie = Object.fromEntries(sim.filas('STOCK').map(f => [f.numero_serie || 'sin-serie', f.estado_unidad]));
    assert.deepStrictEqual(porSerie, { B01: 'vendido', B02: 'disponible', B03: '', B04: 'vendido', 'sin-serie': 'vendido' });
    assert.ok(sim.llamadas.some(l => /STOCK!H6\?valueInputOption=RAW/.test(l.url)), 'la de sin serie se corrige por su fila (H6)');
    // y si esa escritura falla, queda anotado con el nombre del producto
    const dicho = await conConsola(() => conAxios({ put: async (url) => { throw falla('Google dijo que no'); } }, () => sim.planilla({ STOCK: [
      { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', numero_serie: '', stock_actual: 0, estado_unidad: 'disponible' }] })));
    assert.ok(dicho.error.some(l => /\[fix-estado\] Bell Google dijo que no/.test(l)), dicho.error.join(' | '));
  }],

  ['refreshCache nunca revienta (lo llama un setInterval): si algo adentro tira un error, lo anota y sigue', async () => {
    await sim.planilla({ STOCK: [bici()] });
    const dicho = await conConsola(() => refreshCache(), /^\[cache\] users:/);
    assert.ok(dicho.error.some(l => /\[cache\] refresh error: log roto a proposito/.test(l)));
    await refreshCache();                                // y despues vuelve a andar (la bandera "recargando" se baja siempre)
  }],

  ['appendRow: en una hoja vacia arranca por la fila 2; si falla la escritura lo anota; los valores que Sheets confundiria llevan apostrofe y lo que falta va vacio', async () => {
    await sim.planilla({});
    sim.hojas.COMPRAS = [];                                            // sin siquiera encabezados: Google no devuelve "values"
    await appendRow('COMPRAS', { fecha: '27.5', tipo: '=SUMA(1)', marca: '+54 9 11', modelo: '@algo', cantidad: 3, precio_unitario: '1/2' });
    await sim.esperarRed();
    const put = sim.llamadas.filter(l => l.metodo === 'put').pop();
    assert.match(put.url, /COMPRAS!A2:M2/);
    assert.deepStrictEqual(put.body.values[0].slice(0, 6), ["'27.5", "'=SUMA(1)", "'+54 9 11", "'@algo", '3', "'1/2"]);
    assert.strictEqual(put.body.values[0][6], '', 'lo que no vino va vacio');
    const dicho = await conConsola(() => conAxios({ put: async () => { throw falla('sin red'); } }, async () => { await appendRow('HISTORIAL', { id_movimiento: 'M1' }); await sim.esperarRed(); }));
    assert.ok(dicho.error.some(l => /\[bg append\] HISTORIAL sin red/.test(l)));
  }],

  ['upsertRow: sin hoja conocida, sin clave o sin cache no escribe nada y devuelve false', async () => {
    await sim.planilla({ STOCK: [bici()] });
    const dicho = await conConsola(async () => {
      assert.strictEqual(await upsertRow('NO_EXISTE', { a: 1 }, 'a'), false);
      assert.strictEqual(await upsertRow('STOCK', { ubicacion: 'galpon' }, 'numero_serie'), false);       // sin la clave
      assert.strictEqual(await upsertRow('STOCK', { numero_serie: 'B01' }, 'no_es_columna'), false);
      assert.strictEqual(await upsertRow('HISTORIAL', { id_movimiento: 'M1' }, 'id_movimiento'), false);  // hoja sin cache: no hay fila que buscar
    });
    assert.strictEqual(dicho.error.length, 4);
    assert.match(dicho.error[0], /NO_EXISTE: sin clave a/);
    assert.match(dicho.error[3], /HISTORIAL: no hay fila con id_movimiento=M1/);
  }],

  ['upsertRow: filas del cache sin la columna clave no se confunden con la buscada', async () => {
    await sim.planilla({ MOVIMIENTOS_PENDIENTES: [] });
    await appendRow('MOVIMIENTOS_PENDIENTES', { tipo: 'salida', estado: 'pendiente' });     // una fila del cache SIN la columna id_movimiento
    await appendRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: 'MOV-1', tipo: 'entrada', estado: 'pendiente', numero_serie: 'B01' });
    assert.strictEqual(await upsertRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: 'MOV-1', estado: 'aprobado' }, 'id_movimiento'), true);
    await sim.esperarRed();
    assert.deepStrictEqual(sim.filas('MOVIMIENTOS_PENDIENTES').map(f => [f.id_movimiento, f.estado]), [['', 'pendiente'], ['MOV-1', 'aprobado']]);
  }],

  ['upsertRow: si la fila ya no esta en la planilla no escribe (y lo anota); una SESION si se vuelve a crear', async () => {
    await sim.planilla({ STOCK: [bici()], SESIONES: [{ telegram_id: 7, estado: 'WAIT_SEARCH', datos: '{}', ts: 'x' }] });
    sim.hojas.STOCK.splice(1, 1);                                         // alguien borro B01 a mano
    sim.hojas.SESIONES.splice(1, 1);                                      // y la sesion
    const dicho = await conConsola(async () => {
      assert.strictEqual(await upsertRow('STOCK', { numero_serie: 'B01', stock_actual: '9' }, 'numero_serie'), true);
      await upsertRow('SESIONES', { telegram_id: 7, estado: 'MOV_REF', datos: '{}', ts: 'y' }, 'telegram_id');
      await sim.esperarRed();
    });
    assert.ok(dicho.error.some(l => /STOCK: numero_serie=B01 ya no está en la planilla, no se escribe/.test(l)));
    assert.deepStrictEqual(series(), []);
    assert.deepStrictEqual(sim.filas('SESIONES').map(f => [String(f.telegram_id), f.estado]), [['7', 'MOV_REF']]);
    // una sesion que no existe todavia se agrega
    await upsertRow('SESIONES', { telegram_id: 8, estado: 'WAIT_SEARCH', datos: '{}', ts: 'z' }, 'telegram_id');
    await sim.esperarRed();
    assert.deepStrictEqual(sim.filas('SESIONES').map(f => String(f.telegram_id)), ['7', '8']);
  }],

  ['upsertRow: con dos sesiones del mismo usuario toma la que tiene estado; el error de escritura queda anotado', async () => {
    await sim.planilla({ SESIONES: [{ telegram_id: 7, estado: '', datos: '{}', ts: '' }, { telegram_id: 7, estado: 'WAIT_SEARCH', datos: '{}', ts: '' }] });
    await upsertRow('SESIONES', { telegram_id: 7, estado: 'MOV_REF', datos: '{}', ts: 'q' }, 'telegram_id');
    await sim.esperarRed();
    assert.deepStrictEqual(sim.filas('SESIONES').map(f => f.estado), ['', 'MOV_REF']);
    const dicho = await conConsola(() => conAxios({ put: async () => { throw falla('sin red'); } }, async () => { await upsertRow('SESIONES', { telegram_id: 7, estado: 'otra', datos: '{}', ts: 'r' }, 'telegram_id'); await sim.esperarRed(); }));
    assert.ok(dicho.error.some(l => /\[bg upsert\] SESIONES sin red/.test(l)));
  }],

  ['la clave de una fila se busca en la planilla aunque haya filas vacias en el medio o la fila del cache ya no sea esa', async () => {
    await sim.planilla({ STOCK: [bici({ numero_serie: 'B01' }), bici({ numero_serie: 'B02' }), bici({ numero_serie: 'B03' })] });
    sim.hojas.STOCK[2] = [];                                              // fila vacia en el medio (fila 3)
    await upsertRow('STOCK', { numero_serie: 'B03', stock_actual: '8' }, 'numero_serie');
    await sim.esperarRed();
    assert.strictEqual(String(sim.filas('STOCK').find(f => f.numero_serie === 'B03').stock_actual), '8');
    // una fila con "null" en la columna (Google a veces devuelve filas nulas) tampoco rompe la busqueda
    await conAxios({ get: async () => ({ data: { values: [['numero_serie'], null, ['B01']] } }) }, async () => {
      await upsertRow('STOCK', { numero_serie: 'B01', stock_actual: '5' }, 'numero_serie');
      await dormir(40);
    });
    assert.ok(sim.llamadas.some(l => l.metodo === 'put' && /STOCK!A3:S3/.test(l.url)), 'B01 estaba en la fila 3 de la columna leida');
  }],

  ['sortStock: cuadros al final; la marca con mas productos primero; despues modelo de la Z a la A y el mas caro primero; filas sin datos no revientan', async () => {
    await sim.planilla({ STOCK: [
      bici({ numero_serie: 'S1', marca: 'Raleigh', modelo: 'Mojave', precio_max: 300000 }),
      bici({ numero_serie: 'S2', marca: 'Raleigh', modelo: 'Mojave', precio_max: 400000 }),
      bici({ numero_serie: 'S3', marca: 'Raleigh', modelo: 'Scout', precio_max: 100000 }),
      bici({ numero_serie: 'S4', marca: 'Venzo', modelo: 'Loki' }),
      { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', numero_serie: 'S5', stock_actual: 1, estado_unidad: 'disponible' },
      bici({ numero_serie: 'S6', tipo: 'cuadro', marca: 'Raleigh', modelo: 'Cuadro 29' }),
      bici({ numero_serie: 'S7', tipo: 'cuadro', marca: 'Zeta', modelo: 'Cuadro 26' }),
      bici({ numero_serie: 'S9', marca: 'Raleigh', modelo: '', precio_max: 50000 }),
      { numero_serie: 'S8', stock_actual: 1, estado_unidad: 'disponible' },
      { numero_serie: 'E1', stock_actual: 1, estado_unidad: 'disponible' },
      { numero_serie: 'E2', stock_actual: 1, estado_unidad: 'disponible' },
    ] });
    await sortStock();
    await sim.esperarRed();
    // Raleigh (4 bicis): Scout, Mojave el mas caro primero, y sin modelo al final; luego las filas sin datos (3: quedan como estaban);
    // despues Bell y Venzo (1 cada una, por nombre); al final los cuadros (la marca con mas productos primero)
    assert.deepStrictEqual(series(), ['S3', 'S2', 'S1', 'S9', 'S8', 'E1', 'E2', 'S5', 'S4', 'S6', 'S7']);
  }],

  ['sortStock con STOCK vacio no hace nada; si Google falla lo anota (con el motivo de Google, o el del error) y no revienta', async () => {
    await sim.planilla({});                              // STOCK solo con encabezados
    sim.llamadas.length = 0;
    await sortStock();
    assert.ok(!sim.llamadas.some(l => l.metodo === 'put'), 'no escribe nada');
    await sim.planilla({ STOCK: [bici()] });
    let dicho = await conConsola(async () => { sim.fallarLectura.add('STOCK'); await sortStock(); });
    assert.ok(dicho.error.some(l => /\[sort\] simulador: fallo la lectura de STOCK/.test(l)));
    dicho = await conConsola(() => conAxios({ get: async () => { throw falla('x', { data: { error: { message: 'cuota agotada' } } }); } }, () => sortStock()));
    assert.ok(dicho.error.some(l => /\[sort\] cuota agotada/.test(l)));
  }],

  ['rebuildVistaBicis: agrupa por marca (la de mas bicis primero), ordena modelo y rodado, deja afuera vendidas y sin marca o modelo, y los cuadros por talle', async () => {
    await sim.planilla({ STOCK: [
      bici({ numero_serie: 'B01', marca: 'Raleigh', modelo: 'Scout', rodado: 29, talle: 17, precio_costo: 100000, precio_max: 190000 }),
      bici({ numero_serie: 'B02', marca: 'raleigh', modelo: 'Mojave', rodado: 26, talle: '' }),
      bici({ numero_serie: 'B03', marca: 'Raleigh', modelo: 'Mojave', rodado: 29, precio_costo: '' }),
      bici({ numero_serie: 'B04', marca: 'Venzo', modelo: 'Loki', rodado: '' }),
      bici({ numero_serie: 'B05', marca: 'Bell', modelo: 'Otra' }),
      bici({ numero_serie: 'B06', marca: ' ', modelo: 'Sin marca' }),
      bici({ numero_serie: 'B07', marca: 'Trek', modelo: ' ' }),
      bici({ numero_serie: 'B08', marca: 'Vendida', modelo: 'X', stock_actual: 0, estado_unidad: 'vendido' }),
      { numero_serie: 'X9', marca: 'Sin tipo', modelo: 'Y', stock_actual: 1, estado_unidad: 'disponible' },
      bici({ numero_serie: 'C01', tipo: 'cuadro', marca: 'Zeta', talle: 'XXL' }), bici({ numero_serie: 'C02', tipo: 'cuadro', marca: 'Zeta', talle: 'XL' }),
      bici({ numero_serie: 'C03', tipo: 'cuadro', marca: 'Zeta', talle: 'L' }), bici({ numero_serie: 'C04', tipo: 'cuadro', marca: 'Zeta', talle: 'M' }),
      bici({ numero_serie: 'C05', tipo: 'cuadro', marca: 'Zeta', talle: 'S' }), bici({ numero_serie: 'C06', tipo: 'cuadro', marca: 'Zeta', talle: 'XS' }),
      bici({ numero_serie: 'C07', tipo: 'cuadro', marca: 'Zeta', talle: '19' }), bici({ numero_serie: 'C08', tipo: 'cuadro', marca: 'Zeta', talle: 'raro' }),
      bici({ numero_serie: 'C09', tipo: 'cuadro', marca: '', talle: 'raro' }), bici({ numero_serie: 'C10', tipo: 'cuadro', marca: 'Zeta', talle: '', estado_unidad: 'vendido', stock_actual: 0 }),
      bici({ numero_serie: 'C11', tipo: 'cuadro', marca: '', talle: 'raro' }), bici({ numero_serie: 'C12', tipo: 'cuadro', marca: 'Zeta', talle: 'raro', estado_unidad: '' }),
      bici({ numero_serie: 'B09', marca: 'Venzo', modelo: 'Z', estado_unidad: '' }), bici({ numero_serie: 'B10', marca: 'Bell', modelo: 'Dos' }),
    ] });
    await rebuildVistaBicis();
    await sim.esperarRed();
    const col = i => sim.hojas.VISTA_BICIS.map(f => f[i]);
    const titulos = col(0).filter(v => /unidad\(es\)/.test(String(v)));
    assert.deepStrictEqual(titulos, ['🚲  RALEIGH  —  3 unidad(es)', '🚲  BELL  —  2 unidad(es)', '🚲  VENZO  —  2 unidad(es)', '🔧  CUADROS  —  11 unidad(es)']);
    // dentro de Raleigh: Mojave antes que Scout; entre los Mojave, el de rodado mayor primero
    assert.deepStrictEqual(col(0).filter(v => /^B0[123]$/.test(v)), ['B03', 'B02', 'B01']);
    assert.ok(!col(0).some(v => ['B06', 'B07', 'B08', 'X9'].includes(v)), 'no muestra vendidas, sin marca, sin modelo ni sin tipo');
    // los cuadros: del talle mayor al menor; lo que no es talle al final y, entre iguales, por marca
    assert.deepStrictEqual(col(0).filter(v => /^C\d\d$/.test(v)), ['C07', 'C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C09', 'C11', 'C08', 'C12']);
    const fila = sim.hojas.VISTA_BICIS.find(f => f[0] === 'B01');
    assert.deepStrictEqual([fila[4], fila[5], fila[9], fila[10]], ['29', '17', '$ 100.000', '$ 190.000']);
    assert.strictEqual(sim.hojas.VISTA_BICIS.find(f => f[0] === 'B04')[4], 'n/n', 'sin rodado: n/n');
    assert.strictEqual(sim.hojas.VISTA_BICIS.find(f => f[0] === 'B03')[9], '', 'sin costo, la celda va vacia');
  }],

  ['rebuildVistaBicis: sin bicis a la venta no toca la hoja; si Google falla lo anota (motivo de Google o del error)', async () => {
    await sim.planilla({ STOCK: [bici({ stock_actual: 0, estado_unidad: 'vendido' })] });
    sim.llamadas.length = 0;
    await rebuildVistaBicis();
    assert.ok(!sim.llamadas.some(l => l.metodo === 'put'));
    await sim.planilla({ STOCK: [bici()] });
    let dicho = await conConsola(() => conAxios({ post: async () => { throw falla('x', { data: { error: { message: 'la hoja no existe' } } }); } }, () => rebuildVistaBicis()));
    assert.ok(dicho.error.some(l => /\[vista rebuild\] la hoja no existe/.test(l)));
    dicho = await conConsola(() => conAxios({ post: async () => { throw falla('sin red'); } }, () => rebuildVistaBicis()));
    assert.ok(dicho.error.some(l => /\[vista rebuild\] sin red/.test(l)));
  }],

  ['calcularPrecios: sin codigo o sin catalogo da null; el codigo exacto (con _ o -, mayusculas o no) trae costo, recargo del proveedor y precios redondeados', async () => {
    cache._catalogo = [{ codigo_proveedor: 'BIN7.0-29C', costo: '100000', proveedor: 'Dal Santo', detalle_original: 'Raleigh 7.0 29' }];
    assert.strictEqual(calcularPrecios(''), null);
    assert.strictEqual(calcularPrecios(undefined), null);
    const p = calcularPrecios(' bin7.0_29c ');
    assert.deepStrictEqual(p, { costo: 105000, precio_max: 170000, precio_min: 140000, proveedor: 'Dal Santo', detalle: 'Raleigh 7.0 29', codigo_usado: 'BIN7.0-29C' });
    assert.strictEqual(calcularPrecios('NO-ESTA'), null);
  }],

  ['calcularPrecios: sin coincidencia exacta usa la variante mas parecida del mismo modelo (la normal antes que la especial "H", la mas corta primero), con o sin guion', async () => {
    const fila = (cod, extra) => ({ codigo_proveedor: cod, costo: '200000', proveedor: 'Stark', detalle_original: 'd ' + cod, ...extra });
    cache._catalogo = [fila('BIN7.0-29CH1'), fila('BIN7.0-29CXL'), fila('BIN7.0-29HX'), fila('BIN7.0-29C'), fila('OTRO-29C')];
    assert.strictEqual(calcularPrecios('BIN7.0-29').codigo_usado, 'BIN7.0-29C');            // dos normales (29C y 29CXL): la corta; las H quedan para despues
    cache._catalogo = [fila('BIN7.0-29HX'), fila('BIN7.0-29CH1')];
    assert.strictEqual(calcularPrecios('BIN7.0-29').codigo_usado, 'BIN7.0-29HX');           // las dos especiales: la mas corta
    cache._catalogo = [fila('BIN7.0-29CH1'), fila('BIN7.0-29CX')];
    assert.strictEqual(calcularPrecios('BIN7.0-29').codigo_usado, 'BIN7.0-29CX');           // una normal y una especial: la normal, aunque venga segunda
    cache._catalogo = [fila('BIN7.0-29CX'), fila('BIN7.0-29CH1')];
    assert.strictEqual(calcularPrecios('BIN7.0-29').codigo_usado, 'BIN7.0-29CX');           // y aunque venga primera
    cache._catalogo = [fila('BIN7.0-26C'), fila('BIN7.0-29C')];
    assert.strictEqual(calcularPrecios('BIN7.0').codigo_usado, 'BIN7.0-26C');               // sin guion: cualquiera del mismo modelo
    cache._catalogo = [fila('BIN7.0'), fila('BIN7.0-29C')];
    assert.strictEqual(calcularPrecios('BIN7.0').codigo_usado, 'BIN7.0');                   // pero si esta exacto, ese
  }],

  ['calcularPrecios: sin costo, con costo 0 o ilegible no inventa precio; el costo con coma decimal se lee', async () => {
    const fila = costo => [{ codigo_proveedor: 'ABC-1', costo, proveedor: 'Stark', detalle_original: 'd' }];
    for (const c of ['', '0', 'gratis']) { cache._catalogo = fila(c); assert.strictEqual(calcularPrecios('ABC-1'), null, `costo "${c}"`); }
    cache._catalogo = fila('1000,5');
    assert.strictEqual(calcularPrecios('ABC-1').costo, 1211);                                // 1000,5 mas 21 % de Stark = 1210,6
  }],

  ['calcularPrecios: el recargo sale del proveedor, aunque venga con un error de tipeo; uno desconocido o vacio no lleva recargo', async () => {
    const con = proveedor => { cache._catalogo = [{ codigo_proveedor: 'ABC-1', costo: '100000', proveedor, detalle_original: 'd' }]; return calcularPrecios('ABC-1').costo; };
    assert.strictEqual(con('Dal Santo'), 105000);
    assert.strictEqual(con('  ARIES  Comercial '), 121000);          // exacto, sin mirar mayusculas ni espacios
    assert.strictEqual(con('Aries Comerciall'), 121000);              // un error de tipeo
    assert.strictEqual(con('Stark SA'), 121000);                      // cada palabra del nombre del recargo esta en el del proveedor
    assert.strictEqual(con('Otro proveedor'), 100000);
    assert.strictEqual(con(''), 100000);
    cache._catalogo = [];
  }],

  ['uploadToDrive: sin tipo de archivo sube como imagen; si la foto sube pero no se puede dar el link publico, igual devuelve el link (y lo anota); sin link de Google arma uno', async () => {
    await sim.planilla({});
    sim.llamadas.length = 0;
    const url = await uploadToDrive('https://api.telegram.org/file/botX/f.jpg', 'producto_B1.jpg');
    assert.ok(String(sim.llamadas.find(l => /upload\/drive/.test(l.url)).body).includes('Content-Type: image/jpeg'));
    assert.strictEqual(url, 'https://drive.example.invalid/archivo');
    const post = axios.post;
    const dicho = await conConsola(() => conAxios({ post: async (u, ...r) => {
      if (/\/permissions$/.test(u)) throw falla('sin permiso para compartir');
      if (/upload\/drive/.test(u)) return { data: { id: 'ID9' } };                    // Google no mando webViewLink
      return post(u, ...r);
    } }, async () => { assert.strictEqual(await uploadToDrive('https://api.telegram.org/file/botX/f.jpg', 'producto_B2.jpg', 'image/png'), 'https://drive.google.com/file/d/ID9/view'); }));
    assert.ok(dicho.error.some(l => /subió pero no pude darle link público: sin permiso para compartir/.test(l)));
  }],

  ['uploadToDrive: el motivo del fallo es el de Google (message o error_description) o el del error; el permiso se reusa y se vuelve a pedir si vence', async () => {
    await sim.planilla({});
    const pedidos = () => sim.llamadas.filter(l => l.url.startsWith('https://oauth2.googleapis.com/token')).length;
    sim.llamadas.length = 0;
    await uploadToDrive('https://api.telegram.org/file/botX/f.jpg', 'producto_B3.jpg', 'image/jpeg');
    await uploadToDrive('https://api.telegram.org/file/botX/f.jpg', 'producto_B4.jpg', 'image/jpeg');
    assert.strictEqual(pedidos(), 0, 'el permiso de Drive ya estaba pedido: se reusa');
    const real = Date.now;
    Date.now = () => real() + 2 * 3600 * 1000;
    try { await uploadToDrive('https://api.telegram.org/file/botX/f.jpg', 'producto_B5.jpg', 'image/jpeg'); } finally { Date.now = real; }
    assert.strictEqual(pedidos(), 1, 'vencido: lo pide de nuevo');
    const base = axios.post;
    for (const [err, motivo] of [[falla('x', { data: { error: { message: 'cuota de Drive agotada' } } }), 'cuota de Drive agotada'],
      [falla('y', { data: { error_description: 'Token has been expired or revoked' } }), 'Token has been expired or revoked'], [falla('sin red'), 'sin red']]) {
      const dicho = await conConsola(() => conAxios({ post: async (u, ...r) => { if (/upload\/drive/.test(u)) throw err; return base(u, ...r); } }, () => uploadToDrive('https://api.telegram.org/file/botX/f.jpg', 'factura_x.jpg', 'image/jpeg')));
      assert.ok(dicho.error.some(l => l === '[drive upload] ' + motivo), dicho.error.join(' | '));
    }
  }],

  ['avisarFalloDrive: la foto y la factura avisan aparte (uno por dia de cada uno, con el dia de Argentina); el motivo sale sin < > &; si mandar el aviso tira un error, se anota y la subida sigue', async () => {
    await sim.planilla({});
    const RealDate = Date;
    /** Corre fn con el reloj clavado en ese momento (UTC). */
    const enElDia = async (iso, fn) => {
      const fijo = new RealDate(iso).getTime();
      global.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(fijo); } static now() { return fijo; } };
      try { return await fn(); } finally { global.Date = RealDate; }
    };
    const base = axios.post;
    const subir = (nombre, iso) => enElDia(iso, () => conAxios({ post: async (u, ...r) => { if (/upload\/drive/.test(u)) throw falla('motivo <x> & y'); return base(u, ...r); } },
      () => uploadToDrive('https://api.telegram.org/file/botX/f.jpg', nombre, 'image/jpeg')));
    // si el envio del aviso tira un error ANTES de salir (no por la red), se anota y la subida igual devuelve null
    const telegram = require('../lib/telegram'), tgSend = telegram.tgSend;
    telegram.tgSend = () => { throw new Error('tgSend roto'); };
    let r;
    const dicho = await conConsola(async () => { r = await subir('producto_Z.jpg', '2031-03-01T15:00:00Z'); });
    telegram.tgSend = tgSend;
    assert.strictEqual(r, null);
    assert.ok(dicho.error.some(l => /tampoco pude avisar: tgSend roto/.test(l)));
    // un dia nuevo: la foto avisa UNA vez; la factura, aparte, otra
    await conConsola(async () => {
      await subir('producto_1.jpg', '2031-03-02T15:00:00Z');
      await subir('producto_2.jpg', '2031-03-02T16:00:00Z');                // la misma foto el mismo dia: no avisa de nuevo
      await subir('factura_1.jpg', '2031-03-02T17:00:00Z');
      await subir('factura_2.jpg', '2031-03-02T18:00:00Z');
    });
    await sim.esperarRed();
    const avisos = sim.mensajesA(1).filter(m => /no se guardó en Drive/.test(m.text));
    assert.strictEqual(avisos.length, 2);
    assert.match(avisos[0].text, /La foto no se guardó en Drive/);
    assert.match(avisos[1].text, /La factura no se guardó en Drive/);
    assert.match(avisos[1].text, /Motivo: <code>motivo  x    y<\/code>/, 'el motivo sale sin los < > & que romperian el HTML');
    // las 23 h de Argentina del 02/03 son ya el 03/03 en UTC: sigue siendo el MISMO dia argentino
    await conConsola(() => subir('producto_3.jpg', '2031-03-03T01:30:00Z'));
    await sim.esperarRed();
    assert.strictEqual(sim.mensajesA(1).filter(m => /La foto no se guardó/.test(m.text)).length, 1);
  }],
]);

