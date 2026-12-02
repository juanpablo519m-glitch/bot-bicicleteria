'use strict';
// lib/sheets.js, PRIMERA PARTE: los encabezados de cada hoja (el contrato con la planilla), el permiso de Google (el JWT, su cache y sus bordes), la subida de
// fotos a Drive (que se manda, a que carpeta, con que permiso) y el aviso diario cuando falla, los valores que se escriben (safeVal) y el reintento de los
// pedidos a Google. Cada escenario graba los pedidos que el bot le hace a Google y lo compara con su dorado (tests/fixtures/sheets-mutantes-1/); ver
// tests/ayudas-mutantes.js. Todo inventado: la clave es una de prueba que se genera aca. Correr desde bot-node:  node tests/sheets-mutantes-1.test.js
const crypto = require('crypto');
const { dorados, sim, axios, persona, conAxios } = require('./ayudas-mutantes');
const config = require('../lib/config');
const S = require('../lib/sheets');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
config.SA.private_key = privateKey.export({ type: 'pkcs8', format: 'pem' });   // (la del simulador no se puede verificar: se cambia por una conocida)
const b64 = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

/** Anota el JWT que se mando a Google (cabecera, datos y si la firma verifica con la clave publica). */
function anotarJwt(g, grabarAssertion) {
  const [h, c, f] = grabarAssertion.split('.');
  const ok = crypto.createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(f, 'base64url'));
  g.nota(`jwt cabecera ${JSON.stringify(b64(h))} datos ${JSON.stringify(b64(c))} firma ${ok ? 'VALIDA' : 'INVALIDA'}`);
}
/** Espia lo que se manda a oauth2 y lo anota decodificado; devuelve fn para sacarlo. */
function espiarOauth(g) {
  const post = axios.post;
  axios.post = (u, b, o) => {
    if (u.startsWith('https://oauth2.googleapis.com/token') && b instanceof URLSearchParams && b.get('assertion')) anotarJwt(g, b.get('assertion'));
    return post(u, b, o);
  };
  return () => { axios.post = post; };
}

