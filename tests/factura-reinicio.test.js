'use strict';
// EL BOT SE REINICIA MIENTRAS LEE LAS FOTOS DE UNA FACTURA (22/12/2026): lo leido a medias vivia solo en la memoria y se perdia callado (la persona esperaba una vista previa que
// no iba a llegar). Ahora la sesion dice cuantas paginas se estan leyendo y, al arrancar, se le pide que las mande de nuevo (lib/factura-carga.js, lib/arranque.js).
const { sim, assert, axios, persona, como, conAxios, conConsola, sesion, sesionDe } = require('./ayudas');
const { processUpdate } = require('../lib/handlers');
const { tgSend } = require('../lib/telegram');
const { arrancar } = require('../lib/arranque');
const { recibirPagina } = require('../lib/factura-carga');

const casco = o => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 3, precio_unitario: '15000', rodado: '', ...o });
let ia = [], alPedir = () => {};
Object.defineProperty(sim.telegram, 'ocr', { get: () => { alPedir(); return JSON.stringify(ia.shift()); } });

let yo, n = 0;
const foto = (o = {}) => sim.mensaje(String(yo.telegram_id), { photo: [{ file_id: `f${++n}`, file_unique_id: `u${n}` }], ...o });
const album = cuantas => { const id = `album${++n}`; return Array.from({ length: cuantas }, () => foto({ media_group_id: id })); };
async function mandar(...updates) {
  let listo = false;
  const todos = Promise.all(updates.map(u => processUpdate(u))).finally(() => { listo = true; });
  while (!listo) { await sim.esperarRed(); await sim.correrDiferidos(); }
  await todos;
}
async function abrir(respuestas) {
  yo = persona('administrador');
  await sim.planilla({ USUARIOS: [yo], STOCK: [], COMPRAS: [] });
  [ia, alPedir] = [respuestas, () => {}];
  const j = como(yo);
  await j.toca('fact_prov_foto');
  return j;
}
const datos = () => JSON.parse(sesionDe(yo).datos);
/** El bot arranca con esas sesiones en la planilla: lo que le dijo a cada uno. */
async function reinicio(sesiones, usuarios = [yo]) {
  await sim.planilla({ USUARIOS: usuarios, STOCK: [], COMPRAS: [], SESIONES: sesiones, MOVIMIENTOS_PENDIENTES: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
  sim.telegram.enviados.length = 0;
  await conConsola(() => arrancar({ refreshCache: () => {}, processUpdate, tgSend }));
  return sim.telegram.enviados.map(m => m.text);
}

sim.correr([
  ['mientras lee, la sesion dice cuantas paginas; al terminar no queda nada (tampoco si no se leyo ninguna) y la marca de la carga no cambia', async () => {
    await abrir([[casco()], [], [], [casco({ modelo: 'Luz' })]]);
    const vistas = [];
    alPedir = () => vistas.push([datos().leyendo, datos().carga, datos().factura, sesionDe(yo).estado]);
    const { carga, factura } = datos();
    await mandar(...album(2));
    assert.deepStrictEqual(vistas, [[2, carga, factura, 'FACT_PROV_WAIT'], [2, carga, factura, 'FACT_PROV_WAIT']]);
    assert.ok(!('leyendo' in datos()), 'termino');
    const segunda = datos().carga;
    await mandar(foto());   // (esta no se lee: la carga sigue igual)
    assert.deepStrictEqual(vistas[2], [1, segunda, factura, 'FACT_PROV_UBIC']);
    assert.deepStrictEqual([datos().leyendo, datos().carga, datos().productos.length], [undefined, segunda, 1]);
    await mandar(foto());
    assert.deepStrictEqual([datos().leyendo, datos().productos.length], [undefined, 2]);
  }],

  ['ya cuenta mientras junta el album (Telegram las manda de a una): un reinicio ahi tambien avisa', async () => {
    await abrir([[casco()], [], []]);
    const { carga } = datos();
    let listo = false;
    const todas = Promise.all(album(3).map(u => processUpdate(u))).finally(() => { listo = true; });
    await sim.esperarRed();
    assert.deepStrictEqual([datos().leyendo, datos().carga, ia.length], [3, carga, 3], 'todavia no leyo ninguna');
    while (!listo) { await sim.esperarRed(); await sim.correrDiferidos(); }
    await todas;
    assert.deepStrictEqual([datos().leyendo, datos().productos.length], [undefined, 1]);
  }],

  ['los productos y la cuenta se guardan JUNTOS: nunca queda en la planilla lo leido con sus paginas todavia sin leer', async () => {
    await abrir([[casco()], [casco({ modelo: 'Luz' })]]);
    const vistas = [];
    const { put } = axios;
    const espia = (url, body, o) => {
      for (const v of (body.values || []).flat()) if (/"productos"/.test(v)) { const d = JSON.parse(v); vistas.push([d.productos.length, d.leyendo]); }
      return put(url, body, o);
    };
    await conAxios({ put: espia }, () => mandar(foto(), foto()));
    assert.deepStrictEqual(vistas, [[1, 1], [2, undefined]]);
  }],

  ['dos tandas a la vez: la que espera su turno tambien cuenta, y terminar la primera no la borra', async () => {
    await abrir(['Casco', 'Luz', 'Pata', 'Inflador', 'Bolso'].map(modelo => [casco({ modelo })]));
    const vistas = [];
    alPedir = () => vistas.push(datos().leyendo);
    await mandar(...album(2), ...album(3));
    assert.deepStrictEqual(vistas, [5, 5, 3, 3, 3]);
    assert.deepStrictEqual([datos().leyendo, datos().productos.length], [undefined, 5]);
  }],

  ['si al llegar la foto se estaba guardando (no se anoto) y despues la carga siguio abierta, la cuenta no queda en menos de cero', async () => {
    await abrir([[]]);
    const con = { factura: 'abc123', carga: 'c1c1c1' }, [u] = album(1);
    sesionDe(yo).datos = JSON.stringify({ ...con, op: { id: 'x' } });
    let listo = false;
    const lee = recibirPagina(String(yo.telegram_id), u.message, 'abc123', { decir: async () => {}, guardar: async () => {} }).finally(() => { listo = true; });
    await sim.esperarRed();
    assert.ok(!('leyendo' in datos()));
    sesionDe(yo).datos = JSON.stringify(con);
    while (!listo) { await sim.esperarRed(); await sim.correrDiferidos(); }
    await lee;
    assert.deepStrictEqual([ia.length, datos()], [0, con]);
  }],

  ['si la cancelo mientras leia, la sesion nueva no queda con nada anotado', async () => {
    const j = await abrir([[casco()]]);
    let otra;
    alPedir = () => { otra = j.toca('main_menu').then(() => j.toca('fact_prov_foto')); };
    await mandar(foto());
    await otra;
    assert.ok(!('leyendo' in datos()), sesionDe(yo).datos);
  }],

  ['al arrancar: le dice cuantas no llego a leer y que las mande de nuevo, una sola vez; la carga sigue abierta con lo que tenia', async () => {
    yo = persona('administrador');
    const con = { factura: 'abc123', carga: 'c1c1c1', productos: [casco()], leyendo: 2 };
    assert.deepStrictEqual(await reinicio([sesion(yo, 'FACT_PROV_UBIC', con)]),
      ['🔄 Me reinicié mientras leía 2 página(s) de tu factura y no las llegué a cargar: mandámelas de nuevo.\n\nLo que ya tenía la carga sigue igual (1 producto(s)).']);
    const { leyendo, ...resto } = con;
    assert.deepStrictEqual([sesionDe(yo).estado, datos()], ['FACT_PROV_UBIC', resto]);
    assert.deepStrictEqual(await reinicio([sesion(yo, 'FACT_PROV_UBIC', datos())]), [], 'no lo repite');
    assert.deepStrictEqual(await reinicio([sesion(yo, 'FACT_PROV_WAIT', { factura: 'abc123', leyendo: 1 })]),
      ['🔄 Me reinicié mientras leía 1 página(s) de tu factura y no las llegué a cargar: mandámelas de nuevo.']);
  }],

  ['al arrancar no molesta a quien no corresponde: sin paginas a medias, ya no esta en USUARIOS, o la sesion es de otra cosa', async () => {
    yo = persona('administrador');
    const otro = persona('operador'), afuera = persona('operador');
    assert.deepStrictEqual(await reinicio([sesion(yo, 'FACT_PROV_WAIT', { factura: 'abc123' }), sesion(otro, 'VENTA_DATOS', { leyendo: 1 }), sesion(afuera, 'FACT_PROV_WAIT', { leyendo: 1 })], [yo, otro]), []);
  }],

  ['si justo se estaba guardando, esa carga la retoma el arranque: no se toca ni se dice que "sigue igual"', async () => {
    yo = persona('administrador');
    const con = { factura: 'abc123', carga: 'c1c1c1', productos: [casco()], ubicacion: 'local', leyendo: 1, op: { id: 'x', boton: 'fprov_ok' } };
    const dichos = await reinicio([sesion(yo, 'FACT_PROV_CONF', con)]);
    assert.deepStrictEqual(dichos.filter(x => /mientras le/.test(x)), []);
  }],

  ['si el aviso no sale, queda anotado para el proximo arranque', async () => {
    yo = persona('administrador');
    const con = [sesion(yo, 'FACT_PROV_WAIT', { factura: 'abc123', leyendo: 1 })];
    await sim.planilla({ USUARIOS: [yo], STOCK: [], COMPRAS: [], SESIONES: con, MOVIMIENTOS_PENDIENTES: [], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
    await arrancar({ refreshCache: () => {}, processUpdate, tgSend: async () => false });
    assert.strictEqual(datos().leyendo, 1);
  }],
]);
