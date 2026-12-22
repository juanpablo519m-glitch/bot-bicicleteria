'use strict';
// Los botones de confirmacion y su marca (lib/boton-marca.js): lo que antes se escapaba de las pruebas de boton-marca.test.js. Puro: sin red; datos de mentira.
// Correr desde bot-node:  node tests/correr.js boton-marca-vivos
const { sim, assert } = require('./ayudas');
const { estadoDeBoton, partir, botonAjeno } = require('../lib/boton-marca');

sim.correr([
  ['el boton de rechazo y el de alta de usuario son esos botones enteros: uno con algo antes o algo despues no confirma nada', () => {
    assert.strictEqual(estadoDeBoton('rejok'), 'WAIT_REJ_CONF');
    assert.strictEqual(estadoDeBoton('xrejok'), undefined);
    assert.strictEqual(estadoDeBoton('rejok_2'), undefined);
    assert.strictEqual(estadoDeBoton('useralta_ok'), 'ADM_USER_CONF');
    assert.strictEqual(estadoDeBoton('xuseralta_ok'), undefined);
    assert.strictEqual(estadoDeBoton('useralta_ok_2'), undefined);
    assert.strictEqual(estadoDeBoton('rejok~abc123'), 'WAIT_REJ_CONF');
  }],

  ['la marca se saca solo del final del boton, de la primera linea a la ultima: un boton con un salto de renglon antes queda entero', () => {
    assert.deepStrictEqual(partir('vrap_ok~abc123'), { cb: 'vrap_ok', marca: 'abc123' });
    assert.deepStrictEqual(partir('x\nvrap_ok~abc123'), { cb: 'x\nvrap_ok~abc123', marca: '' });
    assert.deepStrictEqual(partir('main_menu~abc123'), { cb: 'main_menu', marca: 'abc123' });
    assert.deepStrictEqual(partir('otro_boton~abc123'), { cb: 'otro_boton~abc123', marca: '' });
  }],

  ['un Cancelar de otra carga ya cerrada contesta con el boton "🏠 Menú" que lleva al menu', () => {
    const r = botonAjeno('main_menu~abc123', 'FACT_PROV_CONF', {});
    assert.match(r.texto, /^⚠️ Ese ❌ Cancelar es de otra carga, que ya está cerrada/);
    assert.deepStrictEqual(r.botones, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
    const viejo = botonAjeno('vrap_ok~abc123', 'VRAP_CONF', {});
    assert.match(viejo.texto, /^⚠️ Ese botón es de antes de una actualización del bot/);
    assert.deepStrictEqual(viejo.botones, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
  }],

  ['un boton de una carga abierta SIN cargas anteriores (sin "antes") dice que es de otra carga y no toca nada', () => {
    const r = botonAjeno('vrap_ok~abc123', 'VRAP_CONF', { carga: 'def456', descripcion: 'Casco', nombre: 'Ana' });
    assert.match(r.texto, /^⚠️ Ese botón es de otra carga: no toqué nada\./);
    // con "antes": uno de esas cargas anteriores no es "de otra carga" para el guardado (solo frena el de guardar)
    assert.strictEqual(botonAjeno('fprov_local~abc123', 'FACT_PROV_UBIC', { carga: 'def456', antes: ['abc123'] }), null);
  }],
]);
