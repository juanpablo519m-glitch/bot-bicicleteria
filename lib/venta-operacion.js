'use strict';
// UNA VENTA ES UNA OPERACION (rondas 5, 7 y 8 de la auditoria del stock, 24-25/11/2026). Regla 18: el tema venta, fuera de handlers.js (lib/venta-pasos.js dice lo
// que esto devuelve, con lib/venta-avisos.js). La venta con factura, la rapida y "Registrar venta" del menu pasan por aca.
//  - SU MARCA (lib/marca.js, ronda 8): la escritura del STOCK deja el id de la operacion (si la pestana tiene la columna id_operacion) y una hora en
//    ultima_actualizacion (la suya; sin la columna, nunca la que la fila ya tiene). Esa marca se anota en la operacion (op.stock.marca) antes de escribir.
//  - (ronda 7, R1) ANTES de escribir el stock, la operacion anota en la planilla que lo va a bajar (op.stock: la serie, la cantidad, de cuanto a cuanto) y, cuando
//    Google lo confirma, que YA lo bajo (op.stockHecho). Asi un reintento, el bot que arranca de nuevo o el que toca otra cosa saben si el stock bajo: con
//    stockHecho, no se toca; sin el, la fila REAL decide por su marca (y quien la lea antes de pisarla le avisa a esta operacion: marcasDeOperaciones).
//  - Sus renglones (VENTAS_*, FACTURAS) se escriben UNA vez (lib/alta-unica.js, por su id): si la respuesta se pierde con el renglon escrito, se relee.
//  - Una venta DUDOSA (no se pudo confirmar si el stock bajo, ni leer la planilla) se anota igual, marcada, y RETIENE su producto (lib/venta-retenidas.js) hasta que
//    un admin la resuelva con "🔄 Revisar venta" (resolverVenta: mira la marca y, si no bajo, la baja).
//  - (ronda 10, revisor r9) UNA VENTA RETOMADA NUNCA BAJA STOCK SIN PRUEBA. Y "Revisar venta" resuelve siempre, tambien lo retenido para una operacion abierta.
//  - (ronda 11, DECISION DE RAIZ del director, sondas V1, W1, X1 e Y1 del revisor r10: "simplifica, menos estados = menos agujeros")
//    (A) RETOMAR NUNCA BAJA STOCK POR SU CUENTA salvo que la fila de STOCK pruebe con el ID DE LA OPERACION que no bajo: "stock igual al de antes" ya no es
//        prueba (un +1 aprobado en el medio lo iguala) y "pisada" tampoco. Sin la columna id_operacion, la venta retomada que pudo haber tocado el stock queda A
//        VERIFICAR y la decide un admin.
//    (B) LA DECISION DE UN ADMIN QUEDA ANOTADA Y CIERRA: "Revisar venta" anota lo que decidio (en su operacion abierta -verificada- o en su renglon) y RECIEN AHI
//        suelta el producto (si no lo pudo anotar sigue retenida, y la segunda vez no mira el stock de nuevo); la operacion abierta se termina con su renglon
//        «stock verificado por admin» (lib/handlers.js la retoma). Nada la vuelve a retener ni a bajar.
//  - (ronda 12, DECISION DE RAIZ del director, sondas Z1, Z2 y Z3 del revisor r12: "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA")
//    (1) "Revisar venta" NUNCA decide bajar o no por su cuenta, salvo con la PRUEBA del id: la fila de STOCK tiene el id de SU operacion (o su operacion anoto
//        que bajo). Sin prueba le muestra al admin el producto, la venta y el stock de AHORA (leido recien) y el decide: "Bajar", "Ya estaba bajado" o "Cerrar
//        sin tocar". El boton lleva la HUELLA de lo mostrado (stock, hora e id de la fila, y la venta): al tocarlo se relee en la fila del producto y, si
//        cambio, se vuelve a preguntar. ("stock igual al de antes" y las marcas por hora ya no deciden nada aca: fueron dos agujeros.)
//    (2) TODO lo que toca una operacion corre en la fila del producto (enFila) y relee su estado ADENTRO: la venta (tambien la retomada, sin atajos afuera) y
//        "Revisar venta", que ademas la deja "en curso" (lib/operacion.js reservar) mientras el admin decide: una retomada a la vez recibe "⏳ Ya lo estoy
//        haciendo", y al reves.
//    (3) La decision se anota PRIMERO en su operacion (la de "Bajar", pendiente hasta escribir el stock) y cierra: la retomada que la encuentra decidida hace lo
//        que se decidio (anota su renglon «stock verificado por admin») o nada (pendiente: sigue a verificar). Nunca la pisa.
//    (5) Sin op.stock nada revienta: se pregunta, con la fila de ahora.
const { enFila, leerProducto, disponible, venderUnidades, hojaDeVentas } = require('./stock-movimientos');
const { operacionPorId, cambiarOperacion } = require('./sesiones');
const { causaFilaRota } = require('./sesion-ilegible');
const { retenerVenta, ventaRetenida, ventasRetenidas, soltarVenta, soltarDeOperacion, conMarca, conVerificada, sacarMarca, verificarRenglon, marcarRenglon, decidida, stockProbado, renglonDe, anotarPedido, leerMarca, AMBIGUO } = require('./venta-retenidas');
const { tomadoPor } = require('./aprobacion');
const { altaUnica } = require('./alta-unica');
const { horaParaEscribir, horaDe, conId } = require('./marca');
const { reservar } = require('./operacion');
const { nombreCorto } = require('./venta-descripcion');
const { now } = require('./utils');
const crypto = require('crypto');