dorados('sheets-mutantes-1', [
  ['los encabezados de cada hoja son el contrato con la planilla: nombres y orden exactos', async (g) => {
    for (const k of Object.keys(S.HEADERS)) g.nota(`${k}: ${S.HEADERS[k].join(',')}`);
    g.nota(`CACHE_KEY ${JSON.stringify(S.CACHE_KEY)}`);
    g.nota(`cache ${JSON.stringify(S.cache)} state ${JSON.stringify(S.state)}`);
  }],

  ['getToken: el JWT que se firma (cabecera, quien, que permiso, vigencia), su pedido a Google, y cuando se reusa o se pide de nuevo', async (g) => {
    await g.planilla({});
    g.avanzarMs(4_000_000);                  // vence cualquier permiso que haya quedado guardado
    const sacar = espiarOauth(g);
    try {
      await g.registrando(async () => {
        g.nota(`token ${await S.getToken()}`);
        g.nota('segundo pedido, mismo permiso: sale del cache (no hay pedido nuevo)');
        g.nota(`token ${await S.getToken()}`);
        g.nota('otro permiso (drive): se pide aparte');
        g.nota(`token ${await S.getToken('https://www.googleapis.com/auth/drive')}`);
        g.nota('a los 3.439.999 ms: sigue vigente');
        g.avanzarMs(3439999);
        await S.getToken();
        g.nota('a los 3.440.000 ms (60 s antes de vencer): se renueva');
        g.avanzarMs(1);
        await S.getToken();
      });
    } finally { sacar(); }
    // si Google no contesta, no queda nada guardado y el error sale
    const post = axios.post;
    g.avanzarMs(4_000_000);
    axios.post = async () => { throw new Error('Google no contesta'); };
    try { await S.getToken().then(() => g.nota('NO deberia llegar'), (e) => g.nota(`error: ${e.message}`)); } finally { axios.post = post; }
  }],

  ['subir una foto a Drive: baja el archivo, pide el permiso de la cuenta, lo sube a la carpeta que toca, le da link publico y devuelve el link', async (g) => {
    await g.planilla({});
    g.avanzarMs(4_000_000);                  // vence cualquier permiso que haya quedado guardado
    await g.registrando(async () => {
      g.nota(`link ${await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/fotos/a.jpg', 'producto_B01_1.jpg', 'image/jpeg')}`);
      g.nota('otra subida: el permiso de la cuenta sale del cache');
      g.nota(`link ${await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/fotos/b.pdf', 'factura_15-06-2026.pdf', 'application/pdf')}`);
      g.nota('sin tipo declarado: jpeg');
      await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/fotos/c.jpg', 'producto_B02.jpg');
      g.nota('a los 3.439.999 ms el permiso sigue; a los 3.440.000 se renueva');
      g.avanzarMs(3439999);
      await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/fotos/d.jpg', 'producto_B03.jpg', 'image/jpeg');
      g.avanzarMs(1);
      await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/fotos/e.jpg', 'producto_B04.jpg', 'image/jpeg');
    });
    // Drive contesta sin link: el link se arma con el id; y si no se pudo dar el permiso publico, igual devuelve el link y lo anota
    const post = axios.post;
    await g.consola(async () => {
      await conAxios({ post: async (u, b, o) => (u.includes('/upload/drive') ? { data: { id: 'ID-SIN-LINK' } } : /permissions$/.test(u) ? Promise.reject(new Error('sin permiso para compartir')) : post(u, b, o)) }, async () => {
        g.nota(`link ${await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/fotos/f.jpg', 'producto_B05.jpg', 'image/jpeg')}`);
      });
    });
  }],

  ['el permiso de la cuenta de Google: si falta alguna de las tres variables no se sube nada, se dice cual es el problema y se avisa', async (g) => {
    const original = { ...config.GOOGLE_OAUTH };
    const admin = persona('administrador', { telegram_id: 1, nombre: 'Admin' });
    try {
      for (const faltante of ['client_id', 'client_secret', 'refresh_token']) {
        await g.planilla({ USUARIOS: [admin] });
        Object.assign(config.GOOGLE_OAUTH, original, { [faltante]: '' });
        g.nota(`falta ${faltante}`);
        await g.consola(async () => { g.nota(`resultado ${await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/fotos/a.jpg', `producto_${faltante}.jpg`, 'image/jpeg')}`); });
        g.avanzarMs(2 * 24 * 3600 * 1000);      // otro dia: el aviso se repite
        g.volcar();
      }
    } finally { Object.assign(config.GOOGLE_OAUTH, original); }
  }],

  ['cuando falla la subida: el motivo sale de Google, del permiso o del error; el aviso a Juan Pablo es UNO por dia y por tipo (foto o factura), con el dia de Argentina', async (g) => {
    await g.planilla({});
    const tz = process.env.TZ;
    process.env.TZ = 'UTC';                  // el contenedor esta en UTC: el dia de Argentina cambia a las 03:00 UTC, no a medianoche
    const get = axios.get;
    try {
      g.avanzarHasta(Date.UTC(2026, 7, 10, 15, 0, 0));   // 12:00 del 10/08/2026 en Argentina
      const falla = (e) => ({ get: async (u, o) => (u.includes('api.telegram.org/file') ? Promise.reject(e) : get(u, o)) });
      const subir = async (nombre, e) => { await g.consola(() => conAxios(falla(e), async () => { await S.uploadToDrive('https://api.telegram.org/file/botTOKEN-DE-PRUEBA/fotos/a.jpg', nombre, 'image/jpeg'); })); await sim.esperarRed(); g.volcar(); };
      const conCuerpo = (cuerpo, message = 'Request failed') => Object.assign(new Error(message), { response: { data: cuerpo } });
      g.nota('1) foto, el motivo es el de Google');
      await subir('producto_B01.jpg', conCuerpo({ error: { message: 'cuota agotada' } }));
      g.nota('2) otra foto el mismo dia: no avisa de nuevo');
      await subir('producto_B02.jpg', conCuerpo({ error: { message: 'otra cosa' } }));
      g.nota('3) una factura el mismo dia: es otro tipo, avisa (el motivo viene del permiso)');
      await subir('factura_1.pdf', conCuerpo({ error_description: 'Token has been expired or revoked' }));
      g.nota('4) hasta las 02:59 UTC del dia siguiente sigue siendo el mismo dia en Argentina: no avisa');
      g.avanzarHasta(Date.UTC(2026, 7, 11, 2, 59, 0));
      await subir('producto_B03.jpg', conCuerpo({}, 'mismo dia'));
      await subir('factura_2.pdf', conCuerpo({}, 'mismo dia'));
      g.nota('4b) un dia despues: el motivo del error es largo y lleva simbolos (se corta en 200 y los simbolos de HTML salen)');
      g.avanzarHasta(Date.UTC(2026, 7, 12, 15, 0, 0));
      await subir('factura_3.pdf', conCuerpo({}, '<b>' + 'x'.repeat(300) + '</b> & fin'));
      g.nota('5) a las 03:00 UTC ya es otro dia en Argentina: avisa de nuevo');
      g.avanzarHasta(Date.UTC(2026, 7, 11, 3, 0, 0));
      await subir('producto_B04.jpg', new Error('un error sin respuesta'));
      g.nota('6) un error con respuesta pero sin cuerpo');
      g.avanzarMs(24 * 3600 * 1000);
      await subir('producto_B05.jpg', Object.assign(new Error('sin cuerpo'), { response: { status: 502 } }));
    } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
  }],

  ['los valores que se escriben: lo que parece fecha o formula se manda con un apostrofe delante, para que Sheets lo deje como texto', async (g) => {
    await g.planilla({});
    await g.registrando(async () => {
      for (const v of ['27.5', '1/2', '12.31', '123.45', '12.345', '1.5.', 'x1.5', '1,5', '=SUMA(A1)', '+5491155550000', '@usuario', 'a=b', 'Mojave', 'n/n', '', null, undefined, 0, 29, false]) {
        await S.appendRow('VENTAS_ACCESORIOS', { fecha: v, nombre: 'x' });
        await sim.esperarRed();
      }
    });
  }],

  ['el reintento de los pedidos a Google se aplica solo a Google, cuenta los intentos y para: una falla pasajera se repite 2 veces (2 y 6 s), un 429 hasta 3 (10, 20 y 30 s)', async (g) => {
    await g.planilla({});
    const rechazadas = axios.interceptors.response.handlers.filter((h) => h && h.rejected);
    const manejador = rechazadas[rechazadas.length - 1].rejected;
    const respuesta = (cfg) => ({ data: { ok: true }, status: 200, statusText: 'OK', headers: {}, config: cfg });
    const caso = async (titulo, error, config) => {
      let llamadas = 0;
      config.adapter = async (cfg) => { llamadas++; return respuesta(cfg); };
      const error2 = Object.assign(error, { config });
      const mensajes = [];
      const log = console.log; console.log = (...a) => mensajes.push(a.join(' '));
      let resultado;
      try {
        const p = manejador(error2).then((r) => { resultado = `reintento OK (${r.data.ok})`; }, (e) => { resultado = `error: ${e.message}`; });
        await sim.correrDiferidos();
        await p;
      } finally { console.log = log; }
      g.nota(`${titulo} -> ${resultado}; pedidos de reintento ${llamadas}; avisos ${JSON.stringify(mensajes)}; marcas ${JSON.stringify({ r: config._reintentos, p: config._pasajeras })}`);
    };
    const G = 'https://sheets.googleapis.com/v4/spreadsheets/X/values/STOCK!A:Z';
    const con = (status, message = 'fallo') => Object.assign(new Error(message), status ? { response: { status } } : { code: 'ECONNRESET' });
    await caso('GET 503, primera vez', con(503), { method: 'get', url: G });
    await caso('GET 503, segunda vez', con(503), { method: 'get', url: G, _pasajeras: 1 });
    await caso('GET 503, tercera vez: se rinde', con(503), { method: 'get', url: G, _pasajeras: 2 });
    await caso('GET 429, primera vez', con(429), { method: 'get', url: G });
    await caso('GET 429, tercera vez', con(429), { method: 'get', url: G, _reintentos: 2 });
    await caso('GET 429, cuarta vez: se rinde', con(429), { method: 'get', url: G, _reintentos: 3 });
    await caso('GET sin respuesta (ECONNRESET), primera vez', con(0, 'read ECONNRESET'), { method: 'get', url: G });
    await caso('GET sin respuesta, segunda vez: se rinde', con(0, 'read ECONNRESET'), { method: 'get', url: G, _pasajeras: 1 });
    await caso('un error de Telegram: no se toca', con(503), { method: 'get', url: 'https://api.telegram.org/botX/getMe' });
    await caso('un pedido sin direccion: no se toca', con(503), { method: 'get' });
    await caso('un error sin pedido (sin config): se rinde', Object.assign(con(503), { config: undefined }), {});
  }],

  ['que se puede repetir sin riesgo: leer, escribir valores y limpiar rangos; lo que agrega (append, batchUpdate de formato, subir a Drive) no', async (g) => {
    const G = 'https://sheets.googleapis.com/v4/spreadsheets/X';
    const casos = [
      ['get', G + '/values/STOCK!A:Z'], ['GET', G + '/values/STOCK!A:Z'], [undefined, G + '/values/STOCK!A:Z'],
      ['put', G + '/values/STOCK!H5?valueInputOption=RAW'], ['PUT', G + '/values/STOCK!H5'],
      ['put', G + '/values:batchUpdate'], ['put', G + ':batchUpdate'],
      ['post', G + '/values:batchUpdate'], ['post', G + '/values:batchUpdate?x=1'], ['post', G + '/values:batchClear'], ['post', G + '/values:batchClear?x=1'],
      ['post', G + '/values/STOCK!A:Z:append'], ['post', G + ':batchUpdate'], ['post', G + '/values:batchUpdateXX'], ['post', 'https://www.googleapis.com/upload/drive/v3/files'],
      ['delete', G + '/values/STOCK!A:Z'], ['patch', G + '/values/STOCK!A:Z'], ['post', G + '/values:batchGet'],
    ];
    for (const [method, url] of casos) g.nota(`${method} ${url.replace(G, '<X>')} -> ${S.sePuedeRepetir({ method, url })}`);
    g.nota(`sin pedido -> ${S.sePuedeRepetir()} y ${S.sePuedeRepetir({})}`);
    g.nota(`fallas pasajeras: ${[500, 502, 503, 504, 400, 401, 404, 429, 501].map((s) => `${s}:${S.esFallaPasajera({ response: { status: s } })}`).join(' ')}`);
    for (const e of [{ code: 'ECONNRESET' }, { code: 'ETIMEDOUT' }, { code: 'ECONNABORTED' }, { code: 'EAI_AGAIN' }, { message: 'timeout of 20000ms exceeded' }, { message: 'socket hang up' }, { message: 'Request failed' }, { code: 'ENOTFOUND', message: 'x' }, undefined, null, {}]) g.nota(`sin respuesta ${JSON.stringify(e)} -> ${S.esFallaPasajera(e)}`);
    g.nota(`esperas ${JSON.stringify(S.ESPERAS_PASAJERA)}`);
    const err = (status, extra) => Object.assign(new Error('x'), status ? { response: { status } } : {}, extra);
    const pide = (extra) => ({ method: 'get', url: G + '/values/A!A:B', ...extra });
    for (const [titulo, e, c] of [
      ['429 sin contador', err(429), pide()], ['429 contador 1', err(429), pide({ _reintentos: 1 })], ['429 contador 2', err(429), pide({ _reintentos: 2 })], ['429 contador 3', err(429), pide({ _reintentos: 3 })],
      ['503 sin contador', err(503), pide()], ['503 contador 1', err(503), pide({ _pasajeras: 1 })], ['503 contador 2', err(503), pide({ _pasajeras: 2 })],
      ['sin respuesta contador 0', err(0, { code: 'ECONNRESET' }), pide()], ['sin respuesta contador 1', err(0, { code: 'ECONNRESET' }), pide({ _pasajeras: 1 })],
      ['503 en un POST de agregar', err(503), pide({ method: 'post', url: G + '/values/A!A:B:append' })],
      ['429 en un POST de agregar (el 429 se repite siempre: Google no llego a hacer nada)', err(429), pide({ method: 'post', url: G + '/values/A!A:B:append' })],
      ['error sin nada', undefined, pide()], ['pedido sin nada', err(429), undefined],
    ]) g.nota(`${titulo} -> ${S.esperaGoogle(e, c)}`);
  }],
]);
