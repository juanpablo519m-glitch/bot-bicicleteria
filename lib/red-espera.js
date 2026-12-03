'use strict';
// CUÁNTO ESPERA CADA INTENTO DE CONEXIÓN (03/12/2026). Lo carga server.js PRIMERO, antes que cualquier otra cosa (tests/red-espera.test.js
// frena si deja de ser el primero). NO va en el CMD del Dockerfile como en Pandora: Easypanel arranca este contenedor con su propio comando
// ("/bin/bash -l -c 'node server.js'", visto con docker ps el 03/12), que pisa el CMD. Pide SOLO 'net'.
//
// Lo que pasó (en Pandora, en el MISMO servidor, el 03/12): desde las 15:53 no podía abrir ninguna conexión nueva con Telegram
// ("connect ETIMEDOUT 149.154.166.110:443; connect ENETUNREACH 2001:67c:4e8:f004::9:443"). Node prueba las dos direcciones de
// api.telegram.org (IPv4 e IPv6, "happy eyeballs") y a cada intento que NO es el último le da 250 ms (Node 20 y 22) antes de pasar al
// siguiente; la IPv6 no tiene ruta en los contenedores y Telegram pasó de ~190 ms a 360-470 ms de conexión: toda conexión nueva moría.
// Este bot manda cada respuesta con axios (lib/telegram.js): una conexión nueva cada vez que pasa un rato.
// El arreglo: cada intento espera ESPERA_MS. Si la IPv4 contesta (lo normal), entra; si de verdad no contesta, a los ESPERA_MS se prueba la otra.
// UNA COPIA A PROPÓSITO de bot-pandora/lib/red-espera.js (dos repos que no comparten código, como lib/sheets.js): el código es el mismo
// renglón por renglón (sin los comentarios) y bot-pandora/tests/red-espera.test.js lo compara (en la PC que tiene bot-node al lado).
const net = require('net');

/** Lo que espera cada intento antes de probar la otra dirección (ms). Muy por encima de lo que tarda Telegram hoy (~0,5 s). */
const ESPERA_MS = 10000;

/** Pone la espera de cada intento en `ms` (por defecto ESPERA_MS) para todo el proceso. `n`: el módulo net (las pruebas pasan uno falso). */
function ponerEspera(ms = ESPERA_MS, n = net) {
  n.setDefaultAutoSelectFamilyAttemptTimeout(ms);
  return n.getDefaultAutoSelectFamilyAttemptTimeout();
}

ponerEspera();

module.exports = { ESPERA_MS, ponerEspera };
