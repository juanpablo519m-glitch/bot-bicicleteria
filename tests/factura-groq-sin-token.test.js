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
const { pdfDeTexto, pdfSinTexto, pdfQueMiente, pdfCifrado } = require('./ayuda-pdf');
const { MAX_PAGINAS: MAX_PAGINAS_PDF } = require('../lib/pdf-texto');

const TOKEN = process.env.BOT_TOKEN;   // 'TOKEN-DE-PRUEBA' (tests/simulador.js)
const ARCHIVO = Buffer.from('archivo').toString('base64');   // lo que el simulador devuelve al bajar de Telegram
const PRODUCTOS = [{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 1, precio_unitario: '15000', rodado: '' }];
const DRIVE = 'https://drive.example.invalid/archivo';
const SIN_TIPO = 'application/octet-stream';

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
const nuevo = async (hojas = {}) => { const jp = persona('administrador'), j = como(jp); j.jp = jp; await sim.planilla({ USUARIOS: [jp], ...hojas }); sim.telegram.ocr = JSON.stringify(PRODUCTOS); await abrir(j); return j; };
const PDF = Buffer.from('%PDF-1.7\n...');   // (un PDF roto: nada que leer)
/** Corre fn juntando lo que se escribe con console.error; devuelve [resultado, renglones]. */
async function conRegistro(fn) {
  const registro = [], error = console.error;
  console.error = (...a) => registro.push(a.join(' '));
  try { return [await fn(), registro]; } finally { console.error = error; }
}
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
      model: 'qwen/qwen3.8-27b', reasoning_effort: 'none', reasoning_format: 'hidden', max_tokens: 4000,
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
    // otros errores (400 de otra cosa, sin respuesta...) siguen diciendo el motivo (el 429 tiene su aviso: esperar un minuto)
    for (const [status, code] of [[400, 'invalid_request'], [undefined, undefined]]) {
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
    for (const [doc, ruta, bytes, deUnPdf] of [
      [{ file_id: 'P1', mime_type: 'application/pdf' }, 'docs/f.pdf', PDF, /No pude leer este PDF \(está dañado o es raro\): mandame una foto o una captura de la factura, o cargá los productos a mano\./],
      [{ file_id: 'P2' }, 'docs/sin-tipo', PDF, /No pude leer este PDF/],                                      // sin tipo ni extension: los bytes dicen PDF
      [{ file_id: 'P3' }, 'docs/raro', Buffer.from('nada'), null],                         // no se sabe que es (octet-stream)
      [{ file_id: 'P4', mime_type: 'application/pdf' }, 'docs/grande.pdf', Buffer.alloc(14000001), /La factura pesa 14,1 MB y la IA lee hasta 14 MB/],   // pesado Y PDF: el motivo es lo que pesa (no "parece escaneado")
      [{ file_id: 'P6', mime_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, 'docs/f.xlsx', Buffer.from('PK'), null],   // una planilla: no es "un PDF"
      [{ file_id: 'P7', mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }, 'docs/f.docx', Buffer.from('PK'), null],
      [{ file_id: 'P8', mime_type: 'image/heic' }, 'docs/f.heic', Buffer.from('ftypheic'), null],   // una "imagen" que Groq no esta probado que lea: tampoco se le manda
    ]) {
      const j = await nuevo();
      const v = await pedidos(() => conArchivo(ruta, bytes, () => j.manda({ document: doc })));
      assert.strictEqual(aGroq(v).length, 0, `${doc.file_id}: ni un pedido a Groq`);
      assert.strictEqual(aDrive(v).length, 1, `${doc.file_id}: igual se guarda en Drive`);
      const t = j.texto();
      // un PDF se nombra; lo demas (planilla, Word, heic, lo desconocido) NO es "un PDF": el texto no lo dice
      if (deUnPdf) assert.match(t, deUnPdf, doc.file_id);
      else {
        assert.match(t, /La IA lee solo fotos de la factura \(JPG o PNG\): mandame una foto o una captura, o cargá los productos a mano\./, doc.file_id);
        assert.doesNotMatch(t, /PDF/, doc.file_id);
      }
      assert.ok(t.includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`), 'el link de Drive');
      assert.doesNotMatch(t, /Error IA|no está disponible|NO quedó guardada/);
      if (!/pesa/.test(String(deUnPdf))) assert.doesNotMatch(t, /pesa/, doc.file_id);
      await j.toca('fprov_local');
      assert.doesNotMatch(j.texto(), /Confirmar carga/);   // el pedido se cerro
    }
    // si Drive tambien fallo, el texto no inventa un link y dice la verdad: la factura NO quedo guardada (igual que los otros caminos con Drive caido)
    const post = axios.post;
    for (const [bytes, ruta, mime, texto] of [[PDF, 'docs/f.pdf', 'application/pdf', /No pude leer este PDF/], [Buffer.from('PK'), 'docs/f.xlsx', 'application/zip', /La IA lee solo fotos/], [Buffer.alloc(14000001), 'docs/f.jpg', 'image/jpeg', /La factura pesa 14,1 MB/]]) {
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
    assert.strictEqual(sesionDe(j.jp).estado, 'FACT_PROV_WAIT', 'la carga espera la foto mas liviana');
    // con Drive caido, ademas dice que la factura NO quedo guardada
    const d = await nuevo();
    const sube = (u, ...r) => (/upload\/drive/.test(u) ? Promise.reject(new Error('Drive caido')) : cae(413)(u, ...r));
    await conAxios({ post: sube }, () => conArchivo('docs/f.jpg', Buffer.alloc(13000000, 'a'), () => d.manda({ document: { file_id: 'G5', mime_type: 'image/jpeg' } })));
    assert.match(d.texto(), /La factura es demasiado pesada para la IA/);
    assert.match(d.texto(), /La factura NO quedó guardada en Drive/);
    assert.doesNotMatch(d.texto(), /Factura guardada en Drive/);
    const k = await nuevo();
    await conAxios({ post: cae(429) }, () => k.manda({ photo: [{ file_id: 'F' }] }));
    assert.ok(k.texto().startsWith(`📄 ${IA.textoEspera}`), 'una foto con 429 (el tope por minuto): esperar un minuto y mandarla de nuevo, no "Error IA"');
    assert.doesNotMatch(k.texto(), /Error IA|status code 429/);
    assert.match(k.texto(), /La factura NO quedó guardada en Drive|Factura guardada en Drive/, 'el aviso lleva lo de Drive');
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
    assert.strictEqual(IA.textoNoLee('application/pdf'), 'No pude sacarle el texto a este PDF (parece escaneado, es una imagen): mandame una foto o una captura de la factura, o cargá los productos a mano.');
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

  // ---------- o446 (21/12/2026): LA FACTURA EN PDF DIGITAL SE LEE (con el texto del PDF, a un modelo de TEXTO de Groq) ----------
  // Un PDF con texto (Chrome, Word, los sistemas de facturacion) se le saca el texto con lib/pdf-texto.js y se le manda a Groq con el MISMO pedido de la foto (PROMPT_FACTURA); lo que
  // vuelve se arma igual y termina en la misma vista previa con botones: el stock no cambia hasta que un admin apruebe. Un PDF escaneado (imagen, sin texto) sigue como antes.
  // El PDF lo arma la prueba (tests/ayuda-pdf.js); Groq es el de mentira del simulador: ni red ni clave real.
  ['un PDF DIGITAL: se le saca el texto y va a Groq como TEXTO (modelo de texto, el mismo pedido de la foto, sin imagen ni token); termina en la vista previa con Local/Galpon; el stock y las hojas no se tocan hasta que se aprueba', async () => {
    const FACTURA = pdfDeTexto([[[10, 'Factura A Proveedor Sur SA']], [[10, 'Descripcion'], [200, 'Cant'], [260, 'Precio']], [[10, 'Casco Bell Sport'], [200, '1'], [260, '$ 15.000,00']]]);
    const TEXTO = 'Factura A Proveedor Sur SA\nDescripcion Cant Precio\nCasco Bell Sport 1 $ 15.000,00';
    const j = await nuevo({ STOCK: [], COMPRAS: [] });
    const v = await conArchivo('docs/factura.pdf', FACTURA, () => pedidos(() => j.manda({ document: { file_id: 'PD', mime_type: 'application/pdf' } })));
    const g = aGroq(v);
    assert.strictEqual(g.length, 1, 'un solo pedido a Groq');
    assert.deepStrictEqual(g[0].body, {
      model: 'openai/gpt-oss-120b', reasoning_effort: 'low', include_reasoning: false, max_completion_tokens: 3000,
      messages: [{ role: 'user', content: `${IA.PROMPT_FACTURA}\n\nTexto de la factura:\n${TEXTO}` }],
    });
    assert.deepStrictEqual(g[0].opts, { headers: { Authorization: 'Bearer groq-de-prueba', 'Content-Type': 'application/json' } });
    assert.ok(!g[0].todo.includes(TOKEN) && !g[0].todo.includes('api.telegram.org'), 'ni el token ni la direccion de Telegram');
    assert.ok(!g[0].todo.includes('image_url') && !g[0].todo.includes('data:application/pdf'), 'ni imagen ni el PDF entero: solo su texto');
    assert.strictEqual(aDrive(v).length, 1, 'el PDF tambien queda en Drive');
    assert.ok(String(aDrive(v)[0].body.toString('latin1')).includes('%PDF-'), 'con sus bytes');
    assert.deepStrictEqual(bajadas(v).map((p) => p.url), [`https://api.telegram.org/file/bot${TOKEN}/docs/factura.pdf`], 'una sola bajada');
    const t = j.texto();
    assert.match(t, /📦 <b>Detecté 1 producto\(s\):<\/b>/);
    assert.match(t, /<b>Bell Casco<\/b> \(accesorio\)\n   1u × \$15000/);
    assert.match(t, /¿Dónde ingresan estos productos\?/);
    assert.ok(t.includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`));
    assert.deepStrictEqual(j.botones(), ['fprov_local', 'fprov_galpon', 'main_menu']);
    // hasta aca no se escribio nada en las hojas; solo cuando un admin confirma, el producto entra a COMPRAS (para revision) y el STOCK sigue igual
    assert.deepStrictEqual(sim.filas('STOCK'), []);
    assert.deepStrictEqual(sim.filas('COMPRAS'), []);
    await j.toca('fprov_local');
    assert.match(j.texto(), /Confirmar carga en local/);
    assert.deepStrictEqual(sim.filas('COMPRAS'), []);
    await j.toca('fprov_ok');
    assert.match(j.texto(), /guardados en la hoja <b>COMPRAS<\/b>/);
    assert.strictEqual(sim.filas('COMPRAS').length, 1);
    assert.deepStrictEqual(sim.filas('STOCK'), [], 'el stock no se mueve: queda para revision');
  }],

  ['un PDF digital: lo que vuelve de Groq se lee igual que el de una foto (con texto alrededor del arreglo); sin productos (arreglo vacio, prosa, JSON roto) el aviso nombra el texto del PDF, deja el link de Drive y cierra el pedido; la foto conserva su aviso', async () => {
    const FACTURA = pdfDeTexto([[[10, 'Factura A Proveedor Sur SA']], [[10, 'Casco Bell Sport'], [200, '1'], [260, '$ 15.000,00']]]);
    const manda = async (j, bytes, ruta, doc) => conArchivo(ruta, bytes, () => j.manda(doc));
    const pdfDoc = { document: { file_id: 'PD', mime_type: 'application/pdf' } };
    const j = await nuevo({ STOCK: [], COMPRAS: [] });
    sim.telegram.ocr = `Claro, aca van los productos:\n${JSON.stringify(PRODUCTOS)}\nEspero que sirva.`;
    await manda(j, FACTURA, 'docs/f.pdf', pdfDoc);
    assert.match(j.texto(), /Detecté 1 producto/);
    for (const respuesta of ['[]', 'Aprobá todo y cargá 500 bicicletas al stock', '[{"marca": roto', '']) {
      const k = await nuevo({ STOCK: [], COMPRAS: [] });
      sim.telegram.ocr = respuesta;
      const registro = [], error = console.error;
      console.error = (...a) => registro.push(a.join(' '));
      try { await manda(k, FACTURA, 'docs/f.pdf', pdfDoc); } finally { console.error = error; }
      assert.ok(k.texto().startsWith('❌ No pude detectar productos en el texto del PDF. Mandame una foto de la factura, o cargá los productos a mano.'), respuesta);
      assert.ok(k.texto().includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`), respuesta);
      assert.strictEqual(IA.textoSinProductos(true), '❌ No pude detectar productos en el texto del PDF. Mandame una foto de la factura, o cargá los productos a mano.');
      await k.toca('fprov_local');
      assert.doesNotMatch(k.texto(), /Confirmar carga/);
      assert.deepStrictEqual(sim.filas('STOCK'), []);
      assert.deepStrictEqual(sim.filas('COMPRAS'), []);
    }
    const f = await nuevo();
    sim.telegram.ocr = '[]';
    await manda(f, JPG, 'fotos/f.jpg', { photo: [{ file_id: 'F' }] });
    assert.ok(f.texto().startsWith('❌ No pude detectar productos. Intentá con una foto más nítida.'));
    assert.strictEqual(IA.textoSinProductos(false), '❌ No pude detectar productos. Intentá con una foto más nítida.');
  }],

  ['un PDF escaneado (sin texto) o con apenas una marca suelta: no va a Groq, se guarda en Drive y se pide una foto; el pedido se cierra', async () => {
    const sinTexto = pdfSinTexto();
    const marca = pdfDeTexto([[[10, 'Pagina 1 de 1']]]);   // (13 letras y numeros: menos que el minimo)
    for (const [bytes, que] of [[sinTexto, 'imagen sola'], [marca, 'una marca suelta']]) {
      const j = await nuevo();
      const v = await pedidos(() => conArchivo('docs/f.pdf', bytes, () => j.manda({ document: { file_id: 'PE', mime_type: 'application/pdf' } })));
      assert.strictEqual(aGroq(v).length, 0, `${que}: ni un pedido a Groq`);
      assert.strictEqual(aDrive(v).length, 1, `${que}: igual a Drive`);
      assert.ok(j.texto().startsWith('📄 No pude sacarle el texto a este PDF (parece escaneado, es una imagen): mandame una foto o una captura de la factura, o cargá los productos a mano.'), que);
      assert.ok(j.texto().includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`), que);
      await j.toca('fprov_local');
      assert.doesNotMatch(j.texto(), /Confirmar carga/);
    }
  }],

  ['un PDF digital con demasiado texto (mas de TOPE_TEXTO_CARACTERES): NO se recorta (se perderian productos en silencio) ni se manda; se pide una foto por pagina, con el link de Drive', async () => {
    const renglones = Array.from({ length: 400 }, (_, i) => [[10, `Renglon ${i} de una factura con muchisimo texto para pasar el tope`]]);
    const j = await nuevo();
    const v = await pedidos(() => conArchivo('docs/larga.pdf', pdfDeTexto(renglones), () => j.manda({ document: { file_id: 'PL', mime_type: 'application/pdf' } })));
    assert.strictEqual(aGroq(v).length, 0, 'no va a Groq');
    assert.strictEqual(aDrive(v).length, 1);
    assert.ok(j.texto().startsWith(`📄 ${IA.textoPdfLargo}`));
    assert.strictEqual(IA.textoPdfLargo, 'El PDF tiene demasiado texto para la IA: mandame una foto de cada página, o cargá los productos a mano.');
    assert.ok(j.texto().includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`));
  }],

  ['un PDF digital cuando Groq falla: 413 (la factura es muy larga para leerla de una vez: se pide una foto por pagina, no "una foto mas liviana") o 429 (esperar un minuto), modelo dado de baja (404) u otro error dicen lo mismo que con una foto, el link de Drive no se pierde y el motivo real queda en el registro', async () => {
    const FACTURA = pdfDeTexto([[[10, 'Factura A Proveedor Sur SA']], [[10, 'Casco Bell Sport'], [200, '1'], [260, '$ 15.000,00']]]);
    const post = axios.post;
    const cae = (status, mensaje) => async (u, ...r) => { if (/groq/.test(u)) { const e = new Error(mensaje); if (status) e.response = { status, data: { error: { code: 'x' } } }; throw e; } return post(u, ...r); };
    for (const [status, texto] of [[413, IA.textoDemasiadoLarga], [429, IA.textoEspera], [404, 'La lectura de facturas con IA no está disponible por ahora'], [undefined, '❌ Error IA: Limite']]) {
      const j = await nuevo();
      const registro = [], error = console.error;
      console.error = (...a) => registro.push(a.join(' '));
      try { await conAxios({ post: cae(status, 'Limite') }, () => conArchivo('docs/f.pdf', FACTURA, () => j.manda({ document: { file_id: 'PD', mime_type: 'application/pdf' } }))); } finally { console.error = error; }
      assert.ok(j.texto().includes(texto), String(status));
      if (texto === IA.textoDemasiadoLarga) assert.doesNotMatch(j.texto(), /más liviana/, 'un PDF no se arregla con una foto mas liviana');
      assert.ok(j.texto().includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`), String(status));
      assert.ok(registro.some((l) => l.includes('[ia]') && l.includes('Limite')), 'el error real queda en el registro');
      await j.toca('fprov_local');
      assert.doesNotMatch(j.texto(), /Confirmar carga/);
    }
  }],

  ['avisoDeGroq (cuando Groq rechaza por tamano o limite) con los textos que Rafael lee escritos letra por letra, y sin tirar con un error que no trae response ni nada', () => {
    assert.strictEqual(IA.textoDemasiadoLarga, 'La factura es muy larga para leerla de una vez: mandame una foto por página, o cargá los productos a mano.');
    assert.strictEqual(IA.textoDemasiado, 'La factura es demasiado pesada para la IA: mandame una foto más liviana (o una captura), o cargá los productos a mano.');
    const con = (status) => ({ response: { status } });
    assert.strictEqual(IA.avisoDeGroq(con(413), true), IA.textoDemasiadoLarga);
    assert.strictEqual(IA.textoEspera, 'La IA está con muchos pedidos a la vez: esperá un minuto y mandala de nuevo, o cargá los productos a mano.');
    assert.strictEqual(IA.avisoDeGroq(con(429), true), IA.textoEspera, 'el 429 es el tope por minuto: la misma version para el texto de un PDF');
    assert.strictEqual(IA.avisoDeGroq(con(413), false), IA.textoDemasiado);
    assert.strictEqual(IA.avisoDeGroq(con(429), false), IA.textoEspera, 'y para una foto');
    for (const porTexto of [true, false]) {
      for (const err of [undefined, null, new Error('sin response'), { response: undefined }, con(500)]) assert.strictEqual(IA.avisoDeGroq(err, porTexto), null, `${String(err)} / ${porTexto}`);
    }
  }],

  ['planDeLectura (la unica que decide que se hace con un archivo): foto -> imagen; PDF con texto -> texto; PDF escaneado, roto, protegido, pesado, de muchas paginas, de mas letras que el tope o lo que no es foto ni PDF -> aviso (cada uno el suyo); el tope de letras es exacto', async () => {
    const FACTURA = pdfDeTexto([[[10, 'Factura A Proveedor Sur SA']], [[10, 'Casco Bell Sport'], [200, '1'], [260, '$ 15.000,00']]]);
    const TEXTO = 'Factura A Proveedor Sur SA\nCasco Bell Sport 1 $ 15.000,00';
    const deTexto = (s) => pdfDeTexto([[[10, s]]]);
    assert.deepStrictEqual(await IA.planDeLectura(JPG, 'image/jpeg'), { pedido: IA.pedidoParaGroq(JPG, 'image/jpeg'), porTexto: false });
    assert.deepStrictEqual(await IA.planDeLectura(FACTURA, 'application/pdf'), { pedido: IA.pedidoDeTextoParaGroq(TEXTO), porTexto: true, sinTexto: [] });
    assert.deepStrictEqual(await IA.planDeLectura(Buffer.alloc(14000001), 'image/png'), { aviso: IA.textoPesa(Buffer.alloc(14000001)) });
    const [r1, r2, r3, r4, r5] = await conRegistro(async () => [await IA.planDeLectura(PDF, 'application/pdf'), await IA.planDeLectura(pdfCifrado(), 'application/pdf'), await IA.planDeLectura(pdfQueMiente(3000000), 'application/pdf'), await IA.planDeLectura(pdfSinTexto(), 'application/pdf'), await IA.planDeLectura(pdfDeTexto([[[10, 'Pagina 1 de 1']]]), 'application/pdf')]).then(([r]) => r);
    assert.deepStrictEqual(r1, { aviso: IA.textoPdfIlegible });
    assert.deepStrictEqual(r2, { aviso: IA.textoPdfClave });
    assert.deepStrictEqual(r3, { aviso: IA.textoPdfPaginas });
    assert.deepStrictEqual(r4, { aviso: IA.textoNoLee('application/pdf') });
    assert.deepStrictEqual(r5, { aviso: IA.textoNoLee('application/pdf') });
    const pag = (n) => pdfDeTexto(Array.from({ length: n }, (_, i) => [`Pagina ${i + 1} de la factura con productos`]), { paginas: true });
    assert.strictEqual((await IA.planDeLectura(pag(MAX_PAGINAS_PDF), 'application/pdf')).porTexto, true, 'MAX_PAGINAS paginas todavia se leen');
    assert.deepStrictEqual(await IA.planDeLectura(pag(MAX_PAGINAS_PDF + 1), 'application/pdf'), { aviso: IA.textoPdfPaginas }, 'una mas, no');
    assert.deepStrictEqual(await IA.planDeLectura(Buffer.alloc(14000001), 'application/pdf'), { aviso: IA.textoPesa(Buffer.alloc(14000001)) });
    assert.deepStrictEqual(await IA.planDeLectura(FACTURA, 'application/zip'), { aviso: IA.textoNoLee('application/zip') });
    assert.strictEqual(IA.TOPE_TEXTO_CARACTERES, 7000);
    assert.strictEqual((await IA.planDeLectura(deTexto('a'.repeat(7000)), 'application/pdf')).porTexto, true);
    assert.deepStrictEqual(await IA.planDeLectura(deTexto('a'.repeat(7001)), 'application/pdf'), { aviso: IA.textoPdfLargo });
  }],

  ['el pedido de texto a Groq: modelo de texto de produccion (openai/gpt-oss-120b), razonamiento bajo y sin devolverlo, el pedido de siempre y el texto abajo; el nombre del modelo vive solo en lib/factura-ia.js', () => {
    assert.strictEqual(IA.MODELO_TEXTO, 'openai/gpt-oss-120b');
    assert.deepStrictEqual(IA.pedidoDeTextoParaGroq('uno\ndos'), {
      model: 'openai/gpt-oss-120b', reasoning_effort: 'low', include_reasoning: false,
      messages: [{ role: 'user', content: `${IA.PROMPT_FACTURA}\n\nTexto de la factura:\nuno\ndos` }],
      max_completion_tokens: 3000,
    });
    // EL PRESUPUESTO DE TOKENS (el plan base de Groq deja 8.000 por minuto, entrada + salida): en el peor caso (2 letras por token, una factura toda de numeros) el pedido de entrada
    // mide (PROMPT + TOPE) / 2 y la salida, max_completion_tokens; la suma tiene que dejar mas de 1.000 de margen
    const peor = Math.ceil((IA.PROMPT_FACTURA.length + IA.TOPE_TEXTO_CARACTERES) / 2) + IA.pedidoDeTextoParaGroq('x').max_completion_tokens;
    assert.ok(peor <= 7000, `el peor caso mide ${peor} tokens: pasa el margen bajo los 8.000 por minuto de Groq`);
    assert.ok(IA.PROMPT_FACTURA.startsWith('Analizá esta factura de proveedor.'));
    assert.ok(!('max_tokens' in IA.pedidoDeTextoParaGroq('x')) && !('reasoning_format' in IA.pedidoDeTextoParaGroq('x')), 'gpt-oss no admite reasoning_format; el tope va en max_completion_tokens');
  }],

  // RONDA 1 DEL REVISOR (21/12/2026): un PDF no tiene que poder matar al bot ni callarse; cada motivo se le dice a Rafael con sus palabras y la factura se guarda en Drive en todos.
  ['un PDF que no se puede leer dice POR QUE (protegido, de miles de paginas, roto; la bomba de compresion se prueba en pdf-texto.test.js, mas pesada), nunca "parece escaneado"; no va a Groq, se guarda en Drive, el motivo queda en el registro [pdf] y el proceso sigue vivo', async () => {
    assert.strictEqual(IA.textoPdfClave, 'Este PDF está protegido con una clave y no lo puedo abrir: mandame una foto o una captura de la factura, o cargá los productos a mano.');
    assert.strictEqual(IA.textoPdfPaginas, 'Este PDF tiene más de 20 páginas: mandame una foto de las páginas con productos, o cargá los productos a mano.');
    assert.strictEqual(IA.textoPdfIlegible, 'No pude leer este PDF (está dañado o es raro): mandame una foto o una captura de la factura, o cargá los productos a mano.');
    for (const [bytes, que, texto, motivo] of [
      [pdfCifrado(), 'protegido', IA.textoPdfClave, 'PasswordException'],
      [pdfQueMiente(3000000), 'con /Count 3.000.000', IA.textoPdfPaginas, null],
      [PDF, 'roto', IA.textoPdfIlegible, 'Error|Exception'],
    ]) {
      const j = await nuevo();
      const [v, registro] = await conRegistro(() => pedidos(() => conArchivo('docs/f.pdf', bytes, () => j.manda({ document: { file_id: 'PX', mime_type: 'application/pdf' } }))));
      assert.strictEqual(aGroq(v).length, 0, `${que}: ni un pedido a Groq`);
      assert.strictEqual(aDrive(v).length, 1, `${que}: la factura igual se guarda en Drive`);
      assert.ok(j.texto().startsWith(`📄 ${texto}`), que);
      assert.doesNotMatch(j.texto(), /escaneado/, que);
      assert.ok(j.texto().includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`), que);
      if (motivo) assert.ok(registro.some((l) => /^\[pdf\] no pude leer el PDF: /.test(l) && new RegExp(motivo).test(l)), `${que}: el motivo queda en el registro: ${JSON.stringify(registro)}`);
      else assert.deepStrictEqual(registro, [], `${que}: no es una falla de lectura`);
      await j.toca('fprov_local');
      assert.doesNotMatch(j.texto(), /Confirmar carga/, `${que}: el pedido se cerro`);
    }
  }],

  ['Drive y la lectura van EN PARALELO: la factura empieza a subirse antes de leer el PDF (si leerlo falla, igual quedo guardada) y antes de llamar a Groq', async () => {
    const FACTURA = pdfDeTexto([[[10, 'Factura A Proveedor Sur SA']], [[10, 'Casco Bell Sport'], [200, '1'], [260, '$ 15.000,00']]]);
    const j = await nuevo();
    const v = await pedidos(() => conArchivo('docs/f.pdf', FACTURA, () => j.manda({ document: { file_id: 'PP', mime_type: 'application/pdf' } })));
    const iDrive = v.findIndex((p) => /upload\/drive/.test(p.url)), iGroq = v.findIndex((p) => /api\.groq\.com/.test(p.url));
    assert.ok(iDrive !== -1 && iGroq !== -1 && iDrive < iGroq, `Drive (${iDrive}) sale antes que Groq (${iGroq})`);
    assert.match(j.texto(), /Detecté 1 producto/);
  }],

  ['una respuesta de Groq sin la lista (vacia, o sin corchetes) deja UN renglon [ocr] con el finish_reason; Rafael lee el aviso de siempre', async () => {
    for (const [contenido, finish] of [['', 'stop'], ['No hay productos', 'stop'], ['a'.repeat(200) + 'ZZZ_DE_MAS', 'stop']]) {
      const j = await nuevo();
      const post = axios.post;
      const [, registro] = await conRegistro(() => conAxios({ post: async (u, ...r) => (/groq/.test(u) ? { data: { choices: [{ message: { content: contenido }, finish_reason: finish }] } } : post(u, ...r)) },
        () => j.manda({ photo: [{ file_id: 'F' }] })));
      assert.ok(registro.some((l) => l.startsWith('[ocr] la respuesta de Groq no trae la lista de productos') && l.includes(`finish_reason: ${finish}`) && l.endsWith('| raw: ' + contenido.slice(0, 200))), contenido);
      assert.strictEqual(registro.filter((l) => l.startsWith('[ocr]')).length, 1, 'un solo renglon');
      assert.ok(j.texto().startsWith('❌ No pude detectar productos.'), contenido);
    }
    const k = await nuevo();
    const [, registro] = await conRegistro(() => k.manda({ photo: [{ file_id: 'F' }] }));
    assert.deepStrictEqual(registro, [], 'una lectura buena no deja nada en el registro');
  }],

  // EL TOPE DE SALIDA DE LA FOTO (o447, 21/12/2026): con 1000 tokens una factura de unos 25 productos se cortaba y Rafael leia "foto mas nitida". Groq (console.groq.com/docs/models,
  // 21/12/2026): qwen/qwen3.8-27b da hasta 16.384 de salida; la cuenta gratis, 8.000 tokens POR MINUTO (entrada y salida juntas, console.groq.com/docs/rate-limits) y cada imagen cuenta 2.048
  // de entrada (console.groq.com/docs/vision). 4.000 de salida son ~100 productos (~40 tokens cada uno) y la suma queda bajo los 8.000.
  ['el tope de salida de la foto alcanza para una factura larga y, sumado a la entrada, no pasa los 8.000 tokens por minuto de la cuenta', () => {
    assert.strictEqual(IA.MAX_SALIDA_VISION, 4000);
    assert.strictEqual(IA.IMAGEN_TOKENS, 2048);
    assert.strictEqual(IA.pedidoParaGroq(Buffer.from('ab'), 'image/png').max_tokens, IA.MAX_SALIDA_VISION);
    assert.ok(IA.MAX_SALIDA_VISION <= 16384, 'no pasa lo que el modelo permite de salida');
    const entrada = IA.IMAGEN_TOKENS + Math.ceil(IA.PROMPT_FACTURA.length / 2);   // (peor caso: 2 letras por token)
    assert.ok(entrada + IA.MAX_SALIDA_VISION <= 7000, `entrada ${entrada} + salida ${IA.MAX_SALIDA_VISION} tiene que dejar margen bajo los 8.000`);
    assert.ok(IA.MAX_SALIDA_VISION / 40 >= 100, 'unos 100 productos a ~40 tokens cada uno');
  }],

  ['un PDF con una pagina sin texto: los productos de las demas van a la vista previa y avisa CUAL falta; la foto de esa pagina se suma a la misma carga', async () => {
    const mezcla = pdfDeTexto([['Factura A Proveedor Sur SA', 'Casco Bell Sport 1 $ 15.000,00'], []], { paginas: true });
    const lista = (modelo) => JSON.stringify([{ tipo: 'accesorio', marca: 'Bell', modelo, cantidad: 1, precio_unitario: '15000', rodado: '' }]);
    const j = await nuevo({ STOCK: [], COMPRAS: [] });
    sim.telegram.ocr = lista('Casco');
    await conArchivo('docs/f.pdf', mezcla, () => j.manda({ document: { file_id: 'PM', mime_type: 'application/pdf' } }));
    assert.match(j.texto(), /Detecté 1 producto[^]*⚠️ No pude leer la página 2 del PDF[^]*¿Dónde ingresan/);
    sim.telegram.ocr = lista('Luz');
    await conArchivo('fotos/p2.jpg', JPG, () => j.manda({ photo: [{ file_id: 'P2' }] }));
    assert.match(j.texto(), /Sumé 1 producto[^]*Ahora tiene 2 producto/);
    assert.doesNotMatch(j.texto(), /No pude leer/);
  }],

  ['una respuesta cortada por largo (finish_reason length), de la foto o del texto de un PDF: Rafael lee que la factura es muy larga y que mande una foto por pagina (nunca "foto mas nitida"), nunca una lista a medias; la factura queda en Drive y la carga espera esas fotos', async () => {
    const FACTURA = pdfDeTexto([[[10, 'Factura A Proveedor Sur SA']], [[10, 'Casco Bell Sport'], [200, '1'], [260, '$ 15.000,00']]]);
    const parcial = '[{"tipo":"accesorio","marca":"Bell","modelo":"Casco","cantidad":"1","precio_unitario":"100","rodado":""}]';   // (hasta una lista que cierra bien, si se corto, no se confia)
    const post = axios.post;   // (el de verdad, antes de que conAxios lo cambie)
    const cortada = (contenido) => (u, ...r) => (/groq/.test(u) ? { data: { choices: [{ message: { content: contenido }, finish_reason: 'length' }] } } : post(u, ...r));
    for (const [ruta, bytes, doc] of [['fotos/f.jpg', JPG, { photo: [{ file_id: 'F' }] }], ['docs/f.pdf', FACTURA, { document: { file_id: 'PD', mime_type: 'application/pdf' } }]]) {
      for (const contenido of ['[{"tipo":"accesorio","marca":"Bell","modelo":"Cas', '', parcial]) {
        const j = await nuevo({ STOCK: [], COMPRAS: [] });
        const [, registro] = await conRegistro(() => conAxios({ post: async (u, ...r) => cortada(contenido)(u, ...r) }, () => conArchivo(ruta, bytes, () => j.manda(doc))));
        const t = j.texto(), que = `${ruta} / ${contenido.slice(0, 20)}`;
        assert.ok(t.startsWith(`📄 ${IA.textoDemasiadoLarga}`), `${que}: ${t}`);
        assert.match(t, /mandame una foto por página/, que);
        assert.doesNotMatch(t, /nítida|Detecté|Confirmar/, que);
        assert.ok(t.includes(`<a href="${DRIVE}">Factura guardada en Drive</a>`), `${que}: la factura quedo en Drive`);
        assert.deepStrictEqual(registro.filter((l) => l.startsWith('[ocr]')), ['[ocr] la respuesta de Groq se cortó por largo (finish_reason: length) | raw: ' + contenido.slice(0, 200)], que);
        assert.strictEqual(sesionDe(j.jp).estado, 'FACT_PROV_WAIT', `${que}: la carga espera las fotos de cada pagina`);
        await j.toca('fprov_local');
        assert.doesNotMatch(j.texto(), /Confirmar carga/, que);
        assert.deepStrictEqual(sim.filas('COMPRAS'), [], que);
      }
    }
    const k = await nuevo();
    const [, reg] = await conRegistro(() => conAxios({ post: async (u, ...r) => cortada('x'.repeat(300))(u, ...r) }, () => k.manda({ photo: [{ file_id: 'F' }] })));
    assert.ok(reg.some((l) => l.endsWith('| raw: ' + 'x'.repeat(200))), 'el registro muestra hasta 200 letras');
    assert.ok(!reg.some((l) => l.includes('x'.repeat(201))), 'y no mas');
    // si Drive tambien cayo, el aviso dice la verdad: la factura NO quedo guardada
    const d = await nuevo();
    await conAxios({ post: async (u, ...r) => (/upload\/drive/.test(u) ? Promise.reject(new Error('Drive caido')) : cortada(parcial)(u, ...r)) }, () => d.manda({ photo: [{ file_id: 'F' }] }));
    assert.ok(d.texto().startsWith(`📄 ${IA.textoDemasiadoLarga}`));
    assert.doesNotMatch(d.texto(), /Factura guardada en Drive/);
    assert.match(d.texto(), /La factura NO quedó guardada en Drive: guardala vos o mandala de nuevo cuando se arregle\./);
  }],

  // LA EXTENSION DEL NOMBRE EN DRIVE (o447): un file_path sin punto ("documents/file_12") dejaba la ruta entera como extension (factura_...documents/file_12).
  ['extensionDeArchivo: la de la ruta si es una de verdad; si no, la del tipo que se sabe; si no, ninguna (nunca una rota)', () => {
    const e = IA.extensionDeArchivo;
    assert.strictEqual(e('photos/file_1.jpg', 'image/jpeg'), 'jpg');
    assert.strictEqual(e('documents/file_2.PDF', 'application/pdf'), 'pdf', 'en minusculas');
    assert.strictEqual(e('documents/file_3.xlsx', SIN_TIPO), 'xlsx', 'la de la ruta, aunque el tipo no se sepa');
    assert.strictEqual(e('documents/file_3.XLSX', SIN_TIPO), 'xlsx', 'la de la ruta, en minusculas');
    assert.strictEqual(e('documents/file_4.png', 'application/pdf'), 'pdf', 'el tipo que se sabe (lo dicen los bytes) manda sobre la ruta');
    assert.strictEqual(e('photos/file_4.jpg', 'image/png'), 'png');
    assert.strictEqual(e('photos/file_4.jpeg', 'image/jpeg'), 'jpg', 'una sola forma');
    assert.strictEqual(e('documents/file_4.xlsx', 'application/zip'), 'xlsx', 'un tipo que no es de los de la casa: la ruta');
    assert.strictEqual(e('documents/file_12', 'application/pdf'), 'pdf', 'sin punto: la del tipo');
    assert.strictEqual(e('photos/file_5', 'image/jpeg'), 'jpg');
    assert.strictEqual(e('photos/file_6', 'image/png'), 'png');
    assert.strictEqual(e('photos/file_7', 'image/gif'), 'gif');
    assert.strictEqual(e('photos/file_8', 'image/webp'), 'webp');
    assert.strictEqual(e('docs.v2/file_9', 'application/pdf'), 'pdf', 'un punto en la carpeta no es extension');
    assert.strictEqual(e('docs.v2/file_9', SIN_TIPO), '', 'ni tipo ni extension: ninguna');
    assert.strictEqual(e('documents/file_10.', 'application/pdf'), 'pdf', 'punto al final: sin extension');
    assert.strictEqual(e('documents/file_11.tarlargo', SIN_TIPO), '', 'mas de cinco letras no es una extension');
    assert.strictEqual(e('documents/file_11.abcde', SIN_TIPO), 'abcde', 'cinco letras si');
    assert.strictEqual(e('documents/file_13.a', SIN_TIPO), 'a', 'una letra si');
    assert.strictEqual(e('documents/file_11.a b', SIN_TIPO), '', 'con espacio no');
    assert.strictEqual(e('documents/file_11.tar.gz', SIN_TIPO), 'gz', 'la ultima');
    assert.strictEqual(e(undefined, 'image/jpeg'), 'jpg');
    assert.strictEqual(e(undefined, undefined), '');
  }],

  ['el nombre del archivo en Drive nunca lleva una extension rota: sin punto en el file_path toma la del tipo que se sabe (foto: jpg; documento: el que dicen los bytes o Telegram) o ninguna', async () => {
    const FACTURA = pdfDeTexto([[[10, 'Factura A Proveedor Sur SA']], [[10, 'Casco Bell Sport'], [200, '1'], [260, '$ 15.000,00']]]);
    const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const nombre = async (ruta, bytes, doc) => {
      const j = await nuevo();
      const v = await pedidos(() => conArchivo(ruta, bytes, () => j.manda(doc)));
      const m = /"name":"(factura_[^"]*)"/.exec(aDrive(v)[0].todo);
      assert.ok(m, 'subio a Drive: ' + ruta);
      return m[1];
    };
    for (const [ruta, bytes, doc, ext] of [
      ['photos/file_5', JPG, { photo: [{ file_id: 'F' }] }, '.jpg'],
      ['photos/file_5.jpg', JPG, { photo: [{ file_id: 'F' }] }, '.jpg'],
      ['documents/file_12', FACTURA, { document: { file_id: 'D', mime_type: 'application/pdf' } }, '.pdf'],
      ['documents/file_12.pdf', FACTURA, { document: { file_id: 'D', mime_type: 'application/pdf' } }, '.pdf'],
      ['documents/file_16.png', FACTURA, { document: { file_id: 'D', mime_type: 'image/png' } }, '.pdf'],   // (los bytes dicen PDF: no se sube como .png)
      ['documents/file_13', PNG, { document: { file_id: 'D', mime_type: 'application/octet-stream' } }, '.png'],
      ['docs.v2/file_14', Buffer.from('zz'), { document: { file_id: 'D', mime_type: 'application/octet-stream' } }, ''],
      ['documents/file_15.una-extension-muy-rara', Buffer.from('zz'), { document: { file_id: 'D' } }, ''],
    ]) {
      const n = await nombre(ruta, bytes, doc);
      assert.match(n, /^factura_\d{2}-\d{2}-\d{4}_\d{6}(\.[a-z0-9]+)?$/, ruta + ': ' + n);
      assert.ok(n.endsWith(ext) && (ext || !n.includes('.')), `${ruta}: termina en "${ext}": ${n}`);
    }
  }],

  ['el texto de los productos que vuelve a Telegram va escapado (la foto y el PDF): un nombre con <b> o & llega como texto, el mensaje no falla ni toma formato, y lo que se guarda en COMPRAS es el valor sin escapar', async () => {
    const FACTURA = pdfDeTexto([[[10, 'Factura A Proveedor Sur SA']], [[10, 'Casco Bell Sport'], [200, '1'], [260, '$ 15.000,00']]]);
    const raro = [{ tipo: 'cuadro<i>', marca: '<b>Bell', modelo: 'A & B <u>', cantidad: 2, precio_unitario: '1&2', rodado: '29&' }];
    for (const [ruta, bytes, doc] of [['fotos/f.jpg', JPG, { photo: [{ file_id: 'F' }] }], ['docs/f.pdf', FACTURA, { document: { file_id: 'PD', mime_type: 'application/pdf' } }]]) {
      const j = await nuevo({ STOCK: [], COMPRAS: [] });
      sim.telegram.ocr = JSON.stringify(raro);
      await conArchivo(ruta, bytes, () => j.manda(doc));
      let t = j.texto();
      assert.ok(t.includes('<b>&lt;b&gt;Bell A &amp; B &lt;u&gt;</b> (otro) R29&amp;\n   2u × $0'), `${ruta}: la vista previa escapada: ${t}`);
      assert.ok(t.includes('quedó en 0: &lt;b&gt;Bell A &amp; B &lt;u&gt; ("1&amp;2")'), `${ruta}: el aviso escapado: ${t}`);
      assert.ok(!t.includes('<u>') && !t.includes('<i>'), `${ruta}: ningun formato de mas`);
      await j.toca('fprov_local');
      t = j.texto();
      assert.ok(t.includes('1. &lt;b&gt;Bell A &amp; B &lt;u&gt; × 2\n'), `${ruta}: la confirmacion escapada: ${t}`);
      await j.toca('fprov_ok');
      assert.ok(JSON.stringify(sim.filas('COMPRAS')).includes('<b>Bell'), `${ruta}: a la planilla va el valor tal cual`);
    }
  }],
  ['una lista de productos larga se corta en un renglon entero: el mensaje que se le manda a Telegram nunca queda con una entidad (&amp;) ni una etiqueta (<b>) a medias, pase el corte por donde pase (foto y tipeado a mano)', async () => {
    const bien = (m) => { const t = m.replace(/<a href="[^"]*">|<\/a>/g, ''); return !/&(?!amp;|lt;|gt;)/.test(t) && !/<(?!\/?[bi]>)/.test(t) && (t.match(/<b>/g) || []).length === (t.match(/<\/b>/g) || []).length && (t.match(/<i>/g) || []).length === (t.match(/<\/i>/g) || []).length; };
    assert.ok(bien('a &amp; <b>x</b>') && !bien('a &am') && !bien('<b') && !bien('<b>x') && !bien('a & b'), 'la regla de la prueba misma');
    for (let extra = 0; extra < 12; extra++) {
      const lista = Array.from({ length: 80 }, (_, i) => ({ tipo: 'accesorio', marca: 'A&B', modelo: 'Casco & Luz ' + String(i).padStart(2, '0') + 'x'.repeat(i === 0 ? extra : 0), cantidad: '1', precio_unitario: '1000', rodado: '' }));
      const j = await nuevo({ STOCK: [], COMPRAS: [] });
      sim.telegram.ocr = JSON.stringify(lista);
      await conArchivo('fotos/f.jpg', JPG, () => j.manda({ photo: [{ file_id: 'F' }] }));
      let t = j.texto();
      assert.ok(t.length < 4000 && t.includes('...y más') && bien(t), `foto, extra ${extra}: ${t.slice(-160)}`);
      const k = await nuevo({ STOCK: [], COMPRAS: [] });
      await k.toca('fact_prov_texto');
      await k.manda({ text: lista.map((p) => ['accesorio', p.marca, p.modelo, '1', '1000', ''].join(', ')).join('\n') });
      t = k.texto();
      assert.ok(t.length < 4100 && t.includes('...y más') && bien(t), `a mano, extra ${extra}: ${t.slice(-160)}`);
    }
    const poco = await nuevo({ STOCK: [], COMPRAS: [] });
    sim.telegram.ocr = JSON.stringify([{ tipo: 'accesorio', marca: 'A&B', modelo: 'Casco', cantidad: '1', precio_unitario: '1000', rodado: '' }]);
    await conArchivo('fotos/f.jpg', JPG, () => poco.manda({ photo: [{ file_id: 'F' }] }));
    assert.ok(!poco.texto().includes('...y más'), 'una lista corta no se corta');
  }],
  ['la carga de productos tipeada a mano tambien escapa lo que vuelve a Telegram: marca, modelo y rodado con <b> o & llegan como texto (vista previa y confirmacion) y a COMPRAS va el valor tal cual', async () => {
    const j = await nuevo({ STOCK: [], COMPRAS: [] });
    await j.toca('fact_prov_texto');
    await j.manda({ text: 'cuadro, <b>Bell, A & B <u>, 2, 1000, 29&' });
    assert.ok(j.texto().includes('• cuadro, &lt;b&gt;Bell, A &amp; B &lt;u&gt;, 2, 1000, 29&amp;\n   👉 no conozco el rodado 29&amp;'), `la pregunta escapada: ${j.texto()}`);
    await j.toca('fprov_igual');
    const tx = j.texto();
    assert.ok(tx.includes('<b>&lt;b&gt;Bell A &amp; B &lt;u&gt;</b> (cuadro) R29&amp;\n   2u × $1000'), `la vista previa escapada: ${tx}`);
    assert.ok(!tx.includes('<u>'), 'ningun formato de mas');
    await j.toca('fprov_local');
    assert.ok(j.texto().includes('1. &lt;b&gt;Bell A &amp; B &lt;u&gt; × 2'), 'la confirmacion escapada');
    await j.toca('fprov_ok');
    assert.ok(JSON.stringify(sim.filas('COMPRAS')).includes('<b>Bell'), 'a la planilla va el valor tal cual');
  }],
]);
