'use strict';
// TODO LO QUE MUEVE EL STOCK DE UN PRODUCTO, en un solo archivo (regla 18: un tema por archivo; handlers.js solo enchufa). Salio de la auditoria del stock del 24/11/2026:
//  - UNA SOLA FILA POR PRODUCTO (enFila): aprobar, rechazar (lib/aprobacion.js), vender (con factura, rapida y la del menu) y trasladar corren de a una por numero de serie;
//    nada escribe el stock de un producto mientras otra operacion de ese producto esta en curso (leer-sumar-escribir de dos a la vez se pisaba). Adentro de la fila NO se
//    habla con Telegram (ronda 3, 24/11/2026): un aviso colgado frenaba la venta del mismo producto; se decide adentro y se avisa afuera.
//  - Las escrituras se ESPERAN (upsertRow con { esperar: true }): si Google falla se sabe, y el que habla le dice al admin lo que paso; nunca "quedo en N" sin haberlo escrito.
//  - Si una escritura falla se mira la planilla de verdad (puede haber llegado igual) y, si no llego, se DESHACE restando lo que se habia sumado (nunca se pone "el valor viejo":
//    si algo mas cambio el stock en el medio, no se pisa).
//  - LA PLANILLA ES LA MEMORIA (ronda 4): vender, trasladar y aprobar leen la fila REAL de STOCK dentro de la fila del producto (productoReal); el cache no decide
//    ningun numero que se escribe (un stock corregido a mano no se pisa; una escritura que no llego no deja el cache bajado para la siguiente).
//  - UNA VENTA "A VERIFICAR" RETIENE SU PRODUCTO (ronda 5): si no se pudo confirmar si su stock bajo, el producto queda TOMADO (como con un "aprobando") hasta
//    que un admin la resuelva (lib/venta-operacion.js): ni otra venta, ni traslado, ni aprobacion.
//  - LAS MARCAS DE LAS OPERACIONES ABIERTAS (ronda 7): quien lee la fila real de un producto para escribirla le avisa ANTES a la operacion abierta cuya marca esta
//    ahi (lib/operacion.js marcasDeOperaciones): su stock ya bajo, aunque otra escritura pise despues la marca.
const { cache, upsertRow, vaciarFila, leerFilaReal, loadSheet } = require('./sheets');
const { tipoNormal } = require('./utils');
const { altaUnica, esEsteMovimiento } = require('./alta-unica');
const { marcasDeOperaciones } = require('./operacion');
const { retenerVenta, ventaRetenida, soltarVenta, olvidarRetenidas } = require('./venta-retenidas');

// Se puede vender / mostrar como opcion: con stock y sin marcar vendido o inactivo
const disponible = p => (Number(p.stock_actual) || 0) > 0 && !['vendido', 'inactivo'].includes(String(p.estado_unidad).toLowerCase());
const mismaSerie = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
// Una bici (o un cuadro) es UNA unidad con su numero de serie: siempre fila nueva, nunca "3 unidades" en una fila (regla del negocio).
const esUnidadUnica = p => ['bicicleta', 'cuadro'].includes(tipoNormal(p.tipo));
// La cantidad de un movimiento: solo un ENTERO mayor a 0 ("3"). "-3", "tres", "2.7", "0" y vacio dan null (antes parseInt los leia a medias: "2.7" era 2, "-3" restaba).
const cantidadEntera = v => (/^\d+$/.test(String(v).trim()) && Number(v) > 0 ? Number(v) : null);

