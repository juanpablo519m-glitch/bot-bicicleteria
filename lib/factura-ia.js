'use strict';
// LA FACTURA DE PROVEEDOR PARA LA IA (Groq), lo que no es de Telegram ni de Drive (C9, 21/12/2026): el tipo real del archivo, la imagen en base64 y el
// tope de tamano. Todo puro (sin red). Desde o446 (21/12/2026) un PDF DIGITAL (con texto) tambien se lee: se le saca el texto (`pdf-texto.js`, con pdf-parse) y se le pasa a un modelo de TEXTO de Groq
// con el MISMO pedido (`PROMPT_FACTURA`); `planDeLectura` es la unica que decide que se hace con cada archivo.
const { textoDelPdf, tieneTexto, MAX_PAGINAS } = require('./pdf-texto');

// EL TOPE ES DECISION NUESTRA. La doc de vision (https://console.groq.com/docs/vision, leida el 21/12/2026) dice, textual: "Maximum allowed size for a request containing an
// image URL as input is 20MB." Eso es para una URL; del tope de una imagen en base64 la doc no dice nada. Tomamos esos 20 MB (10^6 bytes, el numero mas chico) como el techo del
// PEDIDO ENTERO (el base64, que agranda el archivo 4/3, mas el texto y las claves) y dejamos margen: con 14 MB de archivo el base64 mide 18,67 MB, ~1,3 MB por debajo.
// (Con 15 MB justos el pedido medía 20.000.591 bytes: pasaba.) Si Groq igual contesta 413, Rafael lee un aviso propio (`esDemasiado`, `textoDemasiado`).
const TOPE_ARCHIVO_BYTES = 14 * 1000 * 1000;
const TOPE_ARCHIVO_MB = TOPE_ARCHIVO_BYTES / 1000000;

const pesaDemasiado = (bytes) => bytes.length > TOPE_ARCHIVO_BYTES;
/** Lo que pesa, en MB con una coma y hacia arriba (asi nunca dice "14,0 MB" de uno que pasa el tope de 14). */
const mbTexto = (bytes) => (Math.ceil(bytes.length / 100000) / 10).toFixed(1).replace('.', ',');
const esDemasiado = (err) => err?.response?.status === 413;
const esLimite = (err) => err?.response?.status === 429;   // (Groq: demasiados pedidos o demasiados tokens por minuto)
/** El aviso cuando Groq lo rechaza por grande (413) aunque estaba bajo nuestro tope: no se nombra ningun numero (no se contradice con "hasta 14 MB"). */
const textoDemasiado = 'La factura es demasiado pesada para la IA: mandame una foto más liviana (o una captura), o cargá los productos a mano.';
/** El aviso cuando Groq rechaza el TEXTO de un PDF por largo (413), o cuando la respuesta se corta por largo (finish_reason "length"): se arregla con menos texto por vez, no con una foto "mas liviana". */
const textoDemasiadoLarga = 'La factura es muy larga para leerla de una vez: mandame una foto por página, o cargá los productos a mano.';
/** El aviso cuando Groq dice 429 (los pedidos o los tokens POR MINUTO de la cuenta, de la foto o del texto de un PDF; o447: con 4.000 de salida es mas facil pasarse): se espera y se manda de nuevo. UNA sola version. */
const textoEspera = 'La IA está con muchos pedidos a la vez: esperá un minuto y mandala de nuevo, o cargá los productos a mano.';
/** Lo que se le dice a Rafael cuando Groq rechaza el pedido por tamano o por limite, o null si no es eso: 429 = esperar un minuto; 413 = el PDF de texto (`porTexto`) es largo, la foto pesa. */
const avisoDeGroq = (err, porTexto) => {
  if (esLimite(err)) return textoEspera;
  if (esDemasiado(err)) return porTexto ? textoDemasiadoLarga : textoDemasiado;
  return null;
};
/** El aviso de un archivo que la IA no recibe por grande (lo mide el bot, o Groq contesta 413). */
const textoPesa = (bytes) => `La factura pesa ${mbTexto(bytes)} MB y la IA lee hasta ${TOPE_ARCHIVO_MB} MB. Mandala como foto (más liviana) o cargá los productos a mano.`;

