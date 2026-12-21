'use strict';
// LA FACTURA DE PROVEEDOR PARA LA IA (Groq), lo que no es de Telegram ni de Drive (C9, 21/12/2026): el tipo real del archivo, la imagen en base64 y el
// tope de tamano. Todo puro (sin red).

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
/** El aviso cuando Groq lo rechaza por grande (413) aunque estaba bajo nuestro tope: no se nombra ningun numero (no se contradice con "hasta 14 MB"). */
const textoDemasiado = 'La factura es demasiado pesada para la IA: mandame una foto más liviana (o una captura), o cargá los productos a mano.';
/** El aviso de un archivo que la IA no recibe por grande (lo mide el bot, o Groq contesta 413). */
const textoPesa = (bytes) => `La factura pesa ${mbTexto(bytes)} MB y la IA lee hasta ${TOPE_ARCHIVO_MB} MB. Mandala como foto (más liviana) o cargá los productos a mano.`;

// LO QUE GROQ LEE: fotos. Medido el 21/12/2026 con una llamada real: un PDF (data:application/pdf;base64) da HTTP 400 {"message":"invalid image data"}; una imagen PNG, 200. La doc
// de vision no lista formatos (solo muestra data:image/jpeg;base64): se mandan los de foto (jpeg, png, gif, webp); PDF y lo demas (heic, planillas, lo que no se sabe que es), no.
const leeLaIA = (tipo) => /^image\/(jpeg|png|gif|webp)$/.test(tipo);
/** Lo que se le dice a Rafael cuando el archivo no va a la IA: un PDF se nombra; lo demas (planilla, Word, heic...) no es "un PDF". */
const textoNoLee = (tipo) => (tipo === 'application/pdf'
  ? 'La IA lee fotos de la factura, no PDF: mandame una foto o una captura de la factura, o cargá los productos a mano.'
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

/** Lo que va en `image_url.url` del pedido a Groq: el archivo mismo, no la direccion de Telegram (que lleva el token del bot). */
const imagenParaGroq = (bytes, tipo) => `data:${tipo};base64,${bytes.toString('base64')}`;

// EL MODELO DE VISION (21/12/2026): Groq dio de baja meta-llama/llama-4-scout-17b-16e-instruct (404 model_not_found, console.groq.com/docs/deprecations, 17/07/2026
// en las cuentas gratis); el de vision que queda es qwen/qwen3.8-27b (https://console.groq.com/docs/vision). Es el UNICO lugar donde esta el nombre.
const MODELO_VISION = 'qwen/qwen3.8-27b';
const PROMPT_FACTURA = 'Analizá esta factura de proveedor. Extraé TODOS los productos/artículos. Devolvé SOLO un JSON array sin markdown ni texto extra: [{"tipo":"bicicleta","marca":"","modelo":"","cantidad":1,"precio_unitario":"0","rodado":""}]. Tipos: bicicleta, cuadro, accesorio, otro. rodado: número para bicis/cuadros (ej 26, 29), vacío para accesorios.';

/** El cuerpo del pedido a Groq (chat/completions) para leer una factura. El modelo razona: segun https://console.groq.com/docs/reasoning, reasoning_effort "none" =
 *  "The model will not use any reasoning tokens" y reasoning_format "hidden" = "Returns only the final answer" (asi ningun texto de razonamiento, con sus corchetes,
 *  se cuela en el JSON de productos que el bot lee del primer "[" al ultimo "]"). */
const pedidoParaGroq = (bytes, tipo) => ({
  model: MODELO_VISION,
  reasoning_effort: 'none',
  reasoning_format: 'hidden',
  messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: imagenParaGroq(bytes, tipo) } }, { type: 'text', text: PROMPT_FACTURA }] }],
  max_tokens: 1000,
});

// Groq dice que el modelo ya no esta (404, o el codigo model_not_found / model_decommissioned): es un problema del servicio, no de la foto de Rafael.
const MODELO_FALTA = ['model_not_found', 'model_decommissioned'];
const iaNoDisponible = (err) => err?.response?.status === 404 || MODELO_FALTA.includes(err?.response?.data?.error?.code);

module.exports = { TOPE_ARCHIVO_MB, MODELO_VISION, PROMPT_FACTURA, pesaDemasiado, mbTexto, textoPesa, esDemasiado, textoDemasiado, tipoDeArchivo, leeLaIA, textoNoLee, imagenParaGroq, pedidoParaGroq, iaNoDisponible };
