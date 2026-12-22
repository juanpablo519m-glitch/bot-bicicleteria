'use strict';
// LA VENTA "A VERIFICAR" RETIENE SU PRODUCTO, Y UN REINICIO NO LA OLVIDA (ronda 5 y ronda 7 de la auditoria del stock, 24/11/2026; sonda R6-2 del revisor r6).
// Regla 18: el tema "venta a verificar" en su archivo (salio de lib/stock-movimientos.js, que lo re-exporta).
//  - Una venta cuyo stock no se pudo confirmar se anota IGUAL, marcada, y su producto queda TOMADO (ni otra venta, ni traslado, ni aprobacion) hasta que un admin
//    la resuelve con "🔄 Revisar venta" (lib/venta-operacion.js resolverVenta).
//  - LA MARCA LLEVA TODO LO QUE HACE FALTA PARA RESOLVERLA: «⚠️ verificar stock: <serie>, <cantidad> de <antes> a <queda>» en la descripcion del renglon; la hora
//    de la venta es su fecha. Al ARRANCAR (lib/arranque.js) se rearman las retenidas desde los renglones de VENTAS_* con esa marca: antes vivian solo en la
//    memoria del bot y un reinicio dejaba vender dos veces la misma bici (R6-2). Resuelta, la marca se cambia por «stock verificado por admin: ...» (no se retiene mas).
//  - (ronda 11, decision (B) del director: LA DECISION DE UN ADMIN QUEDA ANOTADA -en su operacion abierta o en su renglon- ANTES de soltar el producto, y lo
//    que anoto no se vuelve a retener: retenerDeOperaciones y rearmarRetenidas saltean la operacion "verificada")
//  - (ronda 12, DECISION DE RAIZ del director: "SIN PRUEBA, DECIDE EL ADMIN CON EL NUMERO A LA VISTA") lo que decide el admin es 'bajo' (lo bajo), 'ya-bajo' (ya
//    estaba bajado) o 'sin-tocar' (la cerro sin tocar el stock). En su operacion abierta, "Bajar" se anota PRIMERO pendiente (verificada.hecho false: sigue a
//    verificar) y recien con el stock escrito queda hecha (decidida).
//  - (ronda 16, DECISION DE RAIZ del director: "LA DECISION DEL ADMIN SE ANOTA EN EL RENGLON ANTES DE TOCAR EL STOCK"; sondas P1-P4 del revisor r15) "Bajar"
//    deja en la marca de SU renglon «; bajar pedido por <admin>: STOCK decía N» ANTES de escribir el stock, tenga o no operacion abierta: un reinicio o una
//    respuesta perdida no lo borran, y "Revisar" lo lee del renglon (no de la memoria). El renglon de una venta se busca por su id o por su identidad
//    (renglonDe) y se escribe por su NUMERO, comprobando que sigue siendo el mismo (escribirEn): nunca "el primero igual".
const { loadSheet, reescribirCelda } = require('./sheets');   // (reescribirCelda busca la fila real y cambia solo esa celda)
const { conId } = require('./marca');
const { horaDeCelda, mismaHora } = require('./utils');

const MARCA = '⚠️ verificar stock';
const HOJAS = ['VENTAS_ACCESORIOS', 'VENTAS_BICICLETAS'];
// (ronda 8: si la hora de su marca en STOCK no es la de la venta -lib/marca.js horaParaEscribir-, va al final: ", marca dd-mm-aaaa hh:mm:ss")
// (r17, B3: los numeros del stock pueden no ser enteros -"5.5"-: tambien se leen)
const N = '(-?\\d+(?:\\.\\d+)?)';
const RE_MARCA = new RegExp(`\\(⚠️ verificar stock: (.+), (\\d+) de ${N} a ${N}(?:, marca (\\d{2}-\\d{2}-\\d{4} \\d{2}:\\d{2}:\\d{2}))?(?:; bajar pedido por ([^;()]*): STOCK decía ${N})?\\)$`);
/** (r17, M1: la descripcion editada a mano puede terminar en un espacio o un salto: la marca se lee y se cambia sobre la descripcion RECORTADA) */
// Stryker disable next-line StringLiteral: equivalente: solo se llega con una descripción sin marca (o ninguna), y una descripción sin marca no se reescribe nunca (la marca es lo que la vuelve una venta a verificar)
const recortada = desc => String(desc ?? '').trim();
const clave = serie => String(serie).trim().toLowerCase();
const campoDe = hoja => (hoja === 'FACTURAS' ? 'descripcion_producto' : 'descripcion');
/** Lo que vio "Revisar venta" (lib/venta-operacion.js resolverVenta), dicho en su renglon: 'ya-bajo', 'bajo' o lo demas ('cambio', 'sin-producto': a mano). */
const COMO = { 'ya-bajo': 'ya había bajado', bajo: 'no había bajado; lo bajó', 'sin-tocar': 'cerrada sin tocar el stock' };
const marcaVerificada = r => `(stock verificado por admin: ${COMO[r] || 'revisar a mano'})`;
/** ¿Un admin ya decidio el stock de esa operacion, y quedo hecho? (la de "Bajar" anotada antes de escribir el stock -verificada.hecho false- todavia no; una
 *  vieja sin los datos de su venta -ni op.stock ni verificada.p- tampoco: se vuelve a preguntar, no se inventa) */
