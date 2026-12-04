'use strict';
// lib/alta-unica.js: LOS MUTANTES QUE SE ESCAPABAN (tema turbo-botnode-3, 04/12/2026; 85,2 % -> la meta es 95 %). Planilla y Telegram de mentira; todo inventado.
// Lo que se prueba:
//  - cada "es esta fila?" (movimiento, factura, producto, usuario, renglon de venta) con celdas con espacios de mas (la planilla las trae asi), con otro id y con la
//    otra mitad de la condicion (el producto: la serie sola no alcanza, tiene que ser tambien la hora);
//  - la fila que se relee de la planilla entra al cache de SU hoja (stock, movimientos, facturas, usuarios) y no se duplica si ya estaba;
//  - cuando no se confirma la escritura pero la fila esta: devuelve esa fila (r 'ok'); sin opciones, dos filas iguales NO son ambiguas (porDatos es opcional);
//  - un reintento con la planilla ilegible no escribe a ciegas ('dudoso': la planilla queda como estaba).
// Vivos EQUIVALENTES: ninguno.
// Correr desde bot-node:  node tests/correr.js turbo3-alta-unica
const { sim, assert, axios, cache, persona, acc, mov, factura, conAxios } = require('./ayudas');
const { altaUnica, esEsteMovimiento, esEstaFactura, esEsteProducto, esEsteUsuario, esEstaVenta } = require('../lib/alta-unica');

const TS = '15-06-2026 12:00:00';
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const SIM = { get: axios.get, put: axios.put, post: axios.post };
/** Google no confirma ninguna ESCRITURA a la planilla (las lecturas andan). */
const sinEscribir = () => ({ put: (u, b, o) => (u.includes('sheets.googleapis.com') ? Promise.reject(rechazo()) : SIM.put(u, b, o)), post: (u, b, o) => (u.includes('sheets.googleapis.com') ? Promise.reject(rechazo()) : SIM.post(u, b, o)) });
/** Google no deja leer esa hoja LA PRIMERA VEZ (despues anda: si el bot escribiera a ciegas, la escritura saldria bien). */
const sinLeer = hoja => { let cayo = false; return { get: (u, o) => (enHoja(u, hoja) && !cayo && (cayo = true) ? Promise.reject(rechazo()) : SIM.get(u, o)) }; };
const consola = async fn => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };

sim.correr([
  ['esEsteMovimiento: por su id, con espacios de mas en la celda; otro id no es', () => {
    assert.strictEqual(esEsteMovimiento('MOV-1')({ id_movimiento: '  MOV-1 ' }), true);
    assert.strictEqual(esEsteMovimiento('MOV-1')({ id_movimiento: 'MOV-2' }), false);
  }],

  ['esEstaFactura: por su id, con espacios de mas en la celda; otro id no es', () => {
    assert.strictEqual(esEstaFactura('FAC-1')({ id_factura: ' FAC-1  ' }), true);
    assert.strictEqual(esEstaFactura('FAC-1')({ id_factura: 'FAC-2' }), false);
  }],

  ['esEsteProducto: la serie (sin mayusculas ni espacios, de los dos lados) Y la hora del alta; una sola de las dos no alcanza', () => {
    const es = esEsteProducto('B01', TS);
    assert.strictEqual(es({ numero_serie: ' b01 ', fecha_ingreso: TS }), true, 'espacios y mayusculas en la celda');
    assert.strictEqual(esEsteProducto(' b01 ', TS)({ numero_serie: 'B01', fecha_ingreso: TS }), true, 'espacios y mayusculas en lo que se busca');
    assert.strictEqual(es({ numero_serie: 'B02', fecha_ingreso: TS }), false, 'otra serie a la misma hora');
    assert.strictEqual(es({ numero_serie: 'B01', fecha_ingreso: '15-06-2026 12:00:01' }), false, 'la misma serie a otra hora');
  }],

  ['esEsteUsuario: por su telegram_id, con espacios de mas en la celda o en el id; otro no es', () => {
    assert.strictEqual(esEsteUsuario(55)({ telegram_id: ' 55 ' }), true);
    assert.strictEqual(esEsteUsuario(' 55 ')({ telegram_id: 55 }), true);
    assert.strictEqual(esEsteUsuario(55)({ telegram_id: 56 }), false);
  }],

  ['esEstaVenta con la columna id_operacion: solo por el id (con espacios de mas), aunque lo demas no calce; con otro id, no', () => {
    const es = esEstaVenta('OP-1', TS, 'Ana', 'Cliente', 'Casco');
    assert.strictEqual(es({ id_operacion: ' OP-1 ' }), true, 'su id, sin mirar el resto de la fila');
    assert.strictEqual(es({ id_operacion: 'OP-2', fecha: TS, operador: 'Ana', nombre: 'Cliente', descripcion: 'Casco' }), false, 'el id de otra, aunque los datos calcen');
  }],

  ['esEstaVenta sin id (la pestana sin la columna, o con el id vacio): la hora, el operador, el cliente y la descripcion (igual, o con su marca al final), con espacios de mas', () => {
    const es = esEstaVenta('OP-1', TS, 'Ana', 'Cliente', ' Casco ');
    const fila = o => ({ fecha: TS, operador: 'Ana', nombre: 'Cliente', descripcion: 'Casco', ...o });
    assert.strictEqual(es(fila({})), true);
    assert.strictEqual(es(fila({ operador: ' Ana ', nombre: ' Cliente ' })), true, 'espacios en el operador y el cliente');
    assert.strictEqual(es(fila({ descripcion: '  Casco  ' })), true, 'espacios en la descripcion de la fila');
    assert.strictEqual(es(fila({ descripcion: 'Casco (a verificar)' })), true, 'con su marca al final');
    assert.strictEqual(es(fila({ descripcion: 'Casco Sport' })), false, 'otra descripcion que empieza igual');
    assert.strictEqual(es(fila({ id_operacion: '' })), true, 'con la columna pero el id vacio: tambien por los datos');
    assert.strictEqual(es(fila({ operador: 'Beto' })), false);
    assert.strictEqual(es(fila({ nombre: 'Otro' })), false);
    assert.strictEqual(es(fila({ fecha: '15-06-2026 12:00:01' })), false);
    assert.strictEqual(esEstaVenta('OP-1', TS, ' Ana ', 'Cliente', 'Casco')(fila({})), true, 'espacios en el operador que se busca');
    assert.strictEqual(esEstaVenta('OP-1', TS, 'Ana', ' Cliente ', 'Casco')(fila({})), true, 'espacios en el cliente que se busca');
  }],

  ['la fila que no se confirmo pero SI esta en la planilla: se devuelve esa (r "ok") y entra al cache de SU hoja (stock, movimientos, facturas y usuarios), una sola vez', async () => {
    const u = persona('operador');
    const casos = [
      ['STOCK', 'stock', acc({ numero_serie: 'A77', fecha_ingreso: TS }), esEsteProducto('A77', TS)],
      ['MOVIMIENTOS_PENDIENTES', 'movimientos', mov({ id_movimiento: 'MOV-77' }), esEsteMovimiento('MOV-77')],
      ['FACTURAS', 'facturas', factura({ id_factura: 'FAC-77' }), esEstaFactura('FAC-77')],
      ['USUARIOS', 'usuarios', u, esEsteUsuario(u.telegram_id)],
    ];
    for (const [hoja, clave, fila, esEsta] of casos) {
      await sim.planilla({ [hoja]: [fila] });
      cache[clave] = [];   // (el cache todavia no la tiene: la respuesta se perdio)
      const r = await consola(() => conAxios(sinEscribir(), () => altaUnica(hoja, fila, esEsta, false)));
      assert.strictEqual(r.r, 'ok', `${hoja}: estaba en la planilla`);
      assert.ok(esEsta(r.fila) && r.fila !== fila, `${hoja}: devuelve la fila que se leyo de la planilla`);
      assert.strictEqual(cache[clave].filter(esEsta).length, 1, `${hoja}: entro al cache de ${clave}`);
      // (el reintento, con la fila ya en el cache: no la agrega otra vez)
      const otra = await altaUnica(hoja, fila, esEsta, true);
      assert.strictEqual(otra.r, 'ya-estaba');
      assert.strictEqual(cache[clave].filter(esEsta).length, 1, `${hoja}: no se duplico en el cache`);
    }
  }],

  ['sin opciones, dos filas iguales en la planilla NO son ambiguas (porDatos se pide): se devuelve la primera; pidiendolo, "ambiguo" y no se escribe nada', async () => {
    const venta = { fecha: TS, nombre: 'Cliente', descripcion: 'Casco', precio: 15000, forma_pago: 'Efectivo', operador: 'Ana', factura_realizada: '' };
    await sim.planilla({ VENTAS_ACCESORIOS: [venta, { ...venta }] });
    const esEsta = f => f.nombre === 'Cliente';
    const antes = sim.filas('VENTAS_ACCESORIOS').length;
    const r = await altaUnica('VENTAS_ACCESORIOS', venta, esEsta, true);
    assert.strictEqual(r.r, 'ya-estaba');
    assert.strictEqual(r.fila.nombre, 'Cliente');
    const dudosa = await altaUnica('VENTAS_ACCESORIOS', venta, esEsta, true, { porDatos: true });
    assert.deepStrictEqual(dudosa, { r: 'ambiguo' });
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, antes, 'no se escribio ninguna fila mas');
  }],

  ['un reintento con la planilla ILEGIBLE no escribe a ciegas: "dudoso" y la planilla queda como estaba', async () => {
    const f = factura({ id_factura: 'FAC-88' });
    await sim.planilla({ FACTURAS: [] });
    const r = await consola(() => conAxios(sinLeer('FACTURAS'), () => altaUnica('FACTURAS', f, esEstaFactura('FAC-88'), true)));
    assert.deepStrictEqual(r, { r: 'dudoso' });
    assert.strictEqual(sim.filas('FACTURAS').length, 0, 'no se escribio nada');
    assert.strictEqual(cache.facturas.length, 0);
  }],
]);