/** Lo que el producto de una venta lleva anotado (lo que se escribe en su renglon y se muestra). */
const elProducto = p => ({ numero_serie: p.numero_serie, marca: p.marca, modelo: p.modelo, tipo: p.tipo });
/** Lo que ya esta decidido en la operacion (i: como esta AHORA, op.info()), sin mirar la planilla: su stock ya bajo PROBADO (stockProbado), lo decidio un admin
 *  (decidida), un admin toco "Bajar" y falta anotar que quedo ('pendiente': no se cierra ni se toca), o quedo a verificar con su intento anotado (dudosa con
 *  op.stock). null si hay que mirar la fila.
 *  (ronda 14, sondas H1-H4 del revisor r13, decision de raiz del director: la nota "ya bajo" sin prueba -reconocida por la HORA, o el "Si, ya esta" viejo de
 *  dos candidatos- NO es "ya bajo": va a verificar, venderEnSuFila) */
function yaHecho(i, cantidad) {
  if (stockProbado(i)) return { ...i.stockHecho, cantidad, yaBajo: true };
  if (decidida(i)) { const d = i.verificada.p ? i.verificada : i.stock; return { p: d.p, antes: d.antes, queda: d.queda, cantidad, verificada: i.verificada.r }; }
  if (i.verificada && i.verificada.hecho === false) return { falla: 'pendiente', p: i.verificada.p };   // (ronda 14, B1: lo que ya bajo un admin no se pierde)
  return i.dudosa && i.stock ? { ...i.stock, cantidad, dudosa: true } : null;
}

/** Baja el stock de la venta (la operacion op) en la fila del producto. hoja: donde va su renglon (por defecto, la de su tipo). Devuelve { p, cantidad,
 *  antes, queda, yaBajo, verificada, dudosa } si el stock bajo (yaBajo: en un intento anterior; verificada: lo decidio un admin, lo que decidio), o { falla, p, otro }:
 *  'sin-leer' (no se pudo leer STOCK), 'sin-nota' (se leyo, pero Google no confirmo lo que habia que anotarle a otra operacion abierta de ese producto: no se
 *  toco), 'no-encontrado' (y nunca llego a anotar que lo bajaba; si lo habia anotado, queda dudosa, con sinFila), 'sin-stock', 'tomado', 'sin-anotar' (no se pudo anotar en la operacion que lo iba a bajar: no se toco) o 'no' (comprobado: no bajo).
 *  (ronda 12, (2)) TODO adentro de la fila del producto, con la operacion releida ahi. Al terminar (salvo dudosa) suelta el producto si lo retenia el arranque
 *  para ESTA operacion (lib/venta-retenidas.js retenerDeOperaciones). */
