'use strict';
// lib/sheets.js, CIMA DE STRYKER (01/12/2026): los valores que se mandan a la planilla (safeVal). Un numero con ceros adelante ("0045") se manda con un apostrofe delante para que Sheets
// no lo convierta en el numero 45; pero SOLO si todo el texto son digitos: una serie como "0045x" no se toca (la regla termina en la ultima cifra). Planilla de mentira, datos inventados.
// Correr desde bot-node:  node tests/correr.js cima-bici-sheets-valores
const { sim, assert } = require('./ayudas');
const S = require('../lib/sheets');

/** Lo que se le manda a Google al escribir la fecha de una venta nueva: el valor tal cual sale por la red (el simulador le saca el apostrofe al guardarlo). */
async function valorEnviado(valor) {
  await sim.planilla({ VENTAS_ACCESORIOS: [] });
  sim.llamadas.length = 0;
  await S.appendRow('VENTAS_ACCESORIOS', { fecha: valor, nombre: 'Cliente de prueba' }, { esperar: true });
  const put = sim.llamadas.find((l) => l.metodo === 'put' && l.url.includes('/values/VENTAS_ACCESORIOS!'));
  return put.body.values[0][0];
}

sim.correr([
  ['un numero con ceros adelante se manda como texto (apostrofe delante): "0045", "007", "00"', async () => {
    for (const v of ['0045', '007', '00']) assert.strictEqual(await valorEnviado(v), `'${v}`, v);
  }],

  ['lo que NO son solo digitos despues del cero (letras al final, un solo cero, un numero que no empieza en cero) se manda tal cual', async () => {
    for (const v of ['0045x', '007 b', '0', '10045', 'x0045', '045-1']) assert.strictEqual(await valorEnviado(v), v, v);
  }],
]);
