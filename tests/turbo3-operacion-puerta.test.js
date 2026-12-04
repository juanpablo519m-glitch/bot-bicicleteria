'use strict';
// lib/operacion-puerta.js: LOS MUTANTES QUE SE ESCAPABAN (tema turbo-botnode-3, 04/12/2026; 85,5 % -> la meta es 95 %). Todo inventado.
// La puerta es PURA (dice que hacer, no escribe ni habla): se la prueba entera, con la sesion en el cache y lo que contesta, con los textos y los botones EXACTOS
// (antes solo se miraba una parte del texto o el boton por su callback_data):
//  - sin operacion abierta: "no tenes ninguna" (Terminar/Revisar), "esa pregunta ya no esta" y retomar la confirmacion repetida;
//  - con una en curso en este proceso: el aviso con sus botones vacios; con una de otro proceso vivo o esperando a un admin: su texto y el menu;
//  - Revisar: el texto con TODOS los ids de la operacion (ts, movId, factura, serie, trf) unidos con " · " y los botones Terminar / Revisar;
//  - lo que es suyo (Terminar o el boton que la retoma) se atiende sin aviso; lo demas, con el aviso, y el texto que se retoma si no tiene boton.
// Vivos EQUIVALENTES: ninguno.
// Correr desde bot-node:  node tests/correr.js turbo3-operacion-puerta
const { sim, assert, cache, sesion } = require('./ayudas');
const { puerta, revisarOp, BOTONES_OP } = require('../lib/operacion-puerta');
const { reservar } = require('../lib/operacion');

const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];
let n = 7000;
/** Un usuario con esa operacion abierta en su sesion (sin operacion si op es null). */
const conOp = (op, extra = {}) => { const u = { telegram_id: ++n }; cache.sesiones = [sesion(u, op ? 'VRAP_CONF' : 'MENU', op ? { op, ...extra } : extra)]; return String(u.telegram_id); };
const OP = { id: 'OP-1', que: 'la venta rápida de Bell Casco', desde: '15-06-2026 12:00:00', intentos: 2, boton: 'vrap_ok_A01', texto: '' };

