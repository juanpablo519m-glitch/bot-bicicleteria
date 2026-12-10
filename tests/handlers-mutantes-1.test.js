'use strict';
// El bot de la bicicleteria, CONSULTAS: quien entra, el menu, la busqueda (texto, boton y voz), la lista de modelos y variantes, el detalle y la
// ficha de un producto, y la foto. Cada escenario graba TODO lo que el bot contesta (texto exacto, formato y botones), la sesion que queda y los
// avisos de consola, y lo compara con su dorado (tests/fixtures/handlers-mutantes-1/): atrapa los mutantes de Stryker en los textos, los botones y
// los datos de sesion (ola 5, 21/11/2026). Ver tests/ayudas-mutantes.js. Todo inventado. Correr desde bot-node:  node tests/handlers-mutantes-1.test.js
//
// Equivalentes (sin prueba posible, y por que), todos en lib/handlers.js:
//  - 10:115, 201:36 y los `|| ''` que solo se comparan contra una lista o contra otro texto del mismo tipo: con "Stryker was here!" en vez de ''
//    el resultado es el mismo (no es "vendido", no es un estado de ninguna sesion).
//  - 62:40 `/\s+/` -> `/\s/`: la palabra vacia que sobra la saca el filtro de mas de 2 letras.
//  - 62:18 `toLowerCase` -> `toUpperCase` de la frase: findProd compara sin mayusculas.
//  - 78/79 y 1079/1080 `{ maximumFractionDigits: 0 }`: el precio ya pasa por round5000, siempre entero.
//  - 108 y 137 `toLowerCase` -> `toUpperCase` en las claves de agrupar: agrupan igual.
//  - 156:23 `ubicaciones.length === 1`: join('/') de uno es ese uno.
//  - 191:18 `.trim()` de la voz: las palabras que se buscan no llevan espacios.
//  - 192:79, 193:77 y 194:77: el texto que queda al entender un comando de voz no cambia nada, porque esos botones se atienden antes que
//    cualquier estado que lea el texto (solo el de "transferir" -195- si importa y esta probado).
const { dorados, persona, bici, acc, cuadro, sim, axios, cache, conAxios, sesion } = require('./ayudas-mutantes');

const jp = () => persona('administrador', { telegram_id: 301, nombre: 'Juan Pablo' });
const emp = () => persona('operador', { telegram_id: 302, nombre: 'Empleado' });

