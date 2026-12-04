'use strict';
// lib/sesiones.js: LOS MUTANTES QUE SE ESCAPABAN (tema turbo-botnode-3, 04/12/2026; 85,8 % -> la meta es 95 %). Planilla y Telegram de mentira; todo inventado.
// Lo que se prueba, por conducta (la sesion que queda en el cache y en la planilla):
//  - filaDeSesion: sin ninguna con estado, la ULTIMA fila de ese usuario;
//  - guardarSesion sin opciones NO espera a Google (devuelve ya, aunque la escritura tarde) y no pisa una operacion abierta; esperando, si Google no la confirma el cache
//    vuelve a lo que estaba SOLO en las filas de ese usuario y SOLO si nadie la cambio mientras tanto (ni su estado ni sus datos);
//  - operacionPorId: solo las sesiones abiertas (con estado) y solo la de ese id;
//  - cambiarOperacion: con otro id (o sin operacion) devuelve false y no cambia nada;
//  - releerSesiones: pone en el cache las filas de ESOS usuarios y deja las de los demas como estaban (sin sumar las de la planilla).
// Vivos EQUIVALENTES (explicados): (1) datosDeSesion `|| '{}'` -> `|| ""`: JSON.parse("") tira y el catch devuelve {}, el mismo resultado; (2) releerSesiones
// `.catch(() => null)` -> `() => undefined`: las dos cosas son "falsas" para el `if (!filas)` que sigue.
// Correr desde bot-node:  node tests/correr.js turbo3-sesiones
const { sim, assert, axios, cache, persona, sesion, conAxios } = require('./ayudas');
const { filaDeSesion, datosDeSesion, opAbierta, guardarSesion, cambiarOperacion, operacionPorId, releerSesiones } = require('../lib/sesiones');

const SIM = { get: axios.get, put: axios.put };
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const consola = async fn => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
/** Cambia axios.put: `alEscribir(url)` corre justo cuando va a escribir SESIONES y dice que hacer: 'rechazar' (Google no contesta) o nada (sigue). */
const enPutDeSesiones = alEscribir => ({ put: async (u, b, o) => { if (!enHoja(u, 'SESIONES')) return SIM.put(u, b, o); const r = await alEscribir(); if (r === 'rechazar') throw rechazo(); return SIM.put(u, b, o); } });
const fila = u => cache.sesiones.find(s => String(s.telegram_id) === String(u.telegram_id));
const OP = { id: 'OP-1', que: 'la venta' };

