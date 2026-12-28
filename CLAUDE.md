# Apero POS — contexto del proyecto

## Negocio
Apero Restobar: restaurant, bar y karaoke en Las Condes, Santiago de Chile.
Atiende almuerzo y noche; karaoke jueves y viernes hasta medianoche.
Apero POS reemplaza a Toteat como punto de venta propio.

Equipos: un PC en caja, tablets y celulares de garzones.
Impresoras térmicas de 80 mm conectadas a la red en cocina, bar y caja.

Alcance: mesas y cuentas, comandas, cobro, caja por turnos, reportes y administración.
Fuera de alcance: boleta electrónica (la emiten las máquinas de pago),
integración con máquinas de pago, inventario y delivery.

## Tecnología
- `web/`: HTML, CSS y JavaScript puro con módulos ES. Sin frameworks y sin paso de build.
  Archivos: index.html, app.css, app.js, store.js, demo.js, firebase-config.js.
- Datos: Firebase Firestore + Firebase Authentication (correo y contraseña),
  SDK 10.12.2 cargado desde https://www.gstatic.com/firebasejs/.
  Una sola "cuenta del local" conecta cada equipo; el personal entra con PIN.
  Usar caché local persistente para que siga funcionando sin internet.
- Modo demo: si FIREBASE_CONFIG es null, usar localStorage con la misma interfaz.
- `print-agent/`: Node.js 18+, paquete npm firebase, ESC/POS por TCP al puerto 9100.

## Reglas
- Todo en español de Chile. Montos en pesos enteros con formato $12.500. Horas en 24 h.
- Fechas guardadas como milisegundos (Date.now()).
- Día operativo: de 06:00 a 06:00 del día siguiente (hora configurable), para que la noche cuente en el mismo día.
- Interfaz táctil: botones de 44 px o más, funciona desde 390 px de ancho, modo claro y oscuro.
  Color de acento naranja #ff6a2b, fuente Archivo (Google Fonts).
- Escapar todo texto que venga de los datos antes de ponerlo en HTML.
- Escrituras optimistas: no esperar a la nube para actualizar la pantalla.
- Los ítems de una cuenta son un mapa por id de línea y se actualizan con rutas con punto
  ("items.abc.cant"), para que dos equipos puedan editar la misma cuenta a la vez.

## Roles
- garzon: mesas, cuentas, cobrar, ver impresión.
- cajero: lo anterior + caja y turnos, descuentos, anulaciones.
- admin: todo + reportes y administración.
Si un garzón intenta una acción protegida, se pide el PIN de un cajero o administrador.

## Modelo de datos (colecciones de Firestore)
- config/general: nombreLocal, direccion, propinaPct (10), corteHora (6), anchoTicket (42),
  mensajePrecuenta, impresoras {cocina, bar, caja} (direcciones IP)
- config/agente: visto (ms), equipo — latido del agente de impresión
- usuarios/{id}: nombre, rol, pinHash (SHA-256 de "apero-pos:" + PIN), activo
- productos/{id}: nombre, categoria, precio, destino (cocina | bar | ninguno), activo, orden
- mesas/{id}: nombre, zona, orden
- cuentas/{id}: mesaId, mesaNombre, nombre, garzonId, garzonNombre,
  estado (abierta | pagada | anulada), abiertaEn,
  items { lineaId: { productoId, nombre, precio, categoria, destino, cant, nota,
          enviado, enviadoEn, anulado, motivo, anuladoPor, agregadoPor, agregadoEn } },
  descuento { tipo: pct | monto, valor, motivo, por } o null.
  Al cerrar: cerradaEn, cerradaPor, turnoId, diaOp (AAAA-MM-DD),
  pagos [ { medio, monto, recibido?, vuelto? } ], propina, totales { subtotal, descuento, total }
- turnos/{id}: abierto, abiertoEn, abiertoPor, fondo,
  movimientos { id: { tipo: retiro | ingreso, monto, motivo, por, en } }.
  Al cerrar: cerradoEn, cerradoPor, contado, diferencia, obs, resumen
- impresiones/{id}: destino (cocina | bar | caja), tipo (comanda | anulacion | precuenta | cierre),
  titulo, lineas [texto], creada, impresa (false | "imprimiendo" | true | "error"), error, por

Líneas de ticket: el prefijo ^^ centra, ## imprime a doble tamaño, ** en negrita; "--" es un separador.
Medios de pago: Efectivo, Débito, Crédito, Transferencia, Otro.

## Forma de trabajar
Antes de terminar cada tarea, pruébala en el navegador y revisa que la consola no tenga errores.
Al final, resume qué cambió y cómo lo pruebo yo.

## Decisiones tomadas al construirlo
- `store.mutate(col, id, fn)` es para todo lo que no puede ocurrir dos veces (enviar comanda, cobrar,
  anular, separar, cerrar turno). Con internet es una transacción; si la nube no responde en 5 s, usa la
  copia del equipo y sube después. `fn` puede devolver `$crear: [[col, id, datos]]` para crear documentos
  en la misma operación. Los id se generan fuera de `fn`, para que un reintento no duplique tickets.
- Para sumar cantidades se usa `inc(n)`, nunca "leer y escribir".
- `resumen(cuentas, turno)` es la única función que suma dinero: la usan caja, cierre y reportes.
- Consultas con un solo campo por vez (sin índices compuestos); el resto se filtra en el navegador.
- `web/sw.js` guarda la app para abrirla sin internet. Si se agrega un archivo a `web/`, hay que sumarlo
  a su lista `ARCHIVOS`.
- Al separar, el descuento en porcentaje se copia a la cuenta nueva; el de monto fijo queda en la original.
- Campos extra en impresiones: `impresaEn`, `reservadaEn`, `intentos` y `pedidaEn` (hora de la reimpresión,
  desde la que se cuentan las 6 horas).
- `FIREBASE_CONFIG.emulador` existe solo para pruebas automáticas.
- Pruebas: `cd pruebas`, `npm install`, `npm test` (usa Microsoft Edge; las capturas quedan en
  `pruebas/capturas`).
- Navegación con menú lateral oscuro (estilo Toteat): fijo a la izquierda desde 1200 px, y como cajón que se abre
  con ☰ en pantallas más chicas. Las opciones salen de `opcionesMenu(u)` según el rol; una opción puede llevar a
  una vista, a una pestaña de Administración (`tab`), bajar a una sección por id (`sec`) o ejecutar una acción (`act`).
- Mesas: vista "Círculos" por defecto (gris libre, naranja ocupada) y vista "Tarjetas"; se elige con el botón Vista
  y queda guardada en el equipo.