/** Un stock con de todo: variantes por rodado, talle y color, unidades repetidas en dos lugares, un cuadro, accesorios, vendidas y datos a medias. */
const STOCK = () => [
  bici({ numero_serie: 'B10', marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 26, talle: 17, color: 'Negro', ubicacion: 'local' }),
  bici({ numero_serie: 'B01', marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 29, talle: 17, color: 'Negro', ubicacion: 'local', foto_url: 'FOTO-B01' }),
  bici({ numero_serie: 'B02', marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 29, talle: 17, color: 'Negro', ubicacion: 'galpon' }),
  bici({ numero_serie: 'B03', marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 29, talle: 19, color: 'Rojo', ubicacion: 'local' }),
  bici({ numero_serie: 'B04', marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 26, talle: 15, color: '', ubicacion: 'local' }),
  bici({ numero_serie: 'B05', marca: 'Giant', modelo: 'Talon', rodado: 29, talle: 'M', color: 'Azul', ubicacion: 'local', precio_max: 0, precio_min: '' }),
  bici({ numero_serie: 'B06', marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 29, talle: 21, color: 'Gris', stock_actual: 0, estado_unidad: 'vendido' }),
  bici({ numero_serie: 'B07', marca: 'Trek', modelo: 'Loki R27.5', rodado: '', talle: '', color: '', ubicacion: '', precio_max: 412500, precio_min: 401000, descripcion: '' }),
  bici({ numero_serie: 'B08', marca: 'Trek', modelo: 'Loki R27.5', rodado: '', talle: '', color: 'Verde', ubicacion: 'galpon', precio_max: 412500, precio_min: 401000 }),
  bici({ numero_serie: 'B09', marca: 'Cube', modelo: 'Aim', rodado: 29, talle: 'M', color: 'Verde', stock_actual: 0, estado_unidad: 'vendido' }),
  bici({ numero_serie: 'B11', marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 29, talle: 17, color: 'Rojo', ubicacion: 'local' }),
  bici({ numero_serie: 'B12', marca: 'Raleigh', modelo: 'Mojave 2.0', rodado: 29, talle: 19, color: 'Negro', ubicacion: 'local' }),
  bici({ numero_serie: 'B13', marca: 'Raleigh', modelo: 'Mojave 3.0', rodado: 29, talle: 17, color: 'Negro', ubicacion: 'local' }),
  bici({ numero_serie: 'B16', marca: 'Orbea', modelo: '', rodado: 29, talle: 'S', color: 'Azul', foto_url: 'FOTO-B16' }),
  cuadro({ numero_serie: 'C01', marca: 'Raleigh', modelo: 'Cuadro 29', talle: 'XL', color: 'Gris', stock_actual: 2 }),
  cuadro({ numero_serie: 'C02', marca: 'Raleigh', modelo: 'Cuadro 26', talle: 'M', color: 'Gris', stock_actual: 0, estado_unidad: 'vendido' }),
  acc({ numero_serie: 'F01', marca: 'Topeak', modelo: 'Funda de cuadro', stock_actual: 4 }),
  acc({ numero_serie: 'A01', marca: 'Bell', modelo: 'Casco Sport', stock_actual: 5, ficha_tecnica: 'Peso: 300 g\n<b>Material</b>: policarbonato\n\n  Ventilacion: 12 tomas  ' }),
  acc({ numero_serie: 'A02', marca: 'Bell', modelo: 'Casco Sport', stock_actual: 2, ubicacion: 'galpon', color: 'Rojo', talle: 'L' }),
  acc({ numero_serie: 'A03', marca: 'Shimano', modelo: 'Pedal', stock_actual: 0, estado_unidad: 'vendido' }),
  acc({ numero_serie: 'A04', marca: 'Cateye', modelo: 'Luz trasera', stock_actual: 3, ficha_tecnica: 'x'.repeat(3100) }),
  acc({ numero_serie: 'A05', marca: 'Cateye', modelo: 'Luz delantera', stock_actual: 3, ficha_tecnica: 'y'.repeat(3000) }),
  // datos a medias: sin serie, sin modelo y sin tipo; sin marca; una fila fantasma (ni serie ni marca) con stock; estados que no cuadran
  acc({ numero_serie: '', marca: 'Zeta', modelo: '', tipo: '', stock_actual: 1 }),
  acc({ numero_serie: 'S15', marca: '', modelo: 'Quinto', tipo: 'accesorio', stock_actual: 1 }),
  acc({ numero_serie: '', marca: '', modelo: 'Fantasma', tipo: 'accesorio', stock_actual: 3 }),
  acc({ numero_serie: 'Z1', marca: 'Zed', modelo: 'Cero', stock_actual: 0, estado_unidad: 'disponible' }),
  acc({ numero_serie: 'Z2', marca: 'Zed', modelo: 'Vacio', stock_actual: '', estado_unidad: 'disponible' }),
  acc({ numero_serie: 'Z3', marca: 'Zed', modelo: 'Mayuscula', stock_actual: 1 }),
  acc({ numero_serie: 'Z4', marca: 'Zed', modelo: 'Inactivo', stock_actual: 1 }),
];

/** Arma la planilla y deja cuatro productos con un estado que no cuadra con el stock (la recarga los corregiria): se fuerzan en el cache. */
async function base(g, usuarios, extra = {}) {
  await g.planilla({ USUARIOS: usuarios, STOCK: STOCK(), ...extra });
  cache.stock.find((p) => p.numero_serie === 'Z3').estado_unidad = 'Vendido';
  cache.stock.find((p) => p.numero_serie === 'Z4').estado_unidad = 'inactivo';
  for (const z of ['Z1', 'Z2']) cache.stock.find((p) => p.numero_serie === z).estado_unidad = 'disponible';
}

