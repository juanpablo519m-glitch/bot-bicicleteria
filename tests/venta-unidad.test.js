'use strict';
// lib/venta-descripcion.js buscarUnidad y detalleDeUnidad: que unidad nombra lo escrito (el talle, el color y el rodado tienen que calzar). Todo inventado.
const { sim, assert, cache, bici, acc, cuadro } = require('./ayudas');
const { buscarUnidad, detalleDeUnidad, leerVenta } = require('../lib/venta-descripcion');

const S = o => bici({ talle: '', color: '', rodado: '', ...o });
const buscar = (texto, stock, tipo = 'bicicleta') => {
  cache.stock = stock;
  const r = buscarUnidad(tipo, texto), series = x => x.map(p => p.numero_serie).join(' ');
  return `${series(r.exactas)}|${series(r.parecidas)}`;
};
const DOS = [bici({ talle: 17, color: 'Negro' }), bici({ numero_serie: 'B03', talle: 19, color: 'Rojo' })];

sim.correr([
  ['calza lo que coincide en todo; con el talle, el color o el rodado cambiados, solo se parece', () => {
    assert.strictEqual(buscar('Raleigh Mojave 2.0 talle 19', DOS), 'B03|B01 B03');
    assert.strictEqual(buscar('la Raleigh Mojave 2.0 negra R29.', DOS), 'B01|B01 B03');
    assert.strictEqual(buscar('Raleigh Mojave 2.0', DOS), 'B01 B03|B01 B03');
    for (const t of ['talle 21', 'verde', 'r26', 'con portaequipaje']) assert.strictEqual(buscar(`Raleigh Mojave 2.0 ${t}`, DOS), '|B01 B03', t);
  }],
  ['lo que la unidad no tiene cargado no la contradice', () => {
    for (const t of ['roja', 'talle M', 'r26', 'talle 17 negra']) assert.strictEqual(buscar(`Raleigh Mojave 2.0 ${t}`, [S()]), 'B01|B01', t);
  }],
  ['la serie nombrada manda; una serie "pendiente" no es una serie', () => {
    assert.strictEqual(buscar('B03', DOS), 'B03|B03');
    assert.strictEqual(buscar('Raleigh Mojave 2.0 B03', DOS), 'B03|B03');
    assert.strictEqual(buscar('pendiente', [S({ numero_serie: 'pendiente' })]), '|');
  }],
  ['en una pieza que se vende por su medida, otro número pegado no la explica; en las demás (y en una medida sin número) es su talle o su rodado', () => {
    const una = (modelo, texto, o) => buscar(texto, [acc({ marca: 'Kenda', modelo, numero_serie: 'A02', ...o })], 'accesorio');
    for (const [modelo, texto] of [['Cubierta 700', 'cubierta kenda 700 25'], ['Cámara 29', 'camara kenda 29 26'], ['Llanta 29', 'llanta kenda 29 r26'], ['Aro 26', 'aro kenda 26 28'], ['Rueda 29', 'rueda kenda 29 26'], ['Rayo 262', 'rayo kenda 262 26']]) assert.strictEqual(una(modelo, texto), '|A02', texto);
    for (const [modelo, texto] of [['Cubierta 700', 'cubierta kenda 700 talle m'], ['Cubierta 29', 'cubierta kenda 29 r29'], ['Cubierta', 'cubierta kenda 26'], ['Zapatilla RC100', 'zapatilla kenda rc100 talle 42'], ['Cassette HG50', 'cassette kenda hg50 32'], ['Remera 2024', 'remera kenda 2024 42']]) assert.strictEqual(una(modelo, texto), 'A02|A02', texto);
    assert.strictEqual(una('Cubierta 700', 'cubierta kenda 700 25', { rodado: 25 }), 'A02|A02');
  }],
  ['con parte del nombre se parece: el modelo solo, o la marca y algo del modelo', () => {
    const trek = [S({ marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02' })];
    assert.strictEqual(buscar('trek marlin', trek), '|B02');
    assert.strictEqual(buscar('marlin 5', trek), '|B02');
    assert.strictEqual(buscar('marlin', trek), '|B02');   // (el modelo a medias: venta-modelo-suelto)
    for (const t of ['trek', 'trek 5', 'giant talon']) assert.strictEqual(buscar(t, trek), '|', t);
  }],
  ['el número del principio es la cantidad, o parte del nombre', () => {
    const guantes = [acc({ marca: '100 Percent', modelo: 'Guante', numero_serie: 'A09' })];
    assert.strictEqual(buscar('2 Bell Casco Sport', [acc()], 'accesorio'), 'A01|A01');
    assert.strictEqual(buscar('100 Percent Guante', guantes, 'accesorio'), 'A09|A09');
    assert.strictEqual(leerVenta('accesorio', '100 Percent Guante', guantes[0]).cantidad, 1);
    assert.strictEqual(leerVenta('accesorio', '100 100 Percent Guante', { ...guantes[0], stock_actual: 200 }).cantidad, 100);
    assert.strictEqual(leerVenta('accesorio', '3 Bell Casco Sport', acc()).cantidad, 3);
  }],
  ['en plural o en singular es el mismo producto; una palabra corta se compara tal cual', () => {
    const stock = [acc({ marca: 'Kenda', modelo: 'Camara', numero_serie: 'A03' }), acc({ marca: 'Shimano', modelo: 'Pedales SPD', numero_serie: 'A04' }), acc({ marca: 'Jagwire', modelo: 'Cable', numero_serie: 'A05' })];
    for (const [t, serie] of [['2 camaras kenda', 'A03'], ['pedal shimano spd', 'A04'], ['3 cables jagwire', 'A05']]) assert.strictEqual(buscar(t, stock, 'accesorio'), `${serie}|${serie}`, t);
    assert.strictEqual(leerVenta('accesorio', '2 camaras kenda').producto.numero_serie, 'A03');
    assert.strictEqual(buscar('giant tal', [S({ marca: 'Giant', modelo: 'TALS' })]), '|');
  }],
  ['el detalle dice solo lo que hay cargado', () => {
    assert.strictEqual(detalleDeUnidad(cuadro({ rodado: 'R29', numero_serie: ' C01 ' })), 'Talle XL · Gris · R29 · n.º C01');
    assert.strictEqual(detalleDeUnidad(S({ numero_serie: 's/n' })), 'sin n.º');
  }],
]);
