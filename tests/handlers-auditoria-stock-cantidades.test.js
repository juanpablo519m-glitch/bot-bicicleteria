'use strict';
// LA AUDITORIA DEL STOCK DEL BOT VIEJO (24/11/2026), partes 4 y 5 (salidas de mas, cantidades que no son enteros y precios). Es una parte de tests/handlers-auditoria-stock.test.js (partida el 02/12/2026: sola tardaba 30 s y pasaba el tope
// de 60 s del corredor con la PC cargada); lo que prueba y por que esta explicado alla. Planilla y Telegram de mentira (tests/simulador.js); todo inventado, ninguna clave.
// Correr desde bot-node:  node tests/correr.js handlers-auditoria-stock-cantidades
const { sim, assert, axios, cache, persona, bici, acc, cuadro, mov, sesion, porSerie, stockDe, como, todo, conAxios, conConsola } = require('./ayudas');
const S = require('../lib/sheets');
const { processUpdate } = require('../lib/handlers');

const movs = () => sim.filas('MOVIMIENTOS_PENDIENTES');
const historial = () => sim.filas('HISTORIAL');
// Cada prueba usa gente nueva y un reloj que adelanta un minuto: el bot frena a quien manda mas de 30 mensajes por minuto
const realNow = Date.now;
let adelanto = 0;
Date.now = () => realNow() + adelanto;
const pasaUnMinuto = () => { adelanto += 61000; };
const rechazo = (code = 'ECONNABORTED') => Object.assign(new Error('simulado: Google no contesto'), { code });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
/** Un PUT que falla para esas hojas (Google no contesto); el resto va al simulador. */
const fallanEscrituras = (...hojas) => { const original = axios.put; return { put: (url, body, opts) => (hojas.some(h => enHoja(url, h)) ? Promise.reject(rechazo()) : original(url, body, opts)) }; };


