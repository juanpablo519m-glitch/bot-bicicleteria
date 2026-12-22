'use strict';
// DOS PRODUCTOS CON EL MISMO NUMERO DE SERIE (auditoria del bot en uso, 21/12/2026, punto 2): todo lo que buscaba por serie tocaba la PRIMERA fila (se vendia la otra
// bici) y la correccion del estado le escribia a Google en cada recarga, para siempre. Ahora se pregunta cual, con su marca, modelo y talle, y nunca se elige sola.
const { sim, assert, cache, persona, bici, acc, mov, como, todo, conConsola, datosDe, sesion } = require('./ayudas');
const { refreshCache, upsertRow } = require('../lib/sheets');
const { conApodos, esApodo, filasDe, porRepetida, cualEs, mismoProducto } = require('../lib/serie-repetida');
const { avisoDeRechazo } = require('../lib/aprobacion-avisos');
const { aprobarMovimiento, rechazarMovimiento, tomadoPor } = require('../lib/aprobacion');
const { retenerVenta } = require('../lib/venta-retenidas');
const { ventaResuelta } = require('../lib/venta-avisos');

const jp = () => persona('administrador');
const negra = o => bici({ numero_serie: 'B01', modelo: 'Mojave', talle: '17', color: 'Negro', ...o });
const roja = o => bici({ numero_serie: 'B01', marca: 'Trek', modelo: 'Marlin', talle: '19', color: 'Rojo', ...o });
const filas = () => sim.filas('STOCK').map(f => [f.marca, f.numero_serie, String(f.stock_actual), f.ubicacion, f.estado_unidad]);
const textos = q => q.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text);
const elDe = (q, que) => q.ultimo().reply_markup.inline_keyboard.flat().find(b => b.text.includes(que)).callback_data;
const escrituras = () => sim.llamadas.filter(l => l.metodo !== 'get' && /STOCK/.test(decodeURIComponent(l.url))).length;