const decidida = op => Boolean(op.verificada) && op.verificada.hecho !== false && Boolean(op.stock || op.verificada.p);
/** (ronda 12, decision del director: "la nota de que el stock bajo que sale de reconocer la marca por la hora NO es prueba") ¿Su stock bajo, PROBADO? Solo la nota
 *  que escribio el propio bot al bajarlo, confirmada por Google (stockHecho.por 'google', lib/venta-operacion.js), o la que anoto otra lectura que vio SU id en la
 *  fila (por 'id', lib/operacion.js marcasDeOperaciones). */
const stockProbado = op => Boolean(op.stockHecho) && ['google', 'id'].includes(op.stockHecho.por);
/** La serie de una operacion decidida. */
const serieDecidida = op => (op.stock ? op.stock.serie : op.verificada.p.numero_serie);
/** La fila de una venta que resolvio un admin, con «stock verificado por admin: ...» al final de su descripcion. */
const conVerificada = (hoja, fila, r) => ({ ...fila, [campoDe(hoja)]: `${fila[campoDe(hoja)]} ${marcaVerificada(r)}` });

/** La fila de la venta con la marca (con todo lo que hace falta para resolverla) en su descripcion (la de FACTURAS es descripcion_producto). v: { serie, cantidad,
 *  antes, queda, marca } (marca: la hora de su marca en STOCK, solo si no es la de la venta). */
const textoMarca = v => `(${MARCA}: ${v.serie}, ${v.cantidad} de ${v.antes} a ${v.queda}${v.marca ? `, marca ${v.marca}` : ''}${v.pedido ? `; bajar pedido por ${v.pedido.por}: STOCK decía ${v.pedido.n}` : ''})`;
const conMarca = (hoja, fila, v) => ({ ...fila, [campoDe(hoja)]: `${fila[campoDe(hoja)]} ${textoMarca(v)}` });
/** Lo que dice la marca de una descripcion: { serie, cantidad, antes, queda, marca, pedido: { por, n } (ronda 16: el "Bajar" de un admin, anotado antes de
 *  escribir el stock) }, o null si no tiene. */
function leerMarca(desc) {
  const m = RE_MARCA.exec(recortada(desc));
  return m ? { serie: m[1], cantidad: Number(m[2]), antes: Number(m[3]), queda: Number(m[4]), ...(m[5] ? { marca: m[5] } : {}), ...(m[6] !== undefined ? { pedido: { por: m[6], n: Number(m[7]) } } : {}) } : null;
}
/** La descripcion con el "Bajar" de un admin (por: su nombre, sin lo que romperia la marca; n: el stock que vio) en su marca (reemplaza uno anterior). */
const conPedido = (desc, por, n) => recortada(desc).replace(RE_MARCA, () => textoMarca({ ...leerMarca(desc), pedido: { por: String(por).replace(/[;()]/g, '').trim(), n } }));
/** La descripcion con la marca pasada a «stock verificado por admin: ...» (r: lo que se decidio). */
const conMarcaVerificada = (desc, r) => recortada(desc).replace(RE_MARCA, marcaVerificada(r));

