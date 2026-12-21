'use strict';
// El TOKEN de Telegram de la bici no sale hacia nadie que no sea Telegram (C9, hallazgo H4 de la auditoria de la regla de claves, 21/12/2026).
// Antes, la factura de proveedor por foto o PDF iba a Groq como `image_url` con `https://api.telegram.org/file/bot<TOKEN>/...`: el token le llegaba
// a un tercero en cada factura (y bot-node es un repo PUBLICO). Ahora el bot BAJA el archivo UNA vez (`bajarDeTelegram` de lib/telegram.js: la unica
// que arma la direccion con el token) y a Groq le manda `data:<tipo>;base64,...`; a Drive le pasa esos mismos bytes. Ronda 1 del revisor: el tipo sale
// del archivo (no todo es PDF), un archivo que Groq no acepta por grande no se manda, el link de Drive no se pierde si la IA falla, y bajar mal dice la verdad.
// Todo inventado: el token de la prueba es el de mentira del simulador.
// Correr desde bot-node:  node tests/correr.js factura-groq
const { sim, assert, axios, persona, como, conAxios, sesionDe } = require('./ayudas');
const { bajarDeTelegram } = require('../lib/telegram');
const IA = require('../lib/factura-ia');

const TOKEN = process.env.BOT_TOKEN;   // 'TOKEN-DE-PRUEBA' (tests/simulador.js)
const ARCHIVO = Buffer.from('archivo').toString('base64');   // lo que el simulador devuelve al bajar de Telegram
const PRODUCTOS = [{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 1, precio_unitario: '15000', rodado: '' }];
const DRIVE = 'https://drive.example.invalid/archivo';

/** Corre fn anotando CADA pedido que el bot hace con axios (direccion, cuerpo y opciones enteros, cabeceras incluidas). */
async function pedidos(fn) {
  const get = axios.get, post = axios.post, vistos = [];
  const entero = (b) => (Buffer.isBuffer(b) ? b.toString('latin1') : b instanceof URLSearchParams ? b.toString() : JSON.stringify(b));
  axios.get = (u, o) => { vistos.push({ metodo: 'get', url: String(u), todo: String(u) + JSON.stringify(o || {}) }); return get(u, o); };
  axios.post = (u, b, o) => { vistos.push({ metodo: 'post', url: String(u), body: b, opts: o, todo: String(u) + entero(b) + JSON.stringify(o || {}) }); return post(u, b, o); };
  try { await fn(); } finally { axios.get = get; axios.post = post; }
  return vistos;
}
const aGroq = (v) => v.filter((p) => p.url.includes('api.groq.com'));
const aDrive = (v) => v.filter((p) => p.url.includes('/upload/drive'));
const bajadas = (v) => v.filter((p) => p.metodo === 'get' && p.url.includes('api.telegram.org/file/'));
const imagenDe = (p) => p.body.messages[0].content.find((c) => c.type === 'image_url').image_url.url;
const abrir = async (j) => { await j.toca('fact_prov', 'fact_prov_foto'); };
/** Telegram dice que el archivo esta en `ruta` y lo entrega con esos `bytes`. */
const conArchivo = (ruta, bytes, fn) => {
  const get = axios.get, post = axios.post;
  return conAxios({
    post: async (u, b, ...r) => (/getFile$/.test(u) ? { data: { ok: true, result: { file_path: ruta } } } : post(u, b, ...r)),
    get: async (u, ...r) => (/api\.telegram\.org\/file\//.test(u) ? { data: bytes } : get(u, ...r)),
  }, fn);
};
const nuevo = async () => { const jp = persona('administrador'), j = como(jp); j.jp = jp; await sim.planilla({ USUARIOS: [jp] }); sim.telegram.ocr = JSON.stringify(PRODUCTOS); await abrir(j); return j; };
const PDF = Buffer.from('%PDF-1.7\n...');
const PNG = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG\r\n\x1a\n')]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const GIF = Buffer.from('GIF89a....');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 ')]);

