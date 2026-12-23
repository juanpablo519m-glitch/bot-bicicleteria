'use strict';
const axios  = require('axios');
const crypto = require('crypto');
const { SHEET_ID, SHEETS_BASE, SA, GOOGLE_OAUTH, DRIVE_FOTOS, DRIVE_FACTURAS, ADMIN_ID, RECARGO_PROVEEDOR, round5000, normCod } = require('./config');
const { norm, levenshtein } = require('./utils');
const { conApodos, esApodo, filasDe } = require('./serie-repetida');

// ── LOS REINTENTOS DE GOOGLE (01/11/2026) ──────────────────────────────────────────────────────────────────────────────
// Hasta ese dia el bot no reintentaba nada: un "esperá" de Google (429, el limite por minuto) o una falla momentanea suya (500 "Internal
// error", 503, un 502/504, o una respuesta que no llego a tiempo) dejaba sin hacer esa lectura o escritura. Ahora:
//  - 429: espera 10, 20 y 30 s y repite (cubre el minuto entero);
//  - la falla momentanea: repite a los 2 y 6 s (sin respuesta, una sola vez), SOLO lo que se puede repetir sin riesgo: leer (GET) y escribir
//    valores (PUT de /values/, values:batchUpdate, values:batchClear), que dejan lo mismo si van dos veces. Lo que agrega (append, insertar
//    filas, subir un archivo a Drive) no: si Google lo hizo y la respuesta se perdio, se duplicaria.
// Solo los pedidos a Google (googleapis.com): Telegram y lo demas siguen como estaban. Es la MISMA regla que bot-pandora/lib/sheets.js: son
// dos programas en dos repos (este es publico) y no comparten codigo; tests/sheets.test.js la controla aca.
const ESPERAS_PASAJERA = [2000, 6000];
const esDeGoogle = (c) => /googleapis\.com\//.test(String(c && c.url));   // (sin url queda "undefined": no coincide)
function esFallaPasajera(e) {
  const st = e && e.response && e.response.status;
  if (st) return [500, 502, 503, 504].includes(st);
  return /timeout|ECONNRESET|ETIMEDOUT|ECONNABORTED|socket hang up|EAI_AGAIN/i.test(`${e && e.code} ${e && e.message}`);   // (lo que falta queda "undefined": no coincide)
}
function sePuedeRepetir(c) {
  const m = String((c && c.method) || 'get').toLowerCase(), u = String(c && c.url);   // (sin url queda "undefined": no coincide con ninguna ruta)
  return m === 'get' || (m === 'post' && /\/values:batch(Update|Clear)(\?|$)/.test(u)) || (m === 'put' && /\/values\//.test(u));
}
/** Cuanto esperar antes de repetir (ms), o null si no se repite. c: el pedido (con _reintentos y _pasajeras ya llevados). Pura. */
function esperaGoogle(e, c) {
  if (!esDeGoogle(c)) return null;
  if (e && e.response && e.response.status === 429) return (c._reintentos || 0) < 3 ? 10000 * ((c._reintentos || 0) + 1) : null;
  const n = c._pasajeras || 0, max = e && e.response ? ESPERAS_PASAJERA.length : 1;
  return n < max && esFallaPasajera(e) && sePuedeRepetir(c) ? ESPERAS_PASAJERA[n] : null;
}
axios.interceptors.response.use(null, async (e) => {
  const c = (e && e.config) || {};
  const ms = esperaGoogle(e, c);
  if (ms === null) throw e;
  if (e.response && e.response.status === 429) c._reintentos = (c._reintentos || 0) + 1; else c._pasajeras = (c._pasajeras || 0) + 1;
  console.log(`[sheets] Google ${e.response && e.response.status === 429 ? 'pidio esperar (limite por minuto)' : `fallo un momento (${e.response ? e.response.status : e.code || e.message})`}: reintento en ${ms / 1000} s`);
  await new Promise((r) => setTimeout(r, ms));
  return axios(c);
});

// ── Google Auth (JWT manual) ───────────────────────────────────────────────────
const _tokenCache = {};
async function getToken(scope = 'https://www.googleapis.com/auth/spreadsheets') {
  const cached = _tokenCache[scope];
  if (cached && cached.expiresAt > Date.now() + 60000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const hdr = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const cls = Buffer.from(JSON.stringify({
    iss: SA.client_email, scope,
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600, iat: now
  })).toString('base64url');
  const input = `${hdr}.${cls}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(input);
  const sig = signer.sign(SA.private_key).toString('base64url');
  const jwt = `${input}.${sig}`;
  const r = await axios.post('https://oauth2.googleapis.com/token',
    new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: TOPE_MS }
  );
  _tokenCache[scope] = { token: r.data.access_token, expiresAt: Date.now() + 3500000 };
  return _tokenCache[scope].token;
}

// ── Subir una foto al Drive de Juan Pablo ──────────────────────────────────────
// Antes pasaba por n8n; desde el 31/10/2026 sube el bot directo con el permiso de SU cuenta
// (ver GOOGLE_OAUTH en config.js: por qué cambió y por qué el permiso vive en las variables).
// Devuelve el link para ver el archivo, o null si no se pudo (el que llama ya contempla null:
// la foto se guarda igual con la referencia de Telegram).
let _oauthCache = null;
async function tokenUsuario() {
  if (_oauthCache && _oauthCache.expiresAt > Date.now() + 60000) return _oauthCache.token;
  const { client_id, client_secret, refresh_token } = GOOGLE_OAUTH;
  if (!client_id || !client_secret || !refresh_token) {
    throw new Error('falta el permiso de Google (GOOGLE_OAUTH_CLIENT_ID / _SECRET / _REFRESH en las variables del servicio)');
  }
  const r = await axios.post('https://oauth2.googleapis.com/token',
    new URLSearchParams({ client_id, client_secret, refresh_token, grant_type: 'refresh_token' }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: TOPE_MS });
  _oauthCache = { token: r.data.access_token, expiresAt: Date.now() + 3500000 };
  return _oauthCache.token;
}

// SUBE LOS BYTES que le dan (C9, 21/12/2026: ya no baja nada ni conoce la direccion de Telegram, que lleva el token del bot: la bajada es una sola, bajarDeTelegram
// de lib/telegram.js, y los mismos bytes van a Groq y a Drive). `archivo` es un Buffer o la PROMESA de uno: la foto de un producto se la pasa sin esperarla, y si
// la bajada falla cae en el mismo aviso de abajo (una foto que no quedo en Drive).
async function uploadToDrive(archivo, fileName, mimeType) {
  try {
    archivo = await archivo;
    const token = await tokenUsuario();
    const carpeta = String(fileName).startsWith('producto_') ? DRIVE_FOTOS : DRIVE_FACTURAS;
    const tipo = mimeType || 'image/jpeg';

    // subida multipart: primero los datos del archivo, después el archivo
    const lim = `bici${Date.now().toString(36)}`;
    const meta = JSON.stringify({ name: fileName, parents: [carpeta] });
    const cuerpo = Buffer.concat([
      Buffer.from(`--${lim}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${lim}\r\nContent-Type: ${tipo}\r\n\r\n`),
      archivo,
      Buffer.from(`\r\n--${lim}--`),
    ]);
    const up = await axios.post(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
      cuerpo,
      { headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${lim}` }, timeout: 60000, maxBodyLength: Infinity });

    // que se pueda ver con el link, como hacía n8n (si esto falla, el archivo igual quedó subido)
    try {
      await axios.post(`https://www.googleapis.com/drive/v3/files/${up.data.id}/permissions`,
        { role: 'reader', type: 'anyone' }, { headers: { Authorization: `Bearer ${token}` }, timeout: TOPE_MS });
    } catch (e) { console.error('[drive upload] subió pero no pude darle link público:', e.message); }

    return up.data.webViewLink || `https://drive.google.com/file/d/${up.data.id}/view`;
  } catch (e) {
    const motivo = e.response?.data?.error?.message || e.response?.data?.error_description || e.message;
    console.error('[drive upload]', motivo);
    avisarFalloDrive(motivo, String(fileName).startsWith('producto_') ? 'foto' : 'factura');
    return null;
  }
}

