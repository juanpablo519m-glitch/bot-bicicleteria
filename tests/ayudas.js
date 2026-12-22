'use strict';
// Ayudas compartidas por las pruebas de lib/handlers.js: gente, productos, movimientos y "alguien escribe / toca un boton" contra la planilla
// y el Telegram de mentira (tests/simulador.js). Todo inventado: ninguna clave, id ni dato personal real.
const assert = require('assert');
const sim = require('./simulador');
const axios = require('axios');
const { cache } = require('../lib/sheets');
const { processUpdate } = require('../lib/handlers');
const { partir } = require('../lib/boton-marca');

// Cada prueba usa gente nueva: el bot frena a quien manda mas de 30 mensajes por minuto. (El ADMIN_ID del simulador es "1": no se usa aca.)
let ultimoId = 100;
const persona = (rol, extra) => ({ telegram_id: ++ultimoId, nombre: `${rol} ${ultimoId}`, rol, activo: 'TRUE', fecha_alta: '', ...extra });
const bici = o => ({ tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Mojave 2.0', numero_serie: 'B01', ubicacion: 'local', stock_actual: 1, stock_minimo: 1, estado_unidad: 'disponible', precio_costo: 100000, precio_max: 300000, precio_min: 250000, rodado: 29, talle: 17, color: 'Negro', ...o });
const acc = o => ({ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco Sport', numero_serie: 'A01', ubicacion: 'local', stock_actual: 5, stock_minimo: 1, estado_unidad: 'disponible', precio_max: 15000, precio_min: 12000, ...o });
const cuadro = o => bici({ tipo: 'cuadro', modelo: 'Cuadro 29', numero_serie: 'C01', talle: 'XL', color: 'Gris', ...o });
const mov = o => ({ id_movimiento: 'MOV-1', tipo: 'entrada', estado: 'pendiente', id_producto: 'B01', numero_serie: 'B01', cantidad: 2, referencia_doc: 'Factura 1', telegram_id_operador: 3, nombre_operador: 'Operador', fecha_creacion: '01-10-2026 10:00:00', ...o });
const factura = o => ({ id_factura: 'FAC-1', nombre: 'Ana Perez', domicilio: 'Calle 1', dni_cuit: '20-12345678-9', tipo: 'B', descripcion_producto: 'Mojave', precio_venta: 300000, fecha: '01-10-2026 10:00:00', forma_pago: 'Efectivo', numero_serie: 'B01', factura_realizada: '', ...o });
const sesion = (u, estado, datos = {}) => ({ telegram_id: u.telegram_id, estado, datos: JSON.stringify(datos), ts: '' });

const porSerie = () => Object.fromEntries(sim.filas('STOCK').map(f => [f.numero_serie, f]));
const stockDe = serie => Number(porSerie()[serie].stock_actual);
const sesionDe = u => cache.sesiones.find(s => String(s.telegram_id) === String(u.telegram_id));
const datosDe = u => JSON.parse(sesionDe(u).datos || '{}');

/** Una persona que escribe y toca botones: `como(u).dice('hola')`, `.toca('stock')`, `.manda({ photo: [...] })`. Cada cosa espera a que se asiente la planilla.
 *  toca('vr_ok') aprieta el que tiene EN PANTALLA (con la marca de su carga: tests/simulador.js boton) y botones() los nombra sin ella; tocaCrudo y crudos, tal cual. */
function como(u) {
  const id = u.telegram_id;
  return {
    id,
    async dice(...textos) { for (const t of textos) await processUpdate(sim.texto(id, t)); await sim.esperarRed(); },
    async toca(...datas) { for (const d of datas) await processUpdate(sim.boton(id, d)); await sim.esperarRed(); },
    async tocaCrudo(...datas) { for (const d of datas) await processUpdate(sim.botonCrudo(id, d)); await sim.esperarRed(); },
    async manda(extra) { await processUpdate(sim.mensaje(id, extra)); await sim.esperarRed(); },
    ultimo: () => sim.ultimo(id),
    texto: () => { const m = sim.ultimo(id); return m ? m.text : ''; },
    botones: () => sim.botonesDe(sim.ultimo(id)).map(b => partir(b).cb),
    crudos: () => sim.botonesDe(sim.ultimo(id)),
    crudosConTexto: () => sim.ultimo(id).reply_markup.inline_keyboard.flat(),
    recibidos: () => sim.mensajesA(id),
  };
}
/** El boton de la pregunta del monto ("monto_junto_<id>" o "monto_suelto_<id>") que tiene en pantalla: el identificador es el de SU pregunta. */
const botonMonto = (quien, lectura) => quien.botones().find((b) => b.startsWith('monto_' + lectura + '_'));
/** El boton que tiene en pantalla cuyo texto dice eso (la opcion de una pregunta: "💵 Efectivo", "🚫 Ninguna"...). */
const elDe = (quien, que) => quien.crudosConTexto().find(b => que.test(b.text)).callback_data;
/** Los textos que recibio, todos juntos (para buscar un aviso entre varios). */
const todo = (quien) => quien.recibidos().map(m => m.text).join('\n---\n');
/** Cambia axios.get/post/put por un momento. */
async function conAxios(cambios, fn) {
  const guardado = { get: axios.get, post: axios.post, put: axios.put };
  Object.assign(axios, cambios);
  try { return await fn(); } finally { Object.assign(axios, guardado); }
}
/** Anota lo que sale por console.error / warn / log mientras corre fn. */
async function conConsola(fn) {
  const guardado = { error: console.error, warn: console.warn, log: console.log }, dicho = { error: [], warn: [], log: [] };
  for (const k of Object.keys(dicho)) console[k] = (...a) => dicho[k].push(a.join(' '));
  try { await fn(); } finally { Object.assign(console, guardado); }
  return dicho;
}

/** "🔄 Revisar venta" y la decision de ese admin (ronda 12, "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA": sin prueba, Revisar PREGUNTA con el stock de
 *  ahora): toca vver_<serie> y, si le pregunto, el boton `a` ('b' bajar, 'y' ya estaba bajado, 'c' cerrar sin tocar). Devuelve el texto de la pregunta ('' si no hubo). */
async function revisaYDecide(quien, serie, a) {
  await quien.toca(`vver_${serie}`);
  const b = quien.botones().find(x => x.startsWith(`vdec_${a}_`));
  if (!b) return '';
  const pregunta = quien.texto();
  await quien.toca(b);
  return pregunta;
}

module.exports = { sim, assert, axios, cache, processUpdate, persona, bici, acc, cuadro, mov, factura, sesion, porSerie, stockDe, sesionDe, datosDe, como, todo, botonMonto, elDe, conAxios, conConsola, revisaYDecide };
