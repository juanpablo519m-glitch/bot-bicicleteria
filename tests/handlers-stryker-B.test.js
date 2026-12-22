'use strict';
// El bot de la bicicleteria, TANDA STRYKER B (23/11/2026): lo que se escapaba de lib/handlers.js y SI tiene prueba (el resto, sus equivalentes, abajo), y la prueba de
// cada cosa REDUNDANTE que se sacó del codigo (que no cambie lo que se contesta ni lo que se escribe en la planilla). REGLA DE LA CASA: el stock solo cambia cuando un
// admin APRUEBA. Telegram y la planilla de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/handlers-stryker-B.test.js
//
// EQUIVALENTES que quedan vivos en lib/handlers.js (medidos el 23/11/2026 con los vivos de la medicion del 18/11 pasados al codigo de hoy; sin prueba posible; por que):
//  - los `|| ''` que Stryker cambia por "Stryker was here!" cuando el valor solo se compara contra una lista o contra otro texto (10:115, 11:42, 11:83, 12:45, 48:72, 50:35, 70:24,
//    72:65, 108:36, 108:52, 108:83, 317:24, 323:78, 809:31, 810 x3, 1065:34, 1201:31, 201:36): el texto nuevo no es "vendido", ni un estado, ni un tipo, ni una serie: el resultado es el mismo.
//  - 27:57 (`q.data || ''`) y 192:79 / 194:77 (`text = ''`): un boton sin datos, o un texto que ya no se lee porque el boton atiende solo, da lo mismo con cualquier texto.
//  - toLowerCase -> toUpperCase en 62:18, 108:42, 108:73, 137:22, 137:53, 889:12, 889:44: se comparan los dos lados con la misma funcion (o la funcion de adentro, fuzzy y findProd, ya baja a minuscula).
//  - 62:40 `/\s+/` -> `/\s/`: el filtro de "mas de 2 letras" saca los pedazos vacios que sobran.
//  - maximumFractionDigits en 339 x3: el costo y los precios de calcularPrecios ya son enteros (los redondea round5000); los de 78, 79, 1083 y 1084 se SACARON (round5000 da un entero).
//  - 599:9 y 1001:9 (`dniIdx >= 2` -> `> 2`): con el DNI justo en el tercer lugar la rama del DNI y la posicional dan los mismos campos, y el lugar del precio es el mismo.
//  - 183:92 (el contentType 'audio/ogg'): form-data lo saca solo del nombre "voice.ogg"; 738:73 ('[]' contra ''): ninguno de los dos tiene productos.
//    (725:22, `fileInfo?.result`, YA TIENE prueba: abajo, con el getFile que no contesta.)
//  - 305:86 (`.replace(',','.')` -> `.replace('','.')`) y 306:23 x2 (`precioEscrito > 0` -> `>= 0` / `true`): el texto del producto nuevo se separa por comas, asi que el precio NUNCA
//    trae una coma; con 0 el redondeo da 0 igual que el precio escrito, y uno negativo se rechaza mas abajo (314) antes de guardarse.
//  - 1050:39 y 1189:39 (startsWith('venta_ok_') con ''): el slice de una serie vacia da lo mismo que null.
const { sim, assert, cache, persona, bici, acc, mov, sesion, sesionDe, datosDe, como, todo, botonMonto } = require('./ayudas');

const stockDe = (serie) => sim.filas('STOCK').find((f) => f.numero_serie === serie);
const admin = () => persona('administrador');
const equipo = (...mas) => [...mas];

