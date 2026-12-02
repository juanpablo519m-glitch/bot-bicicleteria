'use strict';
// Los IMPORTES que se escriben a mano (ventas, datos de factura): partir bien el texto separado por comas, limpiar el numero y mostrarlo como la planilla (es_AR).
// UN tema (la biblioteca, 23/11/2026): antes vivian en utils.js. Puras, sin red. Prueba: tests/importes.test.js.
const { round5000 } = require('./config');

// El texto de una venta o de unos datos de factura se parte por comas, y un importe con coma decimal ("99,5", "1.250,50", "$ 99,5") queda partido en dos:
// el "5" parecia otro campo (la forma de pago, el mail) y todo se corria un lugar. Estas ayudas lo resuelven SIN adivinar centavos: lo dudoso se pregunta.

// El lugar del DNI o CUIT entre los campos (-1 si no hay): un campo entero de 7 u 8 cifras, o un CUIT con guiones. Con el nombre con coma, queda mas adelante.
function indiceDni(campos) {
  const limpio = x => x.replace(/\s/g, '');
  return campos.findIndex(x => /^\d{2}-\d{7,8}-\d$/.test(limpio(x)) || /^\d{7,8}$/.test(limpio(x)));
}

// Como se lee lo que hay en el lugar `i` (el del precio) y el campo que le sigue:
//  - 'separado': no es un importe partido (el precio no es un numero solo, o lo que sigue no son uno o dos digitos sueltos), o es un numero suelto que es otro dato (un mail
//    o un telefono despues: "280000, 12, juan@mail.com" son 12 cuotas y un mail): se deja como esta.
//  - 'junto': importe + decimal ("99" + "5" -> "99,5") SIN duda: datos de factura (despues del precio van el mail y el telefono: uno o dos digitos ahi no son nada), o
//    hay MAS campos de los que el formato admite despues del precio (`restoMax`) y el que sigue no puede ser una forma de pago (un mail, un telefono, un numero).
//  - 'duda': hay forma de pago (venta) y lo que sigue parece una forma de pago ("280000, 12, cuotas sin interes", "99, 5, Efectivo") o no sigue nada ("280000, 12" con la
//    cuenta justa de campos: ¿12 centavos o la forma de pago "12"? una forma de pago que es solo cifras no es forma de pago): pueden ser centavos o cuotas. NO se adivina:
//    se le pregunta (dudaDeMonto).
//  `soloSiSobra` (la carga manual de productos, donde despues del precio puede venir el rodado, que son cifras): solo se une si sobran campos; nunca pregunta.
function lecturaDelMonto(campos, i, { formaDePago = false, restoMax = Infinity, soloSiSobra = false } = {}) {
  const precio = campos[i], decimal = campos[i + 1], sigue = campos[i + 2];   // (un lugar que no existe da undefined: no cumple ninguna de las dos formas)
  if (!(/^\$?\s*\d[\d.]*$/.test(precio) && /^\d{1,2}$/.test(decimal))) return 'separado';
  if (!formaDePago && !soloSiSobra) return 'junto';
  const sobra = campos.length - (i + 1) > restoMax;
  if (soloSiSobra) return sobra ? 'junto' : 'separado';
  if (!/@/.test(sigue) && !/^[\d\s+()-]*$/.test(sigue)) return 'duda';   // (sin nada despues, `sigue` es undefined: "undefined" no es ni un mail ni cifras, y tambien es duda)
  return sobra ? 'junto' : 'separado';
}

// Si hay duda, los dos importes posibles ({ junto: '99,5', suelto: '99', resto: '5' }); si no, null.
function dudaDeMonto(campos, i, opciones) {
  if (lecturaDelMonto(campos, i, opciones) !== 'duda') return null;
  return { junto: `${campos[i]},${campos[i + 1]}`, suelto: campos[i], resto: campos[i + 1] };
}