// EL AVISO QUE FALTABA. Esto fallo EN SILENCIO desde abril hasta el 31/10/2026 (siete meses): el
// permiso de n8n estaba vencido, la foto no se guardaba en Drive y nadie se enteraba, porque el bot
// sigue andando igual. Ahora avisa: UNA vez por dia (el dia de Argentina: el contenedor esta en UTC y
// hasta el 01/11/2026 el "dia" cambiaba a las 21 h), para no molestar si se repite, y sin frenar nada
// (si el aviso falla, se calla). Lo que dice depende de que fallo: la FOTO de un producto queda igual
// en el bot (la de Telegram), pero la FACTURA de un proveedor no queda guardada en ningun lado.
const diaArgentina = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(d);
const TEXTO_FALLO_DRIVE = {
  foto: '⚠️ <b>La foto no se guardó en Drive</b>\n\nEn el bot quedó igual (se ve en la ficha del producto), pero el respaldo en Drive no se pudo crear.',
  factura: '⚠️ <b>La factura no se guardó en Drive</b>\n\nLa carga de los productos sigue igual, pero la factura NO quedó guardada en ningún lado: guardala vos o mandala de nuevo cuando se arregle.',
};
const _avisosDrive = new Set();   // "AAAA-MM-DD|foto" / "AAAA-MM-DD|factura": uno de cada uno por dia
function avisarFalloDrive(motivo, que, ahora = new Date()) {   // (que: "foto" o "factura"; su unico llamador, uploadToDrive, siempre lo dice)
  const clave = `${diaArgentina(ahora)}|${que}`;
  if (_avisosDrive.has(clave) || !ADMIN_ID) return;
  _avisosDrive.add(clave);
  try {
    const { tgSend } = require('./telegram');      // adentro, para no enredar quien carga a quien
    tgSend(ADMIN_ID, `${TEXTO_FALLO_DRIVE[que]}\n\nMotivo: <code>${String(motivo).slice(0, 200).replace(/[<>&]/g, ' ')}</code>\n\nSi dice que el permiso venció, hay que volver a darlo.`)
      .catch(() => {});
  } catch (e) { console.error('[drive upload] tampoco pude avisar:', e.message); }
}

// Prefija con ' valores que Sheets (locale es_AR) confundiría como fechas (ej: 27.5 → 27 de mayo)
// o como fórmulas: un texto que empieza con =, + o @ (ej: el teléfono +54 9 11... quedaba como número o #ERROR!)
// o un numero con ceros adelante (ronda 7 del stock: la serie "0045" quedaba como el numero 45 y el bot no reconocia su propio producto al releerlo)
const _DATE_LIKE = /^\d{1,2}[./]\d{1,2}$/;
const _FORMULA_LIKE = /^[=+@]/;
const _CEROS_ADELANTE = /^0\d+$/;
function safeVal(v) {
  const s = String(v ?? '');
  return _DATE_LIKE.test(s) || _FORMULA_LIKE.test(s) || _CEROS_ADELANTE.test(s) ? `'${s}` : s;
}

// ── Escrituras en orden ────────────────────────────────────────────────────────
// Las escrituras van en segundo plano (el usuario no las espera), pero de a una por hoja: si salían dos
// juntas, las dos leían la misma "primera fila libre" y la segunda pisaba a la primera (se perdían productos
// de COMPRAS, ventas y filas de HISTORIAL). Cada pedido tiene tope de tiempo: uno colgado no frena la cola.
const TOPE_MS = 20000;
const _colas = {};
const _gen = {};   // la ULTIMA escritura que entro a la cola de cada hoja (un simbolo nuevo por escritura): la recarga compara si cambio, para no pisar el cache
function encolar(hoja, trabajo) {
  _gen[hoja] = Symbol();
  const p = (_colas[hoja] || Promise.resolve()).then(trabajo);
  _colas[hoja] = p.catch(() => {});
  return p;
}
const escriturasPendientes = () => Promise.all(Object.values(_colas));
const opciones = token => ({ headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, timeout: TOPE_MS });
const colLetra = i => String.fromCharCode(65 + i);   // 0 -> A (ninguna hoja pasa de 26 columnas)

// ── Headers de cada hoja ───────────────────────────────────────────────────────
const HEADERS = {
  SESIONES:               ['telegram_id','estado','datos','ts'],
  USUARIOS:               ['telegram_id','nombre','rol','activo','fecha_alta'],
  // COMO ESTA LA PLANILLA REAL (leida por el director el 24/11/2026): A..S, con R y S que REPITEN motivo_rechazo y notas_aprobador (P y Q). El bot escribe y lee
  // SIEMPRE la PRIMERA (P y Q: ver primeraVez); lo de R/S se lee solo de respaldo, si P/Q estan vacias (la fila 3 tiene un motivo escrito en R). Las escrituras
  // normales van A:S; stock_antes va APARTE, en T (POR_POSICION).
  MOVIMIENTOS_PENDIENTES: ['id_movimiento','tipo','estado','id_producto','numero_serie','cantidad','descripcion_movimiento','referencia_doc','hash_duplicado','telegram_id_operador','nombre_operador','telegram_id_aprobador','nombre_aprobador','fecha_creacion','fecha_aprobacion','motivo_rechazo','notas_aprobador','motivo_rechazo','notas_aprobador'],
  STOCK:                  ['tipo','marca','modelo','numero_serie','ubicacion','stock_actual','stock_minimo','estado_unidad','precio_costo','precio_max','precio_min','rodado','talle','fecha_ingreso','ultima_actualizacion','ficha_tecnica','foto_url','color','codigo_proveedor'],
  HISTORIAL:              ['id_movimiento','tipo','estado','id_producto','cantidad','referencia_doc','telegram_id_operador','nombre_operador','telegram_id_aprobador','nombre_aprobador','fecha_creacion','fecha_aprobacion','motivo_rechazo','notas_aprobador'],
  FACTURAS:               ['id_factura','nombre','domicilio','dni_cuit','tipo','descripcion_producto','precio_venta','fecha','forma_pago','numero_serie','mail','telefono','factura_realizada'],
  VENTAS_ACCESORIOS:      ['fecha','nombre','descripcion','precio','forma_pago','operador','factura_realizada'],
  VENTAS_BICICLETAS:      ['fecha','nombre','descripcion','precio','forma_pago','operador','factura_realizada'],
  COMPRAS:                ['fecha','tipo','marca','modelo','cantidad','precio_unitario','rodado','talle','ubicacion','foto_drive','codigo_proveedor','estado','color'],
};