// (ronda 10, sonda S1 del revisor r9) UN PRODUCTO PUEDE TENER VARIAS: antes era una por serie y la de otra operacion pisaba a la dudosa (y al terminar, la soltaba).
const _retenidas = new Map();   // serie -> [venta, ...]
/** ¿Son la misma venta? Por el id de su operacion si las dos lo tienen; si no (rearmada de un renglon sin la columna), por la hora de su renglon y la cantidad. */
const misma = (a, b) => (a.op && b.op ? a.op === b.op : mismaHora(a.fecha, b.fecha) && a.cantidad === b.cantidad);
/** Retiene el producto de una venta a verificar: { ts, fecha, op, cantidad, antes, queda, hoja, abierta, pisada } (lo que hace falta para resolverla: ts, la hora de
 *  su marca en STOCK; fecha, la de su renglon; op, el id de su operacion -si se sabe-; hoja, donde esta su renglon; abierta: la retiene el arranque para
 *  una operacion abierta que todavia no se sabe si bajo el stock -se suelta cuando la retoma, soltarDeOperacion-; pisada: su hora ya no prueba nada, lib/marca.js).
 *  La misma venta otra vez la reemplaza, sin perder el id de su operacion (punto 5 del revisor r9: rearmarla desde VENTAS sin la columna se lo borraba). */
// (ronda 16: lo que ya hizo "Revisar venta" no vive aca -en la memoria-: queda en su renglon o en su operacion)
function retenerVenta(serie, venta) {
  const lista = _retenidas.get(clave(serie)) || [];
  const i = lista.findIndex(v => misma(v, venta)), op = venta.op || (i >= 0 ? lista[i].op : undefined);
  const nueva = { ...venta, ...(op ? { op } : {}) };
  if (i >= 0) lista[i] = nueva; else lista.push(nueva);
  _retenidas.set(clave(serie), lista);
}
/** Las ventas a verificar que retienen ese producto (una copia). */
const ventasRetenidas = serie => [...(_retenidas.get(clave(serie)) || [])];
/** Las series que tienen alguna (como se guardan: en minusculas). */
const seriesRetenidas = () => [..._retenidas.keys()];
/** La que "Revisar venta" resuelve primero (la de una venta a verificar antes que la de una operacion abierta), o undefined. */
const ventaRetenida = serie => { const l = ventasRetenidas(serie); return l.find(v => !v.abierta) || l[0]; };
/** Saca de la lista de ese producto las ventas que cumplen `sacar` (si no queda ninguna, el producto queda libre). */
function sacar(k, sacarla) {
  const lista = _retenidas.get(k).filter(v => !sacarla(v));
  if (lista.length) _retenidas.set(k, lista); else _retenidas.delete(k);
}
/** ESA venta ya se resolvio (las otras del producto siguen). */
const soltarVenta = (serie, venta) => { if (_retenidas.has(clave(serie))) sacar(clave(serie), v => v === venta); };
/** Un reinicio del bot (las pruebas): la memoria se pierde; rearmarRetenidas la vuelve a armar desde la planilla. */
const olvidarRetenidas = () => { _retenidas.clear(); };

/** Al arrancar: rearma las retenidas desde los renglones marcados de VENTAS_*. Devuelve las hojas que NO se pudieron leer (sus retenidas no estan: hay que avisar).
 *  verificadas: las operaciones abiertas que un admin ya resolvio (ronda 11): su renglon marcado no retiene (al terminarla, su marca pasa a «verificado»). */
// Stryker disable next-line ArrayDeclaration: equivalente: un texto de relleno en lugar de [] no tiene id ni ts, así que ni op === o.id ni mismaHora(fecha, undefined) dan verdadero y ninguna venta se da por verificada
async function rearmarRetenidas(verificadas = []) {   // (verificadas: las decididas, lib/arranque.js)
  const sinLeer = [];
  for (const hoja of HOJAS) {
    const filas = await loadSheet(hoja).catch(e => { console.error(`[retenidas] no pude leer ${hoja}:`, e.message); return null; });
    if (!filas) { sinLeer.push(hoja); continue; }
    for (const f of filas) {
      const m = leerMarca(f.descripcion), fecha = horaDeCelda(f.fecha), op = String(f.id_operacion ?? '').trim();   // (op: el id de su operacion, si la pestana lo tiene)
      const deUnaVerificada = () => verificadas.some(o => (op ? op === o.id : mismaHora(fecha, o.ts) && clave(m.serie) === clave(serieDecidida(o))));
      if (m && !deUnaVerificada()) retenerVenta(m.serie, { ts: m.marca || fecha, fecha, ...(op ? { op } : {}), cantidad: m.cantidad, antes: m.antes, queda: m.queda, hoja, quien: f.operador });
    }
  }
  return sinLeer;
}