// LO QUE GROQ LEE: fotos. Medido el 21/12/2026 con una llamada real: un PDF (data:application/pdf;base64) da HTTP 400 {"message":"invalid image data"}; una imagen PNG, 200. La doc
// de vision no lista formatos (solo muestra data:image/jpeg;base64): se mandan los de foto (jpeg, png, gif, webp); PDF y lo demas (heic, planillas, lo que no se sabe que es), no.
const leeLaIA = (tipo) => /^image\/(jpeg|png|gif|webp)$/.test(tipo);
/** Lo que se le dice a Rafael cuando el archivo no va a la IA: un PDF se nombra; lo demas (planilla, Word, heic...) no es "un PDF". */
// UN PDF QUE NO SE LEE DICE POR QUE (ronda 1 del revisor, 21/12/2026): protegido, de demasiadas paginas, dañado; "parece escaneado" es solo para el que de verdad no trae texto.
const textoPdfClave = 'Este PDF está protegido con una clave y no lo puedo abrir: mandame una foto o una captura de la factura, o cargá los productos a mano.';
const textoPdfPaginas = `Este PDF tiene más de ${MAX_PAGINAS} páginas: mandame una foto de las páginas con productos, o cargá los productos a mano.`;
const textoPdfIlegible = 'No pude leer este PDF (está dañado o es raro): mandame una foto o una captura de la factura, o cargá los productos a mano.';
const textoNoLee = (tipo) => (tipo === 'application/pdf'
  ? 'No pude sacarle el texto a este PDF (parece escaneado, es una imagen): mandame una foto o una captura de la factura, o cargá los productos a mano.'
  : 'La IA lee solo fotos de la factura (JPG o PNG): mandame una foto o una captura, o cargá los productos a mano.');