// Columnas que el bot lee y escribe SIEMPRE POR SU POSICION, con cualquier titulo (o ninguno) arriba, y APARTE de las escrituras normales (escribirAparte):
// stock_antes, en T (indice 19) de MOVIMIENTOS_PENDIENTES = el stock del producto cuando empezo la aprobacion (fase 1, "aprobando"; lib/aprobacion.js).
const POR_POSICION = { MOVIMIENTOS_PENDIENTES: { stock_antes: 19 } };
// Columnas que se escriben SOLO si la pestana las tiene (su titulo en la fila 1, justo despues de las de HEADERS): id_operacion en H de VENTAS_* (ronda 7 del stock:
// el id unico de la operacion que hizo la venta). La planilla real todavia NO la tiene (lo decide el): sin ella el bot escribe A..G como siempre y reconoce su
// renglon por la hora, el operador, el cliente y la descripcion; el dia que H1 diga "id_operacion", la llena sola y lo reconoce por el id.
// Ronda 8 ("UN NOMBRE PROPIO"): tambien en T de STOCK (la marca de la ultima operacion que escribio esa fila: lib/marca.js) y en N de COMPRAS (lib/compras.js).
const OPCIONALES = { VENTAS_ACCESORIOS: ['id_operacion'], VENTAS_BICICLETAS: ['id_operacion'], STOCK: ['id_operacion'], COMPRAS: ['id_operacion'] };
const _titulos = {};   // (la fila 1 de cada hoja, la ultima vez que se leyo: upsertRow y ordenar STOCK escriben las opcionales que la pestana tiene)
/** Las columnas que se escriben en esa hoja, segun su fila de titulos: las de HEADERS y, de las opcionales, las que la pestana tiene (las demas, null). */
function columnasDe(hoja, titulos) {
  const base = HEADERS[hoja];
  const opcionales = OPCIONALES[hoja];
  // (sin su fila de titulos queda "undefined": no es el nombre de ninguna opcional)
  const extra = !opcionales ? [] : opcionales.map((c, k) => (String(titulos?.[base.length + k]).trim() === c ? c : null));
  while (extra.length && extra[extra.length - 1] === null) extra.pop();
  return [...base, ...extra];
}
// UNA SOLA DEFINICION de "la pestana tiene la columna" (ronda 9, hallazgo 1 del revisor r8: el lector la aceptaba en cualquier columna y el escritor solo en su
// lugar; con id_operacion en U de STOCK o en I de VENTAS el bot no la escribia, no la encontraba y descontaba y anotaba DOS veces): la de columnasDe. loadSheet lee
// una opcional SOLO en su lugar; en otro lado no la lee (lib/marca.js conColumna mira si la fila la tiene) y lo deja en el registro una vez por columna.
const _avisadas = new Set();
/** Los titulos de la fila 1 como los lee el bot: una opcional, solo en el lugar de columnasDe (con su nombre sin espacios); en otro lado, null (no se lee). */
function titulosQueLee(hoja, titulos) {
  const opcionales = OPCIONALES[hoja];
  if (!opcionales) return titulos;   // (las hojas sin opcionales, como las de afuera de HEADERS, tal cual)
  const cols = columnasDe(hoja, titulos);
  return titulos.map((h, i) => {
    const t = String(h).trim();
    if (!opcionales.includes(t)) return h;
    if (cols[i] === t) return t;
    if (!_avisadas.has(`${hoja}!${i}`)) {
      _avisadas.add(`${hoja}!${i}`);
      console.warn(`[columnas] ${hoja} tiene el titulo ${t} en la columna ${colLetra(i)}: el bot la usa solo en ${colLetra(HEADERS[hoja].length + opcionales.indexOf(t))} (justo despues de las suyas); esa no la lee ni la escribe.`);
    }
    return null;
  });
}
/** ¿Es la PRIMERA columna con ese titulo? Con un titulo repetido el bot escribe solo en la primera (las otras, null: Google no las toca). */
const primeraVez = (hdrs, h, i) => hdrs.indexOf(h) === i;

const CACHE_KEY = {
  USUARIOS: 'usuarios', SESIONES: 'sesiones',
  STOCK: 'stock', MOVIMIENTOS_PENDIENTES: 'movimientos', FACTURAS: 'facturas',
};

// ── Cache en memoria ───────────────────────────────────────────────────────────
const cache = { usuarios: [], sesiones: [], stock: [], movimientos: [], facturas: [], _catalogo: [] };
const state = { cacheReady: false, sesionesCargadas: false };
// (ronda 10, Q1 del revisor r9) si la ULTIMA recarga pudo leer USUARIOS: el arranque (lib/arranque.js) no retoma nada sin saber quien es quien.
let _usuariosLeidos = false;
const usuariosLeidos = () => _usuariosLeidos;

async function loadSheet(name) {
  const token = await getToken();
  // con tope: una lectura colgada dejaba la recarga "en curso" para siempre y el cache no se actualizaba mas
  const r = await axios.get(`${SHEETS_BASE}/${SHEET_ID}/values/${name}!A:Z?valueRenderOption=UNFORMATTED_VALUE`,
    opciones(token));
  const rows = r.data.values;
  if (!rows) return [];   // una hoja vacia: Google no manda "values"
  const [enPlanilla, ...datos] = rows;
  _titulos[name] = enPlanilla;
  if (!datos.length) return [];   // (con solo el encabezado, o ninguno -values: []-, no hay datos; sin esto, titulosQueLee tira con titulos undefined)
  const posiciones = Object.entries(POR_POSICION[name] || {});
  const titulos = titulosQueLee(name, enPlanilla);
  const filas = datos.map((row, idx) => {
    if (!row) row = [];
    const obj = { _rowNum: idx + 2 };
    // Un titulo REPETIDO: manda la primera columna; la siguiente solo si la primera esta vacia (respaldo: no se pierde lo escrito en la repetida)
    titulos.forEach((h, i) => { if (h !== null && (!Object.prototype.hasOwnProperty.call(obj, h) || obj[h] === '')) obj[h] = row[i] != null ? String(row[i]) : ''; });
    for (const [campo, i] of posiciones) obj[campo] = row[i] != null ? String(row[i]) : '';   // (por su posicion, diga lo que diga su titulo)
    return obj;
  });
  return name === 'STOCK' ? conApodos(filas) : filas;   // (dos productos con la misma serie: cada fila con su apodo)
}

