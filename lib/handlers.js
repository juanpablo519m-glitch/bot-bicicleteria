'use strict';
const axios    = require('axios');
const FormData = require('form-data');
const { BOT_TOKEN, GROQ_KEY, ADMIN_ID, round5000 } = require('./config');
const { now, isEmpty, estaActivo, fuzzy, normalizarCampos } = require('./utils');
const { cache, refreshCache, appendRow, upsertRow, sortStock, syncVistaUbicacion, rebuildVistaBicis, calcularPrecios } = require('./sheets');
const { tgPost, tgSend, tgAnswer, mainMenu, rateLimit } = require('./telegram');

// Se puede vender / mostrar como opcion: con stock y sin marcar vendido o inactivo
const disponible = p => (Number(p.stock_actual) || 0) > 0 && !['vendido','inactivo'].includes((p.estado_unidad || '').toLowerCase());
const mismaSerie = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const esPendiente = m => String(m.estado || '').trim().toLowerCase() === 'pendiente';

async function processUpdate(update) {
  const usuarios    = cache.usuarios.filter(u => u.telegram_id);
  const sesiones    = cache.sesiones.filter(s => s.telegram_id);
  const stock       = cache.stock.filter(s => s.numero_serie || s.marca);
  const movPend     = cache.movimientos.filter(m => m.id_movimiento && m.estado === 'pendiente');
  const factPend    = cache.facturas.filter(f => f.id_factura && (f.factura_realizada === 'FALSE' || f.factura_realizada === false || f.factura_realizada === ''));

  let userId, chatId, text, cb, cbId, firstName, message;
  if (update.callback_query) {
    const q = update.callback_query;
    userId = String(q.from.id); chatId = String(q.message.chat.id);
    firstName = q.from.first_name || ''; cb = q.data || ''; cbId = q.id; text = ''; message = null;
  } else if (update.message) {
    const m = update.message;
    userId = String(m.from.id); chatId = String(m.chat.id);
    firstName = m.from.first_name || ''; text = m.text || ''; cb = ''; cbId = null; message = m;
  } else return;

  if (rateLimit(userId)) { console.warn('[rate-limit] bloqueado:', userId); return; }

  if (cbId) await tgAnswer(cbId);

  const findUser  = uid => usuarios.find(u => String(u.telegram_id) === String(uid)) || null;
  const findSesion= uid => {
    const todas = sesiones.filter(s => String(s.telegram_id) === String(uid));
    return todas.find(s => s.estado) || todas[todas.length - 1] || null;
  };
  // conAgotados: tambien los ACCESORIOS sin stock (para cargar la ENTRADA de uno agotado; antes no aparecia y no se podia).
  // Las bicis y los cuadros no: cada unidad tiene su serie y su fila, una vendida no vuelve por una entrada.
  const findProd  = (q, { conAgotados = false } = {}) => {
    const buscaCuadro = /cuadro/.test(q.toLowerCase());
    return stock.filter(p => {
      const esAccesorio = !['bicicleta', 'cuadro'].includes((p.tipo || '').toLowerCase());
      if (!disponible(p) && !(conAgotados && esAccesorio && (p.numero_serie || p.marca))) return false;
      const esCuadro = (p.tipo || '').toLowerCase() === 'cuadro';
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
    const sets = q.toLowerCase().split(/\s+/).filter(w => w.length > 2).map(w => findProd(w, op));
    if (!sets.length) return [];
    const comunes = sets[0].filter(p => sets.every(s => s.includes(p)));
    return comunes.length ? comunes : [...new Set(sets.flat())];
  };

  // Siguiente serie libre para ese tipo (B06 despues de B05...), contando TODO STOCK, vendidas incluidas
  const serieAuto = tipo => {
    const t = (tipo || '').toLowerCase();
    const prefix = t === 'bicicleta' ? 'B' : t === 'cuadro' ? 'C' : t === 'accesorio' ? 'A' : 'P';
    const existentes = cache.stock.filter(s => (s.numero_serie||'').toUpperCase().startsWith(prefix)).map(s => parseInt((s.numero_serie||'').slice(prefix.length))).filter(n => !isNaN(n));
    return prefix + String(existentes.length ? Math.max(...existentes) + 1 : 1).padStart(2, '0');
  };

  const showProdDetail = async (p) => {
    const stk = Number(p.stock_actual) || 0;
    const pmax = Number(p.precio_max) > 0 ? '$'+round5000(Number(p.precio_max)).toLocaleString('es-AR', { maximumFractionDigits: 0 }) : '-';
    const pmin = Number(p.precio_min) > 0 ? '$'+round5000(Number(p.precio_min)).toLocaleString('es-AR', { maximumFractionDigits: 0 }) : '-';
    let msg = `📦 <b>${p.marca}${p.modelo ? ' '+p.modelo : ''}</b>${isEmpty(p.rodado) ? '' : ' R'+p.rodado}\n`;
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
    const titulo = `${first.marca}${first.modelo ? ' '+first.modelo : ''}${isEmpty(first.rodado) ? '' : ' R'+first.rodado}`;
    variants.sort((a, b) => (Number(normalizarCampos(b).rodado) || 0) - (Number(normalizarCampos(a).rodado) || 0));
    const subGroups = {};
    variants.forEach(p => {
      const pN = normalizarCampos(p);
      const subKey = `${pN.rodado||''}|${(p.talle||'').toLowerCase()}|${(p.color||'').toLowerCase()}`;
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
      const totalStock = items.reduce((s, x) => s + (Number(x.stock_actual) || 1), 0);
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
      const { p, n } = variants[0];
      const nombre = `${p.marca}${n.modelo ? ' '+n.modelo : ''}${n.rodado ? ' R'+n.rodado : ''}`;
      const ubic = p.ubicacion || 'local';
      if (variants.length === 1) return [{ text: `${nombre} (${ubic})`, callback_data: `prod_${p.numero_serie}` }];
      const ubicaciones = [...new Set(variants.map(v => v.p.ubicacion || 'local'))];
      const ubicStr = ubicaciones.length === 1 ? ubicaciones[0] : ubicaciones.join('/');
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
  if (!user) { await tgSend(chatId, 'No estás registrado. Contactá al administrador.'); return; }
  if (!estaActivo(user)) { await tgSend(chatId, 'Tu cuenta está inactiva.'); return; }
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
      const audioResp = await axios.get(`https://api.telegram.org/file/bot${BOT_TOKEN}/${fp}`, { responseType: 'arraybuffer' });
      const fd = new FormData();
      fd.append('file', Buffer.from(audioResp.data), { filename: 'voice.ogg', contentType: 'audio/ogg' });
      fd.append('model', 'whisper-large-v3-turbo');
      fd.append('language', 'es');
      const tr = await axios.post('https://api.groq.com/openai/v1/audio/transcriptions', fd,
        { headers: { Authorization: `Bearer ${GROQ_KEY}`, ...fd.getHeaders() }, timeout: 30000 });
      text = tr.data?.text || '';
      if (!text) { await tgSend(chatId, '❌ No entendí el audio. Intentá escribir.'); return; }
      await tgSend(chatId, `🎤 Entendí: <i>"${text}"</i>`);
      const tl = text.toLowerCase().trim();
      if (/consultar|buscar|stock|ver stock/.test(tl)) { cb = 'stock'; text = ''; }
      else if (/movimiento|registrar|entrada|salida/.test(tl)) { cb = 'movimiento'; text = ''; }
      else if (/men[uú]|inicio|volver/.test(tl)) { cb = 'main_menu'; text = ''; }
      else if (/transferir|transferencia/.test(tl)) { cb = 'transf2'; text = ''; }
      else { cb = 'voice_search'; }
    } catch (e) { await tgSend(chatId, '❌ Error al transcribir: ' + e.message); return; }
  }

  const sesion = findSesion(userId);
  const estado = sesion?.estado || '';
  let datos = {};
  try { datos = sesion?.datos ? JSON.parse(sesion.datos) : {}; }
  catch (e) {
    // Si el JSON de la sesion se corrompe, el usuario pierde el estado de su flujo
    // (ej: a mitad de cargar un producto) y el bot responde raro. Dejar rastro.
    console.error(`[sesion] datos corruptos para ${userId}:`, e.message, '|', String(sesion?.datos).slice(0, 120));
  }

  const saveSession = (est, dat) =>
    upsertRow('SESIONES', { telegram_id: userId, estado: est, datos: JSON.stringify(dat || {}), ts: now() }, 'telegram_id');
  const clearSession = () => saveSession('', {});

  const avisarYaProcesado = mov => {
    const est = String(mov.estado || '').trim().toLowerCase();
    const quien = mov.nombre_aprobador ? ` por ${mov.nombre_aprobador}` : '';
    return tgSend(chatId, `⚠️ El movimiento <b>${mov.id_movimiento}</b> ${est ? 'ya fue ' + est + quien : 'ya no está pendiente'}. No se tocó nada.`,
      [[{ text: '📋 Ver pendientes', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
  };
  const avisarSinStock = p => tgSend(chatId,
    `❌ Sin stock: <b>${p.marca} ${p.modelo || ''}</b> (${p.numero_serie}) ya figura vendida o sin unidades. No registré ninguna venta.`,
    [[{ text: '🔍 Buscar otro', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
  // La venta abierta sigue en pie: se puede confirmar con su propio boton
  const avisarOtraVenta = (serieBoton, descAbierta) => tgSend(chatId,
    `⚠️ Ese botón es de una venta anterior (<b>${serieBoton}</b>). La venta abierta ahora es la de <b>${descAbierta || 'otro producto'}</b>: confirmala con su propio botón.`);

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
    const precioManual = precioRaw ? String(round5000(Number((precioRaw||'0').replace(/\./g,'').replace(',','.')))) : '0';
    const precio = preciosAuto ? String(preciosAuto.precio_max) : precioManual;
    const precioMin = preciosAuto ? String(preciosAuto.precio_min) : precioManual;
    const precioCosto = preciosAuto ? String(preciosAuto.costo) : '0';
    const cant = parseInt(cantidad);
    if (isNaN(cant) || cant <= 0) { await tgSend(chatId, 'La cantidad debe ser un número mayor a 0.'); return; }
    const id = serieInput || serieAuto(tipo);
    await saveSession('MOV_NUEVO_CONF', { id, auto: !serieInput, tipo, marca, modelo, precio: precio||'0', precioMin: precioMin||'0', precioCosto: precioCosto||'0', codigoProv, stMin: stMin||'1', rodado: rodado||'', talle: talle||'', color: color||'', cantidad: cant, referencia });
    const match = cache.stock.find(s =>
      (s.numero_serie||'').toLowerCase() === id.toLowerCase() &&
      (s.marca||'').toLowerCase() === marca.toLowerCase() &&
      (s.modelo||'').toLowerCase() === modelo.toLowerCase() &&
      (s.talle||'').toLowerCase() === (talle||'').toLowerCase() &&
      (s.color||'').toLowerCase() === (color||'').toLowerCase()
    );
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
        [[{ text: `🔄 Sumar ${cant} ud${cant>1?'s':''} al stock de ${match.numero_serie}`, callback_data: `movsum_${match.numero_serie}` }],
         // boton propio: con 'movnew_ok' se creaba el producto con la MISMA serie repetida
         [{ text: '➕ Crear con serie nueva (auto)', callback_data: 'movnew_auto' }],
         [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    } else {
      const precioInfo = preciosAuto
        ? `Costo: $${Number(precioCosto).toLocaleString('es-AR', { maximumFractionDigits: 0 })} | Máx: $${Number(precio).toLocaleString('es-AR', { maximumFractionDigits: 0 })} | Mín: $${Number(precioMin).toLocaleString('es-AR', { maximumFractionDigits: 0 })}\n<i>📋 ${preciosAuto.proveedor} — ${preciosAuto.detalle}</i>`
        : `Precio: $${precio||'0'}`;
      await tgSend(chatId,
        `📦 <b>Confirmar nuevo producto:</b>\nSerie: <b>${id}</b>${serieInput ? '' : ' (auto)'}\nTipo: ${tipo} | ${marca} ${modelo}${rodado ? ' R'+rodado : ''}${talle ? ' T'+talle : ''}${color ? ' '+color : ''}\n${precioInfo} | Stock mín: ${stMin||'1'}\n\n📥 Entrada: ${cant} unidades\nRef: ${referencia}`,
        [[{ text: '✅ Confirmar', callback_data: 'movnew_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    }
    return;
  }
  if (cb.startsWith('movsum_') && estado === 'MOV_NUEVO_CONF') {
    const d = datos; const t = now();
    const serieExist = cb.slice(7);
    await clearSession();
    const movId = `MOV-${Date.now()}`;
    await appendRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: movId, tipo: 'entrada', estado: 'pendiente', id_producto: serieExist, numero_serie: serieExist, cantidad: String(d.cantidad), descripcion_movimiento: `entrada ${d.cantidad}u ${serieExist}`, referencia_doc: d.referencia, hash_duplicado: `${serieExist}-entrada-${d.cantidad}-${d.referencia}`, telegram_id_operador: userId, nombre_operador: user.nombre, telegram_id_aprobador: '', nombre_aprobador: '', fecha_creacion: t, fecha_aprobacion: '', motivo_rechazo: '', notas_aprobador: '' });
    await tgSend(chatId, `✅ Entrada de <b>${d.cantidad}</b> ud${d.cantidad>1?'s':''} sumada al stock de <b>${serieExist}</b>.\nMovimiento <b>${movId}</b> enviado para aprobación.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
    for (const u of usuarios)
      if (['aprobador','administrador'].includes(u.rol) && String(u.telegram_id) !== userId && estaActivo(u))
        await tgSend(u.telegram_id, `⚠️ Entrada de stock de ${user.nombre}:\nProducto: ${serieExist} ${d.marca} ${d.modelo}\nCantidad: ${d.cantidad}\nRef: ${d.referencia}`, [[{ text: '✅ Ver pendientes', callback_data: 'pendientes' }]]);
    return;
  }
  if ((cb === 'movnew_ok' || cb === 'movnew_auto') && estado === 'MOV_NUEVO_CONF') {
    const d = { ...datos }; const t = now(); const movId = `MOV-${Date.now()}`;
    // La serie automatica se calcula recien ahora: si otro dio de alta algo mientras tanto, no se repite
    if (cb === 'movnew_auto' || d.auto) d.id = serieAuto(d.tipo);
    if (cache.stock.some(s => mismaSerie(s.numero_serie, d.id))) {
      await tgSend(chatId, `❌ El número de serie <code>${d.id}</code> ya existe en STOCK. Cada unidad va con su propia serie.`,
        [[{ text: '➕ Crear con serie nueva (auto)', callback_data: 'movnew_auto' }], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
      return;
    }
    const refProd = d.codigoProv ? cache.stock.find(s => s.codigo_proveedor && s.codigo_proveedor.toLowerCase() === d.codigoProv.toLowerCase() && (s.ficha_tecnica || s.foto_url)) : null;
    await appendRow('STOCK', { tipo: d.tipo, marca: d.marca, modelo: d.modelo, numero_serie: d.id, ubicacion: 'local', stock_actual: '0', stock_minimo: d.stMin, estado_unidad: 'disponible', precio_costo: d.precioCosto||'0', precio_max: d.precio, precio_min: d.precioMin||d.precio, rodado: d.rodado, talle: d.talle||'', fecha_ingreso: t, ultima_actualizacion: t, ficha_tecnica: refProd?.ficha_tecnica||'', foto_url: refProd?.foto_url||'', color: d.color||'', codigo_proveedor: d.codigoProv||'' });
    await appendRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: movId, tipo: 'entrada', estado: 'pendiente', id_producto: d.id, numero_serie: d.id, cantidad: d.cantidad, descripcion_movimiento: `entrada ${d.cantidad}u ${d.id}`, referencia_doc: d.referencia, hash_duplicado: `${d.id}-entrada-${d.cantidad}-${d.referencia}`, telegram_id_operador: userId, nombre_operador: user.nombre, telegram_id_aprobador: '', nombre_aprobador: '', fecha_creacion: t, fecha_aprobacion: '', motivo_rechazo: '', notas_aprobador: '' });
    await clearSession();
    await tgSend(chatId, `✅ Producto <b>${d.id}</b> creado y movimiento <b>${movId}</b> enviado para aprobación.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
    setTimeout(() => sortStock(), 2000);
    for (const u of usuarios)
      if (['aprobador','administrador'].includes(u.rol) && String(u.telegram_id) !== userId && estaActivo(u))
        await tgSend(u.telegram_id, `⚠️ Nuevo producto + entrada de ${user.nombre}:\nProducto: ${d.id} ${d.marca} ${d.modelo}${d.talle?' T'+d.talle:''}${d.color?' '+d.color:''}\nCantidad: ${d.cantidad}\nRef: ${d.referencia}`, [[{ text: '✅ Ver pendientes', callback_data: 'pendientes' }]]);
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
  if (cb === 'transf_ok' && estado === 'MOV_TRANSF_CONF') {
    // Solo por numero_serie: STOCK no tiene id_producto (con esa clave se transferia el primer producto de la lista)
    const ok = await upsertRow('STOCK', { numero_serie: datos.numero_serie, ubicacion: datos.destino, ultima_actualizacion: now() }, 'numero_serie');
    await clearSession();
    if (!ok) { await tgSend(chatId, '❌ No encontré ese producto en STOCK (sin número de serie o ya no está). No se transfirió nada.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    setTimeout(() => rebuildVistaBicis(), 2000);
    await tgSend(chatId, `✅ <b>${datos.marca} ${datos.modelo}</b> transferido a <b>${datos.destino}</b>.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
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
  if (cb === 'mov_ok' && estado === 'MOV_CONF') {
    const d = datos; const movId = `MOV-${Date.now()}`;
    await clearSession();
    await appendRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: movId, tipo: d.tipo, estado: 'pendiente', id_producto: d.id_producto||'', numero_serie: d.numero_serie||'', cantidad: d.cantidad, descripcion_movimiento: `${d.tipo} ${d.cantidad}u ${d.numero_serie||d.id_producto}`, referencia_doc: d.referencia, hash_duplicado: `${d.numero_serie||d.id_producto}-${d.tipo}-${d.cantidad}-${d.referencia}`, telegram_id_operador: userId, nombre_operador: user.nombre, telegram_id_aprobador: '', nombre_aprobador: '', fecha_creacion: now(), fecha_aprobacion: '', motivo_rechazo: '', notas_aprobador: '' });
    await tgSend(chatId, `✅ Movimiento <b>${movId}</b> enviado para aprobación.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
    for (const u of usuarios)
      if (['aprobador','administrador'].includes(u.rol) && String(u.telegram_id) !== userId && estaActivo(u))
        await tgSend(u.telegram_id, `⚠️ Nuevo movimiento de ${user.nombre}:\n${d.tipo} ${d.cantidad}x ${d.id_producto}\nRef: ${d.referencia}`, [[{ text: '✅ Ver pendientes', callback_data: 'pendientes' }]]);
    return;
  }

  // ── Pendientes ─────────────────────────────────────────────────────────────
  if (cb === 'pendientes') {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    if (!movPend.length && !factPend.length) { await tgSend(chatId, '✅ No hay pendientes.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); await clearSession(); return; }
    for (const mov of movPend.slice(0, 5))
      await tgSend(chatId, `📋 <b>Movimiento pendiente</b>\n\nID: ${mov.id_movimiento}\nTipo: ${mov.tipo}\nProducto: ${mov.id_producto}\nCantidad: ${mov.cantidad}\nRef: ${mov.referencia_doc}\nOperador: ${mov.nombre_operador}`,
        [[{ text: '✅ Aprobar', callback_data: `apr_${mov.id_movimiento}` }, { text: '❌ Rechazar', callback_data: `rej_${mov.id_movimiento}` }]]);
    for (const f of factPend.slice(0, 5))
      await tgSend(chatId, `🧾 <b>Factura pendiente</b>\n\nCliente: ${f.nombre}\nDomicilio: ${f.domicilio}\nDNI/CUIT: ${f.dni_cuit}\nTipo: ${f.tipo}\nDescripción: ${f.descripcion_producto}\nPrecio: $${f.precio_venta}\nFecha: ${(f.fecha||'').substring(0,10)}`,
        [[{ text: '✅ Datos OK', callback_data: `factok_${f.id_factura}` }]]);
    const extra = (movPend.length > 5 ? movPend.length - 5 : 0) + (factPend.length > 5 ? factPend.length - 5 : 0);
    if (extra > 0) await tgSend(chatId, `... y ${extra} más en la planilla.`);
    return;
  }

  // ── Aprobar movimiento ─────────────────────────────────────────────────────
  if (cb.startsWith('apr_')) {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    const movId = cb.slice(4);
    const mov   = cache.movimientos.find(m => m.id_movimiento === movId);
    if (!mov) { await tgSend(chatId, 'Movimiento no encontrado.'); await clearSession(); return; }
    // Boton viejo o dos admins a la vez: antes se volvia a sumar el stock (o se aprobaba uno ya rechazado)
    if (!esPendiente(mov)) { await avisarYaProcesado(mov); return; }
    // Por numero_serie: STOCK no tiene columna id_producto. Si no esta, NO se aprueba (antes quedaba
    // "aprobado" y decia "Stock actualizado" sin haber tocado nada).
    const serieMov = mov.numero_serie || mov.id_producto;
    const prod = serieMov ? cache.stock.find(p => p.numero_serie && mismaSerie(p.numero_serie, serieMov)) : null;
    if (!prod) {
      await tgSend(chatId, `❌ No encontré el producto <b>${serieMov || '(sin número de serie)'}</b> en STOCK, así que no aprobé el movimiento <b>${movId}</b>: sigue pendiente. Revisá el número de serie en la planilla.`,
        [[{ text: '📋 Ver más', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
      return;
    }
    // Sin ningun await entre el chequeo de arriba y marcarlo aprobado en el cache: un segundo toque ya lo ve aprobado
    const fechaApr = now();
    let nuevoStock = parseInt(prod.stock_actual) || 0;
    if (mov.tipo === 'entrada') nuevoStock += parseInt(mov.cantidad) || 0;
    else if (mov.tipo === 'salida') nuevoStock -= parseInt(mov.cantidad) || 0;
    if (nuevoStock < 0) nuevoStock = 0;
    const nuevoEstado = nuevoStock === 0 ? 'vendido' : (nuevoStock > 0 && (prod.estado_unidad||'').toLowerCase() === 'vendido' ? 'disponible' : prod.estado_unidad || 'disponible');
    await upsertRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: movId, estado: 'aprobado', telegram_id_aprobador: userId, nombre_aprobador: user.nombre, fecha_aprobacion: fechaApr, motivo_rechazo: '', notas_aprobador: '' }, 'id_movimiento');
    await upsertRow('STOCK', { numero_serie: prod.numero_serie, stock_actual: String(nuevoStock), estado_unidad: nuevoEstado, ultima_actualizacion: fechaApr }, 'numero_serie');
    await appendRow('HISTORIAL', { id_movimiento: movId, tipo: mov.tipo, estado: 'aprobado', id_producto: mov.id_producto || mov.numero_serie, cantidad: mov.cantidad, referencia_doc: mov.referencia_doc, telegram_id_operador: mov.telegram_id_operador, nombre_operador: mov.nombre_operador, telegram_id_aprobador: userId, nombre_aprobador: user.nombre, fecha_creacion: mov.fecha_creacion, fecha_aprobacion: fechaApr, motivo_rechazo: '', notas_aprobador: '' });
    setTimeout(() => rebuildVistaBicis(), 2000);
    await clearSession();
    await tgSend(chatId, `✅ Movimiento <b>${movId}</b> aprobado.\nStock actualizado.`, [[{ text: '📋 Ver más', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
    if (mov.telegram_id_operador) await tgSend(mov.telegram_id_operador, `✅ Tu movimiento <b>${movId}</b> fue aprobado por ${user.nombre}.`);
    return;
  }

  // ── Rechazar movimiento ────────────────────────────────────────────────────
  if (cb.startsWith('rej_')) {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    const mov = cache.movimientos.find(m => m.id_movimiento === cb.slice(4));
    if (!mov) { await tgSend(chatId, 'Movimiento no encontrado.'); await clearSession(); return; }
    // Uno ya aprobado no se rechaza: el stock ya cambio y quedaba "rechazado" con el stock sumado
    if (!esPendiente(mov)) { await avisarYaProcesado(mov); return; }
    await saveSession('WAIT_REJ', { movId: mov.id_movimiento });
    await tgSend(chatId, 'Motivo del rechazo:', [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (estado === 'WAIT_REJ' && text) {
    const movId = datos.movId;
    const mov   = cache.movimientos.find(m => m.id_movimiento === movId);
    // Mientras escribia el motivo, otro admin lo pudo haber aprobado
    if (!mov || !esPendiente(mov)) { await clearSession(); if (mov) await avisarYaProcesado(mov); else await tgSend(chatId, 'Movimiento no encontrado.'); return; }
    const fechaRej = now();
    await upsertRow('MOVIMIENTOS_PENDIENTES', { id_movimiento: movId, estado: 'rechazado', telegram_id_aprobador: userId, nombre_aprobador: user.nombre, fecha_aprobacion: fechaRej, motivo_rechazo: text, notas_aprobador: '' }, 'id_movimiento');
    await appendRow('HISTORIAL', { id_movimiento: movId, tipo: mov?.tipo||'', estado: 'rechazado', id_producto: mov?.id_producto||'', cantidad: mov?.cantidad||'', referencia_doc: mov?.referencia_doc||'', telegram_id_operador: mov?.telegram_id_operador||'', nombre_operador: mov?.nombre_operador||'', telegram_id_aprobador: userId, nombre_aprobador: user.nombre, fecha_creacion: mov?.fecha_creacion||'', fecha_aprobacion: fechaRej, motivo_rechazo: text, notas_aprobador: '' });
    await clearSession();
    await tgSend(chatId, `❌ Movimiento <b>${movId}</b> rechazado.`, [[{ text: '📋 Ver más', callback_data: 'pendientes' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
    if (mov?.telegram_id_operador) await tgSend(mov.telegram_id_operador, `❌ Tu movimiento <b>${movId}</b> fue rechazado por ${user.nombre}.\nMotivo: ${text}`);
    return;
  }

  // ── Facturas pendientes ────────────────────────────────────────────────────
  if (cb === 'fact_pend') {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    if (!factPend.length) { await tgSend(chatId, '✅ No hay facturas pendientes.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); await clearSession(); return; }
    for (const f of factPend.slice(0, 5))
      await tgSend(chatId, `🧾 <b>Factura pendiente</b>\n\nCliente: ${f.nombre}\nDomicilio: ${f.domicilio}\nDNI/CUIT: ${f.dni_cuit}\nTipo: ${f.tipo}\nDescripción: ${f.descripcion_producto}\nPrecio: $${f.precio_venta}\nFecha: ${(f.fecha||'').substring(0,10)}`,
        [[{ text: '✅ Datos OK', callback_data: `factok_${f.id_factura}` }]]);
    if (factPend.length > 5) await tgSend(chatId, `... y ${factPend.length - 5} más en la planilla.`);
    return;
  }
  if (cb.startsWith('factok_')) {
    if (!['aprobador','administrador'].includes(rol)) { await tgSend(chatId, 'Sin permiso.'); return; }
    const facId = cb.slice(7);
    const ok = await upsertRow('FACTURAS', { id_factura: facId, factura_realizada: 'SI' }, 'id_factura');
    await clearSession();
    if (!ok) { await tgSend(chatId, `❌ No encontré la factura <b>${facId}</b> en la planilla. No se marcó nada.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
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
    const p = text.split(',').map(x => x.trim());
    if (p.length < 6) { await tgSend(chatId, 'Faltan datos. Mandá al menos los 6 campos separados por coma:\n<code>Nombre, Domicilio, DNI/CUIT, Tipo, Descripción, Precio</code>'); return; }
    const dniIdx = p.findIndex(x => /^\d{2}-\d{7,8}-\d$/.test(x.replace(/\s/g,'')) || /^\d{7,8}$/.test(x.replace(/\s/g,'')));
    let nombre, domicilio, dni_cuit, tipo, descripcion, precioRaw, mail, telefono;
    if (dniIdx >= 2) {
      nombre = p.slice(0, dniIdx - 1).join(', ');
      domicilio = p[dniIdx - 1];
      dni_cuit = p[dniIdx];
      tipo = p[dniIdx + 1] || '';
      descripcion = p[dniIdx + 2] || '';
      precioRaw = p[dniIdx + 3] || '0';
      mail = p[dniIdx + 4] || '';
      telefono = p[dniIdx + 5] || '';
    } else {
      [nombre, domicilio, dni_cuit, tipo, descripcion, precioRaw] = p;
      mail = p[6] || ''; telefono = p[7] || '';
    }
    const precio     = (precioRaw||'0').trim().replace(/\./g,'').replace(',','.');
    if (isNaN(Number(precio)) || Number(precio) < 0) { await tgSend(chatId, '❌ El precio no es válido. Usá solo números (ej: 150000). Reintentá.'); return; }
    const tipoUpper  = (tipo||'').toUpperCase();
    if (!['A','B','C'].includes(tipoUpper)) { await tgSend(chatId, 'El tipo debe ser A, B o C. Reintentá.'); return; }
    await saveSession('FACT_CONF', { nombre, domicilio, dni_cuit, tipo: tipoUpper, descripcion, precio, mail, telefono });
    await tgSend(chatId,
      `🧾 <b>Confirmar datos:</b>\nCliente: ${nombre}\nDomicilio: ${domicilio}\nDNI/CUIT: ${dni_cuit}\nTipo: ${tipoUpper}\nDescripción: ${descripcion}\nPrecio: $${precio}` +
      (mail ? `\nMail: ${mail}` : '') + (telefono ? `\nTeléfono: ${telefono}` : ''),
      [[{ text: '✅ Confirmar', callback_data: 'fact_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'fact_ok' && estado === 'FACT_CONF') {
    const d = datos;
    await clearSession();
    await appendRow('FACTURAS', { id_factura: `FAC-${Date.now()}`, nombre: d.nombre, domicilio: d.domicilio, dni_cuit: d.dni_cuit, tipo: d.tipo, descripcion_producto: d.descripcion, precio_venta: d.precio, fecha: now(), forma_pago: '', numero_serie: '', factura_realizada: '', mail: d.mail||'', telefono: d.telefono||'' });
    await tgSend(chatId, '✅ Datos de factura guardados. Revisá la hoja FACTURAS en Google Sheets.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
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
  if (estado === 'ADM_USER' && text) {
    const parts = text.split(',').map(p => p.trim());
    if (parts.length < 3) { await tgSend(chatId, 'Formato: ID,nombre,rol'); return; }
    const [nId, nNombre, nRol] = parts;
    if (!['operador','aprobador','administrador'].includes(nRol)) { await tgSend(chatId, '❌ Rol inválido. Usá: operador / aprobador / administrador'); return; }
    if (findUser(nId)) { await tgSend(chatId, `Ya existe ID ${nId}.`); await clearSession(); return; }
    await appendRow('USUARIOS', { telegram_id: nId, nombre: nNombre, rol: nRol, activo: 'TRUE', fecha_alta: now() });
    await clearSession();
    await tgSend(chatId, `✅ Usuario ${nNombre} (${nRol}) agregado.`, [[{ text: '⚙️ Admin', callback_data: 'admin' }]]);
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
    const lineas = text.split('\n').map(l => l.trim()).filter(Boolean);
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
      if (p[idx] && !/^\d+$/.test(p[idx]) && /^\d+$/.test(p[idx + 1] || '')) idx++;
      const cantidad = parseInt(p[idx++]) || 1;
      const precioRaw = (p[idx++] || '0').replace(/\./g, '').replace(',', '.');
      const precio_unitario = precioRaw || '0';
      const rodado = p[idx++] || '';
      productos.push({ tipo, marca, modelo, cantidad, precio_unitario, rodado });
    }
    if (!productos.length) {
      await tgSend(chatId, '❌ No pude leer los productos. Revisá el formato:\n<code>Tipo, Marca, Modelo, Cantidad, Precio, Rodado</code>\nUn producto por línea.');
      return;
    }
    let resumen = `📦 <b>${productos.length} producto(s) a cargar:</b>\n\n`;
    productos.forEach((p, i) => { resumen += `${i+1}. <b>${p.marca} ${p.modelo}</b> (${p.tipo})${p.rodado ? ' R'+p.rodado : ''}\n   ${p.cantidad}u × $${p.precio_unitario}\n\n`; });
    if (resumen.length > 3800) resumen = resumen.substring(0, 3800) + '\n<i>...y más</i>\n\n';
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
    const fileUrl  = `https://api.telegram.org/file/bot${BOT_TOKEN}/${filePath}`;
    const mimeType = isPhoto ? 'image/jpeg' : (message.document.mime_type || 'application/pdf');
    const ext      = isPhoto ? 'jpg' : (filePath.split('.').pop() || 'pdf');
    const fileName = `factura_${now().replace(/\//g,'-').replace(/ /g,'_').replace(/:/g,'')}.${ext}`;
    const ocrPrompt = 'Analizá esta factura de proveedor. Extraé TODOS los productos/artículos. Devolvé SOLO un JSON array sin markdown ni texto extra: [{"tipo":"bicicleta","marca":"","modelo":"","cantidad":1,"precio_unitario":"0","rodado":""}]. Tipos: bicicleta, cuadro, accesorio, otro. rodado: número para bicis/cuadros (ej 26, 29), vacío para accesorios.';
    const groqBody = { model: 'meta-llama/llama-4-scout-17b-16e-instruct', messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: fileUrl } }, { type: 'text', text: ocrPrompt }] }], max_tokens: 1000 };
    const [ocrRes, driveRes] = await Promise.allSettled([
      axios.post('https://api.groq.com/openai/v1/chat/completions', groqBody, { headers: { Authorization: `Bearer ${GROQ_KEY}`, 'Content-Type': 'application/json' } }),
      // uploadToDrive imported via sheets module
      require('./sheets').uploadToDrive(fileUrl, fileName, mimeType),
    ]);
    if (ocrRes.status === 'rejected') { await tgSend(chatId, '❌ Error IA: ' + ocrRes.reason.message); await clearSession(); return; }
    const rawText = ocrRes.value.data.choices?.[0]?.message?.content || '[]';
    const driveUrl = driveRes.status === 'fulfilled' ? driveRes.value : null;
    let productos = [];
    try { const s = rawText.indexOf('['); const e = rawText.lastIndexOf(']'); if (s !== -1 && e !== -1) productos = JSON.parse(rawText.slice(s, e+1)); }
    catch (e) {
      // Sin esto, un OCR que devuelve JSON malformado deja la lista vacia y el
      // usuario ve "no se detectaron productos" sin forma de saber por que
      console.error('[ocr] JSON de productos malformado:', e.message, '| raw:', rawText.slice(0, 200));
    }
    if (!productos.length) { await tgSend(chatId, '❌ No pude detectar productos. Intentá con una foto más nítida.'); await clearSession(); return; }
    let resumen = `📦 <b>Detecté ${productos.length} producto(s):</b>\n\n`;
    productos.forEach((p, i) => { resumen += `${i+1}. <b>${p.marca} ${p.modelo}</b> (${p.tipo})${p.rodado ? ' R'+p.rodado : ''}\n   ${p.cantidad}u × $${p.precio_unitario}\n\n`; });
    if (resumen.length > 3700) resumen = resumen.substring(0, 3700) + '\n<i>...y más</i>\n\n';
    resumen += '¿Dónde ingresan estos productos?';
    if (driveUrl) resumen += `\n\n💾 <a href="${driveUrl}">Factura guardada en Drive</a>`;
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
    productos.forEach((p, i) => { conf += `${i+1}. ${p.marca} ${p.modelo} × ${p.cantidad}\n`; });
    conf += '\n¿Guardamos en la hoja de Compras para revisión?';
    await tgSend(chatId, conf, [[{ text: '✅ Guardar en Compras', callback_data: 'fprov_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'fprov_ok' && estado === 'FACT_PROV_CONF') {
    const { productos, ubicacion, driveUrl } = datos; const t = now();
    await clearSession();
    for (const p of productos)
      await appendRow('COMPRAS', { fecha: t, tipo: p.tipo, marca: p.marca||'', modelo: p.modelo||'', cantidad: String(p.cantidad||1), precio_unitario: p.precio_unitario||'0', rodado: p.rodado||'', ubicacion, estado: 'pendiente', foto_drive: driveUrl||'' });
    let confMsg = `✅ <b>${productos.length} producto(s)</b> guardados en la hoja <b>COMPRAS</b>. Revisalos y pasalos al stock cuando quieras.`;
    if (driveUrl) confMsg += `\n💾 <a href="${driveUrl}">Ver factura en Drive</a>`;
    await tgSend(chatId, confMsg, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
    return;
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
      (cat === '' || (p.tipo||'').toLowerCase() === cat) &&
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
  if (cb === 't2_ok' && estado === 'TRANSF2_CONF') {
    const { numero_serie, marca, modelo, rodado, destino } = datos;
    const ok = await upsertRow('STOCK', { numero_serie, ubicacion: destino, ultima_actualizacion: now() }, 'numero_serie');
    await clearSession();
    if (!ok) { await tgSend(chatId, '❌ No encontré ese producto en STOCK (sin número de serie o ya no está). No se transfirió nada.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    setTimeout(() => rebuildVistaBicis(), 2000);
    await tgSend(chatId,
      `✅ <b>${marca} ${modelo}${rodado ? ' R'+rodado : ''}</b> transferido a <b>${destino}</b>.`,
      [[{ text: '🔄 Otra transferencia', callback_data: 'transf2' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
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
    await tgSend(chatId, `📦 <b>${ref.marca} ${ref.modelo||''}${isEmpty(refN.rodado)?'':' R'+refN.rodado}${colorStr}</b> — ${units.length} unidades\nElegí cuál:`, kb);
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
    const parts = text.split(',').map(p => p.trim()).filter(Boolean);
    if (parts.length < 4) {
      await tgSend(chatId, '❌ Faltan datos. Necesito: Nombre cliente, Descripción, Precio, Forma de pago');
      return;
    }
    const [nombre, descripcion, precioRawVr, ...restVr] = parts;
    const forma_pago = restVr.join(', ');
    const precio = (precioRawVr||'0').replace(/\./g,'').replace(',','.');
    if (isNaN(Number(precio)) || Number(precio) < 0) { await tgSend(chatId, '❌ El precio no es válido. Usá solo números (ej: 15000). Reintentá.'); return; }
    const { tipo } = datos;
    await saveSession('VR_CONF', { tipo, nombre, descripcion, precio, forma_pago });
    await tgSend(chatId,
      `💰 <b>Confirmar venta:</b>\n\n` +
      `👤 ${nombre}\n📦 ${descripcion}\n💵 $${precio} — ${forma_pago}`,
      [[{ text: '✅ Confirmar', callback_data: 'vr_ok' }, { text: '✏️ Editar', callback_data: 'vr_edit' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'vr_edit' && estado === 'VR_CONF') {
    // Pide los mismos 4 datos que lee VR_DATA: antes pedia 3 (sin el nombre) y se corria todo un lugar
    const { tipo, nombre, descripcion, precio, forma_pago } = datos;
    await saveSession('VR_DATA', { tipo });
    await tgSend(chatId,
      `✏️ <b>Editar venta</b>\n\nMandame los datos separados por coma:\n` +
      `<code>Nombre cliente, Descripción, Precio, Forma de pago</code>\n\n` +
      `<i>Datos anteriores:</i>\n<code>${nombre}, ${descripcion}, ${precio}, ${forma_pago}</code>`,
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb === 'vr_ok' && estado === 'VR_CONF') {
    const { tipo, nombre, descripcion, precio, forma_pago } = datos;
    const sheet = tipo === 'accesorio' ? 'VENTAS_ACCESORIOS' : 'VENTAS_BICICLETAS';
    await clearSession();
    await appendRow(sheet, { fecha: now(), nombre, descripcion, precio, forma_pago, operador: user.nombre, factura_realizada: '' });
    await tgSend(chatId,
      `✅ <b>Venta registrada</b>\n👤 ${nombre}\n📦 ${descripcion}\n💵 $${precio} — ${forma_pago}`,
      [[{ text: '💰 Otra venta', callback_data: 'venta_rapida' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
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
    const parts = text.split(',').map(l => l.trim());
    if (parts.length < 6) {
      await tgSend(chatId, '❌ Faltan datos. Mandame al menos los 6 separados por coma:\nNombre, Domicilio, DNI/CUIT, Tipo (A/B/C), Precio, Forma de pago');
      return;
    }
    const dniIdx2 = parts.findIndex(x => /^\d{2}-\d{7,8}-\d$/.test(x.replace(/\s/g,'')) || /^\d{7,8}$/.test(x.replace(/\s/g,'')));
    let nombre, domicilio, dni_cuit, tipoRaw, precioRaw, forma_pago, mail, telefono;
    if (dniIdx2 >= 2) {
      nombre = parts.slice(0, dniIdx2 - 1).join(', ');
      domicilio = parts[dniIdx2 - 1];
      dni_cuit = parts[dniIdx2];
      tipoRaw = parts[dniIdx2 + 1] || '';
      precioRaw = parts[dniIdx2 + 2] || '0';
      forma_pago = parts[dniIdx2 + 3] || '';
      mail = parts[dniIdx2 + 4] || '';
      telefono = parts[dniIdx2 + 5] || '';
    } else {
      [nombre, domicilio, dni_cuit, tipoRaw, precioRaw, forma_pago] = parts;
      mail = parts[6] || ''; telefono = parts[7] || '';
    }
    const tipo = tipoRaw.toUpperCase();
    if (!['A','B','C'].includes(tipo)) { await tgSend(chatId, '❌ El tipo de factura debe ser A, B o C. Reintentá.'); return; }
    const precio = (precioRaw||'0').trim().replace(/\./g,'').replace(',','.');
    if (isNaN(Number(precio)) || Number(precio) < 0) { await tgSend(chatId, '❌ El precio no es válido. Usá solo números (ej: 280000). Reintentá.'); return; }
    await saveSession('VENTA_CONF', { ...datos, nombre, domicilio, dni_cuit, tipo, precio, forma_pago, mail, telefono });
    await tgSend(chatId,
      `💰 <b>Confirmar venta:</b>\n\n` +
      `📦 ${datos.descripcion}\n` +
      `👤 ${nombre}\n` +
      `🏠 ${domicilio}\n` +
      `🪪 ${dni_cuit}\n` +
      `🧾 Factura tipo ${tipo}\n` +
      `💵 $${precio} — ${forma_pago}` +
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
      `<i>Datos anteriores:</i>\n<code>${nombre}, ${domicilio}, ${dni_cuit}, ${tipo}, ${precio}, ${forma_pago}, ${mail||''}, ${telefono||''}</code>`,
      [[{ text: '❌ Cancelar', callback_data: 'main_menu' }]]);
    return;
  }
  if (cb.startsWith('venta_ok')) {
    if (estado !== 'VENTA_CONF') {
      await tgSend(chatId, '⚠️ Esta confirmación ya fue procesada o expiró. Iniciá la venta de nuevo.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
      return;
    }
    const serieFromCb = cb.startsWith('venta_ok_') ? cb.slice(9) : null;
    const { numero_serie: serieSesion, descripcion, nombre, domicilio, dni_cuit, tipo, precio, forma_pago, mail, telefono } = datos;
    // El "Confirmar" de una venta anterior: antes vendia ESE producto con los datos del cliente de la venta abierta
    if (serieFromCb && serieSesion && !mismaSerie(serieFromCb, serieSesion)) { await avisarOtraVenta(serieFromCb, descripcion); return; }
    const numero_serie = serieSesion || serieFromCb;
    const p = cache.stock.find(p => mismaSerie(p.numero_serie, numero_serie));
    if (!p) { await tgSend(chatId, '❌ No se encontró el producto en stock. Recargá los datos e intentá de nuevo.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); await clearSession(); return; }
    // Otro la vendio mientras tanto (o es un boton viejo): no se vende dos veces la misma unidad
    if (!disponible(p)) { await clearSession(); await avisarSinStock(p); return; }
    // Descontar en el cache ANTES de cualquier await: una segunda venta simultanea ya ve el stock nuevo
    const newStock = Math.max(0, (Number(p.stock_actual) || 0) - 1);
    const ventaTs = now();
    await upsertRow('STOCK', { numero_serie: p.numero_serie, stock_actual: String(newStock), estado_unidad: newStock === 0 ? 'vendido' : (p.estado_unidad || 'disponible'), ultima_actualizacion: ventaTs }, 'numero_serie');
    await clearSession();
    await appendRow('FACTURAS', { id_factura: `FAC-${Date.now()}`, nombre, domicilio, dni_cuit, tipo, descripcion_producto: descripcion, precio_venta: precio, fecha: ventaTs, factura_realizada: '', forma_pago, numero_serie: p.numero_serie, mail: mail||'', telefono: telefono||'' });
    const tipoProdFac = (p.tipo||'').toLowerCase();
    const hojaFac = (tipoProdFac.includes('bici') || tipoProdFac.includes('cuadro')) ? 'VENTAS_BICICLETAS' : 'VENTAS_ACCESORIOS';
    await appendRow(hojaFac, { fecha: ventaTs, nombre, descripcion, precio, forma_pago, operador: user.nombre, factura_realizada: '' });
    setTimeout(() => rebuildVistaBicis(), 2000);
    await tgSend(chatId,
      `✅ <b>Venta registrada</b>\n\n📦 ${descripcion}\n👤 ${nombre}\n💵 $${precio} — ${forma_pago}\n\n📋 Factura pendiente en Google Sheets.`,
      [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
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
    const pmax  = Number(p.precio_max) > 0 ? '$'+round5000(Number(p.precio_max)).toLocaleString('es-AR', { maximumFractionDigits: 0 }) : 'n/n';
    const pmin  = Number(p.precio_min) > 0 ? '$'+round5000(Number(p.precio_min)).toLocaleString('es-AR', { maximumFractionDigits: 0 }) : 'n/n';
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
    const { numero_serie, marca, modelo } = datos;
    const fileId = message.photo
      ? message.photo[message.photo.length - 1].file_id
      : message.document.file_id;
    const mimeType = message.document?.mime_type || 'image/jpeg';
    const ext = mimeType.includes('png') ? 'png' : 'jpg';
    await tgSend(chatId, '⏳ Subiendo foto a Drive...');
    const fileInfo = await tgPost('getFile', { file_id: fileId });
    const filePath = fileInfo?.result?.file_path;
    const tgUrl = filePath ? `https://api.telegram.org/file/bot${BOT_TOKEN}/${filePath}` : null;
    // EN LA PLANILLA VA LA DE TELEGRAM (01/11/2026): la ficha la manda con sendPhoto, y Telegram no puede bajar una foto del link de Drive
    // (es una pagina, no una imagen): del 31/10 al 01/11 se guardaba el link y la foto dejaba de verse en la ficha. Drive queda de
    // respaldo (carpeta de fotos de productos) y el link se le muestra al subirla.
    let driveUrl = null;
    if (tgUrl) {
      const fileName = `producto_${numero_serie}_${Date.now()}.${ext}`;
      const { uploadToDrive } = require('./sheets');
      driveUrl = await uploadToDrive(tgUrl, fileName, mimeType);
    }
    const ok = await upsertRow('STOCK', { numero_serie, foto_url: fileId, ultima_actualizacion: now() }, 'numero_serie');
    await clearSession();
    if (!ok) { await tgSend(chatId, `❌ No encontré <b>${numero_serie}</b> en STOCK. No se guardó la foto.`, [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); return; }
    await tgSend(chatId,
      `✅ Foto guardada para <b>${marca} ${modelo}</b>.${driveUrl ? `\n🔗 <a href="${driveUrl}">Ver en Drive</a>` : ''}`,
      [[{ text: '📋 Ver detalle', callback_data: `ficha_${numero_serie}` }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
    return;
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
    if (estado !== 'VRAP_CONF') {
      await tgSend(chatId, '⚠️ Esta confirmación ya fue procesada o expiró. Iniciá la venta de nuevo.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]);
      return;
    }
    const serieFromCb = cb.startsWith('vrap_ok_') ? cb.slice(8) : null;
    const { numero_serie: serieSesion, descripcion, nombre, forma_pago, precio } = datos;
    // Mismos cuidados que la venta con factura: boton de otra venta, unidad ya vendida, descontar antes de esperar
    if (serieFromCb && serieSesion && !mismaSerie(serieFromCb, serieSesion)) { await avisarOtraVenta(serieFromCb, descripcion); return; }
    const numero_serie = serieSesion || serieFromCb;
    const p = cache.stock.find(p => mismaSerie(p.numero_serie, numero_serie));
    if (!p) { await tgSend(chatId, '❌ No se encontró el producto.', [[{ text: '🏠 Menú', callback_data: 'main_menu' }]]); await clearSession(); return; }
    if (!disponible(p)) { await clearSession(); await avisarSinStock(p); return; }
    const newStock = Math.max(0, (Number(p.stock_actual) || 0) - 1);
    const ventaTs = now();
    await upsertRow('STOCK', { numero_serie: p.numero_serie, stock_actual: String(newStock), estado_unidad: newStock === 0 ? 'vendido' : (p.estado_unidad || 'disponible'), ultima_actualizacion: ventaTs }, 'numero_serie');
    await clearSession();
    const tipoProd = (p.tipo||'').toLowerCase();
    const hoja = (tipoProd.includes('bici') || tipoProd.includes('cuadro')) ? 'VENTAS_BICICLETAS' : 'VENTAS_ACCESORIOS';
    await appendRow(hoja, { fecha: ventaTs, nombre, descripcion, precio: precio || '', forma_pago, operador: user.nombre, factura_realizada: '' });
    setTimeout(() => rebuildVistaBicis(), 2000);
    const precioStr = precio > 0 ? `$${Number(precio).toLocaleString('es-AR', { maximumFractionDigits: 0 })}` : 'sin precio';
    await tgSend(chatId,
      `✅ <b>Venta rápida registrada</b>\n\n📦 ${descripcion}\n👤 ${nombre}\n💰 ${precioStr} — ${forma_pago}`,
      [[{ text: '📦 Buscar otro', callback_data: 'stock' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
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

module.exports = { processUpdate };
