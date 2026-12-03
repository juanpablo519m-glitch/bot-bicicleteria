'use strict';
// Pruebas de lib/red-espera.js (03/12/2026): cada intento de conexión espera 10 s (Node cortaba la IPv4 a los 250 ms porque detrás venía la
// IPv6, sin ruta en el contenedor, y Telegram pasó a tardar 360-470 ms en conectar desde el servidor). Sin red.
// Correr desde bot-node:  node tests/correr.js red-espera
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');

const RAIZ = path.join(__dirname, '..');
const R = require('../lib/red-espera');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };

/** Un net de mentira: anota lo que se le pone y lo devuelve. */
const netFalso = () => { const n = { puesto: [], valor: 250 }; n.setDefaultAutoSelectFamilyAttemptTimeout = (ms) => { n.puesto.push(ms); n.valor = ms; }; n.getDefaultAutoSelectFamilyAttemptTimeout = () => n.valor; return n; };

t('la espera es de 10 s', () => assert.strictEqual(R.ESPERA_MS, 10000));

t('ponerEspera: la pone una vez, con ESPERA_MS por defecto, y devuelve lo que quedó', () => {
  const n = netFalso();
  assert.strictEqual(R.ponerEspera(undefined, n), 10000);
  assert.deepStrictEqual(n.puesto, [10000]);
  const m = netFalso();
  assert.strictEqual(R.ponerEspera(1234, m), 1234);
  assert.deepStrictEqual(m.puesto, [1234]);
});

t('cargarlo ya la pone en todo el proceso (el net de verdad)', () => {
  assert.strictEqual(require('net').getDefaultAutoSelectFamilyAttemptTimeout(), 10000);
});

/** En otro proceso: `node [-r ./lib/red-espera.js] <principal>` (cargarla antes, como hace server.js con su primer require): la espera de cada
 *  intento y si el programa es el principal. */
function enOtroProceso(conEspera) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'red-espera-bici-'));
  try {
    const principal = path.join(dir, 'principal.js');
    fs.writeFileSync(principal, "process.stdout.write('\\n@@' + JSON.stringify({ principal: require.main === module, espera: require('net').getDefaultAutoSelectFamilyAttemptTimeout() }));\n");
    const salida = execFileSync(process.execPath, [...(conEspera ? ['-r', './lib/red-espera.js'] : []), principal], { cwd: RAIZ, encoding: 'utf8', timeout: 30000 });
    return JSON.parse(salida.slice(salida.lastIndexOf('\n@@') + 3));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

t('sin la espera el corte de Node es el corto (250 ms en el Node 20 de la imagen; 500 en el de las PCs)', () => {
  const r = enOtroProceso(false);
  assert.ok(r.espera <= 500, JSON.stringify(r));
});

t('cargada antes que el programa: 10 s por intento y el programa sigue siendo el principal', () => {
  assert.deepStrictEqual(enOtroProceso(true), { principal: true, espera: 10000 });
});

t('server.js la carga PRIMERO, antes de cualquier otro require (Easypanel arranca con su propio comando: el CMD del Dockerfile no cuenta)', () => {
  const codigo = fs.readFileSync(path.join(RAIZ, 'server.js'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const pedidos = [...codigo.matchAll(/require\(\s*['"`]([^'"`]+)['"`]\s*\)/g)].map((m) => m[1]);
  assert.strictEqual(pedidos[0], './lib/red-espera');
  assert.match(fs.readFileSync(path.join(RAIZ, 'Dockerfile'), 'utf8'), /^COPY lib\/ \.\/lib\/$/m, 'lib/ entera en la imagen');
});

t('corre antes del bot: pide SOLO net y no lee variables ni claves', () => {
  const codigo = fs.readFileSync(path.join(RAIZ, 'lib', 'red-espera.js'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  assert.deepStrictEqual([...codigo.matchAll(/require\(\s*['"`]([^'"`]+)['"`]\s*\)/g)].map((m) => m[1]), ['net']);
  assert.doesNotMatch(codigo, /process\.env|token|clave|import\(/i);
});

console.log(`${ok} tests OK (red-espera)`);
