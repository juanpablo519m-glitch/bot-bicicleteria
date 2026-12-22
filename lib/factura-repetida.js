'use strict';
// ¿ESTO YA ESTA CARGADO? (auditoria del bot en uso, 21/12/2026, puntos 4 y 11). Una factura no trae un numero que el bot guarde: se reconoce por sus renglones (los mismos
// productos, cantidades y precios). Nunca frena nada: solo avisa, decide quien carga. Regla 18: su propio archivo.
const { tipoNormal, horaDeCelda, esc } = require('./utils');
const { loadSheet } = require('./sheets');
const { limpiarPrecio } = require('./importes');

const deRenglon = (p) => JSON.stringify([...[p.tipo, p.marca, p.modelo, p.rodado].map(tipoNormal), Number(p.cantidad || 1), Number(limpiarPrecio(p.precio_unitario))]);

/** ¿Cada uno de esos renglones esta en `otros`? (dos iguales piden dos) */
function todosEstan(productos, otros) {
  const quedan = otros.map(deRenglon);
  return productos.map(deRenglon).every((r) => {
    const i = quedan.indexOf(r);
    if (i >= 0) quedan.splice(i, 1);
    return i >= 0;
  });
}

/** ¿Ya hay en COMPRAS una carga IGUAL (los mismos renglones, ni uno mas)? { cuando } (la ultima), null, o 'sin-leer' si Google no contesto. Una carga: los renglones con la
 *  misma fecha (lib/compras.js le pone a todos la hora de su operacion). */
async function facturaRepetida(productos) {
  const cargas = new Map();
  try { for (const f of await loadSheet('COMPRAS')) cargas.set(f.fecha, [...(cargas.get(f.fecha) || []), f]); }
  catch (e) { console.error('[compras] no pude ver si la factura ya estaba cargada:', e.message); return 'sin-leer'; }
  const igual = [...cargas].reverse().find(([, filas]) => filas.length === productos.length && todosEstan(productos, filas));
  return igual ? { cuando: horaDeCelda(igual[0]) } : null;
}

/** Lo que se le dice a quien esta por guardar ('' si no hay nada que decir). */
async function avisoDeRepetida(productos) {
  const r = await facturaRepetida(productos);
  if (!r) return '';
  if (r === 'sin-leer') return '\n⚠️ No pude fijarme en COMPRAS si esta factura ya estaba cargada.\n';
  return `\n⚠️ <b>Ojo: ya hay una carga igual en COMPRAS</b>, del ${esc(r.cuando)} (los mismos productos, cantidades y precios). Si es la misma factura, cancelá.\n`;
}

module.exports = { todosEstan, facturaRepetida, avisoDeRepetida };
