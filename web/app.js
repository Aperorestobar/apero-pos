import { FIREBASE_CONFIG } from './firebase-config.js';
import { LocalStore, FirebaseStore, Aviso, DEL, inc, newId } from './store.js';
import { cargarDemo, cargarEjemplo, PINES_DEMO } from './demo.js';

// ═════════════════════════════ Utilidades ═════════════════════════════
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clp = (n) => {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '-' : '') + '$' + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
// "$12.500" → 12500. Devuelve null si no hay un número.
const monto = (s) => {
  const t = String(s ?? '').replace(/[^\d.,-]/g, '').replace(/[.,]\d{1,2}$/, '');
  const d = t.replace(/\D/g, '');
  return d ? Number(d) * (t.startsWith('-') ? -1 : 1) : null;
};
const dos = (n) => String(n).padStart(2, '0');
const hhmm = (ms) => { const d = new Date(ms); return `${dos(d.getHours())}:${dos(d.getMinutes())}`; };
const fecha = (ms) => { const d = new Date(ms); return `${dos(d.getDate())}-${dos(d.getMonth() + 1)}-${d.getFullYear()}`; };
const isoDia = (d) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
const fechaDia = (iso) => iso.split('-').reverse().join('-');
const hace = (ms) => { const m = Math.max(0, Math.floor((Date.now() - ms) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const natural = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' });
const porOrden = (a, b) => (a.orden ?? 0) - (b.orden ?? 0) || natural(a.nombre, b.nombre);
const sinTildes = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const suma = (l, f) => l.reduce((t, x) => t + f(x), 0);
const limpio = (s, n = 80) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// SHA-256 propio: crypto.subtle solo existe en https o localhost.
function sha256(texto) {
  const K = [], H = [];
  for (let n = 2; K.length < 64; n++) {
    let primo = true;
    for (let i = 2; i * i <= n; i++) if (n % i === 0) { primo = false; break; }
    if (!primo) continue;
    if (H.length < 8) H.push((Math.sqrt(n) % 1) * 2 ** 32 | 0);
    K.push((Math.cbrt(n) % 1) * 2 ** 32 | 0);
  }
  const b = [...new TextEncoder().encode(texto)], bits = b.length * 8;
  b.push(0x80);
  while (b.length % 64 !== 56) b.push(0);
  b.push(0, 0, 0, 0, bits >>> 24, (bits >>> 16) & 255, (bits >>> 8) & 255, bits & 255);
  const rot = (x, n) => (x >>> n) | (x << (32 - n));
  for (let p = 0; p < b.length; p += 64) {
    const w = [];
    for (let i = 0; i < 64; i++) {
      if (i < 16) w[i] = (b[p + i * 4] << 24) | (b[p + i * 4 + 1] << 16) | (b[p + i * 4 + 2] << 8) | b[p + i * 4 + 3];
      else {
        const x = w[i - 15], y = w[i - 2];
        w[i] = (w[i - 16] + (rot(x, 7) ^ rot(x, 18) ^ (x >>> 3)) + w[i - 7] + (rot(y, 17) ^ rot(y, 19) ^ (y >>> 10))) | 0;
      }
    }
    let [a, c, d, e, f, g, h, k] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (k + (rot(f, 6) ^ rot(f, 11) ^ rot(f, 25)) + ((f & g) ^ (~f & h)) + K[i] + w[i]) | 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & c) ^ (a & d) ^ (c & d))) | 0;
      k = h; h = g; g = f; f = (e + t1) | 0; e = d; d = c; c = a; a = (t1 + t2) | 0;
    }
    [a, c, d, e, f, g, h, k].forEach((v, i) => { H[i] = (H[i] + v) | 0; });
  }
  return H.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
const hashPin = (pin) => sha256('apero-pos:' + pin);

// ═════════════════════════════ Constantes y estado ═════════════════════════════
const MEDIOS = ['Efectivo', 'Débito', 'Crédito', 'Transferencia', 'Otro'];
const ZONAS = ['Salón', 'Terraza', 'Barra'];
const ROLES = { garzon: 'Garzón', cajero: 'Cajero', admin: 'Administrador' };
const DESTINOS = { cocina: 'Cocina', bar: 'Bar', ninguno: 'Sin comanda', caja: 'Caja' };
const SECCIONES = [
  ['mesas', 'Mesas', ['garzon', 'cajero', 'admin']],
  ['caja', 'Caja', ['cajero', 'admin']],
  ['reportes', 'Reportes', ['admin']],
  ['impresion', 'Impresión', ['garzon', 'cajero', 'admin']],
  ['admin', 'Administración', ['admin']],
];
const CAJEROS = ['cajero', 'admin'];
const NOTAS = ['Sin hielo', 'Sin cebolla', 'Sin sal', 'Sin gluten', 'Vegano', 'Para compartir', 'Bien cocido', 'A punto', 'Para llevar', 'Va después'];
const CONFIG_INICIAL = {
  nombreLocal: 'Apero Restobar', direccion: '', propinaPct: 10, corteHora: 6, anchoTicket: 42,
  mensajePrecuenta: 'Gracias por tu visita', impresoras: { cocina: '', bar: '', caja: '' },
};
const DIA = 86400000;

