'use strict';
// QUE DICE UNA FRASE ESCRITA A MANO (22/12/2026): las palabras que cambian el sentido de un formulario ("no", "mañana", "seña", "digo") y los numeros escritos como se
// hablan ("15 lucas", "un par de", "x 3"). El bot leia los campos por su lugar y no miraba que decian: "Pedro, al final no llevo la Raleigh" era una venta.
// Solo LEE: que se hace con cada cosa lo decide lib/control-texto.js. Regla 18: su propio archivo. Puro.
const { norm } = require('./utils');

const NUMEROS = { cero: 0, un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15,
  veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500 };
const EN_LETRAS = Object.keys(NUMEROS).join('|');
/** El numero que dice un texto entero, en cifras o en letras ("3", "doce"); undefined si no es eso. */
const numeroDe = t => (/^\d+$/.test(t) ? Number(t) : NUMEROS[norm(t)]);

// ¿Pide cerrar lo que esta abierto? ("no", "cancelar, me equivoqué de bici", "pará"). "para Juan" no: solo con su tilde, o sola.
const CIERRA_ENTERO = /^(?:no|no no|no gracias|mejor no|nada|menu|volver|volve|atras|salir|inicio|basta|para|no para|deja|dejalo)$/;
const CANCELA_SOLO = /^cancel(?:a|ar|alo|o|emos)(?: (?:todo|eso|esto|el rechazo))?$/;
// ("me equivoqué, son 280000" no cierra: trae el dato bueno)
const CIERRA_AL_EMPEZAR = /^(?:cancel(?:a|ar|alo|ado|o|emos)|volver al menu|deja(?:lo)? asi|me equivoque(?!.*\d)|olvidate|olvidalo)(?![a-z])/;
const corrido = texto => norm(texto.replace(/[/.,;:!¡\s]+/g, ' '));
/** ¿Pide cerrar y nada mas? ("cancelado por el proveedor" es un motivo, no un pedido) */
const cierraSola = texto => CIERRA_ENTERO.test(corrido(texto)) || CANCELA_SOLO.test(corrido(texto)) || /^\s*(?:no[\s,]+)?pará(?!\p{L})/iu.test(texto);
const cierra = texto => cierraSola(texto) || (CIERRA_AL_EMPEZAR.test(corrido(texto)) && !/,.*\d/.test(texto));   // ("Cancela María, casco, 45000" son datos: se pregunta)