/** Al arrancar, ANTES de retomar (ronda 8, punto 2 del director): retiene el producto de cada operacion abierta que intento bajar un stock y no sabe si quedo
 *  (op.stock sin stockHecho). La DUDOSA queda como venta a verificar (la resuelve un admin con "Revisar venta", aunque su renglon todavia no este: S3); la otra,
 *  "abierta", hasta que su operacion se retome (lib/venta-operacion.js la suelta). ops: las operaciones anotadas en SESIONES; horaDe: la hora de su marca. */
//  (ronda 11) la que un admin ya resolvio (decidida) no se retiene. (ronda 12) la que tiene PROBADO que su stock bajo (stockProbado) tampoco; la que solo lo tiene
//  anotado por la hora, si (hasta que se retome; la de alguien que ya no esta la decide un admin con el numero: lib/operacion-ajena.js).
function retenerDeOperaciones(ops, horaDe) {
  for (const op of ops.filter(o => o.stock && !decidida(o) && !stockProbado(o))) {
    const { serie, cantidad, antes, queda, hoja, pisada } = op.stock;
    retenerVenta(serie, { ts: horaDe(op), fecha: op.ts, op: op.id, cantidad, antes, queda, hoja, quien: op.quien, abierta: !op.dudosa, ...(pisada ? { pisada } : {}) });
  }
}
/** La operacion `idOp` termino de mirar su stock: si el arranque retenia su producto como "abierta", lo suelta (una venta a verificar queda, y las de otras tambien). */
function soltarDeOperacion(idOp) {
  for (const k of [..._retenidas.keys()]) sacar(k, v => v.abierta && v.op === idOp);
}

// ── EL RENGLON DE ESA VENTA, POR SU NUMERO (ronda 16, (e) del director) ───────────────────────────────────────────────────────────────────────
const AMBIGUO = 'ambiguo';
/** ¿Son el mismo renglon de contenido (todo igual salvo su numero)? */
const igual = (a, b) => JSON.stringify({ ...a, _rowNum: 0 }) === JSON.stringify({ ...b, _rowNum: 0 });
/** De los renglones que son esa venta, LOS suyos: uno, o varios IGUALES (no hay nada que los distinga: r17, B1 -lo decidido va a TODOS-); varios DISTINTOS,
 *  AMBIGUO (no se elige); ninguno, null. `iguales`: cuando dos renglones son "el mismo". */
const elDe = (son, iguales = igual) => (!son.length ? null : son.every(f => iguales(f, son[0])) ? son : AMBIGUO);
/** La descripcion de un renglon marcado sin el "; bajar pedido por <admin>: STOCK decía N" de su marca (lo demas, igual). */
const sinElPedido = desc => String(desc).replace(/; bajar pedido por [^;()]*: STOCK decía -?\d+(?:\.\d+)?(\)\s*)$/, '$1');
/** Los dos renglones son el mismo salvo por lo que `quitar` saca del `campo` (la descripcion). UNA sola definicion de "el mismo renglon salvo ...": la usan las dos de abajo. */
const igualSalvo = (campo, quitar) => (a, b) => igual({ ...a, [campo]: quitar(a[campo]) }, { ...b, [campo]: quitar(b[campo]) });
/** ¿Son el mismo renglon salvo por el pedido de "Bajar" de su marca? (el 2.o punto del revisor de bot-node, 02/12/2026: dos renglones identicos y Google fallo en la escritura del
 *  pedido del segundo: el primero lo tiene y el segundo no, y siguen siendo la misma venta) */
