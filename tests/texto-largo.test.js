'use strict';
// UN MENSAJE QUE NO ENTRA EN TELEGRAM (auditoria del bot en uso, 21/12/2026, punto 7): Telegram rechaza lo que pasa de 4096 letras y el bot se quedaba callado (una factura
// de 100 renglones, al elegir Local o Galpon). Ahora sale en varios mensajes, cortado entre renglones, con los botones en el ultimo. Telegram es el de mentira.
const assert = require('assert');
const sim = require('./simulador');
const axios = require('axios');
const { persona, como } = require('./ayudas');
const { tgSend } = require('../lib/telegram');
const { enPartes, TOPE_LETRAS } = require('../lib/texto-largo');

// (el Telegram de mentira tambien rechaza un mensaje largo o vacio, como el de verdad)
const postSim = axios.post;
axios.post = async (url, cuerpo, ...x) => {
  if (url.endsWith('/sendMessage') && (cuerpo.text.length > 4096 || !cuerpo.text)) throw Object.assign(new Error('400'), { response: { status: 400, data: { description: 'Bad Request: message is too long' } } });
  return postSim(url, cuerpo, ...x);
};
const BOTONES = [[{ text: 'Si', callback_data: 'si' }]];

sim.correr([
  ['enPartes: lo que entra queda igual; lo que no, se corta entre renglones, sin perder ni uno', () => {
    assert.strictEqual(TOPE_LETRAS, 4096);
    assert.deepStrictEqual(enPartes('hola\nchau\n'), ['hola\nchau\n']);
    const justo = 'x'.repeat(4096);
    assert.deepStrictEqual(enPartes(justo), [justo]);
    assert.strictEqual(enPartes(`${justo}x`).length, 2);
    assert.deepStrictEqual(enPartes('aaa\nbbb', 7), ['aaa\nbbb'], 'lo que mide justo el tope no se parte');
    assert.deepStrictEqual(enPartes('aaa\nbbb\nccc', 8), ['aaa\nbbb', 'ccc']);
    assert.deepStrictEqual(enPartes('aaa\nbbb\nccc', 7), ['aaa\nbbb', 'ccc'], 'el renglon que termina justo en el tope entra');
    assert.deepStrictEqual(enPartes('aaa\nbbb\nccc', 6), ['aaa', 'bbb', 'ccc']);
    assert.deepStrictEqual(enPartes('aaa\n\n\nbbbbbb', 6), ['aaa\n\n', 'bbbbbb'], 'el pedazo que sigue arranca en su renglon');
    assert.deepStrictEqual(enPartes('aaaaaaa\n\n', 7), ['aaaaaaa'], 'nunca un mensaje vacio al final (se llevaria los botones)');
  }],

  ['enPartes: un renglon mas largo que el tope se corta a la fuerza (mejor partido que callado)', () => {
    assert.deepStrictEqual(enPartes('abcdefgh', 3), ['abc', 'def', 'gh']);
    assert.deepStrictEqual(enPartes('\nabcdef', 3), ['\nab', 'cde', 'f'], 'un renglon vacio adelante no es un corte');
    assert.deepStrictEqual(enPartes('abcdef\ngh', 4), ['abcd', 'ef', 'gh'], 'cortado a la fuerza, los renglones que siguen no se pegan');
  }],

  ['tgSend: los pedazos salen en orden, con los botones solo en el ultimo, y devuelve el ultimo', async () => {
    await sim.planilla({});
    const renglones = Array.from({ length: 300 }, (_, i) => `<b>renglon ${i}</b> con algo de texto`);
    const r = await tgSend(7, renglones.join('\n'), BOTONES);
    const van = sim.telegram.enviados;
    assert.ok(van.length > 1);
    assert.strictEqual(van.map(m => m.text).join('\n'), renglones.join('\n'));
    assert.deepStrictEqual(van.map(m => m.reply_markup), [...van.slice(1).map(() => undefined), { inline_keyboard: BOTONES }]);
    assert.ok(van.every(m => m.parse_mode === 'HTML' && m.chat_id === '7'));
    assert.strictEqual(r.ok, true);
  }],

  ['una factura de 120 productos: al elegir donde ingresan llega la lista entera, con el boton de guardar', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [], COMPRAS: [] });
    sim.telegram.ocr = JSON.stringify(Array.from({ length: 120 }, (_, i) => ({ tipo: 'accesorio', marca: 'Marca bastante larga', modelo: `Producto numero ${i}`, cantidad: 1, precio_unitario: '100', rodado: '' })));
    await j.toca('fact_prov_foto');
    await j.manda({ photo: [{ file_id: 'F' }] });
    sim.telegram.enviados.length = 0;
    await j.toca('fprov_local');
    const van = sim.mensajesA(jp.telegram_id), todo = van.map(m => m.text).join('\n');
    for (let i = 0; i < 120; i++) assert.ok(todo.includes(`Producto numero ${i} × 1`), `falta el ${i}`);
    assert.match(JSON.stringify(van[van.length - 1].reply_markup), /Guardar en Compras/);
  }],
]);