sim.correr([
  ['los botones: "🏠 Menú" y "✅ Terminar" / "🔎 Revisar", con su texto exacto', () => {
    assert.deepStrictEqual(BOTONES_OP, [[{ text: '✅ Terminar', callback_data: 'op_terminar' }, { text: '🔎 Revisar', callback_data: 'op_revisar' }]]);
    const uid = conOp(null);
    assert.deepStrictEqual(puerta(uid, 'op_terminar'), { seguir: false, texto: 'ℹ️ No tenés ninguna operación sin terminar.', botones: MENU });
  }],

  ['sin operacion abierta: Revisar tambien dice que no hay; un boton cualquiera se atiende normal', () => {
    const uid = conOp(null);
    assert.deepStrictEqual(puerta(uid, 'op_revisar'), { seguir: false, texto: 'ℹ️ No tenés ninguna operación sin terminar.', botones: MENU });
    assert.deepStrictEqual(puerta(uid, 'main_menu'), { seguir: true });
    assert.deepStrictEqual(puerta(uid, ''), { seguir: true });
  }],

  ['"✅ Sí, es otra" (op_otra): sin la pregunta guardada, "ya no esta"; con ella, se atiende ESA confirmacion (su boton y su texto) marcada como otra', () => {
    const sin = conOp(null);
    assert.deepStrictEqual(puerta(sin, 'op_otra'), { seguir: false, texto: 'Esa pregunta ya no está: confirmá de nuevo.', botones: MENU });
    const con = conOp(null, { repetida: { boton: 'vrap_ok_A01', texto: '' } });
    assert.deepStrictEqual(puerta(con, 'op_otra'), { seguir: true, cb: 'vrap_ok_A01', text: '', otra: true });
    const conTexto = conOp(null, { repetida: { boton: '', texto: 'Ana, Efectivo' } });
    assert.deepStrictEqual(puerta(conTexto, 'op_otra'), { seguir: true, cb: '', text: 'Ana, Efectivo', otra: true });
    assert.deepStrictEqual(puerta(con, 'stock'), { seguir: true }, 'otro boton: normal (la pregunta no se usa)');
  }],

  ['con una operacion EN CURSO en este proceso: "⏳ Ya lo estoy haciendo" con los botones vacios, para todo (toque, mensaje, Terminar, Revisar)', () => {
    const uid = conOp(OP);
    const soltar = reservar(uid, 'la venta rápida de Bell Casco');
    try {
      const esperado = { seguir: false, texto: '⏳ Ya lo estoy haciendo: la venta rápida de Bell Casco. Esperá la respuesta (no hace falta tocar de nuevo).', botones: [] };
      for (const cb of ['stock', '', 'op_terminar', 'op_revisar']) assert.deepStrictEqual(puerta(uid, cb), esperado, `cb "${cb}"`);
    } finally { soltar(); }
    assert.strictEqual(puerta(uid, 'op_terminar').seguir, true, 'ya no esta en curso: se retoma');
  }],

  ['la de OTRO proceso vivo no se toca (el aviso y el menu); la que espera a un admin tampoco', () => {
    const ajena = conOp({ ...OP, dueno: 'otro-proceso', latido: Date.now() });
    assert.deepStrictEqual(puerta(ajena, 'op_terminar'), { seguir: false, texto: '⏳ la venta rápida de Bell Casco la está terminando el bot anterior (me estoy reiniciando). Probá de nuevo en un minuto.', botones: MENU });
    const viejaDeOtro = conOp({ ...OP, dueno: 'otro-proceso', latido: Date.now() - 24 * 3600 * 1000 });
    assert.strictEqual(puerta(viejaDeOtro, 'op_terminar').seguir, true, 'el otro se murio hace rato: se retoma');
    const esperando = conOp({ ...OP, preguntada: true });
    assert.deepStrictEqual(puerta(esperando, 'op_terminar'), { seguir: false, texto: '⏸️ la venta rápida de Bell Casco espera que un admin decida (en la planilla hay dos candidatos iguales y no elijo yo). Apenas conteste, la termino.', botones: MENU });
  }],

  ['Revisar: muestra lo que se sabe (TODOS sus ids, unidos con " · ") con los botones Terminar / Revisar, sin retomar nada', () => {
    const op = { ...OP, ts: '15-06-2026 12:00:00', movId: 'MOV-1', factura: 'FAC-1', serie: 'B01', trf: 'TRF-1' };
    const uid = conOp(op);
    const r = puerta(uid, 'op_revisar');
    assert.deepStrictEqual(r, { seguir: false, texto: revisarOp(op), botones: BOTONES_OP });
    assert.strictEqual(r.texto,
      '🔎 <b>Operación sin terminar</b>: la venta rápida de Bell Casco\nEmpezó: 15-06-2026 12:00:00 · intentos: 2\n'
      + 'ts: 15-06-2026 12:00:00 · movId: MOV-1 · factura: FAC-1 · serie: B01 · trf: TRF-1\n\n'
      + 'Con ✅ Terminar miro en la planilla, por su id, lo que quedó y completo solo lo que falta (nunca lo repito).');
  }],

  ['revisarOp: con un solo id va suelto, y sin ninguno queda el renglon vacio', () => {
    assert.match(revisarOp({ ...OP, movId: 'MOV-9' }), /intentos: 2\nmovId: MOV-9\n\nCon ✅ Terminar/);
    assert.match(revisarOp({ ...OP, factura: 'FAC-9', trf: 'TRF-9' }), /\nfactura: FAC-9 · trf: TRF-9\n\n/);
    assert.match(revisarOp(OP), /intentos: 2\n\n\nCon ✅ Terminar/);
  }],

  ['lo que es SUYO (Terminar, o el boton que la retoma) se atiende sin aviso; lo demas, con el aviso; el texto que se retoma es el de la operacion si no tiene boton', () => {
    const uid = conOp(OP);
    assert.deepStrictEqual(puerta(uid, 'op_terminar'), { seguir: true, cb: 'vrap_ok_A01', text: '', aviso: null });
    assert.deepStrictEqual(puerta(uid, 'vrap_ok_A01'), { seguir: true, cb: 'vrap_ok_A01', text: '', aviso: null }, 'el mismo boton que la retoma');
    const aviso = '🔄 Tenés una operación sin terminar: <b>la venta rápida de Bell Casco</b>. La termino primero; lo que querías hacer, tocalo de nuevo después.';
    assert.deepStrictEqual(puerta(uid, 'main_menu'), { seguir: true, cb: 'vrap_ok_A01', text: '', aviso });
    assert.deepStrictEqual(puerta(uid, ''), { seguir: true, cb: 'vrap_ok_A01', text: '', aviso }, 'un mensaje de texto tampoco es suyo');
    // la que se confirmo escribiendo (sin boton): se retoma con el texto que la confirmo
    const porTexto = conOp({ ...OP, boton: '', texto: 'Ana, Efectivo' });
    assert.deepStrictEqual(puerta(porTexto, 'op_terminar'), { seguir: true, cb: '', text: 'Ana, Efectivo', aviso: null });
    assert.deepStrictEqual(puerta(porTexto, ''), { seguir: true, cb: '', text: 'Ana, Efectivo', aviso }, 'sin boton, un mensaje no es "el suyo"');
  }],
]);
