'use strict';
// APROBAR Y RECHAZAR UN MOVIMIENTO DE STOCK (regla 18: su propio archivo; handlers.js solo dice lo que devuelve, con lib/aprobacion-avisos.js).
// Ronda 3 de la auditoria del stock (24/11/2026), regla del director: NADA SE ANUNCIA HASTA QUE GOOGLE CONFIRMO, Y LA PLANILLA ES LA MEMORIA.
//  - Antes de decidir se LEE la planilla real: la fila del movimiento (y las de los demas movimientos) y la del producto.
//  - La aprobacion va en DOS FASES guardadas en la planilla: (1) se anota el stock de antes (stock_antes, APARTE en la columna T) y el movimiento pasa a
//    "aprobando"; (2) se escribe el STOCK; (3) "aprobado" + su renglon en HISTORIAL. Quien encuentre un "aprobando" (otro admin, o el mismo despues de un
//    reinicio) relee y aplica LA REGLA: stock == antes + lo que mueve -> solo completa la marca; stock == antes -> lo aplica; otra cosa -> no toca y avisa.
//  - UN PRODUCTO CON UN MOVIMIENTO "aprobando" ESTA TOMADO (revision r3: si no, la regla comparaba numeros que otro movimiento o una venta habian cambiado):
//    no se aprueba otro movimiento de ese producto (tomadoPor tambien frena la venta y el traslado en handlers.js) hasta resolver ese.
//  - Ronda 4: el tipo se normaliza ("Entrada " es entrada) y uno que no es entrada ni salida no se aprueba; si la fase 2 no salio, el movimiento QUEDA
//    "aprobando" con su stock de antes (si Google la aplica tarde, Revisar ve que ya esta y no suma dos veces); un "aprobando" TRABADO (su producto ya no
//    esta en STOCK, o ahora es una bici con el stock sin tocar) se puede rechazar.
//  - El rechazo espera sus escrituras igual: si el movimiento no quedo "rechazado" no se avisa al operador ni se saca la fila del producto nuevo.
// Todo corre en la fila del producto (enFila) y NO manda nada a Telegram: devuelve { r, ... } y el que llama avisa DESPUES, fuera de la fila (un
// Telegram colgado no frena la venta del mismo producto).
const { cache, upsertRow, appendRow, leerFilaReal, loadSheet, escribirAparte } = require('./sheets');
const { now, tipoNormal } = require('./utils');
const { esUnidadUnica, cantidadEntera, enFila, leerProducto, escribirStock, soltarProductoNuevo } = require('./stock-movimientos');
const { esApodo, mismoProducto } = require('./serie-repetida');
const { ventasRetenidas, seriesRetenidas } = require('./venta-retenidas');

const HOJA = 'MOVIMIENTOS_PENDIENTES';
const estadoDe = m => String(m.estado || '').trim().toLowerCase();
/** La fila de un movimiento es la de SU producto (aprobar, rechazar y vender el mismo producto no corren a la vez); sin serie ni producto, la suya. */
const claveDelMovimiento = m => m.numero_serie || m.id_producto || m.id_movimiento;
/** La fila real (o null si no esta), o undefined si no se pudo leer. */
const leer = (hoja, campo, clave) => leerFilaReal(hoja, campo, clave).catch(() => undefined);
/** El tipo de un movimiento como se compara ("Entrada " escrito a mano es "entrada"). */
const tipoDe = m => tipoNormal(m.tipo);
/** Lo que mueve un movimiento (entrada o salida: los otros tipos no se aprueban): una entrada suma, una salida resta. */
const deltaDe = (tipo, cant) => (tipo === 'entrada' ? cant : -cant);
/** El stock de antes anotado en la fase 1 (un entero de 0 para arriba), o null si no esta o no se entiende. */
// Stryker disable next-line StringLiteral: equivalente: el '' solo reemplaza a un vacio (null o undefined); cualquier otro texto de relleno tampoco es un entero y da lo mismo (null)
const stockAnotado = v => (/^\d+$/.test(String(v ?? '').trim()) ? Number(v) : null);
/** De esos movimientos, el que esta "aprobando" para ese producto (salvo el de ese id), o undefined. (22/12/2026: el PRODUCTO, no el texto de la serie: lib/serie-repetida.js) */
const aprobandoEn = (movimientos, serie, salvoId) => movimientos.find(m => m.id_movimiento !== salvoId && estadoDe(m) === 'aprobando' && mismoProducto(cache.stock, claveDelMovimiento(m), serie));
/** El movimiento que tiene TOMADO a ese producto (quedo "aprobando", segun el cache), o undefined: mientras tanto no se vende ni se traslada. */
// (salvoOp, ronda 8: el id de la operacion que pregunta; lo que el arranque retiene PARA ella no la frena a ella) (sinAbiertas, ronda 11, (D) del director: una
// operacion RETOMADA tampoco se frena por lo que el arranque retiene para OTRAS operaciones abiertas -no son ventas a verificar: se retoman como ella-)
const tomadoPor = (serie, salvoId, salvoOp, sinAbiertas) => aprobandoEn(cache.movimientos, serie, salvoId) || retenidaComoOtro(serie, salvoOp, sinAbiertas);
/** Una venta a verificar de ese producto (ronda 5) frena igual que un "aprobando": se muestra como el "otro" con id VTA-<serie> (su boton es "🔄 Revisar venta"). */
// (ronda 10: un producto puede tener varias; lo frena cualquiera que no sea la de esa operacion)
function retenidaComoOtro(serie, salvoOp, sinAbiertas) {
  const frena = v => !(salvoOp && v.op === salvoOp) && !(sinAbiertas && v.abierta);
  // (primero la suya; si es la de otro nombre del mismo producto, va con ESE nombre: es con el que "Revisar venta" la encuentra)
  const con = [String(serie).trim(), ...seriesRetenidas().filter(s => mismoProducto(cache.stock, s, serie))].find(s => ventasRetenidas(s).some(frena));
  return con === undefined ? undefined : { id_movimiento: `VTA-${con}` };
}

