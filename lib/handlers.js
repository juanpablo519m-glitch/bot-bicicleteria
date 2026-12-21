'use strict';
const axios    = require('axios');
const FormData = require('form-data');
const { GROQ_KEY, ADMIN_ID, round5000 } = require('./config');
const { listaDeProductos, esc, now, tipoNormal, isEmpty, estaActivo, fuzzy, normalizarCampos, nombreYRodado, nombreProducto } = require('./utils');
const { indiceDni, dudaDeMonto, unirPrecio, ubicarMail, limpiarPrecio, precioValido, conComa, precioMostrado } = require('./importes');
const { cache, refreshCache, appendRow, upsertRow, vaciarFila, sortStock, rebuildVistaBicis, calcularPrecios } = require('./sheets');
const { disponible, mismaSerie, esUnidadUnica, enFila, leerProducto, hojaDeVentas, trasladar, nuevoIdMovimiento, serieAutomatica } = require('./stock-movimientos');
const { estadoDe, tomadoPor, aprobarMovimiento, esperarSuFila, rechazarMovimiento, trabaDelMovimiento } = require('./aprobacion');
const { altaUnica, esEsteMovimiento, esEstaFactura, esEsteProducto, esEstaVenta } = require('./alta-unica');
const { ventaResuelta } = require('./venta-avisos');
const { conOperacion, textoExpirada } = require('./operacion');
const { puerta, BOTONES_OP } = require('./operacion-puerta');
const { guardarSesion } = require('./sesiones');
const { atenderCerrar } = require('./operacion-ajena');
const { atenderRevision } = require('./venta-operacion');
const { pasosDeVenta } = require('./venta-pasos');
const { guardarCompras } = require('./compras');
const { altaDeUsuario } = require('./usuario-alta');
const { yaProcesado, aMedio, revisar, productoTomado, avisoDeAprobacion, avisoDeRechazo } = require('./aprobacion-avisos');
const { leerVenta, nombreCorto } = require('./venta-descripcion');
const { tgPost, tgSend: enviarTg, mainMenu, bajarDeTelegram } = require('./telegram');
const { avisoDeGroq, tipoDeArchivo, extensionDeArchivo, textoDemasiadoLarga, planDeLectura, textoSinProductos, iaNoDisponible } = require('./factura-ia');
const { atender, retomarDe, usuarioDelSistema, botonesDelSistema, DEL_ARRANQUE } = require('./atencion');
const { preguntarAmbigua, decidirAmbigua } = require('./operacion-ambigua');

