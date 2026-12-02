'use strict';
// CORRER TODAS LAS PRUEBAS DEL BOT DE LA BICICLETERIA, de a varias a la vez, sin red (la planilla y Telegram son de mentira: tests/simulador.js).
//   node tests/correr.js                      -> todas; imprime las que fallan y termina con 1 si alguna fallo
//   node tests/correr.js ventas               -> solo las que tengan eso en el nombre
//   node tests/correr.js --cobertura          -> todas, medidas con c8: lineas y decisiones por archivo (server.js y lib/); termina con 1 si
//                                                algo no esta al 100 % (es la regla del bot, igual que en Pandora). Se puede sumar un filtro.
//   node tests/correr.js --cobertura --detalle lib/handlers.js
//                                             -> ademas, de ese archivo (texto de su ruta), los renglones sin probar y cada decision sin recorrer
// c8 esta instalado global (npm i -g c8). No hay dependencias nuevas: este archivo solo usa lo que trae node.
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const DIR = __dirname;
const RAIZ = path.join(DIR, '..');
const TOPE_SUITE_S = 60;   // una suite que tarda mas es una falla (un bucle, o una prueba que se fue de mambo)

/** Las suites (tests/*.test.js) que tienen `filtro` en el nombre, en orden. */
function listarSuites(filtro) {
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.test.js') && (!filtro || f.includes(filtro))).sort();
}

