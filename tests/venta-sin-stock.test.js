'use strict';
// "SIN STOCK" FRENA SOLO CON CERTEZA (22/12/2026, una sola regla para el menú, la ficha y la factura: yaVendida, lib/venta-descripcion.js): dio el número de serie de la vendida, o
// nombró marca y modelo y todo dato que escribió está cargado en ella y coincide, y a la venta no hay ninguna que calce. Si no, se pregunta "¿Cuál se lleva?". Y cuando frena dice
// cómo seguir. De paso, el rodado: una unidad con OTRO rodado cargado no calza nunca. Todo inventado.
const { sim, assert, persona, bici, acc, stockDe, sesionDe, datosDe, como, elDe } = require('./ayudas');

const YA = { stock_actual: 0, estado_unidad: 'vendido' }, SIN_DATOS = { talle: '', color: '', rodado: '' };
const abrir = async (STOCK, ...toques) => {
  const u = persona('operador');
  await sim.planilla({ STOCK, USUARIOS: [u, persona('administrador')], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [], FACTURAS: [] });
  const q = como(u);
  await q.toca(...toques);
  return Object.assign(q, { u });
};
const venta = async (STOCK, tipo, descripcion, pago = '300000, efectivo') => { const q = await abrir(STOCK, 'venta_rapida', tipo); await q.dice(`Ana, ${descripcion}, ${pago}`); return q; };
const textos = q => q.crudosConTexto().map(b => b.text);
const queda = q => [sesionDe(q.u).estado, datosDe(q.u).serie];
const { now, horaDentroDe } = require('../lib/utils'), AYER = horaDentroDe(-86400).slice(0, 10);
const FRENA = /^❌ Sin stock: /, CUAL = /^❓ <b>¿Cuál se lleva\?<\/b>/, ES_OTRA = /Es otra: registrala sin bajar el stock$/;
/** Lo que dice algo que la vendida no tiene, o tiene distinto (otro talle, color, rodado, serie o número de modelo). */
const DE_OTRA = ['Raleigh Mojave 2', 'Raleigh Mojave 3.0', '26 Raleigh Mojave 2.0', ...['talle 19', 'roja', 'rojas nuevas', 'XL', '26', 'r26', '27.5', 'n B77'].map(x => `Raleigh Mojave 2.0 ${x}`)];
const ventas = hoja => sim.filas(`VENTAS_${hoja}`).length;