function venderOperacion(op, serie, cantidad, hoja) {
  return enFila(serie, async () => {
    const r = await venderEnSuFila(op, serie, cantidad, hoja);
    // (ronda 14, sonda R2 del revisor r13: una retomada que FALLA -sin leer, sin nota, tomado, no, pendiente- no suelta el producto: solo si quedo resuelta, o si
    // nunca intento bajar el stock o se comprobo que no lo toco)
    if (r.falla ? ['sin-stock', 'sin-anotar'].includes(r.falla) || !op.info().stock : !r.dudosa) soltarDeOperacion(op.idOp);
    return r;
  });
}
async function venderEnSuFila(op, serie, cantidad, hoja) {
  const antes0 = yaHecho(op.info(), cantidad);   // (ya bajo, ya lo decidio un admin o quedo a verificar: el stock no se toca de nuevo, ni hace falta leerlo)
  if (antes0) return antes0.dudosa ? retener(op, antes0) : antes0;
  const l = await leerProducto(serie, op.idOp);   // (si la fila tiene la marca de ESTA venta, ya se lo anoto: Google aplico tarde lo que "no salio")
  if (l.falla) return { falla: l.falla, ...(l.rota && { rota: l.rota }) };
  const i = op.info(), ya = yaHecho(i, cantidad), p = l.p;
  if (ya) return ya;
  // (22/12/2026: si ya habia anotado que lo iba a bajar, no encontrar su fila no prueba nada -le pudieron corregir la serie, o Google lo aplico tarde-: la decide un admin)
  if (!p) return i.stock ? { ...await aVerificar(op, { ...i.stock, marca: horaDe(i) }, cantidad), sinFila: true } : { falla: 'no-encontrado' };
  // (ronda 11, (A)) un intento anterior (op.stock) que no se sabe si quedo: baja SOLO si la fila prueba por el ID que no bajo -tiene un id y no es el suyo: si
  // fuera el suyo, leerProducto ya le anoto stockHecho y salio arriba-. Sin la columna (o con el id vacio) queda A VERIFICAR. (ronda 12) Tambien la que quedo a
  // verificar sin op.stock, la que tenia dos candidatos en STOCK (ambigua) y la de una decision vieja sin sus datos: lo decide un admin con el numero.
  const previo = i.stock;
  if (i.dudosa || i.ambigua || i.verificada || i.stockHecho || (previo && !conId(p))) return aVerificar(op, previo ? { ...previo, marca: horaDe(i) } : { p: elProducto(p), antes: Number(p.stock_actual), queda: Number(p.stock_actual) - cantidad, hoja: hoja || hojaDeVentas(p), marca: horaDe(i) }, cantidad);
  if (!disponible(p) || cantidad > Number(p.stock_actual)) return { falla: 'sin-stock', p };
  // (un "aprobando" o una venta a verificar: hasta resolverlo no se vende. (D) a la retomada no la frena lo que el arranque retiene para OTRA operacion abierta)
  const otro = tomadoPor(p.numero_serie, undefined, op.idOp, op.reintento);
  if (otro) return { falla: 'tomado', p, otro: otro.id_movimiento };
  const antes = Number(p.stock_actual), queda = antes - cantidad;
  const hecho = { p: elProducto(p), antes, queda };
  const marca = horaParaEscribir(p, i), suHoja = hoja || hojaDeVentas(p);
  if (!await op.progreso({ stock: { serie: p.numero_serie, cantidad, hoja: suHoja, marca, ...hecho } })) return { falla: 'sin-anotar', p };
  const r = await venderUnidades(p, cantidad, { ultima_actualizacion: marca, id_operacion: op.idOp });
  if (r.resultado === 'no') return { falla: 'no', p };
  if (r.resultado === 'dudoso') return aVerificar(op, { ...hecho, hoja: suHoja, marca }, cantidad);
  await op.progreso({ stockHecho: { ...hecho, por: 'google' } });   // (la nota del bot al bajarlo, confirmada por Google: es prueba. Si no queda, la marca de la fila lo dice)
  return { ...hecho, cantidad };
}
/** La venta queda A VERIFICAR: retiene su producto y se anota (la resuelve un admin con "Revisar venta"). s: { p, antes, queda, hoja, marca }. */
async function aVerificar(op, { p, antes, queda, hoja, marca }, cantidad) {
  retener(op, { p, antes, queda, hoja, marca, cantidad });
  await op.progreso({ dudosa: true });
  return { p, antes, queda, marca, cantidad, dudosa: true };
}
/** Retiene su producto como venta A VERIFICAR (la resuelve un admin con "Revisar venta"), adentro de la fila: la venta que espera turno ya lo ve tomado. (ronda 12,
 *  sonda Z2 del revisor r12: tambien la que ya era dudosa -o paso a serlo por un admin- y el arranque habia retenido como "abierta": al cerrarse la soltaba.) */