/** LA REGLA de un movimiento "aprobando" (pura): 'completar' (el stock ya quedo), 'aplicar' (sigue como antes) o 'no-toco' (otra cosa lo cambio). */
function queHacer(antes, delta, actual) {
  if (antes === null) return 'no-toco';
  if (actual === antes + delta) return 'completar';
  return actual === antes ? 'aplicar' : 'no-toco';
}

/** Escribe esos cambios en la fila del movimiento (A..S) y ESPERA a Google: 'ok' (salio, o llego igual aunque se perdio la respuesta), 'no' (no llego: el
 *  cache vuelve a lo que dice la planilla) o 'dudoso' (no salio y ni se pudo leer para comprobar). Lo que decide si llego es el estado. */
async function marcar(mov, cambios) {
  const previo = Object.fromEntries(Object.keys(cambios).map(k => [k, mov[k]]));
  if (await upsertRow(HOJA, { id_movimiento: mov.id_movimiento, ...cambios }, 'id_movimiento', { esperar: true })) return 'ok';
  const real = await leer(HOJA, 'id_movimiento', mov.id_movimiento);
  if (real === undefined) return 'dudoso';
  if (real && String(real.estado) === String(cambios.estado)) return 'ok';
  Object.assign(mov, real || previo);
  return 'no';
}

/** Cierra un movimiento cuyo stock YA quedo: "aprobado" y, recien con eso confirmado, su renglon en HISTORIAL (si la marca falla, quien lo revise lo cierra
 *  sin sumar de nuevo y sin un renglon repetido). */
async function completar(mov, serie, final, quien, fecha) {
  if (await marcar(mov, { estado: 'aprobado', telegram_id_aprobador: quien.id, nombre_aprobador: quien.nombre, fecha_aprobacion: fecha, motivo_rechazo: '', notas_aprobador: '' }) !== 'ok') return { r: 'sin-cerrar', mov, serie, final };
  const historial = await appendRow('HISTORIAL', { id_movimiento: mov.id_movimiento, tipo: mov.tipo, estado: 'aprobado', id_producto: mov.id_producto || mov.numero_serie, cantidad: mov.cantidad, referencia_doc: mov.referencia_doc, telegram_id_operador: mov.telegram_id_operador, nombre_operador: mov.nombre_operador, telegram_id_aprobador: quien.id, nombre_aprobador: quien.nombre, fecha_creacion: mov.fecha_creacion, fecha_aprobacion: fecha, motivo_rechazo: '', notas_aprobador: '' }, { esperar: true });
  return { r: 'aprobado', mov, serie, final, historial };
}

/** La fila real del movimiento, ya puesta en el cache, y el otro movimiento "aprobando" de su producto segun la PLANILLA recien leida (manda sobre el cache,
 *  que puede estar viejo), si hay. { mov, otro } o { r } si no se puede seguir (no esta, o no se pudo leer la planilla). */
async function movimientoReal(movId) {
  const mov = cache.movimientos.find(m => m.id_movimiento === movId);
  if (!mov) return { r: 'no-encontrado' };
  const todos = await loadSheet(HOJA).catch(() => undefined);
  if (todos === undefined) return { r: 'sin-leer' };
  const real = todos.find(m => String(m.id_movimiento).trim() === movId);
  if (!real) return { r: 'no-encontrado' };
  Object.assign(mov, real);   // (la planilla manda)
  return { mov, otro: aprobandoEn(todos, claveDelMovimiento(mov), movId) || retenidaComoOtro(claveDelMovimiento(mov)) };
}

