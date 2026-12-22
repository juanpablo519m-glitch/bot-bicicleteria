'use strict';
// LO ESCRITO EN UNA VENTA, ANTES DE SU PANTALLA DE CONFIRMAR (22/12/2026): el importe, la forma de pago y la unidad que baja. Dos montos, una forma de pago que no se
// conoce o una bici que no calza con lo escrito ("talle 19" y la que hay es 17) se PREGUNTAN con botones; nunca se toma el precio sugerido ni la unica que hay en silencio.
// Lo llama lib/control-texto.js (la unica puerta de los formularios), que ya miro las palabras que cambian el sentido. Regla 18: su propio archivo. Puro.
const { norm, esc } = require('./utils');
const { indiceDni, dudaDeMonto, unirPrecio, ubicarPago, limpiarPrecio, precioValido } = require('./importes');
const { dudaDe, dudaDeCampos, numeroDe, importeDicho, importesEn, milesConPunto, cantidadAdelante, cantidadDudosa, cuantasSinDecir, cantidadSuelta, soloCantidad, cuantosSon, sinSon, empiezaConPlata, otraCantidad } = require('./texto-dicho');
const { numeroDelPrincipio, buscarUnidad, leerVenta, nombreCorto, detalleDeUnidad } = require('./venta-descripcion');

const pesos = n => `$${Number(n).toLocaleString('es-AR')}`;
const campos = texto => texto.split(',').map(x => x.trim());
const junta = partes => partes.join(', ');
/** El texto y sus campos, con el precio (el campo `i`) sin el "son" de "son 12.500". */
const conPrecioLimpio = (t, crudo, i) => { const limpio = crudo.map((x, k) => (k === i ? sinSon(x) : x)); return limpio[i] === crudo[i] ? [t, crudo] : [junta(limpio), limpio]; };
const elPrimero = i => i === 0;   // (el lugar del nombre en las dos ventas sin factura)

// ── La forma de pago ────────────────────────────────────────────────────────
const MEDIO = /\b(?:efectivo|efvo|ef|efec|efect|contado|cash|trans(?:f(?:er(?:encias?)?)?)?|depositos?|tarj(?:etas?)?|deb(?:ito)?|cred(?:ito)?|fiado|cta\W+cte|mercado ?pago|mp|qr|e?cheques?|echeq|cuotas?|visa|master(?:card)?|amex|naranja|cabal|maestro|pesos|dolar(?:es)?|usd|modo|uala|cuenta (?:dni|corriente)|posnet|link)\b/;
const PREVISTAS = new Set(('efectivo efvo ef efec efect contado cash transferencia transferencias transf transfer trans fiado cta cte deb cred tarj deposito depositos tarjeta tarjetas debito credito mercado pago mercadopago mp qr cheque cheques echeque '
  + 'echeques echeq cuota cuotas visa master mastercard amex naranja cabal maestro pesos dolar dolares usd modo uala cuenta dni corriente posnet link banco bancaria bancario galicia nacion provincia '
  + 'santander bbva macro mitad resto parte todo y e con en por de del la el a al sin interes intereses recargo ahora dia dias').split(' '));
/** ¿Es una forma de pago conocida, sin una palabra de mas? ("tarjeta 3 cuotas", "mitad efectivo, mitad transferencia") */
const formaConocida = forma => MEDIO.test(norm(forma)) && norm(forma).split(/[^a-z0-9]+/).filter(Boolean).every(w => PREVISTAS.has(w) || numeroDe(w) <= 60);
const FORMAS = [['💵 Efectivo', 'Efectivo'], ['🏦 Transferencia', 'Transferencia'], ['💳 Tarjeta', 'Tarjeta'], ['📱 Mercado Pago', 'Mercado Pago']];

/** La pregunta de la forma de pago; armar(forma): lo que queda elegido con esa. null si se conoce, o si ya dijo que va como la escribio. */
function preguntaForma(forma, elegida, armar) {
  if (elegida.forma || formaConocida(forma)) return null;
  return {
    decir: `❓ <b>¿Cómo pagó?</b>\n\n${forma ? `No conozco «${esc(forma)}» como forma de pago.` : 'Falta la forma de pago.'} Tocá la que es, o escribí los datos de nuevo.`,
    opciones: [...FORMAS.map(([boton, x]) => ({ ...armar(x), boton })), ...(forma ? [{ ...armar(forma), forma: true, boton: '✍️ Dejarla como la escribí' }] : [])],
  };
}