function retener(op, v) {
  retenerVenta(v.p.numero_serie, { op: op.idOp, ts: v.marca, fecha: op.id('ts'), cantidad: v.cantidad, antes: v.antes, queda: v.queda, hoja: v.hoja, quien: op.info().quien });
  return v;
}

/** Los renglones de la venta: filas [[hoja, fila, esEsta]] (esEsta: su id, lib/alta-unica.js), cada uno UNA vez; con la venta dudosa, marcados «⚠️ verificar
 *  stock: ...». v: lo que devolvio venderOperacion (null: una venta sin producto). Devuelve { faltan, ambigua }: las hojas donde no se pudo confirmar el renglon y
 *  la primera donde hubo DOS candidatos (sin la columna id_operacion; ahi se para: lib/operacion-ambigua.js le pregunta a un admin). */
async function anotarVenta(op, v, filas) {
  const faltan = [], decisiones = op.info().decisiones || {};
  const verificada = v ? v.verificada : undefined;
  for (const [hoja, fila, esEsta] of filas) {
    const dudosa = v && v.dudosa ? { serie: v.p.numero_serie, cantidad: v.cantidad, antes: v.antes, queda: v.queda, marca: v.marca !== op.id('ts') ? v.marca : '' } : null;
    const marcada = dudosa ? conMarca(hoja, fila, dudosa) : verificada ? conVerificada(hoja, fila, verificada) : fila;
    const x = await altaUnica(hoja, marcada, esEsta, op.reintento, { porDatos: true, decision: decisiones[hoja] });
    if (x.r === 'ambiguo') return { faltan, ambigua: hoja };
    // (ronda 11, (B): el renglon que ya estaba marcado «⚠️ verificar stock» pasa a «stock verificado por admin»; si no se puede, la operacion sigue abierta)
    // (ronda 14: y el que ya estaba SIN la marca, de una venta que ahora pasa a verificar, la recibe -con el "Si" de un admin, x.fila es la propia: se mira la real-)
    const quedo = x.r !== 'ya-estaba' ? !['no', 'dudoso'].includes(x.r) : verificada ? await verificarRenglon(hoja, x.fila, esEsta, verificada)
      : dudosa ? await marcarRenglon(hoja, x.fila, esEsta, dudosa) : true;
    if (!quedo) faltan.push(hoja);
  }
  return { faltan, ambigua: null };
}