async function aprobarEnFila(movId, quien) {
  const { mov, otro, r } = await movimientoReal(movId);
  if (r) return { r, movId };
  const estado = estadoDe(mov);
  if (estado !== 'pendiente' && estado !== 'aprobando') return { r: 'ya-procesado', mov };
  // Por numero_serie (STOCK no tiene columna id_producto). Si no esta, NO se aprueba.
  const serie = mov.numero_serie || mov.id_producto;
  if (otro) {   // (resolver primero ese: la regla compara numeros)
    // (22/12/2026: si su producto ya no se encuentra -le corrigieron la fila- esto no se va a poder aprobar nunca, y el otro puede estar igual: cada uno mandaba al otro y no habia salida)
    if ((await leerProducto(serie)).p === null) return { r: 'sin-producto', mov, serie, estado };
    return { r: 'tomado', mov, serie, otro: otro.id_movimiento };
  }
  // Una fila escrita a mano puede traer cualquier cosa: el tipo tiene que ser entrada o salida (con "Entrada" se aprobaba sin mover nada) y la cantidad un entero
  // mayor a 0 ("-3", "tres" o "2.7" no se aprueban ni se redondean)
  const tipo = tipoDe(mov);
  if (tipo !== 'entrada' && tipo !== 'salida') return { r: 'tipo-malo', mov, tipo: String(mov.tipo), estado };
  const cant = cantidadEntera(mov.cantidad);
  if (cant === null) return { r: 'cantidad-mala', mov };
  const l = await leerProducto(serie);   // (la fila de la PLANILLA, puesta en el cache: el cache no decide el numero)
  if (l.falla) return { r: l.falla === 'repetida' ? 'repetida' : 'sin-leer', movId, ...(l.rota && { rota: l.rota }) };   // (rota: la nota a otra operacion fallo por su fila de SESIONES ilegible: se dice)
  const prod = l.p;
  if (!prod) return { r: 'sin-producto', mov, serie, estado };
  const actual = parseInt(prod.stock_actual) || 0;
  const delta = deltaDe(tipo, cant);
  let antes = actual;
  if (estado === 'aprobando') {
    antes = stockAnotado(mov.stock_antes);
    const decision = queHacer(antes, delta, actual);
    if (decision === 'completar') return completar(mov, serie, actual, quien, now());
    if (decision === 'no-toco') return { r: 'no-toco', mov, serie, antes, nuevo: antes === null ? null : antes + delta, actual };
  }
  const nuevo = antes + delta;
  // Una salida de mas no se recorta a 0 en silencio: se avisa y no se aprueba
  if (nuevo < 0) return { r: 'salida-de-mas', mov, serie, cant, antes };
  // Una bici o un cuadro es UNA unidad con su serie: una entrada no le suma "otra"
  if (tipo === 'entrada' && esUnidadUnica(prod) && nuevo > 1) return { r: 'unidad-unica', mov, serie, nuevo, estado };
  const fecha = now();
  if (estado === 'pendiente') {
    // FASE 1: primero el stock de antes (T, aparte: si la pestana no tiene esa columna no se rompe nada mas) y recien despues "aprobando"
    const t = await escribirAparte(HOJA, 'id_movimiento', movId, 'stock_antes', String(antes));
    if (t === 'sin-columna') return { r: 'sin-columna-t', mov, serie };
    if (t === 'no') return { r: 'no-empezo', mov, serie, antes };
    const m1 = await marcar(mov, { estado: 'aprobando', telegram_id_aprobador: quien.id, nombre_aprobador: quien.nombre, fecha_aprobacion: fecha });
    if (m1 === 'no') return { r: 'no-empezo', mov, serie, antes };
    if (m1 === 'dudoso') return { r: 'dudoso-marca', mov, serie, antes };
  }
  // FASE 2: el stock (con stock > 0, un "vendido" vuelve a "disponible"; sin estado, "String(undefined)" tampoco es "vendido")
  const nuevoEstado = nuevo === 0 ? 'vendido' : (String(prod.estado_unidad).toLowerCase() === 'vendido' ? 'disponible' : prod.estado_unidad || 'disponible');
  const escrito = await escribirStock(prod, nuevo, nuevoEstado, fecha);
  // (la planilla no lo tenia al releer) -> QUEDA "aprobando" con su stock de antes: si Google la aplica tarde, Revisar ve stock == antes + lo que mueve y solo
  // cierra; si nunca llego, lo aplica. Volver a "pendiente" dejaba aprobarlo de cero sobre un stock ya sumado (POSIBLE 6 del revisor r4)
  if (escrito === 'no') return { r: 'stock-no', mov, serie, antes };
  if (escrito === 'dudoso') return { r: 'dudoso', mov, serie, antes, nuevo };
  return completar(mov, serie, nuevo, quien, fecha);   // FASE 3
}