// ── El importe ──────────────────────────────────────────────────────────────
const preguntaMonto = (montos, armar, porque) => ({
  decir: `❓ <b>¿Cuál es el precio?</b>\n\n${porque} Tocá el que vale, o escribí los datos de nuevo.`,
  opciones: montos.map(([m, aclara = '']) => ({ ...armar(m), monto: true, boton: pesos(m) + aclara })),
});
/** Un "300000 no 280000" o "300000, efectivo, perdón eran 280000": se pregunta cual vale, si lo demas se entiende. `i`: el lugar del precio; hasta: donde termina lo del pago. */
function dosMontos(partes, i, hasta, claves, esNombre) {
  const { valores } = importesEn(junta(partes.slice(i, hasta))), antes = partes.slice(0, i);
  if (valores.length < 2 || dudaDeCampos(antes, claves, esNombre)) return null;
  const forma = junta(partes.slice(i + 1, hasta).filter(x => !dudaDe(x, claves) && !importesEn(x).valores.length));
  if (!formaConocida(forma)) return null;
  return preguntaMonto(valores.map(v => [v]), m => ({ texto: junta([...antes, m, forma, ...partes.slice(hasta)]) }), `Escribiste ${valores.length} importes y no sé cuál vale.`);
}
/** El precio escrito, en cifras: "280 mil", "15000 cada uno" (por la cantidad). */
const POR_UNIDAD = /^(.*\S)\s*(?:cada un[oa]|c ?\/ ?u|la unidad|por unidad)$/i;
function precioDicho(crudo, cantidad) {
  const porUnidad = POR_UNIDAD.exec(crudo);
  const p = limpiarPrecio(importeDicho(porUnidad ? porUnidad[1] : crudo));
  return porUnidad && precioValido(p) ? String(Number(p) * cantidad) : p;
}
/** Otro importe metido en la forma de pago ("efectivo 280 mil"): el mismo se saca; uno distinto se pregunta. { forma, montos } (montos: los distintos). */
function formaSinMonto(forma, precio) {
  const { valores, resto } = importesEn(forma);
  return { forma: valores.length ? resto : forma, montos: valores.filter(v => v !== Number(precio)) };
}
/** Un precio dicho en miles sin decirlo ("15" por 15.000: menos de 1.000 y menos de la decima parte del de lista): se pregunta. */
function precioRaro(precio, producto, cantidad, armar) {
  const lista = Number(producto.precio_max) * cantidad, p = Number(precio);
  if (p >= 1000 || !Number.isInteger(p) || !(p * 10 < lista)) return null;   // (sin precio de lista no hay con que comparar; uno con centavos no esta dicho en miles)
  const montos = [[p], [p * 1000]];
  return preguntaMonto(montos.some(([m]) => m === lista) ? montos : [...montos, [lista, ' (el de lista)']], armar, `${pesos(p)} no se parece al precio de lista de ${esc(nombreCorto(producto))} (${pesos(lista)}).`);
}

// ── La unidad que baja ──────────────────────────────────────────────────────
const TOPE = 8;
/** Que producto y cuantos: { leida } (lo de leerVenta; si ya dijo cuantos, son esos) o la pregunta. */
function laUnidad(tipo, descripcion, elegida, stock, armar) {
  const n = numeroDelPrincipio(descripcion);
  const leer = p => { const l = leerVenta(tipo, descripcion, p); return { leida: elegida.cantidad ? { producto: l.producto, cantidad: elegida.cantidad } : l }; };
  if (elegida.serie === '') return { leida: { producto: null, cantidad: elegida.cantidad || (n ? n.numero : 1) } };
  const dicha = elegida.serie && stock.find(p => p.numero_serie === elegida.serie);
  if (dicha) return leer(dicha);
  const { exactas, parecidas } = buscarUnidad(tipo, descripcion);
  if (exactas.length === 1) return leer(exactas[0]);
  const cuales = exactas.length ? exactas : parecidas;
  if (!cuales.length) return leer();
  return {
    decir: `❓ <b>¿Cuál se lleva?</b>\n\nEscribiste «${esc(descripcion)}» y ${exactas.length ? `hay ${exactas.length} que calzan` : 'no calza justo con lo que hay en stock'}.`
      + `${cuales.length > TOPE ? ` Te muestro ${TOPE}: si no está, escribí el número de serie.` : ''}\nTocá la que es. <i>Si son dos productos, cargá una venta por cada uno.</i>`,
    opciones: [...cuales.slice(0, TOPE).map(p => ({ ...armar(), serie: p.numero_serie, boton: `${nombreCorto(p)} · ${detalleDeUnidad(p)}` })), { ...armar(), serie: '', boton: '🚫 Ninguna: no bajes el stock' }],
  };
}

