'use strict';
// lib/sheets.js, TERCERA PARTE: ordenar STOCK (marca con mas productos primero, cuadros al final, modelo y precio de mayor a menor, filas cortas, largas
// o vacias), la hoja VISTA_BICIS entera (los pedidos de armarla con sus colores y sus combinaciones, y los datos que muestra) y el precio que sale del
// catalogo del proveedor. Cada escenario graba los pedidos que el bot le hace a Google y lo compara con su dorado (tests/fixtures/sheets-mutantes-3/);
// ver tests/ayudas-mutantes.js. Todo inventado. Correr desde bot-node:  node tests/sheets-mutantes-3.test.js
const { dorados, sim, axios, conAxios, bici, acc, cuadro } = require('./ayudas-mutantes');
const S = require('../lib/sheets');

const fila = (o) => S.HEADERS.STOCK.map((h) => (o[h] === undefined ? '' : o[h]));
const stockDe = (...xs) => xs.map((x, i) => ({ _rowNum: i + 2, ...x }));

dorados('sheets-mutantes-3', [
  ['ordenar STOCK: cuadros al final, la marca con mas productos primero, despues marca, modelo de la Z a la A y precio de mayor a menor; las filas se rellenan o se cortan al ancho; las vacias del medio se descartan', async (g) => {
    await g.planilla({ STOCK: [] });
    sim.hojas.STOCK.length = 1;
    sim.hojas.STOCK.push(
      fila(acc({ numero_serie: 'N1', marca: '', modelo: 'Sin marca uno', precio_max: 100 })),
      fila(acc({ numero_serie: 'N2', marca: '', modelo: 'Sin marca dos', precio_max: 200 })),
      fila(bici({ numero_serie: 'T1', marca: 'Trek', modelo: 'Marlin', precio_max: 400000 })),
      fila(bici({ numero_serie: 'G1', marca: 'Giant', modelo: 'Talon', precio_max: 500000 })),
      fila(cuadro({ numero_serie: 'C1', marca: 'Giant', modelo: 'Cuadro', precio_max: 100000 })),
      [],
      fila(bici({ numero_serie: 'R1', marca: 'Raleigh', modelo: 'Mojave', precio_max: 300000 })),
      fila(bici({ numero_serie: 'G2', marca: 'giant', modelo: 'Talon', precio_max: 520000 })),
      fila(bici({ numero_serie: 'G3', marca: 'Giant', modelo: 'Atlas', precio_max: 450000 })),
      ['', null, ''],
      fila(bici({ numero_serie: 'R2', marca: 'Raleigh', modelo: 'Scout', precio_max: 250000 })),
      fila(bici({ numero_serie: 'G4', marca: 'Giant', modelo: 'Talon', precio_max: 0 })),
      fila(bici({ numero_serie: 'G5', marca: 'Giant', modelo: 'Talon', precio_max: 'abc' })),
      fila(bici({ numero_serie: 'Z1', marca: 'Zeta', modelo: '', precio_max: '' })),
      fila(bici({ numero_serie: 'Z2', marca: 'Zeta', modelo: 'Atlas', precio_max: 10 })),
      fila(bici({ numero_serie: 'Z3', marca: 'Zeta', modelo: '', precio_max: 20 })),
      fila(bici({ numero_serie: 'P1', marca: 'Precio', modelo: 'Igual', precio_max: 100 })),
      fila(bici({ numero_serie: 'P2', marca: 'Precio', modelo: 'Igual', precio_max: '' })),
      fila(bici({ numero_serie: 'P3', marca: 'Precio', modelo: 'Igual', precio_max: 300 })),
      fila(bici({ numero_serie: 'P4', marca: 'Precio', modelo: 'Igual', precio_max: 'abc' })),
      fila(bici({ numero_serie: 'P5', marca: 'Precio', modelo: 'Igual', precio_max: 200 })),
      ['bicicleta', 'Corta', 'Fila'],
      [...fila(bici({ numero_serie: 'L1', marca: 'Larga', modelo: 'Fila' })), 'sobra', 'otra sobra'],
      fila(acc({ numero_serie: 'A1', marca: '', modelo: 'Sin marca', precio_max: 15000 })),
      fila(acc({ numero_serie: 'A2', marca: 'Bell', modelo: 'Casco', tipo: '', precio_max: 15000 })),
    );
    await g.consola(() => g.registrando(async () => { await S.sortStock(); await sim.esperarRed(); }), { log: true });
    g.hojas('STOCK');
  }],

  ['ordenar STOCK con lo que Google manda crudo: una fila con SOLO nulos o vacios se descarta, con un dato queda; las cortas se rellenan con vacios y las largas se cortan al ancho', async (g) => {
    await g.planilla({ STOCK: [] });
    const ancho = S.HEADERS.STOCK.length;
    const get = axios.get;
    const crudo = [
      ['bicicleta', 'Beta', 'B', 'S1'],
      [null, null, null],
      ['', '', ''],
      [null, 'x'],
      ['', null, 0],
      ['bicicleta', 'Alfa', 'A', 'S2', ...new Array(ancho - 4).fill('y'), 'sobra', 'otra sobra'],
      null,
    ];
    await g.consola(() => g.registrando(() => conAxios({ get: async (u, o) => (/STOCK!A2:/.test(u) ? { data: { values: crudo } } : get(u, o)) }, async () => { await S.sortStock(); await sim.esperarRed(); })), { log: true });
  }],

  ['la cola de STOCK es una sola: una actualizacion y un ordenado pedidos juntos no se cruzan (primero termina uno, despues empieza el otro)', async (g) => {
    await g.planilla({ STOCK: [bici({ numero_serie: 'B01', marca: 'Raleigh' }), bici({ numero_serie: 'B02', marca: 'Giant' })] });
    sim.demora.escritura = 30;
    await g.consola(() => g.registrando(async () => {
      await S.upsertRow('STOCK', { numero_serie: 'B01', ubicacion: 'galpon' }, 'numero_serie');
      const orden = S.sortStock();
      await orden;
      await sim.esperarRed();
    }), { log: true });
    sim.demora.escritura = 5;
  }],

  ['ordenar STOCK sin ninguna fila con datos: no escribe nada, ni recarga ni rearma la vista; si Google falla lo dice (con el motivo de Google o el del error)', async (g) => {
    await g.planilla({ STOCK: [] });
    sim.hojas.STOCK.length = 1;
    sim.hojas.STOCK.push([], ['', null]);
    await g.consola(() => g.registrando(async () => { await S.sortStock(); await sim.esperarRed(); }), { log: true });
    g.nota('Google falla al leer, con su mensaje');
    const getReal = axios.get;
    await g.consola(() => conAxios({ get: async (u, o) => { if (/STOCK!A2/.test(u)) throw Object.assign(new Error('Request failed'), { response: { data: { error: { message: 'cuota agotada' } } } }); return getReal(u, o); } }, () => S.sortStock()), { log: true });
    g.nota('Google falla con un error sin cuerpo y con un cuerpo sin "error"');
    for (const e of [Object.assign(new Error('Sin cuerpo'), { response: { status: 500 } }), Object.assign(new Error('Cuerpo vacio'), { response: { data: {} } })]) {
      await g.consola(() => conAxios({ get: async (u) => { if (/STOCK!A2/.test(u)) throw e; return { data: {} }; } }, () => S.sortStock()), { log: true });
    }
  }],

  ['la hoja VISTA_BICIS: los datos que muestra (bicis por marca, cuadros por talle, sin vendidas ni incompletas) y cada pedido a Google con sus colores, sus combinaciones y su orden', async (g) => {
    await g.planilla({});
    S.cache.stock = stockDe(
      bici({ numero_serie: 'B13', marca: '  RALEIGH ', modelo: 'Scout', rodado: 29, talle: 'M', ubicacion: 'local', stock_actual: 1, precio_costo: 90000, precio_max: 250000 }),
      bici({ numero_serie: 'B14', marca: 'Raleigh', modelo: ' Mojave ', rodado: 26, talle: 17, stock_actual: 1 }),
      bici({ numero_serie: 'B15', marca: 'Raleigh', modelo: 'Mojave', rodado: 29, talle: 17, stock_actual: 1 }),
      bici({ numero_serie: 'B01', marca: 'Raleigh', modelo: 'Scout', rodado: 26, talle: 'S', ubicacion: 'local', stock_actual: 1, estado_unidad: 'disponible', precio_costo: 100000, precio_max: 1234567 }),
      bici({ numero_serie: 'B02', marca: ' raleigh ', modelo: ' Mojave ', rodado: 29, talle: 17, ubicacion: 'galpon', stock_actual: 2, estado_unidad: 'disponible', precio_costo: '85000', precio_max: 300000 }),
      bici({ numero_serie: 'B03', marca: 'Raleigh', modelo: 'Mojave', rodado: 26, talle: 15, stock_actual: 1, precio_costo: 0, precio_max: '-5' }),
      bici({ numero_serie: 'B04', marca: 'Raleigh', modelo: 'mojave', rodado: 29, talle: 19, stock_actual: 1, precio_costo: 'abc', precio_max: 999 }),
      bici({ numero_serie: 'B05', marca: 'Giant', modelo: 'Talon', rodado: '', talle: '', ubicacion: 'local', stock_actual: 1, precio_costo: 500, precio_max: 1000000 }),
      bici({ numero_serie: 'B06', marca: 'Trek', modelo: 'Marlin', rodado: 29, talle: 'M', stock_actual: 1 }),
      bici({ numero_serie: 'B07', marca: 'Trek', modelo: 'Loki', rodado: 27.5, talle: 'L', stock_actual: 1 }),
      bici({ numero_serie: 'B08', marca: 'Trek', modelo: 'Loki', rodado: 29, talle: 'L', stock_actual: 0, estado_unidad: 'vendido' }),
      bici({ numero_serie: 'B09', marca: '', modelo: 'Sin marca', stock_actual: 1 }),
      bici({ numero_serie: 'B10', marca: 'Sin modelo', modelo: '   ', stock_actual: 1 }),
      bici({ numero_serie: 'B11', marca: 'Cube', modelo: 'Aim', rodado: 29, talle: 'M', stock_actual: 1, estado_unidad: 'Vendido' }),
      bici({ numero_serie: 'B12', marca: 'Cube', modelo: 'Reaction', rodado: 29, talle: 'M', stock_actual: 1, estado_unidad: '' }),
      cuadro({ numero_serie: 'C01', marca: 'Raleigh', talle: 'M', rodado: 29 }),
      cuadro({ numero_serie: 'C02', marca: 'Giant', talle: 'XL', rodado: '' }),
      cuadro({ numero_serie: 'C03', marca: 'Giant', talle: 'XXL' }),
      cuadro({ numero_serie: 'C04', marca: 'Trek', talle: 'L' }),
      cuadro({ numero_serie: 'C05', marca: 'Trek', talle: 'S' }),
      cuadro({ numero_serie: 'C06', marca: 'Cube', talle: 'XS' }),
      cuadro({ numero_serie: 'C07', marca: 'Cube', talle: ' xl ' }),
      cuadro({ numero_serie: 'C08', marca: 'Bianchi', talle: '19' }),
      cuadro({ numero_serie: 'C09', marca: 'Aaa', talle: '17.5' }),
      cuadro({ numero_serie: 'C10', marca: 'Zzz', talle: 'enorme' }),
      cuadro({ numero_serie: 'C11', marca: 'Zzz', talle: '' }),
      cuadro({ numero_serie: 'C12', marca: '', talle: 'S' }),
      cuadro({ numero_serie: 'C14', marca: 'Aaa', talle: 'S' }),
      cuadro({ numero_serie: 'C15', talle: 'S', marca: undefined }),
      cuadro({ numero_serie: 'C13', marca: 'Vendido', talle: 'XL', estado_unidad: 'vendido' }),
      acc({ numero_serie: 'A01' }),
    );
    await g.consola(() => g.registrando(() => S.rebuildVistaBicis()), { log: true });
    g.hojas('VISTA_BICIS');
  }],

  ['la hoja VISTA_BICIS sin ninguna bici a la venta no hace nada (ni pide permiso); si Google falla lo dice, con el motivo de Google o el del error; la hoja VISTA_BICIS tiene que existir', async (g) => {
    await g.planilla({});
    S.cache.stock = stockDe(bici({ numero_serie: 'B01', estado_unidad: 'vendido', stock_actual: 0 }), cuadro({ numero_serie: 'C01' }), acc({ numero_serie: 'A01' }));
    await g.registrando(() => S.rebuildVistaBicis());
    S.cache.stock = stockDe(bici({ numero_serie: 'B01' }));
    for (const [titulo, error] of [
      ['con el motivo de Google', Object.assign(new Error('Request failed'), { response: { data: { error: { message: 'cuota agotada' } } } })],
      ['un error sin cuerpo', Object.assign(new Error('Sin cuerpo'), { response: { status: 500 } })],
      ['un cuerpo sin error', Object.assign(new Error('Cuerpo vacio'), { response: { data: {} } })],
      ['un error de red', new Error('socket hang up')],
    ]) {
      g.nota(titulo);
      await g.consola(() => conAxios({ get: async (u) => { if (/fields=sheets/.test(u)) throw error; return { data: {} }; } }, () => S.rebuildVistaBicis()));
    }
    g.nota('la hoja VISTA_BICIS no existe en la planilla');
    delete sim.hojas.VISTA_BICIS;
    await g.consola(() => S.rebuildVistaBicis());
  }],

  ['el precio sale del catalogo del proveedor: codigo exacto (sin mayusculas ni guiones bajos), el parecido mas corto que no sea especial, el recargo del proveedor (tambien escrito con errores) y el redondeo a 5000', async (g) => {
    await g.planilla({});
    S.cache._catalogo = [
      { codigo_proveedor: 'BIN7.0-29C', costo: '100000', proveedor: 'Dal Santo', detalle_original: 'Bici 7.0 R29 C' },
      { codigo_proveedor: 'BIN7.0-29CH', costo: '110000', proveedor: 'Dal Santo', detalle_original: 'Bici 7.0 R29 C Hidraulica' },
      { codigo_proveedor: 'BIN7.0-29CXL', costo: '105000', proveedor: 'Dal Santo', detalle_original: 'Bici 7.0 R29 C XL' },
      { codigo_proveedor: 'BIN8.0-29', costo: '200000,5', proveedor: 'Stark', detalle_original: 'Bici 8.0' },
      { codigo_proveedor: 'BIN8.0-29-H1', costo: '210000', proveedor: 'Stark', detalle_original: 'Bici 8.0 H1' },
      { codigo_proveedor: 'BIN8.0-29-LARGO', costo: '205000', proveedor: 'Stark', detalle_original: 'Bici 8.0 larga' },
      { codigo_proveedor: 'AB-100', costo: '50000', proveedor: 'Aries Comercial SA', detalle_original: 'Cosa AB' },
      { codigo_proveedor: 'AB-100-X', costo: '55000', proveedor: 'Aries Comercial SA', detalle_original: 'Cosa AB X' },
      { codigo_proveedor: 'AB', costo: '10000', proveedor: 'Aries Comercial', detalle_original: 'AB solo' },
      { codigo_proveedor: 'CD-200', costo: '60000', proveedor: 'Dal-Santho', detalle_original: 'Cosa CD' },
      { codigo_proveedor: 'EF-300', costo: '70000', proveedor: 'Starq', detalle_original: 'Cosa EF' },
      { codigo_proveedor: 'GH-400', costo: '80000', proveedor: 'Otro Proveedor', detalle_original: 'Cosa GH' },
      { codigo_proveedor: 'IJ-500', costo: '90000', proveedor: '', detalle_original: 'Sin proveedor' },
      { codigo_proveedor: 'KL-600', costo: '0', proveedor: 'Stark', detalle_original: 'Costo cero' },
      { codigo_proveedor: 'MN-700', costo: '', proveedor: 'Stark', detalle_original: 'Sin costo' },
      { codigo_proveedor: 'OP-800', costo: 'abc', proveedor: 'Stark', detalle_original: 'Costo ilegible' },
      { codigo_proveedor: 'QR-900-A', costo: '12345', proveedor: 'Dal Santo', detalle_original: 'QR A' },
      { codigo_proveedor: 'QR-900-B', costo: '23456', proveedor: 'Dal Santo', detalle_original: 'QR B' },
      { codigo_proveedor: 'st_1', costo: '1000', proveedor: 'DAL SANTO', detalle_original: 'Con guion bajo' },
      { codigo_proveedor: 'ZZ-H1', costo: '1000', proveedor: 'Stark', detalle_original: 'especial corto' },
      { codigo_proveedor: 'ZZ-LARGO1', costo: '1000', proveedor: 'Stark', detalle_original: 'normal largo' },
      { codigo_proveedor: 'HQ-HX', costo: '2000', proveedor: 'Stark', detalle_original: 'hq especial' },
      { codigo_proveedor: 'HQ-2ZZZZZ', costo: '2000', proveedor: 'Stark', detalle_original: 'hq normal' },
      { codigo_proveedor: 'YY-AH', costo: '3000', proveedor: 'Stark', detalle_original: 'termina en h' },
      { codigo_proveedor: 'YY-AAAA', costo: '3000', proveedor: 'Stark', detalle_original: 'normal' },
      { codigo_proveedor: 'XX-H1.5', costo: '4000', proveedor: 'Stark', detalle_original: 'h con punto' },
      { codigo_proveedor: 'XX-QQQQQ', costo: '4000', proveedor: 'Stark', detalle_original: 'normal xx' },
      { codigo_proveedor: 'WW-H12', costo: '5000', proveedor: 'Stark', detalle_original: 'h12 especial' },
      { codigo_proveedor: 'WW-QQQQQQQQ', costo: '5000', proveedor: 'Stark', detalle_original: 'normal ww' },
      { codigo_proveedor: 'PP-1', costo: '10000', proveedor: 'Aries Industrial', detalle_original: 'una palabra igual' },
      { codigo_proveedor: 'PP-2', costo: '10000', proveedor: 'Santo', detalle_original: 'otra palabra igual' },
      { codigo_proveedor: 'PP-3', costo: '10000', proveedor: 'Dal Fanto', detalle_original: 'casi' },
      { codigo_proveedor: '', costo: '777', proveedor: 'Stark', detalle_original: 'sin codigo' },
    ];
    for (const cod of ['BIN7.0-29C', 'bin7.0-29c', '  BIN7.0-29C  ', 'BIN7.0-29', 'BIN7.0', 'bin8.0-29', 'BIN8.0', 'BIN8.0-29-H', 'AB-100', 'AB', 'AB-1', 'ab-100-x', 'CD-200', 'EF-300', 'GH-400', 'IJ-500', 'KL-600', 'MN-700', 'OP-800', 'QR-900', 'QR-900-', 'ST-1', 'st_1', 'NO-ESTA', 'XX', 'QR', 'ZZ', 'HQ-', 'YY', 'XX-H', 'WW', 'PP-1', 'PP-2', 'PP-3', '', null, undefined]) {
      g.nota(`${JSON.stringify(cod)} -> ${JSON.stringify(S.calcularPrecios(cod))}`);
    }
    S.cache._catalogo = [];
    g.nota(`catalogo vacio -> ${JSON.stringify(S.calcularPrecios('BIN7.0-29C'))}`);
  }],
]);