sim.correr([
  ['una fila vendida SIN número de serie no es la que eligió con "Es otra" (serie vacía con serie vacía): llega a Confirmar', async () => {
    for (const [tipo, fila, resto, d] of [['vr_bici', bici({ numero_serie: '', marca: 'Vieja', modelo: 'Sin Serie', ...YA }), [bici()], 'Raleigh Mojave 2.0 talle 19'],
      ['vr_acc', acc({ numero_serie: '', marca: 'Vieja', modelo: 'Cosa', stock_actual: 0 }), [acc({ color: 'Azul' }), acc({ numero_serie: 'A09', color: 'Rojo' })], 'bell casco sport']]) {
      const q = await venta([fila, ...resto], tipo, d, '15000, efectivo');
      assert.match(q.texto(), CUAL, d);
      await q.toca(elDe(q, ES_OTRA));
      assert.deepStrictEqual(queda(q), ['VR_CONF', ''], d);
      assert.match(q.texto(), /No bajo el stock/, d);
      await q.toca('vr_ok');
      assert.deepStrictEqual([ventas('BICICLETAS') + ventas('ACCESORIOS'), stockDe(resto[0].numero_serie)], [1, resto[0].stock_actual], d);
    }
  }],
  ['frena con certeza: su número de serie, o marca y modelo con todo lo escrito cargado en ella', async () => {
    const B02 = { marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02', talle: 18, color: 'Rojo' };
    for (const [stock, tipo, frases] of [
      [() => [acc({ stock_actual: 0 })], 'vr_acc', ['bell casco sport', '2 bell casco sport', 'dos cascos sport bell', 'el A01 que estaba en vidriera']],
      [() => [acc({ stock_actual: 0, color: 'Rojo', talle: 'M' })], 'vr_acc', ['bell casco sport rojo', 'casco sport bell talle M', 'bell casco sport']],
      [() => [bici(B02), bici({ ...B02, numero_serie: 'B04', color: 'Azul', ...YA })], 'vr_bici', ['Trek Marlin 5 azul', 'Trek Marlin 5 B04', 'la trek marlin 5 azul talle 18', 'Trek Marlin 5 verde B04']],
      [() => [bici({ rodado: 27.5, ...YA })], 'vr_bici', ['Raleigh Mojave 2.0 rodado 27.5', 'Raleigh Mojave 2.0']],
    ]) for (const d of frases) {
      const q = await venta(stock(), tipo, d);
      assert.match(q.texto(), FRENA, d);
      assert.strictEqual(sesionDe(q.u).estado, tipo === 'vr_acc' || tipo === 'vr_bici' ? 'VR_DATA' : '', d);
      assert.ok(!q.botones().includes('vr_ok'), d);
    }
  }],
  ['no frena si la vendida no tiene cargado lo que escribió, si el nombre es genérico o si hay varias posibles: pregunta, y "Es otra" la registra', async () => {
    const generico = [acc({ marca: 'Bell', modelo: 'Casco', stock_actual: 0 }), acc({ marca: '', modelo: 'Inflador', numero_serie: 'A08', stock_actual: 0 }), acc({ marca: 'Kenda', modelo: 'Camara', numero_serie: 'A10', rodado: '', stock_actual: 0 })];
    for (const [stock, tipo, frases, nombra] of [
      [[acc({ stock_actual: 0, ...SIN_DATOS })], 'vr_acc', ['bell casco sport rojo', 'bell casco sport talle M', 'casco sport'], /• Bell Casco Sport · /],
      [generico, 'vr_acc', ['casco', 'casco rojo', 'casco talle M'], /• Bell Casco · /], [generico, 'vr_acc', ['inflador'], /• Inflador · /], [generico, 'vr_acc', ['camara 29', 'camara 26', 'una camara valvula 48'], /• Kenda Camara · /],
      [[bici({ ...YA }), bici({ numero_serie: 'B07', ...YA })], 'vr_bici', ['Raleigh Mojave 2.0', 'la mojave 2.0'], /n\.º B01\n• Raleigh Mojave 2\.0 · .*n\.º B07/],
      [[bici({ numero_serie: '29', ...YA, rodado: '' })], 'vr_bici', ['mojave 2.0 29'], /n\.º 29/],   // (una serie de dos cifras puede ser un rodado: no alcanza para la certeza)
    ]) for (const d of frases) {
      const q = await venta(stock, tipo, d);
      assert.match(q.texto(), CUAL, d);
      assert.match(q.texto(), /ya figura vendido o sin unidades/, d);
      assert.match(q.texto(), nombra, d);
      assert.match(q.texto(), /Si hay más, cargá la reposición y volvé a escribirla\./, d);
      assert.deepStrictEqual(textos(q).length, 2, d);
      await q.toca(elDe(q, ES_OTRA));
      assert.deepStrictEqual(queda(q), ['VR_CONF', ''], d);
    }
  }],
  ['otro la vende mientras le preguntan la forma de pago, o antes de que la edite: pregunta "¿Cuál se lleva?" aunque haya escrito algo más; no llega a Confirmar una segunda venta', async () => {
    const B = 'Raleigh Mojave 2.0', guante = () => acc({ marca: '100', modelo: 'Percent Guante', stock_actual: 1, ...SIN_DATOS }), casco = () => acc({ stock_actual: 1 });
    for (const [fila, tipo, frases] of [[bici, 'vr_bici', [`${B} nueva`, `${B} usada`, `bici ${B} para mujer`, `una ${B} nueva`, `${B} 21 velocidades`, `${B} 2024`, `${B} negra nueva`, `${B} 24 velocidades`, `${B} (2)`, 'Raleigh Mojave nueva', 'Raleigh Mojave 21 v 2024', ...DE_OTRA]],
      [casco, 'vr_acc', ['bell casco sport nuevo', '1 bell casco sport nuevo', 'bell casco sport rojo nuevo', 'bell casco sport XL nuevo']], [guante, 'vr_acc', ['100 percent guante nuevo']]]) for (const d of frases) for (const edita of [false, true]) {
      const u = persona('operador'), o = persona('operador'), q = como(u), otro = como(o), serie = fila().numero_serie;
      await sim.planilla({ STOCK: [fila()], USUARIOS: [u, o, persona('administrador')], VENTAS_BICICLETAS: [], VENTAS_ACCESORIOS: [] });
      await q.toca('venta_rapida', tipo);
      await q.dice(`Ana, ${d}, 15000, ${edita ? 'efectivo' : 'trueque'}`);
      if (edita) { await q.toca(elDe(q, new RegExp(serie))); assert.deepStrictEqual([sesionDe(u).estado, datosDe(u).serie], ['VR_CONF', serie], d); }
      await otro.toca(`vrap_${serie}`);
      await otro.dice('Beto, efectivo');
      await otro.toca(`vrap_ok_${serie}`);
      if (edita) { await q.toca('vr_edit'); await q.dice(`Ana, ${d}, 15000, efectivo`); } else await q.toca(elDe(q, /Efectivo/));
      assert.match(q.texto(), CUAL, d);
      assert.match(q.texto(), new RegExp(`ya figura vendido o sin unidades:\n.*n\\.º ${serie}`), d);
      assert.match(textos(q)[0], ES_OTRA, d);
      assert.deepStrictEqual([sesionDe(u).estado, ventas('BICICLETAS') + ventas('ACCESORIOS'), stockDe(serie)], ['VR_DATA', 1, 0], d);
    }
  }],
  ['...pero si se vendió hace tiempo (o no se sabe cuándo), una nueva sin cargar no molesta: llega a Confirmar sin bajar el stock; vendida hoy, pregunta', async () => {
    const [dia, mes, anio] = AYER.split('-'), deGoogle = d => Date.UTC(anio, mes - 1, Number(dia) + d) / 86400000 + 25569.75;   // (la planilla puede devolver la hora como un número)
    for (const [cuando, estado] of [[undefined, 'VR_CONF'], ['01-10-2026 10:00:00', 'VR_CONF'], [`${AYER} 23:58:00`, 'VR_CONF'], [deGoogle(0), 'VR_CONF'], [deGoogle(1), 'VR_DATA'], [now(), 'VR_DATA']]) {
      for (const [fila, tipo, frases] of [[bici, 'vr_bici', [...DE_OTRA, 'Raleigh Mojave 2.0 nueva']], [acc, 'vr_acc', ['bell casco sport nuevo']]]) for (const d of frases) {
        const q = await venta([fila({ ...YA, ultima_actualizacion: cuando })], tipo, d);
        assert.strictEqual(sesionDe(q.u).estado, estado, `${d}, vendida ${cuando}`);
        assert.match(q.texto(), estado === 'VR_CONF' ? /No bajo el stock/ : CUAL, d);
      }
    }
  }],
  ['...y si la charla quedó abierta de un día para el otro, pregunta por la que se vendió mientras tanto (en cualquier paso), no por la de antes de abrirla', async () => {
    const { cache } = require('./ayudas'), camara = () => acc({ marca: 'Kenda', modelo: 'Camara', stock_actual: 40, ...SIN_DATOS, rodado: 29 }), otra = 'Raleigh Mojave 2.0 roja';
    for (const [paso, fila, tipo, texto, sigue] of [
      ['la forma de pago', bici, 'vr_bici', `${otra}, 300000, trueque`, q => q.toca(elDe(q, /Efectivo/))],
      ['los centavos', bici, 'vr_bici', `${otra}, 300000, 12, cuotas`, async q => { await q.toca(elDe(q, /^2️⃣/)); }],
      ['editarla', bici, 'vr_bici', 'Raleigh Mojave 2.0 negra, 300000, efectivo', async q => { await q.toca('vr_edit'); await q.dice(`Ana, ${otra}, 300000, efectivo`); }],
      ['cuántas son', camara, 'vr_acc', '26 camara kenda, 300000, efectivo', q => q.dice('Ana, camara kenda nueva, 300000, efectivo')],
    ]) for (const [hora, estado] of [['23:58:00', 'VR_DATA'], ['23:40:00', 'VR_CONF']]) {
      const q = await abrir([fila()], 'venta_rapida', tipo), s = sesionDe(q.u);
      s.datos = JSON.stringify({ ...JSON.parse(s.datos), desde: `${AYER} 23:50:00` });   // (la abrió anoche)
      await q.dice(`Ana, ${texto}`);
      assert.ok(q.botones().length > 1, paso);   // (le pregunta algo, o llega a Confirmar)
      Object.assign(cache.stock[0], YA, { ultima_actualizacion: `${AYER} ${hora}` });
      sesionDe(q.u).datos = JSON.stringify({ ...datosDe(q.u), vistas: undefined });   // (aca manda la hora: lo que la charla vio a la venta, en venta-en-cero-a-mano)
      await sigue(q);
      assert.strictEqual(sesionDe(q.u).estado, estado, `${paso}, vendida ${hora}`);
      if (estado === 'VR_DATA') assert.match(q.texto(), CUAL, paso);
    }
    const nueva = await abrir([bici()], 'venta_rapida', 'vr_bici');
    assert.strictEqual(datosDe(nueva.u).desde.slice(0, 10), now().slice(0, 10));   // (cuándo se abrió queda en la sesión)
  }],
  ['...con otras a la venta, pregunta cuál de ellas es', async () => {
    const stock = () => [bici({ ...YA, ...SIN_DATOS }), bici({ numero_serie: 'B02', talle: 17, color: 'Negro' })];
    for (const d of ['Raleigh Mojave 2.0 talle 19', 'Raleigh Mojave 2.0 roja']) {
      const q = await venta(stock(), 'vr_bici', d);
      assert.match(q.texto(), CUAL, d);
      assert.match(textos(q)[0], /n\.º B02$/, d);
      assert.match(textos(q)[1], ES_OTRA, d);
      await q.toca(elDe(q, /B02/));
      assert.deepStrictEqual(queda(q), ['VR_CONF', 'B02'], d);
    }
    assert.deepStrictEqual(queda(await venta(stock(), 'vr_bici', 'Raleigh Mojave 2.0')), ['VR_CONF', 'B02']);
  }],
  ['muchas vendidas que se parecen: nombra ocho', async () => {
    const q = await venta(Array.from({ length: 10 }, (_, i) => bici({ numero_serie: `V${i}0`, ...YA })), 'vr_bici', 'mojave 2.0');
    assert.strictEqual(q.texto().match(/^• /gm).length, 8);
  }],
  ['el mensaje que frena nombra la vendida con su detalle, lista las parecidas a la venta y deja seguir', async () => {
    const T = { marca: 'Trek', modelo: 'Marlin 5', rodado: 29, talle: 18 };
    const stock = [bici({ ...T, numero_serie: 'B02', color: 'Rojo <x>' }), bici({ ...T, numero_serie: 'B04', color: 'Azul', ...YA })];
    const q = await venta(stock, 'vr_bici', 'Trek Marlin 5 azul', '500000, efectivo');
    assert.strictEqual(q.texto(), '❌ Sin stock: <b>Trek Marlin 5</b> (B04) ya figura vendida o sin unidades. No registré ninguna venta.\n🔎 Talle 18 · Azul · R29 · n.º B04\n\nA la venta se parecen:\n• Trek Marlin 5 · Talle 18 · Rojo &lt;x&gt; · R29 · n.º B02\n\n'
      + 'Si hay más, cargá la reposición y volvé a escribirla.');
    assert.deepStrictEqual(textos(q), ['🚫 Es otra: registrala sin bajar el stock', '🔍 Buscar otro', '🏠 Menú']);
    assert.deepStrictEqual(q.botones().slice(1), ['stock', 'main_menu']);
    await q.toca(elDe(q, ES_OTRA));
    assert.deepStrictEqual(queda(q), ['VR_CONF', '']);
    assert.strictEqual(datosDe(q.u).descripcion, 'Trek Marlin 5 azul');
    await q.toca('vr_ok');
    assert.deepStrictEqual([ventas('BICICLETAS'), stockDe('B02'), stockDe('B04')], [1, 1, 0]);
    const sola = await venta([acc({ stock_actual: 0 })], 'vr_acc', '2 bell casco sport');   // (sin parecidas no arma una lista vacía; "Es otra" guarda la cantidad)
    assert.ok(!sola.texto().includes('se parecen'));
    await sola.toca(elDe(sola, ES_OTRA));
    assert.deepStrictEqual([...queda(sola), datosDe(sola.u).cantidad], ['VR_CONF', '', 2]);
    await sola.toca('main_menu', 'venta_rapida', 'vr_acc');
    await sola.dice('Ana, bell casco sport, 15000, efectivo');
    await sola.toca('stock');   // (y los otros dos botones andan)
    assert.strictEqual(sesionDe(sola.u).estado, 'WAIT_SEARCH');
  }],
  ['"Es otra" no saltea lo demás: los centavos, la forma de pago y las dudas se siguen preguntando, y no vuelve a frenar', async () => {
    const q = await venta([acc({ stock_actual: 0 })], 'vr_acc', 'bell casco sport', '15000, 12, cuotas de Beto');
    await q.toca(elDe(q, ES_OTRA));
    assert.match(q.texto(), /No estoy seguro del monto/);
    await q.toca(elDe(q, /^1️⃣/));
    assert.match(q.texto(), /¿Cómo pagó\?/);
    await q.toca(elDe(q, /Tarjeta/));
    assert.deepStrictEqual([...queda(q), datosDe(q.u).precio, datosDe(q.u).forma_pago], ['VR_CONF', '', '15000.12', 'Tarjeta']);
  }],
  ['desde la ficha: la vendió otro mientras escribía; "Es otra" la registra sin bajar el stock, con su precio, en su hoja', async () => {
    const vender = serie => { const { cache } = require('./ayudas'); Object.assign(cache.stock.find(p => p.numero_serie === serie), YA); };
    for (const [fila, texto, hoja, precio, forma] of [[bici({ precio_max: 300000 }), 'Ana, efectivo', 'BICICLETAS', '300000', 'efectivo'], [acc({ precio_max: 15000 }), 'Ana, 14.000,50, trueque', 'ACCESORIOS', '14000,5', 'Efectivo']]) {
      const serie = fila.numero_serie, q = await abrir([fila], `vrap_${serie}`);
      vender(serie);
      await q.dice(texto);
      assert.match(q.texto(), FRENA, texto);
      await q.toca(elDe(q, ES_OTRA));
      if (forma !== 'efectivo') { await q.toca(elDe(q, /14\.000,50/)); await q.toca(elDe(q, /Efectivo/)); }
      assert.deepStrictEqual(queda(q), ['VR_CONF', ''], texto);
      assert.match(q.texto(), /No bajo el stock/, texto);
      await q.toca('vr_ok');
      const [v] = sim.filas(`VENTAS_${hoja}`);
      assert.deepStrictEqual([ventas('BICICLETAS') + ventas('ACCESORIOS'), v.nombre, String(v.precio), v.forma_pago], [1, 'Ana', precio, forma], texto);
    }
    const q = await abrir([acc({ precio_max: '' })], 'vrap_A01');   // (sin precio cargado ni escrito, no se registra una venta de $0)
    vender('A01');
    await q.dice('Ana, efectivo');
    await q.toca(elDe(q, ES_OTRA));
    assert.match(q.texto(), /^🤔 No entiendo el precio: esa unidad no lo tiene cargado/);
    await q.dice('Ana, 9000, efectivo');
    await q.toca(elDe(q, ES_OTRA));
    assert.deepStrictEqual([...queda(q), String(datosDe(q.u).precio)], ['VR_CONF', '', '9000']);
  }],
  ['con factura: "Es otra" anota la venta y la factura sin número de serie ni bajar el stock', async () => {
    const { cache } = require('./ayudas'), F = 'Ana, Calle 1, 12345678, B, 300000, ';
    for (const forma of ['Efectivo', 'trueque']) {
      const q = await abrir([bici()], 'vender_B01');
      Object.assign(cache.stock[0], YA);
      await q.dice(F + forma);
      assert.match(q.texto(), FRENA);
      await q.toca(elDe(q, ES_OTRA));
      if (forma === 'trueque') await q.toca(elDe(q, /Efectivo/));
      assert.strictEqual(sesionDe(q.u).estado, 'VENTA_CONF');
      assert.match(q.texto(), /⚠️ No bajo el stock/);
      assert.ok(!q.texto().includes('Bajo 1'));
      await q.toca('venta_ok');
      assert.match(q.texto(), /✅ <b>Venta registrada<\/b>[^]*No bajé el stock/);
      assert.deepStrictEqual([ventas('BICICLETAS'), sim.filas('FACTURAS').length, String(sim.filas('FACTURAS')[0].numero_serie || '')], [1, 1, '']);
    }
    const q = await abrir([bici()], 'vender_B01');   // (al editarla, vuelve a frenar: la unidad de esa ficha sigue vendida)
    Object.assign(cache.stock[0], YA);
    await q.dice(`${F}Efectivo`);
    await q.toca(elDe(q, ES_OTRA), 'venta_edit');
    await q.dice(`${F}Efectivo`);
    assert.match(q.texto(), FRENA);
  }],
  ['una cámara con otro rodado cargado no calza nunca, con la válvula adelante o atrás: se elige, no baja la 29 por la 26', async () => {
    const K = (modelo, extra) => [acc({ marca: 'Kenda', modelo, numero_serie: 'K29', talle: '', color: '', stock_actual: 8, precio_max: 5000, ...extra })];
    const valvulas = ['valvula presta', 'valvula auto', 'valvula 48', 'valvula presta 48', 'valvula'];
    for (const v of ['', ...valvulas]) for (const r of [26, 20, 29]) for (const d of [`camara kenda ${r} ${v}`, `camara kenda ${v} ${r}`]) {
      const q = await venta(K('Camara', { rodado: 29 }), 'vr_acc', d.trim(), '5000, efectivo');
      if (r === 29) assert.deepStrictEqual(queda(q), ['VR_CONF', 'K29'], d);
      else assert.match(q.texto(), CUAL, d);
    }
    for (const [d, calza] of [['camara kenda 29 valvula presta 26', false], ['camara kenda 29 valvula 26', false], ['camara kenda 29 valvula 48', true], ['camara kenda 29 valvula 29', true]]) {   // (el rodado, en el nombre)
      const q = await venta(K('Camara 29', { rodado: '' }), 'vr_acc', d, '5000, efectivo');
      if (calza) assert.deepStrictEqual(queda(q), ['VR_CONF', 'K29'], d); else assert.match(q.texto(), CUAL, d);
    }
    for (const [d, extra, serie] of [['Raleigh Mojave 2.0 26', { rodado: 29 }, null], ['26 Raleigh Mojave 2.0', { rodado: 29 }, null], ['29 Raleigh Mojave 2.0', { rodado: 29 }, 'B01'], ['Raleigh Mojave 2.0 talle 20', { rodado: 29, talle: '' }, 'B01'],
      ['Raleigh Mojave 2.0 20', { rodado: 29, talle: '' }, null], ['Raleigh Mojave 2.0 29', { rodado: '29x2.10' }, 'B01'], ['Raleigh Mojave 2.0 18', { rodado: 29, talle: '' }, 'B01'], ['26 Raleigh Mojave 2.0', { rodado: '' }, 'B01']]) {
      const q = await venta([bici(extra)], 'vr_bici', d);
      if (serie) assert.deepStrictEqual(queda(q), ['VR_CONF', serie], d); else assert.match(q.texto(), CUAL, d);
    }
    const q = await venta(K('Camara', { rodado: 29 }), 'vr_acc', '26 camara kenda', '5000, efectivo');   // (hay 8: 26 no es la cantidad)
    assert.match(q.texto(), CUAL);
    const muchas = await venta(K('Camara', { rodado: 29, stock_actual: 40 }), 'vr_acc', '26 camara kenda', '50000, efectivo');   // (hay 40: puede ser la cantidad, como siempre)
    assert.match(muchas.texto(), /¿Cuántas son\?/);
  }],
]);
