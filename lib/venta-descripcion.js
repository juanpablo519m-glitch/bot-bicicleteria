'use strict';
// QUE PRODUCTO Y CUANTOS dice la descripcion de "Registrar venta" del menu (se escribe a mano, sin serie). Regla 18: su propio tema (salio de
// lib/stock-movimientos.js, que solo mueve el stock). Ronda 3 de la auditoria del stock (24/11/2026): la pantalla de Confirmar dice SIEMPRE que
// va a bajar ("Bajo N de <producto> (serie)") y lo que no se entiende se PREGUNTA, no se adivina:
//  - el numero del principio es cantidad solo si con el resto queda UN producto identificado ("3 Bell Casco Sport");
//  - "dos", "tres"... en palabras se leen;
//  - un numero que tambien puede ser un rodado ("26 Camara Kenda": ¿26 camaras o la camara rodado 26?) se pregunta.
const { cache } = require('./sheets');
const { norm } = require('./utils');
const { disponible, esUnidadUnica } = require('./stock-movimientos');

const EN_PALABRAS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
// Los rodados de bici: un numero asi al principio puede ser el rodado y no la cantidad
const RODADOS = new Set([12, 14, 16, 20, 24, 26, 27, 28, 29]);

/** El numero del principio ("3 Bell", "3x Bell", "dos Bell"): { numero, resto, enPalabras } o null si no empieza con un numero. */
function numeroDelPrincipio(descripcion) {
  const m = /^\s*(\d+|[a-záéíóúñ]+)\s*x?\s+(\S[\s\S]*)/i.exec(String(descripcion));
  if (!m) return null;
  const enPalabras = /\D/.test(m[1]);   // (m[1] es TODO dígitos o TODO letras: con un solo no-dígito ya es una palabra)
  const numero = enPalabras ? EN_PALABRAS[norm(m[1])] : Number(m[1]);
  return numero === undefined ? null : { numero, resto: m[2], enPalabras };
}

const palabras = s => norm(s).split(/[^a-z0-9.]/).filter(Boolean);
/** El UNICO producto a la venta del tipo que nombra el texto: su serie como palabra, o TODAS las palabras de su marca y de su modelo como palabras
 *  ENTERAS ("Raleigh M" no es "Raleigh Mojave 29"). Con cero o con varios da null: no se adivina. */
function productoDeLaVenta(tipo, texto) {
  const dicho = new Set(palabras(texto));
  const estan = (t) => { const w = palabras(t); return w.length > 0 && w.every(x => dicho.has(x)); };
  const aLaVenta = cache.stock.filter(p => p.numero_serie && disponible(p) && esUnidadUnica(p) === (tipo === 'bicicleta'));   // (sin serie no hay como bajarle el stock)
  const porSerie = aLaVenta.filter(p => dicho.has(norm(p.numero_serie)));
  const todos = porSerie.length ? porSerie : aLaVenta.filter(p => estan(p.marca) && estan(p.modelo));   // (la serie nombrada es lo mas especifico: si hay una, manda)
  return todos.length === 1 ? todos[0] : null;
}

/** Lo que dice la descripcion: { producto, cantidad } (producto null = no hay UNO que coincida: no se baja stock) o { duda: true, producto, numero }
 *  (el numero del principio puede ser la cantidad o el rodado: se pregunta). */
function leerVenta(tipo, descripcion) {
  const n = numeroDelPrincipio(descripcion);
  if (!n) return { producto: productoDeLaVenta(tipo, descripcion), cantidad: 1 };
  const p = productoDeLaVenta(tipo, n.resto);
  if (!p) {   // sin el numero no hay producto: el numero es parte del nombre (o no hay ninguno que coincida)
    const conNumero = productoDeLaVenta(tipo, descripcion);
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

module.exports = { numeroDelPrincipio, productoDeLaVenta, leerVenta, nombreCorto, RODADOS };