/** "cadena x 116": ¿116 cadenas, o la de 116 eslabones? Se pregunta, con el precio de cada una. Sin un numero (dijo "8000 cada una" y nada mas), 1 o que lo diga. null si
 *  el precio no se entiende. */
function preguntaCantidad({ numero, base }, partes, elegida) {
  const [nombre, descripcion, crudo, ...forma] = partes;
  const opcion = (cantidad, dicha, boton) => ({ ...elegida, cantidad, texto: junta([nombre, dicha, precioDicho(crudo, cantidad), ...forma]), boton });
  if (!precioValido(precioDicho(crudo, 1))) return null;
  if (!numero) return {
    decir: `❓ <b>¿Cuántas son?</b>\n\nEscribiste «${esc(crudo)}» y no dice cuántas. Si es una sola, tocá 1; si son más, escribí los datos de nuevo con la cantidad adelante (ej: <code>2 ${esc(base)}</code>).`,
    opciones: [opcion(1, descripcion, '1 unidad')],
  };
  return {
    decir: `❓ <b>¿Cuántas son?</b>\n\nEn «${esc(descripcion)}» el ${numero} puede ser la cantidad o una medida. Tocá lo que es, o escribí los datos de nuevo.`,
    opciones: [opcion(numero, `${numero} ${base}`, `${numero} unidades`), opcion(1, descripcion, `1 (el ${numero} es una medida)`)],
  };
}

/** ¿Donde va la descripcion hay solo un numero? ("casco sport bell, 2, 15000, efectivo": falta el nombre y se corrio un lugar). Una serie que es solo cifras, no. */
function soloUnNumero(tipo, descripcion) {
  if (soloCantidad(descripcion) === null && !/^(?:son\s+)?\$?\s*[\d.]+$/i.test(descripcion)) return false;
  const { exactas, parecidas } = buscarUnidad(tipo, descripcion);
  return !exactas.length && !parecidas.length;
}
/** "bell casco sport 2", "camara 29x3": un accesorio que se parece pero no se llama asi; el numero del final puede ser la cantidad. */
function sueltaAlFinal(tipo, descripcion) {
  const suelta = tipo !== 'bicicleta' && cantidadSuelta(descripcion), { exactas, parecidas } = buscarUnidad(tipo, descripcion);
  return suelta && !exactas.length && parecidas.length > 0 && suelta;
}

/** "son 3" en un campo que no es el suyo ("Ana, casco, 30000, efectivo, son 3"): una cantidad que no se sabe donde va no se pierde callada. */
const cantidadPerdida = (partes, como) => { const x = partes.find(cuantosSon); return x && { noEntiendo: `«${esc(x)}»: ${como}` }; };
const VA_ADELANTE = 'si es la cantidad, va adelante de la descripción (ej: <code>2 Bell Casco Sport</code>)', EN_LA_DESCRIPCION = 'si es la cantidad, va en la descripción';
const UNA_SOLA = 'se vende una sola unidad (para varias, 💰 Registrar venta)';

