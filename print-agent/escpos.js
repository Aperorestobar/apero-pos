// Convierte las líneas de un ticket en comandos ESC/POS y las envía a la impresora por la red.
import net from 'node:net';

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;
const PC850 = {
  'á': 0xa0, 'é': 0x82, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'ñ': 0xa4, 'Ñ': 0xa5, 'ü': 0x81, '¿': 0xa8, '¡': 0xad, '°': 0xf8,
  'Á': 0xb5, 'É': 0x90, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9, 'Ü': 0x9a, '·': 0xfa, '«': 0xae, '»': 0xaf,
};

export function codificar(texto) {
  const r = [];
  for (const c of texto.normalize('NFC')) {
    const n = c.codePointAt(0);
    if (n >= 32 && n < 127) r.push(n);
    else if (PC850[c]) r.push(PC850[c]);
    else if (n >= 32) { // sin equivalente: se intenta sin tilde
      const b = c.normalize('NFD').charCodeAt(0);
      r.push(b >= 32 && b < 127 ? b : 0x3f);
    } // los caracteres de control se descartan para que un nombre no pueda mandar comandos
  }
  return r;
}

export function envolver(texto, ancho) {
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

// Prefijos: ^^ centra, ## doble tamaño, ** negrita. "--" es un separador.
export function armarTicket(lineas, ancho = 42) {
  const b = [ESC, 0x40, ESC, 0x74, 2]; // iniciar, página de códigos PC850
  for (let t of lineas) {
    let centro = false, grande = false, negrita = false, m;
    while ((m = /^(\^\^|##|\*\*)/.exec(t))) {
      if (m[0] === '^^') centro = true; else if (m[0] === '##') grande = true; else negrita = true;
      t = t.slice(2);
    }
    if (t === '--') t = '-'.repeat(ancho);
    b.push(ESC, 0x61, centro ? 1 : 0, GS, 0x21, grande ? 0x11 : 0, ESC, 0x45, negrita ? 1 : 0);
    for (const l of envolver(t, grande ? Math.floor(ancho / 2) : ancho)) b.push(...codificar(l), LF);
  }
  b.push(ESC, 0x61, 0, GS, 0x21, 0, ESC, 0x45, 0, LF, LF, LF, LF, GS, 0x56, 66, 0); // 4 saltos y corte
  return Buffer.from(b);
}

const ERRORES = {
  ECONNREFUSED: 'la impresora rechazó la conexión (¿es la IP correcta?)',
  EHOSTUNREACH: 'no se encuentra en la red (¿está encendida y conectada?)',
  ENETUNREACH: 'este equipo no tiene conexión a la red',
  ETIMEDOUT: 'no responde (¿está encendida y conectada?)',
  ECONNRESET: 'se cortó la conexión durante la impresión',
  EPIPE: 'se cortó la conexión durante la impresión',
  ENOTFOUND: 'la dirección no es válida',
};

export function enviarAImpresora(ip, datos, puerto = 9100, espera = 8000) {
  return new Promise((ok, mal) => {
    const s = net.connect({ host: ip, port: puerto });
    let listo = false;
    const fin = (codigo) => {
      if (listo) return;
      listo = true;
      s.destroy();
      if (codigo) mal(new Error(`Impresora ${ip}: ${ERRORES[codigo] || codigo}`)); else ok();
    };
    s.setTimeout(espera, () => fin('ETIMEDOUT'));
    s.on('error', (e) => fin(e.code || e.message));
    s.on('connect', () => s.end(datos));
    s.on('finish', () => setTimeout(() => fin(), 300)); // todo enviado; un margen antes de soltar la conexión
  });
}