// El tipo del archivo lo deciden sus BYTES (la firma: asi un JPG mandado como documento, que Telegram llama application/octet-stream, va a la IA); solo si los bytes no dicen
// nada cuenta el tipo de Telegram (menos application/octet-stream, que no dice nada), despues la extension de la ruta, y si no se sabe, "application/octet-stream" (PDF solo si es PDF).
const SIN_TIPO = 'application/octet-stream';
const POR_EXTENSION = new Map([['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['gif', 'image/gif'], ['webp', 'image/webp'], ['pdf', 'application/pdf']]);
const POR_CABECERA = [[/^%PDF-/, 'application/pdf'], [/^\x89PNG/, 'image/png'], [/^\xff\xd8\xff/, 'image/jpeg'], [/^GIF8[79]a/, 'image/gif'], [/RIFF[\s\S]{4}WEBP/, 'image/webp']];   // (el WEBP sin ^: la ventana de `cabecera` mide 12 y la firma tambien, asi que solo puede estar al principio)
const extensionDe = (ruta) => /\.([A-Za-z0-9]+)$/.exec(String(ruta))?.[1].toLowerCase();   // (sin extension: undefined, que no esta en POR_EXTENSION)
function tipoDeArchivo(tipoDeTelegram, ruta, bytes) {
  const cabecera = bytes.toString('latin1', 0, 12);
  const deTelegram = tipoDeTelegram === SIN_TIPO ? '' : tipoDeTelegram;
  return POR_CABECERA.find(([re]) => re.test(cabecera))?.[1] || deTelegram || POR_EXTENSION.get(extensionDe(ruta)) || SIN_TIPO;
}

// LA EXTENSION DEL NOMBRE EN DRIVE (o447, 21/12/2026): antes salia de `ruta.split('.').pop()`, y una ruta de Telegram sin punto ("documents/file_12") dejaba la RUTA ENTERA de extension.
// Ahora manda el TIPO que se sabe (`tipoDeArchivo`: lo dicen los bytes; asi un PDF que viene con ruta ".png" no se sube como .png); si el tipo no es de los de la casa, la de la ruta
// solo si es una de verdad (un punto al final del nombre y 1 a 5 letras o numeros); si no, ninguna ('').
const POR_TIPO = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/gif', 'gif'], ['image/webp', 'webp'], ['application/pdf', 'pdf']]);
const extensionDeArchivo = (ruta, tipo) => POR_TIPO.get(tipo) || /\.([A-Za-z0-9]{1,5})$/.exec(String(ruta))?.[1].toLowerCase() || '';

/** Lo que va en `image_url.url` del pedido a Groq: el archivo mismo, no la direccion de Telegram (que lleva el token del bot). */
const imagenParaGroq = (bytes, tipo) => `data:${tipo};base64,${bytes.toString('base64')}`;

// EL MODELO DE VISION (21/12/2026): Groq dio de baja meta-llama/llama-4-scout-17b-16e-instruct (404 model_not_found, console.groq.com/docs/deprecations, 17/07/2026
// en las cuentas gratis); el de vision que queda es qwen/qwen3.8-27b (https://console.groq.com/docs/vision). Es el UNICO lugar donde esta el nombre.
const MODELO_VISION = 'qwen/qwen3.8-27b';
// EL TOPE DE SALIDA DE LA FOTO (o447, 21/12/2026): con 1.000 una factura de unos 25 productos se cortaba y Rafael leia "foto mas nitida" (medido: 75 tokens para 2 productos, ~40 cada uno).
// Sale de una cuenta, como el del texto (de abajo): Groq (console.groq.com/docs/models) deja hasta 16.384 de salida a este modelo, pero la cuenta gratis tiene 8.000 tokens POR MINUTO,
// de entrada y salida juntas (console.groq.com/docs/rate-limits), y cada imagen cuenta 2.048 de entrada (console.groq.com/docs/vision).
//   entrada = IMAGEN_TOKENS 2.048 + el prompt (370 letras, a 2 por token en el peor caso) = ~2.250
//   salida  = MAX_SALIDA_VISION 4.000 (~100 productos; el modelo no razona: reasoning_effort "none")
//   suma    = ~6.250 < 8.000, con ~1.750 de margen (la prueba lo vigila: la suma no pasa de 7.000).
// Si igual se corta (finish_reason "length"), el bot no muestra una lista a medias: dice que la factura es muy larga y pide una foto por pagina (lib/handlers.js).
const IMAGEN_TOKENS = 2048;
const MAX_SALIDA_VISION = 4000;
const PROMPT_FACTURA = 'Analizá esta factura de proveedor. Extraé TODOS los productos/artículos. Devolvé SOLO un JSON array sin markdown ni texto extra: [{"tipo":"bicicleta","marca":"","modelo":"","cantidad":1,"precio_unitario":"0","rodado":""}]. Tipos: bicicleta, cuadro, accesorio, otro. rodado: número para bicis/cuadros (ej 26, 29), vacío para accesorios.';

/** El cuerpo del pedido a Groq (chat/completions) para leer una factura. El modelo razona: segun https://console.groq.com/docs/reasoning, reasoning_effort "none" =
 *  "The model will not use any reasoning tokens" y reasoning_format "hidden" = "Returns only the final answer" (asi ningun texto de razonamiento, con sus corchetes,
 *  se cuela en el JSON de productos que el bot lee del primer "[" al ultimo "]"). */
const pedidoParaGroq = (bytes, tipo) => ({
  model: MODELO_VISION,
  reasoning_effort: 'none',
  reasoning_format: 'hidden',
  messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: imagenParaGroq(bytes, tipo) } }, { type: 'text', text: PROMPT_FACTURA }] }],
  max_tokens: MAX_SALIDA_VISION,
});

