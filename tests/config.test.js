'use strict';
// Pruebas de lib/config.js: lo que sale de las variables del servicio y los valores de siempre cuando faltan. Sin red.
// Correr desde bot-node:  node tests/config.test.js
const assert = require('assert');

let ok = 0;
const t = (n, fn) => { fn(); ok++; console.log('  ok  ' + n); };
const VARIABLES = ['PORT', 'BOT_TOKEN', 'SHEET_ID', 'WEBHOOK_URL', 'ADMIN_ID', 'GROQ_KEY', 'SA_EMAIL', 'SA_PRIVATE_KEY', 'DRIVE_FOTOS', 'DRIVE_FACTURAS',
  'GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_REFRESH'];
/** Carga config.js de cero con SOLO estas variables (todas las demas de la lista, sin definir). */
function cargar(vars) {
  for (const v of VARIABLES) delete process.env[v];
  Object.assign(process.env, vars);
  delete require.cache[require.resolve('../lib/config')];
  return require('../lib/config');
}

t('sin variables: los valores de siempre (puerto 3000, el webhook y el admin del negocio, sin clave)', () => {
  const c = cargar({});
  assert.strictEqual(c.PORT, 3000);
  // (los valores reales viven en config.js: aca solo la forma, para no repetir datos del negocio en las pruebas)
  assert.match(c.WEBHOOK_URL, /^https:\/\/[\w.-]+\/webhook$/);
  assert.match(c.ADMIN_ID, /^\d{6,}$/);
  assert.strictEqual(c.SA.private_key, '');
  assert.strictEqual(c.GOOGLE_OAUTH.client_id, undefined);
  assert.match(c.DRIVE_FOTOS, /^[\w-]+$/);
  assert.match(c.DRIVE_FACTURAS, /^[\w-]+$/);
});

t('con variables: se usan las del servicio, y los \\n de la clave privada se vuelven saltos de linea', () => {
  const c = cargar({ PORT: '8080', BOT_TOKEN: 'tok', SHEET_ID: 'planilla', WEBHOOK_URL: 'https://otro.example.invalid/hook', ADMIN_ID: '42',
    SA_EMAIL: 'sa@example.invalid', SA_PRIVATE_KEY: 'linea1\\nlinea2', DRIVE_FOTOS: 'carpetaFotos', DRIVE_FACTURAS: 'carpetaFacturas' });
  assert.strictEqual(c.PORT, '8080');
  assert.strictEqual(c.TG, 'https://api.telegram.org/bottok');
  assert.strictEqual(c.WEBHOOK_URL, 'https://otro.example.invalid/hook');
  assert.strictEqual(c.ADMIN_ID, '42');
  assert.strictEqual(c.SA.private_key, 'linea1\nlinea2');
  assert.strictEqual(c.DRIVE_FOTOS, 'carpetaFotos');
  assert.strictEqual(c.DRIVE_FACTURAS, 'carpetaFacturas');
});

t('round5000 redondea al multiplo de 5000 mas cercano y normCod unifica los codigos de proveedor', () => {
  const c = cargar({});
  assert.strictEqual(c.round5000(152000), 150000);
  assert.strictEqual(c.round5000(152600), 155000);
  assert.strictEqual(c.normCod('  BIN7.0_29C '), 'bin7.0-29c');
  assert.strictEqual(c.normCod(undefined), '');
});

console.log(`\n${ok} tests OK`);
