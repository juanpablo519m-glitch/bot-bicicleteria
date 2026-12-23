'use strict';
// QUE PRODUCTO Y CUANTOS dice la descripcion de "Registrar venta" del menu (se escribe a mano, sin serie). Regla 18: su propio tema (salio de
// lib/stock-movimientos.js, que solo mueve el stock). Ronda 3 de la auditoria del stock (24/11/2026): la pantalla de Confirmar dice SIEMPRE que
// va a bajar ("Bajo N de <producto> (serie)") y lo que no se entiende se PREGUNTA, no se adivina:
//  - el numero del principio es cantidad solo si con el resto queda UN producto identificado ("3 Bell Casco Sport");
//  - "dos", "tres"... en palabras se leen;
//  - (22/12/2026) QUE UNIDAD: el talle, el color y el rodado escritos tienen que calzar con la que baja; si no calzan, o calzan varias, se elige (buscarUnidad);
//  - un numero que tambien puede ser un rodado ("26 Camara Kenda": ¿26 camaras o la camara rodado 26?) se pregunta.
const { cache } = require('./sheets');
const { norm, now } = require('./utils');
const { disponible, esUnidadUnica, mismaSerie } = require('./stock-movimientos');
const { NUMEROS, serieEscrita, empiezaConMedida } = require('./texto-dicho');
const { enMinutos } = require('./sesion-vieja');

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
const delTipo = tipo => cache.stock.filter(p => p.numero_serie && esUnidadUnica(p) === (tipo === 'bicicleta'));   // (sin serie no hay como bajarle el stock)
const aLaVentaDe = tipo => delTipo(tipo).filter(disponible);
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
/** El rodado de un producto, sin lo demas ("R29", "29x2.10" -> "29"; "27,5" -> "27.5"). */
const rodadoDe = p => (/\d+(?:\.\d+)?/.exec(String(p.rodado).replace(',', '.')) || [''])[0];
/** ¿Ese numero es un rodado, y esa unidad tiene cargado OTRO? No calza nunca ("camara kenda 26" y la que hay es 29: bajaba la 29). */
const otroRodado = (n, p) => RODADOS.has(Number(n)) && rodadoDe(p) !== '' && rodadoDe(p) !== String(n);
/** Las palabras dichas que ese producto no explica: ni su nombre, ni su serie, ni su talle, color o rodado (lo que no tiene cargado, no lo contradice; pero en una pieza que se
 *  vende por su medida y la dice en el nombre, "Cubierta 700", otro numero -"700 25"- no es su rodado ni su talle: se pregunta. Una "Zapatilla RC100" talle 42, no). */
const POR_MEDIDA = /\b(?:cubiertas?|camaras?|llantas?|aros?|ruedas?|rayos?)\b/;
function loQueSobra(texto, p) {
  const suyas = dichas([nombreCorto(p), p.tipo, p.numero_serie, p.talle].join(' ')), rodado = rodadoDe(p), colores = palabras(p.color).map(sinGenero);
  const conMedida = POR_MEDIDA.test(norm(nombreCorto(p))) && /\d\d/.test(nombreCorto(p));
  const explicada = (w, antes) => RELLENO.has(w) || nombrada(w, suyas)
    || (colores.length ? colores : [...COLORES]).includes(sinGenero(w))
    || (rodado ? w.replace(/^r/, '') === rodado : /^r?\d\d$/.test(w) && (!conMedida || suyas.has(w.replace('r', ''))))
    || (!norm(p.talle) && TALLES.test(w) && !(conMedida && /\d/.test(w)) && (antes === 'talle' || !otroRodado(w, p)));
  return palabras(texto).map(w => w.replace(/\.+$/, '')).filter((w, i, todas) => w && !explicada(w, todas[i - 1]));
}
/** ¿Todo lo escrito esta CARGADO en ese producto y coincide? Lo que no tiene cargado no se sabe (y su numero de serie se mira aparte: yaVendida). */
function todoCargado(texto, p) {
  const suyas = dichas([nombreCorto(p), p.tipo, p.talle].join(' ')), colores = palabras(p.color).map(sinGenero);
  return palabras(texto).every(w => RELLENO.has(w) || nombrada(w, suyas) || colores.includes(sinGenero(w)) || w.replace(/^r/, '') === rodadoDe(p));
}
/** La valvula de una camara ("camara kenda 29 valvula 48"): si ese producto no la dice, lo escrito sin ella (es un detalle que no esta cargado, no otra medida). Un rodado que la
 *  sigue no es de ella ("camara kenda valvula presta 26"). */