// Une el importe con su decimal ("99" + "5" -> "99,5") solo cuando la lectura es 'junto'. `lectura` es lo que el usuario eligio cuando se le pregunto una duda
// ('junto' o 'separado'); sin ella, la que sale de lecturaDelMonto (y una duda queda sin unir: el que llama pregunta antes).
function unirPrecio(campos, i, { formaDePago = false, restoMax = Infinity, soloSiSobra = false, lectura } = {}) {
  const l = lectura || lecturaDelMonto(campos, i, { formaDePago, restoMax, soloSiSobra });
  if (l !== 'junto' || lecturaDelMonto(campos, i) === 'separado') return campos;   // (la eleccion "junto" solo vale si de verdad son un importe y su decimal)
  return [...campos.slice(0, i), `${campos[i]},${campos[i + 1]}`, ...campos.slice(i + 2)];
}

// En una venta el campo que sigue a la forma de pago es el mail; si lo que hay NO es un mail (sin "@") ni un telefono (solo cifras, espacios, "+", "()", "-"), es el resto de la
// forma de pago ("Visa, 3 cuotas"): va sumado a ella, como en la venta rapida. Devuelve { forma_pago, mail }.
function ubicarMail(forma, mail) {
  if (!mail || /@/.test(mail) || /^[\d\s+()-]+$/.test(mail)) return { forma_pago: forma, mail };
  return { forma_pago: [forma, mail].filter(Boolean).join(', '), mail: '' };
}

// El importe como se escribe en la planilla (es_AR): un numero con coma decimal ("99,5"), no un texto con punto que parece fecha ("99.5") o miles.
const conComa = p => String(p ?? '').replace('.', ',');

// El importe escrito ("280000", "1.250,50", "$ 99,5", "99.5") como numero para la planilla: sin "$" ni espacios. Con coma, la coma es el decimal y los puntos son miles
// ("1250.50"); sin coma, UN solo punto seguido de 1 o 2 cifras es el decimal ("99.5", "1250.50") y seguido de 3 son miles ("1.250"). Los puntos de miles van en grupos de 3
// ("12.34.5" no). Lo que no es un numero normal ("1e5", "0x10", "Infinity", "-5", "abc") da 'x' (para que el bot lo rechace); vacio da vacio (precioValido tampoco lo acepta).
// Un espacio dentro del numero solo vale como separador de miles, en grupos de 3 ("1 500", "15 000"): "12 34" NO es 1234.
function limpiarPrecio(raw) {
  const sinPeso = String(raw ?? '').replace(/\$/g, '').trim();
  if (sinPeso === '') return /\S/.test(String(raw ?? '')) ? 'x' : '';
  if (/\s/.test(sinPeso) && !/^\d{1,3}(\s\d{3})+(,\d+)?$/.test(sinPeso)) return 'x';
  const t = sinPeso.replace(/\s/g, '');
  const miles = /^(\d{1,3}(\.\d{3})+|\d+)$/;
  const [entero, decimal, ...demas] = t.split(',');
  if (demas.length) return 'x';
  if (decimal !== undefined) return miles.test(entero) && /^\d+$/.test(decimal) ? `${entero.replace(/\./g, '')}.${decimal}` : 'x';
  if (/^\d+\.\d{1,2}$/.test(t)) return t;
  return miles.test(t) ? t.replace(/\./g, '') : 'x';
}

// Un precio ya limpio (limpiarPrecio) es valido si es un numero normal MAYOR A 0: cifras con, a lo sumo, un decimal. Vacio, "x", "1e5", "-5", "Infinity" y "0" ("0,00") no: una
// venta o una factura a $0 es un error de tipeo, no un precio (auditoria del stock, 24/11/2026).
const precioValido = p => /^\d+(\.\d+)?$/.test(String(p)) && Number(p) > 0;

// El precio de la ficha y del detalle: redondeado a 5000 como se cargan los precios, pero un precio positivo NUNCA se muestra "$0" (uno de 1 a 2499 redondea a 0): ahi
// se muestra el valor tal cual. Sin precio (vacio, 0 o no numerico), `vacio` ("-" o "n/n").
function precioMostrado(valor, vacio) {
  const n = Number(valor);
  if (!(n > 0 && Number.isFinite(n))) return vacio;
  return '$' + (round5000(n) || n).toLocaleString('es-AR');
}

module.exports = { indiceDni, lecturaDelMonto, dudaDeMonto, unirPrecio, ubicarMail, conComa, limpiarPrecio, precioValido, precioMostrado };
