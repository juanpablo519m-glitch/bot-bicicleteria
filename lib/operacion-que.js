'use strict';
// QUE ES CADA OPERACION (ronda 7 de la auditoria del stock, 24/11/2026: "LA OPERACION ANOTADA"). Regla 18: su propio archivo; lo usa lib/operacion.js. Puro.
//  - que: como se le dice ("Tenés una operación sin terminar: <que>", "Ya lo estoy haciendo: <que>").
//  - clave: lo que la hace LA MISMA si se carga de nuevo (la misma venta al mismo cliente, el mismo movimiento con la misma referencia...). Con ella, la que
//    termino DESPUES DE UN PROBLEMA (el pudo no ver que termino) no se repite sin preguntar (sondas R6-3 y R6-7 del revisor r6). '' = no se compara.
const n = s => String(s ?? '').trim().toLowerCase();

/** { que, clave } de la confirmacion `estado` con esos datos de la sesion; cb: el boton que la confirmo (el "Sumar" lleva la serie). */
// Stryker disable next-line StringLiteral: equivalente: con otro texto en lugar de '', la expresion de movsum_ no calza con ningun texto que no empiece asi
function queEs(estado, d, cb = '') {
  switch (estado) {
    case 'VRAP_CONF': return { que: `la venta rápida de ${d.descripcion} a ${d.nombre}`, clave: `venta|${n(d.numero_serie)}|${n(d.nombre)}` };
    case 'VENTA_CONF': return { que: `la venta con factura de ${d.descripcion} a ${d.nombre}`, clave: `venta|${n(d.numero_serie)}|${n(d.nombre)}` };
    case 'VR_CONF': return { que: `la venta de ${d.descripcion} a ${d.nombre}`, clave: `venta|${n(d.serie || d.descripcion)}|${n(d.nombre)}` };
    case 'MOV_CONF': return { que: `el movimiento (${d.tipo} de ${d.cantidad} de ${d.numero_serie || d.id_producto})`, clave: `mov|${n(d.numero_serie || d.id_producto)}|${n(d.tipo)}|${n(d.cantidad)}|${n(d.referencia)}` };
    case 'MOV_NUEVO_CONF': {
      const suma = /^movsum_(.*?)(~[0-9a-f]{6})?$/.exec(cb);   // (el boton trae al final la marca de su carga: lib/boton-marca.js)
      if (suma) return { que: `la entrada de ${d.cantidad} de ${suma[1]}`, clave: `mov|${n(suma[1])}|entrada|${n(d.cantidad)}|${n(d.referencia)}` };
      return { que: `el producto nuevo ${d.marca} ${d.modelo} con su entrada de ${d.cantidad}`, clave: `nuevo|${n(d.marca)}|${n(d.modelo)}|${n(d.talle)}|${n(d.color)}|${n(d.cantidad)}|${n(d.referencia)}` };
    }
    case 'FACT_CONF': return { que: `los datos de factura de ${d.nombre}`, clave: `fact|${n(d.dni_cuit)}|${n(d.descripcion)}|${n(d.precio)}` };
    case 'FACT_PROV_CONF': return { que: `la carga de ${d.productos.length} producto(s) en COMPRAS`, clave: `compras|${d.productos.map(p => `${n(p.marca)}/${n(p.modelo)}/${n(p.cantidad)}`).join('|')}` };
    case 'MOV_TRANSF_CONF':
    case 'TRANSF2_CONF': return { que: `el traslado de ${d.numero_serie} a ${d.destino}`, clave: `traslado|${n(d.numero_serie)}|${n(d.destino)}` };
    case 'WAIT_REJ':
    case 'WAIT_REJ_CONF': return { que: `el rechazo del movimiento ${d.movId}`, clave: '' };
    case 'ADM_USER': return { que: 'el alta de un usuario', clave: '' };
    case 'ADM_USER_CONF': return { que: `el alta de ${d.alta.nombre}`, clave: '' };
    case 'FOTO_WAIT': return { que: `la foto de ${d.numero_serie}`, clave: '' };
    default: return { que: 'la operación', clave: '' };
  }
}

module.exports = { queEs };
