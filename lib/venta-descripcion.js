'use strict';
// QUE PRODUCTO Y CUANTOS dice la descripcion de "Registrar venta" del menu (se escribe a mano, sin serie). Regla 18: su propio tema (salio de
// lib/stock-movimientos.js, que solo mueve el stock). Ronda 3 de la auditoria del stock (24/11/2026): la pantalla de Confirmar dice SIEMPRE que
// va a bajar ("Bajo N de <producto> (serie)") y lo que no se entiende se PREGUNTA, no se adivina:
//  - el numero del principio es cantidad solo si con el resto queda UN producto identificado ("3 Bell Casco Sport");
//  - "dos", "tres"... en palabras se leen;
//  - (22/12/2026) QUE UNIDAD: el talle, el color y el rodado escritos tienen que calzar con la que baja; si no calzan, o calzan varias, se elige (buscarUnidad);
//  - un numero que tambien puede ser un rodado ("26 Camara Kenda": ¿26 camaras o la camara rodado 26?) se pregunta.
const { cache } = require('./sheets');
const { norm } = require('./utils');
const { disponible, esUnidadUnica, mismaSerie } = require('./stock-movimientos');
const { NUMEROS, serieEscrita, empiezaConMedida } = require('./texto-dicho');

// Los rodados de bici: un numero asi al principio puede ser el rodado y no la cantidad
const RODADOS = new Set([12, 14, 16, 20, 24, 26, 27, 28, 29]);

/** El numero del principio ("3 Bell", "3x Bell", "dos Bell"): { numero, resto, enPalabras } o null si no empieza con un numero, o si es una medida ("700 x 25 cubierta"). */
function numeroDelPrincipio(descripcion) {
  const m = /^\s*(\d+|[a-záéíóúñ]+)\s*x?\s+(\S[\s\S]*)/i.exec(String(descripcion));
  if (!m || empiezaConMedida(m[0])) return null;
  const enPalabras = /\D/.test(m[1]);   // (m[1] es TODO dígitos o TODO letras: con un solo no-dígito ya es una palabra)
  const numero = enPalabras ? NUMEROS[norm(m[1])] : Number(m[1]);
  return numero === undefined ? null : { numero, resto: m[2], enPalabras };
}

const palabras = s => norm(s).replace(/(\d)\s*x\s*(?=\d)/g, '$1x').split(/[^a-z0-9.]/).filter(Boolean);   // ("700 x 25" es "700x25")
/** Una palabra y como seria en singular ("camaras" es "camara"; una corta, solo como esta). */
const formas = w => (w.length > 4 ? [w, w.replace(/s$/, ''), w.replace(/es$/, '')] : [w]);
/** Las palabras de un texto, en todas sus formas, para preguntar si nombra algo. */
const dichas = texto => new Set(palabras(texto).flatMap(formas));
const nombrada = (w, dicho) => formas(w).some(x => dicho.has(x));
const estaEntero = (t, dicho) => { const w = palabras(t); return w.length > 0 && w.every(x => nombrada(x, dicho)); };
const aLaVentaDe = tipo => cache.stock.filter(p => p.numero_serie && disponible(p) && esUnidadUnica(p) === (tipo === 'bicicleta'));   // (sin serie no hay como bajarle el stock)
/** El UNICO producto a la venta del tipo que nombra el texto: su serie como palabra, o TODAS las palabras de su marca y de su modelo como palabras
 *  ENTERAS ("Raleigh M" no es "Raleigh Mojave 29"). Con cero o con varios da null: no se adivina. */
function productoDeLaVenta(tipo, texto) {
  const dicho = dichas(texto), aLaVenta = aLaVentaDe(tipo);
  const porSerie = aLaVenta.filter(p => dicho.has(norm(p.numero_serie)));
  const todos = porSerie.length ? porSerie : aLaVenta.filter(p => estaEntero(p.marca, dicho) && estaEntero(p.modelo, dicho));   // (la serie nombrada es lo mas especifico: si hay una, manda)
  return todos.length === 1 ? todos[0] : null;
}