let _cacheRefreshing = false;
async function refreshCache() {
  if (_cacheRefreshing) return;
  _cacheRefreshing = true;
  try {
    // Esperar las escrituras en curso: si no, se recargaba la planilla vieja y por unos segundos el bot
    // "olvidaba" una venta o una aprobación recién hecha (y podía vender dos veces la misma bici).
    await escriturasPendientes();
    const genAntes = { ..._gen };
    // SESIONES se lee una sola vez (después manda el cache), pero hasta que cargue bien: si fallaba en el
    // primer intento no se volvía a leer nunca y cada usuario terminaba con una fila duplicada.
    const [rUsuarios, rSesiones, rStock, rMovimientos, rFacturas, rCatalogo] = await Promise.allSettled([
      loadSheet('USUARIOS'), state.sesionesCargadas ? null : loadSheet('SESIONES'), loadSheet('STOCK'),
      loadSheet('MOVIMIENTOS_PENDIENTES'), loadSheet('FACTURAS'), loadSheet('CATALOGO_PROVEEDORES'),
    ]);
    // Si mientras se leia entro una escritura a esa hoja, lo leido puede no tenerla todavia: se deja el cache
    // como esta (ya la tiene) y se relee en la proxima recarga. Si no, una venta recien hecha "volvia atras".
    const usar = (hoja, r) => {
      if (r.status === 'rejected') { console.error(`[cache] ${hoja} falló:`, r.reason?.message); return false; }
      if (_gen[hoja] !== genAntes[hoja]) { console.log(`[cache] ${hoja}: hubo una escritura durante la lectura, se relee en la próxima`); return false; }
      cache[CACHE_KEY[hoja]] = r.value;
      return true;
    };
    usar('USUARIOS', rUsuarios);
    _usuariosLeidos = rUsuarios.status === 'fulfilled';
    if (!state.sesionesCargadas && usar('SESIONES', rSesiones)) state.sesionesCargadas = true;
    const stockNuevo = usar('STOCK', rStock);
    usar('MOVIMIENTOS_PENDIENTES', rMovimientos);
    usar('FACTURAS', rFacturas);
    if (rCatalogo.status    === 'fulfilled') cache._catalogo   = rCatalogo.value;
    else console.error('[cache] CATALOGO_PROVEEDORES falló:', rCatalogo.reason?.message);
    state.cacheReady = true;
    console.log(`[cache] users:${cache.usuarios.length} stock:${cache.stock.length} movs:${cache.movimientos.length} facts:${cache.facturas.length}`);
    // Auto-corregir estados inconsistentes. Solo filas con producto: antes escribia "vendido" en las filas
    // vacias (stock vacio = 0) y esas filas quedaban "ocupadas" con basura.
    if (stockNuevo) for (const p of cache.stock) {
      if (!(p.numero_serie || p.marca)) continue;
      const stk = Number(p.stock_actual) || 0;
      const estado = String(p.estado_unidad).toLowerCase();   // (sin estado queda "undefined": no es "vendido", igual que el vacio)
      let nuevoEstado = null;
      if (stk > 0 && estado === 'vendido') nuevoEstado = 'disponible';
      else if (stk === 0 && estado !== 'vendido') nuevoEstado = 'vendido';
      if (!nuevoEstado) continue;
      if (filasDe(cache.stock, p.numero_serie).length > 1) continue;   // (dos filas iguales con la misma serie: no se sabe cual es; insistir le escribia a Google en cada recarga)
      console.log(`[fix-estado] ${p.numero_serie} stock=${stk} → ${nuevoEstado}`);
      // Por la cola y buscando la fila real del producto (pudieron ordenar STOCK desde que se leyo)
      if (p.numero_serie) { upsertRow('STOCK', { numero_serie: p.numero_serie, estado_unidad: nuevoEstado }, 'numero_serie'); continue; }
      p.estado_unidad = nuevoEstado;
      const fila = p._rowNum;
      encolar('STOCK', async () => {
        const token = await getToken();
        await axios.put(`${SHEETS_BASE}/${SHEET_ID}/values/STOCK!H${fila}?valueInputOption=RAW`, { values: [[nuevoEstado]] }, opciones(token));
      }).catch(e => console.error('[fix-estado]', p.marca, e.message));
    }
  } catch (e) { console.error('[cache] refresh error:', e.message); }
  finally { _cacheRefreshing = false; }
}

// Una casilla destildada (FALSE) cuenta como vacia: hay hojas con casillas pre-cargadas hacia abajo.
const celdaVacia = c => c === '' || c == null || String(c).trim().toUpperCase() === 'FALSE';   // (el false de verdad tambien: String(false) es "false")
const filaVacia = row => !row || row.every(celdaVacia);

// Primera fila sin NINGUN dato. Antes miraba solo la columna A y pisaba productos con el "tipo" vacio.
// Se llama siempre desde la cola de la hoja (dos a la vez veian la misma fila libre y una pisaba a la otra).
// Devuelve { fila, titulos } (titulos: la fila 1, para las columnas opcionales).
async function primeraFilaLibre(hoja, token) {
  const endCol = colLetra(HEADERS[hoja].length + (OPCIONALES[hoja] || []).length - 1);
  const r = await axios.get(`${SHEETS_BASE}/${SHEET_ID}/values/${hoja}!A:${endCol}?valueRenderOption=UNFORMATTED_VALUE`, opciones(token));
  const filas = r.data.values;   // (una hoja vacia: Google no manda "values")
  // La primera fila libre desde la 2. Pasada la ultima, la fila que no existe cuenta como vacia: es la que sigue al final (o la 2 si no hay ninguna).
  let i = 1;
  while (!filaVacia(filas?.[i])) i++;
  return { fila: i + 1, titulos: filas?.[0] };
}
async function escribirFilaNueva(hoja, data, token) {
  const { fila, titulos } = await primeraFilaLibre(hoja, token);
  const hdrs = columnasDe(hoja, titulos);
  await axios.put(
    `${SHEETS_BASE}/${SHEET_ID}/values/${hoja}!A${fila}:${colLetra(hdrs.length - 1)}${fila}?valueInputOption=USER_ENTERED`,
    { values: [hdrs.map((h, i) => (h !== null && primeraVez(hdrs, h, i) ? safeVal(data[h]) : null))] }, opciones(token)
  );
  return fila;
}

