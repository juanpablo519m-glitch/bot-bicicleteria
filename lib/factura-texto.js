'use strict';
// LA CARGA DE UNA FACTURA ESCRITA A MANO (22/12/2026): un producto por renglon, separado por comas. Una coma de mas o de menos corre todo un lugar ("bicicleta, Raleigh
// Scout, 2, 150000, 26" eran 150.000 bicis a $26) y pasaba a la vista previa como bueno. Ahora el renglon que no cierra se PREGUNTA: el que no se entiende se corrige; el
// que se entiende pero es raro (muchas unidades, sin precio, un rodado que no existe) lo puede dar por bueno quien carga. Regla 18: su propio archivo (salio de handlers.js).
const { esc, isEmpty, listaDeProductos } = require('./utils');
const { limpiarPrecio, precioValido, conComa } = require('./importes');
const { leerCantidad, cantidadPartida } = require('./cantidades');
const { DONDE, cargaNueva } = require('./factura-carga');

/** El primer campo que dice el tipo, como se escriba. (Un casco es un accesorio, y que es un casco queda en el modelo.) */
const TIPOS = [[/^(?:bicis?|bicicletas?)$/i, 'bicicleta'], [/^cuadros?$/i, 'cuadro'], [/^(?:accesorios?|repuestos?|cascos?)$/i, 'accesorio'], [/^otros?$/i, 'otro']];
/** Un renglon de la factura que no es un producto. */
const NO_ES_PRODUCTO = /^(?:sub\W?total(?:es)?|total(?:es)?|iva|i\.v\.a|descuentos?|dtos?|bonificaci[oó]n(?:es)?|percepci[oó]n(?:es)?|recargos?|redondeos?|netos?|gravados?|importes?|señas?|fletes?|env[ií]os?)(?!\p{L})/iu;
/** Una pieza donde va el tipo o la marca ("guante, Fox, 2, 9000"): sin el tipo adelante entraba callada como una bicicleta. */
const PIEZA = /^(?:cubiertas?|c[aá]maras?|guantes?|luz|luces|candados?|inflador(?:es)?|asientos?|pedal(?:es)?|cadenas?|frenos?|cascos?|portaequipajes?|canastos?|espejos?|timbres?)(?!\p{L})/iu;
const sinTipo = que => ({ ilegible: `no conozco el tipo «${que}»: ¿bicicleta, cuadro, accesorio (también un repuesto) u otro? Ponelo adelante` });
/** Una cantidad que no esta en cifras ("dos", "x3", "un par"): no es una descripcion. */
const CANTIDAD_EN_LETRAS = /^(?:x\s*\d+|un[oa]?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|quince|veinte|par|docena|media docena)(?:\s*(?:u|un|unidad|unidades|par|pares|docenas?|cajas?)\.?)?$/i;
const CANTIDAD_RARA = 500;   // (de ahi para arriba casi siempre es el precio, corrido un lugar)
const RODADO = /^(?:r\s*)?(?:(12|14|16|18|20|22|24|26|27[.,]5|28|29)"?|((?:650|700)\s*[abc]?))$/i;
const SIN_CANTIDAD = 'no entendí la cantidad: va un número entero, sin coma (ej: 3)';
const FORMATO = '<code>Tipo, Marca, Modelo, Cantidad, Precio, Rodado</code>';
const MOSTRAR = 10, LARGO = 120;

/** El rodado como se guarda ("R29" es "29", "27,5" es "27.5"; vacio o "-", ''), o null si no es uno que exista. */
function rodadoDe(texto) {
  if (isEmpty(texto)) return '';
  const m = RODADO.exec(texto);
  return m && (m[2] || m[1].replace(',', '.'));
}

/** El precio y el rodado: lo que sigue a la cantidad. `crudos`: esos campos SIN recortar (los espacios dicen si "15000,26" es un precio con centavos o un precio y un rodado).
 *  conEspacios: si alguna coma del renglon lleva un espacio despues. { precio, rodado } o { ilegible }. */
function precioYRodado(crudos, tipo, conEspacios) {
  const campos = crudos.map(x => x.trim()), comaAlFinal = !campos[campos.length - 1];   // (solo se mira con un precio, o sea con un campo: uno solo no puede ser a la vez el precio y la coma vacia del final)
  while (campos.length && !campos[campos.length - 1]) campos.pop();
  const [precio = '', sigue] = campos;
  const separado = { precio, rodado: campos.slice(1).join(',') };
  if (!precio || !/^\d{1,2}$/.test(sigue) || (/^\s/.test(crudos[1]) && campos.length < 3)) return separado;
  const junto = { precio: `${precio},${sigue}`, rodado: campos.slice(2).join(',') };
  if (rodadoDe(junto.rodado) === null) return separado;
  if (rodadoDe(separado.rodado) === null) return junto;
  if (comaAlFinal) return junto;
  // (en una bici con todo pegado es el rodado; si alguna otra coma lleva espacio y esta no, "2, 150.000,20" o "Mojave, 2,150.000,20", pueden ser los centavos: se pregunta, 22 y 23/12/2026)
  if (['bicicleta', 'cuadro'].includes(tipo) && !conEspacios) return separado;
  return { ilegible: `no sé si ${sigue} son los centavos o el rodado: con un espacio adelante (${precio}, ${sigue}) es el rodado; con una coma al final (${precio},${sigue},) son centavos` };
}

/** Un renglon: { producto, raro } (raro: por que no cierra, si no cierra) o { ilegible } (por que no se entiende). */
function leerRenglon(linea) {
  const crudos = linea.split(','), p = crudos.map(x => x.trim());
  if (NO_ES_PRODUCTO.test(p[0])) return { ilegible: `${p[0]} no es un producto: sacá ese renglón (si es la marca, poné el tipo adelante)` };
  if (p.length < 3) return { ilegible: 'le faltan datos' };
  const dicho = TIPOS.find(([re]) => re.test(p[0]))?.[1];
  const pieza = !dicho && p.slice(0, 2).find(x => PIEZA.test(x));   // (tambien "Kenda, Cubierta, 2, 15000", con la marca primero)
  if (pieza) return sinTipo(pieza);
  let i = dicho ? 1 : 0;
  const tipo = dicho || 'bicicleta', marca = p[i++], modelo = p[i++] || '';
  const nombre = dicho && /casco/i.test(p[0]) && !/casco/i.test(modelo) ? `Casco ${modelo}`.trim() : modelo;
  // El ejemplo viejo pedia una Descripcion despues del modelo: COMPRAS no tiene esa columna. (22/12/2026: antes se salteaba callada; ahora se pregunta, diciendo que no se
  // guarda) (lo que arranca con una cifra o un menos -"1.000", "2 cajas",
  // "-3"- no es una descripcion; y con la marca o el modelo vacios lo que se saltea ES el modelo: sobro una coma)
  let aparte = '';
  if (CANTIDAD_EN_LETRAS.test(p[i])) return { ilegible: SIN_CANTIDAD };
  if (/^[^\d-]/.test(p[i]) && (p[i + 1] || !dicho)) {
    if (!marca || !modelo) return { ilegible: `le sobra una coma antes de ${p[i]}` };
    // (22/12/2026, decision del director: "guante, Fox, Ranger, 2, 9000" entraba como una bici "guante Fox" y Ranger se perdia. No lleva boton: hay que escribir el tipo)
    if (!dicho) return sinTipo(marca);
    aparte = p[i++];
  }
  const cantidad = /\d/.test(p[i]) ? leerCantidad(p[i]) : 1;   // (vacia, o una descripcion sin nada despues, es 1)
  if (!cantidad || cantidadPartida(crudos, i)) return { ilegible: SIN_CANTIDAD };
  const { precio, rodado, ilegible } = precioYRodado(crudos.slice(i + 1), tipo, /,\s/.test(linea));
  if (ilegible) return { ilegible };
  const limpio = limpiarPrecio(precio), conocido = rodadoDe(rodado);
  if (limpio === 'x') return { ilegible: `no entendí el precio ${precio}` };
  if (conocido === null && rodado.includes(',')) return { ilegible: 'le sobran comas' };
  const muchas = cantidad > CANTIDAD_RARA && `¿${cantidad} unidades de ${`${marca} ${nombre}`.trim()}?`;
  const raro = [
    !modelo && 'falta el modelo',
    aparte && `«${aparte}» no tiene dónde ir y no se guarda`,
    muchas || (precioValido(limpio) && Number(limpio) < cantidad && `el precio ($${conComa(limpio)}) es menor que la cantidad (${cantidad})`),
    !precioValido(limpio) && (limpio ? 'el precio es 0' : 'no tiene precio'),
    conocido === null && `no conozco el rodado ${rodado}`,
  ].filter(Boolean).join('; ');
  return { producto: { tipo, marca, modelo: nombre, cantidad, precio_unitario: precioValido(limpio) ? conComa(limpio) : '0', rodado: conocido ?? rodado }, raro };
}

/** Por que se pregunta un renglon; del que se entiende, tambien como se leyo. */
const porQue = ({ producto: p, ilegible, raro }) => ilegible || `${raro}: lo leí como ${p.cantidad} u. x $${p.precio_unitario}${p.rodado && `, rodado ${p.rodado}`}`;

/** ¿Con la sesion en ese estado, un texto es la lista? (tambien la corregida, con la pregunta abierta) */
const esperaLista = estado => ['FACT_PROV_TEXT', 'FACT_PROV_DUDA'].includes(estado);

/** La vista previa de la lista, con donde ingresa. `decir(texto, botones)` le contesta; `guardar(estado, datos)` deja la sesion. */
async function mostrarLista(productos, { decir, guardar }) {
  await guardar('FACT_PROV_UBIC', { ...cargaNueva(), productos, driveUrl: null });
  await decir(`${listaDeProductos(`📦 <b>${productos.length} producto(s) a cargar:</b>\n\n`, productos, 3800)}¿Dónde ingresan estos productos?`, DONDE);
}

/** El texto con la lista: si todo cierra, la vista previa; si no, dice que renglones no y por que. */
async function recibirLista(texto, voz) {
  const leidos = texto.split('\n').filter(l => l.trim()).map(l => ({ linea: l.trim(), ...leerRenglon(l) }));
  if (leidos.every(x => x.linea.split(',').length < 3)) return voz.decir(`❌ No pude leer los productos. Revisá el formato:\n${FORMATO}\nUn producto por línea.`);
  const productos = leidos.map(x => x.producto), mal = leidos.filter(x => x.ilegible || x.raro);
  if (!mal.length) return mostrarLista(productos, voz);
  const cuales = `<b>Hay ${mal.length} renglón(es) que no me cierran:</b>\n\n`
    + mal.slice(0, MOSTRAR).map(x => `• ${esc(x.linea.slice(0, LARGO))}\n   👉 ${esc(porQue(x).slice(0, 3 * LARGO))}\n\n`).join('')
    + (mal.length > MOSTRAR ? `…y ${mal.length - MOSTRAR} más.\n\n` : '');
  if (mal.some(x => x.ilegible)) {
    await voz.guardar('FACT_PROV_TEXT', {});   // (la pregunta de una lista anterior, si habia, ya no vale)
    return voz.decir(`❌ ${cuales}Corregilos y mandame la lista completa de nuevo:\n${FORMATO}`, [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
  }
  await voz.guardar('FACT_PROV_DUDA', { productos });
  return voz.decir(`❓ ${cuales}Si están bien así, tocá el botón. Si no, corregilos y mandame la lista completa de nuevo.`,
    [[{ text: '✅ Están bien así', callback_data: 'fprov_igual' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
}

module.exports = { leerRenglon, esperaLista, recibirLista, mostrarLista };
