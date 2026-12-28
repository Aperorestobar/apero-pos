// Datos de ejemplo. Se cargan solos cuando la demo está vacía.
import { newId } from './store.js';

export const PINES_DEMO = [['Administrador', '1234'], ['Caja', '2222'], ['Pedro', '1111'], ['Camila', '3333'], ['Diego', '4444']];

const CARTA = [
  ['Almuerzo', 'cocina', [['Menú del día', 7900], ['Menú ejecutivo', 10900]]],
  ['Para compartir', 'cocina', [['Chorrillana', 14900], ['Tabla Apero', 18900], ['Empanaditas de queso (6)', 7500], ['Papas fritas', 5900]]],
  ['Fondos', 'cocina', [['Lomo a lo pobre', 14900], ['Hamburguesa Apero', 10900], ['Salmón grillado', 14500], ['Ensalada César', 8900], ['Pasta Alfredo', 9900]]],
  ['Postres', 'cocina', [['Leche asada', 3900], ['Brownie con helado', 4900]]],
  ['Cócteles', 'bar', [['Pisco sour', 5500], ['Piscola', 5500], ['Aperol spritz', 6900], ['Mojito', 6500], ['Terremoto', 5900]]],
  ['Cervezas', 'bar', [['Schop 500 cc', 4500], ['Cerveza artesanal', 5200], ['Cerveza sin alcohol', 3900]]],
  ['Vinos', 'bar', [['Copa de vino tinto', 4500], ['Copa de vino blanco', 4500], ['Botella Carmenere', 16900]]],
  ['Sin alcohol', 'bar', [['Bebida', 2500], ['Jugo natural', 3500], ['Agua mineral', 2200], ['Limonada menta jengibre', 3900]]],
];

// Carta y mesas de ejemplo, también para el botón «Cargar carta y mesas de ejemplo».
export function cargarEjemplo(store) {
  const productos = [], mesas = [];
  for (const [categoria, destino, lista] of CARTA) {
    for (const [nombre, precio] of lista) {
      const p = { nombre, categoria, precio, destino, activo: true, orden: productos.length + 1 };
      productos.push({ ...p, id: store.add('productos', p) });
    }
  }
  for (const [zona, pre, n] of [['Salón', '', 10], ['Terraza', 'T', 6], ['Barra', 'B', 4]]) {
    for (let i = 1; i <= n; i++) {
      const m = { nombre: pre + i, zona, orden: mesas.length + 1 };
      mesas.push({ ...m, id: store.add('mesas', m) });
    }
  }
  return { productos, mesas };
}

