'use strict';
// LA CARGA ABIERTA DE UNA FACTURA DE PROVEEDOR (auditoria del bot en uso, 21/12/2026, punto 4): lo que se lee de cada foto se SUMA a la carga que esa persona tiene abierta
// (tambien despues de la vista previa o de elegir donde ingresa), se muestra UNA vista previa por album y se dice cuantas paginas se leyeron y cuales no. Nada de esto escribe
// en COMPRAS: eso lo hace el boton "Guardar en Compras" (lib/compras.js). Regla 18: su propio archivo (salio de lib/handlers.js).
const crypto = require('crypto');
const { esc, listaDeProductos } = require('./utils');
const { cache } = require('./sheets');
const { filaDeSesion, datosDeSesion, guardarSesion } = require('./sesiones');
const { enCurso } = require('./operacion');
const { enFila } = require('./stock-movimientos');
const { juntar } = require('./factura-fotos');
const { todosEstan, avisoDeRepetida } = require('./factura-repetida');
const { archivoDe, leerArchivo } = require('./factura-lectura');

const DONDE = [[{ text: '🏪 Local', callback_data: 'fprov_local' }, { text: '🏭 Galpón', callback_data: 'fprov_galpon' }], [{ text: '❌ Cancelar', callback_data: 'main_menu' }]];
const ESTADOS = ['FACT_PROV_WAIT', 'FACT_PROV_UBIC', 'FACT_PROV_CONF'];
/** ¿Con la sesion en ese estado, una foto o un documento es una pagina de la factura? */
const esperaFotos = (estado) => ESTADOS.includes(estado);
const traeArchivo = (message) => Boolean(message && (message.photo || message.document));

/** Los datos con que arranca una carga: su nombre propio, para que una foto que tarda en leerse no se sume a OTRA (se cancelo y se abrio una nueva). */
const cargaNueva = () => ({ factura: crypto.randomBytes(3).toString('hex') });

/** La carga `factura` de esa persona como esta AHORA (sus datos), o null si ya no esta abierta: se cancelo, es otra, o se esta guardando. */
function cargaAbierta(uid, factura) {
  const fila = filaDeSesion(uid), datos = datosDeSesion(fila);
  return esperaFotos(fila.estado) && datos.factura === factura && !datos.op && !enCurso(uid) ? datos : null;
}

/** El link de Drive de la factura; de varias paginas, el de cada una. */
function enDrive(paginas) {
  const con = paginas.filter(p => p.driveUrl);
  if (!con.length) return '';
  if (paginas.length === 1) return `\n\n💾 <a href="${con[0].driveUrl}">Factura guardada en Drive</a>`;
  return `\n\n💾 En Drive: ${con.map(p => `<a href="${p.driveUrl}">${p.nombre}</a>`).join(' · ')}`;
}

