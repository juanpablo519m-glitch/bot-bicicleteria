'use strict';
// Ayudas de las pruebas "mutantes" del bot (ola 5, 21/11/2026): UN RELOJ CONGELADO y UNA GRABACION de lo que pasa en una conversacion
// (cada mensaje que el bot manda con su texto EXACTO, su formato y sus botones; la sesion que queda y, cuando se pide, las filas de la planilla)
// que se compara contra un "dorado": el mismo texto guardado en tests/fixtures/<suite>/<escenario>.txt, hecho con el bot que ya anda y
// revisado a ojo. Asi cualquier cambio de una palabra, un boton o un dato guardado se nota (lo que Stryker llama un mutante que se escapa).
// Todo inventado: ninguna clave, id ni dato personal real. La planilla y Telegram son los de mentira (tests/simulador.js).
//
//   node tests/<suite>.test.js                         compara
//   REGENERAR_DORADOS=1 node tests/<suite>.test.js     reescribe los dorados con lo que hace el bot ahora (despues se leen los cambios con git diff)
//   FALLA_RAPIDO=1                                     corta en la primera diferencia (lo usa el inyector de mutantes: ahorra tiempo)
const fs = require('fs');
const path = require('path');
process.env.SIM_DEMORA = process.env.SIM_DEMORA || '2';   // el simulador tarda 2 ms por pedido en vez de 5: las conversaciones largas entran en el tope de 60 s de la tanda
const A = require('./ayudas');
const { sim, assert, cache, axios } = A;

// ── el reloj congelado ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// now() y los ids "MOV-<ms>" / "FAC-<ms>" salen de Date: congelado, la conversacion da siempre lo mismo. Cada escenario arranca un minuto despues
// del anterior (el bot frena a quien manda mas de 30 mensajes por minuto, y los ids no se repiten).
const RealDate = Date;
let ahoraMs = RealDate.UTC(2026, 5, 15, 15, 0, 0);   // 15-06-2026 12:00:00 en Buenos Aires
global.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [ahoraMs])); }
  static now() { return ahoraMs; }
};
const avanzar = (ms) => { ahoraMs += ms; };