/** Corre una suite en un proceso aparte. Devuelve { suite, ok, salida, ms }. */
function correrSuite(suite) {
  return new Promise((resolver) => {
    const ini = Date.now();
    let salida = '';
    const hijo = cp.spawn(process.execPath, [path.join(DIR, suite)], { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'] });
    hijo.stdout.on('data', (d) => { salida += d; });
    hijo.stderr.on('data', (d) => { salida += d; });
    const reloj = setTimeout(() => { salida += `\nTardo mas de ${TOPE_SUITE_S} s: se cortó.`; hijo.kill(); }, TOPE_SUITE_S * 1000);
    hijo.on('close', (codigo) => {
      clearTimeout(reloj);
      resolver({ suite, ok: codigo === 0 && /\d+ tests OK/.test(salida) && !/FALLARON/.test(salida), salida, ms: Date.now() - ini });
    });
  });
}

/** Corre todas con `aLaVez` procesos. Devuelve { suites, tests, fallas: [{ suite, salida }], ms }. */
async function correrTodas(filtro, aLaVez = Math.max(2, Math.min(6, os.cpus().length - 2))) {
  const ini = Date.now();
  const cola = listarSuites(filtro);
  const resultados = [];
  async function obrero() {
    while (cola.length) resultados.push(await correrSuite(cola.shift()));
  }
  await Promise.all(Array.from({ length: aLaVez }, obrero));
  const tests = resultados.reduce((n, r) => n + Number((r.salida.match(/(\d+) tests OK/) || [0, 0])[1]), 0);
  return { suites: resultados.length, tests, fallas: resultados.filter((r) => !r.ok), ms: Date.now() - ini };
}

/** Lo que va a pantalla al terminar. */
function resumen({ suites, tests, fallas, ms }) {
  const lineas = fallas.map((f) => `\nFALLO ${f.suite}\n${f.salida.split('\n').slice(-25).join('\n')}`);
  lineas.push(`\n${suites} suites, ${tests} pruebas, ${fallas.length} con falla (${(ms / 1000).toFixed(1)} s)`);
  return lineas.join('\n');
}

// ── La medicion con c8 ─────────────────────────────────────────────────────────────────────────────────────
// c8 mide por V8: "lineas" son los renglones que corrieron y "decisiones" cada camino de un if, un ?:, un || o un ??
// (el pedazo de codigo que corre si se toma ese camino). Los dos tienen que estar al 100 % en server.js y lib/.
function comandoC8() {
  const global = path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'c8', 'bin', 'c8.js');
  return fs.existsSync(global) ? [process.execPath, [global]] : ['npx', ['--yes', 'c8@12.0.0']];
}
/** De un archivo del reporte completo de c8: los renglones sin probar. */
function lineasSinProbar(cov) {
  const out = new Set();
  for (const [id, s] of Object.entries(cov.statementMap || {})) if (!cov.s[id]) for (let l = s.start.line; l <= s.end.line; l++) out.add(l);
  return [...out].sort((a, b) => a - b);
}
/** De un archivo del reporte completo de c8 y su texto: cada decision sin recorrer ({ renglon, col, codigo }). */
function decisionesSinRecorrer(cov, fuente) {
  const lineas = String(fuente).split(/\r?\n/), out = [];
  for (const [id, b] of Object.entries(cov.branchMap || {})) {
    (b.locations || [b.loc]).forEach((loc, i) => {
      if ((cov.b[id] || [])[i] > 0) return;
      const { start: s, end: e } = loc;
      const pedazo = s.line === e.line ? lineas[s.line - 1].slice(s.column, e.column) : `${lineas[s.line - 1].slice(s.column)} …`;
      out.push({ renglon: s.line, col: s.column + 1, codigo: pedazo.replace(/\s+/g, ' ').trim().slice(0, 110) });
    });
  }
  return out.sort((a, b) => a.renglon - b.renglon || a.col - b.col);
}
const rel = (f) => path.relative(RAIZ, f).split('\\').join('/');
const pct = (c, t) => (t ? (100 * c) / t : 100).toFixed(1).replace('.', ',');

function medir(filtro, detalle) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bici-cov-'));
  const [exe, pre] = comandoC8();
  const args = [...pre, '--all', '--reporter=json', '--reporter=json-summary', '--reports-dir', path.join(tmp, 'informe'), '--temp-directory', path.join(tmp, 'tmp'),
    '--include', 'lib/**', '--include', 'server.js', process.execPath, path.join(DIR, 'correr.js'), ...(filtro ? [filtro] : [])];
  const r = cp.spawnSync(exe, args, { cwd: RAIZ, encoding: 'utf8', timeout: 900000, maxBuffer: 1 << 26, shell: exe === 'npx' });
  try {
    const salida = String(r.stdout);
    console.log(salida.split('\n').filter((l) => /suites, \d+ pruebas|^FALLO /.test(l)).join('\n'));
    const resumenC8 = JSON.parse(fs.readFileSync(path.join(tmp, 'informe', 'coverage-summary.json'), 'utf8'));
    const completo = JSON.parse(fs.readFileSync(path.join(tmp, 'informe', 'coverage-final.json'), 'utf8'));
    let bien = r.status === 0;
    console.log('\nArchivo              Lineas        Decisiones      Funciones');
    for (const [f, v] of Object.entries(resumenC8)) {
      if (f === 'total') continue;
      const l = v.lines, b = v.branches, fn = v.functions;
      if (l.covered < l.total || b.covered < b.total || fn.covered < fn.total) bien = false;
      console.log(`${rel(f).padEnd(20)} ${`${pct(l.covered, l.total)} % (${l.covered}/${l.total})`.padEnd(18)}${`${pct(b.covered, b.total)} % (${b.covered}/${b.total})`.padEnd(18)}${pct(fn.covered, fn.total)} %`);
    }
    const t = resumenC8.total;
    console.log(`TOTAL                ${pct(t.lines.covered, t.lines.total)} % de lineas · ${pct(t.branches.covered, t.branches.total)} % de decisiones (${t.branches.covered}/${t.branches.total})`);
    for (const [f, cov] of Object.entries(completo)) {
      if (!detalle || !rel(f).includes(detalle)) continue;
      console.log(`\n${rel(f)}: renglones sin probar: ${lineasSinProbar(cov).join(', ') || 'ninguno'}`);
      for (const d of decisionesSinRecorrer(cov, fs.readFileSync(f, 'utf8'))) console.log(`  decision sin recorrer ${d.renglon}:${d.col}  ${d.codigo}`);
    }
    return bien ? 0 : 1;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/** El filtro de los argumentos: el primero que no es una opcion ni el archivo que sigue a --detalle (sin --detalle, nada se descarta). */
function filtroDe(argv) {
  const iDet = argv.indexOf('--detalle');
  return argv.find((a, i) => !a.startsWith('--') && (iDet < 0 || i !== iDet + 1));
}

async function principal(argv) {
  const iDet = argv.indexOf('--detalle');
  const detalle = iDet >= 0 ? argv[iDet + 1] : '';
  const filtro = filtroDe(argv);
  // (c8 vuelve a llamar a este mismo archivo: sus procesos hijos heredan la medicion)
  if (argv.includes('--cobertura') && !process.env.NODE_V8_COVERAGE) return medir(filtro, detalle);
  const res = await correrTodas(filtro);
  console.log(resumen(res));
  return res.fallas.length || !res.suites ? 1 : 0;
}

if (require.main === module) principal(process.argv.slice(2)).then((c) => process.exit(c));
module.exports = { filtroDe, listarSuites, correrSuite, correrTodas, resumen, lineasSinProbar, decisionesSinRecorrer };