// ── "🔄 REVISAR VENTA" (ronda 12: SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA) ───────────────────────────────────────────────────────
const QUE_REVISION = 'la revisión de tu venta (la está decidiendo un admin)';
// (ronda 14, B1: 'a' = "Quedo bajado: anotarlo", lo que se ofrece en lugar de "Bajar" cuando un admin ya lo toco y falta anotarlo: anota, no escribe el stock)
const DECISIONES = { b: 'bajo', a: 'bajo', y: 'ya-bajo', c: 'sin-tocar' };
/** La huella de lo que se le mostro al admin: el stock, la hora y el id de la fila (null: no esta en STOCK) y la venta (su operacion o su hora, y la cantidad).
 *  10 letras: va en el boton (Telegram: 64 bytes en total). */
function huella(v, p) {
  const fila = p ? [String(p.stock_actual), String(p.ultima_actualizacion), String(p.id_operacion ?? '')] : null;   // (sin la columna, id_operacion no esta)
  return crypto.createHash('sha1').update(JSON.stringify([fila, v.op, v.fecha, v.cantidad, v.antes, v.queda, v.quien ?? ''])).digest('hex').slice(0, 10);   // (r17: y lo que se le muestra)
}
/** ¿Hay PRUEBA de que esa venta ya bajo el stock? 'id' (la fila tiene el id de SU operacion) o 'anotado' (su operacion lo tiene PROBADO: lib/venta-retenidas.js
 *  stockProbado -la nota del bot confirmada por Google, o la de otra lectura que vio su id-); null si no. ("El stock es el de antes", "no tiene su marca" y la
 *  marca reconocida por la HORA no prueban nada: decision del director, ronda 12.) */
const conPrueba = (v, x, p) => (p && v.op && conId(p) && String(p.id_operacion).trim() === v.op ? 'id' : x && stockProbado(x.op) ? 'anotado' : null);

/** Corre `fn(v, x)` con la venta a verificar de ese producto (la primera; con suf, la de la operacion cuyo id termina asi -ronda 14: "Cerrar" muestra la de ESA
 *  operacion-) y su operacion abierta (x: { uid, op }, o null), en la fila del producto y con su operacion RESERVADA (nadie la retoma mientras tanto). O devuelve
 *  por que no: 'no-retenida', 'ambigua' (espera la pregunta de dos candidatos de un renglon) o 'en-curso' (se esta terminando ahora). */
function conLaVenta(serie, fn, suf) {
  return enFila(serie, async () => {
    const v = suf ? ventasRetenidas(serie).find(w => sufijo(w) === suf) : ventaRetenida(serie);
    if (!v) return { r: 'no-retenida' };
    const x = v.op ? operacionPorId(v.op) : null;   // (su operacion, si sigue abierta en SESIONES: releida ADENTRO de la fila)
    if (x && x.op.preguntada) return { r: 'ambigua', v, uid: x.uid, hoja: x.op.ambigua };   // (la decide esa pregunta, no el stock)
    const soltar = x ? reservar(x.uid, QUE_REVISION) : () => {};
    if (!soltar) return { r: 'en-curso', v };
    try { return await fn(v, x); } finally { soltar(); }
  });
}
/** Las ultimas 6 letras del id de su operacion ('' si no se sabe): van en el boton de la decision, para decidir ESA venta. */
const sufijo = v => (v.op ? v.op.slice(-6) : '');
/** Lo que se le pregunta al admin: { r: 'preguntar', v, huella, actual (el stock de ahora; null: no esta en STOCK), producto, quien, opciones, pedido, sinDonde,
 *  suf } (opciones: las decisiones que se le ofrecen -sin producto solo 'c'; sin stock suficiente, sin 'b'-). (ronda 16, (c)) pedido: el "Bajar" que ya toco un
 *  admin y no se sabe si quedo ({ por, n }: leido de SU renglon o de su operacion): 'a' (quedo bajado: anotarlo) y 'b' (no bajo: bajar ahora), con el numero de
 *  ahora contra el de antes. sinDonde: no hay renglon ni operacion donde anotar un "Bajar" ((a): no se ofrece). quien: el de su operacion, o el de su renglon. */
