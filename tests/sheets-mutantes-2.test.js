'use strict';
// lib/sheets.js, SEGUNDA PARTE: leer la planilla al cache (como arma cada fila, que pasa si una hoja falla o se escribe mientras se lee), el
// autocorrector de estados, la primera fila libre, agregar filas y actualizar la fila de una clave (la REAL, aunque hayan ordenado a mano), y la cola de
// escrituras por hoja. Cada escenario graba los pedidos que el bot le hace a Google, los avisos de consola y el cache, y lo compara con su dorado
// (tests/fixtures/sheets-mutantes-2/); ver tests/ayudas-mutantes.js. Todo inventado. Correr desde bot-node:  node tests/sheets-mutantes-2.test.js
const { dorados, sim, axios, cache, conAxios, bici } = require('./ayudas-mutantes');
const S = require('../lib/sheets');

const cacheDe = (g, ...claves) => { for (const k of claves) g.nota(`cache.${k} = ${JSON.stringify(S.cache[k])}`); };
const get = axios.get;
const conLecturas = (cambia) => ({ get: async (u, o) => { const r = await cambia(u, o); return r === undefined ? get(u, o) : r; } });

dorados('sheets-mutantes-2', [
  ['loadSheet: pide la hoja entera con su permiso y su tope, y arma una fila por renglon (con su numero de fila real); faltantes en blanco, numeros como texto, renglones nulos', async (g) => {
    await g.planilla({});
    await g.registrando(async () => {
      for (const [titulo, valores] of [
        ['sin nada', undefined], ['solo el encabezado', [['a', 'b']]], ['un renglon', [['a', 'b'], ['x', 'y']]],
        ['mezclado', [['a', 'b', 'c'], ['x'], null, [0, false, null], ['', undefined, 5], []]],
      ]) {
        await conAxios(conLecturas(async (u) => (/\/values\/PRUEBA!/.test(u) ? { data: valores === undefined ? {} : { values: valores } } : undefined)), async () => {
          g.nota(`${titulo}: ${JSON.stringify(await S.loadSheet('PRUEBA'))}`);
        });
      }
    });
  }],

  ['recargar el cache: lee las 6 hojas (SESIONES solo la primera vez), guarda cada una en su lugar, y dice cuanto cargo', async (g) => {
    await g.planilla({
      USUARIOS: [{ telegram_id: 301, nombre: 'Juan Pablo', rol: 'administrador', activo: 'TRUE' }],
      SESIONES: [{ telegram_id: 301, estado: 'WAIT_SEARCH', datos: '{}', ts: 'hoy' }],
      STOCK: [bici({ numero_serie: 'B01' }), bici({ numero_serie: 'B02', stock_actual: 0, estado_unidad: 'vendido' })],
      MOVIMIENTOS_PENDIENTES: [{ id_movimiento: 'MOV-1', estado: 'pendiente' }],
      FACTURAS: [{ id_factura: 'FAC-1', nombre: 'Ana' }],
      CATALOGO_PROVEEDORES: [{ codigo_proveedor: 'X-1', costo: '100', proveedor: 'Dal Santo', detalle_original: 'Bici' }],
    });
    S.state.cacheReady = false; S.state.sesionesCargadas = false;
    S.cache.sesiones = []; S.cache.usuarios = []; S.cache.stock = []; S.cache.movimientos = []; S.cache.facturas = []; S.cache._catalogo = [];
    await g.consola(() => g.registrando(() => S.refreshCache()), { log: true });
    cacheDe(g, 'usuarios', 'sesiones', 'stock', 'movimientos', 'facturas', '_catalogo');
    g.nota(`state ${JSON.stringify(S.state)}`);
    g.nota('segunda recarga: SESIONES ya no se lee (manda el cache)');
    await g.consola(() => g.registrando(() => S.refreshCache()), { log: true });
    // dos recargas juntas: la segunda no hace nada
    g.nota('dos recargas a la vez: solo una lee');
    await g.registrando(async () => { await Promise.all([S.refreshCache(), S.refreshCache()]); });
  }],

  ['recargar el cache cuando una hoja falla (con o sin mensaje de error) o se escribe mientras se lee: no se pisa lo que ya estaba y se dice por que', async (g) => {
    const filaUsuario = { telegram_id: 301, nombre: 'Juan Pablo', rol: 'administrador', activo: 'TRUE' };
    await g.planilla({ USUARIOS: [filaUsuario], STOCK: [bici({ numero_serie: 'B01' })], SESIONES: [{ telegram_id: 301, estado: 'X', datos: '{}' }] });
    // una hoja falla con error
    sim.fallarLectura.add('USUARIOS');
    await g.consola(() => S.refreshCache(), { log: true });
    // una hoja falla sin mensaje (el motivo no es un Error) y el catalogo tambien
    S.state.cacheReady = false;
    await g.consola(() => conAxios(conLecturas(async (u) => { if (/USUARIOS!|CATALOGO_PROVEEDORES!/.test(u)) throw undefined; }), () => S.refreshCache()), { log: true });
    g.nota(`state ${JSON.stringify(S.state)}`);
    // SESIONES falla al arrancar: se vuelve a intentar en la recarga siguiente
    S.state.sesionesCargadas = false; S.cache.sesiones = [];
    sim.fallarLectura.add('SESIONES');
    await g.consola(() => S.refreshCache(), { log: true });
    g.nota(`sesionesCargadas ${S.state.sesionesCargadas}, sesiones ${S.cache.sesiones.length}`);
    await g.consola(() => S.refreshCache(), { log: true });
    g.nota(`sesionesCargadas ${S.state.sesionesCargadas}, sesiones ${S.cache.sesiones.length}`);
    // el catalogo que falla con Error
    S.cache._catalogo = ['viejo'];
    sim.fallarLectura.add('CATALOGO_PROVEEDORES');
    await g.consola(() => S.refreshCache(), { log: true });
    cacheDe(g, '_catalogo');
    // se escribe una hoja mientras se la lee: se deja el cache como esta (ya lo tiene) y no se corrigen estados (la hoja ya tuvo otra escritura antes)
    await S.appendRow('STOCK', bici({ numero_serie: 'B08' }));
    await sim.esperarRed();
    await S.refreshCache();
    S.cache.stock.find((p) => p.numero_serie === 'B01').stock_actual = '1';
    sim.demora.lectura = 40;
    await g.consola(async () => {
      const recarga = S.refreshCache();
      await new Promise((r) => setTimeout(r, 10));
      await S.appendRow('STOCK', bici({ numero_serie: 'B09', stock_actual: 0, estado_unidad: 'disponible' }));
      await recarga;
    }, { log: true });
    sim.demora.lectura = 5;
    await sim.esperarRed();
    cacheDe(g, 'stock');
  }],

  ['el autocorrector de estados: con stock queda "disponible", sin stock "vendido"; solo filas con producto; por numero de serie o, sin serie, por la fila', async (g) => {
    await g.planilla({ STOCK: [] });
    const fila = (o) => S.HEADERS.STOCK.map((h) => (o[h] === undefined ? '' : o[h]));
    sim.hojas.STOCK.length = 1;
    sim.hojas.STOCK.push(...[
      bici({ numero_serie: 'B01', stock_actual: 2, estado_unidad: 'vendido' }),        // con stock pero marcada vendida
      bici({ numero_serie: 'B02', stock_actual: 0, estado_unidad: 'disponible' }),     // sin stock pero disponible
      bici({ numero_serie: 'B03', stock_actual: 1, estado_unidad: 'Vendido' }),        // con mayusculas
      bici({ numero_serie: 'B04', stock_actual: 0, estado_unidad: 'VENDIDO' }),        // ya esta bien
      bici({ numero_serie: 'B05', stock_actual: 3, estado_unidad: 'disponible' }),     // ya esta bien
      bici({ numero_serie: 'B06', stock_actual: '', estado_unidad: '' }),              // vacio = 0 = vendido
      bici({ numero_serie: '', marca: 'Sin serie', stock_actual: 4, estado_unidad: 'vendido' }),   // sin serie: se corrige por su fila
      bici({ numero_serie: '', marca: 'Otra sin serie', stock_actual: 0, estado_unidad: '' }),
    ].map(fila), [], fila(bici({ numero_serie: '', marca: '', stock_actual: 0, estado_unidad: '' })));   // las vacias no se tocan
    S.state.cacheReady = false;
    await g.consola(() => g.registrando(async () => { await S.refreshCache(); await sim.esperarRed(); }), { log: true });
    g.hojas('STOCK');
    cacheDe(g, 'stock');
  }],

  ['la primera fila libre: una fila con SOLO casillas destildadas (FALSE, false, " false ") cuenta como libre; una con cualquier dato, no; si no hay hueco va al final', async (g) => {
    await g.planilla({});
    const hoy = (filas) => { sim.hojas.VENTAS_ACCESORIOS.length = 1; sim.hojas.VENTAS_ACCESORIOS.push(...filas); };
    await g.registrando(async () => {
      for (const [titulo, filas] of [
        ['hoja sin filas', []],
        ['una fila con datos', [['2026', 'Ana']]],
        ['hueco vacio en el medio', [['2026', 'Ana'], [], ['2027', 'Beto']]],
        ['hueco con casillas destildadas', [['2026', 'Ana'], ['', '', '', '', '', '', false], ['2027', 'Beto']]],
        ['hueco con FALSE en texto', [['2026', 'Ana'], ['FALSE', 'false', ' False '], ['2027', 'Beto']]],
        ['hueco con un 0 (es un dato)', [['2026', 'Ana'], [0], ['2027', 'Beto']]],
        ['hueco con un texto', [['2026', 'Ana'], ['', 'x'], ['2027', 'Beto']]],
        ['casilla tildada (true) no es vacia', [['2026', 'Ana'], [true]]],
      ]) {
        hoy(filas);
        await S.appendRow('VENTAS_ACCESORIOS', { fecha: 'nueva', nombre: titulo });
        await sim.esperarRed();
        g.nota(`${titulo}: ${JSON.stringify(sim.hojas.VENTAS_ACCESORIOS.map((f) => f.slice(0, 2)))}`);
      }
    });
  }],

  ['la primera fila libre con celdas nulas (como las manda Google a veces): una fila de puros nulos o vacios es libre; con un dato no', async (g) => {
    await g.planilla({});
    const get = axios.get;
    await g.registrando(async () => {
      for (const [titulo, filas] of [
        ['solo nulos', [['a'], [null, null, null], ['b']]],
        ['nulo y vacio', [['a'], [null, '', null], ['b']]],
        ['nulo y un dato', [['a'], [null, 'x', null], ['b']]],
        ['una fila nula entera', [['a'], null, ['b']]],
      ]) {
        await conAxios({ get: async (u, o) => (/HISTORIAL!A:/.test(u) ? { data: { values: [['encabezado'], ...filas] } } : get(u, o)) }, async () => {
          await S.appendRow('HISTORIAL', { id_movimiento: titulo });
          await sim.esperarRed();
        });
      }
    });
    g.nota(JSON.stringify(sim.llamadas.filter((l) => /HISTORIAL!A\d+:/.test(l.url)).map((l) => l.url.split('/values/')[1].split('?')[0])));
  }],

  ['agregar una fila: queda en el cache con su fila provisoria (la siguiente a la mayor) y despues con la REAL; las hojas sin cache no tocan nada; escribe solo las columnas de la hoja', async (g) => {
    await g.planilla({ STOCK: [bici({ numero_serie: 'B01' }), bici({ numero_serie: 'B02' }), bici({ numero_serie: 'B03' })], USUARIOS: [] });
    sim.hojas.STOCK[2] = [];                         // un hueco en la fila 3
    await g.consola(() => g.registrando(async () => {
      await S.appendRow('STOCK', bici({ numero_serie: 'B04' }));
      g.nota(`recien agregada, antes de escribir: fila ${S.cache.stock[S.cache.stock.length - 1]._rowNum}`);
      await sim.esperarRed();
      g.nota(`ya escrita: fila ${S.cache.stock[S.cache.stock.length - 1]._rowNum}`);
      await S.appendRow('HISTORIAL', { id_movimiento: 'MOV-1', estado: 'aprobado', tipo: 'entrada', cosa_que_no_es_columna: 'x' });
      await sim.esperarRed();
      await S.appendRow('USUARIOS', { telegram_id: 7, nombre: 'Nuevo', rol: 'operador', activo: 'TRUE', fecha_alta: 'hoy' });
      await sim.esperarRed();
    }));
    cacheDe(g, 'usuarios');
    g.hojas('STOCK', 'HISTORIAL', 'USUARIOS');
    // un cache que ya tiene filas con numero de fila alto
    S.cache.facturas = [{ id_factura: 'A', _rowNum: 40 }, { id_factura: 'B', _rowNum: 12 }];
    await S.appendRow('FACTURAS', { id_factura: 'C' });
    g.nota(`facturas: ${JSON.stringify(S.cache.facturas.map((f) => [f.id_factura, f._rowNum]))}`);
    await sim.esperarRed();
    // cache vacio: la primera fila es la 2
    S.cache.facturas = [];
    await S.appendRow('FACTURAS', { id_factura: 'D' });
    g.nota(`facturas: ${JSON.stringify(S.cache.facturas.map((f) => [f.id_factura, f._rowNum]))}`);
    await sim.esperarRed();
  }],

  ['actualizar la fila de una clave: manda SOLO las celdas que cambian (el resto null), en la fila REAL aunque hayan ordenado la planilla a mano; sin clave o sin fila no escribe nada', async (g) => {
    await g.planilla({ STOCK: [bici({ numero_serie: 'B01', ficha_tecnica: 'vieja' }), bici({ numero_serie: 'B02', marca: 'Giant' }), bici({ numero_serie: 'B03', marca: 'Trek' })], FACTURAS: [{ id_factura: ' F-1 ', nombre: 'Ana' }], MOVIMIENTOS_PENDIENTES: [{ id_movimiento: 'M1', estado: 'pendiente' }] });
    await g.consola(() => g.registrando(async () => {
      g.nota(`resultado ${await S.upsertRow('STOCK', { numero_serie: 'B02', ubicacion: 'galpon', stock_actual: '7', ficha_tecnica: undefined, no_es_columna: 'x' }, 'numero_serie')}`);
      await sim.esperarRed();
      g.nota('alguien ordeno la planilla: B03 paso a la fila 2 y B01 a la 4; el cache todavia tiene los numeros viejos');
      const fila = sim.hojas.STOCK;
      [fila[1], fila[3]] = [fila[3], fila[1]];
      g.nota(`resultado ${await S.upsertRow('STOCK', { numero_serie: 'B03', ubicacion: 'galpon' }, 'numero_serie')}`);
      await sim.esperarRed();
      g.nota('la fila cacheada coincide (filaCache > 1) y la clave tiene espacios');
      g.nota(`resultado ${await S.upsertRow('FACTURAS', { id_factura: 'F-1', factura_realizada: 'SI' }, 'id_factura')}`);
      await sim.esperarRed();
      g.nota('sin clave, con clave vacia o de solo espacios, o con una columna que la hoja no tiene');
      g.nota(`resultado ${await S.upsertRow('STOCK', { numero_serie: '' }, 'numero_serie')}`);
      g.nota(`resultado ${await S.upsertRow('STOCK', { numero_serie: '   ' }, 'numero_serie')}`);
      g.nota(`resultado ${await S.upsertRow('STOCK', { ubicacion: 'x' }, 'numero_serie')}`);
      g.nota(`resultado ${await S.upsertRow('STOCK', { numero_serie: 'B01' }, 'columna_que_no_existe')}`);
      g.nota(`resultado ${await S.upsertRow('HOJA_QUE_NO_EXISTE', { id: 'x' }, 'id')}`);
      g.nota('el encabezado de la hoja NUNCA se escribe: una clave igual al nombre de la columna no cae en la fila 1 (ni con la fila del cache en 1)');
      S.cache.stock.push({ numero_serie: 'numero_serie', _rowNum: 1 }, { numero_serie: 'numero_serie', _rowNum: 40 });
      g.nota(`resultado ${await S.upsertRow('STOCK', { numero_serie: 'numero_serie', ubicacion: 'x' }, 'numero_serie')}`);
      await sim.esperarRed();
      S.cache.stock.splice(-2);
      g.nota('una clave que no esta: no se crea una fila suelta (salvo en SESIONES)');
      g.nota(`resultado ${await S.upsertRow('STOCK', { numero_serie: 'NO-EXISTE', ubicacion: 'galpon' }, 'numero_serie')}`);
      g.nota('la fila ya no esta en la planilla aunque el cache la tenga');
      sim.hojas.MOVIMIENTOS_PENDIENTES.length = 1;
      g.nota(`resultado ${await S.upsertRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: 'M1', estado: 'aprobado' }, 'id_movimiento')}`);
      await sim.esperarRed();
    }));
    cacheDe(g, 'stock', 'facturas', 'movimientos');
    g.hojas('STOCK', 'FACTURAS', 'MOVIMIENTOS_PENDIENTES');
  }],

  ['SESIONES: la que tiene estado gana sobre las vacias; una sesion nueva se agrega; si la fila ya no esta en la planilla se vuelve a escribir', async (g) => {
    await g.planilla({ SESIONES: [{ telegram_id: 5, estado: '', datos: '{}', ts: 'a' }, { telegram_id: 5, estado: 'WAIT_SEARCH', datos: '{"k":1}', ts: 'b' }, { telegram_id: 6, estado: '', datos: '{}', ts: 'c' }] });
    await g.registrando(async () => {
      g.nota(`resultado ${await S.upsertRow('SESIONES', { telegram_id: 5, estado: 'MOV_INICIO', datos: '{}', ts: 'x' }, 'telegram_id')}`);
      await sim.esperarRed();
      g.nota(`resultado ${await S.upsertRow('SESIONES', { telegram_id: 6, estado: 'A', datos: '{}', ts: 'y' }, 'telegram_id')}`);
      await sim.esperarRed();
      g.nota('una sesion nueva (nadie con ese id)');
      g.nota(`resultado ${await S.upsertRow('SESIONES', { telegram_id: 9, estado: 'B', datos: '{}', ts: 'z' }, 'telegram_id')}`);
      await sim.esperarRed();
      g.nota('borraron la fila 3 a mano (telegram_id 6): se vuelve a escribir');
      sim.hojas.SESIONES[3] = [];
      g.nota(`resultado ${await S.upsertRow('SESIONES', { telegram_id: 6, estado: 'C', datos: '{}', ts: 'w' }, 'telegram_id')}`);
      await sim.esperarRed();
    });
    cacheDe(g, 'sesiones');
    g.hojas('SESIONES');
  }],

  ['la cola de escrituras: de a una por hoja y en orden; una escritura que falla no frena a las que siguen y deja su aviso; la recarga espera a las pendientes', async (g) => {
    await g.planilla({ STOCK: [bici({ numero_serie: 'B01' })] });
    const orden = [];
    const put = axios.put;
    await g.consola(async () => {
      await conAxios({ put: async (u, b, o) => { orden.push(String(b.values[0][3] || b.values[0][1] || b.values[0][0]).slice(0, 6)); if (b.values[0].includes('FALLA')) throw new Error('Google dijo que no'); return put(u, b, o); } }, async () => {
        sim.demora.escritura = 20;
        await S.appendRow('HISTORIAL', { id_movimiento: 'MOV-1' });
        await S.appendRow('HISTORIAL', { id_movimiento: 'FALLA' });
        await S.appendRow('HISTORIAL', { id_movimiento: 'MOV-3' });
        await S.upsertRow('STOCK', { numero_serie: 'B01', stock_actual: '4' }, 'numero_serie');
        await S.refreshCache();
        sim.demora.escritura = 5;
        await sim.esperarRed();
      });
    }, { log: true });
    g.nota(`orden de escritura ${JSON.stringify(orden)}`);
    g.hojas('HISTORIAL', 'STOCK');
    cacheDe(g, 'stock');
  }],
]);
