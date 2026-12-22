'use strict';
// lib/handlers.js, CIMA DE STRYKER (01/12/2026): lo que quedaba vivo de handlers.js despues de las pasadas del 25/11. Pruebas de conducta (lo que ve quien escribe por Telegram)
// con la planilla y el Telegram de mentira (tests/simulador.js); todo inventado. La planilla real y Telegram NUNCA se tocan.
// Correr desde bot-node:  node tests/correr.js cima-bici-handlers
const { sim, assert, axios, persona, bici, acc, sesion, sesionDe, datosDe, como, conAxios, conConsola } = require('./ayudas');
const rechazo = () => Object.assign(new Error('simulado: Google no contesto'), { code: 'ECONNABORTED' });
const enHoja = (url, hoja) => decodeURIComponent(url).includes(`/values/${hoja}!`);
const fallaPut = (...hojas) => { const original = axios.put; return { put: (url, b, o) => (hojas.some(h => enHoja(url, h)) ? Promise.reject(rechazo()) : original(url, b, o)) }; };
const guardarSesionDe = (u, estado, datos) => require('../lib/sesiones').guardarSesion(u.telegram_id, estado, datos).then(() => sim.esperarRed());

sim.correr([
  ['las variantes de un modelo se agrupan sin mirar mayusculas, pero dos talles o dos colores que SOLO se parecen al pasarlos a mayusculas ("ß" y "ss") siguen siendo dos variantes', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [
      bici({ numero_serie: 'N1', marca: 'Neu', modelo: 'Uno', rodado: '29', talle: 'ß', color: 'Rojo' }),
      bici({ numero_serie: 'N2', marca: 'Neu', modelo: 'Uno', rodado: '29', talle: 'ss', color: 'Rojo' }),
      bici({ numero_serie: 'N3', marca: 'Neu', modelo: 'Uno', rodado: '29', talle: 'M', color: 'ß' }),
      bici({ numero_serie: 'N4', marca: 'Neu', modelo: 'Uno', rodado: '29', talle: 'M', color: 'ss' }),
      bici({ numero_serie: 'N5', marca: 'Neu', modelo: 'Uno', rodado: '29', talle: 'M', color: 'SS' }),
    ] });
    await j.toca('stock');
    await j.dice('neu uno');
    assert.match(j.texto(), /<b>Neu Uno R29<\/b> — 4 variante\(s\)/);
    const rotulos = j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 4).sort();
    assert.deepStrictEqual(rotulos, ['R29 T:M - ss — 2 uds (local)','R29 T:M - ß (local)', 'R29 T:ss - Rojo (local)', 'R29 T:ß - Rojo (local)'].sort());
  }],

  ['"✅ Sí, es otra": el movimiento que se carga es el de la confirmacion (los mismos datos), no uno vacio', async () => {
    const op = persona('operador'), O = como(op);
    const mov = { tipo: 'entrada', id_producto: 'A01', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco', cantidad: 2, referencia: 'F1' };
    await sim.planilla({ USUARIOS: [op], STOCK: [acc()], MOVIMIENTOS_PENDIENTES: [], SESIONES: [sesion(op, 'MOV_CONF', { ...mov, op: { boton: 'mov_ok', movId: 'MOV-9', ts: '01-01-2026 10:00:00', intentos: 1 } })] });
    await O.toca('mov_ok');   // la primera termina en un reintento (por eso la igual se pregunta)
    await guardarSesionDe(op, 'MOV_CONF', mov);
    await O.toca('mov_ok');
    assert.deepStrictEqual(O.botones(), ['op_otra', 'main_menu']);
    await O.toca('op_otra');
    const filas = sim.filas('MOVIMIENTOS_PENDIENTES');
    assert.strictEqual(filas.length, 2);
    assert.deepStrictEqual([filas[1].tipo, filas[1].numero_serie, String(filas[1].cantidad), filas[1].referencia_doc, filas[1].estado], ['entrada', 'A01', '2', 'F1', 'pendiente']);
  }],

  ['quien tiene el rol "aprobador" puede decidir una venta a revisar y cerrar la operacion de otro (como el administrador); el operador no ("Sin permiso.")', async () => {
    const apr = persona('aprobador'), adm = persona('administrador'), ope = persona('operador');
    await sim.planilla({ USUARIOS: [apr, adm, ope], STOCK: [acc()] });
    for (const boton of ['vver_A01', 'opcer_9999']) {
      await como(ope).toca(boton);
      assert.strictEqual(como(ope).texto(), 'Sin permiso.', `${boton}: el operador no`);
      for (const quien of [apr, adm]) {
        await como(quien).toca(boton);
        assert.notStrictEqual(como(quien).texto(), 'Sin permiso.', `${boton}: ${quien.rol} si`);
      }
    }
  }],

  ['venta rapida de una bici: aunque la fila diga que hay 3, dos bicis NO se venden (cada bici es una sola unidad): se pregunta de nuevo, sin tocar el stock ni la planilla', async () => {
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [bici({ numero_serie: 'B01', stock_actual: 3 })], VENTAS_BICICLETAS: [] });
    await O.toca('venta_rapida', 'vr_bici');
    await O.dice('Ana, 2 Raleigh Mojave 2.0, 500000, Efectivo');
    assert.match(O.texto(), /No entendí la cantidad<\/b> de «2 Raleigh Mojave 2\.0» \(de Raleigh Mojave 2\.0 hay 3 y una bici es una sola unidad\)\./);
    assert.deepStrictEqual(O.botones(), ['main_menu']);
    assert.deepStrictEqual(O.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text), ['❌ Cancelar']);
    assert.strictEqual(Number(sim.filas('STOCK')[0].stock_actual), 3);
    assert.strictEqual(sim.filas('VENTAS_BICICLETAS').length, 0);
  }],

  ['un traslado que Google no escribe NO deja una operacion abierta: la confirmacion queda como estaba (mismo estado y mismos datos, sin marca de operacion) y se puede tocar de nuevo', async () => {
    const op = persona('operador'), o = como(op);
    const datos = { numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', ubic_actual: 'local', destino: 'galpon' };
    for (const [estado, boton, d] of [['MOV_TRANSF_CONF', 'transf_ok', datos], ['TRANSF2_CONF', 't2_ok', { origen: 'local', destino: 'galpon', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', rodado: '' }]]) {
      await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [], SESIONES: [sesion(op, estado, d)] });
      await conConsola(() => conAxios(fallaPut('STOCK'), () => o.toca(boton)));
      assert.match(o.texto(), /No pude escribir el traslado/);
      assert.deepStrictEqual(o.botones(), ['main_menu']); assert.deepStrictEqual(o.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text), ['🏠 Menú']);
      assert.deepStrictEqual([sesionDe(op).estado, datosDe(op)], [estado, { ...d, carga: datosDe(op).carga }], `${estado}: la sesion queda como estaba`);
    }
    // y si lo que falla es LEER la planilla: tampoco queda abierta (se le dice que no se traslado)
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_TRANSF_CONF', datos)] });
    sim.fallarLectura.add('STOCK');
    await conConsola(() => o.toca('transf_ok'));
    sim.fallarLectura.clear();
    assert.match(o.texto(), /No pude leer STOCK en la planilla \(Google no contestó\): no trasladé <b>Bell Casco Sport<\/b>/);
    assert.deepStrictEqual(o.botones(), ['main_menu']); assert.deepStrictEqual(o.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text), ['🏠 Menú']);
    assert.deepStrictEqual([sesionDe(op).estado, datosDe(op)], ['MOV_TRANSF_CONF', { ...datos, carga: datosDe(op).carga }]);
    // un producto que ya no esta en STOCK: se le dice y la confirmacion se cierra (no hay nada que reintentar)
    await sim.planilla({ USUARIOS: [op], STOCK: [], HISTORIAL: [], SESIONES: [sesion(op, 'MOV_TRANSF_CONF', datos)] });
    await conConsola(() => o.toca('transf_ok'));
    assert.match(o.texto(), /No encontré ese producto en STOCK[\s\S]*No se transfirió nada\./);
    assert.deepStrictEqual(o.botones(), ['main_menu']); assert.deepStrictEqual(o.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text), ['🏠 Menú']);
    assert.deepStrictEqual([sesionDe(op).estado, datosDe(op)], ['', {}]);
  }],

  ['un traslado que se hizo pero no se pudo anotar en HISTORIAL, o que no se pudo comprobar, queda como operacion sin terminar (a reintentar), con sus botones', async () => {
    const op = persona('operador'), o = como(op);
    const t2 = { origen: 'local', destino: 'galpon', numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', rodado: '' };
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [], SESIONES: [sesion(op, 'TRANSF2_CONF', t2)] });
    await conConsola(() => conAxios(fallaPut('HISTORIAL'), () => o.toca('t2_ok')));
    assert.match(o.texto(), /transferido a <b>galpon<\/b>\.\n⚠️ No pude anotar el renglón del traslado en HISTORIAL\./);
    assert.deepStrictEqual(o.botones(), ['op_terminar', 'op_revisar']);
    assert.strictEqual(datosDe(op).op.fase, 'reintentar');
    // ni se puede comprobar si quedo (la escritura y la lectura de STOCK caen)
    const g = axios.get, p = axios.put;
    let cayo = false;
    await sim.planilla({ USUARIOS: [op], STOCK: [acc({ numero_serie: 'A01', stock_actual: 5 })], HISTORIAL: [], SESIONES: [sesion(op, 'TRANSF2_CONF', t2)] });
    await conConsola(() => conAxios({
      put: (u, b, x) => { if (!enHoja(u, 'STOCK')) return p(u, b, x); cayo = true; return Promise.reject(rechazo()); },
      get: (u, x) => (cayo && decodeURIComponent(u).includes('/values/STOCK!A:Z') ? Promise.reject(rechazo()) : g(u, x)),
    }, () => o.toca('t2_ok')));
    assert.match(o.texto(), /No pude confirmar con Google si <b>Bell Casco Sport<\/b> quedó en <b>galpon<\/b>/);
    assert.deepStrictEqual(o.botones(), ['op_terminar', 'op_revisar']);
    assert.strictEqual(datosDe(op).op.fase, 'reintentar');
  }],

  ['la respuesta a la pregunta del monto ("monto_junto_<id>") solo vale con la venta abierta (VENTA_DATA o VR_DATA) y con SU pregunta; con otra sesion, aunque lleve ese mismo id, avisa que la pregunta ya no esta', async () => {
    const op = persona('operador'), O = como(op);
    const duda = { id: 'q1', texto: 'Ana, Bell Casco Sport, 30.000 15.000, Efectivo' };
    for (const [estado, datos, boton] of [['MOV_INICIO', { montoDuda: duda }, 'monto_junto_q1'], ['VR_DATA', { montoDuda: duda }, 'monto_junto_otro'], ['VENTA_DATA', {}, 'monto_suelto_q1']]) {
      await sim.planilla({ USUARIOS: [op], STOCK: [acc()], SESIONES: [sesion(op, estado, datos)] });
      await O.toca(boton);
      assert.strictEqual(O.texto(), 'Esa pregunta ya no está: escribí los datos de nuevo.', `${estado} + ${boton}`);
    }
    // un toque que solo CONTIENE ese texto (empieza o sigue con otra cosa) no es la respuesta: no contesta nada
    await sim.planilla({ USUARIOS: [op], STOCK: [acc()], SESIONES: [sesion(op, 'VR_DATA', { montoDuda: duda })] });
    for (const raro of ['xmonto_junto_q1', 'monto_junto_q1\nsobra']) {
      const antes = O.recibidos().length;
      await O.toca(raro);
      assert.strictEqual(O.recibidos().length, antes, `${JSON.stringify(raro)} no contesta nada`);
    }
  }],

  ['un producto nuevo: el precio se redondea a 5000 ("283000" queda en 285000, "2.500" en 5000), uno chico que daria 0 queda como se escribio ("2000") y un negativo se rechaza', async () => {
    const op = persona('operador'), O = como(op);
    await sim.planilla({ USUARIOS: [op], STOCK: [], SESIONES: [sesion(op, 'MOV_NUEVO', {})] });
    const campos = (precio) => `accesorio, Zefal, Inflador, ${precio}, 1, , , , A02, 3, Compra ABC`;
    for (const [escrito, queda] of [['283000', '285000'], ['2.500', '5000'], ['2000', '2000'], ['280.000', '280000'], ['0', '0']]) {
      await sim.planilla({ USUARIOS: [op], STOCK: [], SESIONES: [sesion(op, 'MOV_NUEVO', {})] });
      await O.dice(campos(escrito));
      assert.deepStrictEqual([sesionDe(op).estado, datosDe(op).precio, datosDe(op).precioMin], ['MOV_NUEVO_CONF', queda, queda], `precio ${escrito}`);
    }
    await sim.planilla({ USUARIOS: [op], STOCK: [], SESIONES: [sesion(op, 'MOV_NUEVO', {})] });
    await O.dice(campos('-5000'));
    assert.match(O.texto(), /El precio no es válido/);
    assert.strictEqual(sesionDe(op).estado, 'MOV_NUEVO');
  }],

  ['una nota de voz le llega a Groq como un archivo de audio .ogg, con el modelo y el idioma (el pedido que se manda, tal cual)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp] });
    sim.telegram.transcripcion = 'menu';
    await j.manda({ voice: { file_id: 'v1' } });
    const pedido = sim.llamadas.find(l => /groq/.test(l.url) && /transcriptions/.test(l.url));
    assert.ok(pedido, 'se le pidio la transcripcion a Groq');
    const cuerpo = pedido.body.getBuffer().toString('latin1');
    assert.match(cuerpo, /name="file"; filename="voice\.ogg"\r\nContent-Type: audio\/ogg\r\n/);
    assert.match(cuerpo, /name="model"\r\n\r\nwhisper-large-v3-turbo\r\n/);
    assert.match(cuerpo, /name="language"\r\n\r\nes\r\n/);
  }],

  ['la lista de modelos de una busqueda junta marca y modelo sin mirar mayusculas, pero "ß" y "ss" (que solo se parecen al pasarlos a mayusculas) son modelos distintos', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [
      bici({ numero_serie: 'M1', marca: 'ß', modelo: 'Uno', rodado: '29' }),
      bici({ numero_serie: 'M2', marca: 'ss', modelo: 'Uno', rodado: '29' }),
      bici({ numero_serie: 'M3', marca: 'Neu', modelo: 'ß', rodado: '27' }),
      bici({ numero_serie: 'M4', marca: 'Neu', modelo: 'ss', rodado: '27' }),
    ] });
    await j.toca('stock');
    await j.dice('uno neu');
    assert.match(j.texto(), /4 resultados/);
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.callback_data).slice(0, 4).sort(), ['prod_M1', 'prod_M2', 'prod_M3', 'prod_M4']);
  }],
]);