// Fila REAL de esa clave en este momento: alguien pudo ordenar o borrar filas a mano desde que se leyo el
// cache, y escribir en el numero viejo pisaba OTRO producto. null si ya no esta.
// En STOCK, una serie que esta en mas de una fila no dice cual es: null (no se escribe). El apodo de una repetida (lib/serie-repetida.js) se busca por lo que es.
async function filaDeClave(hoja, col, clave, filaCache, token) {
  const c = colLetra(col);
  const r = await axios.get(`${SHEETS_BASE}/${SHEET_ID}/values/${hoja}!${c}:${c}?valueRenderOption=UNFORMATTED_VALUE`, opciones(token));
  const filas = r.data.values;   // (una hoja vacia: Google no manda "values")
  const esLaClave = f => f?.[0] != null && String(f[0]).trim() === clave;
  if (hoja === 'STOCK') {
    if (filas?.filter((f, j) => j > 0 && esLaClave(f)).length > 1) return null;
    if (esApodo(clave) && !filas?.some(esLaClave)) {
      const suyas = filasDe(await loadSheet('STOCK'), clave);
      return suyas.length === 1 ? suyas[0]._rowNum : null;
    }
  }
  if (filaCache > 1 && esLaClave(filas?.[filaCache - 1])) return filaCache;
  const i = filas?.findIndex((f, j) => j > 0 && esLaClave(f)) ?? -1;   // (la primera fila es el encabezado: no cuenta)
  return i + 1 || null;   // findIndex da -1 si no esta: sumando 1 queda 0, y 0 es "ya no esta"
}

// `esperar`: en vez de dejar la escritura en segundo plano, espera a que termine y dice si SALIO (true) o no (false). Lo usa la aprobacion de un movimiento:
// no puede decirle al admin "Stock actualizado" sin saber si Google lo escribio (auditoria del stock, 24/11/2026). Sin `esperar`, todo como siempre.
async function appendRow(sheetName, data, { esperar = false } = {}) {
  const ck = CACHE_KEY[sheetName];
  let enCache = null;
  if (ck) {
    // numero de fila provisorio: el real se sabe recien al escribir (puede caer en un hueco del medio)
    const maxRow = cache[ck].reduce((m, r) => Math.max(m, r._rowNum), 1);
    enCache = { ...data, _rowNum: maxRow + 1 };
    cache[ck].push(enCache);
  }
  const escritura = encolar(sheetName, async () => {
    const fila = await escribirFilaNueva(sheetName, data, await getToken());
    if (enCache) enCache._rowNum = fila;   // si no, un cambio posterior iba a la fila provisoria y la duplicaba
    return true;
  }).catch(e => {
    console.error('[bg append]', sheetName, e.message);
    // (esperando: el que llama dice que no salio, asi que el cache no se queda con una fila que la planilla no tiene)
    if (enCache && esperar) cache[ck].splice(cache[ck].indexOf(enCache), 1);
    return false;
  });
  if (esperar) return escritura;
}

// Actualiza la fila de esa clave. Devuelve false si no hay tal fila (no escribe nada). Con `esperar` (ver appendRow), true recien cuando Google la escribio.
async function upsertRow(sheetName, data, keyField, { esperar = false } = {}) {
  const hdrs  = HEADERS[sheetName];
  const col   = hdrs ? hdrs.indexOf(keyField) : -1;
  const clave = String(data[keyField] ?? '').trim();
  if (!clave || col < 0) { console.error(`[upsert] ${sheetName}: sin clave ${keyField}, no se escribe nada`); return false; }
  const arr = cache[CACHE_KEY[sheetName]];   // (las hojas sin cache, como HISTORIAL o COMPRAS, no tienen filas que buscar)
  const esLaClave = r => r[keyField] != null && String(r[keyField]).trim() === clave;
  let existing = sheetName === 'SESIONES' ? arr.find(r => esLaClave(r) && r.estado) : null;
  if (!existing) existing = arr?.find(esLaClave);
  if (!existing) {
    // Solo una sesion nueva se agrega. En las otras hojas quedaba una fila suelta con dos o tres datos (basura).
    // (con esperar, la sesion nueva tambien: la operacion se anota esperando a Google -ronda 7-)
    if (sheetName === 'SESIONES') { const r = await appendRow(sheetName, data, { esperar }); return esperar ? r : true; }
    console.error(`[upsert] ${sheetName}: no hay fila con ${keyField}=${clave}, no se crea una fila suelta`);
    return false;
  }
  const cols = columnasDe(sheetName, _titulos[sheetName]);
  // Mismo objeto (no una copia): si la fila todavia se esta agregando, la escritura de abajo ve su fila real. Una opcional que la pestana no tiene tampoco
  // va al cache (el cache es lo que dice la planilla: lib/marca.js mira si la fila tiene la columna id_operacion).
  const esOpcionalSinColumna = k => OPCIONALES[sheetName]?.includes(k) && !cols.includes(k);   // (las hojas sin opcionales no tienen ninguna)
  Object.assign(existing, Object.fromEntries(Object.entries(data).filter(([k]) => !esOpcionalSinColumna(k))));
  // Solo las celdas que cambian (null = Google no toca esa celda): antes se reescribia la fila entera con lo
  // que tenia el cache y se perdia lo editado a mano en la planilla (precio, ficha tecnica...). Las opcionales, solo si la pestana las tiene.
  const values = [cols.map((h, i) => (h !== keyField && primeraVez(cols, h, i) && Object.prototype.hasOwnProperty.call(data, h) ? safeVal(data[h]) : null))];
  const escritura = encolar(sheetName, async () => {
    const token = await getToken();
    const fila  = await filaDeClave(sheetName, col, clave, existing._rowNum, token);
    if (!fila) {
      if (sheetName === 'SESIONES') { existing._rowNum = await escribirFilaNueva(sheetName, existing, token); return true; }
      console.error(`[upsert] ${sheetName}: ${keyField}=${clave} ya no está en la planilla, no se escribe`);
      return false;
    }
    existing._rowNum = fila;
    await axios.put(
      `${SHEETS_BASE}/${SHEET_ID}/values/${sheetName}!A${fila}:${colLetra(cols.length - 1)}${fila}?valueInputOption=USER_ENTERED`,
      { values }, opciones(token)
    );
    return true;
  }).catch(e => { console.error('[bg upsert]', sheetName, e.message); return false; });
  return esperar ? escritura : true;
}

// La fila de esa clave TAL COMO ESTA AHORA en la planilla (no la del cache), o null si no esta. Tira el error si no se pudo leer. Sirve para saber que paso con una
// escritura que fallo (si Google la aplico igual y solo se perdio la respuesta) antes de dejar que se repita.
async function leerFilaReal(hoja, campoClave, clave) {
  const clavePedida = String(clave).trim();
  return (await loadSheet(hoja)).find(f => f[campoClave] != null && String(f[campoClave]).trim() === clavePedida) || null;
}

/** ¿El error es que la pestana no tiene esa columna? (Google: "Range (...) exceeds grid limits. Max rows: N, max columns: M") */
const faltaLaColumna = e => /exceeds grid limits/i.test(String(e && e.response && e.response.data && e.response.data.error && e.response.data.error.message));
/** Escribe UNA columna de POR_POSICION (en su posicion) en la fila de esa clave, aparte de las escrituras normales (que siguen A..S), y ESPERA a Google.
 *  'ok', 'sin-columna' (la pestana no llega a esa columna: lo demas sigue andando igual) o 'no' (no salio, o la fila ya no esta). */
