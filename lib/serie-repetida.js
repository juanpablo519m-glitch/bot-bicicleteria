'use strict';
// DOS PRODUCTOS CON EL MISMO NUMERO DE SERIE EN STOCK (auditoria del bot en uso, 21/12/2026, punto 2): lo que buscaba por serie tocaba siempre la PRIMERA fila (se
// vendia la otra bici) y la correccion del estado le escribia a Google en cada recarga, para siempre. Ahora cada fila repetida tiene en memoria su APODO
// ("B01#a3f2", por lo que ese producto ES: marca, modelo, talle...), que va en los botones, los movimientos y las operaciones; lib/sheets.js escribe en la fila de ese
// apodo y nunca toca la serie escrita en la planilla. Un boton que solo dice la serie pregunta cual. Dos filas iguales en todo no se distinguen: no se tocan.
// Regla 18: su propio archivo. Puro.
const crypto = require('crypto');
const { esc, nombreProducto } = require('./utils');

const limpia = s => String(s || '').trim().toLowerCase();
/** Lo que un producto es (no donde esta ni cuanto hay ni cuanto sale: eso cambia y el apodo tiene que seguir siendo el mismo). */
const LO_QUE_ES = ['tipo', 'marca', 'modelo', 'rodado', 'talle', 'color', 'fecha_ingreso'];
const apodo = p => `${p.numero_serie.trim()}#${crypto.createHash('sha1').update(JSON.stringify(LO_QUE_ES.map(c => limpia(p[c])))).digest('hex').slice(0, 4)}`;
const esApodo = serie => /#[0-9a-f]{4}$/.test(serie);
/** Un apodo que no se encuentra NO es "el producto no esta" (22/12/2026): corregir la serie, el talle o el color de su fila en la planilla le cambia el apodo. */
const filaCambiada = apodo => `No encuentro en STOCK el producto que tenía repetida la serie <b>${esc(apodo.slice(0, -5))}</b>: a su fila le pudieron cambiar la serie u otro dato, así que puede seguir ahí.`;

/** Las filas de STOCK recien leidas: a las que repiten la serie les pone su apodo en numero_serie (la de la planilla queda en serie_planilla). */
function conApodos(filas) {
  const veces = new Map();
  for (const p of filas) { const k = limpia(p.numero_serie); veces.set(k, (veces.get(k) || 0) + 1); }
  return filas.map(p => (limpia(p.numero_serie) && veces.get(limpia(p.numero_serie)) > 1 ? { ...p, serie_planilla: p.numero_serie.trim(), numero_serie: apodo(p) } : p));
}

/** Las filas de esa serie: por su apodo (una, salvo dos iguales) o por la serie de la planilla (todas las que la repiten). */
function filasDe(filas, serie) {
  const k = limpia(serie);
  return k ? filas.filter(p => limpia(p.numero_serie) === k || limpia(p.serie_planilla) === k) : [];
}

/** ¿Pueden ser el MISMO producto? (22/12/2026: un movimiento o una venta a medias anotado como "B01" y la bici que ahora se llama "B01#a3f2"). La misma serie de la planilla,
 *  salvo que los dos nombres esten hoy en STOCK: esos son dos productos. Ante la duda, si (el que pregunta frena). */
function mismoProducto(filas, a, b) {
  const [x, y] = [limpia(a), limpia(b)], esta = s => filas.some(p => limpia(p.numero_serie) === s);
  const deLaPlanilla = s => s.replace(/#[0-9a-f]{4}$/, '');
  return x === y || (deLaPlanilla(x) === deLaPlanilla(y) && !(esta(x) && esta(y)));
}

const serieDe = filas => esc(filas[0].serie_planilla);
/** Por que no se puede seguir (va despues de "porque" o de dos puntos). */
const porRepetida = filas => `la serie <b>${serieDe(filas)}</b> está repetida en STOCK (filas ${filas.map(p => p._rowNum).join(', ').replace(/, (\d+)$/, ' y $1')}) y no sé cuál es`;

const nombreLargo = p => [nombreProducto(p), p.talle && `T${p.talle}`, p.color].filter(Boolean).join(' ');
const opcion = p => `${nombreLargo(p)} — ${p.ubicacion || 'sin ubicación'} (${Number(p.stock_actual) || 0} u.)`;
const pregunta = filas => `❓ Hay ${filas.length} productos con el número de serie <b>${serieDe(filas)}</b>. ¿Cuál es?\n<i>Conviene corregirlo en la hoja STOCK: cada uno con su propio número.</i>`;

/** Los botones que nombran un producto por su serie. */
const DE_PRODUCTO = /^(prod|vgrp|grp|vender|vrap|foto|ficha|mt_pick|mp_pick|t2_pick|movsum)_(.+)$/;
/** Lo que se contesta a un boton cuya serie tienen varios productos: { texto, botones } (el mismo boton, uno por producto); null si dice uno solo (o ninguno). */
function cualEs(boton, stock) {
  const dice = DE_PRODUCTO.exec(boton), que = dice?.[1], serie = dice?.[2];
  const filas = filasDe(stock, serie);
  if (filas.length < 2) return null;
  const menu = [{ text: '🏠 Menú', callback_data: 'main_menu' }];
  if (filas.every(p => p.numero_serie === filas[0].numero_serie)) return { texto: `⚠️ No toqué nada: ${porRepetida(filas)}. Dejá una sola con ese número en la planilla.`, botones: [menu] };
  return { texto: pregunta(filas), botones: [...filas.map(p => [{ text: opcion(p), callback_data: `${que}_${p.numero_serie}` }]), menu] };
}
/** Lo mismo al cargar una entrada con una serie que ya tienen varios: a cual sumarle (a los de unidad unica no se les suma) o crear otro. */
const aCualSumar = (filas, cantidad, esUnidadUnica) => ({
  texto: pregunta(filas),
  botones: [...filas.filter(p => !esUnidadUnica(p)).map(p => [{ text: `🔄 Sumar ${cantidad} a ${opcion(p)}`, callback_data: `movsum_${p.numero_serie}` }]),
    [{ text: '➕ Crear con serie nueva (auto)', callback_data: 'movnew_auto' }], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]],
});

module.exports = { conApodos, esApodo, filaCambiada, filasDe, mismoProducto, porRepetida, cualEs, aCualSumar };