// ── Los tres formularios ────────────────────────────────────────────────────
/** "Registrar venta" del menu: Nombre, Descripcion, Precio, Forma de pago. */
function ventaDelMenu({ texto, datos, lectura, elegida, stock, claves }) {
  const dicho = milesConPunto(texto), [t, crudo] = conPrecioLimpio(dicho, campos(dicho).filter(Boolean), 2), duda = dudaDeCampos(crudo, claves, elPrimero);
  if (duda) return dosMontos(crudo, 2, Infinity, claves, elPrimero) || { duda };
  const perdida = cantidadPerdida(crudo, VA_ADELANTE);
  if (perdida) return perdida;
  const partes = unirPrecio(crudo, 2, { formaDePago: true, lectura });
  if ((!lectura && dudaDeMonto(crudo, 2, { formaDePago: true })) || partes.length < 4) return { texto: t };   // (los centavos o las cuotas, y lo que falta, los pregunta el formulario)
  if (empiezaConPlata(partes[1])) return { noEntiendo: `qué se lleva: donde va la descripción hay un importe («${esc(partes[1])}»)` };   // ("15 mil" no son 15 unidades)
  if (soloUnNumero(datos.tipo, partes[1])) return { noEntiendo: `qué se lleva: donde va la descripción dice solo «${esc(partes[1])}»` };
  const dudosa = !elegida.cantidad && cantidadDudosa(partes[1]);
  if (dudosa) return preguntaCantidad(dudosa, partes, elegida) || { texto: t };
  const nombre = partes[0], descripcion = elegida.cantidad ? partes[1] : cantidadAdelante(partes[1]), n = numeroDelPrincipio(descripcion), cantidad = elegida.cantidad || (n ? n.numero : 1);
  const sinDecir = !elegida.cantidad && !n && (POR_UNIDAD.test(partes[2]) ? cuantasSinDecir(descripcion) : sueltaAlFinal(datos.tipo, descripcion));   // ("8000 cada una", "casco sport 2": ¿cuantas?)
  if (sinDecir) return preguntaCantidad(sinDecir, partes, elegida) || { texto: t };
  if (n && otraCantidad(n.resto)) return { noEntiendo: `la cantidad de «${esc(descripcion)}»` };
  const precio = precioDicho(partes[2], cantidad);
  if (!precioValido(precio)) return { texto: t };
  const pago = formaSinMonto(junta(partes.slice(3)), precio);
  const armar = (cambia = {}) => ({ ...elegida, texto: junta([nombre, descripcion, cambia.precio || precio, cambia.forma || pago.forma]) });
  if (pago.montos.length && !elegida.monto) return preguntaMonto([Number(precio), ...pago.montos].map(m => [m]), m => armar({ precio: m }), 'Hay otro importe en la forma de pago.');
  const forma = preguntaForma(pago.forma, elegida, x => armar({ forma: x }));
  if (forma) return forma;
  const u = laUnidad(datos.tipo, descripcion, elegida, stock, armar);
  if (!u.leida) return u;
  const raro = !elegida.monto && u.leida.producto && !u.leida.duda && precioRaro(precio, u.leida.producto, u.leida.cantidad, m => ({ ...armar({ precio: m }), serie: u.leida.producto.numero_serie }));
  return raro || { ...armar(), lectura: 'separado', leida: u.leida };
}

/** Una cantidad escrita antes de la forma de pago ("Ana, 2, 15000, efectivo"), que se perdia adentro de ella. Un numero solo seguido de la tarjeta son las cuotas ("12, cuotas",
 *  "3, tarjeta", "12, sin interes, visa") y dos cifras despues de un importe, sus centavos ("150.000,20"): ahi sigue como siempre. */
const EN_CUOTAS = /\b(?:cuotas?|pagos?|interes(?:es)?|recargo|tarj(?:etas?)?|cred(?:ito)?|visa|master(?:card)?|amex|naranja|cabal)\b/;
const sonCuotas = (x, sigue = '') => /^\d+$/.test(x) && EN_CUOTAS.test(norm(sigue));
const sonCentavos = (x, antes) => /^\d\d$/.test(x) && /^\$?\s*[\d.]+$/.test(antes) && importesEn(antes).valores.length > 0;
function masDeUna(resto) {
  const pago = resto.findIndex(x => MEDIO.test(norm(x))), n = x => soloCantidad(x);
  return resto.slice(0, pago < 0 ? undefined : pago).find((x, i) => n(x) > 1 && n(x) <= 60 && !sonCuotas(x, resto[i + 1]) && !sonCentavos(x, resto[i - 1]));
}
/** La venta rapida desde la ficha: Nombre, Forma de pago (el precio es el sugerido, salvo que escriba otro: ahi se pregunta cual). */
function ventaDeLaFicha({ texto, datos, elegida, claves }) {
  const duda = dudaDeCampos(campos(texto), claves, elPrimero);
  if (duda) return { duda };
  const [nombre, ...resto] = campos(milesConPunto(texto));
  if (!resto.length) return { texto };
  // (con el precio ya elegido no se mira otra vez: de "150.000,20" quedo el 20 suelto)
  const una = !elegida.precio && masDeUna(resto), perdida = una ? { noEntiendo: `«${esc(una)}»: desde la ficha ${UNA_SOLA}` } : cantidadPerdida(resto, `desde la ficha ${UNA_SOLA}`);
  if (perdida) return perdida;
  const precio = elegida.precio || datos.precio, pago = formaSinMonto(junta(resto.filter(Boolean)), precio);
  const armar = (cambia = {}) => ({ ...elegida, precio, texto: junta([nombre, pago.forma]), ...cambia });
  const sugerido = datos.precio > 0 ? [[datos.precio, ' (el sugerido)']] : [];
  if (pago.montos.length + sugerido.length > 1 && pago.montos.length) return preguntaMonto([...pago.montos.map(m => [m]), ...sugerido], m => armar({ precio: m }), 'Escribiste un importe distinto del precio sugerido.');
  const [solo = precio] = pago.montos;
  return preguntaForma(pago.forma, elegida, x => armar({ precio: solo, texto: junta([nombre, x]) })) || armar({ precio: solo });
}

