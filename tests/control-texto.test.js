'use strict';
// lib/control-texto.js: la unica puerta de lo que se escribe en un formulario. Las ventas, en control-venta.test.js. Todo inventado.
const { sim, assert, bici } = require('./ayudas');
const { controlar, botonesDeDuda, opcionTocada } = require('../lib/control-texto');

const leer = (estado, texto, mas) => controlar({ estado, datos: {}, texto, stock: [bici()], ...mas });
const cbs = r => (r.botones || []).flat().map(b => b.callback_data);
const NUEVO = ['bicicleta', 'Venzo', 'Raptor', '250000', '1', '29', 'M', 'Rojo', 'WT-9', '1', 'Factura 1', 'P-1'];
const nuevo = (cambia = {}, sobra = '') => leer('MOV_NUEVO', NUEVO.map((x, i) => cambia[i] ?? x).join(',') + sobra);

sim.correr([
  ['"no" y "cancelar" cierran en cualquier formulario abierto, y en la pantalla de Confirmar', () => {
    for (const e of ['VR_DATA', 'VRAP_DATA', 'VENTA_DATA', 'FACT_DATA', 'MOV_REF', 'MOV_NUEVO', 'MOV_CANT', 'MOV_PROD', 'FACT_PROV_TEXT', 'TRANSF2_BUSCA', 'VR_CONF']) for (const t of ['no', 'cancelar', 'me equivoqué']) assert.deepStrictEqual(leer(e, t), { cerrar: true }, `${e} ${t}`);
  }],
  ['lo que no es un formulario de acá sigue igual', () => {
    assert.deepStrictEqual(leer('MOV_CANT', 'mañana'), { texto: 'mañana' });
  }],
  ['una duda dice qué entendió, que no guardó nada, qué corresponde y cómo seguir', () => {
    const r = leer('VR_DATA', 'Ana, devolvió <el> casco, 15000, efectivo');
    assert.strictEqual(r.decir, '🤔 Parece una devolución (leí «devolvió»). <b>No guardé nada.</b>\nLo que vuelve al local se carga como una entrada.\n\nSi está bien como lo escribiste, tocá «✅ Es así: seguir». Si no, escribila de nuevo sin eso: <code>Nombre, Descripción, Precio, Forma de pago</code>');
    assert.deepStrictEqual(cbs(r), ['movimiento', 'main_menu']);
    assert.deepStrictEqual(cbs(leer('VR_DATA', 'Ana, service de la Mojave, 15000, efectivo')), ['main_menu']);
    assert.deepStrictEqual(cbs(leer('VR_DATA', '¿cuánto sale el casco?')), ['stock', 'main_menu']);
    assert.match(leer('VR_DATA', 'Ana, mañana paga').decir, /^🤔 Parece que todavía no pasó \(leí «mañana»\)\. <b>No guardé nada\.<\/b>\n\nSi está bien/);
  }],
  ['los formularios de un producto preguntan con lo que no es un producto', () => {
    for (const e of ['MOV_PROD', 'MOV_TRANSF_PROD', 'TRANSF2_BUSCA']) {
      assert.match(leer(e, 'ya la cargó Beto').decir, /ya lo hizo otro.*escribí solo el producto/s, e);
      assert.deepStrictEqual(leer(e, 'Raleigh Mojave'), { texto: 'Raleigh Mojave' }, e);
    }
    assert.match(leer('ADM_USER', 'borrá a 5,Ana,operador').decir, /borrar o anular/);
  }],
  ['toda duda se puede dejar pasar con "✅ Es así: seguir": sigue con lo escrito, y otra duda distinta se vuelve a decir', () => {
    const TEXTOS = { VR_DATA: 'Ana, casco no se cual, 15000, efectivo', VRAP_DATA: 'Ana no, efectivo', VENTA_DATA: 'Ana, Calle 1 digo 2, 12345678, B, 280000, efectivo', FACT_DATA: 'Ana, Calle 1, 12345678, B, no se cual, 280000', MOV_REF: 'mañana', MOV_PROD: 'ya entro el casco',
      MOV_TRANSF_PROD: 'el casco no', TRANSF2_BUSCA: '¿el casco?', ADM_USER: '5,Ana no,operador', MOV_NUEVO: NUEVO.join(',').replace('Rojo', 'no es rojo'), FACT_PROV_TEXT: 'bici, Venzo, Raptor, 1, no vino', FACT_PROV_DUDA: 'devolución de 2 cascos' };
    for (const [e, t] of Object.entries(TEXTOS)) {
      const datos = { tipo: 'accesorio', numero_serie: 'B01', precio: 300000 }, r = leer(e, t, { datos }), [o] = r.opciones;
      assert.deepStrictEqual([r.opciones.length, o.boton, o.texto, o.sigue.length], [1, '✅ Es así: seguir', t, 1], e);
      const s = leer(e, t, { datos, elegida: o, lectura: o.lectura });
      assert.ok(!s.decir, `${e}: ${s.decir}`);
      assert.ok(s.texto.includes('no') || s.texto === t || e === 'VENTA_DATA', e);
    }
    const dos = leer('MOV_REF', 'mañana no'), otra = leer('MOV_REF', 'mañana no', { elegida: dos.opciones[0] });
    assert.deepStrictEqual([dos.opciones[0].sigue, otra.opciones[0].sigue], [['futuro'], ['futuro', 'negacion']]);
  }],
  ['los centavos sin contestar se siguen preguntando después de "seguir"; lo ya elegido no', () => {
    const t = 'Ana, casco no se cual, 280000, 12, cuotas', [o] = leer('VR_DATA', t).opciones;
    assert.strictEqual(o.lectura, '');
    assert.strictEqual(leer('VR_DATA', t, { lectura: 'junto' }).opciones[0].lectura, 'junto');
    const r = leer('VR_DATA', 'Ana, Raleigh, 300000, trueque', { datos: { tipo: 'accesorio' } });
    assert.ok(r.opciones.every(x => x.lectura === 'separado'));
  }],
  ['un nombre que se parece a una duda no la tiene; pedir que se borre, sí', () => {
    assert.deepStrictEqual(leer('ADM_USER', '5,Ana Borrelli,operador'), { texto: '5,Ana Borrelli,operador' });
    assert.deepStrictEqual(leer('ADM_USER', '5,Juan Cancela,operador'), { texto: '5,Juan Cancela,operador' });
    assert.match(leer('ADM_USER', '5,borrar a Ana,operador').decir, /borrar o anular/);
  }],
  ['la referencia es texto libre: la duda se puede dejar pasar con su botón', () => {
    const r = leer('MOV_REF', 'mañana traen el remito');
    assert.match(r.decir, /todavía no pasó/);
    assert.deepStrictEqual(r.opciones, [{ texto: 'mañana traen el remito', sigue: ['futuro'], lectura: '', boton: '✅ Es así: seguir' }]);
    assert.deepStrictEqual(leer('MOV_REF', 'mañana traen el remito', { elegida: r.opciones[0] }), { texto: 'mañana traen el remito' });
    assert.deepStrictEqual(leer('MOV_REF', 'Factura 12'), { texto: 'Factura 12' });
  }],
  ['un producto nuevo: el tipo, el precio y la serie quedan claros', () => {
    assert.strictEqual(nuevo().texto, NUEVO.join(','));
    assert.strictEqual(nuevo({ 0: 'Bici', 3: ' 250 mil', 8: ' s/n' }).texto, 'bicicleta,Venzo,Raptor, 250000,1,29,M,Rojo, ,1,Factura 1,P-1');
    assert.deepStrictEqual(['cuadros', 'accesorio', 'Repuestos', 'otro'].map(t => nuevo({ 0: t }).texto.split(',')[0]), ['cuadro', 'accesorio', 'repuesto', 'otro']);
    assert.strictEqual(nuevo({ 3: '99.5' }).texto.split(',')[3], 'x');       // (lo contesta el formulario: no es un precio)
    assert.strictEqual(nuevo({ 3: '-5' }).texto.split(',')[3], '-5');
    assert.strictEqual(nuevo({ 3: '' }).texto.split(',')[3], '');            // (sin precio, pero con el codigo del proveedor)
    assert.strictEqual(nuevo({ 8: 'NO-12', 11: 'NO-34' }).texto.split(',')[8], 'NO-12');
    assert.strictEqual(nuevo({ 4: '' }).texto.split(',')[4], '');
  }],
  ['un producto nuevo que no se entiende lo dice y no sigue', () => {
    const dice = r => { assert.deepStrictEqual(cbs(r), ['main_menu']); return r.decir.split('. <b>')[0]; };
    assert.strictEqual(dice(nuevo({ 0: 'monopatin' })), '🤔 No entiendo el tipo «monopatin»: va bicicleta, cuadro, accesorio, repuesto u otro');
    assert.strictEqual(dice(leer('MOV_NUEVO', 'bici,Venzo,Raptor,,1,29,M,Rojo,WT-9,1,Factura 1')), '🤔 No entiendo el precio, que está vacío (si no lo sabés, poné 0)');
    assert.strictEqual(dice(nuevo({ 4: 'uno' })), '🤔 No entiendo el stock mínimo «uno»: va un número');
    assert.strictEqual(dice(nuevo({}, ',otra cosa')), '🤔 No entiendo qué es «otra cosa», que sobra al final');
    assert.match(nuevo({ 7: 'no es rojo' }).decir, /Dice que no/);
    assert.deepStrictEqual(leer('MOV_NUEVO', 'bici,Venzo'), { texto: 'bici,Venzo' });   // (le faltan datos: lo dice el formulario)
    assert.strictEqual(nuevo({}, ', ').texto, `${NUEVO.join(',')}, `);
  }],
  ['una lista de proveedor se mira renglón por renglón, y la cantidad en letras se lee', () => {
    assert.strictEqual(leer('FACT_PROV_TEXT', 'accesorio, Bell, Casco, dos, 15000\nbici, Uno, Dos, 1, 9000').texto, 'accesorio, Bell, Casco, 2, 15000\nbici, Uno, Dos, 1, 9000');
    const r = leer('FACT_PROV_DUDA', 'accesorio, Bell, Casco, 2, 15000\nbici, Venzo, Raptor, 1, no vino');
    assert.match(r.decir, /^🤔 Dice que no \(leí «no» en «bici, Venzo, Raptor, 1, no vino»\)/);
    assert.match(leer('FACT_PROV_TEXT', 'devolución de 2 cascos').decir, /devolución/);
  }],
  ['los datos de factura y un documento que no lo es', () => {
    assert.match(leer('FACT_DATA', 'Ana Perez, Calle 1, 12345678 x, B, Mojave, 300000').decir, /^🤔 No entiendo el DNI o CUIT «12345678 x»\. <b>No guardé nada\.<\/b>\n\nPara seguir, escribilos de nuevo: /);
    assert.match(leer('FACT_DATA', 'anulá la de Ana').decir, /borrar o anular/);
  }],
  ['con la pantalla de Confirmar abierta: un "sí" escrito no confirma, una corrección dice cómo, y una búsqueda sigue', () => {
    assert.deepStrictEqual(leer('VR_CONF', 'dale'), { decir: '👆 Todavía no guardé nada: para guardarla tocá el botón ✅ de la pantalla de arriba.', botones: null });
    assert.match(leer('MOV_CONF', '15000').decir, /cerralo con ❌ Cancelar y cargalo de nuevo\.$/);
    assert.deepStrictEqual(leer('MOV_CONF', 'raleigh mojave'), { texto: 'raleigh mojave' });
  }],
  ['con una venta por confirmar, lo que no es un sí o un no no la cambia ni la cierra: lo dice, con sus botones', () => {
    const SUYOS = { VR_CONF: ['vr_ok', 'vr_edit', 'main_menu'], VENTA_CONF: ['venta_ok', 'venta_edit', 'main_menu'], VRAP_CONF: ['vrap_ok', 'main_menu'] };
    const VENTAS = {
      VR_CONF: [{ nombre: 'Ana <3', descripcion: '2 Casco & Sport', precio: '15000.5' }, '2 Casco &amp; Sport a Ana &lt;3 por $15000,5'], VENTA_CONF: [{ nombre: 'Ana', descripcion: 'Raleigh Mojave', precio: '300000' }, 'Raleigh Mojave a Ana por $300000'],
      VRAP_CONF: [{ nombre: 'Ana', descripcion: 'Raleigh Mojave', precio: 300000 }, 'Raleigh Mojave a Ana por $300.000'],
    };
    const dice = (e, datos, t = 'hola') => leer(e, t, { datos }).decir, aviso = cual => `No tomé lo que escribiste. Sigue sin confirmar la venta de ${cual}: tocá ✅ Confirmar, o ❌ Cancelar y cargala de nuevo.`;
    for (const e of Object.keys(SUYOS)) assert.match(dice(e, { ...VENTAS[e][0], nombre: '' }), /la venta de \S+ \S+(?: \S+ \S+)? por \$/, e);
    assert.strictEqual(dice('VRAP_CONF', { nombre: '', descripcion: 'Raleigh Mojave', precio: 0 }), aviso('Raleigh Mojave, sin precio'));
    for (const [e, suyos] of Object.entries(SUYOS)) {
      for (const t of ['cerrala', 'cerrar', 'borrala', 'anular la venta', 'Cerrala.', 'borrar', 'anulala', 'cancelar']) assert.deepStrictEqual(leer(e, t), { cerrar: true }, `${e} ${t}`);
      for (const t of ['cerrar a 280000', 'anular la venta de Pedro']) assert.strictEqual(dice(e, VENTAS[e][0], t), aviso(VENTAS[e][1]), `${e} ${t}`);
      for (const t of ['era la otra', 'me equivoqué, son 280000', 'dale pero 280000', 'si, son 3', 'son 3', 'hola', 'raleigh mojave']) {
        const r = leer(e, t, { datos: VENTAS[e][0] });
        assert.deepStrictEqual([r.decir, cbs(r), r.opciones], [aviso(VENTAS[e][1]), suyos, undefined], `${e} ${t}`);
      }
      for (const t of ['si', 'Sí, dale.', 'dale confirmo', 'ok']) assert.match(leer(e, t).decir, /^👆 Todavía no guardé nada/, `${e} ${t}`);
    }
    for (const t of ['dale', 'dale, gracias']) assert.match(leer('MOV_CONF', t).decir, /^👆 Todavía no guardé nada/, t);
  }],
  ['los botones de una pregunta y la opción que se toca, solo si es la de ahora', () => {
    const pregunta = { id: 'p1', opciones: [{ texto: 'a', boton: 'A' }, { texto: 'b', boton: 'B' }] };
    assert.deepStrictEqual(botonesDeDuda({ opciones: pregunta.opciones, botones: [[{ text: 'X', callback_data: 'x' }]] }, 'p1'), [[{ text: 'A', callback_data: 'dudatxt_0_p1' }], [{ text: 'B', callback_data: 'dudatxt_1_p1' }], [{ text: 'X', callback_data: 'x' }]]);
    assert.deepStrictEqual(botonesDeDuda({ botones: [] }, 'p1'), []);
    assert.deepStrictEqual(opcionTocada('dudatxt_1_p1', pregunta), { opcion: pregunta.opciones[1] });
    for (const [cb, p] of [['dudatxt_1_p0', pregunta], ['dudatxt_9_p1', pregunta], ['dudatxt_1_p1', undefined]]) assert.deepStrictEqual(opcionTocada(cb, p), { opcion: undefined }, cb);
    assert.strictEqual(opcionTocada('vr_ok', pregunta), null);
  }],
]);
