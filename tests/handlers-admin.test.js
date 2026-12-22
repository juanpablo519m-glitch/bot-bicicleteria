'use strict';
// El bot de la bicicleteria, lado ADMIN: el panel, dar de alta usuarios y la CARGA DE PRODUCTOS POR FACTURA DE PROVEEDOR (por foto o PDF con
// la IA, o a mano) que va a COMPRAS para revision: ahi el stock NO se toca. Telegram, Groq, Drive y la planilla de mentira
// (tests/simulador.js); todo inventado. Correr desde bot-node:  node tests/handlers-admin.test.js
const { sim, assert, axios, persona, bici, sesion, porSerie, stockDe, sesionDe, como, todo, conAxios, conConsola } = require('./ayudas');

const compras = () => sim.filas('COMPRAS');
const OCR = (productos) => JSON.stringify(productos);
const PRODUCTOS = [{ tipo: 'bicicleta', marca: 'Raleigh', modelo: 'Scout 2.0', cantidad: 2, precio_unitario: '150000', rodado: '26' }, { tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 3, precio_unitario: '15000', rodado: '' }];

sim.correr([
  ['el PANEL ADMIN solo lo abre un administrador (y sus opciones); un operador o un aprobador que toca esos botones no obtiene nada', async () => {
    const jp = persona('administrador'), op = persona('operador'), apr = persona('aprobador');
    await sim.planilla({ USUARIOS: [jp, op, apr], STOCK: [bici()] });
    await como(jp).toca('admin');
    assert.match(como(jp).texto(), /Panel Admin/);
    assert.deepStrictEqual(como(jp).botones(), ['adm_user', 'factura', 'fact_prov', 'adm_reload', 'main_menu']);
    for (const quien of [op, apr]) {
      const q = como(quien);
      await q.toca('admin', 'adm_reload', 'adm_user', 'fact_prov', 'fact_prov_foto', 'fact_prov_texto');
      assert.strictEqual(q.recibidos().length, 0, `${quien.rol}: ni una respuesta`);
    }
  }],

  ['"Recargar datos del stock" vuelve a leer la planilla y dice cuantos productos hay', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici(), bici({ numero_serie: 'B02', talle: 19 })] });
    sim.hojas.STOCK.push([]);                                          // alguien agrego algo a mano
    await j.toca('adm_reload');
    assert.match(todo(j), /🔄 Recargando datos/);
    assert.match(j.texto(), /Datos actualizados\.\n📦 Stock: 2 productos/);
    assert.deepStrictEqual(j.botones(), ['admin']);
  }],

  ['AGREGAR USUARIO: "id, nombre, rol"; faltan datos, un rol raro o un id que ya existe se rechazan; el nuevo queda activo en USUARIOS', async () => {
    const jp = persona('administrador'), j = como(jp), ya = persona('operador');
    await sim.planilla({ USUARIOS: [jp, ya] });
    await j.toca('adm_user');
    assert.match(j.texto(), /ID_telegram,nombre,rol/);
    await j.dice('9001,Rafa');
    assert.strictEqual(j.texto(), '❌ Faltan datos. Formato: <code>ID,nombre,rol</code> (ej: <code>123456789,Ana,operador</code>). No agregué a nadie.');
    await j.dice('9001, Rafa, jefe');
    assert.match(j.texto(), /Rol inválido/);
    await j.dice(`${ya.telegram_id}, Otro, operador`);
    assert.strictEqual(j.texto(), `Ya existe ID ${ya.telegram_id}.`);
    assert.strictEqual(sesionDe(jp).estado, 'ADM_USER', 'sigue abierto: se escribe de nuevo');
    await j.dice('9001, Rafa, aprobador');
    assert.strictEqual(j.texto(), '❓ ¿Le doy acceso al bot a <b>Rafa</b> (ID 9001) como <b>aprobador</b>?');
    assert.strictEqual(sim.filas('USUARIOS').length, 2, 'todavia no esta');
    await j.toca('useralta_ok');
    assert.match(j.texto(), /Usuario Rafa \(aprobador\) agregado/);
    assert.deepStrictEqual(j.botones(), ['admin']);
    const nuevo = sim.filas('USUARIOS').find(u => String(u.telegram_id) === '9001');
    assert.deepStrictEqual([nuevo.nombre, nuevo.rol, nuevo.activo], ['Rafa', 'aprobador', 'TRUE']);
  }],

  ['CARGA POR FACTURA (menu): elegir foto/PDF o escribir; el pedido de la foto y el del texto traen su ejemplo', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp] });
    await j.toca('fact_prov');
    assert.match(j.texto(), /Carga por factura de proveedor/);
    assert.deepStrictEqual(j.botones(), ['fact_prov_foto', 'fact_prov_texto', 'main_menu']);
    await j.toca('fact_prov_foto');
    assert.match(j.texto(), /Mandame una foto o PDF de la factura/);
    await j.dice('hola');
    assert.match(j.texto(), /Necesito una foto o PDF de la factura/);
    await j.toca('fact_prov_texto');
    assert.match(j.texto(), /uno por línea/);
  }],

  ['FACTURA DE PROVEEDOR POR FOTO: la IA lee los productos, se guarda en Drive, se elige la ubicacion y van a COMPRAS (pendientes de revisar); el STOCK no se toca', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], COMPRAS: [] });
    sim.telegram.ocr = '```json\n' + OCR(PRODUCTOS) + '\n```';
    await j.toca('fact_prov', 'fact_prov_foto');
    sim.llamadas.length = 0;
    await j.manda({ photo: [{ file_id: 'chica' }, { file_id: 'grande' }] });
    assert.match(todo(j), /🔍 Analizando con IA/);
    assert.match(j.texto(), /📦 <b>Detecté 2 producto\(s\):<\/b>\n\n1\. <b>Raleigh Scout 2\.0<\/b> \(bicicleta\) R26\n   2u × \$150000\n\n2\. <b>Bell Casco<\/b> \(accesorio\)\n   3u × \$15000\n\n¿Dónde ingresan estos productos\?\n\n💾 <a href="https:\/\/drive\.example\.invalid\/archivo">Factura guardada en Drive<\/a>/);
    assert.ok(sim.llamadas.some(l => /groq/.test(l.url) && /qwen\/qwen3\.8-27b/.test(l.body.model) && l.body.messages[0].content[0].image_url.url.startsWith('data:image/jpeg;base64,')), 'la IA recibio la foto grande');
    assert.match(String(sim.llamadas.find(l => /upload\/drive/.test(l.url)).body), /factura_\d{2}-\d{2}-\d{4}_\d{6}\.jpg/);
    assert.deepStrictEqual(j.botones(), ['fprov_local', 'fprov_galpon', 'main_menu']);
    await j.toca('fprov_galpon');
    assert.match(j.texto(), /Confirmar carga en galpon:<\/b>\n\n1\. Raleigh Scout 2\.0 × 2\n2\. Bell Casco × 3\n\n¿Guardamos en la hoja de Compras para revisión\?/);
    assert.strictEqual(compras().length, 0, 'hasta confirmar, nada');
    await j.toca('fprov_ok');
    assert.match(j.texto(), /2 producto\(s\)<\/b> guardados en la hoja <b>COMPRAS<\/b>\. Revisalos y pasalos al stock cuando quieras\.\n💾 <a href=".*">Ver factura en Drive<\/a>/);
    assert.deepStrictEqual(compras().map(c => [c.tipo, c.marca, c.modelo, String(c.cantidad), String(c.precio_unitario), String(c.rodado), c.ubicacion, c.estado]),
      [['bicicleta', 'Raleigh', 'Scout 2.0', '2', '150000', '26', 'galpon', 'pendiente'], ['accesorio', 'Bell', 'Casco', '3', '15000', '', 'galpon', 'pendiente']]);
    assert.match(compras()[0].foto_drive, /drive\.example\.invalid/);
    assert.strictEqual(stockDe('B01'), 1, 'cargar una factura NO cambia el stock');
    assert.strictEqual(sim.filas('STOCK').length, 1);
  }],

  ['FACTURA POR DOCUMENTO (imagen): toma el tipo del archivo (el de Telegram, si sus bytes no dicen otro) y la extension de la ruta; si Drive falla, sigue y la factura no lleva link', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], COMPRAS: [] });
    sim.telegram.ocr = OCR(PRODUCTOS.slice(0, 1));
    const post = axios.post;
    const conRuta = (ruta) => ({ post: async (url, body, ...r) => (/getFile$/.test(url) ? { data: { ok: true, result: { file_path: ruta } } } : (/upload\/drive/.test(url) ? Promise.reject(new Error('Drive caido')) : post(url, body, ...r))) });
    await j.toca('fact_prov', 'fact_prov_foto');
    sim.llamadas.length = 0;
    await conConsola(() => conAxios(conRuta('docs/factura.'), () => j.manda({ document: { file_id: 'DOC', mime_type: 'image/png' } })));
    assert.doesNotMatch(j.texto(), /Factura guardada en Drive/);
    assert.match(j.texto(), /Detecté 1 producto/);
    assert.ok(sim.llamadas.some(l => /groq/.test(l.url)));
    await j.toca('fprov_local', 'fprov_ok');
    assert.strictEqual(compras()[0].foto_drive, '');
    assert.doesNotMatch(j.texto(), /Ver factura en Drive/);
    // un documento sin tipo declarado: el tipo sale de la extension (o de los bytes), no se da por pdf
    await j.toca('fact_prov', 'fact_prov_foto');
    sim.llamadas.length = 0;
    await conAxios({ post: async (url, body, ...r) => (/getFile$/.test(url) ? { data: { ok: true, result: { file_path: 'docs/escaneo.png' } } } : post(url, body, ...r)) }, () => j.manda({ document: { file_id: 'DOC2' } }));
    const subida = String(sim.llamadas.find(l => /upload\/drive/.test(l.url)).body);
    assert.match(subida, /factura_[\d_-]+\.png/);
    assert.match(subida, /Content-Type: image\/png/);
  }],

  ['FACTURA POR FOTO que falla: Telegram sin archivo, la IA caida, nada legible o un JSON roto lo dicen y la carga sigue esperando la foto (sin tocar nada)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], COMPRAS: [] });
    const post = axios.post;
    await j.toca('fact_prov', 'fact_prov_foto');
    await conAxios({ post: async (url, body, ...r) => (/getFile$/.test(url) ? { data: { ok: true } } : post(url, body, ...r)) }, () => j.manda({ photo: [{ file_id: 'F' }] }));
    assert.match(j.texto(), /Error al obtener el archivo/);
    assert.strictEqual(sesionDe(jp).estado, 'FACT_PROV_WAIT');
    await j.toca('fact_prov_foto');
    await conConsola(() => conAxios({ post: async (url, body, ...r) => { if (/groq/.test(url)) throw new Error('Groq caido'); return post(url, body, ...r); } }, () => j.manda({ photo: [{ file_id: 'F' }] })));
    assert.match(j.texto(), /Error IA: Groq caido/);
    await j.toca('fact_prov_foto');
    sim.telegram.ocr = 'no veo ningun producto';
    await j.manda({ photo: [{ file_id: 'F' }] });
    assert.match(j.texto(), /No pude detectar productos\. Intentá con una foto más nítida/);
    await j.toca('fact_prov_foto');
    sim.telegram.ocr = '[{"tipo": "bicicleta", "marca": ]';
    const dicho = await conConsola(() => j.manda({ photo: [{ file_id: 'F' }] }));
    assert.match(j.texto(), /No pude detectar productos/);
    assert.ok(dicho.error.some(l => /\[ocr\] JSON de productos malformado/.test(l)));
    await j.toca('fact_prov_foto');
    sim.telegram.ocr = '[]';
    await j.manda({ photo: [{ file_id: 'F' }] });
    assert.match(j.texto(), /No pude detectar productos/);
    // una respuesta de la IA sin contenido
    await j.toca('fact_prov_foto');
    await conAxios({ post: async (url, body, ...r) => (/groq/.test(url) ? { data: { choices: [] } } : post(url, body, ...r)) }, () => j.manda({ photo: [{ file_id: 'F' }] }));
    assert.match(j.texto(), /No pude detectar productos/);
    assert.strictEqual(compras().length, 0);
  }],

  ['FACTURA POR FOTO con una lista enorme: el resumen se corta para entrar en un mensaje de Telegram (4096)', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp] });
    sim.telegram.ocr = OCR(Array.from({ length: 120 }, (_, i) => ({ tipo: 'accesorio', marca: `Marca ${i}`, modelo: `Modelo largo numero ${i}`, cantidad: 1, precio_unitario: '1000', rodado: '' })));
    await j.toca('fact_prov', 'fact_prov_foto');
    await j.manda({ photo: [{ file_id: 'F' }] });
    assert.match(j.texto(), /<i>\.\.\.y más<\/i>/);
    assert.ok(j.texto().length < 4096, `largo ${j.texto().length}`);
  }],

  ['CARGA MANUAL: un producto por linea ("tipo, marca, modelo, cantidad, precio, rodado"); un tipo que no esta en la lista es bicicleta; la descripcion vieja se saltea; sin cantidad es 1', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], STOCK: [bici({ numero_serie: 'B01', stock_actual: 1 })], COMPRAS: [] });
    await j.toca('fact_prov', 'fact_prov_texto');
    await j.dice(['bicicleta, Raleigh, Scout 2.0, 2, 150.000, 26', 'accesorio, Bell, Casco Nutcase, 3, 15000,', 'Giant, Talon, 1, 200000, 29', 'Venzo, Loki, , ', '', 'otro, Caja, Chica, x, , '].join('\n'));
    assert.match(j.texto(), /Venzo, Loki, ,\n   👉 no tiene precio: lo leí como 1 u\. x \$0\n\n• otro, Caja, Chica, x, ,\n   👉 no tiene precio: lo leí como 1 u\. x \$0/, 'sin precio lo pregunta (lib/factura-texto.js)');
    await j.toca('fprov_igual');
    assert.match(j.texto(), /📦 <b>5 producto\(s\) a cargar:<\/b>\n\n1\. <b>Raleigh Scout 2\.0<\/b> \(bicicleta\) R26\n   2u × \$150000\n\n2\. <b>Bell Casco Nutcase<\/b> \(accesorio\)\n   3u × \$15000\n\n3\. <b>Giant Talon<\/b> \(bicicleta\) R29\n   1u × \$200000\n\n4\. <b>Venzo Loki<\/b> \(bicicleta\)\n   1u × \$0\n\n5\. <b>Caja Chica<\/b> \(otro\)\n   1u × \$0\n\n¿Dónde ingresan estos productos\?$/);
    assert.doesNotMatch(j.texto(), /Drive/);
    await j.toca('fprov_local');
    assert.match(j.texto(), /Confirmar carga en local:/);
    await j.toca('fprov_ok');
    assert.deepStrictEqual(compras().map(c => [c.marca, c.modelo, String(c.cantidad), String(c.precio_unitario)]),
      [['Raleigh', 'Scout 2.0', '2', '150000'], ['Bell', 'Casco Nutcase', '3', '15000'], ['Giant', 'Talon', '1', '200000'], ['Venzo', 'Loki', '1', '0'], ['Caja', 'Chica', '1', '0']]);
    assert.doesNotMatch(j.texto(), /Drive/);
    assert.strictEqual(stockDe('B01'), 1);
  }],

  ['CARGA MANUAL: si ningun renglon tiene 3 datos lo dice; una lista enorme se corta; y un producto con datos incompletos se guarda con lo que tiene', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], COMPRAS: [] });
    await j.toca('fact_prov_texto'.replace('_texto', ''), 'fact_prov_texto');
    await j.dice('uno, dos\ntres');
    assert.match(j.texto(), /No pude leer los productos/);
    assert.strictEqual(sesionDe(jp).estado, 'FACT_PROV_TEXT', 'sigue esperando');
    await j.dice(Array.from({ length: 100 }, (_, i) => `accesorio, Marca ${i}, Modelo largo numero ${i}, 1, 1000, `).join('\n'));
    assert.match(j.texto(), /<i>\.\.\.y más<\/i>/);
    assert.ok(j.texto().length < 4096);
    // una sesion con productos a medias (como los deja la IA): se guarda lo que haya
    await sim.planilla({ USUARIOS: [jp], COMPRAS: [], SESIONES: [sesion(jp, 'FACT_PROV_CONF', { ubicacion: 'local', driveUrl: null, productos: [{ tipo: 'otro' }, { tipo: 'bicicleta', marca: 'Solo', cantidad: 0, precio_unitario: '', rodado: null }] })] });
    await j.toca('fprov_ok');
    assert.deepStrictEqual(compras().map(c => [c.tipo, c.marca, c.modelo, String(c.cantidad), String(c.precio_unitario), String(c.rodado)]), [['otro', '', '', '1', '0', ''], ['bicicleta', 'Solo', '', '1', '0', '']]);
  }],

  ['la ubicacion de la carga: sin driveUrl en la sesion la deja nula; los botones de ubicacion o guardado fuera de turno no hacen nada', async () => {
    const jp = persona('administrador'), j = como(jp);
    await sim.planilla({ USUARIOS: [jp], COMPRAS: [], SESIONES: [sesion(jp, 'FACT_PROV_UBIC', { productos: PRODUCTOS.slice(0, 1) })] });
    await j.toca('fprov_galpon');
    assert.deepStrictEqual(Object.keys(JSON.parse(sesionDe(jp).datos)).sort(), ['carga', 'driveUrl', 'productos', 'ubicacion']);
    assert.strictEqual(JSON.parse(sesionDe(jp).datos).driveUrl, null);
    await sim.planilla({ USUARIOS: [jp], COMPRAS: [] });
    await j.toca('fprov_galpon', 'fprov_ok');
    // (ronda 7, R5: ningun toque sin respuesta) la ubicacion y el Guardar fuera de turno no hacen nada pero CONTESTAN
    assert.deepStrictEqual(j.recibidos().map(m => m.text), ['⚠️ Esa carga ya está cerrada (se guardó, se canceló o abriste otra): no toqué nada. Si falta algo, cargalo en una carga nueva.', '⚠️ Esta confirmación ya fue procesada o expiró.']);
    assert.strictEqual(compras().length, 0);
  }],
]);
