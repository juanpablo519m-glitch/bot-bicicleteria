'use strict';
// Pruebas de lib/operacion-que.js (queEs): como se le dice cada operacion a quien la dejo sin terminar ("Tenes una operacion sin terminar: <que>")
// y su CLAVE (lo que hace que una venta, un movimiento o una factura sean LA MISMA si se cargan de nuevo: la que termino despues de un problema no se
// repite sin preguntar). 04/12/2026, "turbo1": llevar la pieza a 95 % o mas de Stryker; cada caso mira el texto y la clave EXACTOS. Sin red; datos de mentira.
// Correr desde bot-node:  node tests/correr.js turbo1-operacion-que
//
// VIVO EQUIVALENTE (1): el valor por defecto del parametro `cb = ''` (renglon 9). Si se lo cambia por otro texto, la expresion de "movsum_" sigue dando
// falso para cualquier texto que no empiece con "movsum_", asi que NADA de lo que sale cambia (nadie la llama sin el boton salvo estos casos).
const assert = require('assert');
const { queEs } = require('../lib/operacion-que');

let ok = 0;
const t = (nombre, fn) => { fn(); ok++; console.log('  ok  ' + nombre); };

t('la venta rapida: dice la descripcion y el cliente; la clave es la serie y el cliente, sin mayusculas ni espacios de los costados', () => {
  assert.deepStrictEqual(queEs('VRAP_CONF', { descripcion: 'Casco Fox M', nombre: 'Ana Perez', numero_serie: 'ABC-1' }),
    { que: 'la venta rápida de Casco Fox M a Ana Perez', clave: 'venta|abc-1|ana perez' });
  assert.strictEqual(queEs('VRAP_CONF', { descripcion: 'x', nombre: '  ANA PEREZ \n', numero_serie: ' AbC-1 ' }).clave, 'venta|abc-1|ana perez');
});

t('la venta con factura: texto propio y la misma clave que la rapida (es la misma venta si cambia solo el camino)', () => {
  assert.deepStrictEqual(queEs('VENTA_CONF', { descripcion: 'Trek Marlin 7', nombre: 'Luis Gomez', numero_serie: 'TK-77' }),
    { que: 'la venta con factura de Trek Marlin 7 a Luis Gomez', clave: 'venta|tk-77|luis gomez' });
});

t('un dato que falta (null o ausente) cuenta como vacio en la clave: nunca el texto "undefined" ni "null"', () => {
  assert.strictEqual(queEs('VENTA_CONF', { descripcion: 'x', nombre: 'Luis' }).clave, 'venta||luis');
  assert.strictEqual(queEs('VENTA_CONF', { descripcion: 'x', nombre: null, numero_serie: null }).clave, 'venta||');
  assert.strictEqual(queEs('VRAP_CONF', { descripcion: 'x' }).clave, 'venta||');
  assert.strictEqual(queEs('FACT_CONF', { nombre: 'Ana' }).clave, 'fact|||');
});

t('la venta de un accesorio (VR_CONF): la clave usa la serie si hay y, si no, la descripcion', () => {
  assert.deepStrictEqual(queEs('VR_CONF', { descripcion: 'Luz LED', nombre: 'Pedro', serie: 'LZ-9' }),
    { que: 'la venta de Luz LED a Pedro', clave: 'venta|lz-9|pedro' });
  assert.strictEqual(queEs('VR_CONF', { descripcion: ' Luz LED ', nombre: 'Pedro' }).clave, 'venta|luz led|pedro', 'sin serie: la descripcion');
  assert.strictEqual(queEs('VR_CONF', { descripcion: 'Luz LED', nombre: 'Pedro', serie: '' }).clave, 'venta|luz led|pedro', 'serie vacia: la descripcion');
  assert.strictEqual(queEs('VR_CONF', { nombre: 'Pedro', serie: 'LZ-9' }).clave, 'venta|lz-9|pedro', 'con serie y sin descripcion: la serie');
  assert.strictEqual(queEs('VR_CONF', { nombre: 'Pedro' }).clave, 'venta||pedro', 'sin ninguna de las dos: vacia');
});

t('el movimiento de stock: el texto lleva tipo, cantidad y la serie (o el id si no hay serie); la clave suma la referencia', () => {
  assert.deepStrictEqual(queEs('MOV_CONF', { tipo: 'salida', cantidad: 3, numero_serie: 'S-1', id_producto: 'P9', referencia: 'Remito 55' }),
    { que: 'el movimiento (salida de 3 de S-1)', clave: 'mov|s-1|salida|3|remito 55' });
  assert.deepStrictEqual(queEs('MOV_CONF', { tipo: 'entrada', cantidad: 2, id_producto: 'P9', referencia: ' R-1 ' }),
    { que: 'el movimiento (entrada de 2 de P9)', clave: 'mov|p9|entrada|2|r-1' });
  assert.strictEqual(queEs('MOV_CONF', { tipo: 'entrada', cantidad: 2, numero_serie: '', id_producto: 'P9' }).clave, 'mov|p9|entrada|2|', 'serie vacia: el id; sin referencia: vacia');
});