// ── la grabacion ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const teclado = (kb) => (kb ? JSON.stringify(kb.inline_keyboard.map((fila) => fila.map((b) => `${b.text}|${b.callback_data}`))) : '(sin botones)');
/** Una grabacion: `g.como(persona, 'Etiqueta')` da a quien escribe y toca; todo lo que el bot hace queda en `g.texto()`. */
function grabacion() {
  const sal = [];
  let hasta = 0;      // hasta que llamada de la "red" ya se anoto
  const g = {
    nota: (t) => sal.push(`# ${t}`),
    /** Mueve el reloj congelado: avanza esos ms, o salta a ese instante (ms desde 1970). */
    avanzarMs: (ms) => avanzar(ms),
    avanzarHasta: (ms) => { ahoraMs = ms; },
    // (la marca de cada carga es al azar -lib/boton-marca.js, que tiene su propia prueba-: no va al dorado)
    texto: () => (sal.join('\n') + '\n').replace(/~[0-9a-f]{6}(?=\\*")/g, '').replace(/,\\*"(?:carga|factura)\\*":\\*"[0-9a-f]{6}\\*"/g, '').replace(/\\*"(?:carga|factura)\\*":\\*"[0-9a-f]{6}\\*",?/g, ''),
    /** Arma la planilla de mentira (y reinicia lo que se anota). */
    async planilla(datos) { await sim.planilla(datos); hasta = 0; },
    /** Anota los pedidos nuevos a Telegram y a los servicios de afuera, en orden. */
    volcar() {
      for (; hasta < sim.llamadas.length; hasta++) {
        const l = sim.llamadas[hasta];
        if (l.url.endsWith('/sendMessage')) sal.push(`  -> ${l.body.chat_id} [${l.body.parse_mode || 'sin formato'}] ${JSON.stringify(l.body.text)}\n     ${teclado(l.body.reply_markup)}`);
        else if (l.url.endsWith('/sendPhoto')) sal.push(`  -> ${l.body.chat_id} FOTO ${JSON.stringify(l.body.photo)} epigrafe ${JSON.stringify(l.body.caption)}`);
        else if (l.url.includes('api.groq.com')) sal.push(`  .. groq ${l.url.split('/').slice(-2).join('/')} ${l.body && l.body.model ? JSON.stringify({ model: l.body.model, max_tokens: l.body.max_tokens, mensaje: l.body.messages }) : '(audio)'}`);
        else if (l.url.endsWith('/getFile')) sal.push(`  .. getFile ${JSON.stringify(l.body)}`);
        else if (l.url.endsWith('/answerCallbackQuery')) sal.push(`  .. responde el boton ${l.body.callback_query_id ? '(con id)' : '(SIN id)'} ${JSON.stringify(l.body.text)}`);
      }
    },
    /** La sesion de esa persona tal como quedo. */
    sesion(u) { const s = A.sesionDe(u); sal.push(`  sesion: ${s ? `${JSON.stringify(s.estado)} ${s.datos || '{}'}` : '(ninguna)'}`); },
    /** Filas de hojas, como estan en la planilla (los campos vacios no se anotan). */
    hojas(...nombres) {
      for (const n of nombres) {
        sal.push(`  [${n}]`);
        for (const f of sim.filas(n)) sal.push('    ' + JSON.stringify(Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== '_fila' && v !== ''))));
      }
    },
    /** Corre fn anotando lo que sale por console.error y console.warn (el bot deja ahi sus avisos). */
    async consola(fn, { log = false } = {}) {
      const guardado = { error: console.error, warn: console.warn, log: console.log };
      console.error = (...a) => sal.push('  !! error: ' + a.join(' '));
      console.warn = (...a) => sal.push('  !! aviso: ' + a.join(' '));
      if (log) console.log = (...a) => sal.push('  !! log: ' + a.join(' '));
      try { await fn(); } finally { Object.assign(console, guardado); }
    },
    /** Corre fn anotando CON QUE opciones el bot llama a axios (get/post): sirve para lo que no queda en la planilla (la voz, la IA, Drive). */
    async espiando(fn) {
      const get = axios.get, post = axios.post;
      const limite = /-{10,}[0-9a-f]+/g;   // (el limite del formulario es al azar)
      const sheets = /sheets\.googleapis|oauth2\.googleapis/;   // (la planilla ya se ve en las filas, y el orden de sus pedidos de fondo no es parte de lo que se compara)
      const ver = (b) => (b && typeof b.getBuffer === 'function' ? '<formulario> ' + JSON.stringify(b.getBuffer().toString('latin1').replace(limite, '<LIMITE>')) : Buffer.isBuffer(b) ? '<archivo> ' + JSON.stringify(b.toString('latin1')) : '');
      const opts = (o) => JSON.stringify(o || {}, (k, v) => (typeof v === 'string' ? v.replace(limite, '<LIMITE>') : v));
      axios.get = (u, o) => { if (!sheets.test(u)) sal.push(`  .. GET ${u.replace(/\/file\/bot[^/]+/, '/file/bot<TOKEN>')} ${opts(o)}`); return get(u, o); };
      axios.post = (u, b, o) => { if (!sheets.test(u) && !/api\.telegram\.org\/bot/.test(u)) sal.push(`  .. POST ${u} ${ver(b)} ${opts(o)}`); return post(u, b, o); };
      try { await fn(); } finally { axios.get = get; axios.post = post; }
    },
    /** Corre fn anotando TODOS los pedidos a la "red" (get, post, put) con su direccion, sus opciones y su cuerpo: lo que el bot le manda a Google. */
    async registrando(fn) {
      const get = axios.get, post = axios.post, put = axios.put;
      const limite = /-{10,}[0-9a-f]+/g;
      const planilla = 'https://sheets.googleapis.com/v4/spreadsheets/' + process.env.SHEET_ID;
      const url = (u) => String(u).split(planilla).join('<PLANILLA>').replace(/\/file\/bot[^/]+/, '/file/bot<TOKEN>');
      const json = (x) => JSON.stringify(x, (k, v) => (v === Infinity ? 'Infinity' : typeof v === 'string' ? v.replace(limite, '<LIMITE>') : v));
      const cuerpo = (b) => (b === null || b === undefined ? '(sin cuerpo)' : Buffer.isBuffer(b) ? json(b.toString('latin1')) : b instanceof URLSearchParams ? json(b.toString().replace(/(assertion=[^.&]+\.[^.&]+\.)[^&]+/, '$1<FIRMA>')) : typeof b.getBuffer === 'function' ? json(b.getBuffer().toString('latin1')) : json(b));
      axios.get = (u, o) => { sal.push(`  .. GET ${url(u)} ${json(o || {})}`); return get(u, o); };
      axios.post = (u, b, o) => { sal.push(`  .. POST ${url(u)} ${cuerpo(b)} ${json(o || {})}`); return post(u, b, o); };
      axios.put = (u, b, o) => { sal.push(`  .. PUT ${url(u)} ${cuerpo(b)} ${json(o || {})}`); return put(u, b, o); };
      try { await fn(); } finally { axios.get = get; axios.post = post; axios.put = put; }
    },
    /** Un pedido de Telegram armado a mano (para lo que el simulador no arma: sin nombre, un sticker...). */
    async crudo(etiqueta, update) {
      avanzar(3000);
      sal.push(`> ${etiqueta} manda ${JSON.stringify(update)}`);
      await A.processUpdate(update);
      await sim.esperarRed();
      g.volcar();
    },
    /** Alguien que escribe o toca botones: cada accion se anota con todo lo que provoca. */
    como(u, etiqueta) {
      const c = A.como(u);
      const paso = async (que, fn) => {
        avanzar(3000);   // 3 s por accion: asi nadie pasa los 30 mensajes por minuto que el bot le tolera, y cada id (MOV-, FAC-) sale distinto
        sal.push(`> ${etiqueta} ${que}`);
        await g.consola(fn);
        g.volcar(); g.sesion(u);
      };
      return {
        u, id: c.id,
        dice: async (...ts) => { for (const t of ts) await paso(`dice ${JSON.stringify(t)}`, () => c.dice(t)); },
        toca: async (...ds) => { for (const d of ds) await paso(`toca ${d}`, () => c.toca(d)); },
        manda: async (extra) => paso(`manda ${JSON.stringify(extra)}`, () => c.manda(extra)),
        texto: c.texto, botones: c.botones, recibidos: c.recibidos,
      };
    },
  };
  return g;
}