sim.correr([
  ['la foto de la factura: el pedido a Groq (direccion, cuerpo y cabeceras) NO lleva el token, y la imagen va como data:image/jpeg;base64', async () => {
    const j = await nuevo();
    const v = await pedidos(() => j.manda({ photo: [{ file_id: 'chica' }, { file_id: 'grande' }] }));
    const g = aGroq(v);
    assert.strictEqual(g.length, 1, 'un solo pedido a Groq');
    assert.ok(!g[0].todo.includes(TOKEN), 'ni el token en el pedido a Groq');
    assert.ok(!g[0].todo.includes('api.telegram.org'), 'ni la direccion de Telegram');
    assert.strictEqual(imagenDe(g[0]), `data:image/jpeg;base64,${ARCHIVO}`);
    assert.deepStrictEqual(g[0].opts, { headers: { Authorization: 'Bearer groq-de-prueba', 'Content-Type': 'application/json' } });
    assert.match(j.texto(), /Detecté 1 producto/);
  }],

  // EL MODELO (21/12/2026): Groq dio de baja meta-llama/llama-4-scout-17b-16e-instruct (404 model_not_found) y el unico de vision que queda es qwen/qwen3.8-27b
  // (https://console.groq.com/docs/vision). Ese modelo razona: la doc (https://console.groq.com/docs/reasoning) dice reasoning_effort "none" = "The model will not
  // use any reasoning tokens" y reasoning_format "hidden" = "Returns only the final answer": asi un texto de razonamiento con corchetes no ensucia el JSON.
  ['el pedido a Groq: el modelo de vision que existe, sin razonamiento (ni tokens ni texto) y la imagen en base64', async () => {
    const j = await nuevo();
    const g = aGroq(await pedidos(() => j.manda({ photo: [{ file_id: 'F' }] })));
    assert.deepStrictEqual(g[0].body, {
      model: 'qwen/qwen3.8-27b', reasoning_effort: 'none', reasoning_format: 'hidden', max_tokens: 1000,
      messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${ARCHIVO}` } }, { type: 'text', text: IA.PROMPT_FACTURA }] }],
    });
    assert.match(IA.PROMPT_FACTURA, /^Analizá esta factura de proveedor\. Extraé TODOS los productos/);
    assert.strictEqual(IA.MODELO_VISION, 'qwen/qwen3.8-27b');
    assert.deepStrictEqual(IA.pedidoParaGroq(Buffer.from('ab'), 'image/png').messages[0].content[0], { type: 'image_url', image_url: { url: 'data:image/png;base64,YWI=' } });
  }],

  ['si Groq dio de baja el modelo (404 o model_decommissioned): Rafael lee que la IA no esta disponible y no el error crudo; el link de Drive no se pierde; el error real queda en el registro', async () => {
    const post = axios.post;
    const cae = (status, code) => async (u, ...r) => { if (/groq/.test(u)) { const e = new Error('Request failed with status code ' + status); e.response = { status, data: { error: { code, message: 'The model has been decommissioned' } } }; throw e; } return post(u, ...r); };
    for (const [status, code] of [[404, 'model_not_found'], [404, undefined], [400, 'model_decommissioned'], [400, 'model_not_found']]) {
      const j = await nuevo();
      const registro = [], error = console.error;
      console.error = (...a) => registro.push(a.join(' '));
      try { await conAxios({ post: cae(status, code) }, () => j.manda({ photo: [{ file_id: 'F' }] })); } finally { console.error = error; }
      const t = j.texto();
      assert.match(t, /La lectura de facturas con IA no está disponible por ahora/, status + ' ' + code);
      assert.match(t, /Cargá los productos a mano/);
      assert.doesNotMatch(t, /404|400|Request failed|Error IA/);
      assert.ok(t.includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`));
      assert.ok(registro.some((l) => l.includes('[ia]') && l.includes('Request failed with status code ' + status) && l.includes('The model has been decommissioned')), 'el error real queda en el registro');
      await j.toca('fprov_local');
      assert.doesNotMatch(j.texto(), /Confirmar carga/);   // el pedido se cerro
    }
    // otros errores (400 de otra cosa, sin respuesta, 429...) siguen diciendo el motivo
    for (const [status, code] of [[400, 'invalid_request'], [429, undefined], [undefined, undefined]]) {
      const j = await nuevo();
      const falla = async (u, ...r) => { if (/groq/.test(u)) { const e = new Error('Groq caido'); if (status) e.response = { status, data: { error: { code } } }; throw e; } return post(u, ...r); };
      await conAxios({ post: falla }, () => j.manda({ photo: [{ file_id: 'F' }] }));
      assert.match(j.texto(), /❌ Error IA: Groq caido/, status + ' ' + code);
    }
    // una respuesta de error sin cuerpo
    const j = await nuevo();
    await conAxios({ post: async (u, ...r) => { if (/groq/.test(u)) { const e = new Error('x'); e.response = { status: 502 }; throw e; } return post(u, ...r); } }, () => j.manda({ photo: [{ file_id: 'F' }] }));
    assert.match(j.texto(), /Error IA: x/);
    assert.strictEqual(IA.iaNoDisponible(null), false);
    assert.strictEqual(IA.iaNoDisponible({ response: { status: 404 } }), true);
    assert.strictEqual(IA.iaNoDisponible({ response: { status: 400, data: { error: { code: 'model_decommissioned' } } } }), true);
  }],

  // GROQ NO LEE PDF (21/12/2026, medido con una llamada real: HTTP 400 {"message":"invalid image data"} con un PDF de 690 bytes en data:application/pdf;base64; la doc de
  // vision, console.groq.com/docs/vision, no lista formatos: solo muestra data:image/jpeg;base64). Con un tipo que no es imagen no se llama a Groq: se guarda en Drive y se avisa.
  ['un PDF (o un archivo que no es imagen): no se le manda a Groq; se guarda en Drive y Rafael lee que la IA lee fotos, con el link; una imagen de cualquier tipo SI va a Groq', async () => {
    for (const [doc, ruta, bytes, esPdf] of [
      [{ file_id: 'P1', mime_type: 'application/pdf' }, 'docs/f.pdf', PDF, true],
      [{ file_id: 'P2' }, 'docs/sin-tipo', PDF, true],                                      // sin tipo ni extension: los bytes dicen PDF
      [{ file_id: 'P3' }, 'docs/raro', Buffer.from('nada'), false],                         // no se sabe que es (octet-stream)
      [{ file_id: 'P4', mime_type: 'application/pdf' }, 'docs/grande.pdf', Buffer.alloc(14000001), true],   // pesado Y PDF: el motivo es el PDF
      [{ file_id: 'P6', mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, 'docs/f.xlsx', Buffer.from('PK'), false],   // una planilla: no es "un PDF"
      [{ file_id: 'P7', mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }, 'docs/f.docx', Buffer.from('PK'), false],
      [{ file_id: 'P8', mime_type: 'image/heic' }, 'docs/f.heic', Buffer.from('ftypheic'), false],   // una "imagen" que Groq no esta probado que lea: tampoco se le manda
    ]) {
      const j = await nuevo();
      const v = await pedidos(() => conArchivo(ruta, bytes, () => j.manda({ document: doc })));
      assert.strictEqual(aGroq(v).length, 0, `${doc.file_id}: ni un pedido a Groq`);
      assert.strictEqual(aDrive(v).length, 1, `${doc.file_id}: igual se guarda en Drive`);
      const t = j.texto();
      // un PDF se nombra; lo demas (planilla, Word, heic, lo desconocido) NO es "un PDF": el texto no lo dice
      if (esPdf) assert.match(t, /La IA lee fotos de la factura, no PDF: mandame una foto o una captura de la factura, o cargá los productos a mano\./, doc.file_id);
      else {
        assert.match(t, /La IA lee solo fotos de la factura \(JPG o PNG\): mandame una foto o una captura, o cargá los productos a mano\./, doc.file_id);
        assert.doesNotMatch(t, /PDF/, doc.file_id);
      }
      assert.ok(t.includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`), 'el link de Drive');
      assert.doesNotMatch(t, /pesa|Error IA|no está disponible|NO quedó guardada/);
      await j.toca('fprov_local');
      assert.doesNotMatch(j.texto(), /Confirmar carga/);   // el pedido se cerro
    }
    // si Drive tambien fallo, el texto no inventa un link y dice la verdad: la factura NO quedo guardada (igual que los otros caminos con Drive caido)
    const post = axios.post;
    for (const [bytes, ruta, mime, texto] of [[PDF, 'docs/f.pdf', 'application/pdf', /La IA lee fotos de la factura/], [Buffer.from('PK'), 'docs/f.xlsx', 'application/zip', /La IA lee solo fotos/], [Buffer.alloc(14000001), 'docs/f.jpg', 'image/jpeg', /La factura pesa 14,1 MB/]]) {
      const j = await nuevo();
      await conAxios({ post: async (u, ...r) => { if (/upload\/drive/.test(u)) throw new Error('Drive caido'); return post(u, ...r); } }, () => conArchivo(ruta, bytes, () => j.manda({ document: { file_id: 'P5', mime_type: mime } })));
      assert.match(j.texto(), texto);
      assert.doesNotMatch(j.texto(), /Factura guardada en Drive/);
      assert.match(j.texto(), /La factura NO quedó guardada en Drive: guardala vos o mandala de nuevo cuando se arregle\./);
    }
    // cualquier imagen va a Groq (con su tipo)
    for (const tipo of ['image/jpeg', 'image/png', 'image/gif', 'image/webp']) {
      const k = await nuevo();
      const g = aGroq(await pedidos(() => conArchivo('docs/x', Buffer.from('nada'), () => k.manda({ document: { file_id: 'I', mime_type: tipo } }))));
      assert.strictEqual(g.length, 1, tipo);
      assert.ok(imagenDe(g[0]).startsWith(`data:${tipo};base64,`), tipo);
    }
    assert.strictEqual(IA.leeLaIA('image/png'), true);
    assert.strictEqual(IA.leeLaIA('application/pdf'), false);
    assert.strictEqual(IA.leeLaIA('application/octet-stream'), false);
    assert.strictEqual(IA.leeLaIA('text/image/png'), false);
    assert.strictEqual(IA.leeLaIA('image/pngx'), false);
    assert.strictEqual(IA.leeLaIA('image/heic'), false);
    assert.strictEqual(IA.leeLaIA('image/'), false);
  }],

  ['ningun pedido a un lugar que no es Telegram lleva el token (Groq, Google Drive...), el archivo se baja UNA sola vez y queda en Drive con esos bytes', async () => {
    const j = await nuevo();
    const v = await pedidos(() => j.manda({ photo: [{ file_id: 'grande' }] }));
    const afuera = v.filter((p) => !p.url.startsWith('https://api.telegram.org/'));
    assert.ok(afuera.length >= 2, 'hay pedidos a Groq y a Drive');
    for (const p of afuera) assert.ok(!p.todo.includes(TOKEN), `el token se fue a ${p.url}`);
    assert.deepStrictEqual(bajadas(v).map((p) => p.url), [`https://api.telegram.org/file/bot${TOKEN}/fotos/archivo.jpg`], 'una sola bajada, y solo a Telegram');
    assert.strictEqual(aDrive(v).length, 1);
    assert.ok(String(aDrive(v)[0].body.toString('latin1')).includes('archivo'), 'la factura sube a Drive con sus bytes');
  }],

  // RONDA 2 (revisor a4a002e5): si va o no a Groq lo deciden los BYTES (la firma del archivo), no lo que dice Telegram: un JPG mandado como documento llega como
  // application/octet-stream (documents/file_3.jpg) y tiene que ir a la IA. El tipo de Telegram y la extension solo cuentan si los bytes no dicen nada.
  ['el tipo sale del archivo: los primeros bytes (la firma); si no dicen nada, el de Telegram (no el application/octet-stream); si tampoco, la extension (sin mirar mayusculas); y si no se sabe, application/octet-stream (nunca PDF por las dudas)', async () => {
    const casos = [
      [{ file_id: 'D1', mime_type: 'application/pdf' }, 'docs/f.pdf', PDF, 'application/pdf'],
      [{ file_id: 'D2', mime_type: 'image/webp' }, 'docs/f.png', PNG, 'image/png'],        // los bytes mandan sobre Telegram y la extension
      [{ file_id: 'D2b', mime_type: 'image/webp' }, 'docs/f.png', Buffer.from('xx'), 'image/webp'],   // bytes mudos: manda el tipo de Telegram
      [{ file_id: 'D2c', mime_type: 'application/octet-stream' }, 'documents/file_3.jpg', JPG, 'image/jpeg'],   // EL CASO DEL REVISOR: un JPG como documento
      [{ file_id: 'D2d', mime_type: 'application/pdf' }, 'docs/f.pdf', JPG, 'image/jpeg'],   // dice PDF y es un JPG: es un JPG
      [{ file_id: 'D2e', mime_type: 'image/jpeg' }, 'docs/f.jpg', PDF, 'application/pdf'],   // dice JPG y es un PDF: es un PDF
      [{ file_id: 'D2f', mime_type: 'application/octet-stream' }, 'documents/file_4.png', Buffer.from('xx'), 'image/png'],   // octet-stream no cuenta: sigue la extension
      [{ file_id: 'D2g', mime_type: 'application/octet-stream' }, 'documents/file_5', Buffer.from('xx'), 'application/octet-stream'],
      [{ file_id: 'D2h', mime_type: 'application/octet-stream' }, 'documents/file_6', JPG, 'image/jpeg'],
      [{ file_id: 'D3' }, 'docs/escaneo.png', Buffer.from('xx'), 'image/png'],             // la extension
      [{ file_id: 'D4' }, 'docs/FACTURA.PDF', Buffer.from('xx'), 'application/pdf'],       // mayusculas
      [{ file_id: 'D5' }, 'docs/foto.jpeg', Buffer.from('xx'), 'image/jpeg'],
      [{ file_id: 'D6' }, 'docs/file_12', PDF, 'application/pdf'],                         // sin extension: los bytes
      [{ file_id: 'D7' }, 'docs/file_13', PNG, 'image/png'],
      [{ file_id: 'D8' }, 'docs/file_14', JPG, 'image/jpeg'],
      [{ file_id: 'D9' }, 'docs/file_15', GIF, 'image/gif'],
      [{ file_id: 'D10' }, 'docs/file_16', WEBP, 'image/webp'],
      [{ file_id: 'D11' }, 'docs/file_17', Buffer.from('nada conocido'), 'application/octet-stream'],
      [{ file_id: 'D12' }, 'docs/sinextension.', Buffer.from('nada'), 'application/octet-stream'],
      [{ file_id: 'D13' }, 'docs/raro.constructor', Buffer.from('nada'), 'application/octet-stream'],   // una extension que es un nombre de objeto no es un tipo
    ];
    for (const [doc, ruta, bytes, tipo] of casos) {
      const j = await nuevo();
      const v = await pedidos(() => conArchivo(ruta, bytes, () => j.manda({ document: doc })));
      const g = aGroq(v);
      if (tipo.startsWith('image/')) assert.strictEqual(imagenDe(g[0]), `data:${tipo};base64,${bytes.toString('base64')}`, ruta);
      else assert.strictEqual(g.length, 0, 'lo que no es imagen no va a Groq: ' + ruta);
      assert.ok(String(aDrive(v)[0].body.toString('latin1')).includes(`Content-Type: ${tipo}`), `Drive recibe el mismo tipo (${ruta})`);
      for (const p of g) assert.ok(!p.todo.includes(TOKEN));
    }
  }],

  // EL TOPE ES DECISION NUESTRA (ronda 2): la doc de vision dice "Maximum allowed size for a request containing an image URL as input is 20MB" (para una URL); del base64
  // no publica un tope. Elegimos 14 MB de archivo: el pedido ENTERO (base64 = 4/3 + el texto y las claves) queda por debajo de 20 MB con ~1,3 MB de margen.
  ['un archivo que pasa nuestro tope (14 MB, para que el pedido entero quede por debajo de los 20 MB de Groq): no se le manda a Groq, se guarda en Drive y se le dice en palabras simples cuanto pesa; justo en el borde SI se manda y el pedido mide menos de 20 MB', async () => {
    const justo = Buffer.alloc(14000000, 'a'), pasado = Buffer.alloc(14000001, 'a');
    let j = await nuevo();
    let v = await pedidos(() => conArchivo('docs/f.jpg', justo, () => j.manda({ document: { file_id: 'G1', mime_type: 'image/jpeg' } })));
    assert.strictEqual(aGroq(v).length, 1, 'en el borde se manda');
    const entero = Buffer.byteLength(JSON.stringify(aGroq(v)[0].body));
    assert.ok(entero < 20000000 - 1000000, `el pedido entero mide ${entero}: tiene que dejar mas de 1 MB de margen bajo los 20 MB`);
    j = await nuevo();
    v = await pedidos(() => conArchivo('docs/f.jpg', pasado, () => j.manda({ document: { file_id: 'G2', mime_type: 'image/jpeg' } })));
    assert.strictEqual(aGroq(v).length, 0, 'pasado el tope no hay pedido a Groq');
    assert.strictEqual(aDrive(v).length, 1, 'pero la factura se guarda en Drive');
    const t = j.texto();
    assert.match(t, /pesa 14,1 MB/);
    assert.match(t, /hasta 14 MB/);
    assert.match(t, /como foto|a mano/);
    assert.ok(t.includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`), 'el link de Drive no se pierde');
    await j.toca('fprov_local');   // el pedido se cerro
    assert.doesNotMatch(j.texto(), /Confirmar carga/);
  }],

  ['si Groq igual contesta 413 (pedido demasiado grande): Rafael lee su propio mensaje (demasiado pesada, sin numeros) con el link de Drive; el error real queda en el registro; otros errores no lo dicen', async () => {
    const post = axios.post;
    const cae = (status) => async (u, ...r) => { if (/groq/.test(u)) { const e = new Error('Request failed with status code ' + status); e.response = { status, data: { error: { message: 'Request Entity Too Large' } } }; throw e; } return post(u, ...r); };
    const j = await nuevo();
    const registro = [], error = console.error;
    console.error = (...a) => registro.push(a.join(' '));
    try { await conAxios({ post: cae(413) }, () => conArchivo('docs/f.jpg', Buffer.alloc(13000000, 'a'), () => j.manda({ document: { file_id: 'G4', mime_type: 'image/jpeg' } }))); } finally { console.error = error; }
    const t = j.texto();
    assert.match(t, /La factura es demasiado pesada para la IA: mandame una foto más liviana \(o una captura\), o cargá los productos a mano\./);
    assert.doesNotMatch(t, /pesa 13,0 MB|hasta 14 MB/);   // (no se contradice: pesa menos que nuestro tope)
    assert.doesNotMatch(t, /413|Request failed|Error IA|no está disponible/);
    assert.ok(t.includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`), 'el link de Drive');
    assert.ok(registro.some((l) => l.includes('[ia]') && l.includes('413') && l.includes('Request Entity Too Large')), 'el error real queda en el registro');
    assert.strictEqual(sesionDe(j.jp).estado, '', 'el pedido se cerro');
    // con Drive caido, ademas dice que la factura NO quedo guardada
    const d = await nuevo();
    const sube = (u, ...r) => (/upload\/drive/.test(u) ? Promise.reject(new Error('Drive caido')) : cae(413)(u, ...r));
    await conAxios({ post: sube }, () => conArchivo('docs/f.jpg', Buffer.alloc(13000000, 'a'), () => d.manda({ document: { file_id: 'G5', mime_type: 'image/jpeg' } })));
    assert.match(d.texto(), /La factura es demasiado pesada para la IA/);
    assert.match(d.texto(), /La factura NO quedó guardada en Drive/);
    assert.doesNotMatch(d.texto(), /Factura guardada en Drive/);
    const k = await nuevo();
    await conAxios({ post: cae(429) }, () => k.manda({ photo: [{ file_id: 'F' }] }));
    assert.match(k.texto(), /Error IA: Request failed with status code 429/);
    assert.strictEqual(IA.esDemasiado({ response: { status: 413 } }), true);
    assert.strictEqual(IA.esDemasiado({ response: { status: 400 } }), false);
    assert.strictEqual(IA.esDemasiado(null), false);
    assert.strictEqual(IA.textoDemasiado, 'La factura es demasiado pesada para la IA: mandame una foto más liviana (o una captura), o cargá los productos a mano.');
  }],

  ['si la IA falla (se cae, no devuelve nada legible o el JSON viene roto), el mensaje igual muestra el link de Drive: la factura ya se subio', async () => {
    const post = axios.post;
    let j = await nuevo();
    await conAxios({ post: async (u, ...r) => { if (/groq/.test(u)) throw new Error('Groq caido'); return post(u, ...r); } }, () => j.manda({ photo: [{ file_id: 'F' }] }));
    assert.match(j.texto(), /❌ Error IA: Groq caido/);
    assert.ok(j.texto().includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`));
    j = await nuevo();
    sim.telegram.ocr = 'no veo ningun producto';
    await j.manda({ photo: [{ file_id: 'F' }] });
    assert.match(j.texto(), /No pude detectar productos/);
    assert.ok(j.texto().includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`));
    // y si Drive tambien fallo, el mensaje no inventa un link
    j = await nuevo();
    await conAxios({ post: async (u, ...r) => { if (/groq/.test(u)) throw new Error('Groq caido'); if (/upload\/drive/.test(u)) throw new Error('Drive caido'); return post(u, ...r); } }, () => j.manda({ photo: [{ file_id: 'F' }] }));
    assert.match(j.texto(), /❌ Error IA: Groq caido/);
    assert.doesNotMatch(j.texto(), /Factura guardada en Drive/);
  }],

  // UNA FOTO es JPEG por ser foto (Telegram las entrega como JPEG): si su ruta no tiene extension y sus bytes no tienen firma, igual va a la IA como image/jpeg.
  ['una foto cuya ruta no tiene extension y cuyos bytes no tienen firma conocida: es image/jpeg y va a Groq (y a Drive con ese tipo)', async () => {
    const j = await nuevo();
    const v = await pedidos(() => conArchivo('fotos/sin-extension', Buffer.from('nada'), () => j.manda({ photo: [{ file_id: 'F' }] })));
    assert.strictEqual(aGroq(v).length, 1);
    assert.strictEqual(imagenDe(aGroq(v)[0]), `data:image/jpeg;base64,${Buffer.from('nada').toString('base64')}`);
    assert.ok(String(aDrive(v)[0].body.toString('latin1')).includes('Content-Type: image/jpeg'));
  }],

  ['si no se puede bajar el archivo de Telegram: lo dice (no "Error IA"), no le manda nada a Groq ni a Drive, nunca muestra el token y cierra el pedido', async () => {
    const j = await nuevo();
    const get = axios.get;
    const registro = [], error = console.error;
    console.error = (...a) => registro.push(a.join(' '));
    let v;
    try { v = await pedidos(() => conAxios({ get: async (u, o) => { if (/api\.telegram\.org\/file\//.test(u)) throw new Error('Telegram no contesta'); return get(u, o); } }, () => j.manda({ photo: [{ file_id: 'F' }] }))); } finally { console.error = error; }
    assert.deepStrictEqual(registro, ['[factura] no pude bajar el archivo de Telegram: Telegram no contesta'], 'el motivo real queda en el registro, con su rotulo');
    assert.strictEqual(aGroq(v).length, 0, 'sin archivo no hay pedido a Groq');
    assert.strictEqual(aDrive(v).length, 0, 'ni a Drive');
    assert.match(j.texto(), /❌ No pude bajar el archivo de Telegram/);
    assert.doesNotMatch(j.texto(), /Error IA/);
    assert.ok(!j.texto().includes(TOKEN));
    await j.toca('fprov_local');   // la sesion se cerro: el boton viejo no hace nada
    assert.doesNotMatch(j.texto(), /Confirmar carga/);
  }],

  ['bajarDeTelegram: arma la direccion con el token (la unica vez que se arma), baja con el tope de 60 s, devuelve los bytes como Buffer y, si Telegram falla, la falla sube', async () => {
    const v = await pedidos(async () => {
      const b = await bajarDeTelegram('fotos/archivo.jpg');
      assert.ok(Buffer.isBuffer(b));
      assert.strictEqual(b.toString(), 'archivo');
    });
    assert.deepStrictEqual(v.map((p) => p.url), [`https://api.telegram.org/file/bot${TOKEN}/fotos/archivo.jpg`]);
    const get = axios.get, vistos = [];
    axios.get = (u, o) => { vistos.push(o); return get(u, o); };
    try { await bajarDeTelegram('fotos/x.jpg'); } finally { axios.get = get; }
    assert.deepStrictEqual(vistos, [{ responseType: 'arraybuffer', timeout: 60000 }]);
    axios.get = async () => ({ data: new Uint8Array([97, 98]) });   // (axios con arraybuffer devuelve Buffer; igual los bytes salen SIEMPRE como Buffer)
    try { const b = await bajarDeTelegram('x'); assert.ok(Buffer.isBuffer(b)); assert.strictEqual(b.toString(), 'ab'); } finally { axios.get = get; }
    axios.get = async () => { throw new Error('sin red'); };
    try { await assert.rejects(() => bajarDeTelegram('x'), /sin red/); } finally { axios.get = get; }
  }],

  ['lib/factura-ia.js: el tope de Groq, el tamano en palabras, el tipo y la imagen en base64', () => {
    assert.strictEqual(IA.TOPE_ARCHIVO_MB, 14);
    assert.strictEqual(IA.pesaDemasiado(Buffer.alloc(14000000)), false);
    assert.strictEqual(IA.pesaDemasiado(Buffer.alloc(14000001)), true);
    assert.strictEqual(IA.mbTexto(Buffer.alloc(14000001)), '14,1');
    assert.strictEqual(IA.mbTexto(Buffer.alloc(14100000)), '14,1');
    assert.strictEqual(IA.mbTexto(Buffer.alloc(0)), '0,0');
    assert.strictEqual(IA.tipoDeArchivo('image/png', 'x.pdf', PDF), 'application/pdf');   // los bytes mandan
    assert.strictEqual(IA.tipoDeArchivo('image/png', 'x.pdf', Buffer.from('zz')), 'image/png');   // bytes mudos: Telegram
    assert.strictEqual(IA.tipoDeArchivo('', 'x.PNG', Buffer.from('zz')), 'image/png');
    assert.strictEqual(IA.tipoDeArchivo('application/octet-stream', 'x.jpg', JPG), 'image/jpeg');
    assert.strictEqual(IA.tipoDeArchivo('application/octet-stream', 'x', Buffer.from('zz')), 'application/octet-stream');
    assert.strictEqual(IA.textoNoLee('application/pdf'), 'La IA lee fotos de la factura, no PDF: mandame una foto o una captura de la factura, o cargá los productos a mano.');
    assert.strictEqual(IA.textoNoLee('application/zip'), 'La IA lee solo fotos de la factura (JPG o PNG): mandame una foto o una captura, o cargá los productos a mano.');
    assert.strictEqual(IA.textoPesa(Buffer.alloc(14000001)), 'La factura pesa 14,1 MB y la IA lee hasta 14 MB. Mandala como foto (más liviana) o cargá los productos a mano.');
    for (const [ext, tipo] of [['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['gif', 'image/gif'], ['webp', 'image/webp'], ['pdf', 'application/pdf']]) {
      assert.strictEqual(IA.tipoDeArchivo(undefined, `docs/x.${ext}`, Buffer.from('nada')), tipo, ext);   // (cada extension, con bytes que no dicen nada)
    }
    assert.strictEqual(IA.tipoDeArchivo(undefined, 'x', PDF), 'application/pdf');
    assert.strictEqual(IA.tipoDeArchivo(undefined, undefined, Buffer.from('zz')), 'application/octet-stream');
    // LA FIRMA va AL PRINCIPIO y entera (Stryker, 21/12/2026): la misma firma corrida un byte no es esa firma; y cada letra cuenta
    const corrida = (b) => Buffer.concat([Buffer.from('x'), b]);
    for (const [firma, tipo] of [[PDF, 'application/pdf'], [PNG, 'image/png'], [JPG, 'image/jpeg'], [GIF, 'image/gif'], [Buffer.from('GIF87a....'), 'image/gif'], [WEBP, 'image/webp']]) {
      assert.strictEqual(IA.tipoDeArchivo(undefined, 'x', firma), tipo, 'la firma sola: ' + tipo);
      assert.strictEqual(IA.tipoDeArchivo(undefined, 'x', corrida(firma)), 'application/octet-stream', 'corrida un byte no es ' + tipo);
    }
    assert.strictEqual(IA.tipoDeArchivo(undefined, 'x', Buffer.from('%PDF')), 'application/octet-stream');   // el guion es parte de la firma
    assert.strictEqual(IA.tipoDeArchivo(undefined, 'x', Buffer.concat([Buffer.from('RIFF....WEB'), Buffer.from('X')])), 'application/octet-stream');   // WEBP: la P final es parte de la firma
    // WEBP: los 4 bytes del medio (el largo) pueden ser CUALQUIERA, tambien espacios y saltos de renglon
    for (const medio of [[0x20, 0x20, 0x20, 0x20], [0x0a, 0x0d, 0x09, 0x0c], [0xa0, 0x0b, 0x00, 0xff]]) {
      assert.strictEqual(IA.tipoDeArchivo(undefined, 'x', Buffer.concat([Buffer.from('RIFF'), Buffer.from(medio), Buffer.from('WEBPVP8 ')])), 'image/webp', 'medio ' + medio);
    }
    // la extension es la ULTIMA (despues del ultimo punto), no la primera
    assert.strictEqual(IA.tipoDeArchivo(undefined, 'docs/a.pdf.png', Buffer.from('zz')), 'image/png');
    assert.strictEqual(IA.tipoDeArchivo(undefined, 'docs/a.png.exe', Buffer.from('zz')), 'application/octet-stream');
    // sin cuerpo de error en la respuesta: no tira, no es "modelo caido"
    assert.strictEqual(IA.iaNoDisponible({ response: { status: 400, data: {} } }), false);
    assert.strictEqual(IA.iaNoDisponible({ response: { status: 400 } }), false);
    assert.strictEqual(IA.iaNoDisponible({ response: { status: 400, data: { error: { code: 'otra' } } } }), false);
    assert.strictEqual(IA.imagenParaGroq(Buffer.from('ab'), 'image/png'), 'data:image/png;base64,YWI=');
  }],
]);