// Lo que cambia el sentido, del mas preciso al mas general (gana el primero). Se busca en el texto sin tildes ni mayusculas; la seña, ademas, en el texto tal cual (sin la
// ñ, "Sena" es un apellido). Los verbos, por sus formas: "borr\w*" era tambien Borrelli, y "saca" un saca bielas.
const MOTIVOS = [
  ['devolucion', /\b(?:devol\w*|devuel\w*|de vuelta|(?:en|como) parte de pago)\b/],
  ['taller', /\b(?:services?|servicio de|arregl\w*|reparacion|reparar|colocacion|colocar|mano de obra|(?<!kits? )(?<!kits? de )parche (?:a|al|en|de)|(?:del|al|en el) taller)\b/],
  ['cambio', /\bpor otr[ao]s?\b|\bcambi(?:o|a|ar) (?:de|la|el|las|los|por|su|sus)\b/],
  ['sena', /\b(?:a cuenta|anticipo|adelanto|(?:una|de|dejo|con) sena|sena (?=\d))|, *sena *(?:,|$)/],
  ['prestamo', /\b(?:preste|presto|prestad[ao]|prestamo|probo|probar|a prueba(?! de)|mirar)\b/],
  ['regalo', /\b(?:regal(?:o|a|e|ar|aron|amos|ame|ad[ao]s?|al[oae]|arl[oae]|aselo)|sin cargo|gratis|bonificad[ao])\b/],
  ['anular', /\b(?:anul\w*|borr(?:a|o|e|en|ar|aron|amos|emos|ame|ad[ao]s?|al[oa]s?|arl[oa]s?)|cancel(?:a|o|e|en|ar|aron|amos|emos|acion|ad[ao]s?|al[oa]s?|arl[oa]s?)|elimin\w*|nota de credito)\b/],
  ['anular', /\b(?:saca|quita)(?:le|r|rle|la|lo)?\b(?! (?:bielas?|cadenas?|pinon(?:es)?|cubiertas?|pedal(?:es)?|cassettes?|cazoletas?|rayos?)\b)/],
  ['yaHecha', /\b(?:ya|(?:la|lo|las|los) (?:vendio|vendieron|cargo|cargaron))\b/],
  ['pregunta', /\?|\b(?:cuant[oa]s?|cuando|quien|donde|por que|que (?:movimiento|es|era|pongo|hago|va|numero))\b|^cual\b/],
  ['condicional', /\b(?:si|capaz|quizas?|tal vez|a lo mejor|puede ser|estaria|quisiera|querria|interesad[ao])\b/],
  ['futuro', /\b(?:manana|despues|luego|mas tarde|el (?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)|(?:semana|mes) que viene|viene a|van? a|pasa a|quiere\w*|reservad[ao]|reservar?|encarg\w*|pendiente|dice que|pregunto|falta(?:n|ron)?|llegan?)\b/],
  ['correccion', /\b(?:digo|perdon|mejor dicho|quise decir|corrijo|en realidad|me equivoque|era|eran)\b/],
  ['negacion', /\b(?:no|ni|nunca|nadie|ningun[ao]?|nada|tampoco|jamas|al final)\b/],
];
const SENA = /(?<!\p{L})se(?:ñ|ni)(?:a|as|o|ó|ar)(?!\p{L})/iu;
// "remito no 45" (el n.º escrito a mano) y "no tiene remito" no niegan nada
const NO_ES_UN_NO = /\b(?:factura|remito|pedido|orden|recibo) no\.? ?(?=\d)|\bno (?:tiene|hay|trajo|vino con) (?:remito|factura|papel|papeles|recibo)\b/g;

/** Lo primero que cambia el sentido de ese texto, de esas `claves`: { clave, palabra } (la palabra como la escribio, con su tilde) o null. */
function dudaDe(texto, claves) {
  const tal = texto.normalize('NFC').trim(), t = norm(tal).replace(NO_ES_UN_NO, x => ' '.repeat(x.length));   // (letra por letra: el mismo largo)
  for (const [clave, re] of MOTIVOS) {
    const m = claves.includes(clave) && (re.exec(t) || (clave === 'sena' && SENA.exec(tal)));
    if (m) return { clave, palabra: tal.slice(m.index, m.index + m[0].length).replace(/,/g, '').trim() };
  }
  return null;
}

/** Lo mismo en un formulario por campos (`esNombre(i)`: cuales son el nombre). Un nombre puede ser "Regalado", "Juan del taller" o "Cancela": ahi no se miran esas claves, salvo
 *  que EMPIECE pidiendo borrar ("anular Juan Perez"). Con un solo campo no se sabe que es: se mira todo. */
const NO_EN_EL_NOMBRE = ['anular', 'regalo', 'taller'];
/** Un nombre que pide borrar aunque no empiece con eso ("Juan anular la venta"): el verbo entero, que no es un apellido como "Cancela", o lo que se borra. */
const PIDE_BORRAR = /\b(?:(?:anul|borr|cancel|elimin)ar(?:l[ao]s?)?|(?:anul|borr|cancel|elimin)\w* (?:la venta|todo|eso|esto)|nota de credito)\b/;
function dudaDeCampos(partes, claves, esNombre) {
  if (partes.length < 2) return dudaDe(partes.join(''), claves);
  const nombre = partes.filter((x, i) => esNombre(i)).join(', '), demas = partes.map((x, i) => (esNombre(i) ? '' : x)).join(', ');
  const duda = dudaDe(demas, claves) || dudaDe(nombre, claves.filter(c => !NO_EN_EL_NOMBRE.includes(c)));
  if (duda) return duda;
  const borrar = dudaDe(nombre, claves.filter(c => c === 'anular'));
  return borrar && (nombre.trim().startsWith(borrar.palabra) || PIDE_BORRAR.test(norm(nombre))) ? borrar : null;
}