t('sumar a un producto que ya existe (el boton "Sumar" lleva la serie): se dice la entrada y la clave es la de un movimiento', () => {
  assert.deepStrictEqual(queEs('MOV_NUEVO_CONF', { cantidad: 4, referencia: 'Fact 12', marca: 'Raleigh', modelo: 'RS 1' }, 'movsum_SER-7'),
    { que: 'la entrada de 4 de SER-7', clave: 'mov|ser-7|entrada|4|fact 12' });
  assert.strictEqual(queEs('MOV_NUEVO_CONF', { cantidad: 4, marca: 'Raleigh' }, 'movsum_Ab c').clave, 'mov|ab c|entrada|4|', 'la serie se pasa a minuscula; sin referencia: vacia');
  assert.deepStrictEqual(queEs('MOV_NUEVO_CONF', { cantidad: 4, referencia: 'Fact 12' }, 'movsum_SER-7~ab12cd'),
    { que: 'la entrada de 4 de SER-7', clave: 'mov|ser-7|entrada|4|fact 12' }, 'la marca de la carga que trae el boton no es parte de la serie');
  assert.strictEqual(queEs('MOV_NUEVO_CONF', { cantidad: 4 }, 'movsum_A~ab12cd~ff00ff').que, 'la entrada de 4 de A~ab12cd', 'solo se saca la del final');
  assert.strictEqual(queEs('MOV_NUEVO_CONF', { cantidad: 4 }, 'movsum_A~ab12').que, 'la entrada de 4 de A~ab12', 'una marca tiene 6 letras: esto es de la serie');
});

t('un producto nuevo (con otro boton o sin boton): se dice la marca, el modelo y la entrada; la clave lleva los siete datos', () => {
  const d = { marca: 'Stark', modelo: 'Dos Ruedas', talle: ' M ', color: 'ROJO', cantidad: 1, referencia: 'Fact 3' };
  const esperado = { que: 'el producto nuevo Stark Dos Ruedas con su entrada de 1', clave: 'nuevo|stark|dos ruedas|m|rojo|1|fact 3' };
  assert.deepStrictEqual(queEs('MOV_NUEVO_CONF', d, 'movnuevo_si'), esperado);
  assert.deepStrictEqual(queEs('MOV_NUEVO_CONF', d), esperado, 'sin boton');
  assert.strictEqual(queEs('MOV_NUEVO_CONF', { marca: 'Stark', modelo: 'X', cantidad: 2 }, 'otro').clave, 'nuevo|stark|x|||2|', 'sin talle, color ni referencia');
});

t('los datos de factura: el texto dice el cliente; la clave, el DNI o CUIT, la descripcion y el precio', () => {
  assert.deepStrictEqual(queEs('FACT_CONF', { nombre: 'Maria Lopez', dni_cuit: '20-11111111-1', descripcion: 'Bici Rodado 29', precio: 1500 }),
    { que: 'los datos de factura de Maria Lopez', clave: 'fact|20-11111111-1|bici rodado 29|1500' });
  assert.strictEqual(queEs('FACT_CONF', { nombre: 'M', dni_cuit: ' 30111222 ', descripcion: ' Casco ', precio: ' 99 ' }).clave, 'fact|30111222|casco|99');
});

t('la factura de un proveedor: se dice cuantos productos van a COMPRAS; la clave junta marca/modelo/cantidad de cada uno', () => {
  const d = { productos: [{ marca: 'Trek', modelo: 'Marlin', cantidad: 2 }, { marca: ' STARK ', modelo: 'Uno', cantidad: 5 }] };
  assert.deepStrictEqual(queEs('FACT_PROV_CONF', d), { que: 'la carga de 2 producto(s) en COMPRAS', clave: 'compras|trek/marlin/2|stark/uno/5' });
  assert.deepStrictEqual(queEs('FACT_PROV_CONF', { productos: [{ marca: 'Trek', modelo: 'Marlin' }] }),
    { que: 'la carga de 1 producto(s) en COMPRAS', clave: 'compras|trek/marlin/' });
  assert.deepStrictEqual(queEs('FACT_PROV_CONF', { productos: [] }), { que: 'la carga de 0 producto(s) en COMPRAS', clave: 'compras|' });
});

t('un traslado, de los dos caminos (el movimiento y el traslado directo): mismo texto y misma clave', () => {
  const d = { numero_serie: 'TR-5', destino: 'Galpon' };
  const esperado = { que: 'el traslado de TR-5 a Galpon', clave: 'traslado|tr-5|galpon' };
  assert.deepStrictEqual(queEs('MOV_TRANSF_CONF', d), esperado);
  assert.deepStrictEqual(queEs('TRANSF2_CONF', d), esperado);
  assert.strictEqual(queEs('TRANSF2_CONF', { numero_serie: ' TR-5', destino: ' LOCAL ' }).clave, 'traslado|tr-5|local');
  assert.strictEqual(queEs('TRANSF2_CONF', { destino: 'local' }).clave, 'traslado||local');
});

t('lo que no se compara (el rechazo, el alta de un usuario, la foto y lo desconocido): la clave va vacia y el texto lo dice igual', () => {
  assert.deepStrictEqual(queEs('WAIT_REJ', { movId: 'MOV-12' }), { que: 'el rechazo del movimiento MOV-12', clave: '' });
  assert.deepStrictEqual(queEs('WAIT_REJ_CONF', { movId: 'MOV-12' }), { que: 'el rechazo del movimiento MOV-12', clave: '' });
  assert.deepStrictEqual(queEs('ADM_USER', {}), { que: 'el alta de un usuario', clave: '' });
  assert.deepStrictEqual(queEs('ADM_USER_CONF', { alta: { nombre: 'Ana' } }), { que: 'el alta de Ana', clave: '' });
  assert.deepStrictEqual(queEs('FOTO_WAIT', { numero_serie: 'FT-3' }), { que: 'la foto de FT-3', clave: '' });
  assert.deepStrictEqual(queEs('ESTADO_QUE_NO_EXISTE', { numero_serie: 'FT-3' }), { que: 'la operación', clave: '' });
  assert.deepStrictEqual(queEs(undefined, {}), { que: 'la operación', clave: '' });
});

console.log(`\n${ok} tests OK`);