const VALVULA = new RegExp(`\\bvalvula(?: (?:de|presta|schrader|auto|americana|francesa))*(?: (?!(?:${[...RODADOS].join('|')})\\b)\\d\\d(?: ?mm)?)?\\b`);
const sinValvula = (texto, p) => (POR_MEDIDA.test(norm(p.modelo)) && !/valvula/.test(norm(`${nombreCorto(p)} ${p.color}`)) ? norm(texto).replace(VALVULA, ' ') : texto);
/** Las que calzan justo con el texto (exactas) y las que se le parecen (parecidas: el nombre esta, pero algo no calza; o esta el modelo, o la marca y parte del modelo).
 *  calzan: las parecidas que explican todo lo escrito (el nombre a medias, "la mojave 2.0"). */
function unidadesDe(texto, todas) {
  const dicho = dichas(texto), corrido = ` ${norm(texto).replace(/[\s;:()]+/g, ' ')} `;
  const porSerie = todas.filter(p => serieEscrita(p.numero_serie) && corrido.includes(` ${norm(p.numero_serie)} `));   // (la serie nombrada manda, como en productoDeLaVenta)
  const nombradas = porSerie.length ? porSerie : todas.filter(p => estaEntero(p.marca, dicho) && estaEntero(p.modelo, dicho));
  const algoDelModelo = p => palabras(p.modelo).some(w => w.length > 2 && nombrada(w, dicho));
  const parecidas = nombradas.length ? nombradas : todas.filter(p => estaEntero(p.modelo, dicho) || (estaEntero(p.marca, dicho) && algoDelModelo(p)));
  const justas = nombradas.filter(p => !loQueSobra(texto, p).length), calzan = parecidas.filter(p => !loQueSobra(sinValvula(texto, p), p).length);
  return { exactas: justas.length ? justas : nombradas.filter(p => calzan.includes(p)), parecidas, calzan };   // (la que dice su valvula, antes que la que no la dice)
}
/** El modelo a medias y sin la marca ("mojave azul", "marlin"; 23/12/2026, o488: llegaba a Confirmar "sin bajar el stock"): las que tienen en su modelo alguna palabra dicha (con
 *  letras, y que no sea un color, un rodado ni "talle"). Solo las bicis: de un accesorio, "casco nutcase" es otro casco. */
function porUnaPalabra(texto, todas) {
  const dicho = dichas(texto), dice = w => w.length > 2 && /[a-z]/.test(w) && !RELLENO.has(w) && !COLORES.has(sinGenero(w)) && !/^r\d\d$/.test(w) && nombrada(w, dicho);
  return todas.filter(p => esUnidadUnica(p) && palabras(p.modelo).some(dice));
}
/** Las unidades a la venta (o las de entre) que nombra una descripcion, sin el numero del principio (la cantidad) y, si asi no hay, con el (puede ser parte del nombre, o el rodado:
 *  "26 Raleigh Mojave" no es la cantidad de una bici, ni 26 camaras de las 8 que hay). */
function buscarUnidad(tipo, descripcion, entre = aLaVentaDe(tipo)) {
  const n = numeroDelPrincipio(descripcion), entera = unidadesDe(descripcion, entre);
  const esCantidad = p => n.enPalabras || !otroRodado(n.numero, p) || (!esUnidadUnica(p) && n.numero <= Number(p.stock_actual));
  const sinNumero = n ? unidadesDe(n.resto, entre.filter(esCantidad)) : entera;
  const de = cuales => (sinNumero[cuales].length ? sinNumero[cuales] : entera[cuales]);
  const parecidas = de('parecidas');
  return { exactas: de('exactas'), parecidas: parecidas.length ? parecidas : porUnaPalabra(n ? n.resto : descripcion, entre), calzan: de('calzan') };
}
// ── La que ya se vendio (22/12/2026: la misma bici escrita otra vez, o vendida por otro mientras se preguntaba algo, ofrecia Confirmar "sin bajar el stock": dos ventas) ──
const vendidasDe = tipo => delTipo(tipo).filter(p => !disponible(p));
/** La de esa serie, si ya se vendio (y no hay otra fila con la misma a la venta). Sin serie ("", "s/n") no es ninguna: una fila vendida sin su numero no es "la misma". */
function vendidaPorSerie(serie) {
  const filas = serieEscrita(serie) ? cache.stock.filter(p => mismaSerie(p.numero_serie, serie)) : [];
  return filas.some(disponible) ? undefined : filas[0];
}
/** UNA SOLA REGLA para el menu, la ficha y la factura: la unidad vendida que nombra, SOLO con certeza; si no, undefined (y se pregunta "¿Cual se lleva?"). Con `serie` (la de la
 *  ficha, o la que toco): la de esa serie. Con `descripcion`: no hay ninguna a la venta que calce y (a) dice el numero de serie de la vendida (uno de hasta tres cifras puede ser
 *  un rodado o un talle: no alcanza), o (b) dice su marca y su modelo, y todo lo demas que escribio esta cargado en ella y coincide. Con varias asi, no se sabe cual. */
