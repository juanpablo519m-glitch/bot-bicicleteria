'use strict';

/** La hora de Argentina "dd-mm-aaaa hh:mm:ss" de dentro de seg segundos (ronda 8: la marca de una operacion que no puede repetir la hora que la fila ya tiene,
 *  lib/marca.js). */
function horaDentroDe(seg) {
  return new Date(new Date().getTime() + seg * 1000).toLocaleString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).split('/').join('-').replace(', ', ' ');
}
/** La hora de Argentina de ahora, "dd-mm-aaaa hh:mm:ss" (sin argumentos: se usa como fabrica de ids, lib/operacion.js). */
const now = () => horaDentroDe(0);

/** ¿Lo que dice esa celda es ESA hora de now() ("dd-mm-aaaa hh:mm:ss")? La planilla la puede devolver igual, con otras barras, o como fecha de Google (el numero de
 *  dias desde 30-12-1899: la hoja se lee sin formato). Es la marca de una operacion (ronda 5 del stock): la venta deja su hora en ultima_actualizacion de STOCK. */
function mismaHora(valor, ts) {
  const m = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(String(ts));
  if (!m) return false;
  // Stryker disable next-line StringLiteral: equivalente: sin valor, cualquier texto de reserva sin digitos da lo mismo: no es una fecha de Google y sus digitos quedan en '' (nunca iguales a los de la hora)
  const v = String(valor ?? '').trim();
  // Stryker disable next-line EqualityOperator: equivalente: la resta de dos fechas de Google en doble precision es multiplo de 2^-37 y 0,5/86400 no lo es: nunca da IGUAL, "<" y "<=" contestan lo mismo
  if (/^\d+\.\d+$|^\d{5}$/.test(v)) return Math.abs(Number(v) - (Date.UTC(+m[3], m[2] - 1, +m[1], +m[4], +m[5], +m[6]) / 86400000 + 25569)) < 0.5 / 86400;
  return v.replace(/\D/g, '') === m.slice(1).join('');
}

/** Lo contrario: la hora "dd-mm-aaaa hh:mm:ss" de lo que dice una celda (el texto tal cual, o la fecha de Google pasada a esa forma). Ronda 7: la venta a verificar
 *  se rearma al arrancar con la fecha de su renglon. */
function horaDeCelda(valor) {
  const v = String(valor ?? '').trim();
  if (!/^\d+\.\d+$|^\d{5}$/.test(v)) return v;
  const d = new Date(Math.round((Number(v) - 25569) * 86400) * 1000);
  const dos = x => String(x).padStart(2, '0');
  return `${dos(d.getUTCDate())}-${dos(d.getUTCMonth() + 1)}-${d.getUTCFullYear()} ${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}:${dos(d.getUTCSeconds())}`;
}

/** El tipo de un producto o de un movimiento como se compara ("Bicicleta " escrito a mano es "bicicleta"). EL UNICO LUGAR donde se normaliza (ronda 5). */
const tipoNormal = t => String(t ?? '').trim().toLowerCase();

const EMPTY_VALS = new Set(['-', 'n/n', 'n/a', '']);
const isEmpty = v => !v || EMPTY_VALS.has((v + '').toLowerCase().trim());

// "activo" en USUARIOS puede ser texto (TRUE/FALSE) o una casilla de Sheets, que llega como true/false.
// Antes se comparaba con 'TRUE'/'FALSE' exacto: un inactivo con casilla entraba igual y un admin con casilla
// no recibia los avisos. Solo un "no" explicito desactiva (vacio = activo, como ya pasaba para entrar).
const NO_ACTIVO = new Set(['FALSE', 'FALSO', 'NO', '0']);
// Stryker disable next-line StringLiteral: equivalente: sin la casilla, '' y cualquier otro texto de reserva que no sea "no" dan lo mismo (activo)
const estaActivo = u =>!NO_ACTIVO.has(String(u?.activo ?? '').trim().toUpperCase());

function norm(s) {
  return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
}
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({length: m+1}, (_,i) => Array.from({length: n+1}, (_,j) => i||j));
  for (let i=1;i<=m;i++) for (let j=1;j<=n;j++)
    dp[i][j] = a[i-1]===b[j-1] ? dp[i-1][j-1] : 1+Math.min(dp[i-1][j],dp[i][j-1],dp[i-1][j-1]);
  return dp[m][n];
}
function fuzzy(query, target) {
  const q = norm(query), t = norm(target);
  if (!q) return false;
  if (t.includes(q)) return true;
  if (q.length < 3) return false;
  // Stryker disable next-line Regex: equivalente: con /\s/ los espacios seguidos dejan palabras vacias, y una palabra vacia nunca calza (q tiene 3 letras o mas: su distancia a '' es q.length, mayor que el tope)
  return t.split(/\s+/).some(w => levenshtein(q,w) <= Math.max(1, Math.floor(q.length/3)));
}

