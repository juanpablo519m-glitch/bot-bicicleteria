'use strict';
// LEER UN ARCHIVO DE UNA FACTURA DE PROVEEDOR (salio de lib/handlers.js el 21/12/2026, regla 18): lo baja de Telegram, lo guarda en Drive y le saca los productos con la IA.
// No sabe de sesiones ni de botones: devuelve lo que leyo o lo que hay que decirle a Rafael (lib/factura-carga.js arma la carga con una o varias lecturas).
const axios = require('axios');
const { GROQ_KEY } = require('./config');
const { now, enLista } = require('./utils');
const { tgPost, bajarDeTelegram } = require('./telegram');
const { revisarProductos } = require('./factura-productos');
const { avisoDeGroq, esLimite, tipoDeArchivo, extensionDeArchivo, textoDemasiadoLarga, planDeLectura, textoSinProductos, iaNoDisponible } = require('./factura-ia');

/** El archivo de un mensaje: la foto mas grande, o el documento. */
const archivoDe = (message) => (message.photo ? message.photo[message.photo.length - 1] : message.document);

/** Lo que se dice de las paginas de un PDF que no trajeron texto ('' si todas trajeron): antes se perdian sin que nadie lo supiera. */
const avisoDeHojas = (n) => {
  if (!n.length) return '';
  return n.length === 1
    ? `\n\n⚠️ No pude leer la página ${n[0]} del PDF (casi no trae texto: parece escaneada). Mandame una foto de esa página y la sumo a esta carga.`
    : `\n\n⚠️ No pude leer las páginas ${enLista(n)} del PDF (casi no traen texto: parecen escaneadas). Mandame una foto de cada una y las sumo a esta carga.`;
};

// GROQ CUENTA LOS TOKENS POR MINUTO y dos fotos seguidas ya lo pasan (lib/factura-ia.js, MAX_SALIDA_VISION): con una sola se le dice a Rafael que espere; en un album, el bot
// espera lo que Groq pide (retry-after, en segundos; a lo sumo un minuto) y sigue, hasta dos veces por pagina: si no, del album se leia siempre la primera sola.
const ESPERAS = 2;
const MINUTO_S = 60;
const esperaDe = (err) => Math.min(Number(err.response.headers?.['retry-after']) || MINUTO_S, MINUTO_S) * 1000;
async function preguntarALaIA(pedido, quedan) {
  try { return await axios.post('https://api.groq.com/openai/v1/chat/completions', pedido, { headers: { Authorization: `Bearer ${GROQ_KEY}`, 'Content-Type': 'application/json' } }); }
  catch (e) {
    if (!quedan || !esLimite(e)) throw e;
    await new Promise((seguir) => setTimeout(seguir, esperaDe(e)));
    return preguntarALaIA(pedido, quedan - 1);
  }
}

/** Lee el archivo de ese mensaje: { productos, driveUrl, notas } (notas: lo que hay que avisar de lo leido) o { aviso } si no se pudo (con el link de Drive, si quedo guardado).
 *  `deVarias`: es una pagina de un album (si la IA pide esperar, se espera). */