async function escribirAparte(hoja, keyField, clave, campo, valor) {
  const i = POR_POSICION[hoja][campo];
  const enCache = cache[CACHE_KEY[hoja]].find(r => String(r[keyField]).trim() === clave);
  return encolar(hoja, async () => {
    const token = await getToken();
    const fila = await filaDeClave(hoja, HEADERS[hoja].indexOf(keyField), clave, enCache ? enCache._rowNum : 0, token);
    if (!fila) return 'no';
    await axios.put(`${SHEETS_BASE}/${SHEET_ID}/values/${hoja}!${colLetra(i)}${fila}?valueInputOption=RAW`, { values: [[valor]] }, opciones(token));
    if (enCache) enCache[campo] = valor;
    return 'ok';
  }).catch(e => { console.error('[aparte]', hoja, campo, e.message); return faltaLaColumna(e) ? 'sin-columna' : 'no'; });
}

// Deja en blanco la fila de esa clave (la busca por su clave, como upsertRow) y la saca del cache. Solo para lo que el propio bot acaba de crear y nadie uso (un producto nuevo
// cuyo movimiento se rechazo): no deja una fila de stock 0 sin dueno. false si no estaba o no salio.
async function vaciarFila(sheetName, keyField, clave) {
  const col = HEADERS[sheetName].indexOf(keyField);
  const arr = cache[CACHE_KEY[sheetName]];
  const i = arr.findIndex(r => String(r[keyField]).trim() === clave);
  const filaCache = i >= 0 ? arr.splice(i, 1)[0]._rowNum : 0;   // (0 = ya no estaba en el cache: se busca en la planilla)
  return encolar(sheetName, async () => {
    const token = await getToken();
    const fila = await filaDeClave(sheetName, col, clave, filaCache, token);
    if (!fila) return false;
    await axios.post(`${SHEETS_BASE}/${SHEET_ID}/values:batchClear`, { ranges: [`${sheetName}!A${fila}:${colLetra(HEADERS[sheetName].length - 1)}${fila}`] }, opciones(token));
    return true;
  }).catch(e => { console.error('[bg vaciar]', sheetName, e.message); return false; });
}

// Cambia UNA celda (campo) de la fila que es `esEsta` (se busca en la planilla REAL, en la cola de la hoja) y ESPERA a Google. Para las hojas sin clave propia
// (VENTAS_*: la marca de una venta a verificar ya resuelta, ronda 7). nuevo(fila): el valor nuevo, a partir de la fila real. true si quedo; null si no esta (ronda 11:
// no es lo mismo que no poder escribirla); false si no salio.
async function reescribirCelda(hoja, esEsta, campo, nuevo) {
  return encolar(hoja, async () => {
    const real = (await loadSheet(hoja)).find(esEsta);
    if (!real) return null;
    const token = await getToken();
    await axios.put(`${SHEETS_BASE}/${SHEET_ID}/values/${hoja}!${colLetra(HEADERS[hoja].indexOf(campo))}${real._rowNum}?valueInputOption=USER_ENTERED`, { values: [[safeVal(nuevo(real))]] }, opciones(token));
    return true;
  }).catch(e => { console.error('[celda]', hoja, campo, e.message); return false; });
}

// ── Ordenar STOCK ──────────────────────────────────────────────────────────────
// (23/12/2026) Google MUEVE las filas enteras: ninguna celda se vuelve a escribir. Antes se leia todo y se reescribia con USER_ENTERED, y Google pasaba a fecha o a numero lo
// que estaba como texto ("2026-04-03" era 46115; la serie "1E5", 100000): cambiaba el apodo de una serie repetida y sus botones de antes no encontraban la bici. Lo anotado a
// la derecha de la ultima columna tambien va con su fila (antes quedaba al lado de otro producto).
// Un total escrito por él ARRIBA de STOCK (en la fila de los titulos, que no se mueve) va con la columna entera, "=SUM(F:F)": Google le achica solo un rango con filas
// ("=SUM(F2:F11)" quedo "F10:F11") cuando se mueve una de sus puntas.
async function sortStock() {
  try {
    // Leer, ordenar y mover va en la cola de STOCK: una venta o un alta en el medio se perdia o caia en
    // otra fila. La recarga va despues y FUERA de la cola (adentro se quedaba esperandose a si misma).
    const ordenado = await encolar('STOCK', ordenarStock);
    if (!ordenado) return;
    await refreshCache();
    await rebuildVistaBicis();
  } catch (e) { console.error('[sort]', e.response?.data?.error?.message || e.message); }
}
async function ordenarStock() {
  const token = await getToken();
  const hdrs = columnasDe('STOCK', _titulos.STOCK);   // (con la opcional id_operacion si la pestana la tiene: la marca se ordena con su fila -ronda 8-)
  const endCol = String.fromCharCode(64 + hdrs.length);

  // Leer filas actuales del sheet
  const r = await axios.get(
    `${SHEETS_BASE}/${SHEET_ID}/values/STOCK!A2:${endCol}1000?valueRenderOption=UNFORMATTED_VALUE`,
    opciones(token)
  );
  const leidas = r.data.values || [];
  const conDatos = leidas.map((_, i) => i).filter(i => leidas[i] && leidas[i].some(c => c !== '' && c != null));   // (su lugar en lo leido: 0 es la fila 2)
  const rows = conDatos.map(i => leidas[i]);
  if (!rows.length) return false;

  // Contar items por marca
  const marcaIdx = hdrs.indexOf('marca');
  const modeloIdx = hdrs.indexOf('modelo');
  const precioMaxIdx = hdrs.indexOf('precio_max');
  const brandCount = {};
  rows.forEach(row => {
    const m = String(row[marcaIdx] || '').toLowerCase();
    brandCount[m] = (brandCount[m] || 0) + 1;
  });

  // Ordenar: cuadros al final, luego marca con más items primero, modelo DESC, precio DESC
  const tipoIdx = hdrs.indexOf('tipo');
  conDatos.sort((x, y) => {
    const a = leidas[x], b = leidas[y];
    const tA = String(a[tipoIdx]).toLowerCase();   // (una fila sin tipo queda "undefined": no es "cuadro", igual que el vacio)
    const tB = String(b[tipoIdx]).toLowerCase();
    const aCuadro = tA === 'cuadro' ? 1 : 0;
    const bCuadro = tB === 'cuadro' ? 1 : 0;
    if (aCuadro !== bCuadro) return aCuadro - bCuadro;
    const mA = String(a[marcaIdx] || '').toLowerCase();
    const mB = String(b[marcaIdx] || '').toLowerCase();
    const diff = brandCount[mB] - brandCount[mA];
    if (diff !== 0) return diff;
    if (mA !== mB) return mA.localeCompare(mB);
    const modA = String(a[modeloIdx] || '').toLowerCase();
    const modB = String(b[modeloIdx] || '').toLowerCase();
    if (modB !== modA) return modB.localeCompare(modA);
    return (Number(b[precioMaxIdx]) || 0) - (Number(a[precioMaxIdx]) || 0);
  });

  // Cada una sube a su lugar, de arriba para abajo (las vacias del medio van quedando al final). La hoja se cuenta desde 0: el encabezado es la 0 y lo leido arranca en la 1.
  const estan = leidas.map((_, i) => i), mover = [];
  conDatos.forEach((fila, lugar) => {
    const desde = estan.indexOf(fila);
    if (desde === lugar) return;
    estan.splice(lugar, 0, ...estan.splice(desde, 1));
    mover.push([desde + 1, lugar + 1]);
  });
  if (mover.length) {
    const { data } = await axios.get(`${SHEETS_BASE}/${SHEET_ID}?fields=sheets(properties,bandedRanges)`, opciones(token));
    const { properties: { sheetId }, bandedRanges = [] } = data.sheets.find(h => h.properties.title === 'STOCK');
    // La fila que entra en el borde de una banda de colores la empuja para abajo (medido contra Google): al final, cada banda vuelve a su rango de antes, de arriba para
    // abajo: Google no deja que una quede arriba de otra, y todas se corrieron para abajo (con dos pegadas y al reves, no se ordenaba nada).
    const arriba = ({ range }) => range.startRowIndex || 0;   // (Google no dice el 0)
    const requests = [
      ...mover.map(([desde, hasta]) => ({ moveDimension: { source: { sheetId, dimension: 'ROWS', startIndex: desde, endIndex: desde + 1 }, destinationIndex: hasta } })),
      ...bandedRanges.sort((a, b) => arriba(a) - arriba(b)).map(({ bandedRangeId, range }) => ({ updateBanding: { bandedRange: { bandedRangeId, range }, fields: 'range' } })),
    ];
    // (un solo pedido: Google los hace todos o ninguno)
    await axios.post(`${SHEETS_BASE}/${SHEET_ID}:batchUpdate`, { requests }, opciones(token));
  }
  console.log('[sort] STOCK ordenado por frecuencia de marca');
  return true;
}