/** Lo que dice la descripcion: { producto, cantidad } (producto null = no hay UNO que coincida: no se baja stock) o { duda: true, producto, numero }
 *  (el numero del principio puede ser la cantidad o el rodado: se pregunta). elegido: el producto, si ya se sabe cual es (buscarUnidad, o lo toco el). */
function leerVenta(tipo, descripcion, elegido) {
  const n = numeroDelPrincipio(descripcion);
  if (!n) return { producto: elegido || productoDeLaVenta(tipo, descripcion), cantidad: 1 };
  const p = elegido ? !esDelNombre(n, elegido) && elegido : productoDeLaVenta(tipo, n.resto);
  if (!p) {   // sin el numero no hay producto: el numero es parte del nombre (o no hay ninguno que coincida)
    const conNumero = elegido || productoDeLaVenta(tipo, descripcion);
    return { producto: conNumero, cantidad: conNumero ? 1 : n.numero };
  }
  const puedeSerRodado = !n.enPalabras && (RODADOS.has(n.numero) || String(n.numero) === String(p.rodado).trim());
  // Una bici es una sola unidad, y mas de las que hay no se venden: ahi el rodado es lo unico que puede ser
  if (puedeSerRodado && (esUnidadUnica(p) || n.numero > Number(p.stock_actual))) return { producto: p, cantidad: 1 };
  if (puedeSerRodado) return { duda: true, producto: p, numero: n.numero };
  return { producto: p, cantidad: n.numero };
}

/** "Marca Modelo" de un producto (para la pantalla). */
const nombreCorto = p => [p.marca, p.modelo].filter(Boolean).join(' ');
/** ¿El numero del principio es del nombre de ese producto? ("100 Percent Guante": sin el 100 no queda nombrado) */
const esDelNombre = (n, p) => palabras(nombreCorto(p)).includes(String(n.numero)) && !estaEntero(nombreCorto(p), dichas(n.resto));

// ── Que unidad es (22/12/2026: "Raleigh Mojave talle 19" bajaba la unica que habia, talle 17) ──
const RELLENO = new Set('la el las los una uno un de del con talle color rodado r n nro numero serie cuadro bici bicicleta'.split(' '));
const COLORES = new Set('negr blanc roj azul verde gris amarill naranj celeste violet ros bordo platead dorad marron beige turques fucsi lil'.split(' '));
const sinGenero = w => w.replace(/[oa]s?$/, '');
const TALLES = /^(?:xs|s|m|l|xl|xxl|\d\d)$/;
const cifras = x => String(x ?? '').replace(/\D/g, '');
/** Las palabras dichas que ese producto no explica: ni su nombre, ni su serie, ni su talle, color o rodado (lo que no tiene cargado, no lo contradice; pero en una pieza que se
 *  vende por su medida y la dice en el nombre, "Cubierta 700", otro numero -"700 25"- no es su rodado ni su talle: se pregunta. Una "Zapatilla RC100" talle 42, no). */
