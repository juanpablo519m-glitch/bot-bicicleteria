'use strict';
// LA OPERACION ANOTADA (ronda 7 de la auditoria del stock, 24/11/2026, decision del director; sondas R6-1..R6-7 del revisor r6). UN SOLO MECANISMO para toda
// confirmacion que escribe (ventas, altas, movimientos, productos nuevos, facturas, traslados, rechazos, usuarios, compras, fotos). Regla 18: su propio archivo;
// handlers.js la usa en cada boton que escribe (tests/operacion-estatica.test.js frena el que escriba sin pasar por aca).
//  - SE TOMA antes del primer await (tomarOperacion es sincrona): en ese instante queda "en curso" en el cache y un segundo toque recibe "⏳ Ya lo estoy haciendo".
//  - (R1) SE ANOTA EN LA PLANILLA antes de la primera escritura: en la sesion del usuario, datos.op = { id, que, clave, sus ids (op.ts: la hora -su marca en STOCK-,
//    op.movId, op.factura...), el boton que la retoma, la fase y lo que ya hizo }. Si anotarla falla, no se escribe nada y se le dice. El progreso
//    que importa (la venta intento bajar el stock / ya lo bajo) se anota tambien, esperando a Google. Se BORRA solo cuando termino.
//  - (R2) NADIE LA PISA: lib/sesiones.js no deja escribir la sesion de una operacion abierta salvo a ella; lib/operacion-puerta.js decide que se contesta.
//  - (R3) Si el bot se cae en el medio, queda anotada: al arrancar (lib/arranque.js) o al primer toque de el se retoma con su boton (op.boton) y LA MISMA
//    operacion (op.reintento, con sus ids): cada paso mira primero en la planilla, POR SU ID, si ya esta, y completa solo lo que falta.
//  - Resultado de cada operacion: termino (se borra), 'reintentar' (puede haber quedado algo escrito: sigue abierta) o 'nada' (comprobado: no se escribio nada;
//    la confirmacion queda como estaba, sin operacion).
const { cache } = require('./sheets');
const { filaDeSesion, datosDeSesion, guardarSesion, cambiarOperacion } = require('./sesiones');
const { causaFilaRota } = require('./sesion-ilegible');
const crypto = require('crypto');
const { now } = require('./utils');
const { queEs } = require('./operacion-que');
const { firmar } = require('./dueno');
const { tieneSuMarca, conId } = require('./marca');
const { soltarDeOperacion } = require('./venta-retenidas');

const _enCurso = new Map();   // uid -> { que, hecho }: la que se esta haciendo ahora, en este proceso
const _fines = new Map();     // uid -> { que, clave, conProblema, ms, hora }: la ultima que termino (un Confirmar viejo dice que ya esta; "¿es OTRA?")
const REPETIDA_MS = 30 * 60 * 1000;
const EXPIRADA = '⚠️ Esta confirmación ya fue procesada o expiró.';
/** El nombre de ese usuario en USUARIOS ('' si no esta). */
const nombreDe = uid => (cache.usuarios.find(u => String(u.telegram_id) === uid) || {}).nombre || '';

/** La operacion que ese usuario tiene en curso en este proceso ({ que }), o null. */
const enCurso = uid => _enCurso.get(String(uid)) || null;
/** La ultima operacion que termino de ese usuario, o null. */
const finDe = uid => _fines.get(String(uid)) || null;
/** Si esa clave es la de una operacion suya que termino hace menos de 30 min DESPUES DE UN PROBLEMA (necesito otro intento: el pudo no ver el ✅ y cargarla de nuevo). */
function repetida(uid, clave) {
  const f = finDe(uid);
  return f && clave && f.clave === clave && f.conProblema && Date.now() - f.ms < REPETIDA_MS ? f : null;
}
/** Lo que se contesta a un Confirmar de `estado` que ya no esta abierto: si la ultima suya que termino era de esa confirmacion, que ya esta; si no, `defecto`. */
function textoExpirada(uid, estado, defecto = EXPIRADA) {
  const f = finDe(uid);
  return f && f.estado === estado ? `ℹ️ Eso ya está hecho: ${f.que} terminó a las ${f.hora.slice(11)}. No lo hago de nuevo.` : defecto;
}

/** Escribe la sesion de esa operacion (con op, o sin ella si op es null), ESPERANDO a Google: true si quedo. */
// (ronda 8: cada escritura la firma este proceso -su dueno y su latido: lib/dueno.js-)
const escribir = (uid, estado, datos, op) => guardarSesion(uid, estado, op ? { ...datos, op: firmar(op) } : datos, { esperar: true, deLaOperacion: true });

