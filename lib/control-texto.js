'use strict';
// UN SOLO CONTROL DE LO QUE SE ESCRIBE EN UN FORMULARIO, ANTES DE SU PANTALLA DE CONFIRMAR (22/12/2026; auditoria "¿que entiende al reves?": 262 frases, casi todas se
// entendian mal). El bot partia el texto por comas y lo mostraba: "Pedro, no llevo la Raleigh, 300000, efectivo" ofrecia Confirmar, y un motivo de rechazo "cancelar"
// rechazaba. Ahora: "no" y "cancelar" cierran sin guardar; lo que no se entiende, sobra o cambia el sentido es una DUDA y se pregunta; nada toma un valor en silencio.
// Lo llama lib/handlers.js una sola vez, antes de todos los formularios. La venta tiene su lectura en lib/control-venta.js. Regla 18: su propio archivo. Puro.
const { esc, isEmpty, norm } = require('./utils');
const { limpiarPrecio, conComa, pesos } = require('./importes');
const { NUMEROS, cierra, dudaDe, dudaDeCampos, importeDicho, importesEn, serieEscrita } = require('./texto-dicho');
const { ventaDelMenu, ventaDeLaFicha, ventaConFactura, datosDeFactura, sinStock } = require('./control-venta');

const CANCELAR = { text: '❌ Cancelar', callback_data: 'main_menu' };
const COMUNES = ['pregunta', 'condicional', 'futuro', 'correccion', 'negacion'];
const VENTA = [...COMUNES, 'devolucion', 'taller', 'cambio', 'sena', 'prestamo', 'regalo', 'anular', 'yaHecha'];

/** Que se entendio de cada palabra que cambia el sentido. */
const DICE = {
  devolucion: 'Parece una devolución', taller: 'Parece un trabajo del taller', cambio: 'Parece un cambio', sena: 'Parece una seña, no la venta entera',
  prestamo: 'Parece que se la llevó a probar o prestada', regalo: 'Parece un regalo', anular: 'Parece que querés borrar o anular algo', yaHecha: 'Parece que ya lo hizo otro',
  pregunta: 'Parece una pregunta', condicional: 'Parece que todavía no es seguro', futuro: 'Parece que todavía no pasó', correccion: 'Hay una corrección y no sé cuál vale', negacion: 'Dice que no',
};
/** Lo que corresponde en su lugar: una linea y, si lo hay, su boton. */
const ENTRADA = { text: '📥 Cargar una entrada', callback_data: 'movimiento' };
const EN_CAMBIO = {
  devolucion: ['Lo que vuelve al local se carga como una entrada.', ENTRADA], cambio: ['Lo que vuelve al local se carga como una entrada, y lo que se lleva, como una venta.', ENTRADA],
  taller: ['Los trabajos del taller no se cargan acá: esto baja stock.'], sena: ['Cargá la venta cuando la termine de pagar.'], regalo: ['Si sale del stock sin cobrarse, cargá una salida.', ENTRADA],
  anular: ['Desde acá no se borra nada: pedíselo a un administrador.'], pregunta: ['Para mirar qué hay y cuánto sale, tocá 📦 Consultar stock.', { text: '📦 Consultar stock', callback_data: 'stock' }],
};
/** Como se sigue en cada formulario. */
const SOLO = 'escribí solo el producto (ej: <code>Raleigh Mojave</code>).';
const LA_LISTA = 'mandame la lista completa de nuevo, sin eso.';
const SIGUE = {
  VR_DATA: 'escribila de nuevo sin eso: <code>Nombre, Descripción, Precio, Forma de pago</code>', VRAP_DATA: 'escribila de nuevo sin eso: <code>Nombre, Forma de pago</code>',
  VENTA_DATA: 'escribila de nuevo sin eso: <code>Nombre, Domicilio, DNI/CUIT, Tipo, Precio, Forma de pago</code>',
  FACT_DATA: 'escribilos de nuevo sin eso: <code>Nombre, Domicilio, DNI/CUIT, Tipo, Descripción, Precio</code>',
  ADM_USER: 'escribilo de nuevo: <code>ID,nombre,rol</code>', MOV_NUEVO: 'mandame el producto de nuevo, con los campos en el mismo orden.', MOV_REF: 'escribí la referencia (ej: <code>Factura 123</code>).',
  MOV_PROD: SOLO, MOV_TRANSF_PROD: SOLO, TRANSF2_BUSCA: SOLO, FACT_PROV_TEXT: LA_LISTA, FACT_PROV_DUDA: LA_LISTA,
};

/** La respuesta a una duda: que se entendio, que no se guardo nada, que corresponde y como se sigue. SIEMPRE con la salida de que esta bien como lo escribio (un apellido o un
 *  producto puede parecerse a cualquier palabra): esa duda no se vuelve a decir (`sigue`); otra distinta, si. */