const POR_MEDIDA = /\b(?:cubiertas?|camaras?|llantas?|aros?|ruedas?|rayos?)\b/;
function loQueSobra(texto, p) {
  const suyas = dichas([nombreCorto(p), p.tipo, p.numero_serie, p.talle].join(' ')), rodado = cifras(p.rodado), colores = palabras(p.color).map(sinGenero);
  const conMedida = POR_MEDIDA.test(norm(nombreCorto(p))) && /\d\d/.test(nombreCorto(p));
  const explicada = w => RELLENO.has(w) || nombrada(w, suyas)
    || (colores.length ? colores : [...COLORES]).includes(sinGenero(w))
    || (/^r?\d\d$/.test(w) && (rodado ? cifras(w) === rodado : !conMedida || suyas.has(cifras(w))))
    || (!norm(p.talle) && TALLES.test(w) && !(conMedida && /\d/.test(w)));
  return palabras(texto).map(w => w.replace(/\.+$/, '')).filter(w => w && !explicada(w));
}
/** Las que calzan justo con el texto (exactas) y las que se le parecen (parecidas: el nombre esta, pero algo no calza; o esta el modelo, o la marca y parte del modelo). */
function unidadesDe(texto, todas) {
  const dicho = dichas(texto), corrido = ` ${norm(texto).replace(/[\s;:()]+/g, ' ')} `;
  const porSerie = todas.filter(p => serieEscrita(p.numero_serie) && corrido.includes(` ${norm(p.numero_serie)} `));   // (la serie nombrada manda, como en productoDeLaVenta)
  const nombradas = porSerie.length ? porSerie : todas.filter(p => estaEntero(p.marca, dicho) && estaEntero(p.modelo, dicho));
  const algoDelModelo = p => palabras(p.modelo).some(w => w.length > 2 && nombrada(w, dicho));
  return {
    exactas: nombradas.filter(p => !loQueSobra(texto, p).length),
    parecidas: nombradas.length ? nombradas : todas.filter(p => estaEntero(p.modelo, dicho) || (estaEntero(p.marca, dicho) && algoDelModelo(p))),
  };
}
/** Las unidades a la venta (o las de entre) que nombra una descripcion, sin el numero del principio (la cantidad) y, si asi no hay, con el (puede ser parte del nombre). */
function buscarUnidad(tipo, descripcion, entre = aLaVentaDe(tipo)) {
  const n = numeroDelPrincipio(descripcion), entera = unidadesDe(descripcion, entre), sinNumero = n ? unidadesDe(n.resto, entre) : entera;
  const de = cuales => (sinNumero[cuales].length ? sinNumero[cuales] : entera[cuales]);
  return { exactas: de('exactas'), parecidas: de('parecidas') };
}
// ── La que vendio otro mientras se preguntaba (22/12/2026: con la forma de pago preguntada, al contestar ofrecia Confirmar "sin bajar el stock": la misma bici, dos ventas) ──
/** La descripcion de lo escrito en "Registrar venta": el segundo campo. */
const laDescripcion = texto => texto.split(',').map(x => x.trim()).filter(Boolean)[1] || '';
/** Las series de lo que nombra una venta escrita: la que calza justo o, si no hay, las que se le parecen. Se guardan con cada pregunta. */
function seriesNombradas(tipo, texto) {
  const { exactas, parecidas } = buscarUnidad(tipo, laDescripcion(texto));
  return (exactas.length ? exactas : parecidas).map(p => p.numero_serie);
}
/** De esas series (eran), una que ya se vendio, si no queda ninguna a la venta; o null. escrito: si en vez de contestar escribio de nuevo, tiene que seguir nombrandola y no haber
 *  otra a la venta que se le parezca. */
function yaVendida(tipo, eran, escrito) {
  const suyas = cache.stock.filter(p => eran.some(s => mismaSerie(p.numero_serie, s)));
  if (suyas.some(disponible)) return null;
  const quedan = escrito === undefined ? suyas : seriesNombradas(tipo, escrito).length ? [] : buscarUnidad(tipo, laDescripcion(escrito), suyas).parecidas;
  return quedan[0] || null;
}
/** "Talle 17 · Negro · R29 · n.º B01" */
const detalleDeUnidad = p => [norm(p.talle) && `Talle ${p.talle}`, p.color, norm(p.rodado) && `R${String(p.rodado).trim().replace(/^r/i, '')}`,
  serieEscrita(p.numero_serie) ? `n.º ${serieEscrita(p.numero_serie)}` : 'sin n.º'].filter(Boolean).join(' · ');

module.exports = { numeroDelPrincipio, productoDeLaVenta, leerVenta, nombreCorto, buscarUnidad, seriesNombradas, yaVendida, detalleDeUnidad, RODADOS };