const sesion = {
  leer(k) { try { return JSON.parse(sessionStorage.getItem('apero-' + k)); } catch { return null; } },
  guardar(k, v) { try { sessionStorage.setItem('apero-' + k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
};

let store;
function guardado(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } return null; }
const S = {
  d: { config: [], usuarios: [], productos: [], mesas: [], cuentas: [], turnos: [], impresiones: [] },
  listas: new Set(), usuarioId: sesion.leer('usuario'), pin: '', pinError: '', errorLogin: '',
  vista: 'mesas', cuentaId: null, nuevas: new Map(), tab: 'carta', categoria: '', buscar: '',
  cobros: sesion.leer('cobros') || {}, ocupado: false,
  zona: '', buscarMesa: '', vistaMesas: guardado('apero-vista-mesas') || 'redondas', menuOculto: guardado('apero-menu-oculto') === '1', menuAbierto: false, grupos: {}, irA: null,
  caja: {}, hist: null, rep: { periodo: 'hoy' }, filtroImp: '', adminTab: 'carta', admBuscar: '', admCat: '',
};
const cfg = () => ({ ...CONFIG_INICIAL, ...S.d.config.find((c) => c.id === 'general') });
const usuario = () => S.d.usuarios.find((u) => u.id === S.usuarioId && u.activo) || null;
const turnoAbierto = () => [...S.d.turnos].sort((a, b) => a.abiertoEn - b.abiertoEn)[0] || null;
const impresiones = () => S.d.impresiones.filter((i) => i.creada >= Date.now() - DIA).sort((a, b) => b.creada - a.creada);

// ═════════════════════════════ Cálculos ═════════════════════════════
const inicioDia = (iso) => { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d, cfg().corteHora).getTime(); };
const diaOperativo = (ms) => { const d = new Date(ms); d.setHours(d.getHours() - cfg().corteHora); return isoDia(d); };
const sumarDias = (iso, n) => { const [a, m, d] = iso.split('-').map(Number); return isoDia(new Date(a, m - 1, d + n)); };

const lineas = (c) => Object.entries(c.items || {}).map(([id, l]) => ({ ...l, id })).sort((a, b) => a.agregadoEn - b.agregadoEn || natural(a.id, b.id));
const vigentes = (c) => lineas(c).filter((l) => !l.anulado);
const pendientes = (c) => vigentes(c).filter((l) => !l.enviado);
const importe = (l) => l.precio * l.cant;

function totales(c) {
  const subtotal = suma(vigentes(c), importe);
  const d = c.descuento;
  const descuento = !d ? 0 : Math.min(subtotal, d.tipo === 'pct' ? Math.round(subtotal * d.valor / 100) : d.valor);
  return { subtotal, descuento, total: subtotal - descuento };
}
const nombreMesa = (n) => (/^\d+$/.test(n) ? `Mesa ${n}` : n);
const etiqueta = (c) => (c.mesaNombre ? nombreMesa(c.mesaNombre) + (c.nombre ? ` · ${c.nombre}` : '') : c.nombre || 'Sin nombre');

// Una sola función para la caja, el cierre y los reportes.
function resumen(cuentas, turno) {
  const pagadas = cuentas.filter((c) => c.estado === 'pagada');
  const medios = Object.fromEntries(MEDIOS.map((m) => [m, 0]));
  for (const c of pagadas) for (const p of c.pagos || []) medios[p.medio] = (medios[p.medio] || 0) + p.monto;
  const anulados = cuentas.flatMap((c) => (c.estado === 'anulada' ? lineas(c).filter((l) => l.enviado || l.anulado) : lineas(c).filter((l) => l.anulado)));
  const ventas = suma(pagadas, (c) => c.totales.total);
  const mov = Object.values(turno?.movimientos || {});
  const ingresos = suma(mov.filter((m) => m.tipo === 'ingreso'), (m) => m.monto);
  const retiros = suma(mov.filter((m) => m.tipo === 'retiro'), (m) => m.monto);
  const fondo = turno?.fondo || 0;
  return {
    ventas, cuentas: pagadas.length, promedio: pagadas.length ? Math.round(ventas / pagadas.length) : 0,
    propinas: suma(pagadas, (c) => c.propina || 0), descuentos: suma(pagadas, (c) => c.totales.descuento),
    anulado: suma(anulados, importe), anulados: suma(anulados, (l) => l.cant), medios,
    fondo, ingresos, retiros, esperado: fondo + medios.Efectivo + ingresos - retiros,
  };
}

// ═════════════════════════════ Tickets ═════════════════════════════
function envolver(texto, ancho) {
  if (texto.length <= ancho) return [texto];
  const sangria = texto.match(/^ */)[0], r = [];
  let l = sangria;
  for (let p of texto.trim().split(/ +/)) {
    while (p.length > ancho - sangria.length) {
      if (l.trim()) { r.push(l); l = sangria; }
      r.push(sangria + p.slice(0, ancho - sangria.length));
      p = p.slice(ancho - sangria.length);
    }
    if (!p) continue;
    const junto = l.trim() ? `${l} ${p}` : sangria + p;
    if (junto.length > ancho) { r.push(l); l = sangria + p; } else l = junto;
  }
  if (l.trim()) r.push(l);
  return r;
}
// Texto a la izquierda y monto alineado a la derecha.
function izqDer(a, b, ancho) {
  if (a.length + b.length + 1 <= ancho) return [a + ' '.repeat(ancho - a.length - b.length) + b];
  const r = envolver(a, ancho), u = r.pop();
  return u.length + b.length + 1 <= ancho ? [...r, u + ' '.repeat(ancho - u.length - b.length) + b] : [...r, u, ' '.repeat(ancho - b.length) + b];
}
function ticketHtml(ls, ancho) {
  return `<div class="papel" style="--w:${ancho}">${ls.map((t) => {
    let c = '', m;
    while ((m = /^(\^\^|##|\*\*)/.exec(t))) { c += { '^^': ' c', '##': ' g', '**': ' n' }[m[0]]; t = t.slice(2); }
    if (t === '--') t = '-'.repeat(ancho);
    return envolver(t, c.includes('g') ? Math.floor(ancho / 2) : ancho).map((x) => `<div class="${c.trim()}">${esc(x)}</div>`).join('');
  }).join('')}</div>`;
}
const impresion = (destino, tipo, titulo, ls) => ({
  destino, tipo, titulo, lineas: ls, creada: Date.now(), impresa: false, error: null, por: usuario()?.nombre || '',
});
function lineasPedido(titulo, c, ls, extra = [], en = Date.now()) {
  const w = cfg().anchoTicket;
  return [`^^##${titulo}`, `^^##${etiqueta(c)}`, ...izqDer(`Garzón: ${c.garzonNombre}`, hhmm(en), w), '--',
    ...ls.flatMap((l) => [`##${l.cant} x ${l.nombre}`, ...(l.nota ? [`  > ${l.nota}`] : [])]), '--', ...extra];
}
function agrupar(ls) {
  const g = new Map();
  for (const l of ls) {
    const k = `${l.nombre}|${l.precio}`;
    g.set(k, { nombre: l.nombre, precio: l.precio, categoria: l.categoria, cant: (g.get(k)?.cant || 0) + l.cant });
  }
  return [...g.values()];
}
function lineasPrecuenta(c) {
  const g = cfg(), w = g.anchoTicket, t = totales(c), prop = Math.round(t.total * g.propinaPct / 100);
  return [`^^##${g.nombreLocal}`, ...(g.direccion ? [`^^${g.direccion}`] : []), `^^**PRE-CUENTA`,
    ...izqDer(etiqueta(c), `${fecha(Date.now())} ${hhmm(Date.now())}`, w), `Garzón: ${c.garzonNombre}`, '--',
    ...agrupar(vigentes(c)).flatMap((l) => izqDer(`${l.cant} x ${l.nombre}`, clp(importe(l)), w)), '--',
    ...izqDer('Subtotal', clp(t.subtotal), w), ...(t.descuento ? izqDer('Descuento', clp(-t.descuento), w) : []),
    ...izqDer('TOTAL', clp(t.total), w).map((x) => '**' + x),
    ...izqDer(`Propina sugerida (${g.propinaPct}%)`, clp(prop), w),
    ...izqDer('TOTAL CON PROPINA', clp(t.total + prop), w).map((x) => '**' + x), '--',
    ...(g.mensajePrecuenta ? [`^^${g.mensajePrecuenta}`] : []), '^^NO VÁLIDO COMO BOLETA'];
}
function lineasCierre(t) {
  const w = cfg().anchoTicket, r = t.resumen, f = (a, b) => izqDer(a, b, w);
  return [`^^##CIERRE DE TURNO`, `^^${cfg().nombreLocal}`, '--',
    ...f('Abierto', `${fecha(t.abiertoEn)} ${hhmm(t.abiertoEn)}`), `Por: ${t.abiertoPor}`,
    ...f('Cerrado', `${fecha(t.cerradoEn)} ${hhmm(t.cerradoEn)}`), `Por: ${t.cerradoPor}`, '--',
    ...f('Ventas', clp(r.ventas)).map((x) => '**' + x), ...f('Propinas', clp(r.propinas)), ...f('Cuentas cobradas', String(r.cuentas)),
    ...f('Ticket promedio', clp(r.promedio)), ...f('Descuentos', clp(r.descuentos)), ...f(`Anulados (${r.anulados})`, clp(r.anulado)), '--',
    '**Cobrado por medio (con propina)', ...Object.entries(r.medios).flatMap(([m, v]) => f(m, clp(v))), '--',
    '**Efectivo', ...f('Fondo inicial', clp(r.fondo)), ...f('Ventas en efectivo', clp(r.medios.Efectivo)), ...f('Ingresos', clp(r.ingresos)),
    ...f('Retiros', clp(-r.retiros)), ...f('Debería haber', clp(r.esperado)).map((x) => '**' + x),
    ...f('Contado', clp(t.contado)), ...f('Diferencia', clp(t.diferencia)).map((x) => '**' + x),
    ...(t.obs ? ['--', `Obs: ${t.obs}`] : [])];
}

// ═════════════════════════════ Dibujo, modales y avisos ═════════════════════════════
// Cambia el contenido sin perder el foco, el cursor, los desplazamientos ni lo escrito en campos data-u.
function dibujar(el, html, conservar = true) {
  if (el._html === html) return;
  const act = document.activeElement, foco = el.contains(act) && act.id ? act : null;
  const f = foco && { id: foco.id, a: foco.selectionStart, b: foco.selectionEnd };
  const vals = conservar ? $$('[data-u]', el).map((i) => [i.id, i.type === 'checkbox' ? i.checked : i.value]) : [];
  const scr = conservar ? $$('[data-scroll]', el).map((i) => [i.id, i.scrollTop, i.scrollLeft]) : [];
  el.innerHTML = html;
  el._html = html;
  for (const [id, v] of vals) { const i = document.getElementById(id); if (i) { if (i.type === 'checkbox') i.checked = v; else i.value = v; } }
  for (const [id, t, l] of scr) { const i = document.getElementById(id); if (i) { i.scrollTop = t; i.scrollLeft = l; } }
  if (f) {
    const i = document.getElementById(f.id);
    i?.focus({ preventScroll: true });
    if (i && f.a != null) try { i.setSelectionRange(f.a, f.b); } catch { /* tipo sin cursor */ }
  }
}

let M = null; // modal abierto: { html: () => texto, ...datos }
function abrirModal(m) {
  M = { origen: document.activeElement, ...m };
  pintarModal(false);
  ($('#modal [autofocus]') || $('#modal .ventana'))?.focus();
}
function cerrarModal() {
  const c = M?.alCerrar;
  M = null;
  dibujar($('#modal'), '');
  c?.();
  render();
}
function pintarModal(conservar = true) {
  if (!M) return;
  dibujar($('#modal'), `<div class="velo"><div class="ventana ${M.clase || ''}" role="dialog" aria-modal="true" aria-label="${esc(M.titulo)}" tabindex="-1" id="ventana" data-scroll>
    <div class="fila entre" style="flex-wrap:nowrap"><h2>${esc(M.titulo)}</h2><button class="cerrar" data-act="cerrarModal" aria-label="Cerrar">✕</button></div>${M.html()}</div></div>`, conservar);
}
function confirmar(titulo, texto, boton, fn, peligro = true) {
  abrirModal({ titulo, html: () => `<p>${esc(texto)}</p><div class="acciones"><button class="btn" data-act="cerrarModal">Volver</button><button class="btn ${peligro ? 'peligro' : 'p'}" data-act="confirmar">${esc(boton)}</button></div>`, ok: fn });
}
function toast(texto, malo = false) {
  const d = document.createElement('div');
  d.textContent = texto;
  if (malo) d.className = 'mal';
  $('#toast').append(d);
  while ($('#toast').children.length > 2) $('#toast').firstChild.remove();
  setTimeout(() => d.remove(), malo ? 6000 : 3500);
}
function falla(e) {
  if (e instanceof Aviso) return toast(e.message, true);
  console.error(e);
  const permiso = e?.code === 'permission-denied';
  toast(permiso ? 'La nube rechazó la operación: revisa las reglas o vuelve a conectar el equipo.' : `No se pudo completar: ${e?.message || e}`, true);
}
// Evita que un doble toque ejecute dos veces una operación con la nube.
async function unaVez(fn) {
  if (S.ocupado) return;
  S.ocupado = true;
  render(); pintarModal();
  try { await fn(); } catch (e) { falla(e); } finally { S.ocupado = false; render(); pintarModal(); }
}
const bloq = (si) => (si || S.ocupado ? 'disabled' : '');

const tecladoPin = (n, error) => `<div class="puntos" role="img" aria-label="${n} de 4 dígitos">${[0, 1, 2, 3].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>
  <div class="alto-error" role="alert">${esc(error)}</div>
  <div class="teclado">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => `<button data-act="pin" data-k="${k}">${k}</button>`).join('')}<span></span><button data-act="pin" data-k="0">0</button><button data-act="pin" data-k="x" aria-label="Borrar">⌫</button></div>`;

function teclaPin(k) {
  const auth = M?.autoriza;
  const o = auth ? M : S;
  if (k === 'x') { o.pin = o.pin.slice(0, -1); } else if (o.pin.length < 4) { o.pinError = ''; o.pin += k; }
  if (o.pin.length === 4) {
    const h = hashPin(o.pin), u = S.d.usuarios.find((x) => x.activo && x.pinHash === h);
    o.pin = '';
    if (!u) o.pinError = 'PIN incorrecto';
    else if (!auth) { S.usuarioId = u.id; sesion.guardar('usuario', u.id); S.vista = 'mesas'; } else if (!auth.roles.includes(u.rol)) o.pinError = `${u.nombre} no puede autorizar esto`;
    else { M = null; dibujar($('#modal'), ''); auth.fn(u); return; }
  }
  if (auth) pintarModal(); else render();
}
function autorizar(roles, accion, fn) {
  if (roles.includes(usuario()?.rol)) return fn(usuario());
  abrirModal({ titulo: 'Se necesita autorización', pin: '', pinError: '', autoriza: { roles, fn },
    html: () => `<p>${esc(accion)}: ingresa el PIN de un cajero o administrador.</p>${tecladoPin(M.pin.length, M.pinError)}` });
}

// ═════════════════════════════ Pantallas ═════════════════════════════
let pulsando = false, pendiente = false, vistaPrevia = '';
function render() {
  if (pulsando) { pendiente = true; return; } // no cambiar los botones mientras se tocan
  const clave = `${usuario()?.id}|${S.vista}|${S.cuentaId}|${S.adminTab}`;
  dibujar($('#app'), pantalla(), clave === vistaPrevia);
  if (clave !== vistaPrevia && vistaPrevia) scrollTo(0, 0);
  vistaPrevia = clave;
  if (S.irA) { const el = document.getElementById(S.irA); if (el) { S.irA = null; el.scrollIntoView({ block: 'start' }); } }
  efectos();
}
function pantalla() {
  if (!store) return '<p class="cargando">Cargando Apero POS…</p>';
  if (store.modo === 'firebase' && !store.user) return vConectar();
  if (!S.listas.has('usuarios') || !S.listas.has('config')) return `<p class="cargando">${store.enLinea ? 'Cargando datos…' : 'Sin internet. Este equipo necesita conexión la primera vez.'}</p>`;
  if (!S.d.usuarios.length) return vPrimerAdmin();
  const u = usuario();
  if (!u) return vPin();
  if (S.vista !== 'cuenta' && !SECCIONES.some((s) => s[0] === S.vista && s[2].includes(u.rol))) S.vista = 'mesas';
  const t = turnoAbierto(), cola = impresiones().filter((i) => i.impresa !== true).length;
  const v = { mesas: vMesas, cuenta: vCuenta, caja: vCaja, reportes: vReportes, impresion: vImpresion, admin: vAdmin }[S.vista];
  return `${store.modo === 'demo' ? '<div class="franja-demo">Modo demo: los datos se guardan solo en este navegador</div>' : ''}
  <header class="barra"><button class="btn-ico" data-act="menuBoton" aria-label="Menú" aria-controls="menu" aria-expanded="${S.menuAbierto || !S.menuOculto}">${icono('menu')}</button><div class="marca crece"><b>Apero</b> POS</div>
    ${store.enLinea ? '' : '<span class="chip mal">Sin internet</span>'}
    ${cola ? `<button class="chip aviso" data-act="ir" data-v="impresion" title="Tickets sin imprimir" aria-label="${cola} tickets sin imprimir">🖨 ${cola}</button>` : ''}
    <span class="chip ${t ? 'ok' : 'mal'}">${t ? `Turno ${hhmm(t.abiertoEn)}` : 'Caja cerrada'}</span>
    <div class="quien"><strong>${esc(u.nombre)}</strong><br><span class="suave">${ROLES[u.rol]}</span></div>
    <button class="btn" data-act="salir" aria-label="Cambiar usuario" title="Cambiar usuario">⇄</button></header>
  <div class="marco ${S.menuOculto ? 'sin-menu' : ''} ${S.menuAbierto ? 'menu-abierto' : ''}">
    <aside class="menu" id="menu" data-scroll aria-label="Menú">${menuHtml(u)}</aside><div class="velo-menu" data-act="cerrarMenu"></div>
    <main class="contenido">${v()}</main></div>`;
}
const vConectar = () => `<main class="entrada"><h1>Apero POS</h1><p class="suave">Conecta este equipo con la cuenta del local. Se hace una sola vez.</p>
  <form class="pila" data-submit="conectar"><label class="campo">Correo<input id="email" name="email" type="email" autocomplete="username" required data-u></label>
  <label class="campo">Contraseña<input id="pass" name="pass" type="password" autocomplete="current-password" required data-u></label>
  <div class="alto-error" role="alert">${esc(S.errorLogin)}</div><button class="btn p grande" ${bloq()}>Conectar equipo</button></form></main>`;
const vPrimerAdmin = () => `<main class="entrada"><h1>Apero POS</h1><h2>Crear el primer administrador</h2>
  <form class="pila" data-submit="primerAdmin"><label class="campo">Nombre<input id="pa-nombre" name="nombre" required maxlength="40" data-u></label>
  <label class="campo">PIN de 4 dígitos<input id="pa-pin" name="pin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" required data-u></label>
  <button class="btn p grande">Crear y entrar</button></form></main>`;
const vPin = () => `<main class="entrada"><h1>Apero POS</h1><p class="suave">Ingresa tu PIN</p>${tecladoPin(S.pin.length, S.pinError)}
  ${store.modo === 'demo' ? `<p class="chico suave">PIN de prueba:<br>${PINES_DEMO.map(([n, p]) => `${esc(n)} ${p}`).join(' · ')}</p>` : ''}</main>`;

// ── Íconos y menú lateral ──
const ICONOS = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  flecha: '<path d="m9 5 7 7-7 7"/>',
  inicio: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
  local: '<path d="M3.5 9h17L19 4H5z"/><path d="M5 9v11h14V9"/><path d="M9.5 20v-6h5v6"/><path d="M3.5 9a2.8 2.8 0 0 0 5.7 0 2.8 2.8 0 0 0 5.6 0 2.8 2.8 0 0 0 5.7 0"/>',
  operaciones: '<path d="M19.5 10.5A7.7 7.7 0 0 0 5.7 7.2L4 9"/><path d="M4 4.5V9h4.5"/><path d="M4.5 13.5a7.7 7.7 0 0 0 13.8 3.3L20 15"/><path d="M20 19.5V15h-4.5"/>',
  caja: '<rect x="3" y="6" width="18" height="13" rx="2"/><circle cx="12" cy="12.5" r="2.6"/><path d="M6.5 9.5h.01M17.5 15.5h.01"/>',
  reportes: '<rect x="3.5" y="14" width="4" height="6"/><rect x="10" y="9" width="4" height="11"/><rect x="16.5" y="4" width="4" height="16"/>',
  productos: '<path d="M3.5 12.5V4h8.5l9 9-8.5 8.5z"/><circle cx="8" cy="8.5" r="1.5"/>',
  personas: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16.2 14.1A5 5 0 0 1 21.5 19.5"/>',
  config: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8 14 5.3l3.1-.6.9 3.1 3 1.1-1.1 3.1 1.1 3.1-3 1.1-.9 3.1-3.1-.6-2 2.5-2-2.5-3.1.6-.9-3.1-3-1.1 1.1-3.1L2.9 9l3-1.1.9-3.1 3.1.6z"/>',
  cubiertos: '<path d="M7 3v6.5a2 2 0 0 0 4 0V3M9 3v18"/><path d="M17 21V3c-2 1.5-3 4-3 7.5V13h3"/>',
  cruzados: '<g transform="rotate(-38 12 12)"><path d="M10 3v6.5a2 2 0 0 0 4 0V3M12 3v18"/></g><g transform="rotate(38 12 12)"><path d="M13.5 21V3c-2 1.5-3 4-3 7.5V13h3"/></g>',
  listo: '<circle cx="12" cy="12" r="9.5" class="relleno"/><path d="m7.8 12.4 2.9 2.9 5.6-5.8"/>',
  vista: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
};
const icono = (k, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONOS[k]}</svg>`;

// Cada opción: [texto, { v: vista, tab: pestaña de Administración, sec: id al que bajar, act: acción, p: período }]
function opcionesMenu(u) {
  const cj = CAJEROS.includes(u.rol), ad = u.rol === 'admin';
  return [
    { k: 'operaciones', n: 'Operaciones', ico: 'operaciones', hijos: [['Mapa de mesas', { v: 'mesas' }], ['Cuenta rápida (barra / para llevar)', { v: 'mesas', act: 'cuentaRapida' }], ['Impresión', { v: 'impresion' }]] },
    cj && { k: 'caja', n: 'Caja', ico: 'caja', hijos: [['Turno actual', { v: 'caja' }], ['Efectivo en caja', { v: 'caja', sec: 'caja-efectivo' }], ['Historial de turnos', { v: 'caja', sec: 'caja-historial' }]] },
    ad && { k: 'reportes', n: 'Reportes', ico: 'reportes', hijos: [['Indicadores', { v: 'reportes' }], ['Ventas por día', { v: 'reportes', sec: 'rep-dia', p: 'd7' }], ['Ventas por hora', { v: 'reportes', sec: 'rep-hora' }], ['Venta por categoría', { v: 'reportes', sec: 'rep-cat' }], ['Detalle de pagos', { v: 'reportes', sec: 'rep-medios' }], ['Venta productos', { v: 'reportes', sec: 'rep-prod' }], ['Ventas por garzón', { v: 'reportes', sec: 'rep-garzon' }]] },
    ad && { k: 'productos', n: 'Productos', ico: 'productos', hijos: [['Carta', { v: 'admin', tab: 'carta' }], ['Nuevo producto', { v: 'admin', tab: 'carta', act: 'producto' }], ['Importar desde Excel', { v: 'admin', tab: 'carta', act: 'importar' }]] },
    ad && { k: 'personas', n: 'Personas', ico: 'personas', hijos: [['Usuarios y PIN', { v: 'admin', tab: 'usuarios' }], ['Nuevo usuario', { v: 'admin', tab: 'usuarios', act: 'editarUsuario' }]] },
    ad && { k: 'config', n: 'Configuración', ico: 'config', hijos: [['Mesas', { v: 'admin', tab: 'mesas' }], ['Local y tickets', { v: 'admin', tab: 'config' }], ['Impresoras', { v: 'admin', tab: 'config', sec: 'cfg-impresoras' }]] },
  ].filter(Boolean);
}
const esAqui = (o) => !!o && !o.act && !o.sec && !o.p && o.v === (S.vista === 'cuenta' ? 'mesas' : S.vista) && (!o.tab || o.tab === S.adminTab);
const datosOpcion = (o) => Object.entries(o).map(([k, v]) => `data-${k === 'act' ? 'then' : k}="${esc(v)}"`).join(' ');
function menuHtml(u) {
  const grupo = (g) => {
    const abierto = S.grupos[g.k] ?? g.hijos.some(([, o]) => esAqui(o));
    return `<button class="mi ${abierto ? 'abierto' : ''}" data-act="grupo" data-g="${g.k}" aria-expanded="${abierto}">${g.ico ? icono(g.ico) : ''}<span class="crece">${esc(g.n)}</span>${icono('flecha', 'flecha')}</button>
      ${abierto ? `<div class="sub">${g.hijos.map(([n, o]) => o ? `<button class="${esAqui(o) ? 'sel' : ''}" data-act="menu" ${datosOpcion(o)}>${esc(n)}</button>` : `<p>${esc(n)}</p>`).join('')}</div>` : ''}`;
  };
  return `<div class="menu-cab"><span class="marca"><b>Apero</b> POS</span><button class="btn-ico" data-act="cerrarMenu" aria-label="Cerrar menú">✕</button></div>
    <button class="mi ${S.vista === 'mesas' || S.vista === 'cuenta' ? 'sel' : ''}" data-act="menu" data-v="mesas">${icono('inicio')}<span class="crece">Inicio</span></button><hr>
    ${grupo({ k: 'local', n: cfg().nombreLocal, hijos: [[`${u.nombre} · ${ROLES[u.rol]}`, null], ['Cambiar usuario', { v: 'mesas', act: 'salir' }]] })}<hr>
    ${opcionesMenu(u).map(grupo).join('')}`;
}

// ── Mesas ──
const MESAS_VISTA = { redondas: 'Círculos', tarjetas: 'Tarjetas' };
function vMesas() {
  if (S.vistaMesas === 'tarjetas') return vMesasTarjetas();
  const abiertas = S.d.cuentas, idsMesas = new Set(S.d.mesas.map((m) => m.id));
  const zonas = [...new Set([...ZONAS, ...S.d.mesas.map((m) => m.zona)])].filter((z) => S.d.mesas.some((m) => m.zona === z));
  const q = sinTildes(S.buscarMesa.trim());
  const coincide = (nombre, cs) => !q || [nombre, ...cs.flatMap((c) => [c.nombre, c.garzonNombre])].some((x) => sinTildes(x || '').includes(q));
  const redonda = (titulo, aria, cs, attrs) => {
    if (!cs.length) return `<button class="mesa redonda" ${attrs} aria-label="${esc(aria)}, libre"><span class="num">${esc(titulo)}</span><span class="circ">${icono('cubiertos')}</span></button>`;
    const pend = cs.some((c) => pendientes(c).length);
    return `<button class="mesa redonda ocupada" ${attrs} aria-label="${esc(aria)}"><span class="num">${esc(titulo)}</span><span class="circ">${icono('cruzados')}${cs.length > 1 ? `<b class="insignia" title="${cs.length} cuentas">${cs.length}</b>` : ''}</span>
      <i class="garzon">${esc([...new Set(cs.map((c) => c.garzonNombre))].join(', '))}</i><span class="t">${hace(Math.min(...cs.map((c) => c.abiertaEn)))}</span><span class="monto">${clp(suma(cs, (c) => totales(c).total))}</span>
      ${pend ? '<span class="chip aviso">Por enviar</span>' : `<span class="enviado-ok" title="Todo enviado">${icono('listo')}</span>`}</button>`;
  };
  const sueltas = abiertas.filter((c) => (!c.mesaId || !idsMesas.has(c.mesaId)) && coincide(etiqueta(c), [c])).sort((a, b) => a.abiertaEn - b.abiertaEn);
  const ocupadas = S.d.mesas.filter((m) => abiertas.some((c) => c.mesaId === m.id)).length;
  const verZonas = zonas.filter((z) => !S.zona || S.zona === z).map((z) => {
    const ms = S.d.mesas.filter((m) => m.zona === z && coincide(m.nombre, cuentasDe(m.id))).sort(porOrden);
    return ms.length ? `<h2 class="zona">${esc(z)}</h2><div class="grilla redondas">${ms.map((m) => redonda(m.nombre, nombreMesa(m.nombre), cuentasDe(m.id), `data-act="mesa" data-id="${esc(m.id)}" data-n="${esc(m.nombre)}"`)).join('')}</div>` : '';
  }).join('');
  const verSueltas = (!S.zona || S.zona === 'rapidas') && sueltas.length ? `<h2 class="zona">Barra y para llevar</h2><div class="grilla redondas">${sueltas.map((c) => redonda(c.nombre || 'Sin nombre', etiqueta(c), [c], `data-act="abrirCuenta" data-id="${esc(c.id)}"`)).join('')}</div>` : '';
  const filtros = [['', 'Todo el local'], ...zonas.map((z) => [z, z]), ...(abiertas.some((c) => !c.mesaId || !idsMesas.has(c.mesaId)) ? [['rapidas', 'Barra y para llevar']] : [])];
  return `<div class="pila">
    <section class="mesas-cab"><div class="izq"><h1>Mesas</h1><p class="suave">${abiertas.length} ${abiertas.length === 1 ? 'cuenta abierta' : 'cuentas abiertas'} · ${clp(suma(abiertas, (c) => totales(c).total))} en consumo</p></div>
      <div class="centro"><strong class="grande">${ocupadas}</strong><span>${ocupadas === 1 ? 'Mesa ocupada' : 'Mesas ocupadas'}<br><span class="suave">Total ${S.d.mesas.length}</span></span></div>
      <button class="btn vista-btn" data-act="vistaMesas" title="Cambiar la forma de ver las mesas" aria-label="Vista: ${MESAS_VISTA[S.vistaMesas]}. Cambiar">${icono('vista')}<span>Vista: ${MESAS_VISTA[S.vistaMesas]}</span></button></section>
    <div class="fila herramientas">${filtros.map(([k, n]) => `<button class="btn ${S.zona === k ? 'sel' : ''}" data-act="zona" data-z="${esc(k)}">${esc(n)}</button>`).join('')}
      <button class="btn p" data-act="cuentaRapida">+ Cuenta rápida</button>
      <input id="buscar-mesa" class="crece" type="search" placeholder="Buscar mesa, cliente o garzón" aria-label="Buscar mesa, cliente o garzón" data-in="buscarMesa" value="${esc(S.buscarMesa)}" autocomplete="off"></div>
    ${turnoAbierto() ? '' : '<p class="aviso-caja">No hay un turno de caja abierto: se pueden tomar pedidos, pero no cobrar.</p>'}
    ${verSueltas}${verZonas}
    ${S.d.mesas.length && !verSueltas && !verZonas ? '<p class="panel suave">No hay mesas que coincidan con la búsqueda.</p>' : ''}
    ${S.d.mesas.length ? '' : sinMesas()}</div>`;
}
const sinMesas = () => `<div class="panel pila"><p>Todavía no hay mesas.${usuario().rol === 'admin' ? ' Créalas en Configuración > Mesas, o parte con una carta y mesas de ejemplo.' : ' Pídele a un administrador que las cree.'}</p>${usuario().rol === 'admin' ? '<button class="btn p" data-act="ejemplo">Cargar carta y mesas de ejemplo</button>' : ''}</div>`;
function vMesasTarjetas() {
  const abiertas = S.d.cuentas, zonas = [...new Set([...ZONAS, ...S.d.mesas.map((m) => m.zona)])];
  const idsMesas = new Set(S.d.mesas.map((m) => m.id));
  const pie = (cs) => `<div class="pie">${cs.some((c) => pendientes(c).length) ? '<span class="chip aviso">Por enviar</span>' : ''}${cs.length > 1 ? `<span class="chip">${cs.length} cuentas</span>` : ''}</div>`;
  const ocupada = (titulo, cs, attrs) => `<button class="mesa ocupada" ${attrs}><strong>${esc(titulo)}</strong><span class="monto">${clp(suma(cs, (c) => totales(c).total))}</span>
    <span class="chico">${esc([...new Set(cs.map((c) => c.garzonNombre))].join(', '))} · ${hace(Math.min(...cs.map((c) => c.abiertaEn)))}</span>${pie(cs)}</button>`;
  const sueltas = abiertas.filter((c) => !c.mesaId || !idsMesas.has(c.mesaId)).sort((a, b) => a.abiertaEn - b.abiertaEn);
  return `<div class="pila"><div class="fila entre"><div><h1>Mesas</h1><p class="suave">${abiertas.length} ${abiertas.length === 1 ? 'cuenta abierta' : 'cuentas abiertas'} · ${clp(suma(abiertas, (c) => totales(c).total))} en consumo</p></div>
    <div class="fila"><button class="btn vista-btn" data-act="vistaMesas">${icono('vista')}<span>Vista: ${MESAS_VISTA[S.vistaMesas]}</span></button><button class="btn p" data-act="cuentaRapida">+ Cuenta rápida (barra / para llevar)</button></div></div>
    ${turnoAbierto() ? '' : '<p class="aviso-caja">No hay un turno de caja abierto: se pueden tomar pedidos, pero no cobrar.</p>'}
    ${sueltas.length ? `<h2>Barra y para llevar</h2><div class="grilla">${sueltas.map((c) => ocupada(etiqueta(c), [c], `data-act="abrirCuenta" data-id="${esc(c.id)}"`)).join('')}</div>` : ''}
    ${zonas.map((z) => {
    const ms = S.d.mesas.filter((m) => m.zona === z).sort(porOrden);
    return ms.length ? `<h2>${esc(z)}</h2><div class="grilla">${ms.map((m) => {
      const cs = abiertas.filter((c) => c.mesaId === m.id);
      return cs.length ? ocupada(nombreMesa(m.nombre), cs, `data-act="mesa" data-id="${esc(m.id)}" data-n="${esc(m.nombre)}"`) : `<button class="mesa" data-act="mesa" data-id="${esc(m.id)}" data-n="${esc(m.nombre)}"><strong>${esc(nombreMesa(m.nombre))}</strong><span class="suave">Libre</span></button>`;
    }).join('')}</div>` : '';
  }).join('')}
    ${S.d.mesas.length ? '' : sinMesas()}</div>`;
}
function crearCuenta({ mesa = null, nombre = '' }) {
  const u = usuario(), id = newId();
  const c = { mesaId: mesa?.id || null, mesaNombre: mesa?.nombre || '', nombre, garzonId: u.id, garzonNombre: u.nombre, estado: 'abierta', abiertaEn: Date.now(), items: {}, descuento: null };
  S.nuevas.set(id, { ...c, id });
  store.set('cuentas', id, c);
  verCuenta(id);
}
function verCuenta(id) {
  if (M) { M = null; dibujar($('#modal'), ''); }
  Object.assign(S, { vista: 'cuenta', cuentaId: id, tab: 'carta', buscar: '', categoria: '' });
  render();
}
const cuentasDe = (mesaId) => S.d.cuentas.filter((c) => c.mesaId === mesaId).sort((a, b) => natural(a.nombre, b.nombre) || a.abiertaEn - b.abiertaEn);
function siguienteLetra(cs) {
  const usadas = new Set(cs.map((c) => c.nombre));
  return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((l) => !usadas.has(l)) || String(cs.length + 1);
}
// Si la primera cuenta no tiene nombre, pasa a ser la "A" antes de crear otra en la misma mesa.
function nombreNuevaCuenta(mesaId) {
  const cs = cuentasDe(mesaId), sin = cs.filter((c) => !c.nombre);
  for (const c of sin) { c.nombre = siguienteLetra(cs); store.update('cuentas', c.id, { nombre: c.nombre }); }
  return siguienteLetra(cs);
}

// ── Cuenta ──
function cuentaActual(id = S.cuentaId) {
  const c = S.d.cuentas.find((x) => x.id === id);
  if (c) S.nuevas.delete(id);
  return c || S.nuevas.get(id) || null;
}
function vCuenta() {
  const c = cuentaActual();
  if (!c) return '<div class="panel pila"><p>Esta cuenta ya no está abierta: se cobró o se anuló.</p><button class="btn p" data-act="ir" data-v="mesas">Volver a Mesas</button></div>';
  const t = totales(c), n = suma(vigentes(c), (l) => l.cant), pend = pendientes(c), env = lineas(c).filter((l) => l.enviado || l.anulado);
  const act = S.d.productos.filter((p) => p.activo).sort(porOrden), cats = [...new Set(act.map((p) => p.categoria))];
  const q = sinTildes(S.buscar.trim()), cat = cats.includes(S.categoria) ? S.categoria : cats[0];
  const prods = act.filter((p) => (q ? sinTildes(p.nombre).includes(q) : p.categoria === cat));
  const nPend = suma(pend, (l) => l.cant);
  return `<div class="fila" style="margin-bottom:12px"><button class="btn" data-act="ir" data-v="mesas">← Mesas</button></div>
  <div class="cuenta" data-tab="${S.tab}"><div class="pestanas"><button class="btn ${S.tab === 'carta' ? 'sel' : ''}" data-act="tab" data-t="carta">Carta</button><button class="btn ${S.tab === 'ticket' ? 'sel' : ''}" data-act="tab" data-t="ticket">Cuenta · ${n} · ${clp(t.total)}</button></div>
  <section class="carta" aria-label="Carta"><input id="buscar" type="search" placeholder="Buscar en la carta" aria-label="Buscar en la carta" data-in="buscar" value="${esc(S.buscar)}">
    ${q ? '' : `<div class="cats" id="cats" data-scroll>${cats.map((k) => `<button class="btn ${k === cat ? 'sel' : ''}" data-act="categoria" data-c="${esc(k)}">${esc(k)}</button>`).join('')}</div>`}
    <div class="productos">${prods.map((p) => `<button class="prod ${p.destino}" data-act="agregar" data-id="${esc(p.id)}"><span>${esc(p.nombre)}</span><span>${clp(p.precio)}</span></button>`).join('')}</div>
    ${prods.length ? '' : `<p class="suave">${q ? 'Ningún producto coincide con la búsqueda.' : 'La carta está vacía.'}</p>`}</section>
  <section class="ticket panel" aria-label="Cuenta"><header><div class="fila entre"><h2>${esc(etiqueta(c))}</h2><span class="suave chico">${esc(c.garzonNombre)} · ${hhmm(c.abiertaEn)}</span></div>
    <div class="fila" style="gap:2px 12px"><button class="enlace" data-act="renombrar">Nombre</button><button class="enlace" data-act="mover">Mover</button><button class="enlace" data-act="separar">Separar</button><button class="enlace rojo" data-act="anularCuenta">Anular cuenta</button></div></header>
    <div class="lineas" id="lineas" data-scroll>
    ${!lineas(c).length ? '<p class="suave" style="padding:24px 0;text-align:center">Toca un producto de la carta para agregarlo.</p>' : ''}
    ${pend.length ? `<h3>Por enviar</h3>${pend.map((l) => `<div class="linea"><span class="cant"><button data-act="menos" data-l="${esc(l.id)}" aria-label="Quitar uno">−</button><b>${l.cant}</b><button data-act="mas" data-l="${esc(l.id)}" aria-label="Agregar uno">+</button></span><span class="nombre">${esc(l.nombre)}</span><span class="precio">${clp(importe(l))}</span>
      <div class="detalle"><span>${esc(l.nota)}</span><button class="enlace" data-act="nota" data-l="${esc(l.id)}">${l.nota ? 'Cambiar nota' : 'Agregar nota'}</button></div></div>`).join('')}` : ''}
    ${env.length ? `<h3>Enviado</h3>${env.map((l) => `<div class="linea ${l.anulado ? 'anulada' : ''}"><b>${l.cant}</b><span class="nombre">${esc(l.nombre)}</span><span class="precio">${clp(importe(l))}</span>
      <div class="detalle"><span>${l.anulado ? `Anulado: ${esc(l.motivo)}` : `✓ ${DESTINOS[l.destino]} ${l.enviadoEn ? hhmm(l.enviadoEn) : ''}${l.nota ? ' · ' + esc(l.nota) : ''}`}</span>${l.anulado ? '' : `<button class="enlace" data-act="anularLinea" data-l="${esc(l.id)}">Anular</button>`}</div></div>`).join('')}` : ''}</div>
    <footer><div class="sumas">${t.descuento ? `<div><span>Subtotal</span><span>${clp(t.subtotal)}</span></div><div><span>Descuento${c.descuento.tipo === 'pct' ? ` ${c.descuento.valor}%` : ''} (${esc(c.descuento.motivo)})</span><span>${clp(-t.descuento)}</span></div>` : ''}<div class="total"><span>Total</span><span>${clp(t.total)}</span></div></div>
      <button class="btn grande ${pend.length ? 'p' : ''}" data-act="enviar" ${bloq(!pend.length)}>Enviar comanda (${nPend})</button>
      <div class="acciones"><button class="btn" data-act="precuenta" ${bloq(!n)}>Pre-cuenta</button><button class="btn" data-act="descuento" ${bloq(!n)}>Descuento</button></div>
      <button class="btn grande ${pend.length ? '' : 'p'}" data-act="cobrar" ${bloq(pend.length || !n)}>Cobrar ${clp(t.total)}</button>
      ${pend.length ? '<p class="chico suave">Envía la comanda antes de cobrar.</p>' : ''}</footer></section></div>`;
}

// ── Cobro ──
function cobroCalc(id) {
  const c = cuentaActual(id), o = S.cobros[id], t = totales(c);
  const propina = o.prop.pct != null ? Math.round(t.total * o.prop.pct / 100) : o.prop.monto || 0;
  const aPagar = t.total + propina, pagado = suma(o.pagos, (p) => p.monto), falta = aPagar - pagado;
  const cuota = Math.ceil(aPagar / o.personas);
  return { c, o, t, propina, aPagar, falta, cuota, sugerido: Math.min(Math.max(falta, 0), cuota), vuelto: suma(o.pagos, (p) => p.vuelto || 0) };
}
function vCobro() {
  if (!cuentaActual(M.id)) return '<p>Esta cuenta ya no está abierta: se cobró o se anuló en otro equipo.</p>';
  const k = cobroCalc(M.id), { o } = k, pcts = [...new Set([0, 10, 15, cfg().propinaPct])].sort((a, b) => a - b);
  const escrito = monto(o.txt), efectivo = o.medio === 'Efectivo';
  const ayuda = efectivo && escrito > k.falta ? `Se registran ${clp(k.falta)} y el vuelto es ${clp(escrito - k.falta)}.` : efectivo ? 'Escribe lo que entrega el cliente.' : '';
  return `<div class="tres"><div class="cifra"><span>Consumo</span><strong>${clp(k.t.total)}</strong></div><div class="cifra"><span>Propina</span><strong>${clp(k.propina)}</strong></div><div class="cifra destaca"><span>A pagar</span><strong>${clp(k.aPagar)}</strong></div></div>
  <div class="campo"><span>Propina</span><div class="fila">${pcts.map((p) => `<button class="btn ${o.prop.pct === p ? 'sel' : ''}" data-act="propina" data-p="${p}">${p ? p + '%' : 'Sin propina'}</button>`).join('')}<input id="prop-otro" class="crece" style="min-width:120px" inputmode="numeric" placeholder="Otro monto" aria-label="Otro monto de propina" data-in="propinaOtro" value="${esc(o.prop.txt || '')}"></div></div>
  <div class="campo"><span>Dividir en partes iguales</span><div class="fila" style="gap:6px">${[1, 2, 3, 4, 5, 6].map((n) => `<button class="btn ${o.personas === n ? 'sel' : ''}" data-act="dividir" data-n="${n}">${n}</button>`).join('')}</div>${o.personas > 1 ? `<small>Cada persona paga ${clp(k.cuota)}</small>` : ''}</div>
  ${o.pagos.length ? `<div>${o.pagos.map((p, i) => `<div class="pago"><span><strong>${esc(p.medio)}</strong> ${clp(p.monto)}${p.vuelto ? `<br><span class="chico suave">Recibido ${clp(p.recibido)} · vuelto ${clp(p.vuelto)}</span>` : ''}</span><button class="enlace" data-act="quitarPago" data-i="${i}">Quitar</button></div>`).join('')}</div>` : ''}
  ${k.falta > 0 ? `<form data-submit="pagar"><div class="campo"><span>Falta ${clp(k.falta)}</span><div class="fila" style="gap:6px">${MEDIOS.map((m) => `<button type="button" class="btn ${o.medio === m ? 'sel' : ''}" data-act="medio" data-m="${m}">${m}</button>`).join('')}</div></div>
    <div class="fila" style="flex-wrap:nowrap"><input id="pago-monto" inputmode="numeric" autocomplete="off" placeholder="${clp(k.sugerido)}" aria-label="Monto" data-in="pagoMonto" value="${esc(o.txt)}"><button class="btn p">Agregar pago</button></div><p class="chico suave">${ayuda}</p></form>`
    : k.falta === 0 ? `<div class="listo">Pagado completo${k.vuelto ? `<b>Vuelto ${clp(k.vuelto)}</b>` : ''}</div>` : `<p class="error-caja">Hay ${clp(-k.falta)} de más. Quita un pago o ajusta la propina.</p>`}
  ${turnoAbierto() ? '' : '<p class="aviso-caja">No hay un turno abierto. Un cajero debe abrirlo en Caja para poder cobrar.</p>'}
  <button class="btn p grande" data-act="cerrarCuenta" ${bloq(k.falta !== 0 || !turnoAbierto())}>Cerrar cuenta</button><p class="chico suave">Recuerda emitir la boleta en la máquina de pago.</p>`;
}
const guardarCobros = () => sesion.guardar('cobros', S.cobros);
function tocarCobro(fn) { fn(S.cobros[M.id]); guardarCobros(); pintarModal(); }

// ── Caja ──
function efectos() {
  if (!usuario()) return;
  const t = turnoAbierto();
  if (S.vista === 'caja') {
    const k = `${t?.id}|${S.d.cuentas.length}|${Object.keys(t?.movimientos || {}).length}`;
    if (t && S.caja.clave !== k) cargarCaja(t.id, k);
    const h = t?.id || 'sin';
    if (S.hist?.clave !== h) cargarHistorial(h);
  }
  if (S.vista === 'reportes' && !S.rep.datos && !S.rep.cargando) cargarReporte();
}
async function cargarCaja(id, clave) {
  S.caja = { ...(S.caja.turno === id ? S.caja : {}), clave, turno: id };
  try {
    const cuentas = await store.query('cuentas', [['turnoId', '==', id]]);
    if (S.caja.clave === clave) { S.caja = { clave, turno: id, cuentas, deCache: cuentas.deCache }; render(); }
  } catch (e) { falla(e); }
}
async function cargarHistorial(clave) {
  S.hist = { clave, lista: S.hist?.lista };
  try {
    const l = await store.query('turnos', [['abiertoEn', '>=', Date.now() - 45 * DIA]]);
    S.hist = { clave, lista: l.filter((t) => !t.abierto).sort((a, b) => b.cerradoEn - a.cerradoEn).slice(0, 20) };
    render();
  } catch (e) { falla(e); }
}
const cifra = (n, v, extra = '') => `<div class="cifra"><span>${n}</span><strong class="${extra}">${v}</strong></div>`;
const graficoBarras = (filas) => {
  const max = Math.max(1, ...filas.map((f) => f[1]));
  return `<div class="barras">${filas.map(([n, v]) => `<span>${esc(n)}</span><i style="width:${Math.max(0, v / max * 100).toFixed(1)}%"></i><span class="der">${clp(v)}</span>`).join('')}</div>`;
};
const colorDif = (d) => (d === 0 ? 'verde' : 'rojo');
function vCaja() {
  const t = turnoAbierto();
  const historial = `<section class="panel pila" id="caja-historial"><h2>Últimos turnos cerrados</h2>${!S.hist?.lista ? '<p class="suave">Cargando…</p>' : S.hist.lista.length ? `<div class="tabla"><table><thead><tr><th>Cerrado</th><th class="opc">Por</th><th class="der">Ventas</th><th class="der">Diferencia</th><th></th></tr></thead><tbody>${S.hist.lista.map((x) => `<tr><td>${fecha(x.cerradoEn)}<br><span class="suave chico">${hhmm(x.cerradoEn)}</span></td><td class="opc">${esc(x.cerradoPor)}</td><td class="der">${clp(x.resumen?.ventas)}</td><td class="der fuerte ${colorDif(x.diferencia)}">${clp(x.diferencia)}</td><td class="der"><button class="enlace" data-act="reimprimirCierre" data-id="${esc(x.id)}">Imprimir</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="suave">Todavía no hay turnos cerrados.</p>'}</section>`;
  if (!t) {
    return `<div class="pila"><h1>Caja</h1><div class="dos"><form class="panel pila" data-submit="abrirTurno"><h2>Abrir turno</h2><label class="campo">Fondo inicial en efectivo<input id="fondo" name="fondo" inputmode="numeric" placeholder="$50.000" required data-u autocomplete="off"></label><button class="btn p grande" ${bloq()}>Abrir turno</button></form>${historial}</div></div>`;
  }
  const cargado = S.caja.turno === t.id && S.caja.cuentas, r = resumen(cargado ? S.caja.cuentas : [], t);
  const movs = Object.entries(t.movimientos || {}).sort((a, b) => b[1].en - a[1].en);
  const fila = (a, b, c = '') => `<tr class="${c}"><td>${a}</td><td class="der">${b}</td></tr>`;
  return `<div class="pila"><div class="fila entre"><div><h1>Caja</h1><p class="suave">Turno abierto el ${fecha(t.abiertoEn)} a las ${hhmm(t.abiertoEn)} por ${esc(t.abiertoPor)}</p></div><div class="fila"><button class="btn" data-act="actualizarCaja">Actualizar</button><button class="btn p" data-act="cerrarTurno" ${bloq()}>Cerrar turno</button></div></div>
    ${S.caja.deCache ? '<p class="aviso-caja">Sin conexión con la nube: pueden faltar ventas de otros equipos.</p>' : ''}
    ${cargado ? '' : '<p class="suave">Calculando…</p>'}
    <div class="cifras">${cifra('Ventas del turno', clp(r.ventas))}${cifra('Propinas', clp(r.propinas))}${cifra('Cuentas cobradas', r.cuentas)}${cifra('Ticket promedio', clp(r.promedio))}${cifra('Cuentas abiertas ahora', S.d.cuentas.length)}</div>
    <div class="dos"><section class="panel pila"><h2>Cobrado por medio de pago</h2><p class="chico suave">Incluye propinas.</p>${graficoBarras(Object.entries(r.medios))}<p class="chico suave">Descuentos: ${clp(r.descuentos)} · Productos anulados: ${r.anulados} (${clp(r.anulado)})</p></section>
    <section class="panel pila" id="caja-efectivo"><h2>Efectivo en caja</h2><table><tbody>${fila('Fondo inicial', clp(r.fondo))}${fila('Ventas en efectivo (con propina)', clp(r.medios.Efectivo))}${fila('Ingresos', clp(r.ingresos))}${fila('Retiros', clp(-r.retiros))}${fila('Debería haber', clp(r.esperado), 'fuerte')}</tbody></table>
      <div class="acciones"><button class="btn" data-act="movimiento" data-t="retiro">Registrar retiro</button><button class="btn" data-act="movimiento" data-t="ingreso">Registrar ingreso</button></div>
      ${movs.length ? `<table><tbody>${movs.map(([, m]) => `<tr><td>${m.tipo === 'retiro' ? 'Retiro' : 'Ingreso'}: ${esc(m.motivo)}<br><span class="chico suave">${hhmm(m.en)} · ${esc(m.por)}</span></td><td class="der">${clp(m.tipo === 'retiro' ? -m.monto : m.monto)}</td></tr>`).join('')}</tbody></table>` : ''}</section></div>${historial}</div>`;
}
function vCierre() {
  const { r, deCache } = M, n = monto(M.contado), d = n == null ? null : n - r.esperado, ab = S.d.cuentas.length;
  return `<div class="tres">${cifra('Ventas', clp(r.ventas))}${cifra('Propinas', clp(r.propinas))}${cifra('Debería haber', clp(r.esperado))}</div>
  ${deCache ? '<p class="error-caja">Sin conexión con la nube: pueden faltar ventas hechas en otros equipos. Es mejor esperar a tener internet para cerrar.</p>' : ''}
  ${ab ? `<p class="aviso-caja">Hay ${ab} ${ab === 1 ? 'cuenta abierta: pasa' : 'cuentas abiertas: pasan'} al próximo turno.</p>` : ''}
  <form data-submit="confirmarCierre"><label class="campo">Efectivo contado<input id="contado" inputmode="numeric" autocomplete="off" required autofocus data-in="contado" value="${esc(M.contado)}"></label>
  <p class="fuerte ${d == null ? '' : colorDif(d)}" id="cuadre" role="status">${d == null ? '&nbsp;' : d === 0 ? 'Cuadra exacto' : d > 0 ? `Sobran ${clp(d)}` : `Faltan ${clp(-d)}`}</p>
  <label class="campo">Observaciones<textarea id="obs" name="obs" maxlength="300" data-u></textarea></label>
  <button class="btn p grande" ${bloq()}>Cerrar turno e imprimir</button></form>`;
}

