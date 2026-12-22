'use strict';
// LA FACTURA EN VARIAS FOTOS (auditoria del bot en uso, 21/12/2026, puntos 4 y 5): dos fotos juntas daban dos vistas previas y se guardaba solo la ultima pagina; una foto
// despues de la vista previa no tenia respuesta; y de un PDF con una pagina sin texto nadie avisaba. Ahora el album se junta, cada pagina se cuenta y la que llega se suma.
const { sim, assert, persona, como, conConsola, sesion, sesionDe } = require('./ayudas');
const axios = require('axios');
const { processUpdate } = require('../lib/handlers');
const { avisoDeHojas } = require('../lib/factura-lectura');
const { juntar } = require('../lib/factura-fotos');
const { recibirPagina } = require('../lib/factura-carga');
const { reservar } = require('../lib/operacion');

let yo, UID;   // (cada prueba, una persona nueva: el bot frena a quien manda mas de 30 mensajes por minuto)
const entra = (rol) => { yo = persona(rol); UID = String(yo.telegram_id); return como(yo); };
const casco = o => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 3, precio_unitario: '15000', rodado: '', ...o });
const bici = o => ({ tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Scout', cantidad: 2, precio_unitario: '150000', rodado: '26', ...o });

// Lo que contesta la IA a cada pedido, en orden (un Error: Groq lo rechaza), y el link de Drive de cada archivo (null: Drive no lo guarda).
let ia = [], drive = [], pedidos = 0, alPedir = () => {};
Object.defineProperty(sim.telegram, 'ocr', { get: () => { pedidos++; alPedir(pedidos); const r = ia.shift(); if (r instanceof Error) throw r; return JSON.stringify(r); } });
const postReal = axios.post;
axios.post = async (url, ...resto) => {
  const r = await postReal(url, ...resto);
  if (!url.includes('/upload/drive') || !drive.length) return r;
  const link = drive.shift();
  if (!link) throw new Error('Drive de mentira: no se guardo');
  return { data: { id: 'x', webViewLink: link } };
};
const limite = (segundos) => Object.assign(new Error('Request failed with status code 429'), { response: { status: 429, data: {}, headers: segundos === undefined ? {} : { 'retry-after': segundos } } });

let n = 0;
const foto = (o = {}) => sim.mensaje(UID, { photo: [{ file_id: 'chica' }, { file_id: `f${++n}`, file_unique_id: `u${n}` }], ...o });
const album = (cuantas, id = `album${++n}`) => Array.from({ length: cuantas }, () => foto({ media_group_id: id }));
/** Manda todo junto (como llega un album) y corre los relojes del bot hasta que contesta. */
async function mandar(...updates) {
  let listo = false;
  const todos = Promise.all(updates.map(u => processUpdate(u))).finally(() => { listo = true; });
  while (!listo) { await sim.esperarRed(); await sim.correrDiferidos(); }
  await todos;
}
async function abrir(respuestas, links = []) {
  const j = entra('administrador');
  await sim.planilla({ USUARIOS: [yo], STOCK: [], COMPRAS: [] });
  [ia, drive, pedidos, alPedir] = [respuestas, links, 0, () => {}];
  await j.toca('fact_prov_foto');
  sim.telegram.enviados.length = 0;
  return j;
}
/** Las esperas (ms) que pidio el bot mientras corre eso, sin la del album. */
async function esperasDe(hacer) {
  const esperas = [], real = global.setTimeout;
  global.setTimeout = (fn, ms, ...x) => { if (ms > 2000) esperas.push(ms); return real(fn, ms, ...x); };
  try { await conConsola(hacer); } finally { global.setTimeout = real; }
  return esperas;
}
const textos = () => sim.mensajesA(UID).map(m => m.text);
const compras = () => sim.filas('COMPRAS').map(f => [f.modelo, String(f.cantidad), f.ubicacion, f.foto_drive]);
const datos = () => JSON.parse(sesionDe(yo).datos);
const estado = () => sesionDe(yo).estado;
const enSesion = (cambios) => () => { const f = sesionDe(yo); f.datos = JSON.stringify({ ...JSON.parse(f.datos), ...cambios }); };

sim.correr([
  ['un ALBUM de tres fotos: una sola vista previa con los productos de las tres, dice que las leyo, y COMPRAS guarda cada uno con el link de su pagina', async () => {
    const j = await abrir([[bici()], [casco()], [casco({ modelo: 'Luz' })]], ['https://d.invalid/1', 'https://d.invalid/2', 'https://d.invalid/3']);
    const [a, b, c] = album(3);
    await mandar(c, a, b);
    assert.strictEqual(textos().length, 2, textos().join('\n---\n'));
    assert.strictEqual(textos()[0], '🔍 Analizando 3 páginas con IA... Puede tardar unos minutos.');
    assert.strictEqual(textos()[1], '📄 <b>Leí las 3 páginas.</b>\n📦 <b>Detecté 3 producto(s):</b>\n\n' +
      '1. <b>Raleigh Scout</b> (bicicleta) R26\n   2u × $150000\n\n2. <b>Bell Casco</b> (accesorio)\n   3u × $15000\n\n3. <b>Bell Luz</b> (accesorio)\n   3u × $15000\n\n' +
      '¿Dónde ingresan estos productos?\n\n💾 En Drive: <a href="https://d.invalid/1">página 1</a> · <a href="https://d.invalid/2">página 2</a> · <a href="https://d.invalid/3">página 3</a>');
    await j.toca('fprov_local');
    await j.toca('fprov_ok');
    assert.deepStrictEqual(compras(), [['Scout', '2', 'local', 'https://d.invalid/1'], ['Casco', '3', 'local', 'https://d.invalid/2'], ['Luz', '3', 'local', 'https://d.invalid/3']]);
    assert.match(j.texto(), /💾 Ver en Drive: <a href="https:\/\/d\.invalid\/1">1<\/a> · <a href="https:\/\/d\.invalid\/2">2<\/a> · <a href="https:\/\/d\.invalid\/3">3<\/a>$/);
  }],

  ['las paginas van en el orden en que las mando (no en el que llegaron)', async () => {
    await abrir([[bici()], [casco()]]);
    const [a, b] = album(2);
    await mandar(b, a);
    const pedidas = sim.llamadas.filter(l => /getFile$/.test(l.url)).map(l => l.body.file_id);
    assert.deepStrictEqual(pedidas, [a, b].map(x => x.message.photo[1].file_id));
  }],

  ['una pagina del album que no se lee se NOMBRA, con su motivo, y las otras se cargan', async () => {
    await abrir([[bici()], [], [casco()]]);
    await mandar(...album(3));
    assert.match(textos()[1], /^📄 <b>Leí 2 de 3 páginas\.<\/b>\n📦 <b>Detecté 2 producto\(s\):<\/b>/);
    assert.match(textos()[1], /3u × \$15000\n\n<b>Página 2:<\/b> ❌ No pude detectar productos\. Intentá con una foto más nítida\.[\s\S]*\n\n¿Dónde ingresan/);
    assert.match(textos()[1], /En Drive: <a href="[^"]*">página 1<\/a> · <a href="[^"]*">página 3<\/a>$/);
  }],

  ['en un album, lo que no se entendio de una pagina va con el numero de esa pagina; y si una no se pudo guardar en Drive, su producto va sin link (no con el de otra)', async () => {
    const j = await abrir([[bici()], [casco(), casco({ modelo: 'Luz', cantidad: '2 cajas' })]], ['https://d.invalid/1', null]);
    await mandar(...album(2));
    assert.match(textos()[1], /3u × \$15000\n\n<b>Página 2:<\/b> ⚠️ No cargué 1 renglón\(es\) porque no entendí la cantidad: Bell Luz \("2 cajas"\)/);
    assert.match(textos()[1], /En Drive: <a href="https:\/\/d\.invalid\/1">página 1<\/a>$/);
    await j.toca('fprov_local');
    await j.toca('fprov_ok');
    assert.deepStrictEqual(compras().map(f => f[3] || ''), ['https://d.invalid/1', '']);
  }],

  ['si no se lee ninguna, lo dice de cada una y sigue esperando la foto', async () => {
    const j = await abrir([[], [], [casco()]]);
    await mandar(...album(2));
    assert.match(textos()[1], /^<b>Página 1:<\/b> ❌ No pude detectar[\s\S]*\n\n<b>Página 2:<\/b> ❌ No pude detectar/);
    assert.doesNotMatch(textos()[1], /sigue igual/);
    assert.strictEqual(estado(), 'FACT_PROV_WAIT');
    await mandar(foto());
    assert.match(j.texto(), /^📦 <b>Detecté 1 producto\(s\):<\/b>/);
  }],

  ['una foto DESPUES de la vista previa se suma a la carga (y el boton de la vista vieja ya no guarda la lista incompleta)', async () => {
    const j = await abrir([[bici()], [casco()]], ['https://d.invalid/1', 'https://d.invalid/2']);
    await mandar(foto());
    assert.match(j.texto(), /^📦 <b>Detecté 1 producto\(s\):<\/b>/);
    const viejo = j.crudos().find(b => b.startsWith('fprov_local'));
    await mandar(foto());
    assert.match(j.texto(), /^➕ <b>Sumé 1 producto\(s\) a la carga que tenías abierta\.<\/b>\n📦 <b>Ahora tiene 2 producto\(s\):<\/b>\n\n1\. <b>Raleigh Scout<\/b>[\s\S]*2\. <b>Bell Casco<\/b>[\s\S]*¿Dónde ingresan estos productos\?/);
    await j.tocaCrudo(viejo);
    assert.match(j.texto(), /Ese botón es de otra carga/);
    await j.toca('fprov_galpon');
    await j.toca('fprov_ok');
    assert.deepStrictEqual(compras(), [['Scout', '2', 'galpon', 'https://d.invalid/1'], ['Casco', '3', 'galpon', 'https://d.invalid/2']]);
  }],

  ['y despues de elegir donde: se suma y vuelve a preguntar donde', async () => {
    const j = await abrir([[bici()], [casco()]]);
    await mandar(foto());
    await j.toca('fprov_local');
    await mandar(foto());
    assert.match(j.texto(), /^➕ <b>Sumé 1 producto\(s\)[\s\S]*¿Dónde ingresan/);
    assert.strictEqual(estado(), 'FACT_PROV_UBIC');
    assert.strictEqual(datos().productos.length, 2);
  }],

  ['si la foto que se quiso sumar no se lee, la carga abierta sigue igual y sus botones andan', async () => {
    const j = await abrir([[bici()], []]);
    await mandar(foto());
    const deAntes = j.crudos().find(b => b.startsWith('fprov_local'));
    await mandar(foto());
    assert.match(j.texto(), /^❌ No pude detectar productos[\s\S]*\n\nLa carga que tenés abierta sigue igual \(1 producto\(s\)\): usá los botones de su mensaje\.$/);
    await j.tocaCrudo(deAntes);
    assert.match(j.texto(), /Confirmar carga en local/);
  }],

  ['dos fotos sueltas rapidas no se pisan: van de a una y la segunda se suma', async () => {
    const j = await abrir([[bici()], [casco()]]);
    await mandar(foto(), foto());
    assert.deepStrictEqual(datos().productos.map(p => p.modelo), ['Scout', 'Casco']);
    assert.match(j.texto(), /^➕ <b>Sumé 1/);
  }],

  ['la MISMA foto dos veces no se suma otra vez; y un album que trae una repetida suma solo la nueva y lo dice', async () => {
    const j = await abrir([[bici()], [casco()]]);
    const una = foto();
    await mandar(una);
    await mandar(foto({ photo: una.message.photo }));
    assert.strictEqual(j.texto(), 'ℹ️ Eso ya está en la carga que tenés abierta: no lo sumé otra vez. Usá los botones de su mensaje.');
    assert.strictEqual(pedidos, 1);
    const [a, b] = album(2);
    a.message.photo = una.message.photo;
    await mandar(a, b);
    assert.match(j.texto(), /^➕ <b>Sumé 1 producto\(s\)[\s\S]*ℹ️ 1 archivo\(s\) ya estaban en la carga: no los sumé otra vez\.\n\n¿Dónde/);
    assert.strictEqual(datos().productos.length, 2);
    await mandar(foto({ photo: una.message.photo }));
    assert.match(j.texto(), /^ℹ️ Eso ya está en la carga/, 'la primera se sigue recordando despues de sumar otra');
  }],

  ['una que no se pudo leer se puede mandar de nuevo (no cuenta como repetida)', async () => {
    const j = await abrir([[bici()], [], [casco()]]);
    await mandar(foto());
    const mala = foto();
    await mandar(mala);
    await mandar(foto({ photo: mala.message.photo }));
    assert.match(j.texto(), /^➕ <b>Sumé 1/);
    assert.doesNotMatch(j.texto(), /ya estaban/);
  }],

  ['otra foto de la misma pagina (otro archivo, los mismos productos): se suma pero avisa', async () => {
    const j = await abrir([[bici(), casco()], [casco()], [casco({ cantidad: 4 })]]);
    await mandar(foto());
    assert.doesNotMatch(j.texto(), /misma página/);
    await mandar(foto());
    assert.match(j.texto(), /⚠️ Todo lo que leí ahora ya estaba en la carga: fijate que no sea la misma página dos veces\./);
    await mandar(foto());
    assert.doesNotMatch(j.texto(), /misma página/);
  }],

  ['si mientras la lee CANCELA (o cancela y abre OTRA), lo dice y no revive ni mezcla la carga', async () => {
    const j = await abrir([[bici()], [casco()]]);
    const cerrada = '⚠️ Terminé de leer, pero esa carga ya está cerrada: no guardé estos productos. Si faltan, cargalos en una carga nueva.';
    alPedir = () => { sesionDe(yo).estado = ''; };
    await mandar(foto());
    assert.strictEqual(j.texto(), cerrada);
    assert.strictEqual(estado(), '');
    await j.toca('fact_prov_foto');
    alPedir = enSesion({ factura: 'otra' });
    await mandar(foto());
    assert.strictEqual(j.texto(), cerrada);
    assert.strictEqual(estado(), 'FACT_PROV_WAIT');
  }],

  ['si la carga se cerro antes de que le toque el turno, ni la lee', async () => {
    const j = await abrir([[bici()], [casco()]]);
    alPedir = () => { sesionDe(yo).estado = ''; };
    await mandar(foto(), foto());
    assert.strictEqual(pedidos, 1);
    assert.strictEqual(j.texto(), '⚠️ Esa carga ya está cerrada: no leí el archivo. Si falta, mandalo en una carga nueva.');
  }],

  ['si la carga ya se esta guardando, la foto que termina de leerse no la pisa', async () => {
    const j = await abrir([[bici()], [casco()]]);
    await mandar(foto());
    await j.toca('fprov_local');
    alPedir = enSesion({ op: { id: 'OP-1' } });
    await mandar(foto());
    assert.match(j.texto(), /ya está cerrada: no guardé/);
    assert.strictEqual(estado(), 'FACT_PROV_CONF');
  }],

  ['ni la pisa si hay una operacion de esa persona haciendose en este momento (todavia sin anotar en la sesion)', async () => {
    const j = await abrir([[bici()], [casco()]]);
    await mandar(foto());
    let soltar;
    alPedir = () => { soltar = reservar(UID, 'una prueba'); };
    try { await mandar(foto()); } finally { soltar(); }
    assert.match(j.texto(), /ya está cerrada: no guardé/);
    assert.deepStrictEqual(datos().productos.map(p => p.modelo), ['Scout']);
  }],

  ['el album se da por completo cuando deja de llegar (no a la primera), es de cada persona, y una foto que llega tarde no se pierde', async () => {
    const relojes = [], real = global.setTimeout;
    global.setTimeout = (fn, ms) => { relojes.push([fn, ms]); };
    try {
      const una = { message_id: 1, media_group_id: 'G' }, dos = { message_id: 2, media_group_id: 'G' }, tarde = { message_id: 3, media_group_id: 'G' };
      let listas = null;
      juntar('A', una).then(f => { listas = f; });
      const segunda = juntar('A', dos), deOtro = juntar('B', { message_id: 9, media_group_id: 'G' });
      assert.deepStrictEqual(relojes.map(r => r[1]), [1500, 1500, 1500]);
      relojes[0][0]();
      await Promise.resolve();
      assert.strictEqual(listas, null, 'llego otra despues: se sigue esperando');
      relojes[1][0]();
      assert.strictEqual(await segunda, null);
      assert.deepStrictEqual([...listas], [una, dos]);
      relojes[2][0]();
      assert.deepStrictEqual((await deOtro).map(m => m.message_id), [9]);
      const otra = juntar('A', tarde);
      relojes[3][0]();
      assert.deepStrictEqual([...await otra], [tarde], 'la que llega tarde se atiende sola');
    } finally { global.setTimeout = real; }
  }],

  ['la lectura lenta de una persona no hace esperar a otra', async () => {
    const una = persona('administrador'), dos = persona('administrador'), dichos = [];
    await sim.planilla({ USUARIOS: [una, dos], SESIONES: [sesion(una, 'FACT_PROV_WAIT', { factura: 'a' }), sesion(dos, 'FACT_PROV_WAIT', { factura: 'b' })] });
    let seguir;
    const voz = (quien, espera) => ({ decir: async () => { dichos.push(quien); await espera; }, guardar: async () => {} });
    const lenta = recibirPagina(String(una.telegram_id), foto().message, 'no-es-la-suya', voz('lenta', new Promise(r => { seguir = r; })));
    const otra = recibirPagina(String(dos.telegram_id), foto().message, 'no-es-la-suya', voz('la otra', null));
    for (let i = 0; i < 20; i++) await Promise.resolve();
    seguir();   // (se suelta antes de mirar: si esperara, la prueba falla en vez de colgarse)
    const primeros = [...dichos];
    await Promise.all([lenta, otra]);
    assert.deepStrictEqual(primeros, ['lenta', 'la otra']);
  }],

  ['una foto SIN ninguna carga abierta se contesta (una sola vez por album) y ofrece abrirla', async () => {
    const j = await abrir([[bici()]]);
    await mandar(foto());
    await j.toca('fprov_local');
    await j.toca('fprov_ok');
    sim.telegram.enviados.length = 0;
    await mandar(...album(2));
    assert.deepStrictEqual(textos(), ['📷 No tengo ninguna carga abierta que espere un archivo: no lo usé. Si es de una factura de proveedor, tocá el botón y mandámelo de nuevo.']);
    assert.deepStrictEqual(j.botones(), ['fact_prov_foto', 'main_menu']);
    await mandar(sim.mensaje(UID, { document: { file_id: 'd', mime_type: 'application/pdf' } }));
    assert.strictEqual(textos().length, 2);
    await mandar(sim.mensaje(UID, { sticker: { file_id: 's' } }));
    assert.strictEqual(textos().length, 2, 'un sticker, como siempre: nada');
  }],

  ['(solo a quien puede cargar facturas: a un operador, como siempre, nada)', async () => {
    entra('operador');
    await sim.planilla({ USUARIOS: [yo], STOCK: [] });
    await mandar(foto());
    assert.deepStrictEqual(textos(), []);
  }],

  ['a una carga ESCRITA A MANO tambien se le puede sumar una foto', async () => {
    const j = await abrir([[casco()]], ['https://d.invalid/1']);
    await j.toca('fact_prov_texto');
    await j.dice('bicicleta, Raleigh, Scout, 2, 150000, 26');
    await mandar(foto());
    await j.toca('fprov_local');
    await j.toca('fprov_ok');
    assert.deepStrictEqual(compras(), [['Scout', '2', 'local', ''], ['Casco', '3', 'local', 'https://d.invalid/1']]);
    assert.match(j.texto(), /💾 <a href="https:\/\/d\.invalid\/1">Ver factura en Drive<\/a>$/);
  }],

  ['la IA dice "espera" (429) en la pagina 2 de un album: espera lo que pide y sigue; en una foto sola avisa, como siempre', async () => {
    const j = await abrir([[bici()], limite('7'), limite(), [casco()], limite('7')]);
    assert.deepStrictEqual(await esperasDe(() => mandar(...album(2))), [7000, 60000]);
    assert.match(textos()[1], /Leí las 2 páginas/);
    assert.deepStrictEqual(await esperasDe(() => mandar(foto())), []);
    assert.match(j.texto(), /La IA está con muchos pedidos a la vez/);
    assert.strictEqual(pedidos, 5);
  }],

  ['y si despues de esperar dos veces sigue igual, esa pagina queda nombrada (una espera larguisima se corta en un minuto)', async () => {
    await abrir([[bici()], limite('900'), limite('0'), limite('7')]);
    assert.deepStrictEqual(await esperasDe(() => mandar(...album(2))), [60000, 60000]);
    assert.strictEqual(pedidos, 4);
    assert.match(textos()[1], /Leí 1 de 2 páginas[\s\S]*<b>Página 2:<\/b> 📄 La IA está con muchos pedidos/);
  }],

  ['otro error de la IA en un album no espera nada', async () => {
    await abrir([[bici()], new Error('se corto')]);
    assert.deepStrictEqual(await esperasDe(() => mandar(...album(2))), []);
    assert.strictEqual(pedidos, 2);
    assert.match(textos()[1], /<b>Página 2:<\/b> ❌ Error IA: se corto/);
  }],

  ['las paginas de un PDF que no trajeron texto se dicen con su numero', () => {
    assert.strictEqual(avisoDeHojas([]), '');
    assert.strictEqual(avisoDeHojas([2]), '\n\n⚠️ No pude leer la página 2 del PDF (casi no trae texto: parece escaneada). Mandame una foto de esa página y la sumo a esta carga.');
    assert.strictEqual(avisoDeHojas([1, 3, 4]), '\n\n⚠️ No pude leer las páginas 1, 3 y 4 del PDF (casi no traen texto: parecen escaneadas). Mandame una foto de cada una y las sumo a esta carga.');
  }],
]);
