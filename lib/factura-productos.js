'use strict';
// LO QUE DEVUELVE LA IA SE REVISA ANTES DE MOSTRARLO Y DE COMPRAS (auditoria del bot en uso, 21/12/2026, punto 8): lo que no se entiende no se inventa, se dice.
// Regla 18: su propio archivo. Puro, sin red. Dos renglones iguales de la misma factura quedan los dos.
const { esc, tipoNormal, enLista } = require('./utils');
const { limpiarPrecio, precioValido, conComa } = require('./importes');
const { leerCantidad } = require('./cantidades');

const TIPOS = ['bicicleta', 'cuadro', 'accesorio', 'otro'];
const aTexto = (v) => (['string', 'number'].includes(typeof v) ? String(v).trim() : '');
/** El precio como TEXTO para limpiarPrecio. Si la IA lo devuelve como NUMERO, su punto es el decimal: va con dos (833.333 como texto se leia "833 mil 333"). */
const precioDe = (v) => aTexto(typeof v === 'number' ? Math.round(v * 100) / 100 : v);
const nombrados = (lista) => enLista(lista.map(([p, decia]) => `${esc(`${p.marca} ${p.modelo}`.trim())} ("${esc(decia)}")`));

/** { productos, notas }: los renglones listos para COMPRAS (solo sus campos) y lo que hay que avisar de los demas (HTML). */
function revisarProductos(lista) {
  const productos = [], sinCantidad = [], sinPrecio = [];
  let sinNombre = 0;
  for (const leido of lista) {
    const p = { tipo: tipoNormal(leido?.tipo), marca: aTexto(leido?.marca), modelo: aTexto(leido?.modelo) };
    if (!p.marca && !p.modelo) { sinNombre++; continue; }
    if (!TIPOS.includes(p.tipo)) p.tipo = 'otro';
    p.cantidad = leerCantidad(leido.cantidad);
    if (!p.cantidad) { sinCantidad.push([p, aTexto(leido.cantidad)]); continue; }
    const escrito = precioDe(leido.precio_unitario), precio = limpiarPrecio(escrito);
    p.precio_unitario = precioValido(precio) ? conComa(precio) : '0';
    if (precio === 'x') sinPrecio.push([p, escrito]);
    p.rodado = aTexto(leido.rodado);
    productos.push(p);
  }
  const notas = [];
  if (sinCantidad.length) notas.push(`⚠️ No cargué ${sinCantidad.length} renglón(es) porque no entendí la cantidad: ${nombrados(sinCantidad)}. Si van, cargalos a mano.`);
  if (sinPrecio.length) notas.push(`⚠️ No entendí el precio de ${sinPrecio.length} renglón(es), quedó en 0: ${nombrados(sinPrecio)}. Corregilo en COMPRAS.`);
  if (sinNombre) notas.push(`⚠️ Salteé ${sinNombre} renglón(es) que no decían ni marca ni modelo.`);
  return { productos, notas };
}

module.exports = { revisarProductos };
