'use strict';
// PRIMERO (03/12/2026): cada intento de conexión espera su tiempo entero (lib/red-espera.js; Telegram a 360-470 ms del servidor y Node
// cortaba a los 250 ms). Acá y no en el CMD del Dockerfile: Easypanel arranca con su propio comando ("/bin/bash -l -c 'node server.js'").
require('./lib/red-espera');
const express = require('express');
const { PORT, BOT_TOKEN, SHEET_ID, ADMIN_ID } = require('./lib/config');
const { cache, state, refreshCache, getToken } = require('./lib/sheets');
const { claveIgual } = require('./lib/clave-igual');
const { processUpdate } = require('./lib/handlers');
const { asegurarWebhook, webhookAlArrancar, tgSend } = require('./lib/telegram');
const { vieneDeTelegram, avisarAlArrancar, anotarRechazo } = require('./lib/webhook-secreto');
const reportes = require('./lib/reportes');
const { arrancar, alApagar } = require('./lib/arranque');
const { latirMisOperaciones, LATIDO_MS } = require('./lib/dueno');

if (!BOT_TOKEN)            { console.error('FATAL: BOT_TOKEN no configurado'); process.exit(1); }
if (!SHEET_ID)             { console.error('FATAL: SHEET_ID no configurado'); process.exit(1); }
if (!process.env.SA_EMAIL) { console.error('FATAL: SA_EMAIL no configurado'); process.exit(1); }

const app = express();
app.use(express.json());

// Solo dice que esta vivo (21/12/2026, la auditoria de lo que se ve desde internet): sin clave lo ve cualquiera, y antes decia cuantos usuarios, productos y
// movimientos hay. Lo leen Pandora (chequeo-salud) y su vigia (vigia-bici): los dos miran solo que conteste y que traiga ok.
app.get('/health', (req, res) => res.json({ ok: true }));

// (21/12/2026) No hay /stock-report (contestaba sin clave con costo, precio minimo y serie y no lo llamaba nadie) ni /cm-write (escribia la planilla del Cafe,
// que desde el 28/10/2026 atiende el worker de Pandora): una ruta que no existe no se puede usar.

app.get('/pandora-data', async (req, res) => {
  if (!claveIgual(req.headers.authorization, process.env.PANDORA_SECRET)) return res.status(401).json({ error: 'Unauthorized' });

  if (!state.cacheReady) await refreshCache();

  const stock = cache.stock.map(p => ({
    marca: p.marca, modelo: p.modelo, tipo: p.tipo,
    stock_actual: p.stock_actual, estado: p.estado_unidad,
    precio_max: p.precio_max, rodado: p.rodado, talle: p.talle,
    ubicacion: p.ubicacion, descripcion: p.ficha_tecnica || ''
  }));

  const movimientos_pendientes = cache.movimientos
    .filter(m => m.estado === 'pendiente')
    .map(m => ({
      tipo: m.tipo, descripcion: m.descripcion_movimiento,
      operador: m.nombre_operador, fecha: m.fecha_creacion
    }));

  // Antes se comparaba la fecha con "08/10/2026" (barras, sin hora) pero la planilla guarda "08-10-2026 18:30:55":
  // ventas_hoy salia SIEMPRE vacio. Ahora usa la misma funcion que el reporte diario (lib/reportes.js).
  let ventas_hoy = [];
  try { ventas_hoy = reportes.ventasParaPandora(await reportes.ventasDelDia({ getToken, SHEET_ID })); }
  catch (e) { console.error('[pandora-data ventas]', e.message); }

  res.json({ stock, movimientos_pendientes, ventas_hoy });
});

// Como quedarian el reporte y la alerta de las 22 h, con datos de ahora, SIN mandar nada.
app.get('/reportes/vista', async (req, res) => {
  if (!claveIgual(req.headers.authorization, process.env.PANDORA_SECRET)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    res.json({ activo: reportes.activo(), ...(await reportes.vista({ cache, state, refreshCache, getToken, SHEET_ID })) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// SOLO TELEGRAM (18/11/2026): sin el secreto exacto en el encabezado que manda Telegram no se atiende NADA y se contesta 401 pelado.
// Antes cualquiera que supiera esta direccion podia mandar un "mensaje de un admin" inventado (ver lib/webhook-secreto.js).
app.post('/webhook', async (req, res) => {
  if (!vieneDeTelegram(req.headers['x-telegram-bot-api-secret-token'])) { anotarRechazo(); return res.sendStatus(401); }
  res.sendStatus(200);
  try {
    if (!state.cacheReady) await refreshCache();
    await processUpdate(req.body);
  } catch (e) { console.error('[webhook] error:', e.message); }
});

const servidor = app.listen(PORT, async () => {
  console.log(`Bot bicicletería en puerto ${PORT} — v2026-04-11`);
  avisarAlArrancar();        // si falta WEBHOOK_SECRET lo dice FUERTE (y sigue: rige el secreto derivado, el /webhook no queda abierto)
  // la planilla, SESIONES, lo que hay que retener y las operaciones que quedaron sin terminar (lib/arranque.js); hasta que termine, lib/atencion.js no atiende
  await arrancar({ refreshCache, processUpdate, tgSend });
  setInterval(refreshCache, 20 * 1000);
  webhookAlArrancar();       // registra el webhook CON el secreto (reintenta enseguida si Telegram no contesta)
  setInterval(asegurarWebhook, 10 * 60 * 1000);
  setInterval(latirMisOperaciones, LATIDO_MS);   // "sigo vivo y son mias" en las operaciones abiertas de este proceso (lib/dueno.js)
  reportes.iniciarReportes({ cache, state, refreshCache, getToken, SHEET_ID, tgSend, adminId: ADMIN_ID });
});
process.on('SIGTERM', alApagar(servidor, codigo => process.exit(codigo)));   // un deploy: espera las operaciones en curso (lib/arranque.js)