const SEGUIR = '✅ Es así: seguir';
function decirDuda({ estado, texto, lectura = '', elegida }, { clave, palabra }, donde = '') {
  const [linea, boton] = EN_CAMBIO[clave] || [];
  return { decir: `🤔 ${DICE[clave]} (leí «${esc(palabra)}»${donde}). <b>No guardé nada.</b>${linea ? `\n${linea}` : ''}\n\nSi está bien como lo escribiste, tocá «${SEGUIR}». Si no, ${SIGUE[estado]}`,
    opciones: [{ ...elegida, texto, sigue: [...(elegida.sigue || []), clave], lectura, boton: SEGUIR }], botones: [...(boton ? [[boton]] : []), [CANCELAR]] };
}
const noEntiendo = (estado, que) => ({ decir: `🤔 No entiendo ${que}. <b>No guardé nada.</b>\n\nPara seguir, ${SIGUE[estado].replace(' sin eso', '')}`, botones: [[CANCELAR]] });

/** Un texto de un solo dato (la referencia, una busqueda) y un usuario nuevo (ID,nombre,rol): la duda, o seguir. */
const unDato = ({ texto, claves }) => { const duda = dudaDe(texto, claves); return duda ? { duda } : { texto }; };
const usuarioNuevo = ({ texto, claves }) => { const duda = dudaDeCampos(texto.split(','), claves, i => i === 1); return duda ? { duda } : { texto }; };

const TIPOS = [[/^bici(?:s|cletas?)?$/, 'bicicleta'], [/^cuadros?$/, 'cuadro'], [/^accesorios?$/, 'accesorio'], [/^repuestos?$/, 'repuesto'], [/^otros?$/, 'otro']];
/** Un producto nuevo: tipo, marca, modelo, precio, stock minimo, rodado, talle, color, serie, cantidad, referencia, codigo de proveedor. */
function productoNuevo({ estado, texto, claves }) {
  const p = texto.split(','), duda = dudaDe(p.filter((x, i) => i !== 8 && i !== 11).join(','), claves);   // (ni la serie ni el codigo del proveedor dicen nada: "NO-12")
  if (duda) return { duda };
  if (p.length < 11) return { texto };
  const [tipo, precio, minimo] = [0, 3, 4].map(i => p[i].trim()), [, conocido] = TIPOS.find(([re]) => re.test(norm(tipo))) || [];
  if (!conocido) return noEntiendo(estado, `el tipo «${esc(tipo)}»: va bicicleta, cuadro, accesorio, repuesto u otro`);
  if (!precio && isEmpty(p[11])) return noEntiendo(estado, 'el precio, que está vacío (si no lo sabés, poné 0)');
  if (minimo && !/^\d+$/.test(minimo)) return noEntiendo(estado, `el stock mínimo «${esc(minimo)}»: va un número`);
  const sobra = p.slice(12).join(',').trim();
  if (sobra) return noEntiendo(estado, `qué es «${esc(sobra)}», que sobra al final`);
  const limpio = limpiarPrecio(importeDicho(precio));
  // (un precio con decimales -"99.5"- se leia sin el punto: 995; y el que no se entiende lo contesta el formulario)
  const cambia = { 0: conocido, 3: /^\d+$/.test(limpio) ? limpio : precio && 'x', 8: serieEscrita(p[8]) };
  if (/^-/.test(precio)) cambia[3] = precio;
  return { texto: p.map((x, i) => (i in cambia ? `${/^\s*/.exec(x)[0]}${cambia[i]}` : x)).join(',') };
}

/** La lista de una factura a mano, renglon por renglon ("dos" en el lugar de la cantidad es 2). */
function listaDeProveedor({ texto, claves }) {
  for (const renglon of texto.split('\n')) {
    const duda = dudaDe(renglon, claves);
    if (duda) return { duda, donde: ` en «${esc(renglon.trim().slice(0, 80))}»` };
  }
  return { texto: texto.split('\n').map(r => r.split(',').map((x, i) => { const n = i > 2 ? NUMEROS[norm(x)] : undefined; return n === undefined ? x : ` ${n}`; }).join(',')).join('\n') };
}

const FORMULARIOS = {
  VR_DATA: ventaDelMenu, VRAP_DATA: ventaDeLaFicha, VENTA_DATA: ventaConFactura, FACT_DATA: datosDeFactura, MOV_REF: unDato, MOV_NUEVO: productoNuevo,
  FACT_PROV_TEXT: listaDeProveedor, FACT_PROV_DUDA: listaDeProveedor, MOV_PROD: unDato, MOV_TRANSF_PROD: unDato, TRANSF2_BUSCA: unDato, ADM_USER: usuarioNuevo,
};
/** Las palabras que se miran en cada uno. */
const PRODUCTO = [...COMUNES, 'yaHecha'], LISTA = [...COMUNES, 'devolucion'];
const CLAVES = {
  VR_DATA: VENTA, VRAP_DATA: VENTA, VENTA_DATA: VENTA, FACT_DATA: [...COMUNES, 'anular', 'devolucion'], MOV_REF: COMUNES, MOV_NUEVO: COMUNES, FACT_PROV_TEXT: LISTA, FACT_PROV_DUDA: LISTA,
  MOV_PROD: PRODUCTO, MOV_TRANSF_PROD: PRODUCTO, TRANSF2_BUSCA: PRODUCTO, ADM_USER: [...COMUNES, 'anular'],
};