async function leerArchivo(message, deVarias) {
  const fileInfo = await tgPost('getFile', { file_id: archivoDe(message).file_id });
  const filePath = fileInfo?.result?.file_path;
  if (!filePath) return { aviso: '❌ Error al obtener el archivo.' };
  // EL ARCHIVO SE BAJA UNA SOLA VEZ y sus bytes van a Groq y a Drive (C9, 21/12/2026): la direccion de Telegram lleva el TOKEN del bot adentro y Groq es un
  // tercero (este repo es publico). A la IA va el archivo mismo (data:<tipo>;base64), nunca la direccion; y esa direccion solo la arma lib/telegram.js.
  let bytes;
  try { bytes = await bajarDeTelegram(filePath); }
  catch (e) { console.error('[factura] no pude bajar el archivo de Telegram:', e.message); return { aviso: '❌ No pude bajar el archivo de Telegram. Mandalo de nuevo en un rato, o cargá los productos a mano.' }; }
  const mimeType = tipoDeArchivo(message.photo ? 'image/jpeg' : message.document.mime_type, filePath, bytes);
  // (la extension: la de la ruta si es una de verdad; si no, la del tipo ya sabido; si no, ninguna -nunca una rota, o446/o447-)
  const ext      = extensionDeArchivo(filePath, mimeType);
  const fileName = `factura_${now().replace(/ /g,'_').replace(/:/g,'')}${ext ? '.' + ext : ''}`;
  const { uploadToDrive } = require('./sheets');
  // QUE SE LE MANDA A LA IA lo decide `planDeLectura` (lib/factura-ia.js): una foto va como imagen; un PDF DIGITAL (con texto), como texto a un modelo de texto (o446, 21/12/2026: Groq
  // no lee un PDF como imagen, da 400 "invalid image data"); un PDF escaneado, uno que pasa el tope de tamano o de letras, o lo que no es foto ni PDF, no va, y la factura se guarda igual en Drive.
  // Los dos caminos terminan en el MISMO lugar (la lectura de los productos y la vista previa con botones): el stock no cambia sin la aprobacion de un admin.
  // DRIVE VA EN PARALELO CON LA LECTURA (ronda 1 del revisor, 21/12/2026): la factura empieza a subirse ANTES de leerla, asi que si leer el PDF falla o tarda queda guardada igual.
  const subida = Promise.allSettled([uploadToDrive(bytes, fileName, mimeType)]);
  const plan = await planDeLectura(bytes, mimeType);
  const [ocrRes] = await Promise.allSettled([plan.pedido ? preguntarALaIA(plan.pedido, deVarias ? ESPERAS : 0) : Promise.resolve(null)]);
  const [driveRes] = await subida;
  const driveUrl = driveRes.status === 'fulfilled' ? driveRes.value : null;
  const enDrive = driveUrl ? `\n\n💾 <a href="${driveUrl}">Factura guardada en Drive</a>` : '';   // (la factura ya se subio: el link va en TODOS los mensajes, tambien si la IA falla)
  // (los avisos de lo que NO fue a la IA son el unico mensaje: si ademas Drive cayo, dicen que la factura no quedo guardada, como los demas caminos con Drive caido)
  const guardada = enDrive || '\n\n⚠️ La factura NO quedó guardada en Drive: guardala vos o mandala de nuevo cuando se arregle.';
  if (plan.aviso) return { aviso: `📄 ${plan.aviso}${guardada}` };
  if (ocrRes.status === 'rejected') {
    console.error('[ia] Groq no leyo la factura:', ocrRes.reason.message, '|', JSON.stringify(ocrRes.reason.response?.data?.error || null));   // (el motivo real, para quien mire el registro)
    const rechazo = avisoDeGroq(ocrRes.reason, plan.porTexto);   // (Groq lo rechazo por grande -o por tokens por minuto, un PDF de texto- aunque estaba bajo nuestro tope: el aviso dice que paso)
    if (rechazo) return { aviso: `📄 ${rechazo}${guardada}` };
    // Si Groq dio de baja el modelo, Rafael no tiene nada que arreglar: se le dice que la IA no esta, no "Request failed with status code 404".
    return { aviso: (iaNoDisponible(ocrRes.reason) ? '❌ La lectura de facturas con IA no está disponible por ahora. Cargá los productos a mano.' : '❌ Error IA: ' + ocrRes.reason.message) + enDrive };
  }
  const rawText = String(ocrRes.value.data.choices?.[0]?.message?.content);   // (sin respuesta queda "undefined": sin "[" ni "]", igual que vacio, no hay productos)
  // UNA RESPUESTA CORTADA POR LARGO (finish_reason "length": se acabaron los tokens de salida, o447, 21/12/2026) NUNCA se muestra a medias: faltarian productos sin que nadie lo vea.
  // Rafael lee que la factura es muy larga y que mande una foto por pagina (no "foto mas nitida": la foto no es el problema); la factura ya quedo en Drive.
  if (ocrRes.value.data.choices?.[0]?.finish_reason === 'length') {
    console.error('[ocr] la respuesta de Groq se cortó por largo (finish_reason: length) | raw:', rawText.slice(0, 200));
    return { aviso: `📄 ${textoDemasiadoLarga}${guardada}` };
  }
  let leidos = [];
  try { const s = rawText.indexOf('['); const e = rawText.lastIndexOf(']'); if (s !== -1 && e !== -1) leidos = JSON.parse(rawText.slice(s, e+1)); else console.error('[ocr] la respuesta de Groq no trae la lista de productos (finish_reason:', String(ocrRes.value.data.choices?.[0]?.finish_reason) + ') | raw:', rawText.slice(0, 200)); }
  catch (e) {
    // Sin esto, un OCR que devuelve JSON malformado deja la lista vacia y el
    // usuario ve "no se detectaron productos" sin forma de saber por que
    console.error('[ocr] JSON de productos malformado:', e.message, '| raw:', rawText.slice(0, 200));
  }
  const { productos, notas } = revisarProductos(leidos);
  const avisos = notas.map(x => `\n\n${x}`).join('') + avisoDeHojas(plan.sinTexto || []);
  if (!productos.length) return { aviso: textoSinProductos(plan.porTexto) + avisos + enDrive };
  return { productos, driveUrl, notas: avisos };
}

module.exports = { archivoDe, avisoDeHojas, leerArchivo };