const igualSalvoElPedido = igualSalvo('descripcion', sinElPedido);
const RE_VERIFICADA = /\(stock verificado por admin: [^()]*\)$/;
/** La descripcion con su marca -«⚠️ verificar stock...» o «stock verificado por admin...», lo que haya al final- cambiada por «(marcada)»; sin ninguna, tal cual (un renglon sin marca
 *  nunca queda igual a uno marcado: puede ser otra venta). */
const sinLaMarca = desc => recortada(desc).replace(RE_MARCA, '(marcada)').replace(RE_VERIFICADA, '(marcada)');
/** Los renglones de la misma venta, aunque a unos les falte el pedido: los que ya lo tienen, primero (de ahi sale el pedido que se muestra). Si dos tienen pedidos DISTINTOS
 *  (otro admin u otro numero), AMBIGUO: no se elige cual vale. */
function elDeLaVenta(son) {
  const x = elDe(son, igualSalvoElPedido);
  if (x === null || x === AMBIGUO) return x;
  const con = x.filter(f => leerMarca(f.descripcion).pedido);
  if (con.some(f => JSON.stringify(leerMarca(f.descripcion).pedido) !== JSON.stringify(leerMarca(con[0].descripcion).pedido))) return AMBIGUO;
  return [...con, ...x.filter(f => !con.includes(f))];
}
/** Escribe `valor` en la celda `campo` de ESE renglon (fila: como se leyo, con su numero), si en ese numero sigue estando el mismo renglon. true si quedo. */
const escribirEn = async (hoja, fila, campo, valor) => (await reescribirCelda(hoja, f => f._rowNum === fila._rowNum && igual(f, fila), campo, () => valor)) === true;
/** (r17, M1 y B1) Escribe `nuevo` en cada uno de esos renglones, SI el texto nuevo quedo como tiene que quedar (quedo(nuevo)): si no -la marca no se leeria-,
 *  'marca' (no se escribe nada). true si quedaron todos; false si alguno no (Google no contesto, o el renglon cambio). */
async function escribirSi(hoja, filas, campo, nuevo, quedo) {
  if (!quedo(nuevo)) return 'marca';
  for (const f of filas) if (!(await escribirEn(hoja, f, campo, nuevo))) return false;
  return true;
}
/** ¿Es el renglon marcado de la venta v (retenida) de ese producto? Por su id si los dos lo tienen; si no, por su hora y la cantidad de su marca. */
function esDeLaVenta(f, serie, v) {
  const m = leerMarca(f.descripcion);
  if (!m || clave(m.serie) !== clave(serie)) return false;
  return v.op && conId(f) ? String(f.id_operacion).trim() === v.op : mismaHora(f.fecha, v.fecha) && m.cantidad === v.cantidad;
}
/** El suyo entre los que son esa venta; si son varios distintos, desempata quien la vendio (dos ventas del mismo segundo de dos personas no se confunden). */
const elSuyo = (son, v) => { const x = elDeLaVenta(son); return x === AMBIGUO ? elDeLaVenta(son.filter(f => String(f.operador).trim() === v.quien)) || AMBIGUO : x; };
/** El renglon marcado de la venta v en VENTAS_* (primero en su hoja): { hoja, fila, filas } (filas: el y sus copias identicas); null si no esta (no tiene
 *  renglon, o lo borraron); undefined si no se pudo leer; AMBIGUO si hay varios distintos. */
async function renglonDe(serie, v) {
  const hojas = HOJAS.includes(v.hoja) ? [v.hoja, ...HOJAS.filter(h => h !== v.hoja)] : HOJAS;   // (primero la suya)
  for (const hoja of hojas) {
    const filas = await loadSheet(hoja).catch(e => { console.error(`[retenidas] no pude leer ${hoja}:`, e.message); return null; });
    if (!filas) return undefined;
    const son = elSuyo(filas.filter(f => esDeLaVenta(f, serie, v)), v);
    if (son) return son === AMBIGUO ? AMBIGUO : { hoja, fila: son[0], filas: son };
  }
  return null;
}
/** (ronda 16, (a)) Anota en ESE renglon (y sus copias identicas) el "Bajar" de un admin (por) con el stock que vio (n), ANTES de escribir el stock. true si
 *  quedo; false si no (Google); 'marca' si el texto nuevo no se leeria como pedido (r17, M1: no se escribe y el stock no se toca). */
