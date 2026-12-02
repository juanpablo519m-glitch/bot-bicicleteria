'use strict';
// EL SECRETO DEL WEBHOOK (18/11/2026): que al /webhook SOLO le pueda hablar Telegram.
// Hasta ese dia el bot atendia cualquier POST a /webhook y le creia el "from.id" del cuerpo. La direccion y el id de un admin estan
// escritos en config.js (este repo es PUBLICO): cualquiera podia mandarle un "mensaje de un admin" inventado (aprobar un movimiento
// de stock, por ejemplo). Telegram deja fijar un secreto al registrar el webhook (setWebhook, secret_token) y despues lo manda en
// CADA pedido, en el encabezado X-Telegram-Bot-Api-Secret-Token: el que no lo trae exacto no es Telegram y no se atiende.
//
// QUE SECRETO RIGE (resolver): el de la variable WEBHOOK_SECRET del servicio (Easypanel). SI LA VARIABLE FALTA O ESTA MAL ESCRITA
// el webhook NO queda abierto y el bot NO se apaga: rige uno DERIVADO del BOT_TOKEN (que tampoco esta en el codigo). El bot le dice
// a Telegram el secreto que el mismo controla (lib/telegram.js, asegurarWebhook), asi que con cualquier orden de despliegue los dos
// coinciden y el negocio no se queda sin bot. El derivado vale lo que vale el secreto del BOT_TOKEN: por eso el arranque AVISA FUERTE
// para que se ponga la variable propia (avisarAlArrancar).
const crypto = require('crypto');

// Telegram acepta de 1 a 256 de A-Z a-z 0-9 _ - ; aca se piden 32 o mas (uno corto se adivina probando).
const FORMA = /^[A-Za-z0-9_-]{32,256}$/;
const RAYA = '='.repeat(100);

/** El secreto que rige: { secreto, origen: 'propio' } o, si la variable no sirve, { secreto, origen: 'derivado', falla: 'ausente' | 'mal escrita' }. */
function resolver(env = process.env) {
  const propio = String(env.WEBHOOK_SECRET || '').trim();
  if (FORMA.test(propio)) return { secreto: propio, origen: 'propio' };
  // (sin BOT_TOKEN esto revienta: mejor que quedar abierto; server.js ni arranca sin el)
  const secreto = crypto.createHmac('sha256', env.BOT_TOKEN).update('bot-bicicleteria: secreto del webhook').digest('hex');
  return { secreto, origen: 'derivado', falla: propio ? 'mal escrita' : 'ausente' };
}

const huella = (texto) => crypto.createHash('sha256').update(texto).digest();

/** ¿Lo que vino en X-Telegram-Bot-Api-Secret-Token es el secreto? En tiempo constante: se comparan dos huellas, que miden siempre lo mismo. */
function vieneDeTelegram(encabezado, env = process.env) {
  if (typeof encabezado !== 'string') return false;
  return crypto.timingSafeEqual(huella(encabezado), huella(resolver(env).secreto));
}

/** Al arrancar: si la variable falta o esta mal, lo dice FUERTE (un recuadro en el registro de errores). Devuelve si aviso. Nunca muestra una clave. */
function avisarAlArrancar(env = process.env) {
  const { falla } = resolver(env);
  if (!falla) return false;
  console.error([
    '', RAYA,
    `[webhook] ATENCION: la variable WEBHOOK_SECRET esta ${falla.toUpperCase()} en este servicio.`,
    '  - el bot SIGUE ANDANDO y el /webhook NO queda abierto: rige un secreto derivado del BOT_TOKEN, que el bot ya le registra a Telegram;',
    '  - pero ese secreto vale lo que valga el secreto del BOT_TOKEN. Hay que ponerle el suyo, de 32 a 256 caracteres de A-Z a-z 0-9 _ - :',
    '      node .claude/herramientas/easypanel.js --poner WEBHOOK_SECRET --valor-de-archivo <archivo con el secreto>',
    '    (al reiniciar, el bot le registra solo el nuevo a Telegram).',
    RAYA, '',
  ].join('\n'));
  return true;
}

// Los pedidos rechazados se anotan (sirve para ver un ataque, o que Telegram quedo con otro secreto), pero sin inundar el registro:
// el primero enseguida y despues uno por minuto, con la cuenta. Nunca se anota lo que mando el de afuera.
const rechazos = { cuantos: 0, anotado: 0 };
function anotarRechazo(ahora = Date.now()) {
  rechazos.cuantos++;
  if (ahora - rechazos.anotado < 60 * 1000) return;
  console.error(`[webhook] RECHAZADO (401): ${rechazos.cuantos} pedido${rechazos.cuantos === 1 ? '' : 's'} sin el secreto de Telegram (no se atendio nada). `
    + 'Si el bot esta sordo, Telegram quedo con otro secreto: se corrige solo en el control de cada 10 min; mirar tambien la variable WEBHOOK_SECRET.');
  rechazos.cuantos = 0;
  rechazos.anotado = ahora;
}

module.exports = { resolver, vieneDeTelegram, avisarAlArrancar, anotarRechazo };
