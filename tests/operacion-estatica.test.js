'use strict';
// FRENO ESTATICO de LA OPERACION (ronda 5 de la auditoria del stock, 24/11/2026; decision del director): en lib/handlers.js, toda rama que ESCRIBE en la planilla
// (altas, movimientos, productos nuevos, ventas, facturas, traslados, rechazos, usuarios, compras, fotos) pasa por conOperacion (lib/operacion.js), y la toma
// es lo PRIMERO que espera: antes solo puede haber awaits que terminan en return (un aviso de "no es esta venta"). Sin esto, un doble toque escribia dos veces
// (sondas Z1 y Z1c del revisor r5). Las excepciones, con su porque, estan abajo. Lee el codigo, no corre el bot. Correr desde bot-node:  node tests/correr.js operacion-estatica
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ESCRIBE = /\b(appendRow|altaUnica|venderEnFila|cerrarVenta|hacerTraslado|vaciarFila|rechazarMovimiento|aprobarMovimiento|resolverVenta|guardarCompras|guardarFoto|agregarUsuario)\(|\bupsertRow\('(?!SESIONES)/;
// Las ramas que escriben SIN sesion que tomar: lo que decide esta en la planilla (o en la venta retenida) y corre en la fila del producto; repetirlas no escribe dos veces
const SIN_OPERACION = [
  [/^\s*if \(!user && userId === ADMIN_ID\)/, 'el alta del admin la primera vez que escribe: no hay confirmacion'],
  [/^\s*if \(cb\.startsWith\('apr_'\)\)/, 'aprobar: relee la planilla en la fila del producto ("ya fue aprobado")'],
  [/^\s*if \(cb\.startsWith\('factok_'\)\)/, 'marcar una factura realizada: poner "SI" dos veces es lo mismo'],
  [/^\s*if \(cb\.startsWith\('vver_'\)\)/, 'revisar una venta a verificar: la venta retenida y la marca de su hora en STOCK, en la fila del producto'],
];

/** Las ramas de primer nivel de processUpdate ("  if (...)") y las funciones de ayuda declaradas a ese nivel ("  async function x"): { cabeza, renglones, desde }. */
function ramas(codigo) {
  const r = codigo.replace(/\r\n/g, '\n').split('\n');
  const salida = [];
  for (let i = 0; i < r.length; i++) {
    if (!/^ {2}(if \(|async function )/.test(r[i])) continue;
    if (!/\{\s*(\/\/.*)?$/.test(r[i])) { salida.push({ cabeza: r[i], renglones: [r[i]], desde: i + 1 }); continue; }   // (de un renglon)
    let j = i + 1;
    while (j < r.length && !/^ {2}\}/.test(r[j])) j++;
    salida.push({ cabeza: r[i], renglones: r.slice(i, j + 1), desde: i + 1 });
  }
  return salida;
}

/** Lo que esta mal en ese codigo: [] si toda rama que escribe pasa por conOperacion. */
function problemas(codigo) {
  const malos = [];
  const funciones = [];
  for (const b of ramas(codigo)) {
    const fn = /^ {2}async function (\w+)/.exec(b.cabeza);
    if (fn) { if (b.renglones.some(l => ESCRIBE.test(l))) funciones.push(fn[1]); continue; }
    if (!b.renglones.some(l => ESCRIBE.test(l)) || SIN_OPERACION.some(([re]) => re.test(b.cabeza))) continue;
    const k = b.renglones.findIndex(l => /\bconOperacion\(/.test(l));
    if (k < 0) { malos.push(`renglon ${b.desde}: escribe sin conOperacion: ${b.cabeza.trim()}`); continue; }
    b.renglones.slice(0, k).forEach((l, n) => {
      if (/\bawait\b/.test(l) && !/\breturn\b/.test(l)) malos.push(`renglon ${b.desde + n}: un await ANTES de tomar la operacion: ${l.trim()}`);
      if (ESCRIBE.test(l)) malos.push(`renglon ${b.desde + n}: escribe ANTES de tomar la operacion: ${l.trim()}`);
    });
  }
  // una funcion de ayuda que escribe solo se llama adentro de conOperacion
  const lineas = codigo.replace(/\r\n/g, '\n').split('\n');
  for (const f of funciones)
    lineas.forEach((l, n) => { if (new RegExp(`\\b${f}\\(`).test(l) && !/^ {2}async function /.test(l) && !/\bconOperacion\(/.test(l)) malos.push(`renglon ${n + 1}: ${f} (escribe) fuera de conOperacion`); });
  return malos;
}

const HANDLERS = fs.readFileSync(path.join(__dirname, '..', 'lib', 'handlers.js'), 'utf8');
const pruebas = [
  ['lib/handlers.js: toda rama que escribe toma LA OPERACION antes de su primer await (salvo las de la lista, con su porque)', () => {
    assert.deepStrictEqual(problemas(HANDLERS), []);
    const tomadas = ramas(HANDLERS).filter(b => b.renglones.some(l => /\bconOperacion\(/.test(l))).length;
    assert.ok(tomadas >= 13, `las confirmaciones que escriben (${tomadas})`);
  }],
  ['el freno frena: una rama que escribe sin la operacion, un await antes, una escritura antes, una ayuda llamada afuera', () => {
    const malo = [
      "  if (cb === 'x_ok' && estado === 'X') {", "    await appendRow('VENTAS_ACCESORIOS', {});", '    return;', '  }',
      "  if (cb === 'y_ok' && estado === 'Y') {", '    await tgSend(chatId, "hola");', "    await conOperacion(userId, 'Y', avisarOp, () => appendRow('STOCK', {}));", '    return;', '  }',
      "  if (cb === 'z_ok' && estado === 'Z') {", "    upsertRow('STOCK', {});", "    await conOperacion(userId, 'Z', avisarOp, () => 1);", '  }',
      "  if (cb === 'w_ok') { await guardarFoto({}); return; }",
      '  async function guardarFoto(d) {', "    await upsertRow('STOCK', d);", '  }',
      "  if (cb === 'v_ok') { await conOperacion(userId, 'V', avisarOp, () => guardarFoto({})); return; }",
      "  if (cb.startsWith('apr_')) {", "    await aprobarMovimiento(x);", '  }',
      "  if (cb === 'nada') { await tgSend(chatId, 'hola'); return; }",
    ].join('\n');
    const p = problemas(malo);
    assert.strictEqual(p.length, 5, p.join('\n'));
    assert.match(p[0], /^renglon 1: escribe sin conOperacion/);
    assert.match(p[1], /^renglon 6: un await ANTES/);
    assert.match(p[2], /^renglon 11: escribe ANTES/);
    assert.match(p[3], /^renglon 14: escribe sin conOperacion/);
    assert.match(p[4], /^renglon 14: guardarFoto \(escribe\) fuera de conOperacion/);
  }],
];

let ok = 0;
for (const [nombre, fn] of pruebas) {
  try { fn(); ok++; console.log('  ok  ' + nombre); } catch (e) { console.error(`  FALLO  ${nombre}\n    ${e.message}`); }
}
console.log(`\n${ok} tests OK${ok < pruebas.length ? `, ${pruebas.length - ok} FALLARON` : ''}`);
process.exit(ok === pruebas.length ? 0 : 1);
