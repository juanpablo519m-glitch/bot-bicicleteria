'use strict';
// La carga abierta de una factura de proveedor (lib/factura-carga.js): lo que antes se escapaba de las pruebas de factura-fotos.test.js. Una foto sola, las marcas de
// las cargas anteriores, los botones del aviso "no tengo ninguna carga abierta" y los links de Drive de lo guardado. Sin red; datos de mentira.
// Correr desde bot-node:  node tests/correr.js factura-carga-vivos
const { sim, assert, persona, como, sesionDe } = require('./ayudas');
const axios = require('axios');
const { processUpdate } = require('../lib/handlers');
const { linksGuardados } = require('../lib/factura-carga');

let yo, UID;
const casco = o => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 3, precio_unitario: '15000', rodado: '', ...o });

// Lo que contesta la IA a cada pedido, en orden, y el link de Drive de cada archivo.
let ia = [], drive = [];
Object.defineProperty(sim.telegram, 'ocr', { get: () => JSON.stringify(ia.shift()) });
const postReal = axios.post;
axios.post = async (url, ...resto) => {
  const r = await postReal(url, ...resto);
  if (!url.includes('/upload/drive') || !drive.length) return r;
  return { data: { id: 'x', webViewLink: drive.shift() } };
};

let n = 0;
const foto = () => sim.mensaje(UID, { photo: [{ file_id: 'chica' }, { file_id: `v${++n}`, file_unique_id: `vu${n}` }] });
async function mandar(...updates) {
  let listo = false;
  const todos = Promise.all(updates.map(u => processUpdate(u))).finally(() => { listo = true; });
  while (!listo) { await sim.esperarRed(); await sim.correrDiferidos(); }
  await todos;
}
async function abrir(respuestas, links = []) {
  yo = persona('administrador'); UID = String(yo.telegram_id);
  const j = como(yo);
  await sim.planilla({ USUARIOS: [yo], STOCK: [], COMPRAS: [] });
  [ia, drive] = [respuestas, links];
  await j.toca('fact_prov_foto');
  sim.telegram.enviados.length = 0;
  return j;
}
const textos = () => sim.mensajesA(UID).map(m => m.text);
const datos = () => JSON.parse(sesionDe(yo).datos);

sim.correr([
  ['UNA foto sola: la vista previa empieza con "Detecté", lo que no se entendio va en su renglon sin prefijo de pagina, y el link de Drive es uno solo', async () => {
    await abrir([[casco(), casco({ modelo: 'Luz', cantidad: '2 cajas' })]], ['https://d.invalid/1']);
    await mandar(foto());
    assert.strictEqual(textos()[0], '🔍 Analizando con IA...');
    assert.strictEqual(textos()[1],
      '📦 <b>Detecté 1 producto(s):</b>\n\n1. <b>Bell Casco</b> (accesorio)\n   3u × $15000\n\n' +
      '⚠️ No cargué 1 renglón(es) porque no entendí la cantidad: Bell Luz ("2 cajas"). Si van, cargalos a mano.\n\n' +
      '¿Dónde ingresan estos productos?\n\n💾 <a href="https://d.invalid/1">Factura guardada en Drive</a>');
  }],

  ['varios avisos juntos van uno debajo del otro, cada uno con su renglon en blanco, sin nada en el medio', async () => {
    await abrir([[casco()], [casco(), casco({ modelo: 'Luz', cantidad: '2 cajas' })]]);
    await mandar(foto());
    await mandar(foto());
    assert.match(textos().at(-1), /\n\n⚠️ No cargué 1 renglón\(es\) porque no entendí la cantidad: Bell Luz \("2 cajas"\)\. Si van, cargalos a mano\.\n\n⚠️ Todo lo que leí ahora ya estaba en la carga: fijate que no sea la misma página dos veces\.\n\n¿Dónde ingresan estos productos\?/);
  }],

  ['DOS paginas con su link cada una: la vista previa nombra las dos (no solo la primera)', async () => {
    await abrir([[casco()], [casco({ modelo: 'Luz' })]], ['https://d.invalid/1', 'https://d.invalid/2']);
    const a = sim.mensaje(UID, { photo: [{ file_id: 'c' }, { file_id: 'va', file_unique_id: 'vua' }], media_group_id: 'alb-vivos' });
    const b = sim.mensaje(UID, { photo: [{ file_id: 'c' }, { file_id: 'vb', file_unique_id: 'vub' }], media_group_id: 'alb-vivos' });
    await mandar(a, b);
    assert.match(textos()[1], /💾 En Drive: <a href="https:\/\/d\.invalid\/1">página 1<\/a> · <a href="https:\/\/d\.invalid\/2">página 2<\/a>$/);
  }],

  ['al cambiar donde ingresa, la carga anterior queda sola en "antes" (no hay una marca inventada)', async () => {
    const j = await abrir([[casco()]]);
    await mandar(foto());
    await j.toca('fprov_local');
    const primera = datos().carga;
    assert.ok(primera, 'la carga tiene su marca');
    await j.toca('fprov_galpon');
    assert.deepStrictEqual(datos().antes, [primera]);
    assert.notStrictEqual(datos().carga, primera);
  }],

  ['una foto sin ninguna carga abierta se contesta con sus dos botones: "📷 Cargar factura" y "🏠 Menú"', async () => {
    const j = await abrir([]);
    await j.toca('main_menu');
    sim.telegram.enviados.length = 0;
    await mandar(foto());
    assert.match(textos()[0], /^📷 No tengo ninguna carga abierta/);
    assert.deepStrictEqual(j.crudosConTexto().map(b => [b.text, b.callback_data]), [['📷 Cargar factura', 'fact_prov_foto'], ['🏠 Menú', 'main_menu']]);
  }],

  ['los links de lo guardado: ninguno no dice nada; uno es "Ver factura en Drive"; dos o mas, numerados (el repetido cuenta una vez)', () => {
    assert.strictEqual(linksGuardados({ productos: [{}, {}], driveUrl: null }), '');
    assert.strictEqual(linksGuardados({ productos: [{ foto: 'https://d.invalid/1' }], driveUrl: 'https://d.invalid/1' }), '\n💾 <a href="https://d.invalid/1">Ver factura en Drive</a>');
    assert.strictEqual(linksGuardados({ productos: [{ foto: 'https://d.invalid/2' }], driveUrl: 'https://d.invalid/1' }),
      '\n💾 Ver en Drive: <a href="https://d.invalid/1">1</a> · <a href="https://d.invalid/2">2</a>');
    assert.strictEqual(linksGuardados({ productos: [{ foto: 'https://d.invalid/2' }, { foto: 'https://d.invalid/3' }], driveUrl: 'https://d.invalid/1' }),
      '\n💾 Ver en Drive: <a href="https://d.invalid/1">1</a> · <a href="https://d.invalid/2">2</a> · <a href="https://d.invalid/3">3</a>');
  }],
]);