/** Lee esas fotos (las de un album, o una sola) y las suma a la carga. `decir(texto, botones)` le contesta; `guardar(estado, datos)` deja la sesion. */
async function leerYSumar(uid, fotos, factura, { decir, guardar }) {
  const antes = cargaAbierta(uid, factura);
  if (!antes) return decir('⚠️ Esa carga ya está cerrada: no leí el archivo. Si falta, mandalo en una carga nueva.');
  const yaLeidos = antes.archivos || [];
  const nuevas = fotos.filter(f => !yaLeidos.includes(archivoDe(f).file_unique_id));
  if (!nuevas.length) return decir('ℹ️ Eso ya está en la carga que tenés abierta: no lo sumé otra vez. Usá los botones de su mensaje.');
  const varias = nuevas.length > 1;
  await decir(varias ? `🔍 Analizando ${nuevas.length} páginas con IA... Puede tardar unos minutos.` : '🔍 Analizando con IA...');
  const paginas = [];
  for (const [i, foto] of nuevas.entries()) paginas.push({ ...await leerArchivo(foto, varias), nombre: varias ? `página ${i + 1}` : '', archivo: archivoDe(foto).file_unique_id });

  const datos = cargaAbierta(uid, factura);   // (leer tarda: mientras tanto pudo cancelar, guardar o elegir donde ingresa)
  if (!datos) return decir('⚠️ Terminé de leer, pero esa carga ya está cerrada: no guardé estos productos. Si faltan, cargalos en una carga nueva.');
  const previos = datos.productos || [];
  const buenas = paginas.filter(p => p.productos);
  const malas = paginas.filter(p => p.aviso).map(p => (varias ? `<b>P${p.nombre.slice(1)}:</b> ${p.aviso}` : p.aviso));
  if (!buenas.length) return decir(malas.join('\n\n') + (previos.length ? `\n\nLa carga que tenés abierta sigue igual (${previos.length} producto(s)): usá los botones de su mensaje.` : ''));

  // (el link de la carga es el de su primera pagina; un producto de otra pagina lleva el suyo: lib/compras.js)
  const driveUrl = previos.length ? datos.driveUrl : buenas[0].driveUrl;
  const leidos = buenas.flatMap(p => p.productos.map(x => (p.driveUrl === driveUrl ? x : { ...x, foto: p.driveUrl || '' })));
  const productos = [...previos, ...leidos];
  const notas = [
    ...malas,
    ...buenas.filter(p => p.notas).map(p => (varias ? `<b>P${p.nombre.slice(1)}:</b> ` : '') + p.notas.trim()),
    ...(nuevas.length < fotos.length ? [`ℹ️ ${fotos.length - nuevas.length} archivo(s) ya estaban en la carga: no los sumé otra vez.`] : []),
    ...(todosEstan(leidos, previos) ? ['⚠️ Todo lo que leí ahora ya estaba en la carga: fijate que no sea la misma página dos veces.'] : []),
  ];
  const cabeza = (varias ? `📄 <b>Leí ${malas.length ? `${buenas.length} de ${paginas.length}` : `las ${paginas.length}`} páginas.</b>\n` : '')
    + (previos.length ? `➕ <b>Sumé ${leidos.length} producto(s) a la carga que tenías abierta.</b>\n📦 <b>Ahora tiene ${productos.length} producto(s):</b>\n\n` : `📦 <b>Detecté ${productos.length} producto(s):</b>\n\n`);
  const resumen = `${listaDeProductos(cabeza, productos, 3700)}${notas.map(x => `${x}\n\n`).join('')}¿Dónde ingresan estos productos?${enDrive(paginas)}`;
  const archivos = [...yaLeidos, ...buenas.map(p => p.archivo).filter(Boolean)];
  await guardar('FACT_PROV_UBIC', { ...(factura && { factura }), productos, driveUrl, leyendo: datos.leyendo, ...(archivos.length && { archivos }) });
  return decir(resumen, DONDE);
}

/** Una foto o un documento con la carga abierta (`factura`, la de la sesion en ese momento): junta su album y, cuando le toca el turno, lo lee. */
async function recibirPagina(uid, message, factura, voz) {
  const album = juntar(uid, message);
  await anotarLeyendo(uid, factura, 1);   // (cada foto se anota al llegar, antes de esperar a las demas: un reinicio mientras se junta el album tambien avisa)
  const fotos = await album;
  if (!fotos) return;
  let anotadas = fotos.length;
  // (los productos y la cuenta se guardan en la MISMA escritura: si se reinicia justo despues, no se le pide de nuevo una pagina que ya esta en la carga)
  const guardar = (estado, datos) => { const n = anotadas; anotadas = 0; return voz.guardar(estado, sumarLeyendo(datos, -n)); };
  try { await enFila(`factura de ${uid}`, () => leerYSumar(uid, fotos, factura, { ...voz, guardar })); } finally { if (anotadas) await anotarLeyendo(uid, factura, -anotadas); }
}

/** Esos datos con `n` paginas mas (o menos) leyendose: sin ninguna, sin el dato. */
const sumarLeyendo = (datos, n) => ({ ...datos, leyendo: Math.max(0, (datos.leyendo || 0) + n) || undefined });
/** Suma `n` a las paginas que esa carga tiene leyendose (`leyendo`, en su sesion: lo leido a medias vive en la memoria y un reinicio lo pierde). La marca de la carga no cambia. */
async function anotarLeyendo(uid, factura, n) {
  const datos = cargaAbierta(uid, factura);
  if (datos) await guardarSesion(uid, filaDeSesion(uid).estado, sumarLeyendo(datos, n));
}