async function processUpdate(update) {
  // (ronda 12, punto 4 del director) la operacion de alguien que ya no esta la termina el sistema y lo que pasa se le dice al admin: sus botones "✅ Terminar"
  // pasan a "🔒 Cerrar" de esa operacion (lib/atencion.js botonesDelSistema)
  let botonesDe = b => b;
  const tgSend = (id, texto, botones) => enviarTg(id, texto, botonesDe(botones));
  const usuarios    = cache.usuarios.filter(u => u.telegram_id);
  const sesiones    = cache.sesiones;   // (una fila sin telegram_id no calza con ningun usuario: findSesion la ignora sola)
  const stock       = cache.stock.filter(s => s.numero_serie || s.marca);
  // (los "aprobando" -quedaron a medio aprobar- tambien se listan: con el boton de revisar, si no nadie los veria)
  const movPend     = cache.movimientos.filter(m => m.id_movimiento && ['pendiente', 'aprobando'].includes(estadoDe(m)));   // ("Pendiente " a mano tambien: el estado se normaliza en UN lugar)
  // Pendiente = sin marcar: vacia, o una casilla destildada. Las celdas del cache son TEXTO: una casilla destildada llega como "false" (minuscula),
  // no "FALSE" ni el booleano, y con la comparacion de antes esas facturas nunca aparecian como pendientes.
  const factPend    = cache.facturas.filter(f => f.id_factura && ['', 'FALSE'].includes(String(f.factura_realizada).trim().toUpperCase()));

  let userId, chatId, text, cb, firstName, message;
  if (update.callback_query) {
    const q = update.callback_query;
    userId = String(q.from.id); chatId = String(q.message.chat.id);
    firstName = q.from.first_name || ''; text = ''; message = null;
    // Stryker disable next-line StringLiteral: equivalente: un toque sin data (Telegram no manda ninguno) con otro texto en lugar de '' no coincide con ningun boton ni con ninguna busqueda: no hace nada, igual que ''
    cb = q.data || '';
  } else {
    const m = update.message;
    userId = String(m.from.id); chatId = String(m.chat.id);
    firstName = m.from.first_name || ''; text = m.text || ''; cb = ''; message = m;
  }

  const findUser  = uid => usuarios.find(u => String(u.telegram_id) === String(uid)) || null;
  const findSesion= uid => {
    const todas = sesiones.filter(s => String(s.telegram_id) === String(uid));
    return todas.find(s => s.estado) || todas[todas.length - 1] || null;
  };
  // conAgotados: tambien los ACCESORIOS sin stock (para cargar la ENTRADA de uno agotado; antes no aparecia y no se podia).
  // Las bicis y los cuadros no: cada unidad tiene su serie y su fila, una vendida no vuelve por una entrada.
  const findProd  = (q, { conAgotados = false } = {}) => {
    const buscaCuadro = /cuadro/.test(q.toLowerCase());
    return stock.filter(p => {   // (stock ya viene sin las filas sin serie ni marca)
      const esAccesorio = !['bicicleta', 'cuadro'].includes(tipoNormal(p.tipo));
      if (!disponible(p) && !(conAgotados && esAccesorio)) return false;
      const esCuadro = tipoNormal(p.tipo) === 'cuadro';
      if (esCuadro && !buscaCuadro) return false;
      if (!esCuadro && buscaCuadro) return false;
      return fuzzy(q, p.numero_serie||'') || fuzzy(q, p.marca||'') || fuzzy(q, p.modelo||'') || fuzzy(q, p.tipo||'');
    });
  };
  // La frase entera y, si no aparece, palabra por palabra (lo que tienen todas en comun; si no hay, lo de
  // cualquiera). Antes solo lo hacia la busqueda libre: con el boton "Consultar Stock", "raleigh mojave" no
  // encontraba nada y escribiendolo directo si.
  const buscar = (q, op) => {
    const res = findProd(q, op);
    if (res.length) return res;
    // Stryker disable next-line Regex: equivalente: partido por cada espacio, los espacios seguidos dejan palabras vacias y el filtro de largo las saca
    const sets = q.split(/\s+/).filter(w => w.length > 2).map(w => findProd(w, op));   // (findProd ya pasa cada palabra a minusculas)
    if (!sets.length) return [];
    const comunes = sets[0].filter(p => sets.every(s => s.includes(p)));
    return comunes.length ? comunes : [...new Set(sets.flat())];
  };

  const showProdDetail = async (p) => {
    const stk = Number(p.stock_actual) || 0;
    const pmax = precioMostrado(p.precio_max, '-');
    const pmin = precioMostrado(p.precio_min, '-');
    const { nombre, rodado } = nombreYRodado(p);
    let msg = `📦 <b>${nombre}</b>${rodado ? ' R'+rodado : ''}\n`;
    if (!isEmpty(p.talle) || !isEmpty(p.color)) msg += `${!isEmpty(p.talle) ? 'Talle: '+p.talle : ''}${!isEmpty(p.talle) && !isEmpty(p.color) ? ' | ' : ''}${!isEmpty(p.color) ? 'Color: '+p.color : ''}\n`;
    msg += `📍 ${p.ubicacion||'local'} | Stock: ${stk} | ${p.estado_unidad||'disponible'}\n`;
    msg += `💰 Precio: ${pmax} | Mín: ${pmin}`;
    if (!isEmpty(p.ficha_tecnica)) {
      const fichaRaw = p.ficha_tecnica.length > 3000 ? p.ficha_tecnica.substring(0, 3000) + '...' : p.ficha_tecnica;
      const fichaItems = fichaRaw.split('\n').map(s => s.trim()).filter(Boolean);
      const fichaLista = fichaItems.map(i => i.startsWith('<b>') ? `• ${i}` : i).join('\n');
      msg += `\n\n📋 Ficha técnica:\n${fichaLista}`;
    }
    const kb = [[{ text: '🔍 Nueva búsqueda', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]];
    kb.unshift([{ text: p.foto_url ? '📷 Cambiar foto' : '📷 Agregar foto', callback_data: `foto_${p.numero_serie}` }]);
    if (stk > 0) kb.unshift([{ text: '⚡ Venta rápida', callback_data: `vrap_${p.numero_serie}` }, { text: '🧾 Con factura', callback_data: `vender_${p.numero_serie}` }]);
    if (p.foto_url) {
      // sin parse_mode: el epigrafe no lleva formato y un "&" en el modelo hacia que la foto no saliera
      await tgPost('sendPhoto', { chat_id: chatId, photo: p.foto_url, caption: `${p.marca} ${p.modelo||''}`.trim() });
    }
    await tgSend(chatId, msg, kb);
  };

  const showVariants = async (variants) => {
    if (!variants || !variants.length) { await tgSend(chatId, '❌ No hay variantes disponibles en stock para este modelo.', [[{ text: '🔍 Buscar otro', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    const first = variants[0];
    const titulo = nombreProducto(first);
    variants.sort((a, b) => (Number(normalizarCampos(b).rodado) || 0) - (Number(normalizarCampos(a).rodado) || 0));
    const subGroups = {};
    // Stryker disable next-line StringLiteral: equivalente: el '' de un dato que falta solo tiene que ser el MISMO para todas las variantes (es parte de una clave para agrupar)
    const dato = x => x || '';
    variants.forEach(p => {
      const pN = normalizarCampos(p);
      const subKey = `${dato(pN.rodado)}|${dato(p.talle).toLowerCase()}|${dato(p.color).toLowerCase()}`;
      if (!subGroups[subKey]) subGroups[subKey] = [];
      subGroups[subKey].push(p);
    });
    const kb = Object.values(subGroups).map(items => {
      const p = items[0];
      const pN = normalizarCampos(p);
      let label = '';
      if (!isEmpty(pN.rodado)) label += 'R'+pN.rodado;
      if (!isEmpty(p.talle)) label += (label ? ' T:' : 'T:') + p.talle;
      if (!isEmpty(p.color)) label += (label ? ' - ' : '') + p.color;
      if (!label) label = p.numero_serie;
      if (items.length === 1) {
        label += ` (${p.ubicacion || 'local'})`;
        return [{ text: label, callback_data: `prod_${p.numero_serie}` }];
      }
      const totalStock = items.reduce((s, x) => s + Number(x.stock_actual), 0);   // (todas estan a la venta: stock mayor a 0)
      const ubicaciones = [...new Set(items.map(x => x.ubicacion || 'local'))].join('/');
      label += ` — ${totalStock} uds (${ubicaciones})`;
      return [{ text: label, callback_data: `vgrp_${p.numero_serie}` }];
    });
    kb.push([{ text: '🔍 Nueva búsqueda', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]);
    await tgSend(chatId, `📦 <b>${titulo}</b> — ${Object.keys(subGroups).length} variante(s)\n¿Cuál buscás?`, kb);
  };

  const showProdList = async (res, query) => {
    const groups = {};
    res.forEach(p => {
      const n = normalizarCampos(p);
      const key = `${(p.marca||'').toLowerCase()}|${n.modelo.toLowerCase()}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push({ p, n });
    });
    const groupKeys = Object.keys(groups).sort((a, b) => {
      const rodA = Math.max(...groups[a].map(x => Number(x.n.rodado) || 0));
      const rodB = Math.max(...groups[b].map(x => Number(x.n.rodado) || 0));
      if (rodB !== rodA) return rodB - rodA;
      return a.localeCompare(b);
    });
    if (groupKeys.length === 1) { await showVariants(groups[groupKeys[0]].map(x => x.p)); return; }
    let msg = `📦 <b>${res.length} resultados para "${query}"</b>\nElegí un modelo:`;
    const kb = groupKeys.map(key => {
      const variants = groups[key];
      const { p } = variants[0];
      const nombre = nombreProducto(p);
      const ubic = p.ubicacion || 'local';
      if (variants.length === 1) return [{ text: `${nombre} (${ubic})`, callback_data: `prod_${p.numero_serie}` }];
      const ubicaciones = [...new Set(variants.map(v => v.p.ubicacion || 'local'))];
      const ubicStr = ubicaciones.join('/');
      return [{ text: `${nombre} — ${variants.length} colores (${ubicStr})`, callback_data: `grp_${p.numero_serie}` }];
    });
    kb.push([{ text: '🔍 Nueva búsqueda', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]);
    await tgSend(chatId, msg, kb);
  };

  let user = findUser(userId);
  if (!user && userId === ADMIN_ID) {
    user = { telegram_id: userId, nombre: firstName, rol: 'administrador', activo: 'TRUE', fecha_alta: now() };
    await appendRow('USUARIOS', user);
  }
  if (!user && (user = usuarioDelSistema(update))) botonesDe = botonesDelSistema(userId);   // (ronda 11: lib/atencion.js)
  if (!user) { await tgSend(chatId, 'No estás registrado. Contactá al administrador.'); return; }
  // (ronda 10, Q2 del revisor r9: retomar una operacion abierta es DEL SISTEMA -lib/atencion.js DEL_ARRANQUE-: un usuario que quedo inactivo no la traba para siempre)
  if (!estaActivo(user) && !update[DEL_ARRANQUE]) { await tgSend(chatId, 'Tu cuenta está inactiva.'); return; }
  const rol = user.rol || 'operador';

  // Transcribir nota de voz. Va DESPUES de ver quien es: antes cualquier desconocido que mandaba un audio
  // gastaba la cuenta de Groq (y recien despues le decia "No estás registrado").
  if (message?.voice && !text) {
    const vfid = message.voice.file_id;
    try {
      await tgSend(chatId, '🎤 Transcribiendo...');
      const fi  = await tgPost('getFile', { file_id: vfid });
      const fp  = fi?.result?.file_path;
      if (!fp) { await tgSend(chatId, '❌ No pude obtener el audio.'); return; }
      const audio = await bajarDeTelegram(fp);
      const fd = new FormData();
      fd.append('file', audio, { filename: 'voice.ogg' });   // (form-data saca el "audio/ogg" del nombre del archivo; lo cuida tests/cima-bici-handlers.test.js)
      fd.append('model', 'whisper-large-v3-turbo');
      fd.append('language', 'es');
      const tr = await axios.post('https://api.groq.com/openai/v1/audio/transcriptions', fd,
        { headers: { Authorization: `Bearer ${GROQ_KEY}`, ...fd.getHeaders() }, timeout: 30000 });
      text = tr.data?.text || '';
      if (!text) { await tgSend(chatId, '❌ No entendí el audio. Intentá escribir.'); return; }
      await tgSend(chatId, `🎤 Entendí: <i>"${text}"</i>`);
      const tl = text.toLowerCase();
      // ("stock" y "main_menu" se atienden antes de mirar el texto: no hace falta vaciarlo)
      if (/consultar|buscar|stock|ver stock/.test(tl)) { cb = 'stock'; }
      else if (/movimiento|registrar|entrada|salida/.test(tl)) { cb = 'movimiento'; text = ''; }
      else if (/men[uú]|inicio|volver/.test(tl)) { cb = 'main_menu'; }
      else if (/transferir|transferencia/.test(tl)) { cb = 'transf2'; text = ''; }
      else { cb = 'voice_search'; }
    } catch (e) { await tgSend(chatId, '❌ Error al transcribir: ' + e.message); return; }
  }

  const sesion = findSesion(userId);
  // Stryker disable next-line StringLiteral: equivalente: sin sesion, otro texto en lugar de '' no es ningun estado de los que se comparan: ningun flujo lo reconoce, igual que ''
  const estado = sesion?.estado || '';
  let datos = {};
  try { datos = sesion?.datos ? JSON.parse(sesion.datos) : {}; }
  catch (e) {
    // Si el JSON de la sesion se corrompe, el usuario pierde el estado de su flujo
    // (ej: a mitad de cargar un producto) y el bot responde raro. Dejar rastro.
    console.error(`[sesion] datos corruptos para ${userId}:`, e.message, '|', String(sesion.datos).slice(0, 120));   // (si el JSON fallo, la sesion existe y tiene datos)
  }

  // (lib/sesiones.js: el UNICO que escribe SESIONES; una operacion abierta no se pisa)
  const saveSession = (est, dat) => guardarSesion(userId, est, dat);
  const clearSession = () => saveSession('', {});
  // LA PUERTA (lib/operacion-puerta.js, ronda 7): con una operacion en curso se contesta "⏳ ya lo estoy haciendo"; con una ABIERTA (anotada sin terminar), lo que
  // toque primero la TERMINA (con su boton) y recien despues se atiende lo demas. Nunca se pisa ni se abandona.
  const g = puerta(userId, cb);
  if (!g.seguir) { await tgSend(chatId, g.texto, g.botones); return; }
  if (g.otra) await saveSession(estado, { ...datos, repetida: undefined, esOtra: true });
  if (g.aviso) await tgSend(chatId, g.aviso);
  if (g.cb !== undefined) { cb = g.cb; text = g.text; }

  // Lo que se le dice al admin (y al operador) despues de aprobar o rechazar: se manda FUERA de la fila del producto (lib/aprobacion-avisos.js arma los textos)
  const avisar = async ({ admin, operador }) => {
    await tgSend(chatId, admin.texto, admin.botones);
    if (operador) await tgSend(operador.chatId, operador.texto);
  };
  const avisarSinStock = p => tgSend(chatId,
    `❌ Sin stock: <b>${p.marca} ${p.modelo || ''}</b> (${p.numero_serie}) ya figura vendida o sin unidades. No registré ninguna venta.`,
    [[{ text: '🔍 Buscar otro', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
  const esAdmin = ['aprobador', 'administrador'].includes(rol);
  /** A los demas admins activos (el que lo hizo ya lo vio). */
  const avisarAdmins = async (texto, botones = [[{ text: '✅ Ver pendientes', callback_data: 'pendientes' }]]) => {
    for (const u of usuarios)
      if (['aprobador','administrador'].includes(u.rol) && String(u.telegram_id) !== userId && estaActivo(u)) await tgSend(u.telegram_id, texto, botones);
  };
  // LA OPERACION ANOTADA (lib/operacion.js, rondas 5 y 7): cada boton que escribe la toma ANTES del primer await (conOperacion) y la anota en la planilla antes
  // de escribir; si algo no se pudo confirmar queda ABIERTA con sus ids (reintentar): se retoma con ✅ Terminar o con lo primero que toque, y nunca escribe otra fila.
  const MENU = [[{ text: '🏠 Menú', callback_data: 'main_menu' }]];
  const avisarOp = (texto, botones = MENU) => tgSend(chatId, texto, botones);
  const EXPIRADA_VENTA = '⚠️ Esa confirmación ya no está abierta (ya se hizo, o se cerró). Antes de cargar la venta de nuevo, fijate en VENTAS que no esté.';
  const OTRA_VEZ = 'Quedó como operación sin terminar: tocá ✅ Terminar en un rato (si tocás otra cosa, la termino primero).';
  const SIN_DUPLICAR = '(ni pude leer la planilla). Quedó como operación sin terminar: con ✅ Terminar me fijo, por su id, si ya está (no se duplica).';
  const reintentar = async (op, texto, dudoso) => {   // (dudoso: pudo haber quedado escrito -R2: se les avisa a los admins-)
    await op.reintentar();
    await tgSend(chatId, texto, BOTONES_OP);
    if (dudoso) await avisarAdmins(`⚠️ ${user.nombre}: no pude confirmar con Google si quedó ${op.que}. Quedó anotada como operación sin terminar: la completo apenas Google conteste (no la carguen de nuevo).`, MENU);
  };
  const movNoConfirmado = r => (r === 'no'
    ? `❌ No pude anotar el movimiento en la planilla (Google no contestó): no se envió para aprobación. ${OTRA_VEZ}`
    : `⚠️ No pude confirmar con Google si el movimiento quedó anotado ${SIN_DUPLICAR}`);
  const yaEstaba = id => `✅ El movimiento <b>${id}</b> ya estaba anotado en la planilla (no lo dupliqué).`;
  // La venta abierta sigue en pie: se puede confirmar con su propio boton
  const avisarOtraVenta = (serieBoton, descAbierta) => tgSend(chatId,
    `⚠️ Ese botón es de una venta anterior (<b>${serieBoton}</b>). La venta abierta ahora es la de <b>${descAbierta || 'otro producto'}</b>: confirmala con su propio botón.`);

  // La venta paso a paso (lib/venta-pasos.js: baja el stock en la fila del producto con la operacion anotada, anota sus renglones una vez y dice lo que paso)
  const { venderEnFila, cerrarVenta } = pasosDeVenta({ chatId, user, esAdmin, tgSend, avisarAdmins, avisarSinStock });

  // La pantalla de Confirmar de "Registrar venta" dice SIEMPRE que va a pasar con el stock ("Bajo N de <producto> (serie)" o "No bajo el stock") y eso queda en la sesion:
  // el Confirmar hace eso y nada mas. Una cantidad que no se entiende (0, mas de las que hay, varias bicis) no llega a la pantalla: se pide de nuevo.
  const confirmarVenta = async (venta, p, cantidad) => {
    if (cantidad < 1 || (p && (cantidad > Number(p.stock_actual) || (cantidad > 1 && esUnidadUnica(p))))) {
      await tgSend(chatId,
        `❓ <b>No entendí la cantidad</b> de «${venta.descripcion}»${p ? ` (de ${nombreCorto(p)} hay ${Number(p.stock_actual)}${esUnidadUnica(p) ? ' y una bici es una sola unidad' : ''})` : ''}.\nEscribí los datos de nuevo con la cantidad al principio (ej: <code>2 Bell Casco Sport</code>) o sin número si es una sola.`,
        [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
      return;
    }
    await saveSession('VR_CONF', { ...venta, serie: p ? p.numero_serie : '', cantidad });
    await tgSend(chatId,
      `💰 <b>Confirmar venta:</b>\n\n` +
      `👤 ${venta.nombre}\n📦 ${venta.descripcion}\n💵 $${conComa(venta.precio)} — ${venta.forma_pago}\n\n` +
      (p ? `📦 Bajo ${cantidad} de ${nombreCorto(p)} (${p.numero_serie}) del stock.` : '⚠️ No bajo el stock: no encontré UN solo producto a la venta que coincida con esa descripción (si hace falta, bajalo desde la ficha: ⚡ Venta rápida).'),
      [[{ text: '✅ Confirmar', callback_data: 'vr_ok' }, { text: '✏️ Editar', callback_data: 'vr_edit' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
  };

  // El traslado de un producto (los dos caminos): en la fila del producto y esperando a Google. Si no salio, lo dice (el traslado NO se hizo); si salio pero no se pudo anotar en
  // HISTORIAL, tambien. Con la operacion (op) tomada: lo que no escribio nada la cierra sin mas ('nada'); lo dudoso y el renglon que falta la dejan abierta.
  const hacerTraslado = async (op, serie, origen, destino, nombre, botones) => {
    const r = await enFila(serie, () => { const otro = tomadoPor(serie); return otro ? { tomado: otro.id_movimiento } : trasladar(serie, origen, destino, userId, user.nombre, op); });
    if (r === 'sin-producto') op.nada('', {}); else if (['sin-leer', 'no'].includes(r) || r.tomado || r.rota) op.nada(); else if (r !== 'ok') await op.reintentar();
    if (r.tomado) { const a = productoTomado(nombre, serie, r.tomado, esAdmin, 'se traslada'); await tgSend(chatId, a.texto, a.botones); return; }
    if (r.rota) { await tgSend(chatId, `⚠️ No pude trasladar <b>${nombre}</b> porque ${r.rota}: un admin tiene que arreglarla en la planilla. No toqué nada.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    if (r === 'sin-leer') { await tgSend(chatId, `⚠️ No pude leer STOCK en la planilla (Google no contestó): no trasladé <b>${nombre}</b>. Probá de nuevo en un rato.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    if (r === 'sin-producto') { await tgSend(chatId, '❌ No encontré ese producto en STOCK (sin número de serie o ya no está). No se transfirió nada.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    if (r === 'no') { await tgSend(chatId, `❌ No pude escribir el traslado de <b>${nombre}</b> (Google no contestó): sigue en <b>${origen}</b>. Probá de nuevo.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    if (r === 'dudoso') { await tgSend(chatId, `⚠️ No pude confirmar con Google si <b>${nombre}</b> quedó en <b>${destino}</b> (ni pude leer la planilla). ${OTRA_VEZ}`, BOTONES_OP); return; }
    setTimeout(() => rebuildVistaBicis(), 2000);
    await tgSend(chatId, `✅ <b>${nombre}</b> transferido a <b>${destino}</b>.${r === 'sin-historial' ? `\n⚠️ No pude anotar el renglón del traslado en HISTORIAL. ${OTRA_VEZ}` : ''}`, r === 'sin-historial' ? BOTONES_OP : botones);
  };

  // Un monto que puede ser centavos O cuotas ("280000, 12, cuotas sin interes") NO se adivina (lib/importes.js): se le pregunta con los dos importes. El texto queda en la sesion
  // (montoDuda: { id, texto }) y cada boton lleva el id de SU pregunta; el que toque vuelve a leer el mismo texto con la lectura elegida. Si en cambio escribe todo de nuevo,
  // se toma lo nuevo.
  const preguntarMonto = async (duda) => {
    const sinPeso = x => conComa(limpiarPrecio(x));
    const id = Date.now().toString(36);
    await saveSession(estado, { ...datos, montoDuda: { id, texto: text } });
    await tgSend(chatId,
      `❓ <b>No estoy seguro del monto</b>\n\nEscribiste: <code>${text}</code>\n\n` +
      `1️⃣ $${sinPeso(duda.junto)} — el ${duda.resto} son los centavos\n` +
      `2️⃣ $${sinPeso(duda.suelto)} — el ${duda.resto} es otro dato (cuotas, forma de pago)\n\n` +
      `Tocá el que es. Si no, escribí los datos de nuevo.`,
      [[{ text: `1️⃣ $${sinPeso(duda.junto)}`, callback_data: `monto_junto_${id}` }], [{ text: `2️⃣ $${sinPeso(duda.suelto)} (el ${duda.resto} es otro dato)`, callback_data: `monto_suelto_${id}` }], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
  };
  // La respuesta a esa pregunta: se vuelve a leer el mismo texto, ahora con la lectura que el eligio. Un boton sin pregunta abierta, o de OTRA pregunta, avisa (no se queda callado).
  let lecturaMonto;
  const respuestaMonto = /^monto_(junto|suelto)_(.*)$/.exec(cb);
  if (respuestaMonto) {
    const abierta = (estado === 'VENTA_DATA' || estado === 'VR_DATA') && datos.montoDuda && datos.montoDuda.id === respuestaMonto[2];
    if (!abierta) { await tgSend(chatId, 'Esa pregunta ya no está: escribí los datos de nuevo.'); return; }
    text = datos.montoDuda.texto; lecturaMonto = respuestaMonto[1] === 'junto' ? 'junto' : 'separado';
    // Stryker disable next-line StringLiteral: equivalente: ningun paso de la venta mira "cb" mientras atiende ese texto (solo la busqueda libre del final y las facturas de proveedor, que no son estas sesiones): con otro texto en lugar de '' pasa lo mismo
    cb = '';
  }

  // ── /refresh ───────────────────────────────────────────────────────────────
  if (text === '/refresh' && ['administrador','aprobador'].includes(rol)) {
    await tgSend(chatId, '🔄 Actualizando datos...');
    await refreshCache();
    await tgSend(chatId, `✅ Listo. Stock: ${cache.stock.filter(s=>s.numero_serie||s.marca).length} productos`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
    return;
  }

  if (text === '/start' || cb === 'main_menu') {
    await clearSession();
    await tgSend(chatId, `Hola <b>${user.nombre}</b> (${rol}) 👋\n¿Qué querés hacer?`, mainMenu(rol));
    return;
  }

  // ── Búsqueda directa por voz ──────────────────────────────────────────────
  if (cb === 'voice_search' && text) {
    const res = buscar(text);
    await clearSession();
    if (!res.length) {
      await tgSend(chatId, `No encontré "${text}" en el stock.`, [[{ text: '🔍 Buscar de nuevo', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
    } else if (res.length === 1) {
      await showProdDetail(res[0]);
    } else {
      await showProdList(res, text);
    }
    return;
  }

  // ── Consultar Stock ────────────────────────────────────────────────────────
  if (cb === 'stock') {
    await saveSession('WAIT_SEARCH', {});
    await tgSend(chatId, '🔍 <b>Consultar Stock</b>\nEscribí el nombre del producto:', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'WAIT_SEARCH' && text) {
    const res = buscar(text); await clearSession();
    if (!res.length) {
      await tgSend(chatId, `No encontré "${text}" en el stock.`, [[{ text: '🔍 Buscar de nuevo', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
    } else if (res.length === 1) {
      await showProdDetail(res[0]);
    } else {
      await showProdList(res, text);
    }
    return;
  }

  // ── Registrar Movimiento ───────────────────────────────────────────────────
  if (cb === 'movimiento') {
    if (!['operador','aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    await saveSession('MOV_INICIO', {});
    await tgSend(chatId, '📋 ¿Es producto nuevo o ya existe en stock?',
      [[{ text: '🆕 Producto nuevo', callback_data: 'mov_nuevo' }, { text: '📦 Ya existe', callback_data: 'mov_exist' }],
       [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }

  // Flujo NUEVO producto
  if (cb === 'mov_nuevo' && estado === 'MOV_INICIO') {
    await saveSession('MOV_NUEVO', {});
    await tgSend(chatId,
      '📦 <b>Nuevo producto + entrada de stock</b>\nMandame todo en un mensaje:\n\n' +
      '<code>tipo, marca, modelo, precio, stock_minimo, rodado, talle, color, numero_serie, cantidad, referencia, codigo_proveedor</code>\n\n' +
      '• <b>precio</b>: dejalo en 0 si ponés código de proveedor (se calcula solo)\n• <b>numero_serie</b>: vacío = auto (B01, A01...)\n• <b>codigo_proveedor</b>: opcional, ej: <code>BIN7.0-29C</code>\n\n' +
      '<i>Ejemplo con precio auto:</i>\n<code>bicicleta, Raleigh, 7.0, 0, 1, 29, 17, Negro, B005, 1, Compra Dal Santo, BIN7.0-29C</code>\n\n' +
      '<i>Ejemplo sin código proveedor:</i>\n<code>bicicleta, Giant, Talon 29, 280000, 1, 29, M, Rojo, , 1, Compra ABC</code>',
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'MOV_NUEVO' && text) {
    const p = text.split(',').map(x => x.trim());
    if (p.length < 11) { await tgSend(chatId, 'Faltan datos. Necesito al menos 11 campos separados por coma.'); return; }
    const [tipo, marca, modelo, precioRaw, stMin, rodado, talle, color, serieInput, cantidad, ref, codProv] = p;
    const referencia = ref || 'Sin referencia';
    const codigoProv = codProv || '';
    const preciosAuto = codigoProv ? calcularPrecios(codigoProv) : null;
    // Un precio que no es numero ("trescientos") antes quedaba como "NaN" en la planilla; ahora se pide de nuevo (abajo, despues de la cantidad)
    // El precio se redondea a 5000 (decision del 09/04, commit 2bef92a), pero uno POSITIVO nunca termina en $0 sin avisar: si el redondeo da 0, queda tal cual se escribio
    const precioEscrito = precioRaw ? Number(precioRaw.replace(/\./g,'')) : 0;   // (el texto ya vino partido por las comas: un precio nunca trae una)
    const precioNum = round5000(precioEscrito) === 0 ? precioEscrito : round5000(precioEscrito);   // (un precio NEGATIVO se rechaza mas abajo, antes de usarse)
    const precioManual = String(precioNum);
    const precio = preciosAuto ? String(preciosAuto.precio_max) : precioManual;
    const precioMin = preciosAuto ? String(preciosAuto.precio_min) : precioManual;
    const precioCosto = preciosAuto ? String(preciosAuto.costo) : '0';
    const cant = parseInt(cantidad);
    if (isNaN(cant) || cant <= 0) { await tgSend(chatId, 'La cantidad debe ser un número mayor a 0.'); return; }
    // Bicis y cuadros: una unidad por fila, cada una con su serie (no "3 bicis" en una sola fila)
    if (esUnidadUnica({ tipo }) && cant > 1) { await tgSend(chatId, '❌ Las bicis y los cuadros se cargan de a UNA, cada una con su número de serie (o vacío para que se arme solo). Poné cantidad 1 y repetí por cada unidad.'); return; }
    // (se vuelve a pedir lo que no es un numero y todo precio NEGATIVO, aunque un codigo de proveedor lo fuera a pisar)
    if (precioRaw && (precioEscrito < 0 || (!preciosAuto && !Number.isFinite(precioNum)))) { await tgSend(chatId, '❌ El precio no es válido. Usá solo números (ej: 280000). Reintentá.'); return; }
    const id = serieInput || await serieAutomatica(tipo);
    await saveSession('MOV_NUEVO_CONF', { id, auto: !serieInput, tipo, marca, modelo, precio, precioMin, precioCosto, codigoProv, stMin: stMin||'1', rodado: rodado||'', talle: talle||'', color: color||'', cantidad: cant, referencia });
    const match = cache.stock.find(s =>
      // Stryker disable next-line StringLiteral: equivalente: el id nunca es vacio (o lo escribio, o es una serie automatica), asi que otro texto en lugar de '' no calza con ninguna fila sin serie, igual que ''
      (s.numero_serie||'').toLowerCase() === id.toLowerCase() &&
      (s.marca||'').toLowerCase() === marca.toLowerCase() &&
      (s.modelo||'').toLowerCase() === modelo.toLowerCase() &&
      (s.talle||'').toLowerCase() === (talle||'').toLowerCase() &&
      (s.color||'').toLowerCase() === (color||'').toLowerCase()
    );
    // Stryker disable next-line StringLiteral: equivalente: el id nunca es vacio (o lo escribio, o es una serie automatica), asi que otro texto en lugar de '' no calza con ninguna fila sin serie, igual que ''
    const serieExisteOtro = !match && cache.stock.find(s => (s.numero_serie||'').toLowerCase() === id.toLowerCase());
    if (serieExisteOtro) {
      await tgSend(chatId,
        `❌ El número de serie <code>${id}</code> ya existe pero corresponde a otro producto (${serieExisteOtro.marca} ${serieExisteOtro.modelo}). Verificá el número.`,
        [[{ text: '🔄 Intentar de nuevo', callback_data: 'mov_nuevo' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
      await clearSession();
    } else if (match) {
      const stk = Number(match.stock_actual) || 0;
      await tgSend(chatId,
        `⚠️ <b>Ya existe este producto en stock:</b>\n\nSerie: <code>${match.numero_serie}</code>\n${match.marca} ${match.modelo}${talle ? ' — Talle '+talle : ''}${color ? ' — '+color : ''}\nStock actual: <b>${stk}</b> uds\n\n¿Qué querés hacer?`,
        [...(esUnidadUnica(match) ? [] : [[{ text: `🔄 Sumar ${cant} ud${cant>1?'s':''} al stock de ${match.numero_serie}`, callback_data: `movsum_${match.numero_serie}` }]]),   // (una bici es una unidad: no se le suman)
         // boton propio: con 'movnew_ok' se creaba el producto con la MISMA serie repetida
         [{ text: '➕ Crear con serie nueva (auto)', callback_data: 'movnew_auto' }],
         [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    } else {
      const precioInfo = preciosAuto ?
        // Stryker disable next-line ObjectLiteral: equivalente: el costo y los dos precios de calcularPrecios son siempre enteros (Math.round / round5000): sin maximumFractionDigits se ven igual
        `Costo: $${Number(precioCosto).toLocaleString('es-AR', { maximumFractionDigits: 0 })} | Máx: $${Number(precio).toLocaleString('es-AR', { maximumFractionDigits: 0 })} | Mín: $${Number(precioMin).toLocaleString('es-AR', { maximumFractionDigits: 0 })}\n<i>📋 ${preciosAuto.proveedor} — ${preciosAuto.detalle}</i>`
        : `Precio: $${precio}`;
      await tgSend(chatId,
        `📦 <b>Confirmar nuevo producto:</b>\nSerie: <b>${id}</b>${serieInput ? '' : ' (auto)'}\nTipo: ${tipo} | ${marca} ${modelo}${rodado ? ' R'+rodado : ''}${talle ? ' T'+talle : ''}${color ? ' '+color : ''}\n${precioInfo} | Stock mín: ${stMin||'1'}\n\n📥 Entrada: ${cant} unidades\nRef: ${referencia}`,
        [[{ text: '✅ Confirmar', callback_data: 'movnew_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    }
    return;
  }
  if (cb.startsWith('movsum_')) {   // (sin mirar el estado: un toque viejo recibe respuesta -R5-)
    // (LA OPERACION: su id y su fecha se arman antes de mandar; se ESPERA y nunca se duplica -lib/alta-unica.js, solo por su id-)
    await conOperacion(userId, 'MOV_NUEVO_CONF', avisarOp, async (op) => {
      const d = op.datos;
      const serieExist = cb.slice(7);
      const movId = op.id('movId'); const t = op.id('ts');
      const x = await altaUnica('MOVIMIENTOS_PENDIENTES', { id_movimiento: movId, tipo: 'entrada', estado: 'pendiente', id_producto: serieExist, numero_serie: serieExist, cantidad: String(d.cantidad), descripcion_movimiento: `entrada ${d.cantidad}u ${serieExist}`, referencia_doc: d.referencia, hash_duplicado: `${serieExist}-entrada-${d.cantidad}-${d.referencia}`, telegram_id_operador: userId, nombre_operador: user.nombre, telegram_id_aprobador: '', nombre_aprobador: '', fecha_creacion: t, fecha_aprobacion: '', motivo_rechazo: '', notas_aprobador: '' }, esEsteMovimiento(movId), op.reintento);
      if (x.r === 'no' || x.r === 'dudoso') { await reintentar(op, movNoConfirmado(x.r), x.r === 'dudoso'); return; }
      await tgSend(chatId, x.r === 'ya-estaba' ? yaEstaba(movId) : `✅ Entrada de <b>${d.cantidad}</b> ud${d.cantidad>1?'s':''} para <b>${serieExist}</b> enviada para aprobación (el stock se suma cuando un admin la apruebe).\nMovimiento <b>${movId}</b>.`, MENU);
      await avisarAdmins(`⚠️ Entrada de stock de ${user.nombre}:\nProducto: ${serieExist} ${d.marca} ${d.modelo}\nCantidad: ${d.cantidad}\nRef: ${d.referencia}`);
    }, { cb, ids: { movId: nuevoIdMovimiento } });
    return;
  }
  if (cb === 'movnew_ok' || cb === 'movnew_auto') {
    // LA OPERACION (ronda 5): un doble toque no crea dos productos. Su serie, su id y su fecha se arman antes de mandar; el reintento vuelve con los MISMOS y mira primero
    // si ya estan (el producto por su serie y su fecha de ingreso; el movimiento por su id): no duplica ni el producto ni el movimiento.
    await conOperacion(userId, 'MOV_NUEVO_CONF', avisarOp, async (op) => {
      const d = op.datos;
      const serie = op.id('serie'); const t = op.id('ts'); const movId = op.id('movId');
      const esNuestro = esEsteProducto(serie, t);
      if (cache.stock.some(s => mismaSerie(s.numero_serie, serie) && !(op.reintento && esNuestro(s)))) {
        op.nada();   // (no se escribio nada: "serie nueva" arma otra operacion, con otra serie)
        await tgSend(chatId, `❌ El número de serie <code>${serie}</code> ya existe en STOCK. Cada unidad va con su propia serie.`,
          [[{ text: '➕ Crear con serie nueva (auto)', callback_data: 'movnew_auto' }], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
        return;
      }
      const refProd = d.codigoProv ? cache.stock.find(s => s.codigo_proveedor && s.codigo_proveedor.toLowerCase() === d.codigoProv.toLowerCase() && (s.ficha_tecnica || s.foto_url)) : null;
      // (se ESPERAN las dos: sin el producto no hay movimiento; si el movimiento no quedo -comprobado-, la fila del producto (stock 0) se saca; si no se sabe, queda)
      const st = await altaUnica('STOCK', { tipo: d.tipo, marca: d.marca, modelo: d.modelo, numero_serie: serie, ubicacion: 'local', stock_actual: '0', stock_minimo: d.stMin, estado_unidad: 'disponible', precio_costo: d.precioCosto, precio_max: d.precio, precio_min: d.precioMin, rodado: d.rodado, talle: d.talle||'', fecha_ingreso: t, ultima_actualizacion: t, ficha_tecnica: refProd?.ficha_tecnica||'', foto_url: refProd?.foto_url||'', color: d.color||'', codigo_proveedor: d.codigoProv||'' }, esNuestro, op.reintento);
      if (st.r === 'no') { await reintentar(op, `❌ No pude dar de alta el producto <b>${serie}</b> en STOCK (Google no contestó): no se creó nada. ${OTRA_VEZ}`); return; }
      if (st.r === 'dudoso') { await reintentar(op, `⚠️ No pude confirmar con Google si el producto <b>${serie}</b> quedó en STOCK ${SIN_DUPLICAR}`, true); return; }
      const m = await altaUnica('MOVIMIENTOS_PENDIENTES', { id_movimiento: movId, tipo: 'entrada', estado: 'pendiente', id_producto: serie, numero_serie: serie, cantidad: d.cantidad, descripcion_movimiento: `entrada ${d.cantidad}u ${serie}`, referencia_doc: d.referencia, hash_duplicado: `${serie}-entrada-${d.cantidad}-${d.referencia}`, telegram_id_operador: userId, nombre_operador: user.nombre, telegram_id_aprobador: '', nombre_aprobador: '', fecha_creacion: t, fecha_aprobacion: '', motivo_rechazo: '', notas_aprobador: '' }, esEsteMovimiento(movId), op.reintento);
      if (m.r === 'no') {
        const sacada = await vaciarFila('STOCK', 'numero_serie', serie);
        await reintentar(op, `❌ No pude anotar el movimiento del producto nuevo <b>${serie}</b> (Google no contestó): no se envió para aprobación${sacada ? ' y saqué su fila de STOCK' : '. ⚠️ Su fila quedó en STOCK con stock 0 (si no la terminás, sacala a mano)'}. ${OTRA_VEZ}`);
        return;
      }
      if (m.r === 'dudoso') { await reintentar(op, `⚠️ No pude confirmar con Google si el movimiento del producto nuevo <b>${serie}</b> quedó anotado ${SIN_DUPLICAR}`, true); return; }   // (la fila del producto queda: el movimiento pudo quedar)
      await tgSend(chatId, `✅ Producto <b>${serie}</b> creado y movimiento <b>${movId}</b> enviado para aprobación.`, MENU);
      setTimeout(() => sortStock(), 2000);
      await avisarAdmins(`⚠️ Nuevo producto + entrada de ${user.nombre}:\nProducto: ${serie} ${d.marca} ${d.modelo}${d.talle?' T'+d.talle:''}${d.color?' '+d.color:''}\nCantidad: ${d.cantidad}\nRef: ${d.referencia}`);
      // La serie automatica se calcula recien al confirmar (si otro dio de alta algo mientras tanto, no se repite); el reintento conserva la suya
    }, { cb, ids: { serie: d => (cb === 'movnew_auto' || d.auto ? serieAutomatica(d.tipo) : d.id), movId: nuevoIdMovimiento } });
    return;
  }

  // Flujo producto EXISTENTE
  if (cb === 'mov_exist' && estado === 'MOV_INICIO') {
    await saveSession('MOV_TIPO', {});
    await tgSend(chatId, '📋 Tipo de movimiento:',
      [[{ text: '📥 Entrada', callback_data: 'mov_e' }, { text: '📤 Salida', callback_data: 'mov_s' }],
       [{ text: '🔄 Transferencia', callback_data: 'mov_transf' }],
       [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'mov_transf' && estado === 'MOV_TIPO') {
    await saveSession('MOV_TRANSF_PROD', {});
    await tgSend(chatId, '🔄 <b>Transferencia</b>\nBuscá el producto por marca, modelo o número de serie:', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'MOV_TRANSF_PROD' && text) {
    const res = buscar(text);
    if (!res.length) { await tgSend(chatId, `❌ No encontré "${text}". Intentá con otro nombre.`); return; }
    if (res.length === 1) {
      const p = res[0];
      await saveSession('MOV_TRANSF_DEST', { id_producto: p.id_producto, numero_serie: p.numero_serie, marca: p.marca, modelo: p.modelo, ubic_actual: p.ubicacion || 'sin ubicación' });
      await tgSend(chatId, `Producto: <b>${p.marca} ${p.modelo}</b>\nUbicación actual: ${p.ubicacion || 'sin ubicación'}\n\n¿A dónde lo transferís?`,
        [[{ text: '🏪 Local', callback_data: 'transf_local' }, { text: '🏭 Galpón', callback_data: 'transf_galpon' }],
         [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    } else {
      await saveSession('MOV_TRANSF_PICK', {});
      const kb = res.map(p => ([{ text: `${p.marca} ${p.modelo}${isEmpty(p.rodado) ? '' : ' R'+p.rodado} (${p.numero_serie})`, callback_data: `mt_pick_${p.numero_serie}` }]));
      kb.push([{ text: '❌ Cancelar', callback_data: 'main_menu' }]);
      await tgSend(chatId, `🔍 ${res.length} coincidencias. ¿Cuál es?`, kb);
    }
    return;
  }
  if (cb.startsWith('mt_pick_') && estado === 'MOV_TRANSF_PICK') {
    const p = cache.stock.find(p => p.numero_serie === cb.slice(8));
    if (!p) { await tgSend(chatId, '❌ No encontrado.'); return; }
    await saveSession('MOV_TRANSF_DEST', { id_producto: p.id_producto, numero_serie: p.numero_serie, marca: p.marca, modelo: p.modelo, ubic_actual: p.ubicacion || 'sin ubicación' });
    await tgSend(chatId, `Producto: <b>${p.marca} ${p.modelo}</b>\nUbicación actual: ${p.ubicacion || 'sin ubicación'}\n\n¿A dónde lo transferís?`,
      [[{ text: '🏪 Local', callback_data: 'transf_local' }, { text: '🏭 Galpón', callback_data: 'transf_galpon' }],
       [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if ((cb === 'transf_local' || cb === 'transf_galpon') && estado === 'MOV_TRANSF_DEST') {
    const destino = cb === 'transf_local' ? 'local' : 'galpon';
    await saveSession('MOV_TRANSF_CONF', { ...datos, destino });
    await tgSend(chatId, `🔄 <b>Confirmar transferencia:</b>\nProducto: ${datos.numero_serie} - ${datos.marca} ${datos.modelo}\nDe: ${datos.ubic_actual} → A: ${destino}`,
      [[{ text: '✅ Confirmar', callback_data: 'transf_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'transf_ok') {
    // Solo por numero_serie: STOCK no tiene id_producto (con esa clave se transferia el primer producto de la lista)
    await conOperacion(userId, 'MOV_TRANSF_CONF', avisarOp, (op) => hacerTraslado(op, op.datos.numero_serie, op.datos.ubic_actual, op.datos.destino, `${op.datos.marca} ${op.datos.modelo}`, MENU), { cb, ids: { trf: () => `TRF-${Date.now()}` } });
    return;
  }
  if ((cb === 'mov_e' || cb === 'mov_s') && estado === 'MOV_TIPO') {
    await saveSession('MOV_PROD', { tipo: cb === 'mov_e' ? 'entrada' : 'salida' });
    await tgSend(chatId, '🔍 Buscá el producto por marca, modelo o número de serie:', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'MOV_PROD' && text) {
    const res = buscar(text, { conAgotados: datos.tipo === 'entrada' });
    if (!res.length) { await tgSend(chatId, `❌ No encontré "${text}". Intentá con otro nombre.`); return; }
    if (res.length === 1) {
      const p = res[0];
      await saveSession('MOV_CANT', { ...datos, id_producto: p.numero_serie, numero_serie: p.numero_serie, marca: p.marca, modelo: p.modelo });
      await tgSend(chatId, `Producto: <b>${p.marca} ${p.modelo}</b>\n¿Cuántas unidades?`, [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    } else {
      await saveSession('MOV_PROD_PICK', { tipo: datos.tipo });
      const kb = res.map(p => ([{ text: `${p.marca} ${p.modelo}${isEmpty(p.rodado) ? '' : ' R'+p.rodado} (${p.numero_serie})`, callback_data: `mp_pick_${p.numero_serie}` }]));
      kb.push([{ text: '❌ Cancelar', callback_data: 'main_menu' }]);
      await tgSend(chatId, `🔍 ${res.length} coincidencias. ¿Cuál es?`, kb);
    }
    return;
  }
  if (cb.startsWith('mp_pick_') && estado === 'MOV_PROD_PICK') {
    const p = cache.stock.find(p => p.numero_serie === cb.slice(8));
    if (!p) { await tgSend(chatId, '❌ No encontrado.'); return; }
    await saveSession('MOV_CANT', { ...datos, id_producto: p.numero_serie, numero_serie: p.numero_serie, marca: p.marca, modelo: p.modelo });
    await tgSend(chatId, `Producto: <b>${p.marca} ${p.modelo}</b>\n¿Cuántas unidades?`, [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'MOV_CANT' && text) {
    const cant = parseInt(text);
    if (isNaN(cant) || cant <= 0) { await tgSend(chatId, 'Ingresá un número válido:'); return; }
    // Una bici (o cuadro) ya existente es UNA unidad con su serie: no se le suman unidades (la entrada de otra va como producto nuevo, con su propia serie)
    const existente = cache.stock.find(s => mismaSerie(s.numero_serie, datos.numero_serie));
    if (datos.tipo === 'entrada' && existente && esUnidadUnica(existente) && (Number(existente.stock_actual) || 0) + cant > 1) {
      await tgSend(chatId, `❌ <b>${[existente.marca, existente.modelo].filter(Boolean).join(' ')}</b> (${existente.numero_serie}) es una bici (o cuadro) con su propio número de serie: no se le suman unidades. Para una nueva, cargala como producto nuevo, con su serie.`, [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
      return;
    }
    await saveSession('MOV_REF', { ...datos, cantidad: cant });
    await tgSend(chatId, 'Referencia/documento:', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'MOV_REF' && text) {
    const d = { ...datos, referencia: text };
    await saveSession('MOV_CONF', d);
    await tgSend(chatId, `📋 <b>Confirmar:</b>\nTipo: ${d.tipo}\nProducto: ${d.id_producto} - ${d.marca} ${d.modelo}\nCantidad: ${d.cantidad}\nRef: ${d.referencia}`,
      [[{ text: '✅ Confirmar', callback_data: 'mov_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'mov_ok') {
    // (LA OPERACION: su id y su fecha se arman antes de mandar; se ESPERA y nunca se duplica -lib/alta-unica.js, solo por su id-)
    await conOperacion(userId, 'MOV_CONF', avisarOp, async (op) => {
      const d = op.datos;
      const movId = op.id('movId'); const t = op.id('ts');
      const x = await altaUnica('MOVIMIENTOS_PENDIENTES', { id_movimiento: movId, tipo: d.tipo, estado: 'pendiente', id_producto: d.id_producto||'', numero_serie: d.numero_serie||'', cantidad: d.cantidad, descripcion_movimiento: `${d.tipo} ${d.cantidad}u ${d.numero_serie||d.id_producto}`, referencia_doc: d.referencia, hash_duplicado: `${d.numero_serie||d.id_producto}-${d.tipo}-${d.cantidad}-${d.referencia}`, telegram_id_operador: userId, nombre_operador: user.nombre, telegram_id_aprobador: '', nombre_aprobador: '', fecha_creacion: t, fecha_aprobacion: '', motivo_rechazo: '', notas_aprobador: '' }, esEsteMovimiento(movId), op.reintento);
      if (x.r === 'no' || x.r === 'dudoso') { await reintentar(op, movNoConfirmado(x.r), x.r === 'dudoso'); return; }
      await tgSend(chatId, x.r === 'ya-estaba' ? yaEstaba(movId) : `✅ Movimiento <b>${movId}</b> enviado para aprobación.`, MENU);
      await avisarAdmins(`⚠️ Nuevo movimiento de ${user.nombre}:\n${d.tipo} ${d.cantidad}x ${d.id_producto}\nRef: ${d.referencia}`);
    }, { cb, ids: { movId: nuevoIdMovimiento } });
    return;
  }

  // ── Pendientes ─────────────────────────────────────────────────────────────
  if (cb === 'pendientes') {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    if (!movPend.length && !factPend.length) { await tgSend(chatId, '✅ No hay pendientes.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); await clearSession(); return; }
    for (const mov of movPend.slice(0, 5)) {
      const aMedias = estadoDe(mov) === 'aprobando';   // (quedo a medio aprobar: se revisa, no se aprueba ni se rechaza de cero)
      await tgSend(chatId, `${aMedias ? '⏳ <b>Movimiento a medio aprobar</b>' : '📋 <b>Movimiento pendiente</b>'}\n\nID: ${mov.id_movimiento}\nTipo: ${mov.tipo}\nProducto: ${mov.id_producto}\nCantidad: ${mov.cantidad}\nRef: ${mov.referencia_doc}\nOperador: ${mov.nombre_operador}`,
        aMedias ? revisar(mov.id_movimiento).slice(0, 1) : [[{ text: '✅ Aprobar', callback_data: `apr_${mov.id_movimiento}` }, { text: '❌ Rechazar', callback_data: `rej_${mov.id_movimiento}` }]]);
    }
    for (const f of factPend.slice(0, 5))
      await tgSend(chatId, `🧾 <b>Factura pendiente</b>\n\nCliente: ${f.nombre}\nDomicilio: ${f.domicilio}\nDNI/CUIT: ${f.dni_cuit}\nTipo: ${f.tipo}\nDescripción: ${f.descripcion_producto}\nPrecio: $${conComa(f.precio_venta)}\nFecha: ${(f.fecha||'').substring(0,10)}`,
        [[{ text: '✅ Datos OK', callback_data: `factok_${f.id_factura}` }]]);
    const extra = Math.max(0, movPend.length - 5) + Math.max(0, factPend.length - 5);
    if (extra > 0) await tgSend(chatId, `... y ${extra} más en la planilla.`);
    return;
  }

  // ── Aprobar movimiento ─────────────────────────────────────────────────────
  // lib/aprobacion.js, en la fila del producto y en DOS FASES guardadas en la planilla ("aprobando" con el stock de antes, el STOCK, "aprobado" + HISTORIAL); relee la
  // planilla antes de decidir y retoma con la regla lo que quedo a medio aprobar (el boton "🔄 Revisar de nuevo" es este mismo). Los avisos van DESPUES, fuera de la fila.
  if (cb.startsWith('apr_')) {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    const mov0 = cache.movimientos.find(m => m.id_movimiento === cb.slice(4));
    if (!mov0) { await tgSend(chatId, 'Movimiento no encontrado.'); await clearSession(); return; }
    const r = await aprobarMovimiento(mov0, { id: userId, nombre: user.nombre });
    if (r.r === 'aprobado' || r.r === 'sin-cerrar') { setTimeout(() => rebuildVistaBicis(), 2000); await clearSession(); }
    await avisar(avisoDeAprobacion(r, user));
    return;
  }

  // ── Revisar una venta a verificar (ronda 5: lib/venta-operacion.js resolverVenta) ─────────────────────────
  // Sin sesion (como Aprobar): lo que decide es la venta retenida y la marca de su hora en STOCK, en la fila del producto; repetirlo no baja dos veces. (ronda 11, (B):
  // lo que vio queda anotado y, si su operacion seguia abierta, se termina ahora -la de alguien que ya no esta en USUARIOS, contandoselo a este admin-)
  const retomarAca = uid => processUpdate(retomarDe(uid, findUser(uid) ? uid : chatId));
  // (ronda 12, DECISION DE RAIZ del director: sin prueba, "vver_" PREGUNTA con el stock de ahora y el admin decide con "vdec_"; lib/venta-operacion.js)
  if (cb.startsWith('vver_') || cb.startsWith('vdec_')) {
    if (!esAdmin) { await tgSend(chatId, 'Sin permiso.'); return; }
    const { serie, res } = await atenderRevision(cb, user.nombre), x = ventaResuelta(res, serie);
    if (x.texto.startsWith('✅')) setTimeout(() => rebuildVistaBicis(), 2000);
    await tgSend(chatId, x.texto, x.botones);
    if (res.cerrar) await retomarAca(res.cerrar);
    return;
  }
  // (ronda 12, punto 4: "🔒 Cerrar" la operacion de alguien que ya no esta -lib/arranque.js-; lib/operacion-ajena.js decide que mostrar o si se termina)
  if (cb.startsWith('opcer')) {
    if (!esAdmin) { await tgSend(chatId, 'Sin permiso.'); return; }
    const x = await atenderCerrar(cb, user.nombre);
    await tgSend(chatId, x.texto, x.botones);
    if (x.retomar) await retomarAca(x.retomar);
    return;
  }
  if (cb.startsWith('opdec_')) { await decidirAmbigua(cb, { esAdmin, chatId, tgSend, retomar: retomarAca }); return; }   // (dos candidatos: lib/operacion-ambigua.js)
  // ── Rechazar movimiento ────────────────────────────────────────────────────
  // Igual de delicado que aprobar (lib/aprobacion.js): en la MISMA fila del producto, relee la planilla y ESPERA sus escrituras. Si el movimiento no quedo "rechazado" se le
  // dice al admin y el operador no se entera; uno a medio aprobar no se rechaza (se revisa), salvo que este TRABADO (ronda 4: su producto ya no esta, o ahora es una bici).
  if (cb.startsWith('rej_')) {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    const mov = cache.movimientos.find(m => m.id_movimiento === cb.slice(4));
    if (!mov) { await tgSend(chatId, 'Movimiento no encontrado.'); await clearSession(); return; }
    await esperarSuFila(mov);   // (si otro admin lo esta aprobando ahora, se espera: despues dice "ya fue aprobado", no "a medio aprobar")
    const est = estadoDe(mov);
    if (est !== 'pendiente' && !(est === 'aprobando' && await trabaDelMovimiento(mov))) { const aviso = est === 'aprobando' ? aMedio(mov) : yaProcesado(mov); await tgSend(chatId, aviso.texto, aviso.botones); return; }
    await saveSession('WAIT_REJ', { movId: mov.id_movimiento });
    await tgSend(chatId, 'Motivo del rechazo:', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'WAIT_REJ' && text) {
    await conOperacion(userId, 'WAIT_REJ', avisarOp, async (op) => {
      const mov0 = cache.movimientos.find(m => m.id_movimiento === op.datos.movId);
      if (!mov0) { await tgSend(chatId, 'Movimiento no encontrado.'); return; }
      await avisar(avisoDeRechazo(await rechazarMovimiento(mov0, { id: userId, nombre: user.nombre }, text), user, text));
    }, { texto: text });
    return;
  }

  // ── Facturas pendientes ────────────────────────────────────────────────────
  if (cb === 'fact_pend') {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    if (!factPend.length) { await tgSend(chatId, '✅ No hay facturas pendientes.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); await clearSession(); return; }
    for (const f of factPend.slice(0, 5))
      await tgSend(chatId, `🧾 <b>Factura pendiente</b>\n\nCliente: ${f.nombre}\nDomicilio: ${f.domicilio}\nDNI/CUIT: ${f.dni_cuit}\nTipo: ${f.tipo}\nDescripción: ${f.descripcion_producto}\nPrecio: $${conComa(f.precio_venta)}\nFecha: ${(f.fecha||'').substring(0,10)}`,
        [[{ text: '✅ Datos OK', callback_data: `factok_${f.id_factura}` }]]);
    if (factPend.length > 5) await tgSend(chatId, `... y ${factPend.length - 5} más en la planilla.`);
    return;
  }
  if (cb.startsWith('factok_')) {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    const facId = cb.slice(7);
    const ok = await upsertRow('FACTURAS', { id_factura: facId, factura_realizada: 'SI' }, 'id_factura', { esperar: true });   // (se ESPERA: nada de ✅ sin Google)
    await clearSession();
    if (!ok) { await tgSend(chatId, `❌ No pude marcar la factura <b>${facId}</b> (no está en la planilla, o Google no contestó). No se marcó nada: probá de nuevo.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    await tgSend(chatId, `✅ Factura <b>${facId}</b> marcada como realizada.`, [[{ text: '🧾 Ver más', callback_data: 'fact_pend' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
    return;
  }

  // ── Nueva Factura ──────────────────────────────────────────────────────────
  if (cb === 'factura') {
    await saveSession('FACT_DATA', {});
    await tgSend(chatId,
      '🧾 <b>Datos para factura</b>\nMandame todo en un mensaje con este formato:\n\n' +
      '<code>Nombre, Domicilio, DNI/CUIT, Tipo (A/B/C), Descripción, Precio, Mail, Teléfono</code>\n\n' +
      '<i>Ejemplo:</i>\n<code>Juan García, Av. Corrientes 123, 20-12345678-9, B, Trek Mountain Pro 29, 150000, juan@mail.com, 1155667788</code>\n' +
      '<i>Mail y teléfono son opcionales.</i>',
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'FACT_DATA' && text) {
    const crudo = text.split(',').map(x => x.trim());
    // (el DNI o CUIT esta a lo sumo en el tercer lugar -nombre y domicilio sin coma- o mas adelante, con el nombre con coma; sin DNI a la vista, o en los dos primeros lugares, se lee como si estuviera en el tercero)
    const dniIdx = Math.max(indiceDni(crudo), 2);
    const p = unirPrecio(crudo, dniIdx + 3);   // detras del precio van el mail y el telefono: ahi dos digitos sueltos son el decimal
    if (p.length < 6) { await tgSend(chatId, 'Faltan datos. Mandá al menos los 6 campos separados por coma:\n<code>Nombre, Domicilio, DNI/CUIT, Tipo, Descripción, Precio</code>'); return; }
    const nombre = p.slice(0, dniIdx - 1).join(', ');
    const domicilio = p[dniIdx - 1];
    const dni_cuit = p[dniIdx];
    const tipo = p[dniIdx + 1];
    const descripcion = p[dniIdx + 2];   // (si falta, tambien falta el precio, que viene despues: se rechaza antes de usarla)
    const precioRaw = p[dniIdx + 3];
    const mail = p[dniIdx + 4] || '';
    const telefono = p[dniIdx + 5] || '';
    const tipoUpper = String(tipo).toUpperCase();   // (sin tipo: "UNDEFINED", que tampoco es A, B ni C)
    if (!['A','B','C'].includes(tipoUpper)) { await tgSend(chatId, 'El tipo debe ser A, B o C. Reintentá.'); return; }
    const precio     = limpiarPrecio(precioRaw);
    if (!precioValido(precio)) { await tgSend(chatId, '❌ El precio no es válido. Usá solo números (ej: 150000). Reintentá.'); return; }
    await saveSession('FACT_CONF', { nombre, domicilio, dni_cuit, tipo: tipoUpper, descripcion, precio, mail, telefono });
    await tgSend(chatId,
      `🧾 <b>Confirmar datos:</b>\nCliente: ${nombre}\nDomicilio: ${domicilio}\nDNI/CUIT: ${dni_cuit}\nTipo: ${tipoUpper}\nDescripción: ${descripcion}\nPrecio: $${conComa(precio)}` +
      (mail ? `\nMail: ${mail}` : '') + (telefono ? `\nTeléfono: ${telefono}` : ''),
      [[{ text: '✅ Confirmar', callback_data: 'fact_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'fact_ok') {
    // (LA OPERACION: el id de la factura se arma antes de mandar; se ESPERA y nunca se duplica)
    await conOperacion(userId, 'FACT_CONF', avisarOp, async (op) => {
      const d = op.datos;
      const facId = op.id('factura');
      const x = await altaUnica('FACTURAS', { id_factura: facId, nombre: d.nombre, domicilio: d.domicilio, dni_cuit: d.dni_cuit, tipo: d.tipo, descripcion_producto: d.descripcion, precio_venta: conComa(d.precio), fecha: op.id('ts'), forma_pago: '', numero_serie: '', factura_realizada: '', mail: d.mail||'', telefono: d.telefono||'' }, esEstaFactura(facId), op.reintento);
      if (x.r === 'no') { await reintentar(op, `❌ No pude guardar los datos de la factura (Google no contestó). ${OTRA_VEZ}`); return; }
      if (x.r === 'dudoso') { await reintentar(op, `⚠️ No pude confirmar con Google si los datos de la factura quedaron guardados ${SIN_DUPLICAR}`, true); return; }
      await tgSend(chatId, '✅ Datos de factura guardados. Revisá la hoja FACTURAS en Google Sheets.', MENU);
    }, { cb, ids: { factura: () => `FAC-${Date.now()}` } });
    return;
  }

  // ── Panel Admin ────────────────────────────────────────────────────────────
  if (cb === 'admin' && rol === 'administrador') {
    await tgSend(chatId, '⚙️ <b>Panel Admin:</b>',
      [[{ text: '👤 Agregar Usuario', callback_data: 'adm_user' }],
       [{ text: '🧾 Cargar Datos Factura', callback_data: 'factura' }],
       [{ text: '📦 Agregar Stock', callback_data: 'fact_prov' }],
       [{ text: '🔄 Recargar datos del stock', callback_data: 'adm_reload' }],
       [{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'adm_reload' && rol === 'administrador') {
    await tgSend(chatId, '🔄 Recargando datos...');
    await refreshCache();
    await tgSend(chatId, `✅ Datos actualizados.\n📦 Stock: ${cache.stock.filter(s => s.numero_serie || s.marca).length} productos`, [[{ text: '⚙️ Panel Admin', callback_data: 'admin' }]]);
    return;
  }
  if (cb === 'adm_user' && rol === 'administrador') {
    await saveSession('ADM_USER', {});
    await tgSend(chatId, 'Datos del usuario:\n<code>ID_telegram,nombre,rol</code>\nRoles: operador / aprobador / administrador', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'ADM_USER' && text) {   // (lib/usuario-alta.js: se ESPERA y no se duplica)
    await conOperacion(userId, 'ADM_USER', avisarOp, async (op) => {
      const x = await altaDeUsuario(op, text, findUser);
      if (x.sigue === 'reintentar') return reintentar(op, x.texto, x.dudoso);
      if (x.sigue === 'pedir') op.nada();
      await tgSend(chatId, x.texto, x.botones);
    }, { texto: text });
    return;
  }

  // ── OCR: Carga por factura de proveedor ───────────────────────────────────
  if (cb === 'fact_prov' && rol === 'administrador') {
    await tgSend(chatId, '📦 <b>Carga por factura de proveedor</b>\n¿Cómo querés cargar los productos?',
      [[{ text: '📷 Foto / PDF', callback_data: 'fact_prov_foto' }, { text: '✏️ Escribir manualmente', callback_data: 'fact_prov_texto' }],
       [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'fact_prov_foto' && rol === 'administrador') {
    await saveSession('FACT_PROV_WAIT', {});
    await tgSend(chatId, '📷 <b>Carga por foto/PDF</b>\nMandame una foto o PDF de la factura. La IA detectará los productos automáticamente.', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'fact_prov_texto' && rol === 'administrador') {
    await saveSession('FACT_PROV_TEXT', {});
    await tgSend(chatId,
      '✏️ <b>Carga manual</b>\nMandame los productos, <b>uno por línea</b>, con este formato:\n\n' +
      '<code>Tipo, Marca, Modelo, Cantidad, Precio unitario, Rodado</code>\n\n' +
      '<i>Tipos:</i> bicicleta, cuadro, accesorio, otro\n' +
      '<i>Rodado:</i> número para bicis (26, 29), dejalo vacío para accesorios\n\n' +
      '<i>Ejemplo:</i>\n<code>bicicleta, Raleigh, Scout 2.0, 2, 150000, 26\naccesorio, Bell, Casco Nutcase, 3, 15000,</code>',
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'FACT_PROV_TEXT' && text && !cb) {
    const lineas = text.split('\n');   // (un renglon en blanco da un solo campo y se saltea abajo, junto con los de menos de 3)
    const productos = [];
    const TIPOS_VALIDOS = ['bicicleta','cuadro','accesorio','otro'];
    for (const linea of lineas) {
      const p = linea.split(',').map(x => x.trim());
      if (p.length < 3) continue;
      let idx = 0;
      const tipo = TIPOS_VALIDOS.includes(p[0].toLowerCase()) ? p[idx++].toLowerCase() : 'bicicleta';
      const marca = p[idx++] || '';
      const modelo = p[idx++] || '';
      // El ejemplo viejo pedia una Descripcion despues del modelo, pero no se leia: quedaba como cantidad y
      // todo corrido (precio = cantidad, rodado = precio). COMPRAS no tiene esa columna: si viene, se saltea.
      if (p[idx] && !/^\d+$/.test(p[idx]) && /^\d+$/.test(p[idx + 1])) idx++;
      const cantidad = parseInt(p[idx++]) || 1;
      // Un precio con coma decimal ("150.000,50") queda partido en dos: el "50" parecia el rodado. Se une SOLO si sobran campos (despues del precio va, a lo sumo, el rodado, que son
      // cifras tambien: "150000, 26" es precio y rodado); los puntos son miles.
      const q = unirPrecio(p, idx, { restoMax: 1, soloSiSobra: true });
      const limpio = limpiarPrecio(q[idx]);
      const precio_unitario = precioValido(limpio) ? conComa(limpio) : '0';   // (sin precio o ilegible queda en 0, como siempre)
      const rodado = q[idx + 1] || '';
      productos.push({ tipo, marca, modelo, cantidad, precio_unitario, rodado });
    }
    if (!productos.length) {
      await tgSend(chatId, '❌ No pude leer los productos. Revisá el formato:\n<code>Tipo, Marca, Modelo, Cantidad, Precio, Rodado</code>\nUn producto por línea.');
      return;
    }
    let resumen = listaDeProductos(`📦 <b>${productos.length} producto(s) a cargar:</b>\n\n`, productos, 3800);
    resumen += '¿Dónde ingresan estos productos?';
    await saveSession('FACT_PROV_UBIC', { productos, driveUrl: null });
    await tgSend(chatId, resumen, [[{ text: '🏪 Local', callback_data: 'fprov_local' }, { text: '🏭 Galpón', callback_data: 'fprov_galpon' }], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'FACT_PROV_WAIT' && message && (message.photo || message.document)) {
    const isPhoto  = !!message.photo;
    const fileId   = isPhoto ? message.photo[message.photo.length - 1].file_id : message.document.file_id;
    await tgSend(chatId, '🔍 Analizando con IA...');
    const fileInfo = await tgPost('getFile', { file_id: fileId });
    const filePath = fileInfo?.result?.file_path;
    if (!filePath) { await tgSend(chatId, '❌ Error al obtener el archivo.'); await clearSession(); return; }
    // EL ARCHIVO SE BAJA UNA SOLA VEZ y sus bytes van a Groq y a Drive (C9, 21/12/2026): la direccion de Telegram lleva el TOKEN del bot adentro y Groq es un
    // tercero (este repo es publico). A la IA va el archivo mismo (data:<tipo>;base64), nunca la direccion; y esa direccion solo la arma lib/telegram.js.
    let bytes;
    try { bytes = await bajarDeTelegram(filePath); }
    catch (e) { console.error('[factura] no pude bajar el archivo de Telegram:', e.message); await tgSend(chatId, '❌ No pude bajar el archivo de Telegram. Mandalo de nuevo en un rato, o cargá los productos a mano.'); await clearSession(); return; }
    const mimeType = tipoDeArchivo(isPhoto ? 'image/jpeg' : message.document.mime_type, filePath, bytes);
    // (la extension: la de la ruta si es una de verdad; si no, la del tipo ya sabido; si no, ninguna -nunca una rota, o446/o447-)
    const ext      = extensionDeArchivo(filePath, mimeType);
    const fileName = `factura_${now().replace(/ /g,'_').replace(/:/g,'')}${ext ? '.' + ext : ''}`;
    const { uploadToDrive } = require('./sheets');
    // QUE SE LE MANDA A LA IA lo decide `planDeLectura` (lib/factura-ia.js): una foto va como imagen; un PDF DIGITAL (con texto), como texto a un modelo de texto (o446, 21/12/2026: Groq
    // no lee un PDF como imagen, da 400 "invalid image data"); un PDF escaneado, uno que pasa el tope de tamano o de letras, o lo que no es foto ni PDF, no va, y la factura se guarda igual en Drive.
    // Los dos caminos terminan abajo en el MISMO lugar (la lectura de los productos y la vista previa con botones): el stock no cambia sin la aprobacion de un admin.
    // DRIVE VA EN PARALELO CON LA LECTURA (ronda 1 del revisor, 21/12/2026): la factura empieza a subirse ANTES de leerla, asi que si leer el PDF falla o tarda queda guardada igual.
    const subida = Promise.allSettled([uploadToDrive(bytes, fileName, mimeType)]);
    const plan = await planDeLectura(bytes, mimeType);
    const [ocrRes] = await Promise.allSettled([
      plan.pedido ? axios.post('https://api.groq.com/openai/v1/chat/completions', plan.pedido, { headers: { Authorization: `Bearer ${GROQ_KEY}`, 'Content-Type': 'application/json' } }) : Promise.resolve(null),
    ]);
    const [driveRes] = await subida;
    const driveUrl = driveRes.status === 'fulfilled' ? driveRes.value : null;
    const enDrive = driveUrl ? `\n\n💾 <a href="${driveUrl}">Factura guardada en Drive</a>` : '';   // (la factura ya se subio: el link va en TODOS los mensajes, tambien si la IA falla)
    // (los avisos de lo que NO fue a la IA son el unico mensaje: si ademas Drive cayo, dicen que la factura no quedo guardada, como los demas caminos con Drive caido)
    const guardada = enDrive || '\n\n⚠️ La factura NO quedó guardada en Drive: guardala vos o mandala de nuevo cuando se arregle.';
    if (plan.aviso) { await tgSend(chatId, `📄 ${plan.aviso}${guardada}`); await clearSession(); return; }
    if (ocrRes.status === 'rejected') {
      console.error('[ia] Groq no leyo la factura:', ocrRes.reason.message, '|', JSON.stringify(ocrRes.reason.response?.data?.error || null));   // (el motivo real, para quien mire el registro)
      const rechazo = avisoDeGroq(ocrRes.reason, plan.porTexto);   // (Groq lo rechazo por grande -o por tokens por minuto, un PDF de texto- aunque estaba bajo nuestro tope: el aviso dice que paso)
      if (rechazo) { await tgSend(chatId, `📄 ${rechazo}${guardada}`); await clearSession(); return; }
      // Si Groq dio de baja el modelo, Rafael no tiene nada que arreglar: se le dice que la IA no esta, no "Request failed with status code 404".
      await tgSend(chatId, (iaNoDisponible(ocrRes.reason) ? '❌ La lectura de facturas con IA no está disponible por ahora. Cargá los productos a mano.' : '❌ Error IA: ' + ocrRes.reason.message) + enDrive);
      await clearSession(); return;
    }
    const rawText = String(ocrRes.value.data.choices?.[0]?.message?.content);   // (sin respuesta queda "undefined": sin "[" ni "]", igual que vacio, no hay productos)
    // UNA RESPUESTA CORTADA POR LARGO (finish_reason "length": se acabaron los tokens de salida, o447, 21/12/2026) NUNCA se muestra a medias: faltarian productos sin que nadie lo vea.
    // Rafael lee que la factura es muy larga y que mande una foto por pagina (no "foto mas nitida": la foto no es el problema); la factura ya quedo en Drive.
    if (ocrRes.value.data.choices?.[0]?.finish_reason === 'length') {
      console.error('[ocr] la respuesta de Groq se cortó por largo (finish_reason: length) | raw:', rawText.slice(0, 200));
      await tgSend(chatId, `📄 ${textoDemasiadoLarga}${guardada}`); await clearSession(); return;
    }
    let productos = [];
    try { const s = rawText.indexOf('['); const e = rawText.lastIndexOf(']'); if (s !== -1 && e !== -1) productos = JSON.parse(rawText.slice(s, e+1)); else console.error('[ocr] la respuesta de Groq no trae la lista de productos (finish_reason:', String(ocrRes.value.data.choices?.[0]?.finish_reason) + ') | raw:', rawText.slice(0, 200)); }
    catch (e) {
      // Sin esto, un OCR que devuelve JSON malformado deja la lista vacia y el
      // usuario ve "no se detectaron productos" sin forma de saber por que
      console.error('[ocr] JSON de productos malformado:', e.message, '| raw:', rawText.slice(0, 200));
    }
    if (!productos.length) { await tgSend(chatId, textoSinProductos(plan.porTexto) + enDrive); await clearSession(); return; }
    let resumen = listaDeProductos(`📦 <b>Detecté ${productos.length} producto(s):</b>\n\n`, productos, 3700);
    resumen += '¿Dónde ingresan estos productos?';
    resumen += enDrive;
    await saveSession('FACT_PROV_UBIC', { productos, driveUrl });
    await tgSend(chatId, resumen, [[{ text: '🏪 Local', callback_data: 'fprov_local' }, { text: '🏭 Galpón', callback_data: 'fprov_galpon' }], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'FACT_PROV_WAIT' && text && !cb) { await tgSend(chatId, '📷 Necesito una foto o PDF de la factura. Por favor enviá el archivo.'); return; }
  if ((cb === 'fprov_local' || cb === 'fprov_galpon') && estado === 'FACT_PROV_UBIC') {
    const ubicacion = cb === 'fprov_local' ? 'local' : 'galpon';
    const { productos, driveUrl: dUrl } = datos;
    await saveSession('FACT_PROV_CONF', { productos, ubicacion, driveUrl: dUrl || null });
    let conf = `✅ <b>Confirmar carga en ${ubicacion}:</b>\n\n`;
    productos.forEach((p, i) => { conf += `${i+1}. ${esc(`${p.marca} ${p.modelo}`)} × ${esc(p.cantidad)}\n`; });
    conf += '\n¿Guardamos en la hoja de Compras para revisión?';
    await tgSend(chatId, conf, [[{ text: '✅ Guardar en Compras', callback_data: 'fprov_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'fprov_ok') {   // (lib/compras.js: cada renglon se ESPERA; el reintento escribe solo lo que falta)
    await conOperacion(userId, 'FACT_PROV_CONF', avisarOp, async (op) => {
      const r = await guardarCompras(op, op.datos);
      if (r === 'ambiguo') { await preguntarAmbigua(op, 'COMPRAS', { uid: userId, nombre: user.nombre, esAdmin, chatId, tgSend, avisarAdmins }); return; }
      if (r !== 'ok') { await reintentar(op, r === 'no' ? `❌ No pude confirmar que quedaron todos los productos en COMPRAS (Google no contestó). ${OTRA_VEZ}` : `⚠️ No pude confirmar con Google qué productos quedaron en COMPRAS ${SIN_DUPLICAR}`, true); return; }
      await avisarCompras(op.datos);
    }, { cb });
    return;
  }
  async function avisarCompras({ productos, driveUrl }) {
    let confMsg = `✅ <b>${productos.length} producto(s)</b> guardados en la hoja <b>COMPRAS</b>. Revisalos y pasalos al stock cuando quieras.`;
    if (driveUrl) confMsg += `\n💾 <a href="${driveUrl}">Ver factura en Drive</a>`;
    await tgSend(chatId, confMsg, MENU);
  }

  // ── Transferencia mejorada ─────────────────────────────────────────────────
  if (cb === 'transf2') {
    await saveSession('TRANSF2_ORIGEN', {});
    await tgSend(chatId, '🔄 <b>Transferir Producto</b>\n¿Desde dónde lo movés?',
      [[{ text: '🏪 Desde Local', callback_data: 't2_or_local' }, { text: '🏭 Desde Galpón', callback_data: 't2_or_galpon' }],
       [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if ((cb === 't2_or_local' || cb === 't2_or_galpon') && estado === 'TRANSF2_ORIGEN') {
    const origen = cb === 't2_or_local' ? 'local' : 'galpon';
    const destino = origen === 'local' ? 'galpon' : 'local';
    await saveSession('TRANSF2_CAT', { origen, destino });
    await tgSend(chatId, `🔄 <b>De ${origen} → ${destino}</b>\n¿Qué tipo de producto?`,
      [[{ text: '🚲 Bicicleta', callback_data: 't2_cat_bici' }, { text: '🏗️ Cuadro', callback_data: 't2_cat_cuad' }],
       [{ text: '🔧 Accesorio', callback_data: 't2_cat_acc' }, { text: '🔍 Todos', callback_data: 't2_cat_todo' }],
       [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb.startsWith('t2_cat_') && estado === 'TRANSF2_CAT') {
    const catMap = { t2_cat_bici:'bicicleta', t2_cat_cuad:'cuadro', t2_cat_acc:'accesorio', t2_cat_todo:'' };
    const cat = catMap[cb] ?? '';
    await saveSession('TRANSF2_BUSCA', { ...datos, cat });
    await tgSend(chatId, '🔍 Escribí la marca o modelo (toleramos errores de tipeo):',
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'TRANSF2_BUSCA' && text) {
    const { origen, destino, cat } = datos;
    let resultados = stock.filter(p =>
      p.ubicacion === origen &&
      (cat === '' || tipoNormal(p.tipo) === cat) &&
      (fuzzy(text, p.marca||'') || fuzzy(text, p.modelo||'') || fuzzy(text, p.numero_serie||''))
    );
    if (!resultados.length) {
      await tgSend(chatId, `❌ No encontré "${text}" en ${origen}. Intentá con otro nombre:`,
        [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
      return;
    }
    if (resultados.length === 1) {
      const p = resultados[0];
      await saveSession('TRANSF2_CONF', { ...datos, numero_serie: p.numero_serie, marca: p.marca, modelo: p.modelo, rodado: p.rodado||'', talle: p.talle||'', color: p.color||'' });
      let detalle = `📦 ${p.marca} ${p.modelo}${p.rodado ? ' R'+p.rodado : ''} (${p.numero_serie})`;
      if (!isEmpty(p.talle)) detalle += `\n📐 Talle: ${p.talle}`;
      if (!isEmpty(p.color)) detalle += `\n🎨 Color: ${p.color}`;
      await tgSend(chatId,
        `🔄 <b>Confirmar transferencia:</b>\n${detalle}\n📍 ${origen} → ${destino}`,
        [[{ text: '✅ Confirmar', callback_data: 't2_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
      return;
    }
    await saveSession('TRANSF2_PICK', { ...datos });
    const kb = resultados.map(p => {
      let label = `${p.marca} ${p.modelo}${p.rodado ? ' R'+p.rodado : ''}`;
      if (!isEmpty(p.talle)) label += ` T:${p.talle}`;
      if (!isEmpty(p.color)) label += ` ${p.color}`;
      label += ` (${p.numero_serie})`;
      return [{ text: label, callback_data: `t2_pick_${p.numero_serie}` }];
    });
    kb.push([{ text: '❌ Cancelar', callback_data: 'main_menu' }]);
    await tgSend(chatId, `🔍 Encontré ${resultados.length} coincidencias. ¿Cuál es?`, kb);
    return;
  }
  if (cb.startsWith('t2_pick_') && estado === 'TRANSF2_PICK') {
    const id = cb.slice(8);
    const p = cache.stock.find(p => p.numero_serie === id);
    if (!p) { await tgSend(chatId, '❌ Producto no encontrado.'); return; }
    const { origen, destino } = datos;
    await saveSession('TRANSF2_CONF', { ...datos, numero_serie: p.numero_serie, marca: p.marca, modelo: p.modelo, rodado: p.rodado||'', talle: p.talle||'', color: p.color||'' });
    let detalle = `📦 ${p.marca} ${p.modelo}${p.rodado ? ' R'+p.rodado : ''} (${p.numero_serie})`;
    if (!isEmpty(p.talle)) detalle += `\n📐 Talle: ${p.talle}`;
    if (!isEmpty(p.color)) detalle += `\n🎨 Color: ${p.color}`;
    if (!isEmpty(p.descripcion)) detalle += `\n📝 ${p.descripcion}`;
    await tgSend(chatId,
      `🔄 <b>Confirmar transferencia:</b>\n${detalle}\n📍 ${origen} → ${destino}`,
      [[{ text: '✅ Confirmar', callback_data: 't2_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 't2_ok') {
    await conOperacion(userId, 'TRANSF2_CONF', avisarOp, (op) => hacerTraslado(op, op.datos.numero_serie, op.datos.origen, op.datos.destino, `${op.datos.marca} ${op.datos.modelo}${op.datos.rodado ? ' R'+op.datos.rodado : ''}`,
      [[{ text: '🔄 Otra transferencia', callback_data: 'transf2' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]), { cb, ids: { trf: () => `TRF-${Date.now()}` } });
    return;
  }

  // ── Ver detalle de producto ────────────────────────────────────────────────
  if (cb.startsWith('prod_')) {
    const serie = cb.replace('prod_', '');
    const p = stock.find(s => s.numero_serie === serie);
    if (!p) { await tgSend(chatId, 'Producto no encontrado.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    await showProdDetail(p);
    return;
  }

  // ── Ver unidades de variante agrupada ─────────────────────────────────────
  if (cb.startsWith('vgrp_')) {
    const refSerie = cb.slice(5);
    const ref = cache.stock.find(p => p.numero_serie === refSerie);
    if (!ref) { await tgSend(chatId, '❌ No encontrado.'); return; }
    const refN = normalizarCampos(ref);
    // solo unidades a la venta: antes la lista ofrecia tambien las ya vendidas
    const units = cache.stock.filter(p => {
      if (!disponible(p)) return false;
      const pN = normalizarCampos(p);
      return (p.marca||'').toLowerCase() === (ref.marca||'').toLowerCase()
        && pN.modelo.toLowerCase() === refN.modelo.toLowerCase()
        && pN.rodado === refN.rodado
        && (p.talle||'').toLowerCase() === (ref.talle||'').toLowerCase()
        && (p.color||'').toLowerCase() === (ref.color||'').toLowerCase();
    });
    if (!units.length) { await tgSend(chatId, '❌ Ya no quedan unidades disponibles de esa variante.', [[{ text: '🔍 Nueva búsqueda', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    const kb = units.map(p => [{ text: `${p.numero_serie} — ${p.ubicacion||'local'}`, callback_data: `prod_${p.numero_serie}` }]);
    kb.push([{ text: '🔍 Nueva búsqueda', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]);
    const colorStr = isEmpty(ref.color) ? '' : ` ${ref.color}`;
    await tgSend(chatId, `📦 <b>${nombreProducto(ref)}${colorStr}</b> — ${units.length} unidades\nElegí cuál:`, kb);
    return;
  }

  if (cb.startsWith('grp_')) {
    const refSerie = cb.slice(4);
    const ref = cache.stock.find(p => p.numero_serie === refSerie);
    if (!ref) { await tgSend(chatId, '❌ Modelo no encontrado.'); return; }
    const refN = normalizarCampos(ref);
    // solo variantes con unidades a la venta (igual que la busqueda): antes ofrecia bicis ya vendidas
    const variants = stock.filter(p => {
      if (!disponible(p)) return false;
      const pN = normalizarCampos(p);
      return (p.marca||'').toLowerCase() === (ref.marca||'').toLowerCase()
        && pN.modelo.toLowerCase() === refN.modelo.toLowerCase();
    });
    await showVariants(variants);
    return;
  }

  // ── Venta rápida ──────────────────────────────────────────────────────────
  if (cb === 'venta_rapida') {
    await tgSend(chatId, '💰 <b>Registrar Venta</b>\n¿Qué tipo?',
      [[{ text: '🔧 Accesorio', callback_data: 'vr_acc' }, { text: '🚲 Bicicleta', callback_data: 'vr_bici' }],
       [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'vr_acc' || cb === 'vr_bici') {
    const tipo = cb === 'vr_acc' ? 'accesorio' : 'bicicleta';
    await saveSession('VR_DATA', { tipo });
    await tgSend(chatId,
      `💰 <b>Venta de ${tipo}</b>\n\nMandame los datos separados por coma:\n` +
      `<code>Nombre cliente, Descripción, Precio, Forma de pago</code>\n\n` +
      `<i>Ejemplo:</i>\n<code>Juan Pérez, Casco Nutcase talle M, 15000, Efectivo</code>`,
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'VR_DATA' && text) {
    const crudoVr = text.split(',').map(p => p.trim()).filter(Boolean);   // Nombre, Descripción, Precio, Forma de pago (con sus comas)
    const duda = lecturaMonto ? null : dudaDeMonto(crudoVr, 2, { formaDePago: true });
    if (duda) { await preguntarMonto(duda); return; }
    const parts = unirPrecio(crudoVr, 2, { formaDePago: true, lectura: lecturaMonto });
    if (parts.length < 4) {
      await tgSend(chatId, '❌ Faltan datos. Necesito: Nombre cliente, Descripción, Precio, Forma de pago');
      return;
    }
    const [nombre, descripcion, precioRawVr, ...restVr] = parts;
    const forma_pago = restVr.join(', ');
    const precio = limpiarPrecio(precioRawVr);
    if (!precioValido(precio)) { await tgSend(chatId, '❌ El precio no es válido. Usá solo números (ej: 15000). Reintentá.'); return; }
    const venta = { tipo: datos.tipo, nombre, descripcion, precio, forma_pago };
    // Que producto y cuantos (lib/venta-descripcion.js): un numero del principio que tambien puede ser un rodado ("26 Camara Kenda") se PREGUNTA
    const l = leerVenta(venta.tipo, descripcion);
    if (l.duda) {
      await saveSession('VR_DATA', { tipo: venta.tipo, cantDuda: { ...venta, serie: l.producto.numero_serie, numero: l.numero } });
      await tgSend(chatId,
        `❓ <b>¿Cuántas son?</b>\n\nEn «${descripcion}» el ${l.numero} puede ser la cantidad o el rodado de <b>${nombreCorto(l.producto)}</b> (${l.producto.numero_serie}).\nTocá lo que es, o escribí los datos de nuevo.`,
        [[{ text: `${l.numero} unidades`, callback_data: `vrcant_${l.numero}` }], [{ text: `1 (el ${l.numero} es el rodado)`, callback_data: 'vrcant_1' }], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
      return;
    }
    await confirmarVenta(venta, l.producto, l.cantidad);
    return;
  }
  // La respuesta a "¿Cuántas son?": solo una de las dos que se ofrecieron, y el producto tiene que seguir a la venta
  const cantElegida = /^vrcant_(\d+)$/.exec(cb);
  if (cantElegida && estado === 'VR_DATA' && datos.cantDuda) {
    const { serie, numero, ...venta } = datos.cantDuda;
    const n = Number(cantElegida[1]);
    const p = cache.stock.find(s => mismaSerie(s.numero_serie, serie));
    if (![1, numero].includes(n) || !p || !disponible(p)) { await tgSend(chatId, '⚠️ Ese botón ya no vale (es de otra pregunta, o el producto ya no está a la venta). Escribí los datos de nuevo.', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]); return; }
    await confirmarVenta(venta, p, n);
    return;
  }
  if (cb === 'vr_edit' && estado === 'VR_CONF') {
    // Pide los mismos 4 datos que lee VR_DATA: antes pedia 3 (sin el nombre) y se corria todo un lugar
    const { tipo, nombre, descripcion, precio, forma_pago } = datos;
    await saveSession('VR_DATA', { tipo });
    await tgSend(chatId,
      `✏️ <b>Editar venta</b>\n\nMandame los datos separados por coma:\n` +
      `<code>Nombre cliente, Descripción, Precio, Forma de pago</code>\n\n` +
      `<i>Datos anteriores:</i>\n<code>${nombre}, ${descripcion}, ${conComa(precio)}, ${forma_pago}</code>`,
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'vr_ok') {
    await conOperacion(userId, 'VR_CONF', avisarOp, async (op) => {
      const { tipo, nombre, descripcion, precio, forma_pago, serie, cantidad } = op.datos;
      const sheet = tipo === 'accesorio' ? 'VENTAS_ACCESORIOS' : 'VENTAS_BICICLETAS';
      // Se hace EXACTAMENTE lo que dijo la pantalla de Confirmar (el producto y la cantidad quedaron en la sesion): baja el stock IGUAL que la venta desde la ficha, o, si la
      // pantalla dijo "No bajo el stock", solo se registra. Una confirmacion de antes de esto (sin cantidad) no dijo que iba a bajar: se piden los datos de nuevo.
      if (cantidad === undefined) {
        op.nada('VR_DATA', { tipo });
        await tgSend(chatId, '⚠️ Esa confirmación es de antes y no decía qué stock iba a bajar. Mandame los datos de nuevo: <code>Nombre cliente, Descripción, Precio, Forma de pago</code>', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
        return;
      }
      const ventaTs = op.id('ts');
      let stockTexto = '⚠️ No bajé el stock: no encontré UN solo producto a la venta que coincida con esa descripción. Si hace falta, bajalo desde la ficha (⚡ Venta rápida).';
      let v = null;
      if (serie) {
        v = await venderEnFila(op, serie, cantidad, '❌ No se encontró el producto.', sheet);
        if (!v) return;   // (ya se le dijo por que: la venta no se registra)
        stockTexto = `📦 Stock: ${nombreCorto(v.p)} (${v.p.numero_serie}) queda en ${v.queda}.`;
        setTimeout(() => rebuildVistaBicis(), 2000);
      }
      const detalleVr = `👤 ${nombre}\n📦 ${descripcion}\n💵 $${conComa(precio)} — ${forma_pago}`;
      await cerrarVenta(op, v, [[sheet, { fecha: ventaTs, nombre, descripcion, precio: conComa(precio), forma_pago, operador: user.nombre, factura_realizada: '', id_operacion: op.idOp }, esEstaVenta(op.idOp, ventaTs, user.nombre, nombre, descripcion)]],
        detalleVr, stockTexto, `✅ <b>Venta registrada</b>\n${detalleVr}\n\n${stockTexto}`, [[{ text: '💰 Otra venta', callback_data: 'venta_rapida' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
    }, { expirada: EXPIRADA_VENTA, cb });
    return;
  }

  // ── Registrar venta con factura ────────────────────────────────────────────
  if (cb.startsWith('vender_')) {
    const serie = cb.slice(7);
    const p = cache.stock.find(p => p.numero_serie === serie);
    if (!p) { await tgSend(chatId, '❌ Producto no encontrado.'); return; }
    if (!disponible(p)) { await avisarSinStock(p); return; }
    const desc = [p.marca, p.modelo, p.rodado ? 'R'+p.rodado : '', p.talle ? 'T'+p.talle : '', p.color].filter(Boolean).join(' ');
    const precioHint = p.precio_max ? ` (sugerido: $${Number(p.precio_max).toLocaleString('es-AR', { maximumFractionDigits: 0 })})` : '';
    await saveSession('VENTA_DATA', { numero_serie: serie, descripcion: desc });
    await tgSend(chatId,
      `💰 <b>Registrar Venta</b>\n📦 ${desc}\n\n` +
      `Mandame los datos separados por coma:\n` +
      `<code>Nombre, Domicilio, DNI/CUIT, Tipo (A/B/C), Precio${precioHint}, Forma de pago, Mail, Teléfono</code>\n\n` +
      `<i>Ejemplo:</i>\n<code>Juan Pérez, Av. Corrientes 123, 12345678, B, 280000, Efectivo, juan@mail.com, 1155667788</code>\n` +
      `<i>Mail y teléfono son opcionales, podés dejarlos vacíos.</i>`,
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'VENTA_DATA' && text) {
    const crudo = text.split(',').map(l => l.trim());
    // (igual que en la factura: sin DNI a la vista, o en los dos primeros lugares, se lee como si estuviera en el tercero)
    const dniIdx2 = Math.max(indiceDni(crudo), 2);
    const lugarPrecio = dniIdx2 + 2, formatoVenta = { formaDePago: true, restoMax: 3 };   // detras del precio: forma de pago, mail y telefono
    const duda = lecturaMonto ? null : dudaDeMonto(crudo, lugarPrecio, formatoVenta);
    if (duda) { await preguntarMonto(duda); return; }
    const parts = unirPrecio(crudo, lugarPrecio, { ...formatoVenta, lectura: lecturaMonto });
    if (parts.length < 6) {
      await tgSend(chatId, '❌ Faltan datos. Mandame al menos los 6 separados por coma:\nNombre, Domicilio, DNI/CUIT, Tipo (A/B/C), Precio, Forma de pago');
      return;
    }
    const nombre = parts.slice(0, dniIdx2 - 1).join(', ');
    const domicilio = parts[dniIdx2 - 1];
    const dni_cuit = parts[dniIdx2];
    const tipoRaw = parts[dniIdx2 + 1];
    const precioRaw = parts[dniIdx2 + 2];
    let forma_pago = parts[dniIdx2 + 3] || '';
    let mail = parts[dniIdx2 + 4] || '';
    const telefono = parts[dniIdx2 + 5] || '';
    const tipo = String(tipoRaw).toUpperCase();   // (sin tipo: "UNDEFINED", que tampoco es A, B ni C)
    if (!['A','B','C'].includes(tipo)) { await tgSend(chatId, '❌ El tipo de factura debe ser A, B o C. Reintentá.'); return; }
    const precio = limpiarPrecio(precioRaw);
    if (!precioValido(precio)) { await tgSend(chatId, '❌ El precio no es válido. Usá solo números (ej: 280000). Reintentá.'); return; }
    delete datos.montoDuda;   // (la pregunta del monto ya se contesto)
    // Lo que sigue a la forma de pago es el mail; si no es un mail ni un telefono, es el resto de la forma de pago ("5, Efectivo" cuando eligio que el 5 no son centavos)
    ({ forma_pago, mail } = ubicarMail(forma_pago, mail));
    await saveSession('VENTA_CONF', { ...datos, nombre, domicilio, dni_cuit, tipo, precio, forma_pago, mail, telefono });
    await tgSend(chatId,
      `💰 <b>Confirmar venta:</b>\n\n` +
      `📦 ${datos.descripcion}\n` +
      `👤 ${nombre}\n` +
      `🏠 ${domicilio}\n` +
      `🪪 ${dni_cuit}\n` +
      `🧾 Factura tipo ${tipo}\n` +
      `💵 $${conComa(precio)} — ${forma_pago}` +
      (mail ? `\n📧 ${mail}` : '') +
      (telefono ? `\n📞 ${telefono}` : ''),
      [[{ text: '✅ Confirmar', callback_data: `venta_ok_${datos.numero_serie}` }, { text: '✏️ Editar', callback_data: 'venta_edit' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'venta_edit' && estado === 'VENTA_CONF') {
    const { numero_serie, descripcion, nombre, domicilio, dni_cuit, tipo, precio, forma_pago, mail, telefono } = datos;
    const p = cache.stock.find(p => p.numero_serie === numero_serie);
    const precioHint = p?.precio_max ? ` (sugerido: $${Number(p.precio_max).toLocaleString('es-AR', { maximumFractionDigits: 0 })})` : '';
    await saveSession('VENTA_DATA', { numero_serie, descripcion });
    await tgSend(chatId,
      `✏️ <b>Editar datos</b>\n📦 ${descripcion}\n\n` +
      `Mandame los datos separados por coma:\n` +
      `<code>Nombre, Domicilio, DNI/CUIT, Tipo (A/B/C), Precio${precioHint}, Forma de pago, Mail, Teléfono</code>\n\n` +
      `<i>Datos anteriores:</i>\n<code>${nombre}, ${domicilio}, ${dni_cuit}, ${tipo}, ${conComa(precio)}, ${forma_pago}, ${mail||''}, ${telefono||''}</code>`,
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb.startsWith('venta_ok')) {
    if (estado !== 'VENTA_CONF') { await avisarOp(textoExpirada(userId, 'VENTA_CONF', EXPIRADA_VENTA)); return; }
    // Stryker disable next-line StringLiteral: equivalente: con el boton viejo "venta_ok" a secas, el slice da '' en lugar de null y la serie se compara con mismaSerie, que trata igual a los dos (String(x || ''))
    const serieFromCb = cb.startsWith('venta_ok_') ? cb.slice(9) : null;
    const { numero_serie: serieSesion, descripcion } = datos;
    // El "Confirmar" de una venta anterior: antes vendia ESE producto con los datos del cliente de la venta abierta
    if (serieFromCb && serieSesion && !mismaSerie(serieFromCb, serieSesion)) { await avisarOtraVenta(serieFromCb, descripcion); return; }
    // LA OPERACION: la venta, su hora (su marca en STOCK) y el id de su factura; en la fila del producto otra venta u operacion del mismo producto no corre a la vez
    await conOperacion(userId, 'VENTA_CONF', avisarOp, async (op) => {
      const { nombre, domicilio, dni_cuit, tipo, precio, forma_pago, mail, telefono } = op.datos;
      const ventaTs = op.id('ts');
      const v = await venderEnFila(op, serieSesion || serieFromCb, 1, '❌ No se encontró el producto en stock. Recargá los datos e intentá de nuevo.');
      if (!v) return;
      const p = v.p;
      setTimeout(() => rebuildVistaBicis(), 2000);
      const facId = op.id('factura');
      const detalle = `📦 ${descripcion}\n👤 ${nombre}\n💵 $${conComa(precio)} — ${forma_pago}`;
      await cerrarVenta(op, v, [
        ['FACTURAS', { id_factura: facId, nombre, domicilio, dni_cuit, tipo, descripcion_producto: descripcion, precio_venta: conComa(precio), fecha: ventaTs, factura_realizada: '', forma_pago, numero_serie: p.numero_serie, mail: mail||'', telefono: telefono||'' }, esEstaFactura(facId)],
        [hojaDeVentas(p), { fecha: ventaTs, nombre, descripcion, precio: conComa(precio), forma_pago, operador: user.nombre, factura_realizada: '', id_operacion: op.idOp }, esEstaVenta(op.idOp, ventaTs, user.nombre, nombre, descripcion)],
      ], detalle, null, `✅ <b>Venta registrada</b>\n\n${detalle}\n\n📋 Factura pendiente en Google Sheets.`, MENU);
    }, { expirada: EXPIRADA_VENTA, cb, ids: { factura: () => `FAC-${Date.now()}` } });
    return;
  }

  // ── Detalle completo del producto ─────────────────────────────────────────
  if (cb.startsWith('ficha_')) {
    // Es tambien el "Cancelar" de agregar foto: antes la sesion seguia esperando la foto y cualquier cosa que
    // escribiera despues le contestaba "Necesito una foto"
    if (estado === 'FOTO_WAIT') await clearSession();
    const serie = cb.replace('ficha_', '');
    const p = stock.find(s => s.numero_serie === serie);
    if (!p) { await tgSend(chatId, 'Producto no encontrado.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    const pmax  = precioMostrado(p.precio_max, 'n/n');
    const pmin  = precioMostrado(p.precio_min, 'n/n');
    const stk2  = Number(p.stock_actual) || 0;
    let msg = `📋 <b>${p.marca}${p.modelo ? ' '+p.modelo : ''}</b> — Detalle completo\n\n`;
    msg += `🏷️ Tipo: ${p.tipo||'n/n'}\n`;
    msg += `🔢 Serie: ${p.numero_serie||'n/n'}\n`;
    msg += `📐 Rodado: ${isEmpty(p.rodado)?'n/n':p.rodado} | Talle: ${isEmpty(p.talle)?'n/n':p.talle}\n`;
    msg += `🎨 Color: ${isEmpty(p.color)?'n/n':p.color}\n`;
    msg += `📍 Ubicación: ${p.ubicacion||'n/n'} | Stock: ${stk2} | ${p.estado_unidad||'n/n'}\n`;
    msg += `💰 Precio máx: ${pmax} | Mín: ${pmin}\n`;
    msg += `📦 Cod. proveedor: ${isEmpty(p.codigo_proveedor)?'n/n':p.codigo_proveedor}\n`;
    if (!isEmpty(p.ficha_tecnica)) {
      const fichaRaw = p.ficha_tecnica.length > 3000 ? p.ficha_tecnica.substring(0, 3000) + '...' : p.ficha_tecnica;
      const fichaItems = fichaRaw.split('\n').map(s => s.trim()).filter(Boolean);
      const fichaLista = fichaItems.map(i => i.startsWith('<b>') ? `• ${i}` : i).join('\n');
      msg += `\n📋 Ficha técnica:\n${fichaLista}`;
    } else {
      msg += `\n📋 Ficha técnica: n/n`;
    }
    const kbFicha = [];
    if (stk2 > 0) kbFicha.push([{ text: '⚡ Venta rápida', callback_data: `vrap_${p.numero_serie}` }, { text: '🧾 Con factura', callback_data: `vender_${p.numero_serie}` }]);
    kbFicha.push([{ text: p.foto_url ? '📷 Cambiar foto' : '📷 Agregar foto', callback_data: `foto_${p.numero_serie}` }]);
    kbFicha.push([{ text: '🔍 Buscar otro', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]);
    if (p.foto_url) {
      await tgPost('sendPhoto', { chat_id: chatId, photo: p.foto_url, caption: `${p.marca} ${p.modelo||''}`.trim() });
    }
    await tgSend(chatId, msg, kbFicha);
    return;
  }

  // ── Agregar/cambiar foto ──────────────────────────────────────────────────
  if (cb.startsWith('foto_')) {
    const serie = cb.slice(5);
    const p = stock.find(s => s.numero_serie === serie);
    if (!p) { await tgSend(chatId, 'Producto no encontrado.'); return; }
    await saveSession('FOTO_WAIT', { numero_serie: serie, marca: p.marca, modelo: p.modelo||'' });
    await tgSend(chatId, `📷 Mandame la foto para <b>${p.marca} ${p.modelo||''}</b> (${serie}):`,
      [[{ text: '❌ Cancelar', callback_data: `ficha_${serie}` }]]);
    return;
  }
  if (estado === 'FOTO_WAIT' && message && (message.photo || message.document)) {
    await conOperacion(userId, 'FOTO_WAIT', avisarOp, ({ datos: d }) => guardarFoto(d), { anotar: false });
    return;
  }
  async function guardarFoto({ numero_serie, marca, modelo }) {
    const fileId = message.photo
      ? message.photo[message.photo.length - 1].file_id
      : message.document.file_id;
    const mimeType = message.document?.mime_type || 'image/jpeg';
    const ext = mimeType.includes('png') ? 'png' : 'jpg';
    await tgSend(chatId, '⏳ Subiendo foto a Drive...');
    const fileInfo = await tgPost('getFile', { file_id: fileId });
    const filePath = fileInfo?.result?.file_path;
    // EN LA PLANILLA VA LA DE TELEGRAM (01/11/2026): la ficha la manda con sendPhoto, y Telegram no puede bajar una foto del link de Drive
    // (es una pagina, no una imagen): del 31/10 al 01/11 se guardaba el link y la foto dejaba de verse en la ficha. Drive queda de
    // respaldo (carpeta de fotos de productos) y el link se le muestra al subirla.
    let driveUrl = null;
    if (filePath) {
      const fileName = `producto_${numero_serie}_${Date.now()}.${ext}`;
      const { uploadToDrive } = require('./sheets');
      driveUrl = await uploadToDrive(bajarDeTelegram(filePath), fileName, mimeType);   // (la PROMESA de los bytes: si la bajada falla, uploadToDrive avisa que la foto no quedo en Drive y sigue)
    }
    // (ronda 12, punto 7 del revisor r12: un producto TOMADO -una venta a verificar, un movimiento a medio aprobar- no se toca, tampoco por la foto)
    const ok = await enFila(numero_serie, async () => { if (tomadoPor(numero_serie)) return 'tomado'; const l = await leerProducto(numero_serie); return l.falla ? (l.rota ? { rota: l.rota } : null) : l.p && upsertRow('STOCK', { numero_serie, foto_url: fileId, ultima_actualizacion: now() }, 'numero_serie', { esperar: true }); });
    if (ok === 'tomado') { await tgSend(chatId, `⏸️ No guardé la foto de <b>${numero_serie}</b>: tiene una venta a verificar o un movimiento a medio aprobar, y hasta que se resuelva no toco su fila. Probá de nuevo después.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    if (ok && ok.rota) { await tgSend(chatId, `❌ No pude guardar la foto de <b>${numero_serie}</b> porque ${ok.rota}: un admin tiene que arreglarla en la planilla. Probá de nuevo cuando esté arreglada.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    if (!ok) { await tgSend(chatId, `❌ No pude guardar la foto de <b>${numero_serie}</b> (no está en STOCK, o Google no contestó). Probá de nuevo.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    await tgSend(chatId,
      `✅ Foto guardada para <b>${marca} ${modelo}</b>.${driveUrl ? `\n🔗 <a href="${driveUrl}">Ver en Drive</a>` : ''}`,
      [[{ text: '📋 Ver detalle', callback_data: `ficha_${numero_serie}` }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
  }
  // solo mensajes: un boton (venta rapida, menu...) no tiene que caer aca
  if (estado === 'FOTO_WAIT' && message && !message.photo && !message.document) {
    await tgSend(chatId, '📷 Necesito una foto. Enviá la imagen del producto (foto o archivo).',
      [[{ text: '❌ Cancelar', callback_data: `ficha_${datos.numero_serie}` }]]);
    return;
  }

  // ── Venta rápida desde ficha de producto ──────────────────────────────────
  if (cb.startsWith('vrap_') && !cb.startsWith('vrap_ok')) {
    const serie = cb.slice(5);
    const p = cache.stock.find(p => p.numero_serie === serie);
    if (!p) { await tgSend(chatId, '❌ Producto no encontrado.'); return; }
    if (!disponible(p)) { await avisarSinStock(p); return; }
    const desc = [p.marca, p.modelo, p.rodado ? 'R'+p.rodado : '', p.talle ? 'T'+p.talle : '', p.color].filter(Boolean).join(' ');
    const precioSug = Number(p.precio_max) > 0 ? `$${Number(p.precio_max).toLocaleString('es-AR', { maximumFractionDigits: 0 })}` : 'sin precio cargado';
    await saveSession('VRAP_DATA', { numero_serie: serie, descripcion: desc, precio: Number(p.precio_max) || 0 });
    await tgSend(chatId,
      `⚡ <b>Venta rápida</b>\n📦 ${desc}\n💰 Precio sugerido: ${precioSug}\n\nMandá nombre y forma de pago separados por coma:\n<code>Juan Pérez, Efectivo</code>`,
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'VRAP_DATA' && text) {
    const parts = text.split(',').map(s => s.trim());
    if (parts.length < 2) { await tgSend(chatId, '❌ Mandá nombre y forma de pago separados por coma.\nEj: Juan Pérez, Efectivo'); return; }
    const nombre = parts[0];
    const forma_pago = parts.slice(1).join(', ');
    const precioStr = datos.precio > 0 ? `$${Number(datos.precio).toLocaleString('es-AR', { maximumFractionDigits: 0 })}` : 'sin precio';
    await saveSession('VRAP_CONF', { ...datos, nombre, forma_pago });
    await tgSend(chatId,
      `⚡ <b>Confirmar venta rápida:</b>\n\n📦 ${datos.descripcion}\n👤 ${nombre}\n💰 ${precioStr} — ${forma_pago}`,
      [[{ text: '✅ Confirmar', callback_data: `vrap_ok_${datos.numero_serie}` }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb.startsWith('vrap_ok')) {
    if (estado !== 'VRAP_CONF') { await avisarOp(textoExpirada(userId, 'VRAP_CONF', EXPIRADA_VENTA)); return; }
    // Stryker disable next-line StringLiteral: equivalente: con el boton viejo "vrap_ok" a secas, el slice da '' en lugar de null y la serie se compara con mismaSerie, que trata igual a los dos (String(x || ''))
    const serieFromCb = cb.startsWith('vrap_ok_') ? cb.slice(8) : null;
    const { numero_serie: serieSesion, descripcion } = datos;
    // Mismos cuidados que la venta con factura: boton de otra venta, unidad ya vendida, descontar antes de esperar
    if (serieFromCb && serieSesion && !mismaSerie(serieFromCb, serieSesion)) { await avisarOtraVenta(serieFromCb, descripcion); return; }
    await conOperacion(userId, 'VRAP_CONF', avisarOp, async (op) => {
      const { nombre, forma_pago, precio } = op.datos;
      const ventaTs = op.id('ts');
      const v = await venderEnFila(op, serieSesion || serieFromCb, 1, '❌ No se encontró el producto.');
      if (!v) return;
      const p = v.p;
      setTimeout(() => rebuildVistaBicis(), 2000);
      // un precio que no es positivo (un precio_max negativo cargado a mano en la planilla) no se registra: queda "sin precio"
      const precioStr = precio > 0 ? `$${Number(precio).toLocaleString('es-AR', { maximumFractionDigits: 0 })}` : 'sin precio';
      const detalle = `📦 ${descripcion}\n👤 ${nombre}\n💰 ${precioStr} — ${forma_pago}`;
      await cerrarVenta(op, v, [[hojaDeVentas(p), { fecha: ventaTs, nombre, descripcion, precio: precio > 0 ? conComa(precio) : '', forma_pago, operador: user.nombre, factura_realizada: '', id_operacion: op.idOp }, esEstaVenta(op.idOp, ventaTs, user.nombre, nombre, descripcion)]],
        detalle, null, `✅ <b>Venta rápida registrada</b>\n\n${detalle}`, [[{ text: '📦 Buscar otro', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
    }, { expirada: EXPIRADA_VENTA, cb });
    return;
  }

  // Fallback: búsqueda libre
  if (text && !cb) {
    const res = buscar(text);
    await clearSession();
    if (!res.length) {
      await tgSend(chatId, 'No entendí ese mensaje. Usá el menú 👇', mainMenu(rol));
    } else if (res.length === 1) {
      await showProdDetail(res[0]);
    } else {
      await showProdList(res, text);
    }
  }
}

module.exports = { processUpdate: atender(processUpdate) };   // (lib/atencion.js: la entrada de cada toque)
