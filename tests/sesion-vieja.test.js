'use strict';
// lib/sesion-vieja.js: lo que vence a los 30 minutos y un Confirmar de otro dia. De punta a punta, en formularios-preguntas.test.js. Todo inventado.
const { sim, assert } = require('./ayudas');
const { horaDentroDe } = require('../lib/utils');
const { vencio, loDeja, deOtroDia } = require('../lib/sesion-vieja');

const hace = min => horaDentroDe(-min * 60), AYER = hace(1440);

sim.correr([
  ['vencen el rechazo y el alta (también en su pantalla de confirmar), pasados los 30 minutos', () => {
    for (const e of ['WAIT_REJ', 'WAIT_REJ_CONF', 'ADM_USER', 'ADM_USER_CONF']) {
      assert.match(vencio(e, hace(32)), /^⏰ Pasaron más de 30 minutos: no /, e);
      assert.strictEqual(vencio(e, hace(29)), '', e);
    }
    assert.strictEqual(vencio('VR_DATA', hace(300)), '');
    for (const sinHora of ['', undefined, 'ayer']) assert.strictEqual(vencio('WAIT_REJ', sinHora), '');   // (sin su hora no vence)
  }],
  ['otro botón deja de lado un rechazo o un alta; el suyo, el Menú y otro formulario no', () => {
    assert.strictEqual(loDeja('pendientes', 'WAIT_REJ_CONF'), true);
    for (const [cb, e] of [['rejok~abcdef', 'WAIT_REJ_CONF'], ['main_menu', 'WAIT_REJ'], ['', 'WAIT_REJ'], ['stock', 'VR_DATA']]) assert.strictEqual(loDeja(cb, e), false, `${cb} ${e}`);
  }],
  ['un Confirmar de otro día muestra qué era, con la fecha de hoy', () => {
    const r = deOtroDia('vr_ok~abcdef', 'VR_CONF', { descripcion: 'Casco', nombre: '<Ana>', precio: '99.5', serie: 'A01' }, AYER);
    assert.strictEqual(r.texto, `📅 <b>Esto quedó sin confirmar el ${AYER.slice(0, 10)}</b> y no lo guardé: la venta de Casco a &lt;Ana&gt;.\n\n📦 Casco\n👤 &lt;Ana&gt;\nN.º A01\n💵 $99,5\n\nSi lo confirmás ahora, queda con la fecha de hoy (${horaDentroDe(0).slice(0, 10)}).`);
    assert.deepStrictEqual(r.botones.flat().map(b => b.callback_data), ['vr_ok', 'main_menu']);
  }],
  ['es de siempre si es de hoy, si no se sabe la hora, si el botón es otro o si el estado no confirma', () => {
    const casos = [['vr_ok', 'VR_CONF', horaDentroDe(0)], ['vr_ok', 'VR_CONF', ''], ['stock', 'VR_CONF', AYER], ['fprov_igual', 'FACT_PROV_DUDA', AYER]];
    for (const [b, e, ts] of casos) assert.strictEqual(deOtroDia(b, e, {}, ts), null, `${b} ${ts}`);
  }],
]);