// ── el corredor de dorados ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const nombreSeguro = (s) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
/** Corre los escenarios ([titulo, async (g) => {...}]) y compara lo grabado de cada uno con su dorado en tests/fixtures/<suite>/. */
function dorados(suite, escenarios) {
  const carpeta = path.join(__dirname, 'fixtures', suite);
  const regenerar = !!process.env.REGENERAR_DORADOS;
  const rapido = !!process.env.FALLA_RAPIDO;
  (async () => {
    let ok = 0;
    const fallas = [];
    if (regenerar) fs.mkdirSync(carpeta, { recursive: true });
    for (const [titulo, fn] of escenarios) {
      avanzar(61000);
      const g = grabacion();
      try {
        await fn(g);
        g.volcar();
        await sim.esperarRed().catch(() => {});
        const archivo = path.join(carpeta, nombreSeguro(titulo) + '.txt');
        const obtenido = g.texto();
        if (regenerar) fs.writeFileSync(archivo, obtenido);
        else {
          assert.ok(fs.existsSync(archivo), `falta el dorado ${path.relative(__dirname, archivo)} (REGENERAR_DORADOS=1 lo crea)`);
          const esperado = fs.readFileSync(archivo, 'utf8');
          if (esperado !== obtenido) {
            const a = esperado.split('\n'), b = obtenido.split('\n');
            let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
            assert.fail(`distinto desde el renglon ${i + 1}:\n  esperado: ${a[i]}\n  obtenido: ${b[i]}`);
          }
        }
        ok++; console.log('  ok  ' + titulo);
      } catch (e) {
        fallas.push(titulo);
        console.error(`  FALLO  ${titulo}\n    ${(e && e.message || e).split('\n').join('\n    ')}`);
        if (rapido) { console.log(`\n${ok} tests OK, 1 FALLARON`); process.exit(1); }
      }
      await sim.esperarRed().catch(() => {});
    }
    console.log(`\n${ok} tests OK${fallas.length ? `, ${fallas.length} FALLARON` : ''}`);
    process.exit(fallas.length ? 1 : 0);
  })();
}

module.exports = { ...A, avanzar, grabacion, dorados, RealDate };