// ── UNA SOLA FILA POR PRODUCTO ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const _filas = new Map();
/** Corre `trabajo` cuando terminaron los anteriores del mismo producto (la clave es su numero de serie). Devuelve lo que devuelve `trabajo`. */
function enFila(clave, trabajo) {
  const k = String(clave).trim().toLowerCase();
  const corrida = (_filas.get(k) || Promise.resolve()).then(trabajo);
  const cola = corrida.catch(() => {});
  _filas.set(k, cola);
  cola.then(() => { if (_filas.get(k) === cola) _filas.delete(k); });
  return corrida;
}
// ── LA FILA REAL DEL PRODUCTO ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Lee STOCK de la planilla y devuelve la fila de esa serie YA PUESTA en el cache (el objeto del cache, con lo que dice la planilla; si el cache no la tenia, se
 *  agrega), null si la planilla no la tiene, o undefined si no se pudo leer. Va dentro de enFila del producto. propia: el id de la operacion que la lee (si es una).
 *  Antes de devolverla, a cada operacion abierta de ese producto se le anota lo que la fila dice de ella (lib/operacion.js marcasDeOperaciones); si Google no
 *  confirmo esa nota, undefined (como sin leer: el que la pidio no escribe). */
async function productoReal(serie, propia) {
  const l = await leerProducto(serie, propia);
  return l.falla ? undefined : l.p;
}
/** Lo mismo, diciendo POR QUE no se puede seguir (ronda 12, punto 5 del revisor r12: "No pude leer STOCK" cuando lo que fallo fue la nota): { p } (p: la fila,
 *  o null si la planilla no la tiene) o { falla: 'sin-leer' (no se pudo leer STOCK) | 'sin-nota' (se leyo, pero Google no confirmo lo que habia que anotarle a
 *  otra operacion abierta de ese producto: el que la pidio no escribe) }. */
async function leerProducto(serie, propia) {
  if (!String(serie || '').trim()) return { p: null };   // (sin serie no hay producto: no se toma una fila con la serie vacia)
  const filas = await loadSheet('STOCK').catch(() => undefined);
  if (!filas) return { falla: 'sin-leer' };
  const real = filas.find(f => mismaSerie(f.numero_serie, serie));
  if (!real) return { p: null };
  const notas = await marcasDeOperaciones(real, propia);
  if (notas !== true) return { falla: 'sin-nota', ...(notas && { rota: notas }) };   // (ronda 11, (E): una nota que Google no confirmo frena al que iba a escribir)
  const p = cache.stock.find(s => mismaSerie(s.numero_serie, serie));
  if (!p) { cache.stock.push(real); return { p: real }; }
  // (ronda 10, punto 6 del revisor r9: un campo que la planilla ya no tiene -la columna id_operacion que se saco- no se queda en el cache con su valor viejo)
  for (const k of Object.keys(p)) if (!(k in real)) delete p[k];
  return { p: Object.assign(p, real) };
}

// ── ESCRIBIR EL STOCK Y SABER SI SALIO ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** Escribe el stock nuevo de `prod` y ESPERA a Google. 'ok' (salio, o llego igual aunque se perdio la respuesta), 'no' (no salio: el cache vuelve a lo de antes, RESTANDO lo que se
 *  habia sumado) o 'dudoso' (no salio y ni se pudo leer la planilla para comprobar). Va siempre dentro de enFila del producto. marca: la hora (la aprobacion) o
 *  { ultima_actualizacion, id_operacion } (la marca de una operacion, lib/marca.js: el id solo si se sabe; lib/sheets.js lo escribe si la pestana tiene la columna). */
async function escribirStock(prod, nuevoStock, nuevoEstado, marca) {
  const delta = nuevoStock - (parseInt(prod.stock_actual) || 0);
  const antes = { estado_unidad: prod.estado_unidad, ultima_actualizacion: prod.ultima_actualizacion };
  const salio = await upsertRow('STOCK', { numero_serie: prod.numero_serie, stock_actual: String(nuevoStock), estado_unidad: nuevoEstado, ...deMarca(marca) }, 'numero_serie', { esperar: true });
  if (salio) return 'ok';
  const real = await leerFilaReal('STOCK', 'numero_serie', prod.numero_serie).catch(() => undefined);   // (no salio: pudo haber llegado igual)
  if (real === undefined) return 'dudoso';
  if (real && Number(real.stock_actual) === nuevoStock) return 'ok';
  Object.assign(prod, antes, { stock_actual: String(Number(prod.stock_actual) - delta) });
  return 'no';
}