dorados('handlers-mutantes-1', [
  ['quien entra: un desconocido, un usuario inactivo, el admin que todavia no estaba cargado, y el menu segun el rol', async (g) => {
    const inactivo = persona('operador', { telegram_id: 303, nombre: 'Baja', activo: 'FALSE' });
    await base(g, [jp(), emp(), inactivo]);
    const raro = g.como({ telegram_id: 399 }, 'Desconocido');
    await raro.dice('hola');
    await raro.toca('main_menu');
    await g.como(inactivo, 'Inactivo').dice('/start');
    await g.como(emp(), 'Empleado').dice('/start');
    await g.como(jp(), 'JuanPablo').dice('/start');
    await g.como(jp(), 'JuanPablo').dice('/refresh');
    await g.como(emp(), 'Empleado').dice('/refresh');
    g.hojas('USUARIOS');
    // el administrador de verdad (id 1 en las pruebas) se da de alta solo la primera vez; con boton y sin nombre tambien
    await g.planilla({ USUARIOS: [], STOCK: STOCK() });
    await g.como({ telegram_id: 1 }, 'AdminNuevo').dice('/start');
    g.hojas('USUARIOS');
    await g.planilla({ USUARIOS: [], STOCK: STOCK() });
    await g.crudo('AdminNuevo', { update_id: 9001, callback_query: { id: 'cb9001', from: { id: 1 }, message: { message_id: 1, chat: { id: 1 } }, data: 'main_menu' } });
    g.hojas('USUARIOS');
    await g.planilla({ USUARIOS: [], STOCK: STOCK() });
    await g.crudo('AdminNuevo', { update_id: 9002, message: { message_id: 2, from: { id: 1 }, chat: { id: 1 }, text: '/start' } });
    g.hojas('USUARIOS');
    // un mensaje que no es ni texto ni boton ni foto (un sticker) o un pedido de otra cosa: no pasa nada
    await base(g, [jp(), emp()]);
    await g.crudo('Empleado', { update_id: 9003, message: { message_id: 3, from: { id: 302, first_name: 'Emp' }, chat: { id: 302 }, sticker: { file_id: 'S' } } });
    await g.crudo('Empleado', { update_id: 9004, edited_message: { message_id: 3, from: { id: 302 }, chat: { id: 302 }, text: 'hola' } });
    await g.como(emp(), 'Empleado').manda({ photo: [{ file_id: 'F' }] });
  }],

  ['las sesiones: una fila repetida elige la que tiene estado; la que esta rota se avisa y NO se atiende ni se pisa (desde el 09/12/2026; antes seguia); sin sesion tampoco hay aviso', async (g) => {
    const e = emp();
    const rota = persona('operador', { telegram_id: 303, nombre: 'Rota' });
    await base(g, [jp(), e, rota], {
      SESIONES: [
        sesion(e, '', { viejo: true }), sesion(e, 'MOV_TRANSF_PROD', {}), sesion(e, '', { ultimo: true }),
        sesion(jp(), '', {}), { telegram_id: 303, estado: '', datos: '{{esto no es json ' + 'y sigue '.repeat(30), ts: '' },
      ],
    });
    await g.como(e, 'Empleado').dice('talon');      // usa la fila con estado: busca para transferir
    await g.como(e, 'Empleado').dice('talon');      // la fila ya se limpio: ahora es busqueda libre
    await g.como(jp(), 'JuanPablo').dice('talon');  // (la fila rota de otro usuario no lo frena: a el se le avisa UNA vez, como admin)
    await g.como(jp(), 'JuanPablo').toca('main_menu');
    // la sesion rota se avisa (con lo que lleva, cortado a 120) y, desde el 09/12/2026, NO se atiende ni se pisa (lib/sesiones.js, lib/operacion-puerta.js): se le dice que avise a un admin
    await g.como(rota, 'Rota').dice('talon');
    await g.como(rota, 'Rota').toca('main_menu');
    g.hojas('SESIONES');
  }],

  ['busqueda por el boton Consultar Stock: sin resultados, una sola coincidencia (detalle), varias (lista de modelos) y una sola con variantes', async (g) => {
    await base(g, [jp(), emp()]);
    const j = g.como(jp(), 'JuanPablo');
    for (const q of ['zzzzzz', 'talon', 'raleigh', 'trek', 'bell', 'raleigh mojave', 'cuadro', 'pedal', 'mojave casco', 'ra', 'stryker', 'fantasma', 'cero', 'vacio', 'mayuscula', 'inactivo', 'zeta', 'quinto']) {
      await j.toca('stock');
      await j.dice(q);
    }
  }],

  ['la busqueda por palabras sueltas: lo que tienen todas en comun; si no hay nada en comun, lo de cualquiera; las de menos de 3 letras no cuentan', async (g) => {
    await base(g, [jp()]);
    const j = g.como(jp(), 'JuanPablo');
    for (const q of ['raleigh b02', 'mojave 01', 'talon  mojave', 'raleigh talon', 'b0 b1', 'loki mojave', 'mojave loki', 'talon loki', 'loki talon']) {
      await j.toca('stock');
      await j.dice(q);
    }
  }],

  ['busqueda libre (sin tocar el boton): detalle, lista y "no entendi"; lo que se escribe a mitad de otro flujo no se pisa', async (g) => {
    await base(g, [jp(), emp()]);
    const e = g.como(emp(), 'Empleado');
    await e.dice('talon');
    await e.dice('trek');
    await e.dice('qwerty');
    await e.dice('B05');
    await g.como(jp(), 'JuanPablo').dice('giant');
  }],

  ['lista de modelos con varios grupos: orden por rodado y nombre, color(es), ubicaciones; grp_ y vgrp_ a los botones', async (g) => {
    await base(g, [jp()]);
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('stock');
    await j.dice('r');                       // casi todo: Raleigh, Giant, Trek, Bell, Cateye...
    await j.toca('stock');
    await j.dice('mo');
    for (const b of ['grp_B01', 'vgrp_B01', 'vgrp_B03', 'vgrp_B04', 'vgrp_B07', 'grp_B07', 'grp_B06', 'grp_B09', 'vgrp_B06', 'vgrp_B09', 'vgrp_NO-HAY', 'grp_NO-HAY', 'vgrp_A01', 'vgrp_B13', 'prod_B02', 'prod_NO-HAY', 'prod_B06']) await j.toca(b);
  }],

  ['detalle de un producto (con y sin foto, rodado en el modelo, precios, ficha tecnica larga) y la ficha completa', async (g) => {
    await base(g, [jp(), emp()]);
    const j = g.como(jp(), 'JuanPablo');
    for (const b of ['prod_B01', 'prod_B05', 'prod_B07', 'prod_B08', 'prod_B16', 'prod_C01', 'prod_A01', 'prod_A04', 'prod_A05', 'prod_S15', 'ficha_B01', 'ficha_B05', 'ficha_B07', 'ficha_B16', 'ficha_A01', 'ficha_A04', 'ficha_A05', 'ficha_A03', 'ficha_S15', 'ficha_NO-HAY']) await j.toca(b);
    // la ficha no pisa lo que la persona estaba haciendo (solo el "Cancelar" de la foto limpia la sesion)
    await j.toca('stock');
    await j.toca('ficha_B05');
    await j.toca('foto_B05');
    await j.toca('ficha_B05');
    // un boton no se lee como el texto de lo que se estaba haciendo (en la busqueda o escribiendo un movimiento)
    await j.toca('stock');
    await j.toca('prod_B05');
    await j.toca('stock');
    await j.toca('grp_B01');
    await j.toca('stock');
    await j.toca('vgrp_B01');
    await j.toca('movimiento', 'mov_nuevo');
    await j.toca('prod_B05');
  }],

  ['agregar o cambiar la foto de un producto: pide la foto, la guarda (de Telegram), avisa si falla, y el Cancelar vuelve a la ficha', async (g) => {
    await base(g, [jp()]);
    const j = g.como(jp(), 'JuanPablo');
    await j.toca('foto_B05');
    await j.dice('no es una foto');
    await j.toca('ficha_B05');                     // el Cancelar
    await j.dice('hola de nuevo');
    await j.toca('foto_B05');
    await g.espiando(() => j.manda({ photo: [{ file_id: 'CHICA' }, { file_id: 'GRANDE' }] }));
    g.hojas('STOCK');
    await j.toca('foto_B01');
    await g.espiando(() => j.manda({ document: { file_id: 'DOC-PNG', mime_type: 'image/png' } }));
    await j.toca('foto_B02');
    await g.espiando(() => j.manda({ document: { file_id: 'DOC-SIN-TIPO' } }));
    await j.toca('foto_B16');
    await j.toca('foto_S15');
    await j.toca('foto_NO-HAY');
    const post = axios.post;
    // Telegram no da la ruta del archivo (de tres maneras): se guarda la referencia igual, sin subir a Drive
    for (const [n, contesta] of [['SIN-RUTA', { data: { ok: true, result: {} } }], ['SIN-RESULTADO', { data: { ok: true } }]]) {
      await j.toca('foto_A04');
      await conAxios({ post: async (url, body, ...r) => (/getFile$/.test(url) ? contesta : post(url, body, ...r)) }, () => j.manda({ photo: [{ file_id: n }] }));
    }
    await j.toca('foto_A04');
    await g.consola(() => conAxios({ post: async (url, body, ...r) => { if (/getFile$/.test(url)) throw new Error('Telegram caido'); return post(url, body, ...r); } }, () => j.manda({ photo: [{ file_id: 'TG-CAIDO' }] })));
    // Drive se cae: la foto igual queda guardada
    await j.toca('foto_A04');
    await g.consola(() => conAxios({ post: async (url, body, ...r) => { if (url.includes('/upload/drive')) throw new Error('Drive caido'); return post(url, body, ...r); } }, () => j.manda({ photo: [{ file_id: 'DRIVE-CAIDO' }] })));
    // el producto desaparece de la planilla antes de llegar la foto
    await j.toca('foto_A05');
    cache.stock.splice(cache.stock.findIndex((p) => p.numero_serie === 'A05'), 1);
    await j.manda({ photo: [{ file_id: 'TARDE' }] });
    g.hojas('STOCK');
  }],

  ['busqueda por voz: transcribe, entiende los comandos (stock, movimiento, menu, transferir) o busca; los audios malos se avisan', async (g) => {
    await base(g, [jp(), emp()]);
    const j = g.como(jp(), 'JuanPablo');
    const hablar = async (frase) => { sim.telegram.transcripcion = frase; await j.manda({ voice: { file_id: 'v1' } }); };
    await g.espiando(() => hablar('quiero consultar el stock'));
    for (const frase of ['ver stock', 'quiero buscar algo', 'registrar un movimiento', 'una entrada', 'una salida', 'ir al menú', 'ir al inicio', 'volver', 'transferir una bici', 'una transferencia', 'talon', 'raleigh', 'zzzz hola', '']) await hablar(frase);
    // en medio de otro flujo, "transferir" por voz va a la transferencia (no se lee como lo que se estaba escribiendo)
    await j.toca('movimiento', 'mov_nuevo');
    await hablar('transferir');
    // con la IA contestando sin nada, o sin texto, o con un audio que no se pudo bajar
    const post = axios.post;
    await conAxios({ post: async (url, body, ...r) => (/groq/.test(url) ? {} : post(url, body, ...r)) }, () => j.manda({ voice: { file_id: 'v2' } }));
    await conAxios({ post: async (url, body, ...r) => (/getFile$/.test(url) ? { data: { ok: true } } : post(url, body, ...r)) }, () => j.manda({ voice: { file_id: 'v3' } }));
    await g.consola(() => conAxios({ post: async (url, body, ...r) => { if (/getFile$/.test(url)) throw new Error('Telegram caido'); return post(url, body, ...r); } }, () => j.manda({ voice: { file_id: 'v4' } })));
    await g.consola(() => conAxios({ post: async (url, body, ...r) => { if (/groq/.test(url)) throw new Error('Groq caido'); return post(url, body, ...r); } }, () => j.manda({ voice: { file_id: 'v5' } })));
    // un desconocido no gasta la transcripcion
    sim.telegram.transcripcion = 'talon';
    await g.como({ telegram_id: 398 }, 'Desconocido').manda({ voice: { file_id: 'v9' } });
    // un boton "voice_search" suelto no busca nada
    await j.toca('voice_search');
  }],
]);