const DE_UN_DNI = /^(?:(?:dni|cuit|cuil)[\s:]*)?[\d\s.-]+$/i;
/** La venta con factura: Nombre, Domicilio, DNI/CUIT, Tipo, Precio, Forma de pago, Mail, Telefono. */
function ventaConFactura({ texto, datos, lectura, elegida, stock, claves }) {
  const dicho = milesConPunto(texto), todos = campos(dicho), dni = Math.max(indiceDni(todos), 2), i = dni + 2, [t, crudo] = conPrecioLimpio(dicho, todos, i);
  const duda = dudaDelRenglon(crudo, dni, claves), formato = { formaDePago: true, restoMax: 3 };
  if (duda) return dosMontos(crudo, i, i + 2, claves, k => k < dni - 1) || { duda };
  const perdida = cantidadPerdida(crudo.slice(i), `en una venta con factura ${UNA_SOLA}`);
  if (perdida) return perdida;
  const partes = unirPrecio(crudo, i, { ...formato, lectura });
  if ((!lectura && dudaDeMonto(crudo, i, formato)) || partes.length < 6) return { texto: t };
  const precio = precioDicho(partes[i], 1);
  const { forma_pago, mail, telefono, sobra: demas } = ubicarPago(partes.slice(i + 1)), sobra = sobraEn(partes[dni], demas);
  if (sobra) return sobra;
  if (!precioValido(precio)) return { texto: t };
  const pago = formaSinMonto(forma_pago, precio);
  const armar = (cambia = {}) => ({ ...elegida, texto: junta([...partes.slice(0, i), cambia.precio || precio, (cambia.forma || pago.forma).replace(/,/g, ' '), mail, ...(telefono ? [telefono] : [])]) });
  if (pago.montos.length && !elegida.monto) return preguntaMonto([Number(precio), ...pago.montos].map(m => [m]), m => armar({ precio: m }), 'Hay otro importe en la forma de pago.');
  const producto = stock.find(p => p.numero_serie === datos.numero_serie);
  return preguntaForma(pago.forma, elegida, x => armar({ forma: x })) || (!elegida.monto && producto && precioRaro(precio, producto, 1, m => armar({ precio: m })))
    || { texto: pago.forma === forma_pago ? junta([...partes.slice(0, i), precio, ...partes.slice(i + 1)]) : armar().texto, lectura: 'separado' };
}

/** Los datos para factura: Nombre, Domicilio, DNI/CUIT, Tipo, Descripcion, Precio, Mail, Telefono. */
function datosDeFactura({ texto, claves }) {
  const dicho = milesConPunto(texto), todos = campos(dicho), dni = Math.max(indiceDni(todos), 2), i = dni + 3, [, crudo] = conPrecioLimpio(dicho, todos, i);
  const duda = dudaDelRenglon(crudo, dni, claves);
  if (duda) return { duda };
  const perdida = cantidadPerdida(crudo.slice(i), EN_LA_DESCRIPCION);
  if (perdida) return perdida;
  const partes = unirPrecio(crudo, i), sobra = sobraEn(partes[dni], partes.slice(i + 3));
  if (sobra) return sobra;
  return { texto: junta(partes.map((x, k) => (k === i ? precioDicho(x, 1) : x))) };
}

/** Lo que cambia el sentido en un renglon con domicilio (una calle puede ser "El Sábado" o "Sí"; ahi solo se mira una correccion o una pregunta) y mails (que no se miran). */
const dudaDelRenglon = (partes, dni, claves) => dudaDeCampos(partes.map((x, k) => (k === dni - 1 || x.includes('@') ? '' : x)), claves, k => k < dni - 1)
  || dudaDe(partes[dni - 1] || '', claves.filter(c => c === 'correccion' || c === 'pregunta'));
/** Un documento con algo mas que su numero, o campos de mas al final: no se guarda callado. */
function sobraEn(doc = '', alFinal) {
  const demas = alFinal.filter(Boolean);
  if (/\d/.test(doc) && !DE_UN_DNI.test(doc)) return { noEntiendo: `el DNI o CUIT «${esc(doc)}»` };
  return demas.length ? { noEntiendo: `qué es «${esc(junta(demas))}», que sobra al final` } : null;
}

module.exports = { formaConocida, ventaDelMenu, ventaDeLaFicha, ventaConFactura, datosDeFactura };