/** Los importes como se hablan, en cifras: "280 mil", "quince mil", "15 lucas", "15k" -> "280000". Lo que no es eso, vuelve igual. */
const MILES_DICHOS = new RegExp(`^\\$?\\s*(\\d+|${EN_LETRAS})\\s*(?:mil|lucas|luca|k)$`);
function importeDicho(texto) {
  const m = MILES_DICHOS.exec(norm(texto));
  return m ? String(numeroDe(m[1]) * 1000) : texto;
}
/** Los importes (de $1.000 a $100 millones: ni cuotas ni telefonos) que hay en una frase, sin repetir, y la frase sin ellos. */
const IMPORTE = /(?:\bson\s+)?\$?\s*\b(\d{1,3}(?:[.,]\d{3})+|\d+)(\.\d{1,2}(?!\d))?(?:\s*(mil|lucas|luca|k)\b)?/gi;   // (los centavos con punto: "14000.50"; con coma son otro campo)
function importesEn(texto) {
  const valores = new Set();
  const resto = texto.replace(IMPORTE, (todo, n, centavos = '', miles) => {
    const v = Math.round(Number(n.replace(/[.,]/g, '') + centavos) * (miles ? 100000 : 100)) / 100;
    if (v < 1000 || v > 1e8) return todo;
    valores.add(v);
    return ' ';
  });
  return { valores: [...valores], resto: resto.replace(/\s*,[\s,]*/g, ', ').replace(/^[\s,]+|[\s,]+$/g, '') };
}

/** "15,000" en el lugar de un campo es quince mil: con su punto ("15.000"), asi la coma no lo parte en dos. */
const milesConPunto = texto => texto.replace(/(^|,)(\s*(?:son\s+)?\$?\s*)(\d{1,3}(?:,\d{3})+)(?=\s*(?:,|$))/gi, (_, antes, medio, n) => `${antes}${medio}${n.replace(/,/g, '.')}`);

/** "son 3", "son 2 cascos": una cantidad en un campo que no es el suyo: el numero (de 2 a 999), o null. "son 14000", "son 15 mil" y "son 3 cuotas" no lo son. */
const CUANTOS_SON = new RegExp(`^son\\s+(\\d+|${EN_LETRAS})(?![\\d.,]|\\s*(?:mil|lucas|luca|k|cuotas?|pagos?)\\b)\\b`);
const cuantosSon = campo => { const m = CUANTOS_SON.exec(norm(campo)), n = m ? numeroDe(m[1]) : 0; return n > 1 && n < 1000 ? n : null; };
/** "son 12.500" en el campo del PRECIO es 12.500 (sus centavos vienen en el que sigue). Solo ahi, y solo si es un importe: "son 2" es una cantidad. */
const sinSon = campo => (cuantosSon(campo) === null && importesEn(campo).valores.length ? campo.replace(/^son\s+/i, '') : campo);
/** ¿Empieza con plata? ("15 mil", "son quince lucas", "3k"): no son 15 unidades. ("2 K-Edge soporte" son 2) */
const PLATA = new RegExp(`^(?:son\\s+)?\\$?\\s*(?:\\d+|${EN_LETRAS})(?:\\s*(?:mil|lucas|luca)\\b|k(?![\\w-])|\\s*k$)`);
const empiezaConPlata = texto => PLATA.test(norm(texto));