function pregunta(serie, v, x, p, pedido, sinDonde) {
  const actual = p ? Number(p.stock_actual) : null, b = p && actual >= v.cantidad && !sinDonde ? ['b'] : [];
  // (r17, M2: "Quedó bajado: anotarlo" solo si STOCK dice AHORA menos que cuando se pidio; si no, no bajo: se ofrece bajar)
  const opciones = !p ? ['c'] : pedido ? [...(actual < pedido.n ? ['a'] : []), ...b, 'c'] : [...b, 'y', 'c'];
  return { r: 'preguntar', v, huella: huella(v, p), actual, producto: p ? nombreCorto(p) : serie, quien: (x && x.op.quien) || v.quien || '', opciones, pedido, sinDonde: Boolean(p) && sinDonde, suf: sufijo(v) };
}
/** Si lo que no se pudo anotar en la sesion de ese usuario fue por su fila ILEGIBLE: { rota: por que } (para decirlo); si no, nada (era Google). */
const conCausa = uid => { const rota = causaFilaRota(uid); return rota ? { rota } : {}; };
/** El "Bajar" pendiente que anoto su operacion abierta (ronda 14, B1), o null. */
const pedidoDeOp = x => (x && x.op.verificada && x.op.verificada.hecho === false ? { por: x.op.verificada.por, n: x.op.verificada.n } : null);
/** Anota lo decidido (d: { r, por, datos, actual, auto }) -en su operacion abierta (verificada, hecha) o en SU renglon (ren)- y recien ahi suelta el producto.
 *  Si no se pudo, sigue retenida (lo que ya se pidio quedo en su renglon o su operacion: ronda 16). { r, v, actual, anotada, cerrar, otra, auto }. cerrar: el
 *  usuario cuya operacion hay que terminar; otra: queda otra venta a verificar de ese producto. Sin renglon ni operacion no hay nada que anotar. */
async function anotarDecision(serie, v, x, ren, d) {
  // (r17, duda 2: sin renglon ni operacion no se escribe nada -anotada null-: se dice asi, no "Anotado")
  const anotada = x ? await cambiarOperacion(x.uid, v.op, op => ({ ...op, verificada: { ...d.datos, r: d.r, por: d.por, hecho: true } })) : ren ? await sacarMarca(ren, d.r) : null;
  if (anotada !== false) soltarVenta(serie, v);
  return { r: d.r, v, actual: d.actual, anotada, cerrar: anotada && x ? x.uid : null, otra: ventasRetenidas(serie).length > 0, auto: d.auto || null, ...(x && conCausa(x.uid)) };   // (rota: solo puede haber una cuando no se pudo anotar: la fila ilegible no se escribe)
}
/** Lo que la operacion guarda de lo que se decidio, para terminarla sin depender de op.stock: el producto (si ya no esta en STOCK, su serie), el stock de antes y el
 *  que tenia que quedar. */
const datosDe = (v, p, serie) => ({ p: p ? elProducto(p) : { numero_serie: serie }, antes: v.antes, queda: v.queda });

/** "🔄 Revisar venta" (un admin: por, su nombre), en la fila del producto con la fila de AHORA. Con la PRUEBA del id lo anota solo ('ya-bajo', auto). Sin
 *  prueba: sin decision (solo mirar), devuelve la pregunta ('preguntar'); con la decision del admin ({ a: 'b' | 'y' | 'c', h: la huella de lo que vio}), si algo
 *  cambio vuelve a preguntar ('cambio', con la pregunta nueva) y si no, la hace: "Bajar" en una operacion abierta se anota PRIMERO, pendiente ('sin-anotar' si no
 *  se pudo: no se toca nada), despues se escribe el stock ('no' / 'dudoso': sigue a verificar) y recien ahi queda hecha (anotarDecision). Tambien: 'no-retenida',
 *  'en-curso', 'ambigua' (conLaVenta), 'sin-leer' / 'sin-nota' (Google no contesto: no se decidio nada). */