function yaVendida({ tipo, descripcion, serie }) {
  if (descripcion === undefined) return vendidaPorSerie(serie);
  const hay = buscarUnidad(tipo, descripcion);
  if (hay.exactas.length || hay.calzan.length) return undefined;
  const n = numeroDelPrincipio(descripcion), dicho = dichas(descripcion), vendidas = vendidasDe(tipo);
  const porSerie = vendidas.find(p => dicho.has(norm(p.numero_serie)) && !/^\d{1,3}$/.test(norm(p.numero_serie)));
  if (porSerie) return vendidaPorSerie(porSerie.numero_serie);
  const textos = n && (n.enPalabras || !RODADOS.has(n.numero)) ? [descripcion, n.resto] : [descripcion];   // ("26 camara kenda": el 26 puede ser su rodado)
  const son = vendidas.filter(p => estaEntero(p.marca, dicho) && estaEntero(p.modelo, dicho) && textos.some(t => todoCargado(t, p)));
  return son.length === 1 ? son[0] : undefined;
}
/** ¿Se vendio hoy, o desde que se abrio esta charla? (la venta deja su hora en la fila; sin ella no se sabe: como una de hace tiempo) */
const recien = (p, desde) => { const cuando = enMinutos(p.ultima_actualizacion); return cuando >= enMinutos(`${now().slice(0, 10)} 00:00`) || cuando >= enMinutos(desde); };
/** Las vendidas que pueden ser la que nombra, sin certeza: las que explican todo lo escrito ("casco", "mojave 2.0 roja" y la vendida no tiene el color cargado) y, si no hay, las
 *  vendidas RECIEN que se le parecen, aunque diga otra cosa ("mojave 2.0 nueva", "talle 19"): pudo venderla otro mientras se preguntaba algo, y un toque de mas vale menos que
 *  una venta doble. Una vendida hace tiempo no molesta a la nueva que todavia no se cargo. desde: cuando se abrio la charla; vistas: las series que estaban a la venta mientras
 *  escribia (la planilla no guarda la hora de una que se puso en 0 A MANO: o488, 23/12/2026). */
function vendidasParecidas(tipo, descripcion, desde, vistas) {
  const vendidas = vendidasDe(tipo), { calzan } = buscarUnidad(tipo, descripcion, vendidas);
  return calzan.length ? calzan : buscarUnidad(tipo, descripcion, vendidas.filter(p => recien(p, desde) || vistas?.includes(p.numero_serie))).parecidas;
}
/** Las series a la venta que se parecen a lo que escribio en "Registrar venta" (Nombre, Descripcion, ...), sumadas a las que ya se habian visto en esa charla; null si no hay
 *  ninguna nueva para acordarse. */
function nuevasVistas({ tipo, vistas = [] }, texto) {
  const descripcion = texto.split(',').map(x => x.trim()).filter(Boolean)[1];
  const nuevas = descripcion ? buscarUnidad(tipo, descripcion).parecidas.map(p => p.numero_serie).filter(s => !vistas.includes(s)) : [];
  return nuevas.length ? [...vistas, ...nuevas] : null;
}
/** "Talle 17 · Negro · R29 · n.º B01" */
const detalleDeUnidad = p => [norm(p.talle) && `Talle ${p.talle}`, p.color, norm(p.rodado) && `R${String(p.rodado).trim().replace(/^r/i, '')}`,
  serieEscrita(p.numero_serie) ? `n.º ${serieEscrita(p.numero_serie)}` : 'sin n.º'].filter(Boolean).join(' · ');

module.exports = { numeroDelPrincipio, productoDeLaVenta, leerVenta, nombreCorto, buscarUnidad, yaVendida, vendidasParecidas, nuevasVistas, detalleDeUnidad, RODADOS };