/** Los campos de la marca que se escriben en STOCK (ver escribirStock): la hora siempre; el id de la operacion, si se sabe. */
const deMarca = m => (typeof m === 'string' ? { ultima_actualizacion: m } : m.id_operacion ? m : { ultima_actualizacion: m.ultima_actualizacion });

// ── VENDER ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Baja `cantidad` unidades de un producto a la venta (la UNICA version: la usan la venta con factura, la venta rapida de la ficha y "Registrar venta" del menu).
 *  Devuelve { resultado: 'ok' | 'no' | 'dudoso', queda }. Va dentro de enFila del producto. */
async function venderUnidades(p, cantidad, marca) {
  const queda = Number(p.stock_actual) - cantidad;   // (el que llama ya vio que hay de sobra)
  const resultado = await escribirStock(p, queda, queda === 0 ? 'vendido' : (p.estado_unidad || 'disponible'), marca);
  return { resultado, queda };
}
/** La hoja donde queda registrada la venta de ese producto. */
const hojaDeVentas = p => (/bici|cuadro/.test(tipoNormal(p.tipo)) ? 'VENTAS_BICICLETAS' : 'VENTAS_ACCESORIOS');

// (LA VENTA "A VERIFICAR" RETIENE SU PRODUCTO: lib/venta-retenidas.js; se re-exporta abajo para quien ya la pedia de aca)

// ── TRASLADAR ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Un traslado se hace directo (sin aprobacion) pero deja su renglon en HISTORIAL: quien, cuando, de donde a donde (y el stock REAL). Devuelve 'sin-leer' (no se pudo leer
 *  STOCK: no se hizo nada), { rota } (no se pudo anotarle a otra operacion abierta porque su fila de SESIONES esta ilegible: no se hizo nada), 'sin-producto' (no esta en STOCK), 'no' (Google no
 *  escribio la ubicacion: el cache vuelve a la de antes), 'dudoso' (no salio y ni se pudo leer la planilla para ver donde quedo), 'sin-historial' (se traslado pero no se pudo
 *  anotar) u 'ok'. Si la escritura "fallo" se RELEE la planilla antes de decir que sigue en el origen (la respuesta se pudo perder con el cambio hecho). Va dentro de enFila. */
// op (ronda 7): la operacion del traslado (lib/operacion.js): su hora y el id de su renglon (op.id('trf')); el reintento no anota el renglon dos veces.
async function trasladar(serie, origen, destino, userId, nombre, op) {
  const l = await leerProducto(serie);
  if (l.falla) return l.rota ? { rota: l.rota } : 'sin-leer';   // (rota: la nota a otra operacion fallo por su fila de SESIONES ilegible: se dice)
  const p = l.p;
  if (!p) return 'sin-producto';
  const ubicacionAntes = p.ubicacion;
  const t = op.id('ts');
  if (!await upsertRow('STOCK', { numero_serie: p.numero_serie, ubicacion: destino, ultima_actualizacion: t, id_operacion: op.idOp }, 'numero_serie', { esperar: true })) {
    const real = await leerFilaReal('STOCK', 'numero_serie', p.numero_serie).catch(() => undefined);
    if (!real || real.ubicacion !== destino) { p.ubicacion = ubicacionAntes; return real === undefined ? 'dudoso' : 'no'; }
  }
  const trf = op.id('trf');
  const anotado = await altaUnica('HISTORIAL', { id_movimiento: trf, tipo: 'transferencia', estado: 'realizado', id_producto: serie, cantidad: p.stock_actual, referencia_doc: `${origen} → ${destino}`, telegram_id_operador: userId, nombre_operador: nombre, telegram_id_aprobador: '', nombre_aprobador: '', fecha_creacion: t, fecha_aprobacion: t, motivo_rechazo: '', notas_aprobador: 'Traslado directo: no lleva aprobación' }, esEsteMovimiento(trf), op.reintento);
  return ['ok', 'ya-estaba'].includes(anotado.r) ? 'ok' : 'sin-historial';
}