async function anotarPedido(ren, por, n) {
  const descripcion = conPedido(ren.fila.descripcion, por, n);
  // (solo los que no lo tienen todavia: si una escritura anterior dejo a unos con el pedido y a otros no, se completa SOLO a los que faltan)
  const r = await escribirSi(ren.hoja, ren.filas.filter(f => f.descripcion !== descripcion), 'descripcion', descripcion, t => Boolean((leerMarca(t) || {}).pedido));
  if (r === true) { ren.filas = ren.filas.map(f => ({ ...f, descripcion })); ren.fila = ren.filas[0]; }   // (lo que dicen ahora: lo de despues lo compara con esto)
  return r;
}
/** La venta ya resuelta (r: lo que se decidio): en ESE renglon (y sus copias identicas: r17, B1), la marca pasa a «stock verificado por admin: ...» (asi un
 *  reinicio no la vuelve a retener). true si quedo; false si no se pudo (sigue retenida). */
const sacarMarca = async (ren, r) => (await escribirSi(ren.hoja, ren.filas, 'descripcion', conMarcaVerificada(ren.fila.descripcion, r), t => !leerMarca(t))) === true;
/** El renglon de la planilla que es `fila` (la que dio lib/alta-unica.js: la leida, con su numero; o la propia -sin numero- si un admin dijo "Si, ya esta"
 *  entre dos candidatos: entonces se busca, por su identidad). undefined si no se puede saber cual (no se pudo leer, o varios distintos). */
async function filaReal(hoja, fila, esEsta, iguales = igual) {
  if (fila._rowNum !== undefined) return [fila];
  // Stryker disable next-line ArrowFunction: equivalente: la lectura caída da null o undefined y lo único que se hace es preguntar si hay filas (filas ? ... : null), los dos cuentan como falso
  const filas = await loadSheet(hoja).catch(() => null);
  const real = filas ? elDe(filas.filter(esEsta), iguales) : null;
  return real && real !== AMBIGUO ? real : undefined;
}
/** El renglon de una venta que resolvio un admin ya estaba (escrito marcado «⚠️ verificar stock» antes): su marca pasa a «stock verificado por admin». true si
 *  quedo (o no tenia la marca); false si no se pudo (la operacion queda abierta y se reintenta: si no, un reinicio la volvia a retener). */
async function verificarRenglon(hoja, fila, esEsta, r) {
  const c = campoDe(hoja);
  // (el 6.o punto del revisor: si una escritura anterior dejo a unos renglones identicos verificados y a otros no, siguen siendo la misma venta: se completa SOLO a los que siguen marcados)
  const real = await filaReal(hoja, fila, esEsta, igualSalvo(c, sinLaMarca));
  if (!real) return false;
  const marcados = real.filter(f => leerMarca(f[c]));
  return !marcados.length || (await escribirSi(hoja, marcados, c, conMarcaVerificada(marcados[0][c], r), t => !leerMarca(t))) === true;   // (r17: en todos los identicos)
}
/** (ronda 14) El renglon de una venta que paso A VERIFICAR ya estaba SIN la marca (de un intento anterior en que su stock se dio por bajado, o el que un admin dijo
 *  "Si, ya esta" entre dos iguales): se le agrega, asi un reinicio la vuelve a retener (si no, el producto quedaba libre sin que nadie decidiera su stock).
 *  v: { serie, cantidad, antes, queda, marca }. true si quedo (o ya la tenia); false si no (se reintenta). (ronda 16, (e): en ESE renglon, por su numero) */
async function marcarRenglon(hoja, fila, esEsta, v) {
  const real = await filaReal(hoja, fila, esEsta), c = campoDe(hoja);
  if (!real) return false;
  return Boolean(leerMarca(real[0][c])) || escribirEn(hoja, real[0], c, conMarca(hoja, real[0], v)[c]);   // (una sola: la otra igual puede ser otra venta)
}

module.exports = { MARCA, AMBIGUO, decidida, stockProbado, conMarca, conVerificada, leerMarca, retenerVenta, ventaRetenida, ventasRetenidas, seriesRetenidas, soltarVenta, olvidarRetenidas, rearmarRetenidas, retenerDeOperaciones, soltarDeOperacion, renglonDe, anotarPedido, sacarMarca, verificarRenglon, marcarRenglon };