function azar(semilla) {
  return () => {
    semilla = (semilla + 0x6d2b79f5) | 0;
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function cargarDemo(store, { hashPin, resumen, totales, lineasPedido, CONFIG_INICIAL, diaOperativo, etiqueta }) {
  if ((await store.query('usuarios', [])).length) return;
  const r = azar(2026), entre = (a, b) => a + Math.floor(r() * (b - a + 1)), uno = (l) => l[entre(0, l.length - 1)];
  const MIN = 60000, ahora = Date.now();

  await store.enLote(async () => {
    store.set('config', 'general', CONFIG_INICIAL);
    const roles = ['admin', 'cajero', 'garzon', 'garzon', 'garzon'];
    const usuarios = PINES_DEMO.map(([nombre, pin], i) => {
      const u = { nombre, rol: roles[i], pinHash: hashPin(pin), activo: true };
      return { ...u, id: store.add('usuarios', u) };
    });
    const garzones = usuarios.slice(2), { productos, mesas } = cargarEjemplo(store);
    const deCat = (...c) => productos.filter((p) => c.includes(p.categoria));
    const prod = (n) => productos.find((p) => p.nombre === n);

    const item = (p, cant, en, g, extra) => ({ productoId: p.id, nombre: p.nombre, precio: p.precio, categoria: p.categoria, destino: p.destino, cant, nota: '', enviado: true, enviadoEn: en, anulado: false, agregadoPor: g.nombre, agregadoEn: en, ...extra });
    const cuenta = (mesa, g, en, items, nombre = '') => ({ mesaId: mesa?.id || null, mesaNombre: mesa?.nombre || '', nombre, garzonId: g.id, garzonNombre: g.nombre, estado: 'abierta', abiertaEn: en, items: Object.fromEntries(items.map((i) => [newId(), i])), descuento: null });

    function pedido(noche, en, g) {
      const n = entre(1, noche ? 5 : 4), m = new Map();
      const suma1 = (p) => m.set(p.id, item(p, (m.get(p.id)?.cant || 0) + 1, en, g));
      for (let i = 0; i < n; i++) {
        suma1(uno(noche ? deCat('Para compartir', 'Fondos') : r() < 0.6 ? deCat('Almuerzo') : deCat('Fondos')));
        for (let k = noche ? entre(1, 3) : 1; k > 0; k--) suma1(uno(noche ? deCat('Cócteles', 'Cervezas', 'Vinos', 'Sin alcohol') : deCat('Sin alcohol', 'Cervezas')));
        if (r() < 0.15) suma1(uno(deCat('Postres')));
      }
      return [...m.values()];
    }
    function cobrar(c, cierre, turnoId) {
      if (r() < 0.06) c.descuento = { tipo: 'pct', valor: uno([10, 15, 20]), motivo: uno(['Cumpleaños', 'Cliente frecuente', 'Convenio']), por: 'Caja' };
      const t = totales(c), propina = r() < 0.85 ? Math.round(t.total * 0.1) : 0, total = t.total + propina;
      const x = r(), medio = x < 0.4 ? 'Débito' : x < 0.7 ? 'Crédito' : x < 0.9 ? 'Efectivo' : 'Transferencia';
      let pagos = [{ medio, monto: total }];
      if (medio === 'Efectivo') { const rec = Math.ceil(total / 10000) * 10000; pagos = [{ medio, monto: total, recibido: rec, vuelto: rec - total }]; } else if (r() < 0.12) { const a = Math.round(total / 2); pagos = [{ medio, monto: a }, { medio: 'Débito', monto: total - a }]; }
      Object.assign(c, { estado: 'pagada', cerradaEn: cierre, cerradaPor: 'Caja', turnoId, diaOp: diaOperativo(cierre), pagos, propina, totales: t });
      store.add('cuentas', c);
      return c;
    }

    // Dos semanas de ventas: un turno cerrado por día.
    const hoy = new Date(ahora - CONFIG_INICIAL.corteHora * 60 * MIN);
    for (let d = 14; d >= 1; d--) {
      const base = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - d), a = (h, m = 0) => new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, m).getTime();
      const semana = base.getDay(), karaoke = semana === 4 || semana === 5, turnoId = newId(), cuentas = [];
      const crear = (noche, en, dur) => { const g = uno(garzones); cuentas.push(cobrar(cuenta(uno(mesas), g, en, pedido(noche, en, g)), en + dur * MIN, turnoId)); };
      for (let i = entre(6, 11); i > 0; i--) crear(false, a(12, entre(15, 170)), entre(35, 75));
      for (let i = karaoke ? entre(15, 21) : entre(6, 10); i > 0; i--) crear(true, a(19, entre(0, karaoke ? 220 : 160)), entre(50, 100));
      const t = { abierto: false, abiertoEn: a(12), abiertoPor: 'Caja', fondo: 50000, movimientos: { [newId()]: { tipo: 'retiro', monto: entre(2, 6) * 5000, motivo: uno(['Compra de hielo', 'Verduras', 'Retiro a caja fuerte']), por: 'Caja', en: a(17) } } };
      const res = resumen(cuentas, t), dif = r() < 0.25 ? uno([-2000, -1000, -500, 500, 1000]) : 0;
      store.set('turnos', turnoId, { ...t, cerradoEn: Math.max(a(23, 50), ...cuentas.map((c) => c.cerradaEn + 10 * MIN)), cerradoPor: 'Caja', contado: res.esperado + dif, diferencia: dif, obs: '', resumen: res });
    }

    // El turno de hoy, con cuentas cobradas y mesas ocupadas.
    const inicio = ahora - 240 * MIN, turnoHoy = store.add('turnos', { abierto: true, abiertoEn: inicio, abiertoPor: 'Caja', fondo: 50000, movimientos: {} });
    for (let i = 0; i < 7; i++) { const en = inicio + (10 + i * 22) * MIN, g = uno(garzones); cobrar(cuenta(uno(mesas), g, en, pedido(i > 3, en, g)), en + 45 * MIN, turnoHoy); }
    const [pedro, camila, diego] = garzones, mesa = (n) => mesas.find((m) => m.nombre === n);
    const abiertas = [
      cuenta(mesa('3'), pedro, ahora - 81 * MIN, [item(prod('Chorrillana'), 1, ahora - 78 * MIN, pedro), item(prod('Schop 500 cc'), 3, ahora - 78 * MIN, pedro)]),
      cuenta(mesa('6'), camila, ahora - 37 * MIN, [item(prod('Lomo a lo pobre'), 2, ahora - 34 * MIN, camila, { nota: 'A punto' }), item(prod('Copa de vino tinto'), 2, ahora - 34 * MIN, camila), item(prod('Leche asada'), 2, ahora - 2 * MIN, camila, { enviado: false, enviadoEn: null })]),
      cuenta(mesa('T2'), diego, ahora - 52 * MIN, [item(prod('Tabla Apero'), 1, ahora - 49 * MIN, diego), item(prod('Aperol spritz'), 4, ahora - 49 * MIN, diego)]),
      cuenta(mesa('B1'), diego, ahora - 18 * MIN, [item(prod('Pisco sour'), 2, ahora - 16 * MIN, diego)]),
    ];
    abiertas.forEach((c) => store.add('cuentas', c));
    const lomo = abiertas[1], enviadas = Object.values(lomo.items).filter((l) => l.enviado);
    for (const [destino, titulo] of [['cocina', 'COCINA'], ['bar', 'BAR']]) {
      const en = ahora - 34 * MIN;
      store.add('impresiones', { destino, tipo: 'comanda', titulo: etiqueta(lomo), lineas: lineasPedido(titulo, lomo, enviadas.filter((l) => l.destino === destino), [], en), creada: en, impresa: true, impresaEn: en, error: null, por: 'Camila' });
    }
  });
}