/** La deja "en curso" para ese usuario (`que`: lo que se le dice si toca algo mientras tanto). SINCRONICO. Devuelve con que soltarla, o null si ya habia una.
 *  (ronda 12, punto 2 del director: "TODO lo que toca una operacion pasa por la fila y relee su estado ADENTRO") La usa tambien "Revisar venta" mientras un
 *  admin decide la venta de la operacion de OTRO (lib/venta-operacion.js): su retomada recibe "⏳ Ya lo estoy haciendo" y no la pisa, y al reves. */
function reservar(uid, que) {
  const k = String(uid);
  if (_enCurso.has(k)) return null;
  let terminar;
  _enCurso.set(k, { que, hecho: new Promise(r => { terminar = r; }) });
  return () => { _enCurso.delete(k); terminar(); };
}

/** Toma la confirmacion `estado` de ese usuario, SINCRONICO. cb/texto: el boton o el mensaje que la confirmo (con eso se retoma). { r: 'ok', ... } (el manejador),
 *  { r: 'en-curso', que } (otra suya se esta haciendo) o { r: 'expirada' } (esa confirmacion ya no esta abierta). */
function tomarOperacion(userId, estado, cb = '', texto = '') {
  const uid = String(userId);
  if (_enCurso.has(uid)) return { r: 'en-curso', que: _enCurso.get(uid).que };
  const fila = filaDeSesion(uid);
  if (!fila || fila.estado !== estado) return { r: 'expirada' };
  const { op: previa, ...datos } = datosDeSesion(fila);
  const { que, clave } = queEs(estado, datos, cb);
  // (sus ids van sueltos en op -op.ts, op.movId, op.factura, op.serie, op.trf-, como desde la ronda 5; el reintento conserva todo lo de la anterior)
  // (ronda 8, EL NOMBRE PROPIO: su id es al azar -no la hora-; es su marca en STOCK, VENTAS y COMPRAS)
  // (ronda 11: quien, su nombre de ahora -si un dia ya no esta en USUARIOS, su renglon se cierra con el mismo nombre: lib/atencion.js usuarioDelSistema-)
  const op = { id: `OP-${crypto.randomBytes(6).toString('hex')}`, estado, boton: cb, texto, que, clave, intentos: 0, desde: now(), quien: nombreDe(uid), ...previa, fase: 'en-curso' };
  op.intentos += 1;
  const original = fila.datos;
  fila.datos = JSON.stringify({ ...datos, op });   // (EN EL ACTO, en el cache: el que mire ya la ve)
  const soltarla = reservar(uid, op.que);
  /** La operacion como esta AHORA en el cache (otro pudo anotarle que su stock ya bajo: marcasDeOperaciones). */
  const info = () => datosDeSesion(filaDeSesion(uid)).op || op;
  const h = {
    r: 'ok', datos, reintento: Boolean(previa), idOp: op.id, que: op.que, fase: 'en-curso',
    /** El id `nombre` de esta operacion (fijado antes de anotarla). */
    id: nombre => op[nombre],
    info,
    /** Arma los ids que falten (la hora siempre; el reintento conserva los suyos). spec: { nombre: crear(datos) } (puede ser async). */
    async fijarIds(spec) {
      for (const [k, crear] of Object.entries({ ts: now, ...spec })) if (op[k] === undefined) op[k] = await crear(datos);
    },
    /** La anota en la planilla (R1): true si Google confirmo. */
    // (ronda 10: si Google no la confirma, el cache vuelve a lo que dice la planilla -sin ella, o el reintento como estaba-: lo que no se confirmo no esta hecho)
    anotar: async () => { const ok = await escribir(uid, estado, datos, op); if (!ok) fila.datos = original; return ok; },
    /** Le anota algo que ya hizo o va a hacer (esperando a Google): true si quedo. */
    progreso: cambios => escribir(uid, estado, datos, { ...info(), ...cambios }),
    /** Puede haber quedado algo escrito y no se pudo confirmar: sigue ABIERTA (se retoma con su boton, con sus ids). La respuesta de un admin a "dos candidatos"
     *  (op.decisiones, lib/operacion-ambigua.js) valia para este intento: se borra. */
    reintentar(cambios = {}) { h.fase = 'reintentar'; return escribir(uid, estado, datos, { ...info(), decisiones: undefined, ...cambios, fase: 'reintentar' }); },
    /** Comprobado: no se escribio nada. Se cierra y la sesion queda en `estadoNuevo` con `datosNuevos` (por defecto, la confirmacion como estaba). */
    nada(estadoNuevo = estado, datosNuevos = datos) { h.fase = 'nada'; h.despues = [estadoNuevo, datosNuevos]; },
    /** Termino: se borra (la sesion queda cerrada) y se recuerda (un Confirmar viejo, "¿es OTRA?"). */
    /** (ronda 10, revisor r9 R1) true si Google lo confirmo; si no, sigue ABIERTA (en el cache tambien: lib/sesiones.js) y se retoma (sin repetir nada). */
    async cerrar() {
      h.fase = 'cerrada';
      if (!(await escribir(uid, '', {}, null))) return false;
      _fines.set(uid, { estado, que: op.que, clave: op.clave, conProblema: Boolean(previa), ms: Date.now(), hora: now() });
      soltarDeOperacion(op.id);   // (ronda 9: TODA salida suelta lo que el arranque le retenia -lib/venta-retenidas.js-; una venta a verificar no)
      return true;
    },
    /** Despues de 'nada': la sesion vuelve a lo que corresponde, sin operacion (si queda abierta -un reintento, o Google no lo confirmo-, lo retenido sigue). */
    async volver() {
      if (await escribir(uid, ...h.despues, null) && !h.despues[1].op) soltarDeOperacion(op.id);
    },
    soltar: soltarla,
  };
  return h;
}