sim.correr([
  ['un boton con una serie que tienen dos productos PREGUNTA cual (marca, modelo, rodado, talle, color, donde esta) y vende el elegido; el otro no se toca', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [negra(), roja()], VENTAS_BICICLETAS: [], FACTURAS: [] });
    await j.toca('vrap_B01');
    assert.match(j.texto(), /^❓ Hay 2 productos con el número de serie <b>B01<\/b>\. ¿Cuál es\?\n<i>Conviene corregirlo en la hoja STOCK: cada uno con su propio número\.<\/i>$/);
    assert.deepStrictEqual(textos(j), ['Raleigh Mojave R29 T17 Negro — local (1 u.)', 'Trek Marlin R29 T19 Rojo — local (1 u.)', '🏠 Menú']);
    await j.toca(elDe(j, 'Trek'));
    assert.match(j.texto(), /Trek Marlin/);
    await j.dice('Ana, Efectivo');
    await j.toca('vrap_ok');
    assert.match(j.texto(), /Venta rápida registrada[\s\S]*Trek Marlin/);
    assert.deepStrictEqual(filas(), [['Raleigh', 'B01', '1', 'local', 'disponible'], ['Trek', 'B01', '0', 'local', 'vendido']]);
  }],

  ['cada boton que nombra un producto pregunta igual, y conserva lo que iba a hacer (ver, vender, foto, ficha, variantes)', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [negra(), roja()] });
    for (const b of ['prod_', 'vgrp_', 'grp_', 'vrap_', 'vender_', 'foto_', 'ficha_', 'mt_pick_', 'mp_pick_', 't2_pick_']) {
      await j.toca(b + 'B01');
      assert.match(j.texto(), /¿Cuál es\?/, b);
      const opciones = j.crudos();
      assert.ok(opciones.length === 3 && opciones[0].startsWith(b + 'B01#') && opciones[1].startsWith(b + 'B01#') && opciones[0] !== opciones[1], `${b}: ${opciones}`);
    }
    await j.toca('prod_b01 ');
    assert.match(j.texto(), /¿Cuál es\?/, 'sin mirar mayusculas ni espacios');
    await j.toca('prod_B0');
    assert.match(j.texto(), /Producto no encontrado/);
  }],

  ['trasladar, buscandolo por texto: se elige de la lista y se mueve ESE, aunque alguien reordene la planilla antes de confirmar; la serie escrita en la planilla no cambia', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [negra(), roja()], HISTORIAL: [] });
    await j.toca('movimiento', 'mov_exist', 'mov_transf');
    await j.dice('B01');
    assert.match(j.texto(), /2 coincidencias/);
    await j.toca(elDe(j, 'Trek'));
    await j.toca('transf_galpon');
    const [enc, a, b] = sim.hojas.STOCK;
    sim.hojas.STOCK = [enc, b, a];
    await j.toca('transf_ok');
    assert.match(j.texto(), /transferido a <b>galpon<\/b>/);
    assert.deepStrictEqual(filas().map(f => [f[0], f[1], f[3]]), [['Trek', 'B01', 'galpon'], ['Raleigh', 'B01', 'local']]);
  }],

  ['cargar una entrada con una serie que ya tienen dos accesorios: pregunta a cual sumarle, y la aprobacion le suma a ESE', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [acc(), acc({ marca: 'Kenda', modelo: 'Camara', stock_actual: 8 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('accesorio, Kenda, Camara, 5000, 1, , , , A01, 3, F2');
    assert.match(j.texto(), /^❓ Hay 2 productos con el número de serie <b>A01<\/b>\. ¿Cuál es\?/);
    assert.deepStrictEqual(textos(j), ['🔄 Sumar 3 a Bell Casco Sport — local (5 u.)', '🔄 Sumar 3 a Kenda Camara — local (8 u.)', '➕ Crear con serie nueva (auto)', '❌ Cancelar']);
    await j.toca(elDe(j, 'Kenda'));
    assert.match(j.texto(), /enviada para aprobación/);
    const [m] = sim.filas('MOVIMIENTOS_PENDIENTES');
    await j.toca(`apr_${m.id_movimiento}`);
    assert.deepStrictEqual(sim.filas('STOCK').map(f => [f.marca, f.numero_serie, String(f.stock_actual)]), [['Bell', 'A01', '5'], ['Kenda', 'A01', '11']], todo(j));
  }],

  ['con dos bicis de la misma serie no se ofrece sumar (una bici es una unidad): solo crear con otra serie', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [negra(), roja()] });
    await j.toca('movimiento', 'mov_nuevo');
    await j.dice('bicicleta, Giant, Talon, 5000, 1, , , , B01, 1, F2');
    assert.deepStrictEqual(textos(j), ['➕ Crear con serie nueva (auto)', '❌ Cancelar']);
    // y si la serie se repitio despues de la pantalla de Confirmar, tampoco se crea una tercera
    await sim.planilla({ USUARIOS: [u], STOCK: [negra(), roja()], SESIONES: [sesion(u, 'MOV_NUEVO_CONF', { id: 'B01', auto: false, tipo: 'bicicleta', marca: 'Giant', modelo: 'Talon', precio: '1', cantidad: 1, referencia: 'x' })] });
    await j.toca('movnew_ok');
    assert.match(j.texto(), /ya existe en STOCK/);
    assert.strictEqual(filas().length, 2);
  }],

  ['un movimiento pendiente de ANTES, que solo dice la serie: al aprobarlo no se elige sola; se dice que la serie esta repetida y no se toca nada', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [acc(), acc({ marca: 'Kenda', modelo: 'Camara' })], MOVIMIENTOS_PENDIENTES: [mov({ id_producto: 'A01', numero_serie: 'A01', cantidad: 2 })], HISTORIAL: [] });
    await conConsola(() => j.toca('apr_MOV-1'));
    assert.match(j.texto(), /^⚠️ No toqué nada del movimiento <b>MOV-1<\/b>: la serie <b>A01<\/b> está repetida en STOCK \(filas 2 y 3\) y no sé cuál es\. Dejá una sola con ese número en la planilla, o rechazá el movimiento y cargalo de nuevo eligiendo el producto\.$/);
    assert.deepStrictEqual(sim.filas('STOCK').map(f => String(f.stock_actual)), ['5', '5']);
    assert.strictEqual(sim.filas('MOVIMIENTOS_PENDIENTES')[0].estado, 'pendiente');
  }],

  ['un movimiento a medio aprobar que solo dice la serie, y despues la serie se repite: no se vende ninguna de las dos hasta resolverlo (podria ser cualquiera)', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [acc(), acc({ marca: 'Kenda', modelo: 'Camara' })], HISTORIAL: [], VENTAS_ACCESORIOS: [],
      MOVIMIENTOS_PENDIENTES: [mov({ id_producto: 'A01', numero_serie: 'A01', estado: 'aprobando', stock_antes: 5 })] });
    await j.toca('vrap_A01');
    await j.toca(elDe(j, 'Kenda'));
    await j.dice('Ana, Efectivo');
    await conConsola(() => j.toca('vrap_ok'));
    assert.match(todo(j), /MOV-1/);
    assert.deepStrictEqual(sim.filas('STOCK').map(f => String(f.stock_actual)), ['5', '5'], j.texto());
  }],

  ['tomadoPor compara el PRODUCTO: la serie sola y el nombre de una repetida se cruzan; dos nombres que estan en STOCK son dos productos; si uno ya no esta, puede ser el otro', async () => {
    const con = (serie, STOCK = [acc(), acc({ marca: 'Kenda', modelo: 'Camara' })]) => sim.planilla({ USUARIOS: [jp()], STOCK, MOVIMIENTOS_PENDIENTES: serie ? [mov({ id_producto: serie, numero_serie: serie, estado: 'aprobando', stock_antes: 5 })] : [] });
    const quien = (...a) => (tomadoPor(...a) || {}).id_movimiento;
    await con();
    const [bell, kenda] = cache.stock.map(p => p.numero_serie);
    await con(kenda);
    assert.deepStrictEqual([quien(kenda), quien(bell), quien('A01'), quien(' a01 '), quien('A0'), quien('A01', 'MOV-1')], ['MOV-1', undefined, 'MOV-1', 'MOV-1', undefined, undefined]);
    await con(kenda, [acc()]);
    assert.strictEqual(quien('A01'), 'MOV-1', 'corrigieron la otra fila: la que quedo sola puede ser esa');
    await con('A01#0000');   // (a la fila de ese movimiento le corrigieron el talle: su nombre de ahora es otro)
    assert.deepStrictEqual([quien(bell), quien(kenda), quien('A02#0000')], ['MOV-1', 'MOV-1', undefined]);
    // una venta a verificar frena igual, y su boton lleva la serie con que quedo retenida (si no, "Revisar venta" no la encuentra)
    await con();
    const venta = { op: 'OP-1', ts: 'x', cantidad: 1, antes: 5, queda: 4 };
    retenerVenta(kenda, { ...venta, abierta: true });
    assert.deepStrictEqual([quien(kenda), quien(bell), quien('A01')], [`VTA-${kenda}`, undefined, `VTA-${kenda.toLowerCase()}`]);
    assert.deepStrictEqual([quien('A01', undefined, 'OP-1'), quien('A01', undefined, 'OP-2'), quien('A01', undefined, 'OP-2', true)], [undefined, `VTA-${kenda.toLowerCase()}`, undefined]);
    assert.ok(mismoProducto([], '', undefined) && mismoProducto([], ' A01', 'a01 ') && !mismoProducto([], 'A01', 'A02'));
  }],

  ['dos filas IGUALES (misma serie y mismos datos) no se pueden distinguir: no se elige ninguna y se dice que filas son', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [acc({ numero_serie: 'Z9' }), acc(), acc({ ubicacion: 'galpon' })], HISTORIAL: [], VENTAS_ACCESORIOS: [] });
    await j.toca('vender_A01');
    const NO = /^⚠️ No toqué nada: la serie <b>A01<\/b> está repetida en STOCK \(filas 3 y 4\) y no sé cuál es\. Dejá una sola con ese número en la planilla\.$/;
    assert.match(j.texto(), NO);
    await j.toca(`vender_${cache.stock[2].numero_serie}`);
    assert.match(j.texto(), NO, 'y con el nombre que le puso el bot');
    // por el buscador se llega igual a Confirmar (en el galpon hay uno solo): ahi tampoco
    await j.toca('transf2', 't2_or_galpon', 't2_cat_todo');
    await j.dice('Bell');
    await j.toca('t2_ok');
    assert.match(j.texto(), /^⚠️ No pude trasladar <b>Bell Casco Sport<\/b> porque la serie <b>A01<\/b> está repetida en STOCK \(filas 3 y 4\) y no sé cuál es: un admin tiene que arreglarla en la planilla\. No toqué nada\.$/);
    assert.deepStrictEqual(sim.filas('STOCK').map(f => f.ubicacion), ['local', 'local', 'galpon']);
  }],

  ['la serie que se repite DESPUES de la pantalla de Confirmar: no se vende ninguna y se dice', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [acc()], VENTAS_ACCESORIOS: [] });
    await j.toca('vrap_A01');
    await j.dice('Ana, Efectivo');
    sim.hojas.STOCK.push(sim.hojas.STOCK[1].map((c, i) => (sim.hojas.STOCK[0][i] === 'marca' ? 'Kenda' : c)));
    await conConsola(() => j.toca('vrap_ok_A01'));
    assert.match(j.texto(), /^⚠️ No sé qué producto es: la serie <b>A01<\/b> está repetida en STOCK \(filas 2 y 3\) y no sé cuál es \(un admin tiene que arreglarlo en la planilla\): no vendí nada y la venta sigue abierta\. Tocá Confirmar de nuevo en un rato\.$/);
    assert.deepStrictEqual(sim.filas('STOCK').map(f => String(f.stock_actual)), ['5', '5']);
    assert.strictEqual(sim.filas('VENTAS_ACCESORIOS').length, 0);
  }],

  ['la correccion del estado (stock 0 y "disponible", o al reves) con la serie repetida: una vez y en SU fila; las recargas que siguen no le escriben mas a Google', async () => {
    await sim.planilla({ STOCK: [negra(), roja({ stock_actual: 0 })] });
    assert.deepStrictEqual(filas().map(f => f[4]), ['disponible', 'vendido']);
    const n = escrituras();
    for (let i = 0; i < 3; i++) { await refreshCache(); await sim.esperarRed(); }
    assert.strictEqual(escrituras(), n);
    // dos filas iguales: no se sabe cual es, no se corrige ninguna (ni se insiste)
    await sim.planilla({ STOCK: [acc({ stock_actual: 0 }), acc({ stock_actual: 0 })] });
    const m = escrituras();
    for (let i = 0; i < 3; i++) { await refreshCache(); await sim.esperarRed(); }
    assert.deepStrictEqual([m, escrituras(), filas().map(f => f[4])], [0, 0, ['disponible', 'disponible']]);
  }],

  ['guardar la foto con la serie repetida: va a la fila elegida', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [negra(), roja()] });
    await j.toca('foto_B01');
    await j.toca(elDe(j, 'Trek'));
    assert.match(datosDe(u).numero_serie, /^B01#/);
    await j.manda({ photo: [{ file_id: 'chica' }, { file_id: 'grande' }] });
    assert.deepStrictEqual(sim.filas('STOCK').map(f => !!f.foto_url), [false, true]);
  }],

  ['escribir en STOCK cuando la fila ya no se puede distinguir (se repitio, o la cambiaron desde que se leyo): no escribe nada y devuelve false', async () => {
    const sube = async serie => { let r; await conConsola(async () => { r = await upsertRow('STOCK', { numero_serie: serie, stock_actual: '9' }, 'numero_serie', { esperar: true }); }); return r; };
    const intactas = () => assert.deepStrictEqual(sim.filas('STOCK').filter(f => String(f.stock_actual) === '9').length, 0);
    await sim.planilla({ STOCK: [acc()] });
    sim.hojas.STOCK.push([...sim.hojas.STOCK[1]]);
    assert.strictEqual(await sube('A01'), false, 'una serie que ahora esta dos veces');
    intactas();
    await sim.planilla({ STOCK: [negra(), roja()] });
    const nombre = cache.stock[1].numero_serie;
    sim.hojas.STOCK.push([...sim.hojas.STOCK[2]]);
    assert.strictEqual(await sube(nombre), false, 'su apodo, que ahora tienen dos filas iguales');
    intactas();
    sim.hojas.STOCK.splice(2, 2);
    assert.strictEqual(await sube(nombre), false, 'su apodo, que ya no tiene ninguna');
    intactas();
    // una serie de verdad que termina como un apodo se escribe como cualquiera
    await sim.planilla({ STOCK: [acc({ numero_serie: 'X#12ab' })] });
    assert.strictEqual(await sube('X#12ab'), true);
    assert.strictEqual(String(sim.filas('STOCK')[0].stock_actual), '9');
  }],

  ['el apodo: sale de lo que el producto ES (no de donde esta, cuanto hay ni cuanto sale), no mira mayusculas ni espacios, y no toca a los que tienen su propia serie ni a los que no tienen', () => {
    const f = (o, n) => ({ ...negra(o), _rowNum: n });
    const [a, b, c, d, e] = conApodos([f({ numero_serie: ' B01 ' }, 2), f({ numero_serie: 'b01', talle: '19' }, 3), f({ numero_serie: 'B02' }, 4), f({ numero_serie: '' }, 5), f({ numero_serie: ' ' }, 6)]);
    assert.match(a.numero_serie, /^B01#[0-9a-f]{4}$/);
    assert.match(b.numero_serie, /^b01#[0-9a-f]{4}$/);
    assert.notStrictEqual(a.numero_serie.slice(4), b.numero_serie.slice(4));
    assert.deepStrictEqual([a.serie_planilla, b.serie_planilla, c.numero_serie, c.serie_planilla, d.numero_serie, e.numero_serie], ['B01', 'b01', 'B02', undefined, '', ' ']);
    const otra = conApodos([f({ marca: ' raleigh ', ubicacion: 'galpon', stock_actual: 7, precio_max: 1, estado_unidad: 'vendido', foto_url: 'x' }, 2), roja()])[0];
    assert.strictEqual(otra.numero_serie, a.numero_serie);
    for (const cambia of ['tipo', 'marca', 'modelo', 'rodado', 'talle', 'color', 'fecha_ingreso']) assert.notStrictEqual(conApodos([f({ [cambia]: 'otro' }, 2), roja()])[0].numero_serie, a.numero_serie, cambia);
    assert.deepStrictEqual([esApodo(a.numero_serie), esApodo('B01'), esApodo('B#12ab3')], [true, false, false]);
    const filas = [a, b, c, d, e];
    assert.deepStrictEqual([filasDe(filas, 'B01 '), filasDe(filas, a.numero_serie.toUpperCase()), filasDe(filas, 'b02'), filasDe(filas, ''), filasDe(filas, ' '), filasDe(filas, undefined), filasDe(filas, 'B0')], [[a, b], [a], [c], [], [], [], []]);
  }],

  ['los textos: tres filas, un producto sin ubicacion, sin talle y sin stock escrito, y una serie con signos', () => {
    const f = (o, n) => ({ ...negra({ numero_serie: 'B<1', ...o }), _rowNum: n });
    const filas = conApodos([f({}, 2), f({ talle: '', color: '', rodado: '', ubicacion: '', stock_actual: '' }, 5), f({ talle: '21' }, 9)]);
    assert.strictEqual(porRepetida(filas), 'la serie <b>B&lt;1</b> está repetida en STOCK (filas 2, 5 y 9) y no sé cuál es');
    const q = cualEs('vender_B<1', filas);
    assert.match(q.texto, /^❓ Hay 3 productos con el número de serie <b>B&lt;1<\/b>/);
    assert.deepStrictEqual(q.botones.map(x => x[0].text), ['Raleigh Mojave R29 T17 Negro — local (1 u.)', 'Raleigh Mojave — sin ubicación (0 u.)', 'Raleigh Mojave R29 T21 Negro — local (1 u.)', '🏠 Menú']);
    assert.deepStrictEqual(q.botones.map(x => x[0].callback_data), [...filas.map(p => `vender_${p.numero_serie}`), 'main_menu']);
    assert.match(cualEs('prod_B<1', conApodos([f({ stock_actual: 'dos' }, 2), f({ talle: '21' }, 3)])).botones[0][0].text, /\(0 u\.\)$/, 'un stock que no es un numero se muestra como 0');
    for (const no of ['main_menu', 'vrap_ok_B<1', 'xprod_B<1', 'prod_', undefined]) assert.strictEqual(cualEs(no, filas), null, String(no));
    // dos iguales y una distinta: se ofrecen; al elegir una de las iguales se dice que no se distinguen
    const mezcla = conApodos([f({}, 2), f({}, 3), f({ talle: '21' }, 4)]);
    assert.strictEqual(cualEs('foto_B<1', mezcla).botones.length, 4);
    assert.match(cualEs(`foto_${mezcla[0].numero_serie}`, mezcla).texto, /^⚠️ No toqué nada: la serie <b>B&lt;1<\/b> está repetida en STOCK \(filas 2 y 3\)/);
    assert.strictEqual(cualEs(`foto_${mezcla[2].numero_serie}`, mezcla), null);
  }],

  ['un movimiento a medio aprobar o una venta a verificar cuya serie se repitio: no se decide nada y se dice', () => {
    const rota = 'la serie <b>A01</b> está repetida en STOCK (filas 2 y 3) y no sé cuál es';
    const r = avisoDeRechazo({ r: 'repetida', movId: 'MOV-1', rota }, { nombre: 'Ana' }, 'x');
    assert.strictEqual(r.admin.texto, `⚠️ No rechacé el movimiento <b>MOV-1</b>: ${rota}. Dejá una sola con ese número en la planilla y probá de nuevo.`);
    const v = ventaResuelta({ r: 'repetida', rota }, 'A01');
    assert.match(v.texto, /^⚠️ No decidí nada de la venta de <b>A01<\/b>: la serie <b>A01<\/b> está repetida en STOCK \(filas 2 y 3\) y no sé cuál es\. /);
    assert.strictEqual(v.botones[0][0].callback_data, 'vver_A01');
  }],

  ['rechazar uno "aprobando" con la serie repetida: sigue como estaba', async () => {
    const u = jp();
    await sim.planilla({ USUARIOS: [u], STOCK: [acc(), acc({ marca: 'Kenda' })], MOVIMIENTOS_PENDIENTES: [mov({ id_producto: 'A01', numero_serie: 'A01', cantidad: 2, estado: 'aprobando' })], HISTORIAL: [] });
    const x = await rechazarMovimiento(cache.movimientos[0], { id: '1', nombre: 'Ana' }, 'no va');
    assert.deepStrictEqual([x.r, x.movId, /A01/.test(x.rota), sim.filas('MOVIMIENTOS_PENDIENTES')[0].estado], ['repetida', 'MOV-1', true, 'aprobando']);
  }],
  ['dos movimientos a medio aprobar del mismo producto y STOCK que no se puede leer, o con la serie repetida: "tomado" por el otro, no "sin-producto" (no se sabe si esta)', async () => {
    const aprobar = async (STOCK, antes = () => {}) => {
      const deA01 = (id, stock_antes) => mov({ id_movimiento: id, id_producto: 'A01', numero_serie: 'A01', cantidad: 2, estado: 'aprobando', stock_antes });
      await sim.planilla({ USUARIOS: [jp()], STOCK, MOVIMIENTOS_PENDIENTES: [deA01('M1', '5'), deA01('M2', '7')], HISTORIAL: [] });
      const foto = () => JSON.stringify([sim.filas('STOCK'), sim.filas('MOVIMIENTOS_PENDIENTES'), sim.filas('HISTORIAL')]), previa = foto();
      antes();
      let x; await conConsola(async () => { x = await aprobarMovimiento(cache.movimientos[0], { id: '1', nombre: 'Ana' }); });
      assert.strictEqual(foto(), previa, 'no escribe nada');
      return [x.r, x.serie, x.otro];
    };
    assert.deepStrictEqual(await aprobar([acc()], () => sim.fallarLectura.add('STOCK')), ['tomado', 'A01', 'M2']);
    assert.strictEqual(sim.fallarLectura.size, 0, 'la lectura caida fue la de esta aprobacion');
    assert.deepStrictEqual(await aprobar([acc(), acc({ marca: 'Kenda' })]), ['tomado', 'A01', 'M2']);
    assert.deepStrictEqual((await aprobar([acc({ numero_serie: 'A09' })])).slice(0, 2), ['sin-producto', 'A01']);
  }],
  ['dos movimientos a medio aprobar de los dos productos de una serie, y corrigen la planilla: ninguno manda al otro; los dos se pueden rechazar y el producto queda libre', async () => {
    const u = jp(), j = como(u);
    await sim.planilla({ USUARIOS: [u], STOCK: [acc(), acc({ marca: 'Kenda', modelo: 'Camara', stock_actual: 8 })], MOVIMIENTOS_PENDIENTES: [], HISTORIAL: [] });
    const h = sim.hojas.MOVIMIENTOS_PENDIENTES, s = sim.hojas.STOCK;
    cache.stock.forEach((p, i) => {
      const m = mov({ id_movimiento: `MOV-${i + 1}`, id_producto: p.numero_serie, numero_serie: p.numero_serie, estado: 'aprobando', stock_antes: String(p.stock_actual) });
      h.push(h[0].map(k => m[k] ?? ''));
    });
    s[2][s[0].indexOf('numero_serie')] = 'A02';
    await refreshCache(); await sim.esperarRed();
    for (const id of ['MOV-1', 'MOV-2']) {
      await j.toca(`apr_${id}`);
      assert.match(j.texto(), /^⚠️ No encuentro en STOCK el producto que tenía repetida la serie <b>A01<\/b>/);
      assert.ok(j.texto().includes(`No toqué nada del movimiento <b>${id}</b>: sigue a medio aprobar`), j.texto());
      assert.deepStrictEqual(j.botones(), [`rej_${id}`, 'pendientes', 'main_menu']);
    }
    for (const id of ['MOV-1', 'MOV-2']) { await j.toca(`rej_${id}`); await j.dice('de nuevo'); await j.toca('rejok'); }
    assert.deepStrictEqual(sim.filas('MOVIMIENTOS_PENDIENTES').map(m => m.estado), ['rechazado', 'rechazado']);
    assert.deepStrictEqual([sim.filas('STOCK').map(f => String(f.stock_actual)), tomadoPor('A01'), tomadoPor('A02')], [['5', '8'], undefined, undefined]);
  }],
]);
