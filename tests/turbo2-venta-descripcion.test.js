'use strict';
// lib/venta-descripcion.js, TURBO 2 (04/12/2026): que producto y cuantos dice la descripcion de "Registrar venta". Stryker lo midio en 92,6 % (8 vivos); estas pruebas atrapan 4 que
// cambian lo que el bot entiende:
//  - el numero tiene que estar al PRINCIPIO de lo escrito ("-3 Bell Casco Sport" no es "3 de Bell Casco Sport": un signo antes lo vuelve parte del texto);
//  - despues de la "x" puede haber mas de un espacio ("3x  Bell Casco Sport");
//  - un numero que es justo todo el stock de un producto que puede ser rodado SE PREGUNTA ("20 Camara Kenda" con 20 en stock: ¿20 camaras o la rodado 20?); solo si pide MAS de lo que hay es el rodado;
//  - las palabras del modelo con un signo suelto ("Casco Sport+") se leen sin el signo: quien escribe "Bell Casco Sport" nombra ese producto.
// Los 4 vivos que quedan son EQUIVALENTES (cada uno, explicado):
//  - L20 `/^\d+$/` -> `/\d+$/` y `/^\d+/`: lo que se prueba es la primera captura (m[1]), que la regexp de arriba deja TODA de digitos o TODA de letras (nunca mezcladas): sin letras ni
//    digitos mezclados, anclar uno solo de los dos lados da lo mismo.
//  - L18 sin el `$` del final: `(\S[\s\S]*)` ya se come todo hasta el final del texto, el ancla no filtra nada.
//  - L25 `[^a-z0-9.]+` -> `[^a-z0-9.]` (sin el "uno o mas"): un separador doble deja "" entre medio y `.filter(Boolean)` lo saca: las mismas palabras.
// Planilla de mentira (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/correr.js turbo2-venta-descripcion
const { sim, assert, acc, persona } = require('./ayudas');
const V = require('../lib/venta-descripcion');

const stock = (...filas) => sim.planilla({ USUARIOS: [persona('administrador')], STOCK: filas });

sim.correr([
  ['un signo antes del numero lo vuelve parte del texto: "-3 Bell Casco Sport" es UN casco (no tres)', async () => {
    await stock(acc({ numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', stock_actual: 5 }));
    assert.strictEqual(V.numeroDelPrincipio('-3 Bell Casco Sport'), null);
    const v = V.leerVenta('accesorio', '-3 Bell Casco Sport');
    assert.deepStrictEqual([v.producto.numero_serie, v.cantidad], ['A01', 1]);
  }],

  ['"3x  Bell Casco Sport", con dos espacios despues de la x: son 3 cascos', async () => {
    await stock(acc({ numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', stock_actual: 5 }));
    assert.deepStrictEqual(V.numeroDelPrincipio('3x  Bell Casco Sport'), { numero: 3, resto: 'Bell Casco Sport', enPalabras: false });
    const v = V.leerVenta('accesorio', '3x  Bell Casco Sport');
    assert.deepStrictEqual([v.producto.numero_serie, v.cantidad], ['A01', 3]);
  }],

  ['un numero igual a TODO el stock de un producto que puede ser rodado se pregunta; solo si pide MAS de lo que hay es el rodado', async () => {
    await stock(acc({ numero_serie: 'A02', marca: 'Kenda', modelo: 'Camara', stock_actual: 20, rodado: 20 }));
    const igual = V.leerVenta('accesorio', '20 Kenda Camara');
    assert.deepStrictEqual({ duda: igual.duda, numero: igual.numero, serie: igual.producto.numero_serie }, { duda: true, numero: 20, serie: 'A02' }, 'hay 20 y pide 20: puede ser la cantidad o el rodado');
    const mas = V.leerVenta('accesorio', '24 Kenda Camara');
    assert.deepStrictEqual([mas.duda, mas.cantidad, mas.producto.numero_serie], [undefined, 1, 'A02'], 'pide 24 y hay 20: es el rodado, una camara');
  }],

  ['un signo suelto en el modelo ("Casco Sport+") no impide nombrarlo: "Bell Casco Sport" es ese producto', async () => {
    await stock(acc({ numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport+' }));
    const p = V.productoDeLaVenta('accesorio', 'Bell Casco Sport');
    assert.strictEqual(p && p.numero_serie, 'A01');
  }],
]);