/** Corre `trabajo(op)` con la confirmacion tomada, anotada y con sus ids, y la cierra o la deja abierta segun termine. avisar(texto, botones) dice lo que haga
 *  falta. opciones: { expirada (el texto si ya no esta abierta), ids (los que se arman antes de anotarla), cb / texto (con que se retoma), anotar (false: no se
 *  anota en la planilla -la foto: repetirla es lo mismo-), repetidaBotones (los botones de "¿es OTRA?") }. */
async function conOperacion(userId, estado, avisar, trabajo, { expirada = EXPIRADA, ids = {}, cb = '', texto = '', anotar = true } = {}) {
  const uid = String(userId);
  const yaHecha = repetida(uid, preguntaRepetida(uid, estado, cb));
  if (yaHecha) return preguntarOtra(uid, estado, avisar, yaHecha, cb, texto);
  const op = tomarOperacion(uid, estado, cb, texto);
  if (op.r === 'en-curso') return avisar(`⏳ Ya lo estoy haciendo: ${op.que}. Esperá la respuesta (no hace falta tocar de nuevo).`);
  if (op.r === 'expirada') return avisar(textoExpirada(uid, estado, expirada));
  let r;
  try {
    await op.fijarIds(ids);
    if (anotar && !(await op.anotar())) {
      op.nada(estado, op.reintento ? { ...op.datos, op: { ...op.info(), fase: 'reintentar' } } : op.datos);   // (un reintento sigue abierto como estaba)
      r = await avisar('❌ No pude anotar la operación en la planilla (Google no contestó): no hice nada. Tocá Confirmar de nuevo en un rato.');
    } else {
      r = await trabajo(op);
      if (op.fase === 'en-curso' && !(await op.cerrar())) await avisar(`⚠️ Google no confirmó que cerré ${op.que} en la planilla: la dejo abierta y la termino sola (en tu próximo toque o si me reinicio), sin repetir nada. No la cargues de nuevo.`);
    }
  } catch (e) {
    if (op.fase === 'en-curso') await (anotar ? op.reintentar() : op.cerrar());   // (se corto en el medio: pudo quedar algo escrito)
    throw e;
  } finally {
    if (op.fase === 'nada') await op.volver();
    op.soltar();
  }
  return r;
}

/** La clave de la confirmacion abierta de ese usuario si corresponde preguntar si es OTRA ('' si no: no esta abierta, ya es un reintento, o ya dijo que si). */
function preguntaRepetida(uid, estado, cb) {
  const fila = filaDeSesion(uid);
  // Stryker disable next-line StringLiteral: equivalente: esa clave solo se compara con la de la última operación que terminó (f.clave === clave), que nunca es un texto de relleno: vacía o con otro texto, el resultado es el mismo (no es repetida)
  if (!fila || fila.estado !== estado || _enCurso.has(uid)) return '';
  const d = datosDeSesion(fila);
  // Stryker disable next-line StringLiteral: equivalente: esa clave solo se compara con la de la última operación que terminó (f.clave === clave), que nunca es un texto de relleno: vacía o con otro texto, el resultado es el mismo (no es repetida)
  return d.op || d.esOtra ? '' : queEs(estado, d, cb).clave;
}
/** "¿Es OTRA?": la confirmacion queda como estaba, con lo que la retoma si dice que si (lib/operacion-puerta.js, boton op_otra). */
async function preguntarOtra(uid, estado, avisar, f, cb, texto) {
  await guardarSesion(uid, estado, { ...datosDeSesion(filaDeSesion(uid)), repetida: { boton: cb, texto } });
  return avisar(`⚠️ Esto es igual a ${f.que}, que terminé a las ${f.hora.slice(11)} (había quedado sin terminar y la terminé después). ¿Es OTRA? Si es la misma, no hace falta cargarla de nuevo.`,
    [[{ text: '✅ Sí, es otra', callback_data: 'op_otra' }], [{ text: '❌ No, era esa', callback_data: 'main_menu' }]]);
}