sim.correr([
  // ── lo que se escapaba y tiene prueba ──────────────────────────────────────────────────────────────────────────────────────────────────
  ['vender un producto SIN precio cargado: el formato pide "Precio" a secas (no un sugerido ni un relleno), y con precio lo sugiere', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [acc({ numero_serie: 'A07', precio_max: '' }), acc({ numero_serie: 'A08', precio_max: 280000 })] });
    await j.toca('vender_A07');
    assert.ok(j.texto().includes('<code>Nombre, Domicilio, DNI/CUIT, Tipo (A/B/C), Precio, Forma de pago, Mail, Teléfono</code>'), j.texto());
    await j.toca('vender_A08');
    assert.ok(j.texto().includes('<code>Nombre, Domicilio, DNI/CUIT, Tipo (A/B/C), Precio (sugerido: $280.000), Forma de pago, Mail, Teléfono</code>'), j.texto());
  }],

  ['editar una venta con factura: sin precio cargado, o con el producto que ya no esta, el formato pide "Precio" a secas; con precio, lo sugiere', async () => {
    const jp = admin(), j = como(jp);
    const datos = { numero_serie: 'A07', descripcion: 'Bell Casco', nombre: 'Ana', domicilio: 'Calle 1', dni_cuit: '12345678', tipo: 'B', precio: '15000', forma_pago: 'Efectivo', mail: '', telefono: '' };
    await sim.planilla({ USUARIOS: [jp], STOCK: [acc({ numero_serie: 'A07', precio_max: '' }), acc({ numero_serie: 'A08', precio_max: 280000 })] });
    cache.sesiones = [sesion(jp, 'VENTA_CONF', datos)];
    await j.toca('venta_edit');
    assert.ok(j.texto().includes('Tipo (A/B/C), Precio, Forma de pago, Mail, Teléfono</code>'), j.texto());
    assert.ok(!j.texto().includes('sugerido'));
    cache.sesiones = [sesion(jp, 'VENTA_CONF', { ...datos, numero_serie: 'NO-HAY' })];
    await j.toca('venta_edit');
    assert.ok(j.texto().includes('Tipo (A/B/C), Precio, Forma de pago, Mail, Teléfono</code>') && !j.texto().includes('sugerido'), j.texto());
    cache.sesiones = [sesion(jp, 'VENTA_CONF', { ...datos, numero_serie: 'A08' })];
    await j.toca('venta_edit');
    assert.ok(j.texto().includes('Precio (sugerido: $280.000), Forma de pago'), j.texto());
  }],

  ['transferir eligiendo UNO de varios accesorios sin rodado, talle ni color: la sesion queda con esos tres campos vacios (no con un relleno) y la transferencia se hace', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [acc({ numero_serie: 'A10', modelo: 'Casco Uno' }), acc({ numero_serie: 'A11', modelo: 'Casco Dos' })] });
    await j.toca('transf2', 't2_or_local', 't2_cat_acc');
    await j.dice('bell');
    assert.match(j.texto(), /Encontré 2 coincidencias/);
    await j.toca('t2_pick_A10');
    assert.deepStrictEqual(datosDe(jp), { origen: 'local', destino: 'galpon', cat: 'accesorio', numero_serie: 'A10', marca: 'Bell', modelo: 'Casco Uno', rodado: '', talle: '', color: '', carga: datosDe(jp).carga });
    assert.match(j.texto(), /📦 Bell Casco Uno \(A10\)\n📍 local → galpon/);
    await j.toca('t2_ok');
    assert.strictEqual(stockDe('A10').ubicacion, 'galpon');
    assert.strictEqual(stockDe('A11').ubicacion, 'local');
  }],

  // ── lo que se SACO del codigo, con la prueba de que sigue haciendo lo mismo ────────────────────────────────────────────────────────────
  ['una fila de SESIONES sin telegram_id no se le aplica a nadie (ya no se filtra aparte: el que escribe nunca calza con una casilla vacia)', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })] });
    cache.sesiones = [{ telegram_id: '', estado: 'FACT_DATA', datos: '{}', ts: '' }, { telegram_id: undefined, estado: 'MOV_CANT', datos: '{}', ts: '' }];
    await j.dice('Ana Perez, Calle 1, 12345678, B, Casco, 15000');
    assert.match(j.texto(), /No entendí ese mensaje/);
    assert.deepStrictEqual(sim.filas('FACTURAS'), []);
  }],

  ['aprobar: una salida de mas NO se aprueba (el stock queda como estaba); un movimiento que no es entrada ni salida no lo mueve; nada cambia hasta que un admin aprueba', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({
      USUARIOS: [jp], STOCK: [acc({ numero_serie: 'A20', stock_actual: 2 }), acc({ numero_serie: 'A21', stock_actual: 4 }), acc({ numero_serie: 'A22', stock_actual: 3 })],
      MOVIMIENTOS_PENDIENTES: [mov({ id_movimiento: 'M-20', tipo: 'salida', numero_serie: 'A20', id_producto: 'A20', cantidad: 5 }), mov({ id_movimiento: 'M-21', tipo: 'ajuste', numero_serie: 'A21', id_producto: 'A21', cantidad: 9 }),
        mov({ id_movimiento: 'M-22', tipo: 'salida', numero_serie: 'A22', id_producto: 'A22', cantidad: 3 })],
    });
    assert.strictEqual(Number(stockDe('A20').stock_actual), 2, 'sin aprobar no cambia');
    await j.toca('apr_M-20');   // (24/11, auditoria del stock: una salida de MAS no se recorta a 0 en silencio: se avisa y no se aprueba)
    assert.strictEqual(Number(stockDe('A20').stock_actual), 2);
    assert.strictEqual(stockDe('A20').estado_unidad, 'disponible');
    assert.match(j.texto(), /saca 5 de <b>A20<\/b> pero en stock hay 2/);
    await j.toca('apr_M-21');
    assert.strictEqual(Number(stockDe('A21').stock_actual), 4);
    assert.strictEqual(stockDe('A21').estado_unidad, 'disponible');
    await j.toca('apr_M-22');
    assert.strictEqual(Number(stockDe('A22').stock_actual), 0);
    assert.strictEqual(stockDe('A22').estado_unidad, 'vendido');
  }],

  ['aprobar una entrada: un "Vendido" (con mayuscula) vuelve a "disponible"; sin estado queda "disponible"; otro estado ("reservado") se respeta', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({
      USUARIOS: [jp],
      STOCK: [acc({ numero_serie: 'A30', stock_actual: 0, estado_unidad: 'Vendido' }), acc({ numero_serie: 'A31', stock_actual: 1, estado_unidad: '' }), acc({ numero_serie: 'A32', stock_actual: 1, estado_unidad: 'reservado' })],
      MOVIMIENTOS_PENDIENTES: ['A30', 'A31', 'A32'].map((s) => mov({ id_movimiento: 'M-' + s, tipo: 'entrada', numero_serie: s, id_producto: s, cantidad: 2 })),
    });
    await j.toca('apr_M-A30', 'apr_M-A31', 'apr_M-A32');
    assert.deepStrictEqual(['A30', 'A31', 'A32'].map((s) => [Number(stockDe(s).stock_actual), stockDe(s).estado_unidad]), [[2, 'disponible'], [3, 'disponible'], [3, 'reservado']]);
  }],

  ['pendientes: con 5 de cada cosa no avisa de mas; con 6 movimientos y 7 facturas dice "y 3 mas"; con 5 y 6 dice "y 1 mas"', async () => {
    const jp = admin(), j = como(jp);
    const movs = (n) => Array.from({ length: n }, (_, i) => mov({ id_movimiento: `M-${i}`, numero_serie: 'A01', id_producto: 'A01' }));
    const facts = (n) => Array.from({ length: n }, (_, i) => ({ id_factura: `F-${i}`, nombre: 'Ana', domicilio: 'Calle 1', dni_cuit: '12345678', tipo: 'B', descripcion_producto: 'Casco', precio_venta: '15000', fecha: '01-10-2026 10:00:00', factura_realizada: '' }));
    for (const [nm, nf, extra] of [[5, 5, null], [6, 7, 3], [5, 6, 1]]) {
      await sim.planilla({ USUARIOS: [jp], STOCK: [acc({ numero_serie: 'A01' })], MOVIMIENTOS_PENDIENTES: movs(nm), FACTURAS: facts(nf) });
      await j.toca('pendientes');
      const mios = j.recibidos();
      assert.strictEqual(mios.length, 10 + (extra ? 1 : 0), `${nm}/${nf}: mensajes`);
      if (extra) assert.strictEqual(mios[mios.length - 1].text, `... y ${extra} más en la planilla.`);
      else assert.ok(!mios.some((m) => m.text.startsWith('...')));
    }
  }],

  ['cargar una factura sin tipo (el DNI en el ultimo lugar) o con el precio vacio: pide el tipo; el precio vacio se vuelve a pedir', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })] });
    await j.toca('factura');
    await j.dice('a, b, c, d, e, 12345678');
    assert.strictEqual(j.texto(), 'El tipo debe ser A, B o C. Reintentá.');
    await j.dice('Ana, Calle 1, 12345678, B, Casco, ');
    assert.match(j.texto(), /El precio no es válido/);   // (23/11, ronda 2: un precio vacio no queda en 0, se vuelve a pedir)
    await j.dice('Ana, Calle 1, 12345678, B, Casco, 0');
    assert.match(j.texto(), /El precio no es válido/);   // (24/11, auditoria del stock: un 0 no es un precio)
    await j.toca('factura');
    await j.dice('Ana, Calle 1, 12345678, b, Casco, 1.250,50');
    assert.match(j.texto(), /Tipo: B\nDescripción: Casco\nPrecio: \$1250,50/);
  }],

  ['vender con factura sin tipo (el DNI en el ultimo lugar) o con el precio vacio: pide el tipo; el precio vacio se vuelve a pedir', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })] });
    await j.toca('vender_B01');
    await j.dice('a, b, c, d, e, 12345678');
    assert.strictEqual(j.texto(), '❌ El tipo de factura debe ser A, B o C. Reintentá.');
    await j.dice('Ana, Calle 1, 12345678, B, , Efectivo');
    assert.match(j.texto(), /El precio no es válido/);   // (23/11, ronda 2: un precio vacio no queda en 0, se vuelve a pedir)
    await j.dice('Ana, Calle 1, 12345678, B, 0, Efectivo');
    assert.match(j.texto(), /El precio no es válido/);   // (24/11, auditoria del stock: un 0 no es un precio)
    await j.toca('vender_B01');
    await j.dice('Ana, Calle 1, 12345678, c, 99,5, Efectivo');
    await j.toca(botonMonto(j, 'junto'));   // (centavos o cuotas: el bot pregunta)
    assert.match(j.texto(), /🧾 Factura tipo C\n💵 \$99,5 — Efectivo/);
  }],

  ['cargar productos a mano: los renglones en blanco no cuentan; sin precio queda en 0 si lo da por bueno; los puntos son miles; el rodado es el ultimo; una descripcion de por medio se saltea', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })], COMPRAS: [] });
    await j.toca('fact_prov_texto');
    await j.dice('\n  \n');
    assert.match(j.texto(), /No pude leer los productos/);
    await j.dice('bicicleta, Raleigh, Scout\n\n  \naccesorio, Bell, Casco, 3, 15.000, \ncuadro, Trek, Alpha, 2, , 29\naccesorio, Bell, Luz, Led rojo, 4, 2.500, 7\naccesorio, Bell, Timbre, solo-descripcion');
    assert.match(j.texto(), /no conozco el rodado 7/);
    await j.toca('fprov_igual');
    assert.strictEqual(j.texto(), '📦 <b>5 producto(s) a cargar:</b>\n\n'
      + '1. <b>Raleigh Scout</b> (bicicleta)\n   1u × $0\n\n'
      + '2. <b>Bell Casco</b> (accesorio)\n   3u × $15000\n\n'
      + '3. <b>Trek Alpha</b> (cuadro) R29\n   2u × $0\n\n'
      + '4. <b>Bell Luz</b> (accesorio) R7\n   4u × $2500\n\n'
      + '5. <b>Bell Timbre</b> (accesorio)\n   1u × $0\n\n¿Dónde ingresan estos productos?');
    await j.toca('fprov_local', 'fprov_ok');
    assert.deepStrictEqual(sim.filas('COMPRAS').map((f) => [f.marca, f.modelo, f.cantidad, f.precio_unitario, f.rodado]), [
      ['Raleigh', 'Scout', '1', '0', ''], ['Bell', 'Casco', '3', '15000', ''], ['Trek', 'Alpha', '2', '0', '29'], ['Bell', 'Luz', '4', '2500', '7'], ['Bell', 'Timbre', '1', '0', ''],
    ]);
  }],

  ['la foto de una factura de proveedor: si Telegram no contesta el getFile (da null), se avisa y la carga sigue esperando la foto; no se rompe ni se manda nada a la IA', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })] });
    const axios = require('axios');
    const post = axios.post;
    const aGroq = [];
    axios.post = async (url, ...resto) => {
      if (String(url).endsWith('/getFile')) throw new Error('test: Telegram no contesta');
      if (String(url).includes('api.groq.com')) aGroq.push(url);
      return post.call(axios, url, ...resto);
    };
    try {
      await j.toca('fact_prov', 'fact_prov_foto');
      await j.manda({ photo: [{ file_id: 'F1', width: 10, height: 10 }] });
    } finally { axios.post = post; }
    assert.strictEqual(j.texto(), '❌ Error al obtener el archivo.');
    assert.deepStrictEqual(aGroq, []);
    assert.strictEqual(sesionDe(jp).estado, 'FACT_PROV_WAIT', 'la puede mandar de nuevo sin abrir otra carga');
  }],

  ['la foto de una factura de proveedor se guarda con un nombre sin espacios, ni dos puntos ni barras (el dia y la hora, con guiones)', async () => {
    const jp = admin(), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01' })] });
    const subidas = [];
    const sheets = require('../lib/sheets');
    const guardado = sheets.uploadToDrive;
    sheets.uploadToDrive = async (archivo, nombre, mime) => { subidas.push([Buffer.from(await archivo).toString(), nombre, mime]); return null; };
    sim.telegram.ocr = '[]';
    try {
      await j.toca('fact_prov', 'fact_prov_foto');
      await j.manda({ photo: [{ file_id: 'F1', width: 10, height: 10 }] });
    } finally { sheets.uploadToDrive = guardado; }
    assert.strictEqual(subidas.length, 1);
    assert.match(subidas[0][1], /^factura_\d{2}-\d{2}-\d{4}_\d{6}\.jpg$/, subidas[0][1]);
    assert.strictEqual(subidas[0][2], 'image/jpeg');
  }],
]);
