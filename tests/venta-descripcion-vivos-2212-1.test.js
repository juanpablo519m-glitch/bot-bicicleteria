'use strict';
// lib/venta-descripcion.js: que unidad nombra lo que escribio el vendedor, y cuando una ya se vendio. Las reglas finas (22/12/2026). Todo inventado.
const { sim, assert, cache, bici, acc } = require('./ayudas');
const V = require('../lib/venta-descripcion');
const { now } = require('../lib/utils');

const poner = (...stock) => { cache.stock = stock; };
const series = lista => lista.map(p => p.numero_serie);
/** Las que calzan justo y las que solo se le parecen. */
const busca = (tipo, texto) => { const u = V.buscarUnidad(tipo, texto); return { exactas: series(u.exactas), parecidas: series(u.parecidas), calzan: series(u.calzan) }; };
const exactas = (tipo, texto) => busca(tipo, texto).exactas;
const vendida = o => bici({ numero_serie: 'B09', stock_actual: 0, estado_unidad: 'vendido', ...o });
const yaVendida = descripcion => { const p = V.yaVendida({ tipo: 'bicicleta', descripcion }); return p && p.numero_serie; };
const cubierta = o => acc({ marca: 'Kenda', modelo: 'Cubierta 700x25', numero_serie: 'A20', rodado: '', ...o });