function normalizarCampos(p) {
  let modelo = (p.modelo || '').trim();
  let rodado = isEmpty(p.rodado) ? '' : String(p.rodado);
  let talle  = isEmpty(p.talle)  ? '' : String(p.talle);
  if (!rodado) {
    const mRod = modelo.match(/\bR(\d+(?:\.\d+)?)\b/i);
    if (mRod) { rodado = mRod[1]; modelo = modelo.replace(mRod[0], '').trim(); }
  }
  if (!talle) {
    const mTalle = modelo.match(/\b(\d+(?:\.\d+)?)[""]\s*$/);
    if (mTalle) { talle = mTalle[1]; modelo = modelo.replace(mTalle[0], '').trim(); }
  }
  return { modelo, rodado, talle };
}

// "Marca Modelo R27.5 ...": el nombre de un producto con el rodado UNA sola vez. Si el modelo ya lo dice ("Loki R27.5") y la columna rodado tambien, no se repite
// (normalizarCampos solo lo saca del modelo cuando la columna esta vacia: con las dos cosas cargadas salia "Loki R27.5 R27.5".) Devuelve el nombre ("Marca Modelo", sin huecos
// si falta la marca o el modelo) y el rodado aparte, siempre como "27.5".
function nombreYRodado(p) {
  const n = normalizarCampos(p);
  return { nombre: [p.marca, n.rodado ? sinRodado(n.modelo, n.rodado) : n.modelo].filter(Boolean).join(' '), rodado: n.rodado };
}
// Saca del modelo el rodado que ya dice la columna: "R29", "r29" o "R 29" con espacio; "29.0" cuenta como 29 (los numeros se comparan como numeros). Una "R" suelta, sin numero, o
// con otro numero, es del modelo.
function sinRodado(modelo, rodado) {
  const mismo = x => Number(x) === Number(rodado);
  const palabras = modelo.split(/\s+/), sobrevive = [];
  for (let i = 0; i < palabras.length; i++) {
    const pegado = /^R(\d+(?:\.\d+)?)$/i.exec(palabras[i]);
    if (pegado && mismo(pegado[1])) continue;
    if (/^R$/i.test(palabras[i]) && /^\d+(?:\.\d+)?$/.test(palabras[i + 1]) && mismo(palabras[i + 1])) { i++; continue; }
    sobrevive.push(palabras[i]);
  }
  return sobrevive.join(' ');
}
// "Marca Modelo R27.5" entero, con el rodado una sola vez.
function nombreProducto(p) {
  const { nombre, rodado } = nombreYRodado(p);
  return [nombre, rodado && 'R' + rodado].filter(Boolean).join(' ');
}

/** El texto listo para ir dentro de un mensaje de Telegram con HTML: &, < y > escapados (un modelo o un nombre con <b> no rompe el mensaje ni se mete como formato). La UNICA funcion de escape del bot. */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * La lista de productos (vista previa de una factura) para Telegram: el encabezado y un renglon ENTERO por producto, todo con el texto escapado. Si no entra en `tope` letras se dejan los
 * renglones que entran y se avisa "...y mas": se corta ENTRE renglones, nunca en el medio de una entidad (&amp;) ni de una etiqueta (</b>), que Telegram rechaza con "can't parse entities".
 */
function listaDeProductos(encabezado, productos, tope) {
  let texto = encabezado, quedan = productos.length;
  for (let i = 0; i < productos.length; i++) {
    const p = productos[i];
    const renglon = `${i + 1}. <b>${esc(`${p.marca} ${p.modelo}`.trim())}</b> (${esc(p.tipo)})${p.rodado ? ' R' + esc(p.rodado) : ''}\n   ${esc(p.cantidad)}u × $${esc(p.precio_unitario)}\n\n`;
    if (texto.length + renglon.length > tope) break;
    texto += renglon;
    quedan--;
  }
  return quedan ? texto + '\n<i>...y más</i>\n\n' : texto;
}

/** ["1", "3", "4"] -> "1, 3 y 4". */
const enLista = (n) => [n.slice(0, -1).join(', '), n[n.length - 1]].filter(Boolean).join(' y ');

module.exports = { listaDeProductos, enLista, esc, now, horaDentroDe, mismaHora, horaDeCelda, tipoNormal, EMPTY_VALS, isEmpty, estaActivo, norm, levenshtein, fuzzy, normalizarCampos, nombreYRodado, nombreProducto };
