'use strict';
// EL GUARDIAN DE LAS CLAVES (18/11/2026): en la carpeta del bot no puede haber NINGUNA clave escrita. Este repo es PUBLICO y cada
// push se publica: el token del bot y la clave de Google estuvieron meses a la vista en scripts/ (4 archivos seguian en el HEAD).
// Las claves viven SOLO en las variables del servicio (Easypanel) y en el .env de cada PC (que git ignora y esta prueba saltea).
// Recorre todo menos node_modules, .git y los .env de verdad, y busca las FORMAS de clave conocidas. Si falla dice archivo y
// renglon, nunca el valor. Sin red. Correr desde bot-node:  node tests/sin-claves.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const RAIZ = path.join(__dirname, '..');
let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };

const FORMAS = [
  ['una clave privada (BEGIN ... PRIVATE KEY)', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['un token de bot de Telegram', /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/],
  ['una clave de Groq (gsk_)', /\bgsk_[A-Za-z0-9]{40,}\b/],
  ['una clave de Google (AIza)', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['un secreto de cliente de Google (GOCSPX-)', /\bGOCSPX-[A-Za-z0-9_-]{20,}\b/],
  ['un permiso de Google (refresh token 1//)', /(^|[^\w/])1\/\/[0-9A-Za-z_-]{40,}/],
];
const esEnvDeVerdad = (nombre) => nombre === '.env' || nombre.endsWith('.env');
function* archivos(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const ruta = path.join(dir, e.name);
    if (e.isDirectory()) yield* archivos(ruta);
    else if (!esEnvDeVerdad(e.name)) yield ruta;
  }
}
/** Los hallazgos de un texto: ['renglon 3: un token de bot de Telegram', ...] (nunca el valor). */
function hallazgos(texto) {
  const out = [];
  String(texto).split(/\r?\n/).forEach((renglon, i) => {
    for (const [que, forma] of FORMAS) if (forma.test(renglon)) out.push(`renglon ${i + 1}: ${que}`);
  });
  return out;
}

t('el buscador reconoce cada forma de clave (armadas aca, de mentira) y no se confunde con el codigo normal', () => {
  const letras = (n) => 'Ab3_'.repeat(Math.ceil(n / 4)).slice(0, n);
  const deMentira = [
    ['-----BEGIN', 'PRIVATE KEY-----'].join(' '), ['-----BEGIN RSA', 'PRIVATE KEY-----'].join(' '),
    `const BOT_TOKEN='${'1234567890'}:${letras(35)}';`, `GROQ_KEY='${'gsk'}_${'a1B2'.repeat(13)}'`, `${'AI'}za${letras(35)}`, `${'GOC'}SPX-${letras(28)}`, `refresh: "1/${'/'}${letras(60)}"`,
  ];
  for (const linea of deMentira) assert.strictEqual(hallazgos(`algo\n${linea}`).length, 1, linea.slice(0, 12));
  assert.match(hallazgos(`uno\ndos\n${deMentira[2]}`)[0], /^renglon 3: un token de bot de Telegram$/);
  const normal = ['const BOT_TOKEN = process.env.BOT_TOKEN;', 'const TG=`https://api.telegram.org/bot${BOT_TOKEN}`;', "ADMIN_ID: process.env.ADMIN_ID || '1234567890',",
    'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE/edit', "private_key: (process.env.SA_PRIVATE_KEY || '').replace(/x/g, 'y')", '12:30:45 hs, 1//2 = 0'];
  for (const linea of normal) assert.deepStrictEqual(hallazgos(linea), [], linea);
});

t('en la carpeta del bot no hay NINGUNA clave escrita (ni en lib, ni en tests, ni en scripts, ni en los archivos viejos de n8n)', () => {
  const malos = [];
  let revisados = 0;
  for (const f of archivos(RAIZ)) {
    revisados++;
    for (const h of hallazgos(fs.readFileSync(f, 'utf8'))) malos.push(`${path.relative(RAIZ, f).split(path.sep).join('/')} ${h}`);
  }
  assert.ok(revisados > 20, `se revisaron ${revisados} archivos: ¿esta bien la carpeta?`);
  assert.deepStrictEqual(malos, [], `HAY CLAVES ESCRITAS (este repo es PUBLICO). Que el archivo la lea de process.env y ROTAR la clave:\n  ${malos.join('\n  ')}`);
});

t('git ignora los .env y las llaves bajadas (asi no se suben por error), y no ignora lo que SI tiene que subir', () => {
  const ignorado = (ruta) => cp.spawnSync('git', ['check-ignore', '-q', '--no-index', ruta], { cwd: RAIZ }).status === 0;
  for (const ruta of ['.env', 'produccion.env', '.env.local', '.env.viejo', 'n8n-bicicleteria-0123456789ab.json', 'credentials.json', 'service-account.json', 'bot-sa.json', 'llave.pem', 'server.js.bak'])
    assert.strictEqual(ignorado(ruta), true, `${ruta} tendria que estar en .gitignore`);
  for (const ruta of ['server.js', 'lib/webhook-secreto.js', 'lib/config.js', 'tests/sin-claves.test.js', 'package.json', '.env.example', '.github/workflows/deploy.yml'])
    assert.strictEqual(ignorado(ruta), false, `${ruta} NO tendria que estar ignorado`);
});

console.log(`\n${ok} tests OK`);