/** Al arrancar (lib/arranque.js): a quien le quedaron paginas sin terminar de leer se le pide que las mande de nuevo, una vez (si el aviso no sale, queda para el proximo arranque). */
async function avisarSinLeer(tgSend, registrado) {
  for (const uid of new Set(cache.sesiones.map(s => String(s.telegram_id)).filter(registrado))) {
    const { estado } = filaDeSesion(uid), datos = datosDeSesion(filaDeSesion(uid));
    if (!esperaFotos(estado) || !datos.leyendo || datos.op) continue;   // (con una operacion abierta se estaba guardando: eso lo retoma el arranque)
    const sigue = datos.productos ? `\n\nLo que ya tenía la carga sigue igual (${datos.productos.length} producto(s)).` : '';
    const llego = await tgSend(uid, `🔄 Me reinicié mientras leía ${datos.leyendo} página(s) de tu factura y no las llegué a cargar: mandámelas de nuevo.${sigue}`);
    if (llego) await guardarSesion(uid, estado, { ...datos, leyendo: undefined });
  }
}

/** Una foto o un documento que nadie esperaba (despues de guardar, o sin abrir la carga): se contesta, una vez por album. */
async function sinCarga(uid, message, decir) {
  if (!(await juntar(uid, message))) return;
  await decir('📷 No tengo ninguna carga abierta que espere un archivo: no lo usé. Si es de una factura de proveedor, tocá el botón y mandámelo de nuevo.',
    [[{ text: '📷 Cargar factura', callback_data: 'fact_prov_foto' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
}

const eligeDonde = cb => /^fprov_(local|galpon|igual)$/.test(cb);
/** Donde ingresa (lib/boton-marca.js ya dejo pasar solo los botones de ESTA carga): muestra la vista previa. Tambien desde un mensaje anterior, para cambiarlo: la vista previa de
 *  antes decia el otro lugar, asi que la carga pasa a llevar una marca nueva (`antes`: las que tuvo) y aquella ya no guarda. */
async function elegirDonde(uid, cb, estado, datos, { decir, guardar }) {
  const abierta = ['FACT_PROV_UBIC', 'FACT_PROV_CONF'].includes(estado);
  if (abierta && cb === 'fprov_igual') return decir(`ℹ️ Eso ya está: la carga que tenés abierta tiene ${datos.productos.length} producto(s). Seguí con los botones del último mensaje.`);
  if (!abierta) {
    return decir('⚠️ Esa carga ya está cerrada (se guardó, se canceló o abriste otra): no toqué nada. Si falta algo, cargalo en una carga nueva.',
      [[{ text: '📦 Cargar factura', callback_data: 'fact_prov' }, { text: '🏠 Menú', callback_data: 'main_menu' }]]);
  }
  const ubicacion = cb.replace('fprov_', ''), nuevos = { ...datos, ubicacion, driveUrl: datos.driveUrl || null };
  if (datos.ubicacion && datos.ubicacion !== ubicacion) await guardar('FACT_PROV_CONF', { ...nuevos, antes: [...(datos.antes || []), datos.carga] });
  else await guardarSesion(uid, 'FACT_PROV_CONF', nuevos);   // (la MISMA marca: el Cancelar de su vista previa sigue siendo el suyo)
  const renglones = datos.productos.map((p, i) => `${i + 1}. ${esc(`${p.marca} ${p.modelo}`.trim())} × ${esc(p.cantidad)}\n`).join('');
  return decir(`✅ <b>Confirmar carga en ${ubicacion}:</b>\n\n${renglones}${await avisoDeRepetida(datos.productos)}\n¿Guardamos en la hoja de Compras para revisión?`,
    [[{ text: '✅ Guardar en Compras', callback_data: 'fprov_ok' }, { text: '❌ Cancelar', callback_data: 'main_menu' }]]);
}

/** Los links de Drive de lo que se guardo en COMPRAS (uno, como siempre; de varias paginas, todos). */
function linksGuardados({ productos, driveUrl }) {
  const links = [...new Set([driveUrl, ...productos.map(p => p.foto)])].filter(Boolean);
  if (links.length < 2) return links.length ? `\n💾 <a href="${links[0]}">Ver factura en Drive</a>` : '';
  return `\n💾 Ver en Drive: ${links.map((l, i) => `<a href="${l}">${i + 1}</a>`).join(' · ')}`;
}

module.exports = { DONDE, esperaFotos, traeArchivo, cargaNueva, recibirPagina, avisarSinLeer, sinCarga, linksGuardados, eligeDonde, elegirDonde };
