'use strict';
// LA SESION ILEGIBLE, lib/sesiones.js (09/12/2026, decision del director: "lo ilegible corta, nunca se toma por vacio"; encargo bici-sesion-rota, tema cien-botnode).
// Antes: un `datos` con el JSON roto se leia como {} sin dejar rastro, opAbierta decia "no hay operacion" y el proximo guardarSesion PISABA la fila (se perdia una venta o un
// movimiento a medias). Ahora se distingue "no hay nada" (vacio: {}, como siempre) de "esta ILEGIBLE" (JSON roto, o algo que se lee y no es un objeto), y con una fila ilegible
// NADA la pisa: guardarSesion devuelve false (tambien la de la operacion misma, tambien esperando), no escribe, y deja en el registro el usuario y el motivo SIN los datos.
// Lo que se prueba, por conducta (lo que devuelve, lo que queda en el cache y en la planilla y lo que sale por el registro). Todo inventado.
// Correr desde bot-node:  node tests/correr.js sesion-ilegible
const { sim, assert, cache, persona, sesion, conConsola, como } = require('./ayudas');
const { sesionesIlegibles, sesionIlegible, datosDeSesion, opAbierta, guardarSesion, cambiarOperacion, releerSesiones } = require('../lib/sesiones');

const SECRETO = 'CLAVE-INVENTADA-DE-PRUEBA-1234';
const CORTADO = `{"op":{"id":"OP-1","que":"la venta","boton":"vrap_ok_A01"},"nota":"${SECRETO}`;   // (la operacion, cortada a la mitad)
const cruda = (u, estado, datos) => ({ telegram_id: u.telegram_id, estado, datos, ts: '' });
const enPlanilla = u => sim.filas('SESIONES').filter(f => String(f.telegram_id) === String(u.telegram_id));
const enCache = u => cache.sesiones.filter(s => String(s.telegram_id) === String(u.telegram_id));

