'use strict';
// LA CANTIDAD QUE SE ESCRIBE A MANO (auditoria del bot en uso, 21/12/2026, punto 10): con parseInt "1.000" era 1, "2,5" era 2 y "10 a 12" era 10. Ahora "1.000" es mil y lo
// que no es una cantidad entera se pide de nuevo. Todo de mentira (tests/simulador.js).
const assert = require('assert');
const sim = require('./simulador');
const { persona, como, sesionDe } = require('./ayudas');
const { leerCantidad, cantidadPartida } = require('../lib/cantidades');

const casco = { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', numero_serie: 'A01', stock_actual: '5', ubicacion: 'local', precio: '1000' };
async function abrir(...toques) {
  const jp = persona('administrador'), j = como(jp);
  await sim.planilla({ USUARIOS: [jp], STOCK: [casco], COMPRAS: [], MOVIMIENTOS: [] });
  await j.toca(...toques);
  return Object.assign(j, { datos: () => JSON.parse(sesionDe(jp).datos), estado: () => sesionDe(jp).estado });
}

sim.correr([
  ['leerCantidad: un entero mayor a 0, con puntos de miles, con "u." o con decimales en cero; lo demas, null', () => {
    const casos = {
      3: 3, '3': 3, ' 12 ': 12, '007': 7, '1.000': 1000, '12.500': 12500, '1.000.000': 1000000, '1.000,00': 1000, '2,00': 2, '2,0': 2, '2.0': 2,
      '3 u': 3, '3u.': 3, '1 un': 1, '1 Unidad': 1, '10 unidades': 10,
    };
    for (const [escrito, vale] of Object.entries(casos)) assert.strictEqual(leerCantidad(escrito), vale, `"${escrito}"`);
    assert.strictEqual(leerCantidad(4), 4, 'un numero de la IA');
    for (const no of ['', ' ', null, undefined, 0, '0', '0,00', '-3', '2,5', 2.5, '2.5', '2,05', '1.0000', '0.500', '01.000', '1.000.00', '1,000', '1234.567', '10 a 12', '2 cajas', 'x3', '3 ux', '3 .', 'tres', '1e3', '+3', NaN, {}]) {
      assert.strictEqual(leerCantidad(no), null, `"${no}"`);
    }
  }],

  ['cantidadPartida: "2,5" partido por la coma (la primera parte con su espacio adelante y la segunda pegada); con espacio despues de la coma es otro campo', () => {
    const en = (renglon) => cantidadPartida(renglon.split(','), 2);
    assert.strictEqual(en('Bell, Casco, 2,5, 1500'), true);
    assert.strictEqual(en('Bell, Casco, 2,50'), true);
    for (const no of ['Bell, Casco, 2, 5', 'Bell,Casco,2,5', 'Bell, Casco, 2,150000', 'Bell, Casco, 2,', 'Bell, Casco, 2', 'Bell, Casco, 2 u,5', 'Bell, Casco, x2,5', 'Bell, Casco, 2,5x', 'Bell, Casco, 2,x5', 'Bell, Casco']) {
      assert.strictEqual(en(no), false, no);
    }
  }],

  ['MOVIMIENTO de un producto que existe: "1.000" son mil; "2,5" y "10 a 12" se piden de nuevo sin cerrar nada', async () => {
    const j = await abrir('movimiento', 'mov_exist', 'mov_e');
    await j.dice('casco');
    for (const mal of ['2,5', '10 a 12', '-3']) {
      await j.dice(mal);
      assert.strictEqual(j.texto(), 'Ingresá un número entero (ej: 3):', mal);
      assert.strictEqual(j.estado(), 'MOV_CANT', mal);
    }
    await j.dice('1.000');
    assert.strictEqual(j.datos().cantidad, 1000);
  }],

  ['PRODUCTO NUEVO: "2,5" (partido por la coma, que corria la referencia) y "10 a 12" se piden de nuevo; "1.000" son mil', async () => {
    const con = (cantidad) => `accesorio, Bell, Luz, 5000, 1, , , rojo, L01, ${cantidad}, Factura 9, `;
    const j = await abrir('movimiento', 'mov_nuevo');
    for (const mal of ['2,5', '10 a 12', '0']) {
      await j.dice(con(mal));
      assert.strictEqual(j.texto(), 'La cantidad debe ser un número mayor a 0, entero (ej: 3).', mal);
      assert.strictEqual(j.estado(), 'MOV_NUEVO', mal);
    }
    await j.dice(con('1.000'));
    assert.strictEqual(j.datos().cantidad, 1000);
    assert.strictEqual(j.datos().referencia, 'Factura 9');
  }],

  ['CARGA MANUAL de una factura: "1.000" son mil (antes la cantidad quedaba en el precio); vacia es 1', async () => {
    const j = await abrir('fact_prov_texto');
    await j.dice('accesorio, Bell, Casco, 1.000, 150000\naccesorio, Bell, Luz, , 500\naccesorio, Bell, Guante\naccesorio, Bell, Bolso, color negro, 1.200, 700');
    assert.match(j.texto(), /¿1000 unidades de Bell Casco\?[\s\S]*Bell, Guante\n   👉 no tiene precio[\s\S]*¿1200 unidades de Bell Bolso\?/, 'tantas unidades, o sin precio: lo pregunta (lib/factura-texto.js)');
    await j.toca('fprov_igual');
    assert.deepStrictEqual(j.datos().productos.map(p => [p.modelo, p.cantidad, p.precio_unitario]), [['Casco', 1000, '150000'], ['Luz', 1, '500'], ['Guante', 1, '0'], ['Bolso', 1200, '700']]);
  }],

  ['CARGA MANUAL: si una cantidad no se entiende no carga nada, dice en que renglones y sigue esperando la lista corregida', async () => {
    const j = await abrir('fact_prov_texto');
    await j.dice('accesorio, Bell, Casco, 2,5, 150000\naccesorio, Bell, Luz, 3, 500\naccesorio, B&B, Bolso, 2 cajas, 700\naccesorio, Bell, Guante, -3, 900');
    const motivo = '   👉 no entendí la cantidad: va un número entero, sin coma (ej: 3)\n\n';
    assert.ok(j.texto().startsWith(`❌ <b>Hay 3 renglón(es) que no me cierran:</b>\n\n• accesorio, Bell, Casco, 2,5, 150000\n${motivo}• accesorio, B&amp;B, Bolso, 2 cajas, 700\n${motivo}• accesorio, Bell, Guante, -3, 900\n${motivo}Corregilos`), j.texto());
    assert.strictEqual(j.estado(), 'FACT_PROV_TEXT');
    await j.dice('accesorio, Bell, Casco, 2, 150000');
    assert.strictEqual(j.estado(), 'FACT_PROV_UBIC');
    assert.strictEqual(j.datos().productos[0].cantidad, 2);
  }],
]);
