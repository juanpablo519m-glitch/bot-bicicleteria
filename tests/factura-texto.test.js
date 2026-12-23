'use strict';
// LA CARGA DE UNA FACTURA ESCRITA A MANO (lib/factura-texto.js): una coma de mas o de menos corre todo un lugar ("bicicleta, Raleigh Scout, 2, 150000, 26" eran 150.000
// bicis a $26). El renglon que no cierra se pregunta: no pasa a la vista previa como bueno. Y donde ingresa se puede cambiar desde un mensaje anterior.
// Correr desde bot-node:  node tests/correr.js factura-texto
const { sim, assert, persona, sesion, sesionDe, como } = require('./ayudas');
const { partir } = require('../lib/boton-marca');
const { leerRenglon } = require('../lib/factura-texto');

const abrir = async (extra = {}) => {
  const u = persona('administrador'), j = como(u);
  await sim.planilla({ USUARIOS: [u], STOCK: [], COMPRAS: [], ...extra });
  return { ...j, estado: () => sesionDe(u).estado, datos: () => JSON.parse(sesionDe(u).datos) };
};
const abierta = async () => { const j = await abrir(); await j.toca('fact_prov_texto'); return j; };
const compras = () => sim.filas('COMPRAS').map(c => [c.modelo, String(c.cantidad), String(c.precio_unitario), String(c.rodado), c.ubicacion]);
/** [[cantidad, precio, rodado], lo que no se entiende, lo que no cierra] de un renglon. */
const lee = (linea) => { const { producto: p, ilegible = '', raro = '' } = leerRenglon(linea); return [p ? [p.cantidad, p.precio_unitario, p.rodado] : null, ilegible, raro]; };
const bien = (linea, cantidad, precio, rodado) => assert.deepStrictEqual(lee(linea), [[cantidad, precio, rodado], '', ''], linea);
const SIN_CANTIDAD = 'no entendí la cantidad: va un número entero, sin coma (ej: 3)';
const CERRADA = '⚠️ Esa carga ya está cerrada (se guardó, se canceló o abriste otra): no toqué nada. Si falta algo, cargalo en una carga nueva.';

