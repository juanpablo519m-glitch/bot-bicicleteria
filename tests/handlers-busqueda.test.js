'use strict';
// El bot de la bicicleteria, lado CONSULTA: buscar stock (boton, texto libre, voz), la lista de modelos y variantes, la ficha y el detalle de
// un producto, el menu y el frenado de quien escribe de mas. Telegram y la planilla de mentira (tests/simulador.js); todo inventado.
// Correr desde bot-node:  node tests/handlers-busqueda.test.js
const { sim, assert, axios, cache, processUpdate, persona, bici, acc, cuadro, sesion, como, todo, conAxios, conConsola } = require('./ayudas');

const FICHA_LARGA = 'Dato de ficha numero uno. '.repeat(160);   // mas de 3000 caracteres
const catalogo = () => [
  bici({ numero_serie: 'B01', ficha_tecnica: 'Marco: aluminio\n<b>Frenos:</b> disco\n\n  Horquilla: suspension  ', foto_url: 'FOTO-B01', codigo_proveedor: 'BIN7.0-29C' }),
  bici({ numero_serie: 'B02', ubicacion: 'galpon' }),
  bici({ numero_serie: 'B03', rodado: 26, talle: 15, color: '' }),
  bici({ numero_serie: 'B04', marca: 'Venzo', modelo: 'Loki R27.5', rodado: '', talle: '', color: '' }),
  bici({ numero_serie: 'B05', marca: 'Venzo', modelo: 'Loki R27.5', stock_actual: 0, estado_unidad: 'vendido', rodado: '', talle: '', color: '' }),
  acc({ numero_serie: 'A01' }), acc({ numero_serie: 'A02', marca: 'Bell', modelo: 'Casco Sport' }),
  acc({ numero_serie: 'A03', marca: 'Cat', modelo: 'Luz', stock_actual: 2, precio_max: 8000 }),
  cuadro({ numero_serie: 'C01' }),
  bici({ numero_serie: 'Z1', marca: 'Zeta', modelo: 'Zz', rodado: '', talle: '17', color: '', ubicacion: '', estado_unidad: '', precio_max: '', precio_min: '' }),
  bici({ numero_serie: 'Z2', marca: 'Zeta', modelo: 'Yy', rodado: 'n/n', talle: '-', color: 'Rojo', ubicacion: '', precio_max: 0 }),
  bici({ numero_serie: 'Z3', marca: 'Zeta', modelo: 'Largo', ficha_tecnica: FICHA_LARGA }),
  { marca: 'Soloma', tipo: 'accesorio', stock_actual: 1, estado_unidad: 'disponible' },     // fila con marca pero sin numero de serie
  bici({ numero_serie: 'V1', marca: 'Vex', modelo: 'Solo', stock_actual: 0, estado_unidad: 'vendido' }),                  // una variante con todas sus unidades vendidas
];

