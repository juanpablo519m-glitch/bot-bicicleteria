'use strict';
// El bot de la bicicleteria, LO QUE SE CARGA A MANO O POR LA IA: la carga por factura (la foto o el PDF que lee la IA y la lista escrita a mano) con sus
// bordes de largo y sus lecturas raras, los datos del cliente con comas en el nombre y el DNI/CUIT en cualquier lugar, los botones que cierran la venta y la
// transferencia, y la vista de bicis que se rearma tras cada venta. REGLA DE LA CASA: el stock solo cambia cuando un admin APRUEBA (la carga por factura
// solo anota COMPRAS: no toca STOCK hasta que se confirma el ingreso). Cada escenario graba TODO lo que el bot contesta y lo compara con su dorado
// (tests/fixtures/handlers-mutantes-5/); ver tests/ayudas-mutantes.js. Todo inventado.
//
// Lo que NO se ataca, porque es equivalente (Stryker lo marca vivo pero el comportamiento es el mismo): una linea de la carga a mano se parte por coma, asi que
// un precio nunca trae coma y el reemplazo de ',' por '.' del precio no se ejecuta con nada (handlers.js 609, 699, 939, 1012); el "|| '0'" del precio sin
// numero de la carga a mano (699:38) vuelve a dar '0' en la linea siguiente; el idx++ del rodado (701) ya no se usa despues; el trim y el filter(Boolean) de
// las lineas (685) los hace tambien el split por coma y el largo minimo; un OCR sin "choices" ni "[]" no cambia nada (735:73, '' y '[]' no tienen productos);
// un ']' en la posicion 1 solo puede ser "[]" (738:101); el estado de la promesa de Drive (736) no cambia lo que se muestra si Drive devuelve vacio;
// el `dniIdx >= 2` contra `> 2` (596, 997): con el DNI justo en el tercer lugar la rama de "DNI encontrado" y la posicional dan lo mismo;
// las maximumFractionDigits (los precios ya salen redondeados a 5000 o sin decimales).
const { dorados, persona, bici, acc, mov, sesion, sim, cache, conAxios, axios } = require('./ayudas-mutantes');
const S = require('../lib/sheets');

const jp = () => persona('administrador', { telegram_id: 301, nombre: 'Juan Pablo' });
const emp = () => persona('operador', { telegram_id: 302, nombre: 'Empleado' });
const STOCK = () => [
  bici({ numero_serie: 'B04', marca: 'Giant', modelo: 'Atlas', rodado: 29, talle: 'M', color: 'Azul', stock_actual: 1 }),
  bici({ numero_serie: 'B05', marca: 'Cube', modelo: 'Aim', rodado: 27.5, talle: 'S', color: 'Gris', stock_actual: 1, ubicacion: 'galpon' }),
  bici({ numero_serie: 'B06', marca: 'Trek', modelo: 'Loki', rodado: 26, talle: 'L', color: 'Verde', stock_actual: 2 }),
  acc({ numero_serie: 'A01', stock_actual: 5 }),
];
const base = (g, extra = {}) => g.planilla({ USUARIOS: [jp(), emp()], STOCK: STOCK(), VENTAS_ACCESORIOS: [], VENTAS_BICICLETAS: [], FACTURAS: [], COMPRAS: [], ...extra });

// Un resumen de la carga por factura mide EXACTO lo que se pide (el borde del recorte): se arma con el mismo texto que el bot.
const largoResumen = (cabecera, modelo) => (cabecera + `1. <b>Acme ${modelo}</b> (accesorio)\n   1u × $1000\n\n`).length;
const modeloDeLargo = (cabecera, largo) => { let m = 'x'; while (largoResumen(cabecera, m) < largo) m += 'x'; return largoResumen(cabecera, m) === largo ? m : null; };
const CAB_MANUAL = '📦 <b>1 producto(s) a cargar:</b>\n\n';
const CAB_IA = '📦 <b>Detecté 1 producto(s):</b>\n\n';

const conDrive = async (g, fn, { cae = false } = {}) => {
  const real = S.uploadToDrive;
  S.uploadToDrive = async (archivo, nombre, mime) => { const bytes = await archivo; g.nota(`DRIVE ${bytes.length} bytes | ${nombre} | ${mime}`); if (cae) throw new Error('Drive caido'); return 'https://drive.example.invalid/f'; };
  try { await fn(); } finally { S.uploadToDrive = real; }
};
const conRuta = (ruta) => { const post = axios.post; return { post: async (url, body, ...r) => (/getFile$/.test(url) ? { data: { ok: true, result: { file_path: ruta } } } : post(url, body, ...r)) }; };