sim.correr([
  ['una medida se escribe junta o separada ("700x 25", "700 x25"), y 700x25 no es 7025', () => {
    poner(cubierta());
    for (const t of ['Kenda Cubierta 700x25', 'Kenda Cubierta 700x 25', 'Kenda Cubierta 700 x25', 'Kenda Cubierta 700 x 25']) assert.deepStrictEqual(exactas('accesorio', t), ['A20'], t);
    assert.deepStrictEqual(exactas('accesorio', 'Kenda Cubierta 7025'), []);
  }],
  ['el plural dicho nombra al singular cargado, aunque la palabra tenga otro "es" adentro', () => {
    poner(acc({ marca: 'Shimano', modelo: 'Descarrilador', numero_serie: 'A30' }));
    assert.deepStrictEqual(exactas('accesorio', 'Shimano descarriladores'), ['A30']);
  }],
  ['sin talle cargado, solo un talle entero pasa como talle: "sprint" o "extras" sobran y se pregunta', () => {
    poner(bici({ talle: '' }));
    for (const t of ['sprint', 'extras']) assert.deepStrictEqual(busca('bicicleta', `Raleigh Mojave 2.0 ${t}`), { exactas: [], parecidas: ['B01'], calzan: [] }, t);
    assert.deepStrictEqual(exactas('bicicleta', 'Raleigh Mojave 2.0 xl'), ['B01']);
  }],
  ['el rodado cargado con coma y dos decimales es ese, entero', () => {
    poner(bici({ rodado: '27,25' }));
    assert.deepStrictEqual(exactas('bicicleta', 'Raleigh Mojave 2.0 27.25'), ['B01']);
    for (const t of ['27', '27.2', '2725']) assert.deepStrictEqual(exactas('bicicleta', `Raleigh Mojave 2.0 ${t}`), [], t);
  }],
  ['con dos iguales, una con el rodado 29 y otra sin rodado cargado, "29 ..." no elige sola: se preguntan las dos', () => {
    poner(bici(), bici({ numero_serie: 'B02', rodado: '' }));
    assert.deepStrictEqual(exactas('bicicleta', '29 Raleigh Mojave 2.0'), ['B01', 'B02']);
  }],
  ['solo es "pieza por medida" la que dice dos cifras en su nombre: en una "Cubierta K2" sin rodado, el 29 pasa', () => {
    poner(cubierta({ modelo: 'Cubierta K2' }));
    assert.deepStrictEqual(exactas('accesorio', 'Kenda Cubierta K2 29'), ['A20']);
  }],
  ['el rodado dicho es el numero, con o sin la "r" adelante; "29r", "gt99" o "99abc" no son un rodado', () => {
    poner(bici());
    assert.deepStrictEqual(exactas('bicicleta', 'Raleigh Mojave 2.0 r29'), ['B01']);
    assert.deepStrictEqual(exactas('bicicleta', 'Raleigh Mojave 2.0 29r'), []);
    poner(bici({ rodado: '', talle: 'M' }));
    assert.deepStrictEqual(exactas('bicicleta', 'Raleigh Mojave 2.0 26'), ['B01']);
    for (const t of ['gt99', '99abc']) assert.deepStrictEqual(exactas('bicicleta', `Raleigh Mojave 2.0 ${t}`), [], t);
  }],
  ['los puntos del final de una palabra no cuentan ("negro..")', () => {
    poner(bici());
    assert.deepStrictEqual(exactas('bicicleta', 'Raleigh Mojave 2.0 negro..'), ['B01']);
  }],
  ['la valvula que no esta cargada se saca dejando su lugar: lo de los costados no se pega', () => {
    poner(acc({ marca: 'Kenda', modelo: 'Camara .5', numero_serie: 'A40' }));
    assert.deepStrictEqual(busca('accesorio', 'Kenda Camara .valvula.5').calzan, ['A40']);
  }],
  ['el numero de serie con espacio se reconoce aunque se escriba con dos espacios o dos puntos en el medio', () => {
    poner(bici({ numero_serie: 'XY 99' }));
    for (const t of ['serie XY: 99', 'serie XY  99', '(XY 99)']) assert.deepStrictEqual(exactas('bicicleta', t), ['XY 99'], t);
  }],
  ['la marca con dos letras sueltas del modelo ("Raleigh xc") no alcanza para parecerse', () => {
    poner(bici({ modelo: 'XC Race' }));
    assert.deepStrictEqual(busca('bicicleta', 'Raleigh xc'), { exactas: [], parecidas: [], calzan: [] });
  }],
  ['"26 camaras" con justo 26 en stock es la cantidad, aunque la camara sea rodado 29', () => {
    poner(acc({ marca: 'Kenda', modelo: 'Camara', numero_serie: 'A07', rodado: 29, stock_actual: 26 }));
    assert.deepStrictEqual(exactas('accesorio', '26 Kenda Camara'), ['A07']);
  }],

  ['ya vendida: se la reconoce por su rodado dicho ("r29"); un "29r" no esta cargado en ella', () => {
    poner(vendida());
    assert.strictEqual(yaVendida('Raleigh Mojave 2.0 r29'), 'B09');
    assert.strictEqual(yaVendida('Raleigh Mojave 2.0 29r'), undefined);
  }],
  ['ya vendida: una serie que empieza con cifras pero tiene letras ("12AB") si alcanza sola', () => {
    poner(vendida({ numero_serie: '12AB' }));
    assert.strictEqual(yaVendida('la 12ab'), '12AB');
  }],
  ['ya vendida: si hay una a la venta que explica todo lo escrito (aunque sea a medias), no se da por vendida', () => {
    poner(bici({ modelo: 'Mojave 2.0 Sport' }), vendida());
    assert.strictEqual(yaVendida('Raleigh Mojave 2.0'), undefined);
  }],
  ['las vendidas que se le parecen: la que esta a la venta no se muestra como vendida', () => {
    poner(bici(), vendida());
    assert.deepStrictEqual(series(V.vendidasParecidas('bicicleta', 'Raleigh Mojave 2.0')), ['B09']);
  }],
  ['vendida recien: hoy desde las 00:00, o desde que se abrio la charla (ese mismo minuto incluido), aunque diga otro talle', () => {
    const otroTalle = (cuando, desde) => { poner(vendida({ ultima_actualizacion: cuando })); return series(V.vendidasParecidas('bicicleta', 'Raleigh Mojave 2.0 talle 19', desde)); };
    assert.deepStrictEqual(otroTalle(`${now().slice(0, 10)} 00:00:00`), ['B09']);
    assert.deepStrictEqual(otroTalle('10-12-2026 15:00:00', '10-12-2026 15:00:00'), ['B09']);
    assert.deepStrictEqual(otroTalle('10-12-2026 14:59:00', '10-12-2026 15:00:00'), []);
  }],

  ['en la pantalla, el rodado va sin espacios y sin repetir la "R"; una "er" no se le come', () => {
    const detalle = rodado => V.detalleDeUnidad(bici({ rodado }));
    assert.match(detalle(' 29 '), / · R29 · /);
    assert.match(detalle('r29'), / · R29 · /);
    assert.match(detalle('29er'), / · R29er · /);
  }],
]);