sim.correr([
  // ── 4. SALIDAS DE MAS Y CANTIDADES QUE NO SON ENTEROS ─────────────────────────────────────────────────────────────────────────────────────
  ['4a. una SALIDA de mas que el stock no se recorta a 0 en silencio: se avisa, no se aprueba y no queda nada en HISTORIAL; la salida justa si', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A04', stock_actual: 2 }), acc({ numero_serie: 'A05', modelo: 'Luz', stock_actual: 2 })], MOVIMIENTOS_PENDIENTES: [
      mov({ id_movimiento: 'MOV-4', numero_serie: 'A04', id_producto: 'A04', tipo: 'salida', cantidad: 10 }), mov({ id_movimiento: 'MOV-5', numero_serie: 'A05', id_producto: 'A05', tipo: 'salida', cantidad: 2 })], HISTORIAL: [] });
    await a.toca('apr_MOV-4');
    assert.match(a.texto(), /El movimiento <b>MOV-4<\/b> saca 10 de <b>A04<\/b> pero en stock hay 2\. No lo aprobé ni toqué el stock/);
    assert.strictEqual(stockDe('A04'), 2);
    assert.strictEqual(movs()[0].estado, 'pendiente');
    assert.deepStrictEqual(historial(), []);
    await a.toca('apr_MOV-5');
    assert.strictEqual(stockDe('A05'), 0);
    assert.strictEqual(porSerie().A05.estado_unidad, 'vendido');
  }],

  ['4b. una cantidad escrita a mano que no es un entero mayor a 0 ("-3", "tres", "2.7", "0", vacia) no se aprueba ni se redondea: se avisa y no se toca nada; "3" como numero si', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    const malas = ['-3', 'tres', '2.7', '0', '', '1e3', ' 3 x'];
    await sim.planilla({ USUARIOS: [adm], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [
      ...malas.map((c, i) => mov({ id_movimiento: `MOV-${i + 1}`, numero_serie: 'A01', id_producto: 'A01', cantidad: c })),
      mov({ id_movimiento: 'MOV-9', numero_serie: 'A01', id_producto: 'A01', cantidad: 3 })], HISTORIAL: [] });
    for (let i = 1; i <= malas.length; i++) {
      await a.toca(`apr_MOV-${i}`);
      assert.match(a.texto(), /tiene que ser un número entero mayor a 0\. No lo aprobé ni toqué el stock/, malas[i - 1]);
    }
    assert.match(todo(a), /es "<code>tres<\/code>"/);
    assert.strictEqual(stockDe('A01'), 5);
    assert.deepStrictEqual(movs().slice(0, malas.length).map(m => m.estado), malas.map(() => 'pendiente'));
    assert.deepStrictEqual(historial(), []);
    await a.toca('apr_MOV-9');
    assert.strictEqual(stockDe('A01'), 8);
  }],

  // ── 5. PRECIOS ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['5a. calcularPrecios: un costo POSITIVO chico nunca da precio 0 ni costo 0 (decision del 09/04); un costo negativo, cero o ilegible no se cotiza', async () => {
    await sim.planilla({ USUARIOS: [persona('administrador')] });
    const con = (costo, proveedor = 'Nadie') => { S.cache._catalogo = [{ codigo_proveedor: 'K-1', costo, proveedor, detalle_original: 'x' }]; return S.calcularPrecios('K-1'); };
    // 1.000 con 1,60 y 1,35: antes redondeaba a 5000 y daba 0 (el producto se cargaba "gratis")
    assert.deepStrictEqual([con('1000').costo, con('1000').precio_max, con('1000').precio_min], [1000, 1600, 1350]);
    // un costo que redondea a 0 pesos queda en 1: positivo siempre
    assert.deepStrictEqual([con('0,3').costo, con('0,3').precio_max, con('0,3').precio_min], [1, 1, 1]);
    // los grandes siguen redondeando a 5000 como siempre
    assert.deepStrictEqual([con('528743').precio_max, con('528743').precio_min], [845000, 715000]);
    // con recargo del proveedor tambien
    assert.deepStrictEqual([con('1000', 'Stark').costo, con('1000', 'Stark').precio_max], [1210, 1936]);
    for (const malo of ['-50000', '-1', '0', '0,0', 'abc']) assert.strictEqual(con(malo), null, `costo "${malo}"`);
  }],

  ['5b. alta de un producto con codigo de proveedor de costo chico: precio maximo y minimo quedan en el STOCK (no en 0); un costo negativo del catalogo se ignora y vale el precio escrito', async () => {
    pasaUnMinuto();
    const adm = persona('administrador'), a = como(adm);
    await sim.planilla({ USUARIOS: [adm], STOCK: [], MOVIMIENTOS_PENDIENTES: [] });
    cache._catalogo = [{ codigo_proveedor: 'VALV-1', costo: '1000', proveedor: 'Nadie', detalle_original: 'Valvula' }, { codigo_proveedor: 'NEG-1', costo: '-50000', proveedor: 'Nadie', detalle_original: 'Raro' }];
    await a.toca('movimiento', 'mov_nuevo');
    await a.dice('accesorio, Bell, Valvula, 0, 1, , , Negro, A77, 1, Compra, VALV-1');
    await a.toca('movnew_ok');
    await a.toca('movimiento', 'mov_nuevo');
    await a.dice('accesorio, Bell, Raro, 12000, 1, , , Negro, A78, 1, Compra, NEG-1');
    await a.toca('movnew_ok');
    const f = porSerie();
    assert.deepStrictEqual([f.A77.precio_costo, f.A77.precio_max, f.A77.precio_min].map(String), ['1000', '1600', '1350']);
    assert.deepStrictEqual([f.A78.precio_costo, f.A78.precio_max, f.A78.precio_min].map(String), ['0', '10000', '10000'], 'sin cotizacion: vale el precio escrito (redondeado a 5000)');
  }],

  ['5c. "Venta rapida" desde la ficha con un precio_max NEGATIVO o 0 cargado a mano en STOCK: se registra la venta SIN precio (vacio), nunca un precio negativo', async () => {
    pasaUnMinuto();
    const op = persona('operador'), o = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 3, precio_max: -5000 }), acc({ numero_serie: 'A02', modelo: 'Luz', stock_actual: 3, precio_max: 0 }), acc({ numero_serie: 'A03', modelo: 'Timbre', stock_actual: 3, precio_max: 9000 })], VENTAS_ACCESORIOS: [] });
    for (const s of ['A01', 'A02', 'A03']) { await o.toca(`vrap_${s}`); await o.dice('Cliente, Efectivo'); await o.toca(`vrap_ok_${s}`); }
    assert.deepStrictEqual(sim.filas('VENTAS_ACCESORIOS').map(v => String(v.precio)), ['', '', '9000']);
    assert.match(todo(o), /sin precio/);
    assert.deepStrictEqual(['A01', 'A02', 'A03'].map(stockDe), [2, 2, 2]);
    // y si la sesion ya traia el negativo (abierta antes), tampoco se registra
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 3 })], VENTAS_ACCESORIOS: [], SESIONES: [sesion(op, 'VRAP_CONF', { numero_serie: 'A01', descripcion: 'Bell Casco', precio: -4000, nombre: 'X', forma_pago: 'Efectivo' })] });
    await o.toca('vrap_ok_A01');
    assert.deepStrictEqual(sim.filas('VENTAS_ACCESORIOS').map(v => String(v.precio)), ['']);
  }],

]);
