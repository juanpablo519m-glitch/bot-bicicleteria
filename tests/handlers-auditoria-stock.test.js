'use strict';
// LA AUDITORIA DEL STOCK DEL BOT VIEJO (24/11/2026): lo que encontro el auditor, una prueba por cosa (cada una FALLABA antes del arreglo; los guiones que la
// mostraron estan en el scratchpad del encargo, audit-bici/a1..a3b). Planilla y Telegram de mentira (tests/simulador.js); todo inventado, ninguna clave.
//   1. un traslado (los dos caminos) deja su renglon en HISTORIAL (sigue siendo directo, sin aprobacion: eso lo decide el);
//   2. "Registrar venta" del menu baja el stock igual que la venta desde la ficha (una sola version: bajarUnaUnidad); si no hay UN producto que coincida, no adivina y avisa;
//   3. aprobar: en dos fases guardadas en la planilla (ronda 3: "aprobando" con el stock de antes, el STOCK, "aprobado"); si una escritura falla NO dice "Stock actualizado",
//      avisa que quedo, y revisarlo nunca suma dos veces;
//   4. una salida de mas no se recorta a 0 (se avisa y no se aprueba); una cantidad que no es entero positivo ("-3", "tres", "2.7") tampoco;
//   5. calcularPrecios nunca da 0 ni negativo de un costo positivo (decision del 09/04) y un costo negativo no se cotiza; vrap_ok no registra un precio_max negativo;
//   6. un producto nuevo rechazado no deja su fila en STOCK; una bici (o cuadro) es de a UNA unidad: ni "3" en una fila ni sumarle a una existente.
// (Partida el 02/12/2026 en cinco suites -handlers-auditoria-stock*.test.js- porque sola tardaba 30 s y con la PC cargada pasaba el tope de 60 s del corredor; ninguna prueba se perdio.
// Esta tiene las partes 1 y 2; las otras: -aprobar (3), -cantidades (4 y 5), -rechazo (6) y -sheets (las piezas de lib/sheets.js).)
// Correr desde bot-node:  node tests/correr.js handlers-auditoria-stock
const { sim, assert, axios, cache, persona, bici, acc, cuadro, mov, sesion, porSerie, stockDe, como, todo, elDe, conAxios, conConsola } = require('./ayudas');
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
  // ── 1. TRASLADOS ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['1. un TRASLADO (Transferir Producto) deja su renglon en HISTORIAL: quien, cuando y de donde a donde; la ubicacion cambia igual, sin aprobacion', async () => {
    pasaUnMinuto();
    const op = persona('operador'), o = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    await o.toca('transf2', 't2_or_local', 't2_cat_acc');
    await o.dice('casco');
    await o.toca('t2_ok');
    assert.strictEqual(porSerie().A01.ubicacion, 'galpon');
    assert.deepStrictEqual(movs(), [], 'no pasa por la lista de pendientes: el traslado sigue siendo directo');
    const h = historial();
    assert.deepStrictEqual(h.map(x => [x.tipo, x.estado, x.id_producto, String(x.cantidad), x.referencia_doc, String(x.telegram_id_operador), x.nombre_operador, x.motivo_rechazo]),
      [['transferencia', 'realizado', 'A01', '5', 'local → galpon', String(op.telegram_id), op.nombre, '']]);
    assert.match(h[0].id_movimiento, /^TRF-\d+$/);
    assert.ok(h[0].fecha_creacion && h[0].fecha_creacion === h[0].fecha_aprobacion, 'la fecha de cuando se hizo');
    assert.match(h[0].notas_aprobador, /sin aprobación|no lleva aprobación/i);
  }],

  ['1b. el TRASLADO por el flujo de Movimiento (mov_transf) tambien deja su renglon (de donde sale es la ubicacion que tenia, o "sin ubicación")', async () => {
    pasaUnMinuto();
    const op = persona('operador'), o = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', ubicacion: 'galpon' }), acc({ numero_serie: 'A02', modelo: 'Luz', ubicacion: '' })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    await o.toca('movimiento', 'mov_exist', 'mov_transf');
    await o.dice('casco');
    await o.toca('transf_local', 'transf_ok');
    assert.strictEqual(porSerie().A01.ubicacion, 'local');
    await o.toca('movimiento', 'mov_exist', 'mov_transf');
    await o.dice('luz');
    await o.toca('transf_galpon', 'transf_ok');
    assert.deepStrictEqual(historial().map(x => [x.tipo, x.id_producto, x.referencia_doc]), [['transferencia', 'A01', 'galpon → local'], ['transferencia', 'A02', 'sin ubicación → galpon']]);
  }],

  ['1c. un traslado que no se pudo hacer (el producto ya no esta en STOCK) no deja ningun renglon', async () => {
    pasaUnMinuto();
    const op = persona('operador'), o = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01' })], HISTORIAL: [], SESIONES: [sesion(op, 'TRANSF2_CONF', { origen: 'local', destino: 'galpon', numero_serie: 'FANTASMA', marca: 'X', modelo: 'Y' })] });
    await conConsola(() => o.toca('t2_ok'));
    assert.deepStrictEqual(historial(), []);
  }],

  // ── 2. "REGISTRAR VENTA" DEL MENU ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  ['2. "Registrar venta" del menu BAJA el stock igual que la venta desde la ficha: la bici queda vendida y no se puede vender de nuevo; el accesorio resta una', async () => {
    pasaUnMinuto();
    const op = persona('operador'), o = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01' }), acc({ numero_serie: 'A01', stock_actual: 5 }), acc({ numero_serie: 'A02', marca: 'Giant', modelo: 'Luz', stock_actual: 3 })], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
    await o.toca('venta_rapida', 'vr_bici');
    await o.dice('Juan, Raleigh Mojave 2.0, 300000, Efectivo');
    await o.toca('vr_ok');
    assert.strictEqual(stockDe('B01'), 0, 'la bici se vendio: el stock bajo');
    assert.strictEqual(porSerie().B01.estado_unidad, 'vendido');
    assert.match(o.texto(), /Venta registrada/);
    assert.match(o.texto(), /Stock: Raleigh Mojave 2\.0 \(B01\) queda en 0\./);
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 1);
    // la misma bici ya no se puede vender otra vez por la ficha (era el agujero: seguia "disponible")
    await o.toca('vrap_B01');
    assert.match(o.texto(), /Sin stock/);
    // un accesorio, por la serie que escribe en la descripcion
    await o.toca('venta_rapida', 'vr_acc');
    await o.dice('Ana, Giant Luz, 8000, Efectivo');
    await o.toca('vr_ok');
    assert.strictEqual(stockDe('A02'), 2);
    assert.strictEqual(stockDe('A01'), 5, 'solo el que nombro');
    assert.match(o.texto(), /Giant Luz \(A02\) queda en 2\./);
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 1);
    await sim.correrDiferidos();   // (la vista de bicis se rearma 2 s despues de una venta que toco el stock)
  }],

  ['2b. la venta del menu NO adivina: sin producto que coincida, o con DOS que coinciden, queda registrada y avisa que no toco el stock; una ya vendida no se registra', async () => {
    pasaUnMinuto();
    const op = persona('operador'), o = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [
      acc({ numero_serie: 'A01', stock_actual: 5 }), acc({ numero_serie: 'A02', stock_actual: 3 }),        // dos "Bell Casco Sport"
      acc({ numero_serie: 'A03', marca: 'Trek', modelo: 'Luz', stock_actual: 2 }), acc({ numero_serie: 'A04', marca: '', modelo: 'Timbre', stock_actual: 2 }),
      acc({ numero_serie: 'A05', marca: 'Trek', modelo: '', stock_actual: 2 }), acc({ numero_serie: '', marca: 'Giant', modelo: 'Bomba', stock_actual: 2 }),
      acc({ numero_serie: 'A06', marca: 'Cube', modelo: 'Bidon', stock_actual: 0, estado_unidad: 'vendido' }),
      bici({ numero_serie: 'B01', marca: 'Cube', modelo: 'Bidon' })], VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [] });
    const vende = async (tipo, texto, cual = /Es otra: registrala sin bajar el stock/) => { pasaUnMinuto(); await o.toca('venta_rapida', tipo); await o.dice(texto); if (/¿Cuál se lleva\?/.test(o.texto())) await o.toca(elDe(o, cual)); await o.toca('vr_ok'); return o.texto(); };
    for (const desc of ['Bell Casco Sport', 'Casco inexistente', 'Trek', 'Timbre', 'Giant Bomba']) {
      const t = await vende('vr_acc', `Ana, ${desc}, 1000, Efectivo`);
      assert.match(t, /No bajé el stock: no encontré UN solo producto a la venta/, desc);
    }
    // (22/12/2026: "Cube Bidon", sin stock, quedaba registrada: una segunda venta de lo mismo)
    pasaUnMinuto(); await o.toca('venta_rapida', 'vr_acc'); await o.dice('Ana, Cube Bidon, 1000, Efectivo');
    assert.match(o.texto(), /^❌ Sin stock: <b>Cube Bidon<\/b> \(A06\)/);
    assert.ok(!o.botones().includes('vr_ok'));
    assert.deepStrictEqual(['A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'B01'].map(stockDe), [5, 3, 2, 2, 2, 0, 1], 'ningun stock se movio');
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 5, 'las ventas quedaron registradas igual');
    // una serie de otro tipo: la bici B01 no se vende como accesorio, ni un accesorio como bicicleta
    const t = await vende('vr_bici', 'Ana, Bell Casco Sport, 1000, Efectivo');
    assert.match(t, /No bajé el stock/);
    assert.strictEqual(stockDe('B01'), 1);
    // por la serie sola (una palabra de la descripcion igual a la serie)
    const u = await vende('vr_acc', 'Ana, el A03 que estaba en vidriera, 1000, Efectivo', /A03/);
    assert.match(u, /\(A03\) queda en 1\./);
    assert.strictEqual(stockDe('A03'), 1);
  }],

]);