// La cantidad de una descripcion, adelante y en cifras: "Casco x 3", "Casco 3 unidades", "un par de cascos", "le lleve 3 cascos" -> "3 cascos". Sin nada que ordenar, vuelve
// igual. Con una adelante y OTRA atras no se toca (la de atras queda de sobra: se pregunta).
const ATRAS = new RegExp(`^(.*\\S)\\s+(?:x\\s*(\\d+)|(\\d+)\\s*(?:unidades|unidad|u)|(${EN_LETRAS.replace('un|una|uno|', '')}))$`, 'i');
const ADELANTE = new RegExp(`^(?:\\d+|${EN_LETRAS})\\s`, 'i');
const LOS_DOS = new RegExp(`^l[oa]s\\s+(?=(?:\\d+|${EN_LETRAS})\\s)`, 'i');
const sinRodeos = descripcion => descripcion.replace(/^(?:(?:le|se|me)\s+)?(?:llev[eéoóa]|vend[ií]|vendimos|compr[oó])\s+/i, '').replace(LOS_DOS, '')
    .replace(/^(?:un\s+)?par\s+de\s+/i, '2 ').replace(/^(?:una\s+)?media\s+docena\s+de\s+/i, '6 ').replace(/^(?:una\s+)?docena\s+de\s+/i, '12 ');
/** Lo que dice atras: { numero, base (lo demas), conX, unidades (la palabra entera) } o null. */
function deAtras(t) {
  const m = ATRAS.exec(t);
  return m && { numero: numeroDe(m[2] || m[3] || m[4]), base: m[1], conX: m[2] !== undefined, unidades: /unidad(?:es)?$/i.test(t) };
}
// UNA MEDIDA NO ES UNA CANTIDAD: con un numero justo antes de la x ("cubierta 700 x 25", "rayo 262 x 10") es la medida, y es una sola. "29x2.10 x 3" son 3.
// Hasta 5 no se sabe ("camara 29 x 3", "pedales 9/16 x 2"): se pregunta (cantidadDudosa).
const TERMINA_EN_NUMERO = /(?:^|\s)\d+(?:[.,/]\d+)*$/;
const esMedida = a => a.conX && TERMINA_EN_NUMERO.test(a.base);
const MUCHAS = 5;   // (mas que esto, solo si se dijo clarisimo: "12 cascos", "casco 12 unidades"; "cadena x 116" son eslabones)
/** ¿Empieza con una medida? ("700 x 25 cubierta", "11x42 cassette"; "2 x 26 camara" son 2) */
const empiezaConMedida = t => { const m = /^\s*(\d+)\s*x\s*\d/i.exec(t); return !!m && Number(m[1]) > MUCHAS; };
const cantidadAlPrincipio = t => ADELANTE.test(t) && !empiezaConMedida(t);
function cantidadAdelante(descripcion) {
  const t = sinRodeos(descripcion), a = deAtras(t);
  return a && !esMedida(a) && !cantidadAlPrincipio(t) ? `${a.numero} ${a.base}` : t;
}
/** Un numero que puede ser la cantidad o una medida, y se pregunta: { numero, base (la descripcion sin el) } o null. */
const DE_UN_TALLE = /(?:^|\s)(?:talles?|rodado|r|nro|numero|n)[.°º]?(?:\s+\d[\d.,]*)?$/;
const DOS_NUMEROS = /^(\d+)\s+(?!\d+\s*x\s*\d)(\d.*)$/i, TRES_MEDIDAS = /^(\d+)\s*x\s*(\d[\d.,]*\s*x\s*\d.*)$/i;
function cantidadDudosa(descripcion) {
  const t = sinRodeos(descripcion), m = DOS_NUMEROS.exec(t) || TRES_MEDIDAS.exec(t);   // ("700 25 cubierta", "10 x 26 x 2.10 cubierta")
  if (m && Number(m[1]) > MUCHAS) return { numero: Number(m[1]), base: m[2] };
  const a = !cantidadAlPrincipio(t) && deAtras(t);
  if (!a || a.numero === 1) return null;
  const dudosa = DE_UN_TALLE.test(norm(a.base)) || (esMedida(a) ? a.numero <= MUCHAS || /\sx\s+\S+$/i.test(a.base) : a.numero > MUCHAS && !a.unidades);   // ("talle 18 u"; "29 x 3", "700 x 25 x 6"; "cadena x 116")
  return dudosa ? { numero: a.numero, base: a.base } : null;
}