function revisar(serie, por, decision, suf) {
  return conLaVenta(serie, async (v, x0) => {
    const l = await leerProducto(serie, v.op);
    if (l.falla) return { r: l.falla, v, ...(l.rota && { rota: l.rota }) };
    // (ronda 16, (c) del director: lo que ya se pidio se lee de SU renglon -por su id o su identidad, nunca "el primero igual"-, no de la memoria)
    const ren = await renglonDe(serie, v);
    if (ren === undefined || ren === AMBIGUO) return { r: ren ? 'renglon-ambiguo' : 'sin-renglon', v };
    const x = x0 && operacionPorId(v.op);   // (releida despues de leer la fila: leerProducto le pudo anotar que su stock ya bajo)
    const pedido = (ren && leerMarca(ren.fila.descripcion).pedido) || pedidoDeOp(x);
    const p = l.p, q = pregunta(serie, v, x, p, pedido, !ren && !x), datos = datosDe(v, p, serie), prueba = conPrueba(v, x, p);
    if (prueba) return anotarDecision(serie, v, x, ren, { r: 'ya-bajo', por, datos, actual: q.actual, auto: prueba });
    if (!decision) return q;
    if (q.huella !== decision.h || !q.opciones.includes(decision.a)) return { ...q, r: 'cambio' };
    const r = DECISIONES[decision.a];
    if (decision.a === 'b') {
      // (ronda 16, (a) DECISION DE RAIZ del director: "Bajar" se anota ANTES de tocar el stock, en SU renglon y en su operacion abierta, con el numero que vio
      // el admin; si no se puede anotar, el stock no se toca. (b) el resultado: 'no' / 'dudoso' quedan con ese pedido -Revisar lo muestra-, nada en la memoria)
      const a = ren ? await anotarPedido(ren, por, q.actual) : true;
      if (a !== true) return { r: 'sin-anotar', v, donde: a || 'renglon' };   // ('marca': el pedido no se leeria -r17, M1-)
      if (x && !(await cambiarOperacion(x.uid, v.op, op => ({ ...op, dudosa: true, verificada: { ...datos, r, por, hecho: false, n: q.actual } })))) return { r: 'sin-anotar', v, donde: 'operacion', ...conCausa(x.uid) };
      v.abierta = false;   // (su operacion ya esta a verificar: lo retenido frena a todos)
      const y = await venderUnidades(p, v.cantidad, { ultima_actualizacion: now(), id_operacion: v.op });
      if (y.resultado !== 'ok') return { r: y.resultado, v, n: q.actual, donde: ren ? 'renglon' : 'operacion' };
    }
    return anotarDecision(serie, v, x, ren, { r, por, datos, actual: decision.a === 'b' ? q.actual - v.cantidad : q.actual });   // ('a': ya estaba en el de ahora)
  }, suf);
}
/** Mirar (idOp: la venta de ESA operacion, "🔒 Cerrar"; si no, la primera retenida) / decidir (suf: la de la operacion cuyo id termina asi). */
const resolverVenta = (serie, por, idOp) => revisar(serie, por, undefined, idOp && idOp.slice(-6));
const decidirVenta = (serie, a, h, por, suf) => revisar(serie, por, { a, h }, suf);
/** El boton de un admin: "vver_<serie>" (mirar) o "vdec_<b|a|y|c>_<huella>_<serie>[~<sufijo de su operacion>]" (decidir). { serie, res }. */
async function atenderRevision(cb, por) {
  const d = /^vdec_([bayc])_([0-9a-f]{10})_(.+?)(?:~([0-9a-z]{6}))?$/.exec(cb);
  const serie = d ? d[3] : cb.slice(5);
  return { serie, res: d ? await decidirVenta(serie, d[1], d[2], por, d[4]) : await resolverVenta(serie, por) };
}

module.exports = { venderOperacion, anotarVenta, resolverVenta, decidirVenta, atenderRevision, huella };
