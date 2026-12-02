'use strict';
// lib/sheets.js, CIMA DE STRYKER (01/12/2026): el cache en memoria y su recarga (refreshCache). El arranque (lib/arranque.js) no retoma nada sin saber quien es quien: "usuariosLeidos" es
// false hasta que una recarga pudo leer USUARIOS. Planilla y Telegram de mentira (tests/simulador.js); todo inventado.
// Correr desde bot-node:  node tests/correr.js cima-bici-sheets-cache
const { sim, assert } = require('./ayudas');
const S = require('../lib/sheets');

// (la PRIMERA prueba: en un proceso recien arrancado todavia no se leyo nada)
const sinLeerTodavia = S.usuariosLeidos();

sim.correr([
  ['usuariosLeidos: false al arrancar (antes de la primera recarga), true cuando se leyo USUARIOS, false si la ultima recarga no pudo leerla', async () => {
    assert.strictEqual(sinLeerTodavia, false, 'recien arrancado, sin leer nada');
    await sim.planilla({ USUARIOS: [] });
    assert.strictEqual(S.usuariosLeidos(), true);
    sim.fallarLectura.add('USUARIOS');
    await S.refreshCache();
    assert.strictEqual(S.usuariosLeidos(), false);
    await S.refreshCache();
    assert.strictEqual(S.usuariosLeidos(), true);
  }],
]);