/** Cuantas son, cuando el precio es "cada una" y no se dijo cuantas: { numero, base } (el ultimo numero suelto de 2 a 5: "29x3", "29 por 3", "29 (3)"; numero no viene si no hay).
 *  null si dice que es una ("29 x 1"). */
const NOMBRA_UN_NUMERO = /(?:^|\s)(?:talles?|rodado|r|nro|numero|n|de)[.°º]?$/;   // ("talle 5", "de 2 colores", "kit de 3": ese numero no son unidades)
const SUELTO = /(?:^|[\s(]|(?<=\d)(?=[x*]))(?:(?:x|por|\*)\s*)?\(?([2-5])(?:\s*(?:unidades|u))?\)?(?=$|\s)/gi;
function cuantasSinDecir(descripcion) {
  const t = sinRodeos(descripcion), a = deAtras(t), m = [...t.matchAll(SUELTO)].filter(x => !NOMBRA_UN_NUMERO.test(norm(t.slice(0, x.index)))).pop();
  if (a && a.numero === 1) return null;
  const base = m && `${t.slice(0, m.index)}${t.slice(m.index + m[0].length)}`.trim();
  return base ? { numero: Number(m[1]), base } : { base: t };
}

/** Un numero de 2 a 5 al final, solo o pegado a una medida ("casco sport 2", "camara 29x3"): { numero, base } o null. Si el producto no se llama asi, puede ser la cantidad
 *  (quien llama se fija). */
const AL_FINAL = /^(.*\S)\s+([2-5])$|^(.*\d)x([2-5])$/i;
function cantidadSuelta(descripcion) {
  const [, solo, n, medida, m] = AL_FINAL.exec(sinRodeos(descripcion)) || [], base = solo || medida;
  return base && !NOMBRA_UN_NUMERO.test(norm(base)) ? { numero: Number(n || m), base } : null;
}
/** El numero de un texto que es SOLO una cantidad ("2", "x 3", "dos", "3 unidades"), o null. */
const SOLO_CANTIDAD = new RegExp(`^(?:x\\s*)?(\\d+|${EN_LETRAS})(?:\\s*(?:unidades|unidad|u))?$`);
const soloCantidad = texto => { const m = SOLO_CANTIDAD.exec(norm(texto)); return m && numeroDe(m[1]); };

/** ¿Lo que sigue a la cantidad es otra? ("cuatro" y "o cinco camaras") */
const OTRA_CANTIDAD = new RegExp(`^[oau]\\s+(?:\\d+|${EN_LETRAS})\\s`, 'i');
const otraCantidad = resto => OTRA_CANTIDAD.test(resto);

/** El numero de serie escrito, o '' si lo que se escribio dice que no hay ("pendiente", "s/n", "sin número", "-"). */
const SIN_SERIE = /^(?:-+|\.+|pendiente|a confirmar|s ?\/ ?n|n ?\/ ?[an]|no tiene|sin (?:numero|nro|n|serie)\b.*)$/;
const serieEscrita = texto => (SIN_SERIE.test(norm(texto)) ? '' : String(texto).trim());

module.exports = { NUMEROS, cierra, cierraSola, dudaDe, dudaDeCampos, numeroDe, importeDicho, importesEn, milesConPunto, cantidadAdelante, cantidadDudosa, cuantasSinDecir, cantidadSuelta, soloCantidad, cuantosSon, sinSon, empiezaConPlata, empiezaConMedida, otraCantidad, serieEscrita };