/** Por que un movimiento "aprobando" ya no se puede terminar con Revisar: 'sin-producto' (su producto ya no esta en STOCK), 'fila-cambiada' (era de una serie repetida y no
 *  se lo encuentra: a su fila le pudieron corregir la serie u otro dato, y su stock pudo haber cambiado: lib/serie-repetida.js) o 'cambio-tipo' (ahora es una bici o un
 *  cuadro y su stock sigue como antes: Revisar diria "unidad-unica" para siempre); null si Revisar lo puede resolver; undefined si no se pudo leer STOCK. */
async function trabaDe(mov) {
  const t = await trabaLeida(mov);
  return t.falla ? undefined : t.traba;
}
/** Lo mismo diciendo por que no se pudo leer: { traba } (lo de trabaDe, salvo undefined) o { falla, rota } (leerProducto: rota = la nota a otra operacion fallo por su fila ilegible). */
async function trabaLeida(mov) {
  const serie = mov.numero_serie || mov.id_producto;
  const l = await leerProducto(serie);
  if (l.falla) return l;
  const prod = l.p;
  if (!prod) return { traba: esApodo(serie) ? 'fila-cambiada' : 'sin-producto' };
  const antes = stockAnotado(mov.stock_antes);
  return { traba: tipoDe(mov) === 'entrada' && esUnidadUnica(prod) && (parseInt(prod.stock_actual) || 0) === antes && antes + cantidadEntera(mov.cantidad) > 1 ? 'cambio-tipo' : null };
}

async function rechazarEnFila(movId, quien, motivo) {
  const { mov, r } = await movimientoReal(movId);
  if (r) return { r, movId };
  const estado = estadoDe(mov);
  let traba = null;
  if (estado === 'aprobando') {   // (el stock pudo haber cambiado ya: se revisa, no se rechaza; salvo que este trabado)
    const t = await trabaLeida(mov);
    if (t.falla) return { r: t.falla === 'repetida' ? 'repetida' : 'sin-leer', movId, ...(t.rota && { rota: t.rota }) };
    traba = t.traba;
    if (!traba) return { r: 'a-medio', mov };
  } else if (estado !== 'pendiente') return { r: 'ya-procesado', mov };
  const fecha = now();
  const m = await marcar(mov, { estado: 'rechazado', telegram_id_aprobador: quien.id, nombre_aprobador: quien.nombre, fecha_aprobacion: fecha, motivo_rechazo: motivo, notas_aprobador: '' });
  if (m !== 'ok') return { r: m === 'no' ? 'rechazo-no' : 'rechazo-dudoso', mov };
  const historial = await appendRow('HISTORIAL', { id_movimiento: movId, tipo: mov.tipo || '', estado: 'rechazado', id_producto: mov.id_producto || '', cantidad: mov.cantidad || '', referencia_doc: mov.referencia_doc || '', telegram_id_operador: mov.telegram_id_operador || '', nombre_operador: mov.nombre_operador || '', telegram_id_aprobador: quien.id, nombre_aprobador: quien.nombre, fecha_creacion: mov.fecha_creacion || '', fecha_aprobacion: fecha, motivo_rechazo: motivo, notas_aprobador: '' }, { esperar: true });
  const sacado = !traba && tipoDe(mov) === 'entrada' ? await soltarProductoNuevo(mov) : null;   // (uno trabado no tiene fila nueva que sacar)
  return { r: 'rechazado', mov, historial, sacado, traba };
}

/** Aprueba (o retoma, si quedo "aprobando") ese movimiento en la fila de su producto. quien: { id, nombre }. Devuelve { r, ... } (ver lib/aprobacion-avisos.js). */
const aprobarMovimiento = (mov, quien) => enFila(claveDelMovimiento(mov), () => aprobarEnFila(mov.id_movimiento, quien));
/** Espera a que termine lo que este corriendo con el producto de ese movimiento (una aprobacion en curso ya marco "aprobando": no es "a medio aprobar" todavia). */
const esperarSuFila = mov => enFila(claveDelMovimiento(mov), () => {});
/** Rechaza ese movimiento (si sigue pendiente en la planilla, o si quedo "aprobando" TRABADO) en la fila de su producto. */
const rechazarMovimiento = (mov, quien, motivo) => enFila(claveDelMovimiento(mov), () => rechazarEnFila(mov.id_movimiento, quien, motivo));
/** Si ese "aprobando" esta trabado (ver trabaDe), en la fila de su producto: el boton Rechazar le pide el motivo solo a uno trabado. */
const trabaDelMovimiento = mov => enFila(claveDelMovimiento(mov), () => trabaDe(mov));

module.exports = { estadoDe, tipoDe, claveDelMovimiento, deltaDe, stockAnotado, queHacer, tomadoPor, marcar, aprobarMovimiento, esperarSuFila, rechazarMovimiento, trabaDelMovimiento };