sim.correr([
  ['el precio argentino con coma se lee entero, con o sin rodado, y el rodado 27,5 tambien', () => {
    bien('accesorio, Bell, Casco, 2, 1.234,56', 2, '1234,56', '');
    bien('accesorio, Bell, Casco, 2, 1.234,5', 2, '1234,5', '');
    bien('accesorio, Bell, Casco, 2, $ 1.234,56,', 2, '1234,56', '');
    bien('bicicleta, Raleigh, Scout, 2, 150.000,50, 29', 2, '150000,50', '29');
    bien('bicicleta, Raleigh, Scout, 2, 1.250, 50, 27.5', 2, '1250,50', '27.5');
    bien('bicicleta, Raleigh, Scout, 2, 150000, 27,5', 2, '150000', '27.5');
    bien('bicicleta, Raleigh, Scout, 2, 150000,50, 27,5', 2, '150000,50', '27.5');
    bien('accesorio, Bell, Luz, 2, 99,50', 2, '99,50', '');
  }],
  ['cuando el numero que sigue al precio puede ser centavos o el rodado: con un espacio es el rodado; pegado, en una bici o un cuadro es el rodado; con una coma al final son centavos', () => {
    bien('bicicleta, Raleigh, Scout, 2, 150000, 26', 2, '150000', '26');
    bien('accesorio, Kenda, Cubierta, 2, 15000, 26', 2, '15000', '26');
    bien('accesorio, Kenda, Cubierta, 2, 15000, 26,', 2, '15000', '26');
    bien('bicicleta,Raleigh,Scout,2,150000,26', 2, '150000', '26');
    bien('CUADRO,Raleigh,Scout,2,150000,26', 2, '150000', '26');
    bien('accesorio, Kenda, Cubierta, 2, 15000,26,', 2, '15000,26', '');
    bien('bicicleta, Raleigh, Scout, 2, 150000,26,', 2, '150000,26', '');
  }],
  ['...y pegado, en un accesorio, no se adivina: se dice como escribirlo', () => {
    assert.deepStrictEqual(lee('accesorio, Kenda, Cubierta, 2, 15000,26'),
      [null, 'no sé si 26 son los centavos o el rodado: con un espacio adelante (15000, 26) es el rodado; con una coma al final (15000,26,) son centavos', '']);
  }],
  ['...ni en una bici escrita con espacios despues de las comas, si solo esa coma esta pegada ("150.000,20" eran $150.000 y rodado 20)', () => {
    for (const tipo of ['bicicleta', 'cuadro']) assert.deepStrictEqual(lee(`${tipo}, Raleigh, Scout, 2, 150.000,20`),
      [null, 'no sé si 20 son los centavos o el rodado: con un espacio adelante (150.000, 20) es el rodado; con una coma al final (150.000,20,) son centavos', '']);
    for (const linea of ['bicicleta, Raleigh, Scout, 2,150.000,20', 'bicicleta,Raleigh, Scout,2,150.000,20', 'cuadro, Raleigh, Scout,2,150.000,20']) assert.match(lee(linea)[1], /^no sé si 20 son los centavos o el rodado/, linea);   // (tambien con la coma de antes del precio pegada, 23/12/2026)
    bien('bicicleta,Raleigh,Scout,2,150.000,20', 2, '150000', '20');   // (con TODAS pegadas sigue siendo el rodado)
    bien('bicicleta, Raleigh, Scout, 2, 150.000,20,', 2, '150000,20', '');
    bien('bicicleta, Raleigh, Scout, 2, 150.000,20, 26', 2, '150000,20', '26');
    bien('bicicleta, Raleigh, Scout, 2, 150.000, 20', 2, '150000', '20');
  }],
  ['una marca que se llama como una pieza, en el segundo lugar: con el tipo adelante pasa; sin el, se pide (es igual a "Kenda, Cubierta, 2, 15000")', () => {
    bien('bicicleta, Raleigh, Luz, 2, 150000', 2, '150000', '');
    bien('bicicleta, Luz, Scout, 2, 150000, 26', 2, '150000', '26');
    for (const l of ['Raleigh, Luz, 2, 150000, 26', 'Kenda, Cubierta, 2, 15000, 26']) assert.match(lee(l)[1], /adelante/, l);
  }],
  ['los rodados que existen, como se escriban; uno vacio o "-" es sin rodado', () => {
    const buenos = [['12', '12'], ['14', '14'], ['16', '16'], ['18', '18'], ['20', '20'], ['22', '22'], ['24', '24'], ['26', '26'], ['27.5', '27.5'], ['28', '28'], ['29', '29'],
      ['R29', '29'], ['r 29', '29'], ['29"', '29'], ['700', '700'], ['700c', '700c'], ['700 C', '700 C'], ['650b', '650b'], ['-', ''], ['', '']];
    for (const [escrito, queda] of buenos) bien(`bicicleta, Raleigh, Scout, 1, 1000, ${escrito}`, 1, '1000', queda);
    for (const mal of ['7', '15000', '260', '29x', 'x29', '0', '2.6', '27a5', '700cc', 'rr29', '29""']) assert.deepStrictEqual(lee(`bicicleta, Raleigh, Scout, 1, 1000, ${mal}`), [[1, '1000', mal], '', `no conozco el rodado ${mal}`], mal);
  }],
  ['una coma de MENOS: lo que corre un lugar no cierra', () => {
    assert.deepStrictEqual(lee('bicicleta, Raleigh Scout, 2, 150000, 26'), [[150000, '26', ''], '', '¿150000 unidades de Raleigh Scout 2?']);
    assert.deepStrictEqual(lee('accesorio, Bell Casco, 3, 150'), [[150, '0', ''], '', 'no tiene precio']);
    assert.deepStrictEqual(lee('accesorio, Bell Casco, 3, 15000'), [[15000, '0', ''], '', '¿15000 unidades de Bell Casco 3?; no tiene precio']);
    assert.deepStrictEqual(lee('Raleigh Scout, 2'), [null, 'le faltan datos', '']);
    bien('accesorio, Bell, Luz, 500, 500', 500, '500', '');
    assert.deepStrictEqual(lee('accesorio, Bell, Luz, 501, 10'), [[501, '10', ''], '', '¿501 unidades de Bell Luz?']);
  }],
  ['una coma de MAS: tampoco', () => {
    assert.deepStrictEqual(lee('bicicleta, Raleigh, Scout, MTB, aluminio, 2, 150000, 26'), [null, 'le sobran comas', '']);
    assert.deepStrictEqual(lee('bicicleta, Raleigh, Scout, 2, , 150000, 26'), [null, 'le sobran comas', '']);
    assert.deepStrictEqual(lee('bicicleta, Raleigh, Scout, 2, 150000, 26, rojo'), [null, 'le sobran comas', ''], 'no son 150.000,26 con un rodado "rojo"');
    assert.deepStrictEqual(lee('accesorio, Bell, Casco, 3, , 15000'), [[3, '0', '15000'], '', 'no tiene precio; no conozco el rodado 15000']);
    assert.deepStrictEqual(lee('accesorio, Bell, , Casco, 3, 15000'), [null, 'le sobra una coma antes de Casco', '']);
    assert.deepStrictEqual(lee('accesorio, , Bell, Casco, 3, 15000'), [null, 'le sobra una coma antes de Casco', '']);
    assert.deepStrictEqual(lee('accesorio, Bell, Luz, Led, roja, 4, 2500'), [[1, '4', '2500'], '', '«Led» no tiene dónde ir y no se guarda; no conozco el rodado 2500']);
    assert.deepStrictEqual(lee('accesorio, Bell, Luz, Led roja, 4, 2500'), [[4, '2500', ''], '', '«Led roja» no tiene dónde ir y no se guarda']);
    bien('accesorio, , Camara, 4, 2500', 4, '2500', '');
  }],
  ['el tipo en plural o con otro nombre es su tipo, y el modelo no se pierde', () => {
    const que = linea => { const { producto: p, raro } = leerRenglon(linea); return [p.tipo, p.marca, p.modelo, p.cantidad, p.precio_unitario, p.rodado, raro]; };
    assert.deepStrictEqual(que('accesorios, Bell, Casco Sport, 2, 15000'), ['accesorio', 'Bell', 'Casco Sport', 2, '15000', '', '']);
    assert.deepStrictEqual(que('bici, Raleigh, Scout, 2, 150000, 26'), ['bicicleta', 'Raleigh', 'Scout', 2, '150000', '26', '']);
    assert.deepStrictEqual(que('casco, Bell, Super, 3, 15000'), ['accesorio', 'Bell', 'Casco Super', 3, '15000', '', ''], 'que es un casco no se pierde');
    assert.deepStrictEqual(que('CASCOS, Bell, Casco Super, 3, 15000').slice(0, 3), ['accesorio', 'Bell', 'Casco Super']);
    assert.deepStrictEqual(que('casco, Bell, , 3, 15000').slice(2), ['Casco', 3, '15000', '', 'falta el modelo']);
    for (const [escrito, tipo] of [['bicis', 'bicicleta'], ['Bicicletas', 'bicicleta'], ['cuadros', 'cuadro'], ['repuesto', 'accesorio'], ['Repuestos', 'accesorio'], ['otros', 'otro'], ['otro', 'otro']]) {
      assert.deepStrictEqual(que(`${escrito}, Kenda, K1, 4, 2500`), [tipo, 'Kenda', 'K1', 4, '2500', '', ''], escrito);
    }
    assert.deepStrictEqual(que('Raleigh, Scout, 2, 150000, 26'), ['bicicleta', 'Raleigh', 'Scout', 2, '150000', '26', ''], 'sin tipo, una bici');
    for (const marca of ['Bicicross', 'Mi bici', 'Cuadros MTB', 'Los cuadros', 'Accesorios Sur', 'Sur accesorios', 'Otros SA', 'Nosotros']) {
      assert.deepStrictEqual(que(`${marca}, Bell, 2, 9000`), ['bicicleta', marca, 'Bell', 2, '9000', '', ''], marca);
    }
  }],
  ['tres textos antes de los numeros y el primero no es un tipo conocido: se pregunta el tipo, sin boton para darlo por bueno (el modelo se perdia callado)', async () => {
    const TIPO = que => `no conozco el tipo «${que}»: ¿bicicleta, cuadro, accesorio (también un repuesto) u otro? Ponelo adelante`;
    for (const linea of ['guante, Fox, Ranger, 2, 9000', 'guante, Fox, Ranger, , 9000', 'guante, Fox, Ranger', 'guante, Fox, Ranger, 2']) assert.deepStrictEqual(lee(linea), [null, TIPO('guante'), ''], linea);
    assert.deepStrictEqual(lee('Trek, Marlin, aluminio, 1, 250000, 27.5'), [null, TIPO('Trek'), '']);
    assert.deepStrictEqual(lee('Fox, , Ranger, 2, 9000'), [null, 'le sobra una coma antes de Ranger', '']);
    bien('Fox, Ranger, 2, 9000', 2, '9000', '');
    bien('Fox, Ranger, , 9000', 1, '9000', '');
    const j = await abierta();
    await j.dice('guante, Fox, Ranger, 2, 9000');
    assert.ok(j.texto().includes(`• guante, Fox, Ranger, 2, 9000\n   👉 ${TIPO('guante')}\n`), j.texto());
    assert.deepStrictEqual([j.botones(), j.estado()], [['main_menu'], 'FACT_PROV_TEXT']);
    await j.dice('accesorio, Fox, Ranger, 2, 9000');
    assert.deepStrictEqual(j.datos().productos.map(p => [p.tipo, p.marca, p.modelo]), [['accesorio', 'Fox', 'Ranger']]);
  }],
  ['sin tipo y con una pieza donde va la marca ("guante, Fox, 2, 9000"): se pregunta el tipo, no entra callado como una bicicleta; una marca sigue derecho', () => {
    const piezas = ['cubierta', 'Cubiertas', 'cámara', 'camaras', 'guante', 'GUANTES', 'luz', 'luces', 'candado', 'candados', 'inflador', 'infladores', 'asiento', 'asientos', 'pedal', 'pedales', 'cadena', 'cadenas',
      'freno', 'frenos', 'portaequipaje', 'portaequipajes', 'canasto', 'canastos', 'espejo', 'espejos', 'timbre', 'timbres', 'Cubierta Kenda', 'cubierta29', 'Casco infantil', 'cascos Bell'];
    for (const p of piezas) assert.deepStrictEqual(lee(`${p}, Fox, 2, 9000`), [null, `no conozco el tipo «${p}»: ¿bicicleta, cuadro, accesorio (también un repuesto) u otro? Ponelo adelante`, ''], p);
    bien('Raleigh, Scout, 2, 150000', 2, '150000', '');
    for (const marca of ['Luzbel', 'Cadenassi', 'Frenosa', 'La Cadena']) bien(`${marca}, Scout, 2, 150000`, 2, '150000', '');
    for (const linea of ['Kenda, Cubierta, 2, 15000', 'Kenda, Cubierta 29, 2, 15000']) assert.deepStrictEqual(lee(linea), [null, `no conozco el tipo «${linea.split(', ')[1]}»: ¿bicicleta, cuadro, accesorio (también un repuesto) u otro? Ponelo adelante`, ''], linea);   // (la marca primero)
    bien('bici, Kenda, Cubierta, 2, 15000', 2, '15000', '');   // (con el tipo dicho manda lo que escribio)
    for (const con of ['accesorio, Guante, Fox', 'casco, Bell, Nutcase', 'cascos, Bell, Nutcase']) bien(`${con}, 2, 9000`, 2, '9000', '');
  }],
  ['el total, el IVA, un descuento, la seña o el flete no son productos: se dice y no entran', () => {
    for (const [linea, que] of [['TOTAL, , , 25000', 'TOTAL'], ['IVA 21%, , , 94500', 'IVA 21%'], ['Descuento, contado, 1, 5000', 'Descuento'], ['Subtotal, , 2, 5000', 'Subtotal'], ['Sub-total:, , 2, 5000', 'Sub-total:'],
      ['I.V.A., , , 94500', 'I.V.A.'], ['SEÑA, efectivo, 1, 5000', 'SEÑA'], ['Fletes, a casa, 1, 5000', 'Fletes'], ['total, 25000', 'total'],
      ...['Percepción', 'PERCEPCIONES', 'percepcion IIBB', 'Bonificación', 'bonificaciones', 'Dto', 'dto. 10%', 'dtos', 'Envío', 'envios', 'Neto', 'netos', 'Neto gravado', 'Gravado', 'gravados', 'Importe', 'importes', 'Recargo',
        'recargos', 'Redondeo', 'redondeos'].map(que => [`${que}, IIBB, 1, 4000`, que])]) {
      assert.deepStrictEqual(lee(linea), [null, `${que} no es un producto: sacá ese renglón (si es la marca, poné el tipo adelante)`, ''], linea);
    }
    bien('accesorio, Total, Inflador, 2, 5000', 2, '5000', '');
    for (const marca of ['Totalia', 'Netor', 'Dtor', 'Enviosa']) bien(`${marca}, Scout, 2, 5000`, 2, '5000', '');
    bien('Eltotal, Scout, 2, 5000', 2, '5000', '');
    bien('Raleigh, Total, 2, 5000', 2, '5000', '');
  }],
  ['falta el modelo, o el precio es menor que la cantidad (corrido un lugar)', () => {
    assert.deepStrictEqual(lee('accesorio, Bell, , 3, 15000'), [[3, '15000', ''], '', 'falta el modelo']);
    assert.deepStrictEqual(lee('bicicleta, Raleigh Scout, 2, 450, 26'), [[450, '26', ''], '', 'el precio ($26) es menor que la cantidad (450)']);
    assert.deepStrictEqual(lee('accesorio, Bell, Luz, 3, 2,99,'), [[3, '2,99', ''], '', 'el precio ($2,99) es menor que la cantidad (3)']);
    bien('accesorio, Bell, Luz, 3, 3', 3, '3', '');
  }],
  ['la cantidad en letras o "x3" no se saltea como si fuera una descripcion', () => {
    for (const mal of ['dos', 'x3', 'X 3', 'x3 u.', 'Una', 'un par', 'media docena', 'dos cajas']) for (const sigue of ['350, 20', '450, 26', '15000', '']) {
      assert.deepStrictEqual(lee(`accesorio, Bell, Casco, ${mal}, ${sigue}`), [null, SIN_CANTIDAD, ''], `${mal}, ${sigue}`);
    }
    for (const describe of ['dos velocidades', 'unisex', 'Box3', 'x3 led']) assert.deepStrictEqual(lee(`accesorio, Bell, Casco, ${describe}, 4, 2500`), [[4, '2500', ''], '', `«${describe}» no tiene dónde ir y no se guarda`]);
  }],
  ['el precio: vacio, en 0 o escrito de una forma que no es un numero', () => {
    for (const cero of ['0', '0,00', '$0']) assert.deepStrictEqual(lee(`accesorio, Bell, Casco, 3, ${cero}`), [[3, '0', ''], '', 'el precio es 0'], cero);
    for (const pegado of ['bicicleta,Raleigh,Scout,3,0,26', 'bicicleta,Raleigh,Scout,3,,26', 'accesorio,Bell,Casco,3,,26']) assert.deepStrictEqual(lee(pegado)[0], [3, '0', '26'], pegado);
    assert.deepStrictEqual(lee('accesorio, Bell, Casco, 3, 0, 26'), [[3, '0', '26'], '', 'el precio es 0']);
    assert.deepStrictEqual(lee('accesorio, Bell, Casco, 3, , 26'), [[3, '0', '26'], '', 'no tiene precio']);
    assert.deepStrictEqual(lee('accesorio, Bell, Casco'), [[1, '0', ''], '', 'no tiene precio']);
    for (const mal of ['.', 'mil', '15 mil', '1.50.0', '-5', '$']) assert.deepStrictEqual(lee(`accesorio, Bell, Casco, 3, ${mal}`), [null, `no entendí el precio ${mal}`, ''], mal);
  }],
  ['la cantidad: vacia es 1; una que no es un numero entero no se entiende', () => {
    bien('accesorio, Bell, Casco, , 15000', 1, '15000', '');
    for (const mal of ['2 cajas', '-3', '10 a 12', '2,5']) assert.deepStrictEqual(lee(`accesorio, Bell, Casco, ${mal}, 15000`), [null, SIN_CANTIDAD, ''], mal);
  }],

  ['por el chat: lo que no cierra se pregunta, renglon por renglon, y con "Están bien así" sigue como lo lei', async () => {
    const j = await abierta();
    await j.dice('bicicleta, Raleigh, Scout, 2, 1.234,56, 26\naccesorio, B&B, Casco, 3, 0\naccesorio, B&B, Luz, 600, 10');
    assert.strictEqual(j.texto(), '❓ <b>Hay 2 renglón(es) que no me cierran:</b>\n\n• accesorio, B&amp;B, Casco, 3, 0\n   👉 el precio es 0: lo leí como 3 u. x $0\n\n• accesorio, B&amp;B, Luz, 600, 10\n   👉 ¿600 unidades de B&amp;B Luz?: lo leí como 600 u. x $10\n\n'
      + 'Si están bien así, tocá el botón. Si no, corregilos y mandame la lista completa de nuevo.');
    assert.deepStrictEqual(j.ultimo().reply_markup.inline_keyboard.flat().map(b => b.text), ['✅ Están bien así', '❌ Cancelar']);
    assert.deepStrictEqual(j.botones(), ['fprov_igual', 'main_menu']);
    assert.strictEqual(j.estado(), 'FACT_PROV_DUDA');
    await j.toca('fprov_igual');
    assert.match(j.texto(), /^📦 <b>3 producto\(s\) a cargar:<\/b>\n\n1\. <b>Raleigh Scout<\/b> \(bicicleta\) R26\n   2u × \$1234,56\n\n2\. <b>B&amp;B Casco<\/b> \(accesorio\)\n   3u × \$0\n\n3\. [\s\S]*¿Dónde ingresan estos productos\?$/);
    assert.deepStrictEqual(j.botones(), ['fprov_local', 'fprov_galpon', 'main_menu']);
    await j.toca('fprov_local', 'fprov_ok');
    assert.deepStrictEqual(compras(), [['Scout', '2', '1234,56', '26', 'local'], ['Casco', '3', '0', '', 'local'], ['Luz', '600', '10', '', 'local']]);
  }],
  ['la pregunta dice como lo lei, con el rodado si tiene', async () => {
    const j = await abierta();
    await j.dice('bicicleta, Raleigh, Scout, 2, 1, 234');
    assert.ok(j.texto().includes('   👉 el precio ($1) es menor que la cantidad (2); no conozco el rodado 234: lo leí como 2 u. x $1, rodado 234\n\n'), j.texto());
  }],
  ['el segundo toque de "Están bien así" no dice que se cerro: la carga sigue abierta (tambien con la vista previa); ya guardada, si', async () => {
    const j = await abierta();
    await j.dice('accesorio, Bell, Casco, 3, 0');
    const igual = j.crudos()[0], YA = 'ℹ️ Eso ya está: la carga que tenés abierta tiene 1 producto(s). Seguí con los botones del último mensaje.';
    await j.tocaCrudo(igual);
    const [local] = j.crudos(), antes = j.datos();
    await j.tocaCrudo(igual);
    assert.deepStrictEqual([j.texto(), j.estado(), j.datos()], [YA, 'FACT_PROV_UBIC', antes]);
    await j.tocaCrudo(local);
    const [guardar] = j.crudos();
    await j.tocaCrudo(igual);
    assert.deepStrictEqual([j.texto(), j.estado()], [YA, 'FACT_PROV_CONF']);
    await j.tocaCrudo(guardar);
    assert.deepStrictEqual(compras(), [['Casco', '3', '0', '', 'local']]);
    await j.tocaCrudo(igual);
    assert.strictEqual(j.texto(), CERRADA);
  }],
  ['...o se manda la lista corregida, y el boton de la lista de antes ya no la carga', async () => {
    const j = await abierta();
    await j.dice('bicicleta, Raleigh Scout, 2, 150000, 26');
    const viejo = j.crudos()[0];
    assert.ok(partir(viejo).marca);
    await j.dice('bicicleta, Raleigh, Scout, 2, 150000, 26');
    assert.strictEqual(j.estado(), 'FACT_PROV_UBIC');
    assert.deepStrictEqual(j.datos().productos.map(p => [p.modelo, p.cantidad]), [['Scout', 2]]);
    assert.match(j.datos().factura, /^[0-9a-f]{6}$/, 'una foto se le puede sumar');
    const corregida = j.datos();
    await j.tocaCrudo(viejo);
    assert.strictEqual(j.texto(), 'ℹ️ Eso ya está: la carga que tenés abierta tiene 1 producto(s). Seguí con los botones del último mensaje.');
    assert.deepStrictEqual([j.estado(), j.datos()], ['FACT_PROV_UBIC', corregida], 'la corregida sigue igual');
  }],
  ['con una duda nueva, el boton de la duda anterior es de otra carga', async () => {
    const j = await abierta();
    await j.dice('accesorio, Bell, Casco, 3, 0');
    const viejo = j.crudos()[0];
    await j.dice('accesorio, Bell, Luz, 4, 0');
    await j.tocaCrudo(viejo);
    assert.match(j.texto(), /otra carga: no toqué nada\.\nLa que tenés abierta es <b>la carga de 1 producto\(s\) en COMPRAS<\/b>/);
    assert.strictEqual(j.estado(), 'FACT_PROV_DUDA');
  }],
  ['lo que no se entiende no tiene boton: se corrige; lo que no cierra va en la misma lista, y una duda de antes deja de valer', async () => {
    const j = await abierta();
    await j.dice('accesorio, Bell, Casco, 3, 0');
    const viejo = j.crudos()[0];
    await j.dice('accesorio, Bell, Casco, 2 cajas, 700\n\naccesorio, Bell, Luz, 3, 0\n  Casco solo\naccesorio, Bell, Bolso, 1, 700');
    assert.strictEqual(j.texto(), '❌ <b>Hay 3 renglón(es) que no me cierran:</b>\n\n'
      + `• accesorio, Bell, Casco, 2 cajas, 700\n   👉 ${SIN_CANTIDAD}\n\n`
      + '• accesorio, Bell, Luz, 3, 0\n   👉 el precio es 0: lo leí como 3 u. x $0\n\n• Casco solo\n   👉 le faltan datos\n\n'
      + 'Corregilos y mandame la lista completa de nuevo:\n<code>Tipo, Marca, Modelo, Cantidad, Precio, Rodado</code>');
    assert.deepStrictEqual(j.botones(), ['main_menu']);
    assert.strictEqual(j.estado(), 'FACT_PROV_TEXT');
    await j.tocaCrudo(viejo);
    assert.strictEqual(j.texto(), CERRADA);
  }],
  ['si ningun renglon tiene tres datos, el formato de siempre', async () => {
    const j = await abierta();
    await j.dice('uno, dos\ntres');
    assert.strictEqual(j.texto(), '❌ No pude leer los productos. Revisá el formato:\n<code>Tipo, Marca, Modelo, Cantidad, Precio, Rodado</code>\nUn producto por línea.');
    assert.strictEqual(j.estado(), 'FACT_PROV_TEXT');
  }],
  ['muchos renglones que no cierran: se nombran diez y se dice cuantos quedan; uno larguisimo se corta', async () => {
    const j = await abierta();
    await j.dice([`accesorio, Bell, ${'&'.repeat(300)}, 3, 0`, ...Array.from({ length: 11 }, (_, i) => `accesorio, Bell, Casco${i}, 3, 0`)].join('\n'));
    assert.ok(j.texto().includes(`• accesorio, Bell, ${'&amp;'.repeat(103)}\n`), j.texto().slice(0, 900));
    assert.match(j.texto(), /Casco8, 3, 0\n   👉 el precio es 0: lo leí como 3 u\. x \$0\n\n…y 2 más\.\n\nSi están bien así/);
    assert.doesNotMatch(j.texto(), /Casco9/);
    await j.dice(`accesorio, Bell, Casco, 3, 700, ${'z'.repeat(900)}`);
    assert.ok(j.texto().includes(`   👉 no conozco el rodado ${'z'.repeat(339)}\n`) && j.texto().length < 800, j.texto());
    await j.dice(Array.from({ length: 10 }, (_, i) => `accesorio, Bell, Casco${i}, 3, 0`).join('\n'));
    assert.match(j.texto(), /Casco9, 3, 0\n   👉 el precio es 0: lo leí como 3 u\. x \$0\n\nSi están bien así/);
  }],
  ['volver al Menú con la duda abierta dice que la cerro', async () => {
    const j = await abierta();
    await j.dice('accesorio, Bell, Casco, 3, 0');
    assert.ok(partir(j.crudos()[1]).marca, 'su Cancelar lleva la marca');
    await j.tocaCrudo('main_menu');
    assert.match(j.texto(), /^ℹ️ Cerré sin guardar <b>la carga de 1 producto\(s\) en COMPRAS<\/b>/);
  }],

  ['DONDE INGRESA se puede cambiar desde el mensaje anterior: la vista previa vieja ya no guarda (dice donde va ahora) y la nueva si', async () => {
    const j = await abierta();
    await j.dice('accesorio, Bell, Casco, 3, 15000');
    const [local, galpon, cancelar] = j.crudos();
    await j.tocaCrudo(local);
    assert.match(j.texto(), /Confirmar carga en local/);
    const [guardarLocal] = j.crudos();
    await j.tocaCrudo(local);
    assert.strictEqual(j.crudos()[0], guardarLocal, 'el mismo lugar otra vez: la misma vista previa');
    await j.tocaCrudo(galpon);
    assert.match(j.texto(), /Confirmar carga en galpon/);
    assert.strictEqual(j.datos().ubicacion, 'galpon');
    const [guardarGalpon] = j.crudos();
    await j.tocaCrudo(guardarLocal);
    assert.strictEqual(j.texto(), '⚠️ No guardé nada: esa vista previa quedó vieja, porque después cambiaste dónde ingresa. Ahora va a <b>galpon</b>: usá los botones del último mensaje.');
    assert.strictEqual(compras().length, 0);
    await j.tocaCrudo(local);
    assert.match(j.texto(), /Confirmar carga en local/, 'y de vuelta');
    await j.tocaCrudo(guardarGalpon);
    assert.match(j.texto(), /Ahora va a <b>local<\/b>/);
    await j.tocaCrudo(galpon);
    await j.toca('fprov_ok');
    assert.deepStrictEqual(compras(), [['Casco', '3', '15000', '', 'galpon']]);
    await j.tocaCrudo(local);
    assert.strictEqual(j.texto(), CERRADA);
    assert.deepStrictEqual(j.botones(), ['fact_prov', 'main_menu']);
    await j.tocaCrudo(cancelar);
    assert.match(j.texto(), /^Hola <b>/);
  }],
  ['...el Cancelar del primer mensaje sigue siendo el suyo despues de cambiar; el Galpón de otra carga no la cambia', async () => {
    const j = await abierta();
    await j.dice('accesorio, Bell, Casco, 3, 15000');
    const [local, galpon, cancelar] = j.crudos();
    await j.tocaCrudo(local, galpon, cancelar);
    assert.match(j.texto(), /^Hola <b>/);
    assert.strictEqual(j.estado(), '');
    await j.toca('fact_prov_texto');
    await j.dice('accesorio, Bell, Luz, 4, 500');
    await j.toca('fprov_local');
    await j.tocaCrudo(galpon);
    assert.match(j.texto(), /otra carga: no toqué nada/);
    assert.strictEqual(j.datos().ubicacion, 'local');
  }],
  ['un Galpón de antes de la marca, con la vista previa abierta, tampoco cambia nada', async () => {
    const u = persona('administrador'), j = como(u);
    await sim.planilla({ USUARIOS: [u], COMPRAS: [], SESIONES: [sesion(u, 'FACT_PROV_CONF', { ubicacion: 'local', driveUrl: null, carga: 'ab12cd', productos: [{ tipo: 'otro', marca: 'A', modelo: 'B', cantidad: 1, precio_unitario: '1', rodado: '' }] })] });
    await j.tocaCrudo('fprov_galpon');
    assert.match(j.texto(), /otra carga: no toqué nada/);
    assert.strictEqual(JSON.parse(sesionDe(u).datos).ubicacion, 'local');
  }],
]);