sim.correr([
  ['"Consultar Stock": pide el nombre; una busqueda con varios modelos arma la lista (el que tiene varias variantes, "N colores" con todas sus ubicaciones)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    await j.toca('stock');
    assert.match(j.texto(), /Consultar Stock/);
    assert.deepStrictEqual(j.botones(), ['main_menu']);
    await j.dice('o');                                                 // "o" esta en casi todos los nombres
    const kb = j.ultimo().reply_markup.inline_keyboard.flat();
    assert.match(j.texto(), /resultados para "o"/);
    const rotulos = kb.map(b => b.text);
    assert.ok(rotulos.includes('Raleigh Mojave 2.0 R29 — 3 colores (local/galpon)'), rotulos.join(' | '));
    assert.ok(rotulos.includes('Venzo Loki R27.5 (local)'), 'una sola unidad: va directo');
    assert.ok(kb.some(b => b.callback_data === 'grp_B01') && kb.some(b => b.callback_data === 'prod_B04'));
    // la lista va de rodado mayor a menor y, a igual rodado, por nombre
    assert.ok(rotulos.indexOf('Raleigh Mojave 2.0 R29 — 3 colores (local/galpon)') < rotulos.indexOf('Venzo Loki R27.5 (local)'));
    assert.ok(rotulos.findIndex(t => /^Bell/.test(t)) < rotulos.findIndex(t => /^Cat/.test(t)), 'sin rodado, por orden alfabetico');
    assert.strictEqual(datosDe0(jp), '', 'la busqueda deja la sesion limpia');
  }],

  ['una busqueda con un solo modelo muestra sus variantes (rodado, talle, color) y las unidades iguales juntas', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    await j.toca('stock');
    await j.dice('mojave');
    assert.match(j.texto(), /<b>Raleigh Mojave 2\.0 R29<\/b> — 2 variante\(s\)/);
    const kb = j.ultimo().reply_markup.inline_keyboard.flat();
    assert.deepStrictEqual(kb.map(b => [b.text, b.callback_data]).slice(0, 2), [['R29 T:17 - Negro — 2 uds (local/galpon)', 'vgrp_B01'], ['R26 T:15 (local)', 'prod_B03']]);
    // las dos unidades iguales: se elige cual
    await j.toca('vgrp_B01');
    assert.match(j.texto(), /Raleigh Mojave 2\.0 R29 Negro<\/b> — 2 unidades/);
    assert.deepStrictEqual(j.botones().slice(0, 2), ['prod_B01', 'prod_B02']);
  }],

  ['las variantes se rotulan solo con lo que hay: nada (la serie), solo talle, solo color; y suman el stock (una unidad sin stock cargado cuenta 1)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [
      bici({ numero_serie: 'N1', marca: 'Neu', modelo: 'Uno', rodado: '', talle: '', color: '' }),
      bici({ numero_serie: 'N2', marca: 'Neu', modelo: 'Uno', rodado: '', talle: 'M', color: '' }),
      bici({ numero_serie: 'N3', marca: 'Neu', modelo: 'Uno', rodado: '', talle: '', color: 'Azul' }),
      acc({ numero_serie: 'K1', marca: 'Kit', modelo: 'Dos', stock_actual: 3 }), acc({ numero_serie: 'K2', marca: 'Kit', modelo: 'Dos', stock_actual: '' }),
    ] });
    await j.toca('stock');
    await j.dice('uno');
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 3), ['N1 (local)', 'T:M (local)', 'Azul (local)']);
    await j.toca('grp_K1');
    // K1 (3) y K2 (sin stock cargado, el listado de "disponible" ya lo deja afuera): solo K1
    assert.match(j.texto(), /Kit Dos<\/b> — 1 variante/);
    await j.toca('grp_N1');
    assert.match(j.texto(), /Neu Uno<\/b> — 3 variante/);
  }],

  ['"Consultar Stock": una busqueda sin resultados, o de palabras muy cortas, lo dice y deja buscar de nuevo; los cuadros solo si se nombran', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    await j.toca('stock');
    await j.dice('zzzz');
    assert.match(j.texto(), /No encontré "zzzz" en el stock/);
    assert.deepStrictEqual(j.botones(), ['stock', 'main_menu']);
    await j.toca('stock');
    await j.dice('qq ww');                                             // ninguna palabra de mas de 2 letras
    assert.match(j.texto(), /No encontré/);
    await j.toca('stock');
    await j.dice('cuadro');
    assert.match(j.texto(), /Raleigh Cuadro 29/);
    await j.toca('stock');
    await j.dice('raleigh');
    assert.ok(!/Cuadro/.test(todo0(j)), 'sin nombrar "cuadro", los cuadros no salen');
  }],

  ['la busqueda de dos palabras junta lo que tienen en comun; si no hay nada en comun, lo de cualquiera', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    await j.toca('stock');
    await j.dice('venzo mojave');                                      // la frase entera no esta: venzo (1) y mojave (3), sin nada en comun
    assert.match(j.texto(), /4 resultados para "venzo mojave"/);
    await j.toca('stock');
    await j.dice('bell sport');                                        // "bell" y "sport" comparten A01 y A02
    assert.match(j.texto(), /Bell Casco Sport/);
  }],

  ['la ficha de un producto: con foto (la manda primero), datos, ficha tecnica con sus renglones y los botones de venta', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    sim.llamadas.length = 0;
    await j.toca('prod_B01');
    const foto = sim.llamadas.find(l => /sendPhoto$/.test(l.url));
    assert.deepStrictEqual([foto.body.photo, foto.body.caption], ['FOTO-B01', 'Raleigh Mojave 2.0'], 'sin parse_mode: un & en el modelo no rompe la foto');
    assert.match(j.texto(), /📦 <b>Raleigh Mojave 2\.0<\/b> R29\nTalle: 17 \| Color: Negro\n📍 local \| Stock: 1 \| disponible\n💰 Precio: \$300\.000 \| Mín: \$250\.000/);
    assert.match(j.texto(), /📋 Ficha técnica:\nMarco: aluminio\n• <b>Frenos:<\/b> disco\nHorquilla: suspension/);
    assert.deepStrictEqual(j.botones(), ['vrap_B01', 'vender_B01', 'foto_B01', 'stock', 'main_menu']);
    assert.match(j.ultimo().reply_markup.inline_keyboard[1][0].text, /Cambiar foto/);
  }],

  ['la ficha corta a 3000 caracteres una ficha tecnica larguisima; un producto sin foto ni ficha ofrece "Agregar foto"', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    sim.llamadas.length = 0;
    await j.toca('prod_Z3');
    assert.match(j.texto(), /\.\.\.$/);
    assert.ok(j.texto().length < 3300);
    await j.toca('prod_A01');
    assert.ok(!sim.llamadas.some(l => /sendPhoto$/.test(l.url)), 'sin foto cargada no manda ninguna');
    assert.doesNotMatch(j.texto(), /Ficha técnica/);
    assert.match(j.ultimo().reply_markup.inline_keyboard[1][0].text, /Agregar foto/);
  }],

  ['el detalle muestra solo los datos que hay: talle sin color, color sin talle, nada; sin precio un guion; sin ubicacion ni estado, los de siempre; sin stock no ofrece vender', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    await j.toca('prod_Z1');
    assert.match(j.texto(), /<b>Zeta Zz<\/b>\nTalle: 17\n📍 local \| Stock: 1 \| disponible\n💰 Precio: - \| Mín: -/);
    await j.toca('prod_Z2');
    assert.match(j.texto(), /<b>Zeta Yy<\/b>\nColor: Rojo\n/);
    await j.toca('prod_A01');
    assert.match(j.texto(), /<b>Bell Casco Sport<\/b>\n📍 local/);
    await j.toca('prod_B05');                                          // vendida: se puede ver, pero no vender
    assert.deepStrictEqual(j.botones().filter(c => /^(vrap|vender)_/.test(c)), []);
    await j.toca('prod_NO-ESTA');
    assert.match(j.texto(), /Producto no encontrado/);
  }],

  ['"Ver detalle completo" (ficha_): todos los datos, n/n donde no hay, ficha tecnica o su n/n, foto primero, y no se puede ver uno que no existe', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    await j.toca('ficha_B01');
    assert.match(j.texto(), /📋 <b>Raleigh Mojave 2\.0<\/b> — Detalle completo/);
    assert.match(j.texto(), /🏷️ Tipo: bicicleta\n🔢 Serie: B01\n📐 Rodado: 29 \| Talle: 17\n🎨 Color: Negro\n📍 Ubicación: local \| Stock: 1 \| disponible\n💰 Precio máx: \$300\.000 \| Mín: \$250\.000\n📦 Cod\. proveedor: BIN7\.0-29C/);
    assert.match(j.texto(), /• <b>Frenos:<\/b> disco/);
    assert.deepStrictEqual(j.botones(), ['vrap_B01', 'vender_B01', 'foto_B01', 'stock', 'main_menu']);
    await j.toca('ficha_Z1');
    assert.match(j.texto(), /📐 Rodado: n\/n \| Talle: 17\n🎨 Color: n\/n\n📍 Ubicación: n\/n \| Stock: 1 \| n\/n\n💰 Precio máx: n\/n \| Mín: n\/n\n📦 Cod\. proveedor: n\/n\n\n📋 Ficha técnica: n\/n/);
    await j.toca('ficha_Z2');
    assert.match(j.texto(), /📐 Rodado: n\/n \| Talle: n\/n\n🎨 Color: Rojo/);
    await j.toca('ficha_B05');
    assert.deepStrictEqual(j.botones().filter(c => /^(vrap|vender)_/.test(c)), []);
    await j.toca('ficha_Z3');
    assert.match(j.texto(), /\.\.\.$/);
    await j.toca('ficha_NO-ESTA');
    assert.match(j.texto(), /Producto no encontrado/);
    // un producto sin numero de serie en la planilla tampoco rompe nada
    await j.toca('ficha_A03');
    assert.match(j.texto(), /Cat Luz/);
    assert.doesNotMatch(j.texto(), /Ficha técnica:\n/);
  }],

  ['las unidades de una variante (vgrp_) y el modelo (grp_): lo que no existe o ya se vendio se dice, no se ofrece', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    await j.toca('vgrp_NO-ESTA');
    assert.match(j.texto(), /No encontrado/);
    await j.toca('grp_NO-ESTA');
    assert.match(j.texto(), /Modelo no encontrado/);
    // el rodado que esta en el nombre del modelo ("Loki R27.5") se muestra UNA vez, no repetido
    await j.toca('vgrp_B04');
    assert.match(j.texto(), /<b>Venzo Loki R27\.5<\/b> — 1 unidades/);
    await j.toca('vgrp_V1');                                          // la unica de su variante ya esta vendida
    assert.match(j.texto(), /Ya no quedan unidades disponibles de esa variante/);
    await j.toca('grp_V1');
    assert.match(j.texto(), /No hay variantes disponibles en stock para este modelo/);
    assert.deepStrictEqual(j.botones(), ['stock', 'main_menu']);
    // una unidad sola de un modelo: la lista la rotula con su serie, y la de una variante sin color no lleva guion
    await j.toca('grp_A03');
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text).slice(0, 1), ['A03 (local)']);
    await j.toca('vgrp_A03');
    assert.match(j.texto(), /<b>Cat Luz<\/b> — 1 unidades/);
  }],

  ['texto libre (sin tocar ningun boton): una coincidencia muestra el producto, varias la lista, ninguna el menu segun su rol', async () => {
    const jp = persona('administrador'), op = persona('operador'), mir = persona('mirón');
    const j = como(jp), o = como(op), m = como(mir);
    await sim.planilla({ USUARIOS: [jp, op, mir], STOCK: catalogo() });
    await j.dice('loki');
    assert.match(j.texto(), /<b>Venzo Loki<\/b> R27\.5/);            // una sola unidad a la venta (la vendida no cuenta)
    await j.dice('casco');
    assert.match(j.texto(), /Bell Casco Sport/);
    await j.dice('mojave', 'o');
    assert.match(j.texto(), /resultados para "o"/);
    await j.dice('xxxxxxxx');
    assert.match(j.texto(), /No entendí ese mensaje/);
    assert.deepStrictEqual(j.botones(), ['stock', 'venta_rapida', 'transf2', 'admin']);
    await o.dice('xxxxxxxx');
    assert.deepStrictEqual(o.botones(), ['stock', 'venta_rapida', 'transf2']);
    await m.dice('xxxxxxxx');
    assert.deepStrictEqual(m.botones(), ['stock'], 'un rol que no es ninguno de los tres solo consulta');
  }],

  ['un usuario sin rol cargado es operador; el menu y /start lo saludan con su rol y limpian lo que tenia a medias', async () => {
    const sinRol = persona('', { rol: '' }), j = como(sinRol);
    await sim.planilla({ USUARIOS: [sinRol], SESIONES: [sesion(sinRol, 'MOV_REF', { x: 1 })] });
    await j.dice('/start');
    assert.match(j.texto(), new RegExp(`Hola <b>${sinRol.nombre}</b> \\(operador\\)`));
    assert.deepStrictEqual(j.botones(), ['stock', 'venta_rapida', 'transf2']);
    assert.strictEqual(cache.sesiones.find(s => String(s.telegram_id) === String(sinRol.telegram_id)).estado, '');
    await j.toca('main_menu');
    assert.match(j.texto(), /Hola/);
  }],

  ['/refresh lo usa un admin (o aprobador) y recarga el stock; un operador que lo escribe solo esta buscando "refresh"', async () => {
    const jp = persona('administrador'), apr = persona('aprobador'), op = persona('operador');
    await sim.planilla({ USUARIOS: [jp, apr, op], STOCK: catalogo() });
    await como(jp).dice('/refresh');
    assert.match(como(jp).texto(), /✅ Listo\. Stock: 14 productos/);
    await como(apr).dice('/refresh');
    assert.match(como(apr).texto(), /✅ Listo/);
    sim.llamadas.length = 0;
    await como(op).dice('/refresh');
    assert.match(como(op).texto(), /No entendí ese mensaje/);
    assert.ok(!sim.llamadas.some(l => /\/values\/STOCK!/.test(l.url)), 'no recargo nada');
  }],

  ['quien manda mas de 30 mensajes en un minuto es frenado (al 31 se le dice que vaya despacio: ronda 8, nunca silencio) y queda en el log', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp] });
    for (let i = 0; i < 30; i++) await processUpdate(sim.texto(jp.telegram_id, '/start'));
    await sim.esperarRed();
    assert.strictEqual(j.recibidos().length, 30);
    const dicho = await conConsola(async () => { await processUpdate(sim.texto(jp.telegram_id, '/start')); });
    assert.deepStrictEqual([j.recibidos().length, j.texto()], [31, require('../lib/atencion').RAPIDO], 'el 31 no se atiende: se le dice que vaya despacio');
    assert.ok(dicho.warn.some(l => /\[rate-limit\] bloqueado: \d+/.test(l)));
  }],

  ['un aviso de Telegram que no es ni mensaje ni boton (una edicion de mensaje) se ignora', async () => {
    const jp = persona('administrador');
    await sim.planilla({ USUARIOS: [jp] });
    await processUpdate({ update_id: 9, edited_message: { text: 'x' } });
    await processUpdate({ update_id: 10, message: { message_id: 1, from: { id: jp.telegram_id }, chat: { id: jp.telegram_id } } });   // sin texto, sin nombre
    await sim.esperarRed();
    assert.strictEqual(como(jp).recibidos().length, 0);
  }],

  ['la gente nueva: el ADMIN_ID del servicio se da de alta solo (como administrador); un desconocido y un inactivo reciben su aviso', async () => {
    const inactivo = persona('operador', { activo: 'FALSE' });
    await sim.planilla({ USUARIOS: [inactivo] });
    await processUpdate({ update_id: 11, message: { message_id: 1, from: { id: 1, first_name: 'Dueño' }, chat: { id: 1 }, text: '/start' } });
    await sim.esperarRed();
    assert.match(sim.ultimo(1).text, /Hola <b>Dueño<\/b> \(administrador\)/);
    assert.deepStrictEqual(sim.filas('USUARIOS').map(u => [String(u.telegram_id), u.nombre, u.rol]).filter(u => u[0] === '1'), [['1', 'Dueño', 'administrador']]);
    await processUpdate({ update_id: 12, message: { message_id: 2, from: { id: 555 }, chat: { id: 555 }, text: 'hola' } });
    await como(inactivo).dice('hola');
    await sim.esperarRed();
    assert.match(sim.ultimo(555).text, /No estás registrado/);
    assert.match(como(inactivo).texto(), /Tu cuenta está inactiva/);
  }],

  ['mensajes de voz: lo que dice "stock", "movimiento", "menu" o "transferir" va a esa pantalla; cualquier otra cosa se busca en el stock', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: catalogo() });
    const hablar = async (frase) => { sim.telegram.transcripcion = frase; await j.manda({ voice: { file_id: 'v1' } }); };
    await hablar('quiero consultar el stock');
    assert.match(todo(j), /🎤 Entendí: <i>"quiero consultar el stock"<\/i>/);
    assert.match(j.texto(), /Consultar Stock/);
    await hablar('registrar una entrada');
    assert.match(j.texto(), /¿Es producto nuevo o ya existe en stock\?/);
    await hablar('volver al menú');
    assert.match(j.texto(), /Hola/);
    await hablar('quiero transferir algo');
    assert.match(j.texto(), /Transferir Producto/);
    await hablar('loki');
    assert.match(j.texto(), /Venzo Loki/);
    await hablar('casco');                                             // una sola
    await hablar('o');                                                 // muchas
    assert.match(j.texto(), /resultados para "o"/);
    await hablar('nadadenada');
    assert.match(j.texto(), /No encontré "nadadenada" en el stock/);
  }],

  ['mensajes de voz que fallan: sin audio, sin texto, o un error de Groq se lo dicen sin romper', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp] });
    sim.telegram.transcripcion = '';
    await j.manda({ voice: { file_id: 'v1' } });
    assert.match(j.texto(), /No entendí el audio/);
    const post = axios.post;
    await conAxios({ post: async (url, body, ...r) => (/getFile$/.test(url) ? { data: { ok: true } } : post(url, body, ...r)) }, () => j.manda({ voice: { file_id: 'v2' } }));
    assert.match(j.texto(), /No pude obtener el audio/);
    await conAxios({ post: async (url, body, ...r) => { if (/getFile$/.test(url)) throw new Error('Telegram caido'); return post(url, body, ...r); } }, () => j.manda({ voice: { file_id: 'v3' } }));
    assert.match(j.texto(), /No pude obtener el audio/);
    await conAxios({ post: async (url, body, ...r) => { if (/groq/.test(url)) throw new Error('Groq caido'); return post(url, body, ...r); } }, () => j.manda({ voice: { file_id: 'v4' } }));
    assert.match(j.texto(), /Error al transcribir: Groq caido/);
    // una respuesta de Groq sin el campo "text"
    await conAxios({ post: async (url, body, ...r) => (/groq/.test(url) ? { data: {} } : post(url, body, ...r)) }, () => j.manda({ voice: { file_id: 'v5' } }));
    assert.match(j.texto(), /No entendí el audio/);
  }],

  ['un boton "voice_search" suelto (un boton viejo) sin nada que buscar no hace nada', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp] });
    await j.toca('voice_search');
    assert.strictEqual(j.recibidos().length, 0);
  }],
]);

// (la sesion limpia: "estado" vacio)
function datosDe0(u) { const s = cache.sesiones.find(x => String(x.telegram_id) === String(u.telegram_id)); return s ? s.estado : 'sin sesion'; }
function todo0(j) { return j.recibidos().filter((m, i, a) => i >= a.length - 1).map(m => m.text).join('\n'); }