sim.correr([
  ['filaDeSesion: la que tiene estado; si ninguna lo tiene, la ULTIMA de ese usuario; si no tiene, null', () => {
    const u = { telegram_id: 91 }, otro = { telegram_id: 92 };
    cache.sesiones = [{ ...sesion(u, '', { n: 1 }) }, { ...sesion(otro, 'X', { n: 5 }) }, { ...sesion(u, '', { n: 2 }) }, { ...sesion(u, '', { n: 3 }) }];
    assert.deepStrictEqual(JSON.parse(filaDeSesion(91).datos), { n: 3 }, 'ninguna con estado: la ultima suya');
    cache.sesiones.push(sesion(u, 'MENU', { n: 4 }));
    assert.deepStrictEqual(JSON.parse(filaDeSesion(91).datos), { n: 4 }, 'la que tiene estado, aunque no sea la ultima');
    cache.sesiones.push(sesion(u, '', { n: 6 }));
    assert.deepStrictEqual(JSON.parse(filaDeSesion(91).datos), { n: 4 });
    assert.strictEqual(filaDeSesion(93), null);
  }],

  ['datosDeSesion: {} si no hay fila, no hay datos, estan rotos o no son un objeto', () => {
    assert.deepStrictEqual(datosDeSesion(null), {});
    assert.deepStrictEqual(datosDeSesion({ datos: '' }), {});
    assert.deepStrictEqual(datosDeSesion({ datos: '{roto' }), {});
    assert.deepStrictEqual(datosDeSesion({ datos: '7' }), {});
    assert.deepStrictEqual(datosDeSesion({ datos: 'null' }), {});
    assert.deepStrictEqual(datosDeSesion({ datos: '{"a":1}' }), { a: 1 });
  }],

  ['guardarSesion SIN esperar: devuelve ya (aunque Google tarde) y, si la escritura falla despues, el cache sigue con lo nuevo (no hay a quien avisarle)', async () => {
    const u = persona('operador');
    await sim.planilla({ USUARIOS: [u], SESIONES: [sesion(u, 'MENU', { a: 1 })] });
    let soltar; const traba = new Promise(r => { soltar = r; });
    const r = await consola(() => conAxios(enPutDeSesiones(() => traba), async () => {
      const a = await Promise.race([guardarSesion(u.telegram_id, 'NUEVO', { b: 2 }), new Promise(ok => setTimeout(() => ok('esperando'), 150))]);
      soltar();
      return a;
    }));
    assert.strictEqual(r, true, 'no esperaba a Google');
    await sim.esperarRed();
    assert.deepStrictEqual([fila(u).estado, JSON.parse(fila(u).datos)], ['NUEVO', { b: 2 }]);
    // si la escritura en segundo plano falla, el cache no vuelve atras
    const falla = await consola(async () => { const x = await conAxios(enPutDeSesiones(async () => 'rechazar'), () => guardarSesion(u.telegram_id, 'OTRO', { c: 3 })); await sim.esperarRed(); return x; });
    assert.strictEqual(falla, true);
    assert.deepStrictEqual([fila(u).estado, JSON.parse(fila(u).datos)], ['OTRO', { c: 3 }]);
  }],

  ['guardarSesion sin opciones NO pisa una operacion abierta (false, lo deja en el registro y no cambia nada); la operacion misma si', async () => {
    const u = persona('operador');
    await sim.planilla({ USUARIOS: [u], SESIONES: [sesion(u, 'VRAP_CONF', { op: OP })] });
    let dicho = '';
    const e = console.error; console.error = (...a) => { dicho += a.join(' '); };
    let r;
    try { r = await guardarSesion(u.telegram_id, 'MENU', {}); } finally { console.error = e; }
    assert.strictEqual(r, false);
    assert.match(dicho, new RegExp(`\\[sesion\\] ${u.telegram_id} tiene una operacion abierta: no se pisa \\(se queria dejar "MENU"\\)`));
    assert.deepStrictEqual([fila(u).estado, opAbierta(u.telegram_id)], ['VRAP_CONF', OP]);
    assert.strictEqual(await guardarSesion(u.telegram_id, '', {}, { esperar: true, deLaOperacion: true }), true, 'la operacion misma la cierra');
    assert.deepStrictEqual([fila(u).estado, opAbierta(u.telegram_id)], ['', null]);
  }],

  ['guardarSesion esperando, si Google NO la confirma: el cache vuelve a lo de antes en las filas de ESE usuario y no toca las de otro', async () => {
    const a = persona('operador'), b = persona('operador');
    await sim.planilla({ USUARIOS: [a, b], SESIONES: [sesion(a, 'X', { a: 1 }), sesion(b, 'ZZ', { b: 1 })] });
    const antesA = { estado: fila(a).estado, datos: fila(a).datos };
    const r = await consola(() => conAxios(enPutDeSesiones(async () => 'rechazar'), () => guardarSesion(a.telegram_id, 'NUEVO', { n: 1 }, { esperar: true })));
    assert.strictEqual(r, false);
    assert.deepStrictEqual({ estado: fila(a).estado, datos: fila(a).datos }, antesA, 'vuelve a lo que dice la planilla');
    // (otro usuario, mientras tanto, queda con el mismo estado y los mismos datos que se queria guardar: su fila NO es de esta escritura y no se toca)
    const datos = { n: 2 };
    const r2 = await consola(() => conAxios(enPutDeSesiones(async () => { const f = fila(b); f.estado = 'NUEVO2'; f.datos = JSON.stringify(datos); return 'rechazar'; }), () => guardarSesion(a.telegram_id, 'NUEVO2', datos, { esperar: true })));
    assert.strictEqual(r2, false);
    assert.deepStrictEqual({ estado: fila(a).estado, datos: fila(a).datos }, antesA);
    assert.deepStrictEqual([fila(b).estado, JSON.parse(fila(b).datos)], ['NUEVO2', datos], 'la fila del otro no se revierte');
  }],

  ['guardarSesion esperando y sin confirmar: si OTRA escritura le cambio los datos o el estado mientras tanto, esa manda (no se revierte)', async () => {
    const u = persona('operador');
    await sim.planilla({ USUARIOS: [u], SESIONES: [sesion(u, 'X', { a: 1 })] });
    // le cambian los DATOS (el estado queda el que se queria guardar)
    await consola(() => conAxios(enPutDeSesiones(async () => { fila(u).datos = JSON.stringify({ otra: 'cosa' }); return 'rechazar'; }), () => guardarSesion(u.telegram_id, 'NUEVO', { n: 1 }, { esperar: true })));
    assert.deepStrictEqual([fila(u).estado, JSON.parse(fila(u).datos)], ['NUEVO', { otra: 'cosa' }], 'los datos de la otra escritura quedan');
    // le cambian el ESTADO (los datos quedan los que se queria guardar)
    await consola(() => conAxios(enPutDeSesiones(async () => { fila(u).estado = 'DE_OTRA'; return 'rechazar'; }), () => guardarSesion(u.telegram_id, 'NUEVO', { n: 1 }, { esperar: true })));
    assert.deepStrictEqual([fila(u).estado, JSON.parse(fila(u).datos)], ['DE_OTRA', { n: 1 }], 'el estado de la otra escritura queda');
  }],

  ['operacionPorId: la operacion abierta (sesion con estado) con ESE id y su usuario; otro id, o una sesion cerrada, no', () => {
    const u1 = { telegram_id: 71 }, u2 = { telegram_id: 72 }, u3 = { telegram_id: 73 };
    cache.sesiones = [sesion(u3, '', { op: { id: 'OP-C' } }), sesion(u1, 'VRAP_CONF', { op: { id: 'OP-A' } }), sesion(u2, 'VRAP_CONF', { op: { id: 'OP-B' } })];
    assert.deepStrictEqual(operacionPorId('OP-B'), { uid: 72, op: { id: 'OP-B' } }, 'la segunda, no la primera');
    assert.deepStrictEqual(operacionPorId('OP-A'), { uid: 71, op: { id: 'OP-A' } });
    assert.strictEqual(operacionPorId('OP-C'), null, 'la de una sesion cerrada ya no esta');
    assert.strictEqual(operacionPorId('OP-Z'), null);
  }],

  ['cambiarOperacion: con otro id, o sin operacion, devuelve false y no cambia nada; con el suyo la cambia', async () => {
    const u = persona('operador'), v = persona('operador');
    await sim.planilla({ USUARIOS: [u, v], SESIONES: [sesion(u, 'VRAP_CONF', { op: OP, x: 1 })] });
    let llamado = 0;
    const antes = fila(u).datos;
    assert.strictEqual(await cambiarOperacion(u.telegram_id, 'OP-OTRA', op => { llamado++; return { ...op, que: 'cambiada' }; }), false);
    assert.strictEqual(await cambiarOperacion(v.telegram_id, 'OP-1', op => { llamado++; return op; }), false, 'sin sesion ni operacion');
    assert.deepStrictEqual([llamado, fila(u).datos], [0, antes]);
    assert.strictEqual(await cambiarOperacion(u.telegram_id, 'OP-1', op => ({ ...op, que: 'cambiada' })), true);
    assert.deepStrictEqual([opAbierta(u.telegram_id).que, JSON.parse(fila(u).datos).x], ['cambiada', 1]);
  }],

  ['releerSesiones: pone en el cache las filas de ESOS usuarios (las de la planilla) y deja las de los demas como estaban, sin sumar las de la planilla; si no se puede leer, false y nada cambia', async () => {
    const a = persona('operador'), b = persona('operador');
    await sim.planilla({ USUARIOS: [a, b], SESIONES: [sesion(a, 'DE_LA_PLANILLA', { a: 1 }), sesion(b, 'NUEVA_DE_B', { b: 2 })] });
    // el cache: A con algo viejo y B con algo propio (distinto de la planilla)
    fila(a).estado = 'VIEJA_DE_A'; fila(b).estado = 'PROPIA_DE_B';
    assert.strictEqual(await releerSesiones([String(a.telegram_id)]), true);
    const por = u => cache.sesiones.filter(s => String(s.telegram_id) === String(u.telegram_id)).map(s => s.estado);
    assert.deepStrictEqual([por(a), por(b)], [['DE_LA_PLANILLA'], ['PROPIA_DE_B']]);
    assert.strictEqual(cache.sesiones.length, 2);
    const copia = JSON.stringify(cache.sesiones);
    const r = await consola(() => conAxios({ get: (u, o) => (enHoja(u, 'SESIONES') ? Promise.reject(rechazo()) : SIM.get(u, o)) }, () => releerSesiones([String(a.telegram_id)])));
    assert.strictEqual(r, false);
    assert.strictEqual(JSON.stringify(cache.sesiones), copia);
  }],
]);