/** Las operaciones ABIERTAS que intentaron bajar el stock de ese producto y no saben si quedo: lo que la fila REAL dice de cada una se le anota ANTES de que otra
 *  escritura la pise (ronda 7; punto 5 del revisor r6: si no, otra venta del mismo producto borraba la marca y el reintento descontaba otra vez):
 *  - tiene SU marca (lib/marca.js: su id; sin id, su hora): ese stock YA bajo (Google aplico tarde lo que "no salio") -> stockHecho;
 *  - (ronda 8, sonda S1) SIN su marca: desde ahora su hora no prueba nada (la puede escribir otra en el mismo segundo) -> stock.pisada (ronda 10: tambien con
 *    la columna. Ronda 11, (A) del director: "pisada" YA NO es prueba de que no bajo -Google pudo aplicarla despues-; la retomada solo baja si la fila tiene el
 *    id de OTRA operacion, lib/venta-operacion.js);
 *  - DOS con la misma marca (sin id, el ultimo recurso da dos candidatos): ninguna se da por hecha -> ambigua (ronda 12: al retomarse pasa A VERIFICAR y la decide
 *    un admin con "🔄 Revisar venta", con el stock a la vista: lib/venta-operacion.js).
 *  p: la fila real (lib/stock-movimientos.js productoReal). propia: el id de la operacion que la lee (a ella no se le anota "pisada": va a escribir su marca).
 *  true si todo lo que habia que anotar quedo; false si Google no confirmo una nota (el que leyo NO escribe: productoReal devuelve "sin leer"); o, si la nota no se pudo
 *  porque la fila de SESIONES de esa operacion esta ilegible (lib/sesiones.js), el texto de por que (para decirlo: lib/sesion-ilegible.js causaFilaRota). */
async function marcasDeOperaciones(p, propia) {
  const serie = String(p.numero_serie).trim().toLowerCase();
  // (una venta a verificar -dudosa- no: la resuelve un admin con "Revisar venta"; una ambigua tampoco: espera a un admin; una verificada ya la resolvio un admin)
  const abiertas = cache.sesiones.filter(s => s.estado).map(fila => ({ uid: fila.telegram_id, op: datosDeSesion(fila).op }))
    .filter(({ op }) => op && op.stock && !op.stockHecho && !op.dudosa && !op.ambigua && !op.verificada && String(op.stock.serie).trim().toLowerCase() === serie);
  const conMarca = abiertas.filter(({ op }) => tieneSuMarca(p, op));
  for (const x of abiertas) {
    const { p: prod, antes, queda } = x.op.stock;
    // (ronda 10: "pisada" tambien con la columna -una fila con el id de otra-: desde ahi su hora no la reconoce -lib/marca.js-)
    const cambio = conMarca.length > 1 && conMarca.includes(x) ? op => ({ ...op, ambigua: 'STOCK' }) : conMarca[0] === x ? op => ({ ...op, stockHecho: { p: prod, antes, queda, ...(conId(p) ? { por: 'id' } : {}) } })
      : !x.op.stock.pisada && x.op.id !== propia ? op => ({ ...op, stock: { ...op.stock, pisada: true } }) : null;
    // (sobre la sesion de AHORA: punto 4 del revisor r9) (ronda 11, (E) del director, sonda W1 del revisor r10: una nota que Google no confirmo FRENA al que iba a
    // escribir -si no, pisaba la marca y la operacion no se enteraba-. Tambien si justo termino: frenar de mas es probar de nuevo; de menos, bajar dos veces)
    if (cambio && !(await cambiarOperacion(x.uid, x.op.id, cambio))) return causaFilaRota(x.uid, 'otro usuario') || false;
  }
  return true;
}

/** Espera a que terminen las operaciones en curso (el apagado: un deploy no corta una venta por la mitad), hasta `ms`. true si terminaron todas a tiempo. */
async function esperarEnCurso(ms) {
  let reloj;
  const tope = new Promise(r => { reloj = setTimeout(() => r(false), ms); });
  const r = await Promise.race([Promise.all([..._enCurso.values()].map(x => x.hecho)).then(() => true), tope]);
  clearTimeout(reloj);
  return r;
}

/** Un reinicio del bot (las pruebas): se olvida lo que termino cada uno (vivia en la memoria). */
const olvidarFines = () => { _fines.clear(); };

module.exports = { tomarOperacion, conOperacion, reservar, enCurso, finDe, textoExpirada, marcasDeOperaciones, esperarEnCurso, olvidarFines, EXPIRADA };