/** Los botones de la pantalla de Confirmar de cada venta (los de lib/handlers.js). */
const CON_VENTA = {
  VR_CONF: [{ text: '✅ Confirmar', callback_data: 'vr_ok' }, { text: '✏️ Editar', callback_data: 'vr_edit' }, CANCELAR],
  VENTA_CONF: [{ text: '✅ Confirmar', callback_data: 'venta_ok' }, { text: '✏️ Editar', callback_data: 'venta_edit' }, CANCELAR],
  VRAP_CONF: [{ text: '✅ Confirmar', callback_data: 'vrap_ok' }, CANCELAR],
};
/** Un texto con la pantalla de Confirmar abierta: se confirma con el boton. Una VENTA no se cambia ni se cierra con lo que se escriba (otro precio, otra venta, una busqueda):
 *  sigue abierta y se dice cual es ("cerrala", "anular la venta" la cierran, como "cancelar"). En las demas, null: es otra cosa (una busqueda). */
const CIERRA_LA_VENTA = /^(?:cerr|borr|anul)(?:ar|a)(?:l[ao])?(?: la venta)?[\s.!]*$/;
/** La venta abierta, con el precio como lo muestra su pantalla. */
function laVenta(estado, { descripcion, nombre, precio }) {
  const importe = estado !== 'VRAP_CONF' ? ` por $${conComa(precio)}` : precio > 0 ? ` por ${pesos(precio)}` : ', sin precio';
  return `${esc(descripcion)}${nombre ? ` a ${esc(nombre)}` : ''}${importe}`;
}
const UN_SI = '(?:si|dale|ok|okey|listo|confirm\\w*|esta bien|perfecto|correcto)';
const EMPIEZA_CON_SI = new RegExp(`^${UN_SI}\\b`), SOLO_SI = new RegExp(`^${UN_SI}(?:[\\s,.!]+${UN_SI})*[\\s,.!]*$`);   // ("dale pero 280000" no es un si)
function enConfirmar(estado, datos, texto) {
  const venta = CON_VENTA[estado], t = norm(texto);
  if (venta && CIERRA_LA_VENTA.test(t)) return { cerrar: true };
  if ((venta ? SOLO_SI : EMPIEZA_CON_SI).test(t)) return { decir: '👆 Todavía no guardé nada: para guardarla tocá el botón ✅ de la pantalla de arriba.', botones: null };
  if (venta) return { decir: `No tomé lo que escribiste. Sigue sin confirmar la venta de ${laVenta(estado, datos)}: tocá ✅ Confirmar, o ❌ Cancelar y cargala de nuevo.`, botones: [venta] };
  return dudaDe(texto, COMUNES) || importesEn(texto).valores.length > 0
    ? { decir: '✏️ No cambié nada de lo que está por confirmarse. Para corregirlo, cerralo con ❌ Cancelar y cargalo de nuevo.', botones: null } : null;
}

/** Lo que se hace con un texto, segun lo que esta abierto (`estado`, `datos`). `lectura`: lo que ya eligio de los centavos; `elegida`: lo que toco en una pregunta de aca; `stock`:
 *  lo que hay a la venta. Devuelve { cerrar: true } (pidio cerrar), { decir, botones, opciones } (contestar eso; las opciones son botones que vuelven a entrar con su `texto` y su `lectura`) o
 *  { texto, lectura, leida, precio } (seguir con eso). */
function controlar({ estado, datos, texto, lectura, elegida = {}, stock }) {
  if (cierra(texto)) return { cerrar: true };
  if (/_CONF$/.test(estado)) return enConfirmar(estado, datos, texto) || { texto };
  const formulario = FORMULARIOS[estado];
  if (!formulario) return { texto };
  const r = formulario({ estado, datos, texto, lectura, elegida, stock, claves: CLAVES[estado].filter(c => !(elegida.sigue || []).includes(c)) });
  if (r.duda) return decirDuda({ estado, texto, lectura, elegida }, r.duda, r.donde);
  if (r.noEntiendo) return noEntiendo(estado, r.noEntiendo);
  if (r.vendida) return sinStock({ texto, lectura, elegida }, r.vendida);
  if (!r.decir) return r;
  return { botones: [[CANCELAR]], ...r, ...(r.opciones && { opciones: r.opciones.map(o => ({ ...o, lectura: 'separado' })) }) };   // (su texto ya va con el importe armado)
}

/** Los botones de una pregunta: sus opciones ("dudatxt_<lugar>_<id>") y los suyos. */
const botonesDeDuda = ({ opciones = [], botones }, id) => [...opciones.map((o, i) => [{ text: o.boton, callback_data: `dudatxt_${i}_${id}` }]), ...botones];
/** La opcion que toco, si esa pregunta sigue abierta (`pregunta`: { id, opciones } de la sesion). */
function opcionTocada(cb, pregunta) {
  const m = /^dudatxt_(\d+)_(.+)$/.exec(cb);
  return m && { opcion: pregunta && pregunta.id === m[2] ? pregunta.opciones[m[1]] : undefined };
}

module.exports = { controlar, botonesDeDuda, opcionTocada };
