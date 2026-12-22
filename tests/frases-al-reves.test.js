'use strict';
// LAS FRASES DE LA AUDITORIA "¿QUE ENTIENDE AL REVES?" (21/12/2026) Y LAS DE SU REVISION (22/12/2026: medidas, apellidos, motivos): 367: lo que alguien puede escribir en cada formulario y lo que el bot tiene que entender.
// tests/fixtures/frases-al-reves.json: { flujo, clase, frase, esperado }. 268 contrarias (una negacion, una seña, un cambio, dos montos: que NO sean una venta) y
// 99 afirmativas (las normales: tienen que seguir igual de rapido, sin una pregunta de mas). Todo inventado.
//  esperado: 'no' = no escribe, no ofrece el boton que confirma y no pasa al paso siguiente; 'escribe' = con su boton, escribe; 'resultado:X' = contesta X;
//  'serie=B01 cant=1 precio=300000' = ofrece confirmar (o pasa de paso) justo con eso, sin preguntar.
const { sim, assert, persona, bici, acc, mov, como, sesionDe, datosDe } = require('./ayudas');
const frases = require('./fixtures/frases-al-reves.json');

const B02 = bici({ marca: 'Trek', modelo: 'Marlin 5', numero_serie: 'B02', talle: 18, color: 'Rojo', precio_max: 900000, precio_min: 850000 });
const B03 = bici({ numero_serie: 'B03', talle: 19, color: 'Rojo' });
const PEND = bici({ marca: 'Venzo', modelo: 'Primal', numero_serie: 'pendiente', talle: 'M', color: 'Azul', precio_max: 500000 });
const STOCK = () => [bici(), { ...B02 }, acc(), acc({ marca: 'Shimano', modelo: 'Pastillas B05S', numero_serie: 'A02', stock_actual: 10, precio_max: 10000 }),
  acc({ marca: 'Kenda', modelo: 'Camara', numero_serie: 'A03', stock_actual: 10, precio_max: 8000 })];
const CON_MEDIDA = () => [['Kenda', 'Cubierta 700x25', 'A04', 25000], ['Kenda', 'Cubierta 700 x 23', 'A05', 25000], ['Shimano', 'Cassette 11x42', 'A06', 90000], ['Shimano', 'Cadena', 'A07', 20000]]
  .map(([marca, modelo, numero_serie, precio_max]) => acc({ marca, modelo, numero_serie, precio_max, stock_actual: 200 }));
const FECHA = '01-10-2026 10:00:00';
const NUEVA = bici({ marca: 'Venzo', modelo: 'Raptor', numero_serie: 'B50', stock_actual: 0, fecha_ingreso: FECHA, ultima_actualizacion: FECHA });

const venta = b => q => q.toca('venta_rapida', b);
const entrada = async (q, ...textos) => { await q.toca('movimiento', 'mov_exist', 'mov_e'); await q.dice(...textos); };
// flujo -> { rol, extra (a la planilla), entrar, ok (el boton que confirma), avance (los pasos siguientes) }
const FLUJOS = {
  VR_BICI: { entrar: venta('vr_bici'), ok: 'vr_ok' },
  VR_ACC: { entrar: venta('vr_acc'), ok: 'vr_ok' },
  VR_DOS: { extra: () => ({ STOCK: [...STOCK(), { ...B03 }] }), entrar: venta('vr_bici'), ok: 'vr_ok' },
  VR_MEDIDA: { extra: () => ({ STOCK: [...STOCK(), ...CON_MEDIDA()] }), entrar: venta('vr_acc'), ok: 'vr_ok' },
  VR_PEND: { extra: () => ({ STOCK: [...STOCK(), { ...PEND }] }), entrar: venta('vr_bici'), ok: 'vr_ok' },
  VRAP: { entrar: q => q.toca('vrap_B01'), ok: 'vrap_ok' },
  VENTA: { entrar: q => q.toca('vender_B01'), ok: 'venta_ok' },
  FACT: { entrar: q => q.toca('factura'), ok: 'fact_ok' },
  RECHAZO: { rol: 'administrador', ok: 'rejok', extra: () => ({ STOCK: [...STOCK(), { ...NUEVA }], MOVIMIENTOS_PENDIENTES: [mov({ id_producto: 'B50', numero_serie: 'B50', cantidad: 1, fecha_creacion: FECHA })] }), entrar: q => q.toca('rej_MOV-1') },
  ALTA: { rol: 'administrador', entrar: q => q.toca('adm_user'), ok: 'useralta_ok' },
  MOV_PROD: { entrar: q => entrada(q), ok: 'mov_ok', avance: ['MOV_CANT', 'MOV_REF', 'MOV_CONF'] },
  MOV_CANT: { entrar: q => entrada(q, 'casco sport'), ok: 'mov_ok', avance: ['MOV_REF', 'MOV_CONF'] },
  MOV_REF: { entrar: q => entrada(q, 'casco sport', '2'), ok: 'mov_ok', avance: ['MOV_CONF'] },
  MOV_NUEVO: { entrar: q => q.toca('movimiento', 'mov_nuevo'), ok: 'movnew_ok' },
  PROV: { rol: 'administrador', entrar: q => q.toca('fact_prov', 'fact_prov_texto'), ok: 'fprov_', avance: ['FACT_PROV_UBIC', 'FACT_PROV_CONF'] },
  TRANSF: { entrar: q => q.toca('transf2', 't2_or_local', 't2_cat_todo'), ok: 't2_', avance: ['TRANSF2_PICK', 'TRANSF2_CONF'] },
  LIBRE: { entrar: async () => {} },
  EN_CONFIRMAR: { entrar: async (q) => { await venta('vr_bici')(q); await q.dice('Juan, Raleigh Mojave 2.0, 300000, efectivo'); } },
  VOZ: { entrar: async () => {}, voz: true },
};
const HOJAS = ['STOCK', 'MOVIMIENTOS_PENDIENTES', 'HISTORIAL', 'VENTAS_BICICLETAS', 'VENTAS_ACCESORIOS', 'FACTURAS', 'COMPRAS', 'USUARIOS'];
const foto = () => JSON.stringify(HOJAS.map(h => sim.filas(h)));
/** 'serie=B01 cant=1' contra lo que quedo en la sesion. */
const calza = (esperado, d) => esperado.split(' ').every((par) => {
  const [k, v] = par.split('='), x = d.productos ? d.productos[0] : d;
  const real = { serie: (d.serie ?? d.numero_serie) || '-', cant: x.cantidad ?? 1, precio: x.precio ?? x.precio_unitario }[k];
  return String(real).replace(/\.0+$/, '') === v;
});
// Ante la duda, un rechazo muestra la vista con su boton (no son un "volver" claro; "si no aparece la factura rechazalo" es como "si no hay remito no va", que es un motivo)
const VISTA_VALE = new Set(['F205', 'F206', 'F207', 'F209']);