dorados('handlers-mutantes-5', [
  ['CARGA POR FACTURA, el archivo: el nombre y el tipo con que se sube a Drive (foto, PDF con y sin tipo, ruta sin extension, Drive caido) y como se guarda la sesion', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    sim.telegram.ocr = JSON.stringify([{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 3, precio_unitario: '15000', rodado: '' }]);
    await conDrive(g, async () => {
      await j.toca('fact_prov', 'fact_prov_foto');
      await j.manda({ photo: [{ file_id: 'chica' }, { file_id: 'grande' }] });
      await j.toca('fact_prov', 'fact_prov_foto');
      await conAxios(conRuta('docs/factura.pdf'), () => j.manda({ document: { file_id: 'DOC', mime_type: 'application/pdf' } }));
      await j.toca('fact_prov', 'fact_prov_foto');
      await conAxios(conRuta('docs/escaneo.png'), () => j.manda({ document: { file_id: 'DOC2' } }));
      await j.toca('fact_prov', 'fact_prov_foto');
      await conAxios(conRuta('docs/sinextension.'), () => j.manda({ document: { file_id: 'DOC3', mime_type: 'application/pdf' } }));
    });
    g.nota('Drive caido: no hay link, el resumen no lo nombra y la sesion no lo guarda');
    await conDrive(g, async () => {
      await j.toca('fact_prov', 'fact_prov_foto');
      await j.manda({ photo: [{ file_id: 'F' }] });
    }, { cae: true });
    g.hojas('COMPRAS', 'STOCK');
  }],

  ['la FOTO de un producto: el nombre y el tipo con que se sube a Drive (foto, png, documento sin tipo) y que en la planilla queda la referencia de Telegram', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    await conDrive(g, async () => {
      await j.toca('foto_B04');
      await j.manda({ photo: [{ file_id: 'CHICA' }, { file_id: 'GRANDE' }] });
      await j.toca('foto_B05');
      await j.manda({ document: { file_id: 'DOC-PNG', mime_type: 'image/png' } });
      await j.toca('foto_B06');
      await j.manda({ document: { file_id: 'DOC-SIN-TIPO' } });
    });
    g.hojas('STOCK');
  }],

  ['CARGA POR FACTURA, lo que la IA devuelve: sin "choices", sin "message", sin corchetes, con uno solo que abre, con el corchete en la posicion 1, y un JSON roto muy largo (se corta en 200)', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    const post = axios.post;
    const respuesta = (data) => ({ post: async (url, body, ...r) => (/groq/.test(url) ? { data } : post(url, body, ...r)) });
    const P = [{ tipo: 'accesorio', marca: 'Bell', modelo: 'Casco', cantidad: 3, precio_unitario: '15000', rodado: '' }];
    for (const [titulo, data] of [
      ['datos sin choices', {}],
      ['una opcion sin message', { choices: [{}] }],
      ['sin corchetes', { choices: [{ message: { content: 'no hay nada' } }] }],
      ['solo abre', { choices: [{ message: { content: 'abre [ y nunca cierra' } }] }],
      ['solo cierra', { choices: [{ message: { content: 'cierra ] sin abrir' } }] }],
      ['el corchete en la posicion 1', { choices: [{ message: { content: 'x' + JSON.stringify(P) } }] }],
      ['un JSON roto muy largo', { choices: [{ message: { content: '[{"marca": "' + 'abcdefghij'.repeat(40) + '", ]' } }] }],
    ]) {
      g.nota(titulo);
      await j.toca('fact_prov', 'fact_prov_foto');
      await g.consola(() => conAxios(respuesta(data), () => j.manda({ photo: [{ file_id: 'F' }] })));
    }
    g.hojas('COMPRAS', 'STOCK');
  }],

  ['CARGA POR FACTURA, el recorte del resumen: justo en el borde NO se corta (3800 a mano, 3700 con la IA); un caracter mas y SI', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    const linea = (m) => `accesorio, Acme, ${m}, 1, 1000,`;
    const post = axios.post;
    for (const largo of [3799, 3800, 3801]) {
      const m = modeloDeLargo(CAB_MANUAL, largo);
      g.nota(`a mano, el resumen mide ${largo}: ${m ? 'armado' : 'IMPOSIBLE'}`);
      await j.toca('fact_prov', 'fact_prov_texto');
      await j.dice(linea(m));
    }
    for (const largo of [3699, 3700, 3701]) {
      const m = modeloDeLargo(CAB_IA, largo);
      g.nota(`con la IA, el resumen mide ${largo}: ${m ? 'armado' : 'IMPOSIBLE'}`);
      sim.telegram.ocr = JSON.stringify([{ tipo: 'accesorio', marca: 'Acme', modelo: m, cantidad: 1, precio_unitario: '1000', rodado: '' }]);
      await j.toca('fact_prov', 'fact_prov_foto');
      await conDrive(g, () => j.manda({ photo: [{ file_id: 'F' }] }), { cae: true });
    }
    g.hojas('COMPRAS');
  }],

  ['CARGA MANUAL, el renglon: con 3 datos justos vale (con 2 no); la descripcion que sobra se saltea y un numero con letras no es una cantidad: se pide la lista de nuevo', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('fact_prov', 'fact_prov_texto');
    await j.dice([
      'Venzo, Loki, 7',
      'Trek, Marlin, 2x, 3, 1000, 29',
      'bicicleta, Trek, Marlin, desc, x3, 1000, 26',
      'bicicleta, Trek, Marlin, desc, 3x, 1000, 26',
    ].join('\n'));
    await j.dice([
      'Venzo, Loki, 7',
      'bicicleta, Trek, Marlin, v2, 3, 1000, 29',
      'Trek, Marlin, 12, 3000, 26',
      'bicicleta, Trek, Marlin, desc, 12, 1000, 26',
      'bicicleta, Trek, Marlin, desc larga, 4, 2000, 27.5',
    ].join('\n'));
    await j.toca('fprov_igual');
    await j.toca('fprov_galpon');
    await j.toca('fprov_ok');
    g.hojas('COMPRAS', 'STOCK');
  }],

  ['DATOS DE FACTURA con coma en el nombre: el DNI o CUIT se busca como campo entero; lo de antes es el nombre y el domicilio; sin precio se vuelve a pedir; un CUIT de verdad con mail y telefono', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    for (const linea of [
      'Perez, Ana 20-12345678-9, Calle 1, 12345678, B, Casco, 1000',
      'Perez, 20-12345678-90, Calle 1, 12345678, B, Casco, 1000',
      'Perez, Ana, Calle 1, 12345678, B, Casco',
      'Perez, Ana, Calle 1, 20-12345678-9, B, Casco, 1000, ana@example.invalid, 1155550000',
      'Perez, Ana, Calle 1, 2012345678, B, Casco, 1000',
      'Ana, Calle 1, 12345, B, Casco, ',
      'Ana, Calle 1, 12345, B, Casco, 0',
    ]) {
      await j.toca('factura');
      await j.dice(linea);
    }
    await j.toca('fact_ok');
    g.hojas('FACTURAS');
  }],

  ['VENTA CON FACTURA con coma en el nombre: igual que los datos sueltos (el DNI o CUIT es un campo entero, sin precio se vuelve a pedir)', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    for (const linea of [
      'Perez, Ana 20-12345678-9, Calle 1, 12345678, B, 280000, Efectivo',
      'Perez, 20-12345678-90, Calle 1, 12345678, B, 280000, Efectivo',
      'Perez, Ana, Calle 1, 12345678, B, ',
      'Perez, Ana, Calle 1, 20-12345678-9, B, 150000, Efectivo, ana@example.invalid, 1155550000',
      'Ana, Calle 1, 12345, B, , Efectivo',
      'Ana, Calle 1, 12345, B, 0, Efectivo',
    ]) {
      await e.toca('vender_A01');
      await e.dice(linea);
    }
    g.hojas('FACTURAS');
  }],

  ['la vista de bicis se rearma tras CADA venta (con factura y rapida): se mira despues de cada una, no solo al final', async (g) => {
    await base(g);
    const e = g.como(emp(), 'Empleado');
    await e.toca('vender_B04');
    await e.dice('Ana Perez, Calle 1, 12345678, B, 280000, Efectivo');
    await e.toca('venta_ok_B04');
    await sim.correrDiferidos();
    g.nota('despues de la venta con factura');
    g.hojas('STOCK', 'VISTA_BICIS');
    await e.toca('vrap_B05');
    await e.dice('Beto, Efectivo');
    await e.toca('vrap_ok_B05');
    await sim.correrDiferidos();
    g.nota('despues de la venta rapida');
    g.hojas('STOCK', 'VISTA_BICIS');
  }],

  ['los botones que cierran con el producto que ya no esta: la transferencia y la venta rapida dicen que no encontraron nada y ofrecen volver al menu; el movimiento anota la serie, o el producto si no hay serie', async (g) => {
    await base(g);
    const j = g.como(jp(), 'JuanPablo');
    cache.sesiones = [{ telegram_id: 301, estado: 'TRANSF2_CONF', datos: JSON.stringify({ numero_serie: 'NO-ESTA', marca: 'Fantasma', modelo: 'X', rodado: '', destino: 'galpon' }) }];
    await j.toca('t2_ok');
    cache.sesiones = [{ telegram_id: 301, estado: 'VRAP_CONF', datos: JSON.stringify({ numero_serie: 'NO-ESTA', descripcion: 'Fantasma', nombre: 'Ana', forma_pago: 'Efectivo', precio: '1000' }) }];
    await j.toca('vrap_ok_NO-ESTA');
    for (const [numero_serie, id_producto] of [['S1', 'P1'], ['', 'P2'], ['S3', '']]) {
      cache.sesiones = [{ telegram_id: 301, estado: 'MOV_CONF', datos: JSON.stringify({ tipo: 'entrada', id_producto, numero_serie, marca: 'Marca', modelo: 'Modelo', cantidad: 2, referencia: 'Remito' }) }];
      await j.toca('mov_ok');
    }
    g.hojas('MOVIMIENTOS_PENDIENTES', 'STOCK');
  }],
]);