// ── Reportes ──
const PERIODOS = { hoy: 'Hoy', ayer: 'Ayer', d7: 'Últimos 7 días', d30: 'Últimos 30 días', mes: 'Este mes', mesAnt: 'Mes anterior' };
function rangoPeriodo(p) {
  const hoy = diaOperativo(Date.now()), [a, m] = hoy.split('-').map(Number);
  return {
    hoy: [hoy, hoy], ayer: [sumarDias(hoy, -1), sumarDias(hoy, -1)], d7: [sumarDias(hoy, -6), hoy], d30: [sumarDias(hoy, -29), hoy],
    mes: [hoy.slice(0, 8) + '01', hoy], mesAnt: [isoDia(new Date(a, m - 2, 1)), isoDia(new Date(a, m - 1, 0))],
  }[p];
}
async function cargarReporte() {
  const R = S.rep;
  if (R.periodo !== 'rango') [R.desde, R.hasta] = rangoPeriodo(R.periodo);
  R.cargando = true;
  const marca = R.marca = newId();
  try {
    const l = await store.query('cuentas', [['cerradaEn', '>=', inicioDia(R.desde)], ['cerradaEn', '<', inicioDia(sumarDias(R.hasta, 1))]]);
    if (S.rep.marca === marca) { R.datos = l; R.deCache = l.deCache; }
  } catch (e) { R.datos = []; falla(e); } finally { R.cargando = false; render(); }
}
function datosReporte() {
  const R = S.rep, pag = R.datos.filter((c) => c.estado === 'pagada');
  const g = (clave, valor) => { const m = new Map(); for (const c of pag) for (const [k, v] of clave(c)) m.set(k, (m.get(k) || 0) + (valor ? valor(v) : v)); return m; };
  const dias = [];
  for (let d = R.desde; d <= R.hasta && dias.length < 400; d = sumarDias(d, 1)) dias.push(d);
  const porDia = g((c) => [[diaOperativo(c.cerradaEn), c.totales.total]]), porHora = g((c) => [[new Date(c.cerradaEn).getHours(), c.totales.total]]);
  const horas = Array.from({ length: 24 }, (_, i) => (i + cfg().corteHora) % 24);
  const con = horas.map((h) => porHora.get(h) || 0), a = con.findIndex(Boolean), z = con.findLastIndex(Boolean);
  const ls = pag.flatMap(vigentes), cat = new Map();
  for (const l of ls) cat.set(l.categoria, (cat.get(l.categoria) || 0) + importe(l));
  const prods = new Map();
  for (const l of ls) { const x = prods.get(l.nombre) || { nombre: l.nombre, categoria: l.categoria, cant: 0, monto: 0 }; x.cant += l.cant; x.monto += importe(l); prods.set(l.nombre, x); }
  const gar = new Map();
  for (const c of pag) { const x = gar.get(c.garzonNombre) || { nombre: c.garzonNombre, cuentas: 0, ventas: 0, propinas: 0 }; x.cuentas++; x.ventas += c.totales.total; x.propinas += c.propina || 0; gar.set(c.garzonNombre, x); }
  return {
    r: resumen(R.datos), dias: dias.map((d) => [fechaDia(d).slice(0, 5), porDia.get(d) || 0]),
    horas: a < 0 ? [] : horas.slice(a, z + 1).map((h) => [`${dos(h)}:00`, porHora.get(h) || 0]),
    cats: [...cat].sort((x, y) => y[1] - x[1]), prods: [...prods.values()].sort((x, y) => y.cant - x.cant || y.monto - x.monto), garzones: [...gar.values()].sort((x, y) => y.ventas - x.ventas),
  };
}
function vReportes() {
  const R = S.rep, corte = `${dos(cfg().corteHora)}:00`;
  const cab = `<div><h1>Reportes</h1><p class="suave">Cada día va de las ${corte} a las ${corte} del día siguiente, para que la noche cuente completa.</p></div>
    <div class="fila">${Object.entries(PERIODOS).map(([k, n]) => `<button class="btn ${R.periodo === k ? 'sel' : ''}" data-act="periodo" data-p="${k}">${n}</button>`).join('')}</div>
    <form class="fila" data-submit="rango"><label class="campo">Desde<input type="date" id="desde" name="desde" required value="${R.desde || ''}"></label><label class="campo">Hasta<input type="date" id="hasta" name="hasta" required value="${R.hasta || ''}"></label><button class="btn" style="align-self:end">Ver rango</button></form>`;
  if (!R.datos) return `<div class="pila">${cab}<p class="suave">Cargando…</p></div>`;
  const D = datosReporte(), { r } = D, vis = R.todos ? D.prods : D.prods.slice(0, 15);
  const bloque = (t, filas, id) => `<section class="panel pila" id="${id}"><h2>${t}</h2>${graficoBarras(filas)}</section>`;
  return `<div class="pila">${cab}${R.deCache ? '<p class="aviso-caja">Sin conexión con la nube: los datos pueden estar incompletos.</p>' : ''}
    <div class="cifras">${cifra('Ventas (sin propina)', clp(r.ventas))}${cifra('Cuentas', r.cuentas)}${cifra('Ticket promedio', clp(r.promedio))}${cifra('Propinas', clp(r.propinas))}${cifra('Descuentos', clp(r.descuentos))}${cifra('Anulado', clp(r.anulado))}</div>
    ${!r.cuentas ? '<p class="panel">No hay ventas en este período.</p>' : `<div class="dos">${D.dias.length > 1 ? bloque('Ventas por día', D.dias, 'rep-dia') : ''}${bloque('Ventas por hora', D.horas, 'rep-hora')}${bloque('Ventas por categoría', D.cats, 'rep-cat')}${bloque('Cobrado por medio de pago', Object.entries(r.medios), 'rep-medios')}</div>
    <section class="panel pila" id="rep-prod"><div class="fila entre"><h2>Productos más vendidos</h2><button class="btn" data-act="csvProductos">Descargar CSV</button></div><p class="chico suave">Montos a precio de carta, antes de descuentos.</p><div class="tabla"><table><thead><tr><th>Producto</th><th class="der">Cantidad</th><th class="der">Monto</th></tr></thead><tbody>${vis.map((p) => `<tr><td>${esc(p.nombre)}</td><td class="der">${p.cant}</td><td class="der">${clp(p.monto)}</td></tr>`).join('')}</tbody></table></div>${D.prods.length > 15 ? `<button class="btn" data-act="verTodos">${R.todos ? 'Ver solo 15' : `Ver los ${D.prods.length}`}</button>` : ''}</section>
    <section class="panel pila" id="rep-garzon"><div class="fila entre"><h2>Por garzón</h2><button class="btn" data-act="csvCuentas">Descargar cuentas (CSV)</button></div><div class="tabla"><table><thead><tr><th>Garzón</th><th class="der">Cuentas</th><th class="der">Ventas</th><th class="der">Promedio</th><th class="der">Propinas</th></tr></thead><tbody>${D.garzones.map((x) => `<tr><td>${esc(x.nombre)}</td><td class="der">${x.cuentas}</td><td class="der">${clp(x.ventas)}</td><td class="der">${clp(x.ventas / x.cuentas)}</td><td class="der">${clp(x.propinas)}</td></tr>`).join('')}</tbody></table></div></section>`}</div>`;
}
function descargarCsv(nombre, filas) {
  const celda = (v) => { if (typeof v === 'number') return v; let t = String(v ?? ''); if (/^[=+\-@\t]/.test(t)) t = "'" + t; return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const texto = '\ufeff' + filas.map((f) => f.map(celda).join(';')).join('\r\n');
  try {
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch {
    abrirModal({ titulo: nombre, clase: 'media', html: () => `<p>No se pudo descargar. Copia el texto y pégalo en Excel.</p><textarea id="csv" rows="10" readonly>${esc(texto)}</textarea><button class="btn p" data-act="copiarCsv">Copiar</button>` });
  }
}

// ── Impresión ──
function vImpresion() {
  const ag = S.d.config.find((c) => c.id === 'agente'), ok = ag && Date.now() - ag.visto < 90000, w = cfg().anchoTicket;
  const l = impresiones().filter((i) => !S.filtroImp || i.destino === S.filtroImp);
  const est = (i) => (i.impresa === true ? '<span class="chip ok">Impreso</span>' : i.impresa === 'imprimiendo' ? '<span class="chip">Imprimiendo</span>' : i.impresa === 'error' ? '<span class="chip mal">Error</span>' : '<span class="chip aviso">Pendiente</span>');
  return `<div class="pila"><h1>Impresión</h1>${store.modo === 'demo' ? '<p class="aviso-caja">En la demo no hay impresoras: aquí ves cómo quedarían los tickets.</p>'
    : ok ? `<p class="chip ok" style="justify-self:start">Agente conectado: ${esc(ag.equipo)}</p>` : `<p class="error-caja">El agente de impresión no está conectado${ag ? ` (última señal: ${fecha(ag.visto)} ${hhmm(ag.visto)})` : ''}. Revisa el PC de caja. Mientras tanto puedes usar «Imprimir en este equipo».</p>`}
    <div class="fila">${[['', 'Todos'], ['cocina', 'Cocina'], ['bar', 'Bar'], ['caja', 'Caja']].map(([k, n]) => `<button class="btn ${S.filtroImp === k ? 'sel' : ''}" data-act="filtroImp" data-f="${k}">${n}</button>`).join('')}</div>
    ${l.length ? '' : '<p class="suave">No hay tickets en las últimas 24 horas.</p>'}
    <div class="tickets">${l.map((i) => `<article class="panel pila"><div class="fila entre"><strong>${DESTINOS[i.destino]} · ${esc(i.titulo)}</strong>${est(i)}</div><span class="chico suave">${fecha(i.creada)} ${hhmm(i.creada)} · ${esc(i.por)}</span>${i.impresa === 'error' ? `<p class="error-caja chico">${esc(i.error)}</p>` : ''}${ticketHtml(i.lineas, w)}
      <div class="acciones"><button class="btn" data-act="reimprimir" data-id="${esc(i.id)}">Reimprimir</button><button class="btn" data-act="imprimirAqui" data-id="${esc(i.id)}">Imprimir en este equipo</button></div></article>`).join('')}</div></div>`;
}

// ── Administración ──
function vAdmin() {
  const tabs = { carta: ['Carta', admCarta], mesas: ['Mesas', admMesas], usuarios: ['Usuarios', admUsuarios], config: ['Configuración', admConfig] };
  return `<div class="pila"><h1>Administración</h1><div class="fila">${Object.entries(tabs).map(([k, [n]]) => `<button class="btn ${S.adminTab === k ? 'sel' : ''}" data-act="adminTab" data-t="${k}">${n}</button>`).join('')}</div>${tabs[S.adminTab][1]()}</div>`;
}
const categorias = () => [...new Set([...S.d.productos].sort(porOrden).map((p) => p.categoria))];
function admCarta() {
  const q = sinTildes(S.admBuscar.trim()), l = S.d.productos.filter((p) => sinTildes(p.nombre).includes(q) && (!S.admCat || p.categoria === S.admCat)).sort(porOrden);
  return `<section class="panel pila"><div class="fila"><input id="adm-buscar" class="crece" style="min-width:180px" type="search" placeholder="Buscar producto" aria-label="Buscar producto" data-in="admBuscar" value="${esc(S.admBuscar)}">
    <select id="adm-cat" style="width:auto" data-in="admCat" aria-label="Categoría"><option value="">Todas las categorías</option>${categorias().map((c) => `<option ${c === S.admCat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <button class="btn" data-act="importar">Importar desde Excel</button><button class="btn p" data-act="producto">+ Producto</button></div>
    ${S.d.productos.length ? `<div class="tabla"><table><thead><tr><th>Producto</th><th>Categoría</th><th class="opc">Se prepara en</th><th class="der">Precio</th><th class="opc">Estado</th><th></th></tr></thead><tbody>${l.map((p) => `<tr><td class="fuerte">${esc(p.nombre)}${p.activo ? '' : ' <span class="chip solo-movil">Oculto</span>'}</td><td>${esc(p.categoria)}</td><td class="opc">${DESTINOS[p.destino]}</td><td class="der">${clp(p.precio)}</td><td class="opc"><span class="chip ${p.activo ? 'ok' : ''}">${p.activo ? 'Visible' : 'Oculto'}</span></td><td class="der"><button class="enlace" data-act="producto" data-id="${esc(p.id)}">Editar</button></td></tr>`).join('')}</tbody></table></div>`
    : '<p class="suave">La carta está vacía. Impórtala desde Excel, o parte con el ejemplo.</p><button class="btn" data-act="ejemplo">Cargar carta y mesas de ejemplo</button>'}</section>`;
}
function admMesas() {
  const zonas = [...new Set([...ZONAS, ...S.d.mesas.map((m) => m.zona)])];
  return `<section class="panel pila"><div class="fila"><button class="btn p" data-act="editarMesa">+ Mesa</button><button class="btn" data-act="variasMesas">Crear varias mesas</button></div>
    ${zonas.map((z) => { const ms = S.d.mesas.filter((m) => m.zona === z).sort(porOrden); return ms.length ? `<h2>${esc(z)}</h2><div class="fila">${ms.map((m) => `<button class="btn" data-act="editarMesa" data-id="${esc(m.id)}">${esc(nombreMesa(m.nombre))}</button>`).join('')}</div>` : ''; }).join('') || '<p class="suave">Todavía no hay mesas.</p>'}</section>`;
}
const admUsuarios = () => `<section class="panel pila"><div><button class="btn p" data-act="editarUsuario">+ Usuario</button></div><div class="tabla"><table><thead><tr><th>Nombre</th><th>Rol</th><th>Estado</th><th></th></tr></thead><tbody>${[...S.d.usuarios].sort((a, b) => natural(a.nombre, b.nombre)).map((u) => `<tr><td class="fuerte">${esc(u.nombre)}</td><td>${ROLES[u.rol]}</td><td><span class="chip ${u.activo ? 'ok' : ''}">${u.activo ? 'Activo' : 'Sin acceso'}</span></td><td class="der"><button class="enlace" data-act="editarUsuario" data-id="${esc(u.id)}">Editar</button></td></tr>`).join('')}</tbody></table></div></section>`;
function admConfig() {
  const c = cfg(), i = (k, n, v, extra = '', ayuda = '') => `<label class="campo">${n}<input id="c-${k}" name="${k}" value="${esc(v)}" data-u ${extra}>${ayuda ? `<small>${ayuda}</small>` : ''}</label>`;
  return `<div class="dos"><form class="panel pila" data-submit="config"><h2>Local y tickets</h2>${i('nombreLocal', 'Nombre del local', c.nombreLocal, 'required maxlength="40"')}${i('direccion', 'Dirección', c.direccion, 'maxlength="80"')}${i('propinaPct', 'Propina sugerida (%)', c.propinaPct, 'type="number" min="0" max="30" required')}${i('corteHora', 'Hora de corte del día', c.corteHora, 'type="number" min="0" max="12" required', 'Las ventas antes de esta hora cuentan en el día anterior.')}${i('anchoTicket', 'Caracteres por línea del ticket', c.anchoTicket, 'type="number" min="32" max="48" required', 'Normalmente 42 o 48 en impresoras de 80 mm.')}${i('mensajePrecuenta', 'Mensaje de la pre-cuenta', c.mensajePrecuenta, 'maxlength="120"')}
    <h2 id="cfg-impresoras">Impresoras (dirección IP)</h2>${['cocina', 'bar', 'caja'].map((k) => i('ip-' + k, DESTINOS[k], c.impresoras?.[k] || '', 'placeholder="192.168.1.50" inputmode="decimal" pattern="\\d{1,3}(\\.\\d{1,3}){3}"', k === 'caja' ? 'Si queda vacía, se usa la del bar.' : '')).join('')}<button class="btn p">Guardar cambios</button></form>
    <section class="panel pila">${store.modo === 'demo' ? '<h2>Demo</h2><p class="suave">Borra todo lo que hiciste y vuelve a los datos de ejemplo.</p><button class="btn peligro" data-act="reiniciarDemo">Reiniciar la demo</button>' : '<h2>Este equipo</h2><p class="suave">Al desconectarlo, pedirá de nuevo el correo y la contraseña del local.</p><button class="btn peligro" data-act="desconectar">Desconectar este equipo</button>'}</section></div>`;
}
// Filas pegadas desde Excel: Nombre, Categoría, Precio y Va a.
function leerImportacion(texto) {
  const filas = new Map();
  let malas = 0;
  for (const linea of String(texto || '').split(/\r?\n/)) {
    if (!linea.trim()) continue;
    const [nombre, categoria, precio, va = ''] = linea.split(linea.includes('\t') ? '\t' : ';').map((x) => limpio(x.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"')));
    if (sinTildes(nombre) === 'nombre') continue;
    const p = monto(precio), v = sinTildes(va);
    if (!nombre || !categoria || p == null || p < 0) { malas++; continue; }
    filas.set(sinTildes(nombre), { nombre, categoria, precio: p, destino: v.startsWith('bar') ? 'bar' : v.startsWith('coc') ? 'cocina' : v.startsWith('sin') || v.startsWith('ning') ? 'ninguno' : null });
  }
  return { filas: [...filas.values()], malas };
}

// ═════════════════════════════ Acciones ═════════════════════════════
const datosForm = (f) => Object.fromEntries(new FormData(f));
const linea = (id) => { const c = cuentaActual(); return c && { c, l: c.items[id] }; };
const abierta = (c) => { if (!c || c.estado !== 'abierta') throw new Aviso('Esta cuenta ya se cerró en otro equipo.'); return c; };
// Pide una cantidad (si hay más de una) y un motivo.
const formMotivo = (texto, boton, max = 1) => `<p>${esc(texto)}</p><form data-submit="motivo">${max > 1 ? `<label class="campo">Cantidad a anular<select id="mot-cant" name="cant" data-u>${Array.from({ length: max }, (_, i) => `<option ${i + 1 === max ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>` : ''}
  <label class="campo">Motivo<input id="motivo" name="motivo" required maxlength="80" autocomplete="off" autofocus data-u></label><button class="btn peligro grande" ${bloq()}>${esc(boton)}</button></form>`;

const anchoFijo = () => matchMedia('(min-width: 1200px)').matches;
const ACT = {
  menuBoton: () => { if (anchoFijo()) { S.menuOculto = !S.menuOculto; guardado('apero-menu-oculto', S.menuOculto ? '1' : '0'); } else S.menuAbierto = !S.menuAbierto; render(); },
  cerrarMenu: () => { S.menuAbierto = false; render(); },
  grupo: ({ g }) => { const b = $(`[data-g="${g}"]`); S.grupos[g] = b?.getAttribute('aria-expanded') !== 'true'; render(); },
  menu: (d) => {
    S.menuAbierto = false;
    if (d.tab) S.adminTab = d.tab;
    if (d.p && d.v === 'reportes' && ['hoy', 'ayer'].includes(S.rep.periodo)) S.rep = { periodo: d.p };
    if (S.vista !== d.v || S.cuentaId) ACT.ir({ v: d.v }); else render();
    if (d.then) ACT[d.then]({});
    if (d.sec) { S.irA = d.sec; render(); setTimeout(() => { S.irA = null; }, 5000); } else scrollTo(0, 0);
  },
  zona: ({ z }) => { S.zona = z; render(); },
  vistaMesas: () => { S.vistaMesas = S.vistaMesas === 'redondas' ? 'tarjetas' : 'redondas'; guardado('apero-vista-mesas', S.vistaMesas); render(); },
  ir: ({ v }) => { S.vista = v; S.cuentaId = null; S.menuAbierto = false; if (v === 'reportes') S.rep.datos = null; if (v === 'caja') S.caja.clave = null; render(); },
  salir: () => { S.usuarioId = null; sesion.guardar('usuario', null); S.vista = 'mesas'; S.cuentaId = null; S.pin = ''; S.pinError = ''; render(); },
  pin: ({ k }) => teclaPin(k),
  cerrarModal,
  confirmar: () => { const f = M.ok; cerrarModal(); f(); },
  ejemplo: () => { cargarEjemplo(store); toast('Carta y mesas de ejemplo cargadas'); },

  // Mesas
  mesa: ({ id }) => {
    const m = S.d.mesas.find((x) => x.id === id), cs = cuentasDe(id);
    if (!cs.length) return crearCuenta({ mesa: m });
    if (cs.length === 1) return verCuenta(cs[0].id);
    abrirModal({ titulo: nombreMesa(m.nombre), html: () => `${cuentasDe(id).map((c) => `<button class="btn grande fila entre" data-act="abrirCuenta" data-id="${esc(c.id)}"><span>${esc(c.nombre || 'Sin nombre')}</span><span>${clp(totales(c).total)}</span></button>`).join('')}<button class="btn p" data-act="otraCuenta" data-id="${esc(id)}">+ Otra cuenta en esta mesa</button>` });
  },
  otraCuenta: ({ id }) => crearCuenta({ mesa: S.d.mesas.find((x) => x.id === id), nombre: nombreNuevaCuenta(id) }),
  abrirCuenta: ({ id }) => verCuenta(id),
  cuentaRapida: () => abrirModal({ titulo: 'Cuenta rápida', html: () => '<form data-submit="cuentaRapida"><label class="campo">Nombre del cliente o pedido<input id="rap" name="nombre" required maxlength="40" autocomplete="off" autofocus data-u></label><button class="btn p grande">Abrir cuenta</button></form>' }),

  // Cuenta
  tab: ({ t }) => { S.tab = t; render(); },
  categoria: ({ c }) => { S.categoria = c; render(); },
  agregar: ({ id }) => {
    const c = cuentaActual(), p = S.d.productos.find((x) => x.id === id);
    if (!c || !p) return;
    const l = pendientes(c).find((x) => x.productoId === id && !x.nota && x.precio === p.precio);
    if (l) return store.update('cuentas', c.id, { [`items.${l.id}.cant`]: inc(1) });
    store.update('cuentas', c.id, { [`items.${newId()}`]: { productoId: id, nombre: p.nombre, precio: p.precio, categoria: p.categoria, destino: p.destino, cant: 1, nota: '', enviado: false, anulado: false, agregadoPor: usuario().nombre, agregadoEn: Date.now() } });
  },
  mas: ({ l }) => store.update('cuentas', S.cuentaId, { [`items.${l}.cant`]: inc(1) }),
  menos: ({ l }) => { const x = linea(l); if (x?.l) store.update('cuentas', S.cuentaId, x.l.cant <= 1 ? { [`items.${l}`]: DEL } : { [`items.${l}.cant`]: inc(-1) }); },
  nota: ({ l }) => {
    const x = linea(l);
    if (!x?.l) return;
    abrirModal({ titulo: x.l.nombre, linea: l, nota: x.l.nota || '', html: () => `<div class="fila" style="gap:8px">${NOTAS.map((n) => `<button class="btn ${M.nota.split(', ').includes(n) ? 'sel' : ''}" data-act="notaRapida" data-n="${n}">${n}</button>`).join('')}</div><form data-submit="nota"><label class="campo">Nota<input id="nota" maxlength="120" autocomplete="off" data-in="nota" value="${esc(M.nota)}"></label><button class="btn p grande">Guardar nota</button></form>` });
  },
  notaRapida: ({ n }) => { const p = M.nota.split(', ').filter(Boolean); M.nota = (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]).join(', '); pintarModal(); },
  enviar: () => unaVez(async () => {
    const id = S.cuentaId, ids = { cocina: newId(), bar: newId() };
    let n = 0;
    await store.mutate('cuentas', id, (doc) => {
      const c = abierta(doc), p = pendientes(c), cambios = { $crear: [] };
      n = p.length;
      if (!n) return null;
      for (const l of p) { cambios[`items.${l.id}.enviado`] = true; cambios[`items.${l.id}.enviadoEn`] = Date.now(); }
      for (const d of ['cocina', 'bar']) {
        const ls = p.filter((l) => l.destino === d);
        if (ls.length) cambios.$crear.push(['impresiones', ids[d], impresion(d, 'comanda', etiqueta(c), lineasPedido(DESTINOS[d].toUpperCase(), c, ls))]);
      }
      return cambios;
    });
    toast(n ? 'Comanda enviada' : 'Otro equipo ya envió esta comanda');
  }),
  precuenta: () => { const c = cuentaActual(); store.add('impresiones', impresion('caja', 'precuenta', `Pre-cuenta ${etiqueta(c)}`, lineasPrecuenta(c))); toast('Pre-cuenta enviada a caja'); },
  descuento: () => autorizar(CAJEROS, 'Descuento', (por) => {
    const d = cuentaActual()?.descuento;
    abrirModal({ titulo: 'Descuento', tipo: d?.tipo || 'pct', por: por.nombre, html: () => `<div class="acciones"><button class="btn ${M.tipo === 'pct' ? 'sel' : ''}" data-act="tipoDesc" data-t="pct">Porcentaje</button><button class="btn ${M.tipo === 'monto' ? 'sel' : ''}" data-act="tipoDesc" data-t="monto">Monto fijo</button></div>
      <form data-submit="descuento"><label class="campo">${M.tipo === 'pct' ? 'Porcentaje (1 a 100)' : 'Monto en pesos'}<input id="d-valor" name="valor" inputmode="numeric" required autocomplete="off" autofocus data-u value="${d ? d.valor : ''}"></label><label class="campo">Motivo<input id="d-motivo" name="motivo" required maxlength="60" autocomplete="off" data-u value="${esc(d?.motivo)}"></label><button class="btn p grande">Aplicar descuento</button></form>${d ? '<button class="btn peligro" data-act="quitarDesc">Quitar descuento</button>' : ''}` });
  }),
  tipoDesc: ({ t }) => { M.tipo = t; pintarModal(); },
  quitarDesc: () => { store.update('cuentas', S.cuentaId, { descuento: null }); cerrarModal(); },
  anularLinea: ({ l }) => {
    const id = S.cuentaId;
    autorizar(CAJEROS, 'Anular un producto enviado', (por) => {
      const x = cuentaActual(id)?.items[l];
      if (!x || x.anulado) return;
      const nuevo = newId(), imp = newId();
      abrirModal({ titulo: 'Anular producto', html: () => formMotivo(`${x.cant} x ${x.nombre}`, 'Anular producto', x.cant), motivo: (f) => unaVez(async () => {
        const motivo = limpio(f.motivo);
        await store.mutate('cuentas', id, (doc) => {
          const c = abierta(doc), it = c.items[l];
          if (!it || it.anulado) throw new Aviso('Ese producto ya estaba anulado.');
          const n = Math.min(Number(f.cant) || it.cant, it.cant), marca = { anulado: true, motivo, anuladoPor: por.nombre };
          const r = n === it.cant ? Object.fromEntries(Object.entries(marca).map(([k, v]) => [`items.${l}.${k}`, v])) : { [`items.${l}.cant`]: it.cant - n, [`items.${nuevo}`]: { ...it, ...marca, cant: n } };
          return { ...r, $crear: it.destino === 'ninguno' ? [] : [['impresiones', imp, impresion(it.destino, 'anulacion', `Anulación ${etiqueta(c)}`, lineasPedido('ANULACIÓN', c, [{ ...it, cant: n }], [`Motivo: ${motivo}`]))]] };
        });
        cerrarModal();
        toast('Producto anulado');
      }) });
    });
  },
  anularCuenta: () => {
    const c = cuentaActual(), id = c.id;
    if (!lineas(c).some((l) => l.enviado || l.anulado)) {
      return confirmar('Anular cuenta', `Se eliminará ${etiqueta(c)}. Nada de esta cuenta fue enviado a cocina o bar.`, 'Eliminar cuenta', () => { store.remove('cuentas', id); S.nuevas.delete(id); ACT.ir({ v: 'mesas' }); });
    }
    autorizar(CAJEROS, 'Anular la cuenta', (por) => {
      const ids = { cocina: newId(), bar: newId() };
      abrirModal({ titulo: 'Anular cuenta', html: () => formMotivo(`${etiqueta(c)} por ${clp(totales(c).total)} quedará anulada y no contará como venta.`, 'Anular cuenta'), motivo: (f) => unaVez(async () => {
        const motivo = limpio(f.motivo);
        await store.mutate('cuentas', id, (doc) => {
          const x = abierta(doc), ahora = Date.now(), env = vigentes(x).filter((l) => l.enviado);
          return { estado: 'anulada', cerradaEn: ahora, cerradaPor: por.nombre, motivo, turnoId: turnoAbierto()?.id || null, diaOp: diaOperativo(ahora), totales: totales(x),
            $crear: ['cocina', 'bar'].filter((d) => env.some((l) => l.destino === d)).map((d) => ['impresiones', ids[d], impresion(d, 'anulacion', `Anulación ${etiqueta(x)}`, lineasPedido('ANULACIÓN', x, env.filter((l) => l.destino === d), [`Motivo: ${motivo}`]))]) };
        });
        olvidarCobro(id); cerrarModal(); ACT.ir({ v: 'mesas' }); toast('Cuenta anulada');
      }) });
    });
  },
  renombrar: () => abrirModal({ titulo: 'Nombre de la cuenta', html: () => `<form data-submit="renombrar"><label class="campo">Nombre<input id="ren" name="nombre" maxlength="40" autocomplete="off" autofocus data-u value="${esc(cuentaActual()?.nombre)}"></label><button class="btn p grande">Guardar</button></form>` }),
  mover: () => abrirModal({ titulo: 'Mover cuenta a…', clase: 'media', html: () => `<button class="btn" data-act="moverA" data-id="">Sin mesa (barra)</button><div class="fila" style="gap:8px">${[...S.d.mesas].sort((a, b) => natural(a.zona, b.zona) || porOrden(a, b)).filter((m) => m.id !== cuentaActual()?.mesaId).map((m) => `<button class="btn" data-act="moverA" data-id="${esc(m.id)}">${esc(nombreMesa(m.nombre))}${cuentasDe(m.id).length ? ' · ocupada' : ''}</button>`).join('')}</div>` }),
  moverA: ({ id }) => {
    const c = cuentaActual(), m = S.d.mesas.find((x) => x.id === id);
    if (!m) store.update('cuentas', c.id, { mesaId: null, mesaNombre: '', nombre: c.nombre || `Ex ${nombreMesa(c.mesaNombre)}` });
    else store.update('cuentas', c.id, { mesaId: m.id, mesaNombre: m.nombre, ...(cuentasDe(id).length && (!c.nombre || cuentasDe(id).some((x) => x.nombre === c.nombre)) ? { nombre: nombreNuevaCuenta(id) } : {}) });
    cerrarModal(); toast('Cuenta movida');
  },
  separar: () => {
    const c = cuentaActual();
    if (suma(vigentes(c), (l) => l.cant) < 2) return toast('Se necesitan al menos dos productos para separar.', true);
    abrirModal({ titulo: 'Separar cuenta', clase: 'media', id: c.id, sel: {}, html: () => {
      const x = cuentaActual(M.id), ls = x ? vigentes(x) : [];
      return `<p class="suave">Elige cuántos pasan a la cuenta nueva.</p><div>${ls.map((l) => `<div class="pago"><span>${esc(l.nombre)} <span class="suave">(${l.cant})</span></span><span class="cant"><button data-act="sepMenos" data-l="${esc(l.id)}" aria-label="Uno menos">−</button><b>${M.sel[l.id] || 0}</b><button data-act="sepMas" data-l="${esc(l.id)}" aria-label="Uno más">+</button></span></div>`).join('')}</div>
      <form data-submit="separar"><label class="campo">Nombre de la cuenta nueva (opcional)<input id="sep-nom" name="nombre" maxlength="40" autocomplete="off" data-u></label><button class="btn p grande" ${bloq(!suma(Object.values(M.sel), Number))}>Separar ${clp(suma(ls, (l) => l.precio * (M.sel[l.id] || 0)))}</button></form>`;
    } });
  },
  sepMas: ({ l }) => { const max = cuentaActual(M.id).items[l].cant; M.sel[l] = Math.min(max, (M.sel[l] || 0) + 1); pintarModal(); },
  sepMenos: ({ l }) => { M.sel[l] = Math.max(0, (M.sel[l] || 0) - 1); pintarModal(); },

  // Cobro
  cobrar: () => {
    const id = S.cuentaId;
    S.cobros[id] ||= { prop: { pct: cfg().propinaPct }, personas: 1, pagos: [], medio: 'Débito', txt: '' };
    abrirModal({ titulo: `Cobrar ${etiqueta(cuentaActual())}`, clase: 'media', id, html: vCobro });
  },
  propina: ({ p }) => tocarCobro((o) => { o.prop = { pct: Number(p) }; }),
  dividir: ({ n }) => tocarCobro((o) => { o.personas = Number(n); }),
  medio: ({ m }) => { tocarCobro((o) => { o.medio = m; }); $('#pago-monto')?.focus(); },
  quitarPago: ({ i }) => tocarCobro((o) => { o.pagos.splice(Number(i), 1); }),
  cerrarCuenta: () => unaVez(async () => {
    const id = M.id, k = cobroCalc(id), t = turnoAbierto();
    if (k.falta !== 0 || !t) return;
    await store.mutate('cuentas', id, (doc) => {
      const c = abierta(doc), tt = totales(c), ahora = Date.now();
      if (pendientes(c).length) throw new Aviso('Otro equipo agregó productos sin enviar. Revisa la cuenta.');
      if (tt.total !== k.t.total) throw new Aviso('La cuenta cambió en otro equipo. Revisa el total antes de cerrar.');
      return { estado: 'pagada', cerradaEn: ahora, cerradaPor: usuario().nombre, turnoId: t.id, diaOp: diaOperativo(ahora), pagos: k.o.pagos, propina: k.propina, totales: tt };
    });
    olvidarCobro(id); cerrarModal(); ACT.ir({ v: 'mesas' });
    toast(k.vuelto ? `Cuenta cerrada. Vuelto ${clp(k.vuelto)}` : 'Cuenta cerrada');
  }),

  // Caja
  actualizarCaja: () => { S.caja.clave = null; S.hist = null; render(); },
  movimiento: ({ t }) => abrirModal({ titulo: t === 'retiro' ? 'Registrar retiro' : 'Registrar ingreso', tipo: t, html: () => `<form data-submit="movimiento"><label class="campo">Monto<input id="mv-monto" name="monto" inputmode="numeric" required autocomplete="off" autofocus data-u></label><label class="campo">Motivo<input id="mv-motivo" name="motivo" required maxlength="80" autocomplete="off" data-u></label><button class="btn p grande">Guardar</button></form>` }),
  cerrarTurno: () => unaVez(async () => {
    const t = turnoAbierto(), l = await store.query('cuentas', [['turnoId', '==', t.id]]);
    abrirModal({ titulo: 'Cerrar turno', clase: 'media', id: t.id, r: resumen(l, t), deCache: l.deCache, contado: '', html: vCierre });
  }),
  reimprimirCierre: ({ id }) => { const t = S.hist.lista.find((x) => x.id === id); store.add('impresiones', impresion('caja', 'cierre', `Cierre ${fecha(t.cerradoEn)}`, lineasCierre(t))); toast('Cierre enviado a la impresora de caja'); },

  // Reportes
  periodo: ({ p }) => { S.rep = { periodo: p }; render(); },
  verTodos: () => { S.rep.todos = !S.rep.todos; render(); },
  csvProductos: () => descargarCsv(`productos-${S.rep.desde}-a-${S.rep.hasta}.csv`, [['Producto', 'Categoría', 'Cantidad', 'Monto'], ...datosReporte().prods.map((p) => [p.nombre, p.categoria, p.cant, p.monto])]),
  csvCuentas: () => descargarCsv(`cuentas-${S.rep.desde}-a-${S.rep.hasta}.csv`, [['Día', 'Cerrada', 'Cuenta', 'Garzón', 'Estado', 'Subtotal', 'Descuento', 'Total', 'Propina', 'Pagos', 'Cerrada por'],
    ...[...S.rep.datos].sort((a, b) => a.cerradaEn - b.cerradaEn).map((c) => [fechaDia(c.diaOp), `${fecha(c.cerradaEn)} ${hhmm(c.cerradaEn)}`, etiqueta(c), c.garzonNombre, c.estado, c.totales.subtotal, c.totales.descuento, c.totales.total, c.propina || 0, (c.pagos || []).map((p) => `${p.medio} ${p.monto}`).join(' + '), c.cerradaPor])]),
  copiarCsv: () => { const t = $('#csv'); t.select(); (navigator.clipboard?.writeText(t.value) || Promise.reject()).catch(() => document.execCommand('copy')).then(() => toast('Copiado')); },

  // Impresión
  filtroImp: ({ f }) => { S.filtroImp = f; render(); },
  reimprimir: ({ id }) => { store.update('impresiones', id, { impresa: false, error: null, intentos: 0, pedidaEn: Date.now() }); toast('Enviado otra vez a la impresora'); },
  imprimirAqui: ({ id }) => { const i = S.d.impresiones.find((x) => x.id === id); $('#print-area').innerHTML = ticketHtml(i.lineas, cfg().anchoTicket); print(); },

  // Administración
  adminTab: ({ t }) => { S.adminTab = t; render(); },
  producto: ({ id }) => {
    const p = S.d.productos.find((x) => x.id === id) || { nombre: '', categoria: S.admCat, precio: '', destino: 'cocina', activo: true };
    abrirModal({ titulo: id ? 'Editar producto' : 'Nuevo producto', id, html: () => `<form data-submit="producto"><label class="campo">Nombre<input id="p-nombre" name="nombre" required maxlength="60" autocomplete="off" data-u value="${esc(p.nombre)}"></label>
      <label class="campo">Categoría<input id="p-cat" name="categoria" list="cats-lista" required maxlength="40" autocomplete="off" data-u value="${esc(p.categoria)}"></label><datalist id="cats-lista">${categorias().map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <label class="campo">Precio<input id="p-precio" name="precio" inputmode="numeric" required autocomplete="off" data-u value="${p.precio}"></label>
      <label class="campo">¿Dónde se prepara?<select id="p-dest" name="destino" data-u>${['cocina', 'bar', 'ninguno'].map((d) => `<option value="${d}" ${d === p.destino ? 'selected' : ''}>${DESTINOS[d]}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" id="p-act" name="activo" data-u ${p.activo ? 'checked' : ''}>Visible en la carta</label><button class="btn p grande">Guardar</button></form>` });
  },
  importar: () => abrirModal({ titulo: 'Importar desde Excel', clase: 'media', texto: '', html: () => {
    const { filas, malas } = leerImportacion(M.texto);
    return `<p>Copia en Excel las columnas <strong>Nombre, Categoría, Precio y Va a</strong> (Cocina, Bar o Sin comanda) y pégalas aquí. Si el nombre ya existe, se actualizan su precio y categoría.</p>
    <textarea id="imp-txt" rows="8" aria-label="Filas copiadas de Excel" data-in="importar">${esc(M.texto)}</textarea><p class="fuerte" role="status">${filas.length} ${filas.length === 1 ? 'producto' : 'productos'} para importar${malas ? `<span class="rojo"> · ${malas} ${malas === 1 ? 'fila' : 'filas'} sin nombre, categoría o precio</span>` : ''}</p>
    <button class="btn p grande" data-act="confirmarImportar" ${bloq(!filas.length)}>Importar</button>`;
  } }),
  confirmarImportar: () => {
    const { filas } = leerImportacion(M.texto);
    let orden = Math.max(0, ...S.d.productos.map((p) => p.orden || 0));
    store.enLote(() => {
      for (const f of filas) {
        const ya = S.d.productos.find((p) => sinTildes(p.nombre) === sinTildes(f.nombre));
        if (ya) store.update('productos', ya.id, { precio: f.precio, categoria: f.categoria, ...(f.destino ? { destino: f.destino } : {}) });
        else store.add('productos', { ...f, destino: f.destino || 'cocina', activo: true, orden: ++orden });
      }
    }).catch(falla);
    cerrarModal(); toast(`${filas.length} productos importados`);
  },
  editarMesa: ({ id }) => {
    const m = S.d.mesas.find((x) => x.id === id) || { nombre: '', zona: 'Salón' };
    abrirModal({ titulo: id ? `Editar ${nombreMesa(m.nombre)}` : 'Nueva mesa', id, html: () => `<form data-submit="mesa"><label class="campo">Nombre o número<input id="m-nombre" name="nombre" required maxlength="20" autocomplete="off" data-u value="${esc(m.nombre)}"></label>${campoZona(m.zona)}<button class="btn p grande">Guardar</button></form>${id ? '<button class="btn peligro" data-act="eliminarMesa">Eliminar mesa</button>' : ''}` });
  },
  eliminarMesa: () => {
    if (cuentasDe(M.id).length) return toast('No se puede eliminar: la mesa tiene cuentas abiertas.', true);
    store.remove('mesas', M.id); cerrarModal(); toast('Mesa eliminada');
  },
  variasMesas: () => abrirModal({ titulo: 'Crear varias mesas', html: () => `<form data-submit="variasMesas">${campoZona('Terraza')}<label class="campo">Prefijo (opcional)<input id="v-pre" name="prefijo" maxlength="10" autocomplete="off" placeholder="T" data-u></label><div class="acciones"><label class="campo">Desde<input id="v-desde" name="desde" type="number" min="0" max="9999" required value="1" data-u></label><label class="campo">Hasta<input id="v-hasta" name="hasta" type="number" min="0" max="9999" required data-u></label></div><button class="btn p grande">Crear mesas</button></form>` }),
  editarUsuario: ({ id }) => {
    const u = S.d.usuarios.find((x) => x.id === id) || { nombre: '', rol: 'garzon', activo: true };
    abrirModal({ titulo: id ? `Editar a ${u.nombre}` : 'Nuevo usuario', id, html: () => `<form data-submit="usuario"><label class="campo">Nombre<input id="u-nombre" name="nombre" required maxlength="40" autocomplete="off" data-u value="${esc(u.nombre)}"></label>
      <label class="campo">Rol<select id="u-rol" name="rol" data-u>${Object.entries(ROLES).map(([k, n]) => `<option value="${k}" ${k === u.rol ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="campo">PIN de 4 dígitos<input id="u-pin" name="pin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" data-u ${id ? '' : 'required'}>${id ? '<small>Déjalo vacío para mantener el actual.</small>' : ''}</label>
      <label class="check"><input type="checkbox" id="u-act" name="activo" data-u ${u.activo ? 'checked' : ''}>Puede entrar al sistema</label><button class="btn p grande">Guardar</button></form>` });
  },
  reiniciarDemo: () => confirmar('Reiniciar la demo', 'Se borrará todo lo que hiciste en la demo.', 'Reiniciar', () => { store.reiniciar(); sesion.guardar('usuario', null); sesion.guardar('cobros', {}); location.reload(); }),
  desconectar: () => confirmar('Desconectar este equipo', 'Este equipo dejará de ver los datos del local hasta que alguien lo conecte de nuevo.', 'Desconectar', () => { ACT.salir(); store.logout().catch(falla); }),
};
const campoZona = (z) => `<label class="campo">Zona<input id="z-zona" name="zona" list="zonas" required maxlength="30" autocomplete="off" data-u value="${esc(z)}"></label><datalist id="zonas">${[...new Set([...ZONAS, ...S.d.mesas.map((m) => m.zona)])].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`;
function olvidarCobro(id) { delete S.cobros[id]; guardarCobros(); }

const IN = {
  buscar: (v) => { S.buscar = v; render(); },
  buscarMesa: (v) => { S.buscarMesa = v; render(); },
  admBuscar: (v) => { S.admBuscar = v; render(); },
  admCat: (v) => { S.admCat = v; render(); },
  nota: (v) => { M.nota = v; pintarModal(); },
  propinaOtro: (v) => tocarCobro((o) => { o.prop = v.trim() ? { pct: null, monto: Math.max(0, monto(v) || 0), txt: v } : { pct: 0 }; }),
  pagoMonto: (v) => tocarCobro((o) => { o.txt = v; }),
  contado: (v) => { M.contado = v; pintarModal(); },
  importar: (v) => { M.texto = v; pintarModal(); },
};

const SUBMIT = {
  conectar: (f) => unaVez(async () => {
    const { email, pass } = datosForm(f);
    S.errorLogin = '';
    try { await store.login(email.trim(), pass); } catch (e) {
      S.errorLogin = /network/.test(e.code) ? 'No hay conexión a internet.' : /too-many/.test(e.code) ? 'Demasiados intentos. Espera unos minutos.' : 'Correo o contraseña incorrectos.';
    }
  }),
  primerAdmin: (f) => {
    const { nombre, pin } = datosForm(f), id = newId();
    if (!S.d.config.some((c) => c.id === 'general')) store.set('config', 'general', CONFIG_INICIAL);
    S.usuarioId = id; sesion.guardar('usuario', id);
    store.set('usuarios', id, { nombre: limpio(nombre), rol: 'admin', pinHash: hashPin(pin), activo: true });
  },
  cuentaRapida: (f) => crearCuenta({ nombre: limpio(datosForm(f).nombre) || 'Barra' }),
  nota: () => { const x = linea(M.linea); if (x?.l && !x.l.enviado) store.update('cuentas', x.c.id, { [`items.${M.linea}.nota`]: limpio(M.nota, 120) }); cerrarModal(); },
  motivo: (f) => { const d = datosForm(f); if (limpio(d.motivo)) M.motivo(d); },
  renombrar: (f) => { store.update('cuentas', S.cuentaId, { nombre: limpio(datosForm(f).nombre, 40) }); cerrarModal(); },
  descuento: (f) => {
    const d = datosForm(f), v = monto(d.valor);
    if (!v || v < 0 || (M.tipo === 'pct' && v > 100)) return toast(M.tipo === 'pct' ? 'El porcentaje debe ir de 1 a 100.' : 'Escribe un monto válido.', true);
    store.update('cuentas', S.cuentaId, { descuento: { tipo: M.tipo, valor: v, motivo: limpio(d.motivo), por: M.por } });
    cerrarModal();
  },
  separar: (f) => {
    const { id, sel } = M, nombre = limpio(datosForm(f).nombre, 40), nueva = newId(), copias = {};
    for (const l of Object.keys(sel)) copias[l] = newId();
    unaVez(async () => {
      const c0 = cuentaActual(id), nom = nombre || (c0.mesaId ? nombreNuevaCuenta(c0.mesaId) : `${c0.nombre} 2`);
      await store.mutate('cuentas', id, (doc) => {
        const c = abierta(doc), r = {}, items = {};
        for (const [l, n] of Object.entries(sel)) {
          if (!n) continue;
          const it = c.items[l];
          if (!it || it.anulado || it.cant < n) throw new Aviso('La cuenta cambió en otro equipo. Vuelve a elegir los productos.');
          items[copias[l]] = { ...it, cant: n };
          r[`items.${l}${n === it.cant ? '' : '.cant'}`] = n === it.cant ? DEL : it.cant - n;
        }
        if (suma(Object.values(items), (x) => x.cant) >= suma(vigentes(c), (x) => x.cant)) throw new Aviso('Deja al menos un producto en la cuenta original.');
        const { mesaId, mesaNombre, garzonId, garzonNombre } = c;
        return { ...r, $crear: [['cuentas', nueva, { mesaId, mesaNombre, garzonId, garzonNombre, nombre: nom, estado: 'abierta', abiertaEn: c.abiertaEn, items, descuento: c.descuento?.tipo === 'pct' ? c.descuento : null }]] };
      });
      cerrarModal(); toast(`Cuenta «${nom}» creada`);
    });
  },
  pagar: () => {
    const k = cobroCalc(M.id), v = monto(k.o.txt) ?? k.sugerido, ef = k.o.medio === 'Efectivo';
    if (v <= 0) return toast('Escribe un monto válido.', true);
    if (!ef && v > k.falta) return toast(`Con ${k.o.medio} no se puede pagar más de lo que falta (${clp(k.falta)}).`, true);
    tocarCobro((o) => { o.pagos.push(ef ? { medio: 'Efectivo', monto: Math.min(v, k.falta), recibido: v, vuelto: Math.max(0, v - k.falta) } : { medio: o.medio, monto: v }); o.txt = ''; });
  },
  abrirTurno: (f) => {
    const fondo = monto(datosForm(f).fondo);
    if (fondo == null || fondo < 0) return toast('Escribe el fondo inicial. Puede ser 0.', true);
    unaVez(async () => {
      if ((await store.query('turnos', [['abierto', '==', true]])).length) throw new Aviso('Ya hay un turno abierto en otro equipo.');
      store.add('turnos', { abierto: true, abiertoEn: Date.now(), abiertoPor: usuario().nombre, fondo, movimientos: {} });
      toast('Turno abierto');
    });
  },
  movimiento: (f) => {
    const d = datosForm(f), v = monto(d.monto), t = turnoAbierto();
    if (!v || v < 0) return toast('Escribe un monto válido.', true);
    if (!t) return toast('El turno ya se cerró.', true);
    store.update('turnos', t.id, { [`movimientos.${newId()}`]: { tipo: M.tipo, monto: v, motivo: limpio(d.motivo), por: usuario().nombre, en: Date.now() } });
    cerrarModal(); toast("Movimiento registrado");
  },
  confirmarCierre: (f) => {
    const contado = monto(M.contado), obs = limpio(datosForm(f).obs, 300), m = M, imp = newId();
    if (contado == null || contado < 0) return toast('Escribe el efectivo contado.', true);
    unaVez(async () => {
      const l = await store.query('cuentas', [['turnoId', '==', m.id]]), fresco = resumen(l, turnoAbierto());
      if (fresco.esperado !== m.r.esperado || fresco.ventas !== m.r.ventas) { m.r = fresco; throw new Aviso('Entraron ventas o movimientos nuevos. Revisa las cifras y confirma otra vez.'); }
      await store.mutate('turnos', m.id, (t) => {
        if (!t?.abierto) throw new Aviso('Este turno ya se cerró en otro equipo.');
        const r = resumen(l, t);
        const cierre = { abierto: false, cerradoEn: Date.now(), cerradoPor: usuario().nombre, contado, diferencia: contado - r.esperado, obs, resumen: r };
        return { ...cierre, $crear: [['impresiones', imp, impresion('caja', 'cierre', 'Cierre de turno', lineasCierre({ ...t, ...cierre }))]] };
      });
      S.hist = null; cerrarModal(); toast('Turno cerrado');
    });
  },
  rango: (f) => { const { desde, hasta } = datosForm(f); if (desde > hasta) return toast('La fecha Desde debe ser anterior a Hasta.', true); S.rep = { periodo: 'rango', desde, hasta }; render(); },
  producto: (f) => {
    const d = datosForm(f), precio = monto(d.precio), p = { nombre: limpio(d.nombre, 60), categoria: limpio(d.categoria, 40), precio, destino: d.destino, activo: !!d.activo };
    if (precio == null || precio < 0) return toast('Escribe un precio válido.', true);
    if (S.d.productos.some((x) => x.id !== M.id && sinTildes(x.nombre) === sinTildes(p.nombre))) return toast('Ya existe un producto con ese nombre.', true);
    if (M.id) store.update('productos', M.id, p); else store.add('productos', { ...p, orden: Math.max(0, ...S.d.productos.map((x) => x.orden || 0)) + 1 });
    cerrarModal(); toast('Producto guardado');
  },
  mesa: (f) => {
    const d = datosForm(f), m = { nombre: limpio(d.nombre, 20), zona: limpio(d.zona, 30) };
    if (S.d.mesas.some((x) => x.id !== M.id && sinTildes(x.nombre) === sinTildes(m.nombre))) return toast('Ya existe una mesa con ese nombre.', true);
    if (M.id) { store.update('mesas', M.id, m); for (const c of cuentasDe(M.id)) store.update('cuentas', c.id, { mesaNombre: m.nombre }); } else store.add('mesas', { ...m, orden: Math.max(0, ...S.d.mesas.map((x) => x.orden || 0)) + 1 });
    cerrarModal(); toast('Mesa guardada');
  },
  variasMesas: (f) => {
    const d = datosForm(f), a = Number(d.desde), b = Number(d.hasta), pre = limpio(d.prefijo, 10), zona = limpio(d.zona, 30);
    if (b < a) return toast('«Hasta» debe ser mayor o igual que «Desde».', true);
    if (b - a >= 100) return toast('Se pueden crear hasta 100 mesas a la vez.', true);
    const ya = new Set(S.d.mesas.map((m) => sinTildes(m.nombre)));
    let orden = Math.max(0, ...S.d.mesas.map((x) => x.orden || 0)), n = 0;
    store.enLote(() => { for (let i = a; i <= b; i++) if (!ya.has(sinTildes(pre + i))) { store.add('mesas', { nombre: pre + i, zona, orden: ++orden }); n++; } }).catch(falla);
    cerrarModal(); toast(`${n} mesas creadas${n <= b - a ? ' (las demás ya existían)' : ''}`);
  },
  usuario: (f) => {
    const d = datosForm(f), id = M.id, u = { nombre: limpio(d.nombre, 40), rol: d.rol, activo: !!d.activo };
    if (d.pin) { u.pinHash = hashPin(d.pin); if (S.d.usuarios.some((x) => x.id !== id && x.pinHash === u.pinHash)) return toast('Ese PIN ya lo usa otra persona. Elige otro.', true); }
    if (!S.d.usuarios.some((x) => x.id !== id && x.activo && x.rol === 'admin') && !(u.activo && u.rol === 'admin')) return toast('Debe quedar al menos un administrador activo.', true);
    if (id) store.update('usuarios', id, u); else store.add('usuarios', u);
    cerrarModal(); toast('Usuario guardado');
  },
  config: (f) => {
    const d = datosForm(f), n = (k, a, b) => Math.min(b, Math.max(a, Math.round(Number(d[k])) || 0));
    store.update('config', 'general', { nombreLocal: limpio(d.nombreLocal), direccion: limpio(d.direccion), propinaPct: n('propinaPct', 0, 30), corteHora: n('corteHora', 0, 12), anchoTicket: n('anchoTicket', 32, 48), mensajePrecuenta: limpio(d.mensajePrecuenta, 120), impresoras: { cocina: d['ip-cocina'].trim(), bar: d['ip-bar'].trim(), caja: d['ip-caja'].trim() } });
    toast('Configuración guardada');
  },
};

// ═════════════════════════════ Eventos ═════════════════════════════
document.addEventListener('click', (e) => {
  pulsando = false; // el toque terminó: la acción ya puede cambiar la pantalla
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  try { ACT[b.dataset.act](b.dataset, b); } catch (x) { falla(x); }
});
document.addEventListener('input', (e) => { const k = e.target.dataset?.in; if (k) IN[k](e.target.value); });
document.addEventListener('submit', (e) => {
  const k = e.target.dataset.submit;
  if (!k) return;
  e.preventDefault();
  try { SUBMIT[k](e.target); } catch (x) { falla(x); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && M) return cerrarModal();
  if (e.key === 'Escape' && S.menuAbierto) return ACT.cerrarMenu();
  if (e.ctrlKey || e.metaKey || e.altKey || !(M ? M.autoriza : $('.entrada .teclado'))) return;
  if (/^\d$/.test(e.key)) teclaPin(e.key); else if (e.key === 'Backspace') teclaPin('x'); else return;
  e.preventDefault();
});
addEventListener('pointerdown', () => { pulsando = true; }, true);
const soltar = () => setTimeout(() => { pulsando = false; if (pendiente) { pendiente = false; render(); } }, 0);
addEventListener('pointerup', soltar, true);
addEventListener('pointercancel', soltar, true);

// ═════════════════════════════ Arranque ═════════════════════════════
let cancelar = [], suscritoEn = 0;
function suscribir() {
  cancelar.forEach((f) => f());
  suscritoEn = Date.now();
  const s = (col, where) => store.subscribe(col, (l, meta) => {
    S.d[col] = l;
    // Una lista vacía sacada de la copia local no prueba que esté vacía en la nube.
    if (!meta.deCache || l.length) S.listas.add(col);
    render();
    if (M && !M.autoriza) pintarModal();
  }, where);
  cancelar = [s('config'), s('usuarios'), s('productos'), s('mesas'), s('cuentas', ['estado', '==', 'abierta']), s('turnos', ['abierto', '==', true]), s('impresiones', ['creada', '>=', Date.now() - DIA])];
}
function alCambiarCuentaLocal(u) {
  if (u) suscribir(); else { cancelar.forEach((f) => f()); cancelar = []; S.listas.clear(); for (const k in S.d) S.d[k] = []; }
  render();
}
async function iniciar() {
  try {
    if (FIREBASE_CONFIG) {
      const s = new FirebaseStore(FIREBASE_CONFIG, { onError: falla, onUser: (u) => { store = s; alCambiarCuentaLocal(u); }, onLinea: () => render() });
      await s.init();
    } else {
      store = new LocalStore({ onError: falla });
      await store.init();
      await cargarDemo(store, { hashPin, resumen, totales, lineasPedido, CONFIG_INICIAL, diaOperativo, etiqueta });
      suscribir();
    }
  } catch (e) {
    console.error(e);
    $('#app').innerHTML = '<main class="entrada"><h1>Apero POS</h1><p>No se pudo iniciar. Revisa la conexión a internet y la configuración de Firebase.</p><button class="btn p" onclick="location.reload()">Reintentar</button></main>';
    return;
  }
  setInterval(() => {
    if (cancelar.length && Date.now() - suscritoEn > DIA / 4) suscribir();
    if (!M) render();
  }, 60000);
}
iniciar();
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