sim.correr([
  ['una celda vacia (sin nada, o solo espacios) NO es ilegible: es una sesion vacia, como siempre; un JSON que es un objeto, tampoco', () => {
    const a = persona('operador'), b = persona('operador'), c = persona('operador'), d = persona('operador');
    cache.sesiones = [{ telegram_id: a.telegram_id, estado: '', datos: '', ts: '' }, { telegram_id: b.telegram_id, estado: '', ts: '' },
      { telegram_id: c.telegram_id, estado: '', datos: '   ', ts: '' }, sesion(d, 'MENU', { op: { id: 'OP-1' } })];
    assert.deepStrictEqual(sesionesIlegibles(), []);
    for (const u of [a, b, c, d]) assert.strictEqual(sesionIlegible(u.telegram_id), null);
    assert.deepStrictEqual([a, b, c].map(u => datosDeSesion(enCache(u)[0])), [{}, {}, {}]);
    assert.deepStrictEqual(opAbierta(d.telegram_id), { id: 'OP-1' });
  }],

  ['esta ILEGIBLE: el JSON roto ("no es un JSON valido") o lo que se lee y no es un objeto ("no es un objeto": null, numeros, texto, true/false y listas); dice quien, por que y que tenia', () => {
    const casos = [['{roto', 'no es un JSON válido'], [CORTADO, 'no es un JSON válido'], ['null', 'no es un objeto'], ['7', 'no es un objeto'], ['0', 'no es un objeto'],
      ['"texto"', 'no es un objeto'], ['""', 'no es un objeto'], ['true', 'no es un objeto'], ['false', 'no es un objeto'], ['[1,2]', 'no es un objeto'], ['[]', 'no es un objeto']];
    const gente = casos.map(() => persona('operador'));
    cache.sesiones = casos.map(([datos], i) => cruda(gente[i], 'MOV_REF', datos));
    assert.deepStrictEqual(sesionesIlegibles(), casos.map(([datos, motivo], i) => ({ uid: String(gente[i].telegram_id), motivo, datos })));
    casos.forEach(([datos, motivo], i) => assert.deepStrictEqual(sesionIlegible(gente[i].telegram_id), { uid: String(gente[i].telegram_id), motivo, datos }));
    for (const f of cache.sesiones) assert.deepStrictEqual(datosDeSesion(f), {}, 'datosDeSesion sigue dando {} (quien decide que hacer es sesionIlegible)');
  }],

  ['sesionIlegible: null si ese usuario no tiene fila o la suya se lee; la fila rota de OTRO no cuenta; con filas repetidas basta una rota; el id puede ser numero o texto', () => {
    const u = persona('operador'), otro = persona('operador'), sin = persona('operador'), doble = persona('operador');
    cache.sesiones = [cruda(otro, 'X', '{roto'), sesion(u, 'MENU', {}), sesion(doble, '', {}), cruda(doble, 'X', 'null')];
    assert.strictEqual(sesionIlegible(u.telegram_id), null);
    assert.strictEqual(sesionIlegible(sin.telegram_id), null);
    assert.strictEqual(sesionIlegible(otro.telegram_id).uid, String(otro.telegram_id));
    assert.strictEqual(sesionIlegible(String(otro.telegram_id)).uid, String(otro.telegram_id));
    assert.deepStrictEqual(sesionIlegible(doble.telegram_id), { uid: String(doble.telegram_id), motivo: 'no es un objeto', datos: 'null' }, 'la repetida rota, aunque la otra se lea');
    cache.sesiones = [];
    assert.strictEqual(sesionIlegible(u.telegram_id), null, 'sin ninguna fila');
  }],

  ['guardarSesion con la fila ILEGIBLE no escribe nada: false, la planilla y el cache quedan como estaban, y el registro dice el usuario, el motivo y que se queria dejar (sin los datos)', async () => {
    const u = persona('operador');
    await sim.planilla({ USUARIOS: [u], SESIONES: [cruda(u, 'VRAP_CONF', CORTADO)] });
    const antes = JSON.stringify([enPlanilla(u), enCache(u)]);
    const llamadas = sim.llamadas.length;
    let r;
    const dicho = await conConsola(async () => { r = await guardarSesion(u.telegram_id, 'MENU', { a: 1 }); });
    assert.strictEqual(r, false);
    await sim.esperarRed();
    assert.strictEqual(JSON.stringify([enPlanilla(u), enCache(u)]), antes, 'ni la planilla ni el cache cambiaron');
    assert.strictEqual(sim.llamadas.length, llamadas, 'ni siquiera se le pidio nada a Google');
    assert.deepStrictEqual(dicho.error, [`[sesion] ${u.telegram_id}: su fila de SESIONES no se puede leer (no es un JSON válido): no se escribe encima (se quería dejar "MENU")`]);
    assert.ok(!dicho.error.join('').includes(SECRETO) && !dicho.error.join('').includes('OP-1'), 'el registro no lleva los datos');
  }],

  ['tampoco la pisa la operacion misma (deLaOperacion), ni esperando a Google; cambiarOperacion no encuentra operacion en una fila rota; cada rechazo queda en el registro', async () => {
    const u = persona('operador');
    await sim.planilla({ USUARIOS: [u], SESIONES: [cruda(u, 'VRAP_CONF', 'null')] });
    const antes = JSON.stringify([enPlanilla(u), enCache(u)]);
    const rs = [];
    const dicho = await conConsola(async () => {
      rs.push(await guardarSesion(u.telegram_id, '', {}, { esperar: true, deLaOperacion: true }));
      rs.push(await guardarSesion(u.telegram_id, 'X', { op: { id: 'OP-9' } }, { deLaOperacion: true }));
      rs.push(await cambiarOperacion(u.telegram_id, 'OP-1', op => op));
    });
    assert.deepStrictEqual(rs, [false, false, false]);
    await sim.esperarRed();
    assert.strictEqual(JSON.stringify([enPlanilla(u), enCache(u)]), antes);
    assert.deepStrictEqual(dicho.error, [
      `[sesion] ${u.telegram_id}: su fila de SESIONES no se puede leer (no es un objeto): no se escribe encima (se quería dejar "")`,
      `[sesion] ${u.telegram_id}: su fila de SESIONES no se puede leer (no es un objeto): no se escribe encima (se quería dejar "X")`,
    ]);
  }],

  ['con la fila ARREGLADA (a mano en la planilla) se vuelve a escribir normal; una celda vacia o sin fila se escribe como siempre; la rota de otro no frena a nadie', async () => {
    const roto = persona('operador'), vacia = persona('operador'), otro = persona('operador'), nuevo = persona('operador');
    await sim.planilla({ USUARIOS: [roto, vacia, otro, nuevo], SESIONES: [cruda(roto, 'X', '{roto'), cruda(vacia, 'Y', ''), sesion(otro, 'Z', {})] });
    const dicho = await conConsola(async () => {
      assert.strictEqual(await guardarSesion(roto.telegram_id, 'N', {}), false);
      assert.strictEqual(await guardarSesion(vacia.telegram_id, 'N1', { a: 1 }, { esperar: true }), true, 'vacia: se escribe');
      assert.strictEqual(await guardarSesion(otro.telegram_id, 'N2', { b: 2 }, { esperar: true }), true, 'la rota de otro no frena');
      assert.strictEqual(await guardarSesion(nuevo.telegram_id, 'N3', { c: 3 }, { esperar: true }), true, 'sin fila: la crea');
    });
    assert.strictEqual(dicho.error.length, 1, 'solo el rechazo de la rota');
    assert.deepStrictEqual([vacia, otro, nuevo].map(u => [enPlanilla(u)[0].estado, enPlanilla(u)[0].datos]), [['N1', '{"a":1}'], ['N2', '{"b":2}'], ['N3', '{"c":3}']]);
    assert.deepStrictEqual([enPlanilla(roto)[0].estado, enPlanilla(roto)[0].datos], ['X', '{roto'], 'la rota sigue como estaba');
    sim.hojas.SESIONES.find(f => String(f[0]) === String(roto.telegram_id))[2] = '{}';   // (alguien la arregla a mano en la planilla)
    await releerSesiones([String(roto.telegram_id)]);   // (el cache de SESIONES solo se carga al arrancar: lo arreglado se vuelve a leer a proposito, lib/sesion-ilegible.js)
    assert.strictEqual(await guardarSesion(roto.telegram_id, 'N4', { d: 4 }, { esperar: true }), true);
    assert.deepStrictEqual([enPlanilla(roto)[0].estado, enPlanilla(roto)[0].datos], ['N4', '{"d":4}']);
  }],

  ['de punta a punta: con la sesion rota, un mensaje NO la pisa (antes quedaba en {} y se perdia lo que habia a medias)', async () => {
    const u = persona('operador');
    await sim.planilla({ USUARIOS: [u], SESIONES: [cruda(u, 'VRAP_CONF', CORTADO)] });
    await conConsola(async () => { await como(u).dice('hola'); });
    assert.deepStrictEqual([enPlanilla(u)[0].estado, enPlanilla(u)[0].datos], ['VRAP_CONF', CORTADO]);
  }],
]);