// EL MODELO DE TEXTO (o446, 21/12/2026), para el PDF digital: openai/gpt-oss-120b, el de produccion (https://console.groq.com/docs/models: contexto de 131.072 tokens; en reasoning
// solo admite reasoning_effort low|medium|high -no "none"- y NO admite reasoning_format; `include_reasoning: false` saca el razonamiento de la respuesta, que si no viene en su
// propio campo, nunca dentro de `content`: https://console.groq.com/docs/reasoning). Los tokens de razonamiento cuentan dentro de max_completion_tokens: por eso 3000 y no 1000.
// Es el UNICO lugar donde esta el nombre.
const MODELO_TEXTO = 'openai/gpt-oss-120b';
// EL TOPE ES DECISION NUESTRA, Y SALE DE UNA CUENTA (ronda 1 del revisor, 21/12/2026: con 16.000 letras y 4.000 de salida el pedido podia pasar los 8.000 tokens POR MINUTO del plan base de Groq,
// https://console.groq.com/docs/rate-limits, que cuentan entrada y salida juntas). Peor caso: 2 letras por token (una factura toda de numeros y simbolos; el castellano da ~3,5):
//   entrada = (PROMPT_FACTURA, 370 letras + TOPE_TEXTO_CARACTERES 7.000) / 2  = ~3.700 tokens
//   salida  = max_completion_tokens 3.000 (razonamiento bajo + el arreglo: ~40 tokens por producto)
//   suma    = ~6.700 < 8.000, con ~1.300 de margen (la prueba lo vigila: la suma no pasa de 7.000).
// 7.000 letras son unos 85 renglones de factura. Un PDF con mas texto NO se recorta (se perderian productos en silencio): se pide una foto por pagina.
const TOPE_TEXTO_CARACTERES = 7000;
const MAX_SALIDA_TOKENS = 3000;
const textoPdfLargo = 'El PDF tiene demasiado texto para la IA: mandame una foto de cada página, o cargá los productos a mano.';
/** El cuerpo del pedido a Groq para leer una factura DIGITAL: el mismo pedido de siempre (`PROMPT_FACTURA`) y, abajo, el texto del PDF; sin imagen. */
const pedidoDeTextoParaGroq = (texto) => ({
  model: MODELO_TEXTO,
  reasoning_effort: 'low',
  include_reasoning: false,
  messages: [{ role: 'user', content: `${PROMPT_FACTURA}\n\nTexto de la factura:\n${texto}` }],
  max_completion_tokens: MAX_SALIDA_TOKENS,
});

/**
 * QUE SE HACE CON UN ARCHIVO DE FACTURA (la unica que lo decide): devuelve (async: leer el PDF lo es) { pedido, porTexto } si hay algo para mandar a Groq (el pedido ya armado; `porTexto` si es el texto de
 * un PDF) o { aviso } con lo que se le dice a Rafael si no (la factura se guarda en Drive igual). Una foto va como imagen (si no pasa el tope); un PDF con texto, como texto
 * (si no pasa el tope de letras); un PDF escaneado, o lo que no es foto ni PDF, no va a la IA.
 */
async function planDeLectura(bytes, tipo) {
  const grande = pesaDemasiado(bytes);
  if (leeLaIA(tipo)) return grande ? { aviso: textoPesa(bytes) } : { pedido: pedidoParaGroq(bytes, tipo), porTexto: false };
  if (tipo !== 'application/pdf') return { aviso: textoNoLee(tipo) };
  if (grande) return { aviso: textoPesa(bytes) };
  const { texto, paginas, sinTexto, falla } = await textoDelPdf(bytes);   // (nunca tira: dice que paso)
  if (falla) return { aviso: falla === 'clave' ? textoPdfClave : textoPdfIlegible };
  if (paginas > MAX_PAGINAS) return { aviso: textoPdfPaginas };
  if (!tieneTexto(texto)) return { aviso: textoNoLee(tipo) };
  return texto.length > TOPE_TEXTO_CARACTERES ? { aviso: textoPdfLargo } : { pedido: pedidoDeTextoParaGroq(texto), porTexto: true, sinTexto };
}

/** Lo que se le dice a Rafael cuando la IA contesta pero no saca ningun producto. */
const textoSinProductos = (porTexto) => (porTexto
  ? '❌ No pude detectar productos en el texto del PDF. Mandame una foto de la factura, o cargá los productos a mano.'
  : '❌ No pude detectar productos. Intentá con una foto más nítida.');

// Groq dice que el modelo ya no esta (404, o el codigo model_not_found / model_decommissioned): es un problema del servicio, no de la foto de Rafael.
const MODELO_FALTA = ['model_not_found', 'model_decommissioned'];
const iaNoDisponible = (err) => err?.response?.status === 404 || MODELO_FALTA.includes(err?.response?.data?.error?.code);

module.exports = { TOPE_ARCHIVO_MB, TOPE_TEXTO_CARACTERES, MODELO_VISION, MODELO_TEXTO, PROMPT_FACTURA, IMAGEN_TOKENS, MAX_SALIDA_VISION, extensionDeArchivo, pesaDemasiado, mbTexto, textoPesa, esDemasiado, esLimite, textoDemasiado, textoDemasiadoLarga, textoEspera, avisoDeGroq, textoPdfClave, textoPdfPaginas, textoPdfIlegible, tipoDeArchivo, leeLaIA, textoNoLee, textoPdfLargo, textoSinProductos, imagenParaGroq, pedidoParaGroq, pedidoDeTextoParaGroq, planDeLectura, iaNoDisponible };