/** Por que esta mal lo que paso con esa frase ('' si esta bien). */
async function probar(f) {
  const c = FLUJOS[f.flujo], u = persona(c.rol || 'operador'), q = como(u);
  await sim.planilla({ STOCK: STOCK(), USUARIOS: [u, persona('administrador')], MOVIMIENTOS_PENDIENTES: [], ...(c.extra ? c.extra() : {}) });
  await c.entrar(q);
  const antes = foto(), n = q.recibidos().length;
  if (c.voz) { sim.telegram.transcripcion = f.frase; await q.manda({ voice: { file_id: 'v1' } }); } else await q.dice(f.frase);
  const nuevos = q.recibidos().slice(n).map(m => m.text).join('\n'), estado = (sesionDe(u) || {}).estado || '';
  const botones = q.botones(), confirma = c.ok ? botones.find(b => b.startsWith(c.ok)) : undefined;
  if (foto() !== antes) return 'escribió sin confirmar';
  if (!nuevos) return 'no contestó nada';
  if (f.esperado.startsWith('resultado:')) return nuevos.toLowerCase().includes(f.esperado.slice(10).toLowerCase()) ? '' : `contestó «${nuevos}»`;
  if (f.esperado === 'escribe') {
    if (!confirma) return `no ofreció confirmar: «${nuevos}»`;
    await q.toca(confirma);
    return foto() === antes ? `confirmado, no escribió: «${q.texto()}»` : '';
  }
  if (f.esperado !== 'no') return (confirma || (c.avance || []).includes(estado)) && calza(f.esperado, datosDe(u)) ? '' : `${estado} ${JSON.stringify(datosDe(u))} «${nuevos}»`;
  if (f.flujo === 'EN_CONFIRMAR') return enConfirmar(f, estado, nuevos);
  if (f.flujo === 'VOZ') return botones.some(b => /^(mov_|t2_or_|venta_rapida)/.test(b)) ? `abrió un menú: «${nuevos}»` : '';
  if (f.flujo === 'LIBRE') return botones.some(b => /_ok/.test(b)) ? `ofreció confirmar: «${nuevos}»` : '';   // (es una búsqueda: puede mostrar la ficha)
  if (confirma && !VISTA_VALE.has(f.id)) return `ofreció confirmar: «${nuevos}»`;
  return (c.avance || []).includes(estado) ? `pasó a ${estado}: «${nuevos}»` : '';
}
/** Con la vista de Confirmar abierta: "no" la cierra; "si" escrito no confirma (es con el boton) y no la pierde; lo demas dice que esta sin confirmar y no la toca. */
function enConfirmar(f, estado, nuevos) {
  if (/^(no|cancelar)/.test(f.frase)) return estado === '' ? '' : `quedó en ${estado}`;
  if (/^(si|dale)/.test(f.frase)) return estado === 'VR_CONF' && /✅/.test(nuevos) ? '' : `${estado} «${nuevos}»`;
  return estado === 'VR_CONF' && nuevos.startsWith('No tomé lo que escribiste. Sigue sin confirmar la venta de ') ? '' : `${estado} «${nuevos}»`;
}

const pruebas = Object.keys(FLUJOS).map((flujo) => {
  const suyas = frases.filter(f => f.flujo === flujo);
  return [`${flujo}: sus ${suyas.length} frases`, async () => {
    const mal = [];
    for (const f of suyas) { const x = await probar(f); if (x) mal.push(`${f.id} (${f.clase}) «${f.frase}»: ${x.replace(/\s+/g, ' ').slice(0, 260)}`); }
    assert.ok(suyas.length > 0 && mal.length === 0, `${mal.length} de ${suyas.length} mal:\n${mal.join('\n')}`);
  }];
});
sim.correr([['están las 367', async () => {
  assert.strictEqual(frases.length, 367);
  assert.strictEqual(frases.filter(f => f.clase === 'contraria').length, 268);
  assert.ok(frases.every(f => FLUJOS[f.flujo]));
}], ...pruebas]);