// ── EL ID DE UN MOVIMIENTO NUEVO ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const _idsDados = new Set();
/** "MOV-<ms>", UNICO: dos altas en el mismo milisegundo (dos operadores a la vez) daban el mismo id y aprobar uno tocaba al otro. Si ya lo dio este proceso o ya
 *  esta en MOVIMIENTOS_PENDIENTES, se le agrega "-2", "-3"... */
function nuevoIdMovimiento() {
  const base = `MOV-${Date.now()}`;
  let id = base;
  for (let n = 2; _idsDados.has(id) || cache.movimientos.some(m => m.id_movimiento === id); n++) id = `${base}-${n}`;
  _idsDados.add(id);
  return id;
}

// ── PRODUCTO NUEVO RECHAZADO ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Un producto NUEVO cuyo movimiento se rechazo no se queda en STOCK con stock 0. Solo si es de ESTE movimiento y nadie la uso: su ingreso y su ultima actualizacion son los del
 *  movimiento (se crearon juntos), sin stock y sin ningun otro movimiento de esa serie. Lo decide la fila REAL de STOCK (ronda 5: un stock cargado a mano en el medio no se
 *  vacia). Devuelve null (no correspondia: nada que sacar), true (se saco) o false (no se pudo, o no se pudo leer la planilla). Va dentro de enFila del producto. */
async function soltarProductoNuevo(mov) {
  const serie = mov.numero_serie || mov.id_producto;
  const p = await productoReal(serie);
  if (p === undefined) return false;
  const esDeEsteMovimiento = p && (Number(p.stock_actual) || 0) === 0 && p.fecha_ingreso === mov.fecha_creacion && p.ultima_actualizacion === mov.fecha_creacion;
  const hayOtros = cache.movimientos.some(m => m !== mov && mismaSerie(m.numero_serie || m.id_producto, serie));
  if (!esDeEsteMovimiento || hayOtros) return null;
  return vaciarFila('STOCK', 'numero_serie', p.numero_serie);
}

// ── SERIE AUTOMATICA ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** La siguiente serie libre para ese tipo (B06 despues de B05...). Cuenta TODO lo que alguna vez uso una serie: STOCK (vendidas incluidas), los movimientos y el HISTORIAL (una
 *  serie de un producto nuevo rechazado, o de uno que ya no esta en STOCK, no se reutiliza: confundiria el historial). Si no se puede leer el HISTORIAL, con lo que hay en memoria. */
async function serieAutomatica(tipo) {
  const t = tipoNormal(tipo);
  const prefix = t === 'bicicleta' ? 'B' : t === 'cuadro' ? 'C' : t === 'accesorio' ? 'A' : 'P';
  // Stryker disable next-line ArrayDeclaration: equivalente: con un texto de relleno en lugar de [] el renglón no tiene id_producto (undefined) y las series vacías se descartan después: mismo resultado
  const historial = await loadSheet('HISTORIAL').catch(() => []);
  const usadas = [...cache.stock.map(s => s.numero_serie), ...cache.movimientos.flatMap(m => [m.numero_serie, m.id_producto]), ...historial.map(h => h.id_producto)];
  // Stryker disable next-line StringLiteral: equivalente: el texto de relleno empieza con S y los prefijos de serie son B, C, A y P: nunca coincide, igual que la cadena vacía
  const existentes = usadas.filter(s => String(s || '').toUpperCase().startsWith(prefix)).map(s => parseInt(String(s).slice(prefix.length))).filter(n => !isNaN(n));
  return prefix + String(existentes.length ? Math.max(...existentes) + 1 : 1).padStart(2, '0');
}

module.exports = { disponible, mismaSerie, esUnidadUnica, cantidadEntera, enFila, productoReal, leerProducto, escribirStock, venderUnidades, hojaDeVentas, retenerVenta, ventaRetenida, soltarVenta, olvidarRetenidas, trasladar, nuevoIdMovimiento, soltarProductoNuevo, serieAutomatica };