// ── Reconstruir VISTA_BICIS completa ──────────────────────────────────────────
async function rebuildVistaBicis() {
  try {
    const token = await getToken();
    // (un campo que falta queda "undefined": no es "bicicleta" ni "vendido", igual que el vacio)
    const bicis = cache.stock.filter(p =>
      String(p.tipo).toLowerCase() === 'bicicleta' &&
      String(p.estado_unidad).toLowerCase() !== 'vendido'
    );
    if (!bicis.length) return;

    // Filtrar bicis sin datos mínimos (sin marca o sin modelo)
    const bicisCompletas = bicis.filter(p => p.marca && p.marca.trim() && p.modelo && p.modelo.trim());

    // Agrupar por marca normalizando (trim + lowercase para agrupar, mostrar el primer nombre encontrado)
    const byMarca = {};
    const marcaDisplay = {};
    for (const p of bicisCompletas) {
      const key = p.marca.trim().toLowerCase();
      const display = p.marca.trim();
      if (!byMarca[key]) { byMarca[key] = []; marcaDisplay[key] = display; }
      byMarca[key].push(p);
    }
    const marcas = Object.keys(byMarca).sort((a, b) => {
      const diff = byMarca[b].length - byMarca[a].length;
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    const colHeaders = ['Código','Tipo','Marca','Modelo','Rodado','Talle','Ubicación','Stock','Estado','P.Costo','P.Venta'];
    const NUM_COLS = colHeaders.length;
    const fmtP = v => {
      const n = Number(v);
      return n > 0 ? `$ ${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}` : '';
    };

    const allRows = [];
    const titleRowIdxs = [];    // bicis — azul oscuro
    const headerRowIdxs = [];   // headers bicis — azul medio
    const cuadroTitleIdxs = []; // cuadros — verde oscuro
    const cuadroHeaderIdxs = [];// headers cuadros — verde medio
    const separatorIdxs = [];   // fila separadora entre bicis y cuadros

    const pushItems = (items, titleIdxs, headIdxs, emoji, label) => {
      items.sort((a, b) => {
        const modA = a.modelo.trim().toLowerCase(), modB = b.modelo.trim().toLowerCase();
        if (modA !== modB) return modA.localeCompare(modB);
        const rodA = Number(a.rodado) || 0, rodB = Number(b.rodado) || 0;
        return rodB - rodA;
      });
      titleIdxs.push(allRows.length);
      allRows.push([`${emoji}  ${label}  —  ${items.length} unidad(es)`]);
      headIdxs.push(allRows.length);
      allRows.push(colHeaders);
      for (const p of items) {
        allRows.push([
          p.numero_serie, p.tipo, p.marca, p.modelo,
          p.rodado || 'n/n', p.talle || 'n/n',
          p.ubicacion, p.stock_actual, p.estado_unidad,
          fmtP(p.precio_costo), fmtP(p.precio_max),
        ]);
      }
      allRows.push([]);
      allRows.push([]);
    };

    // ── Sección bicis ─────────────────────────────────────────────────────────
    for (const marca of marcas) {
      pushItems(byMarca[marca], titleRowIdxs, headerRowIdxs, '🚲', marcaDisplay[marca].toUpperCase());
    }

    // ── Separador ─────────────────────────────────────────────────────────────
    separatorIdxs.push(allRows.length);
    allRows.push(['🔧  CUADROS']);
    allRows.push([]);

    // ── Sección cuadros (lista única ordenada por talle mayor→menor) ──────────
    const cuadros = cache.stock.filter(p =>
      String(p.tipo).toLowerCase() === 'cuadro' &&
      String(p.estado_unidad).toLowerCase() !== 'vendido'
    );
    const talleVal = t => {
      const s = String(t).trim().toUpperCase();   // (sin talle queda "UNDEFINED": ni letra ni numero, da -1 igual que el vacio)
      if (s === 'XXL') return 5; if (s === 'XL') return 4;
      if (s === 'L') return 3;   if (s === 'M') return 2;
      if (s === 'S') return 1;   if (s === 'XS') return 0;
      const n = parseFloat(s);   return isNaN(n) ? -1 : n;
    };
    cuadros.sort((a, b) => {
      const td = talleVal(b.talle) - talleVal(a.talle);
      if (td !== 0) return td;
      return (a.marca || '').localeCompare(b.marca || '');
    });
    cuadroTitleIdxs.push(allRows.length);
    allRows.push([`🔧  CUADROS  —  ${cuadros.length} unidad(es)`]);
    cuadroHeaderIdxs.push(allRows.length);
    allRows.push(colHeaders);
    for (const p of cuadros) {
      allRows.push([
        p.numero_serie, p.tipo, p.marca, p.modelo,
        p.rodado || 'n/n', p.talle || 'n/n',
        p.ubicacion, p.stock_actual, p.estado_unidad,
        fmtP(p.precio_costo), fmtP(p.precio_max),
      ]);
    }

    // Obtener sheetId numérico de VISTA_BICIS
    const metaRes = await axios.get(
      `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const sheetMeta = metaRes.data.sheets.find(s => s.properties.title === 'VISTA_BICIS');
    const sheetId = sheetMeta.properties.sheetId;

    // Desmerger todo y limpiar formato previo
    await axios.post(
      `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`,
      {
        requests: [
          { unmergeCells: { range: { sheetId, startRowIndex: 0, endRowIndex: 2000, startColumnIndex: 0, endColumnIndex: NUM_COLS } } },
          { repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 2000, startColumnIndex: 0, endColumnIndex: NUM_COLS }, cell: { userEnteredFormat: {} }, fields: 'userEnteredFormat' } }
        ]
      },
      { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }
    );

    // Limpiar valores y escribir
    await axios.post(
      `${SHEETS_BASE}/${SHEET_ID}/values:batchClear`,
      { ranges: ['VISTA_BICIS!A1:K2000'] },
      { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }
    );
    await axios.put(
      `${SHEETS_BASE}/${SHEET_ID}/values/VISTA_BICIS!A1:K${allRows.length}?valueInputOption=RAW`,
      { values: allRows },
      { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }
    );

    // Aplicar colores y formato a títulos y headers
    const fmtRequests = [];
    for (const r of titleRowIdxs) {
      fmtRequests.push({
        mergeCells: {
          range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: NUM_COLS },
          mergeType: 'MERGE_ALL'
        }
      });
      fmtRequests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: NUM_COLS },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.051, green: 0.278, blue: 0.631 },
              textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 12 },
              horizontalAlignment: 'CENTER',
              verticalAlignment: 'MIDDLE',
            }
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)'
        }
      });
    }
    for (const r of headerRowIdxs) {
      fmtRequests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: NUM_COLS },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.098, green: 0.463, blue: 0.824 },
              textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true },
              horizontalAlignment: 'CENTER',
            }
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)'
        }
      });
    }
    // Cuadros: títulos verde oscuro
    for (const r of cuadroTitleIdxs) {
      fmtRequests.push({ mergeCells: { range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: NUM_COLS }, mergeType: 'MERGE_ALL' } });
      fmtRequests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: NUM_COLS },
          cell: { userEnteredFormat: {
            backgroundColor: { red: 0.106, green: 0.369, blue: 0.125 },
            textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 12 },
            horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE',
          }},
          fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)'
        }
      });
    }
    // Cuadros: headers verde medio
    for (const r of cuadroHeaderIdxs) {
      fmtRequests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: NUM_COLS },
          cell: { userEnteredFormat: {
            backgroundColor: { red: 0.18, green: 0.557, blue: 0.2 },
            textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true },
            horizontalAlignment: 'CENTER',
          }},
          fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)'
        }
      });
    }
    // Separador: gris oscuro
    for (const r of separatorIdxs) {
      fmtRequests.push({ mergeCells: { range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: NUM_COLS }, mergeType: 'MERGE_ALL' } });
      fmtRequests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: 0, endColumnIndex: NUM_COLS },
          cell: { userEnteredFormat: {
            backgroundColor: { red: 0.2, green: 0.2, blue: 0.2 },
            textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 13 },
            horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE',
          }},
          fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)'
        }
      });
    }

    // (fmtRequests nunca esta vacia: el separador de cuadros siempre agrega sus pedidos)
    await axios.post(
      `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`,
      { requests: fmtRequests },
      { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } }
    );

    console.log(`[vista] VISTA_BICIS reconstruida: ${marcas.length} marcas bicis, ${cuadros.length} cuadros`);
  } catch (e) { console.error('[vista rebuild]', e.response?.data?.error?.message || e.message); }
}

// ── Calcular precios desde catálogo ───────────────────────────────────────────
function calcularPrecios(codigoProv) {
  if (!codigoProv) return null;
  const codLower = normCod(codigoProv);
  const catalogo = cache._catalogo;

  let item = catalogo.find(r => normCod(r.codigo_proveedor) === codLower);

  if (!item) {
    // El exacto no esta (si no, `find` ya lo habria encontrado). Parecidos: si el codigo lleva guion, los que empiezan con el (misma base, lo de antes
    // del primer guion); si no lleva, los de esa base con un sufijo despues del guion (BIN7.0 -> BIN7.0-29C).
    const conGuion = codLower.includes('-');
    const candidatos = catalogo.filter(r => {
      const cod = normCod(r.codigo_proveedor);
      return conGuion ? cod.startsWith(codLower) : cod.split('-')[0] === codLower;
    });
    const esEspecial = (cod) => {
      const extra = cod.slice(codLower.length);
      return /^h/i.test(extra) || /h[a-z\d]+$/i.test(cod.split('-').pop());
    };
    candidatos.sort((a, b) => {
      const aCod = a.codigo_proveedor.toLowerCase();
      const bCod = b.codigo_proveedor.toLowerCase();
      const aEsp = esEspecial(aCod) ? 1 : 0;
      const bEsp = esEspecial(bCod) ? 1 : 0;
      if (aEsp !== bEsp) return aEsp - bEsp;
      return aCod.length - bCod.length;
    });
    item = candidatos[0];   // (sin parecidos queda undefined: se sale por `!item`)
  }

  if (!item || !item.costo) return null;
  const costo = parseFloat(item.costo.replace(',','.'));
  if (!(costo > 0)) return null;   // (sin numero, 0 o NEGATIVO: no se cotiza; un costo negativo daba precios negativos)
  const provItem = norm(item.proveedor);   // (norm ya da '' a lo que falta)
  const provKeys = Object.keys(RECARGO_PROVEEDOR);
  const fuzzyProv = (a, b) => {
    const wa = a.split(/\s+/), wb = b.split(/\s+/);
    return wa.every(w => wb.some(v => levenshtein(w, v) <= 1));   // (una palabra igual da distancia 0)
  };
  const provMatch = provKeys.find(k => norm(k) === provItem)
    || provKeys.find(k => fuzzyProv(norm(k), provItem));
  const recargo = provMatch ? RECARGO_PROVEEDOR[provMatch] : 0;
  const costoFinal = costo * (1 + recargo);
  // Decision del 09/04 (commit 2bef92a): los precios se redondean a 5000, pero uno POSITIVO nunca termina en $0: si el redondeo da 0, queda redondeado a pesos (un costo
  // de $1.000 daba precio maximo y minimo $0 y el producto se cargaba "gratis"). El costo igual: nunca 0 si el catalogo trae uno positivo.
  const sinCero = (n) => round5000(n) || Math.max(1, Math.round(n));
  return {
    costo: Math.max(1, Math.round(costoFinal)),
    precio_max: sinCero(costoFinal * 1.60),
    precio_min: sinCero(costoFinal * 1.35),
    proveedor: item.proveedor,
    detalle: item.detalle_original,
    codigo_usado: item.codigo_proveedor,
  };
}

module.exports = {
  esperaGoogle, esFallaPasajera, sePuedeRepetir, ESPERAS_PASAJERA,
  getToken, uploadToDrive,
  HEADERS, CACHE_KEY, POR_POSICION, OPCIONALES, usuariosLeidos,
  cache, state,
  loadSheet, refreshCache, appendRow, upsertRow, leerFilaReal, escribirAparte, faltaLaColumna, vaciarFila, reescribirCelda,
  sortStock, rebuildVistaBicis, calcularPrecios,
};
