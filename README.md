# Apero POS

Punto de venta de Apero Restobar: mesas, comandas, cobro, caja por turnos y reportes.
Funciona en el navegador del PC de caja, las tablets y los celulares.

## Cómo funciona

```
 PC de caja, tablets y celulares        Nube (Firebase)          PC de caja              Impresoras
 ┌───────────────────────────┐      ┌────────────────────┐   ┌───────────────────┐   ┌────────────┐
 │ App: pos.elapero.cl       │ <──> │ cuentas, carta,    │──>│ Agente de         │──>│ cocina     │
 │ cada persona entra con PIN│      │ turnos, tickets    │   │ impresión         │   │ bar · caja │
 └───────────────────────────┘      └────────────────────┘   └───────────────────┘   └────────────┘
```

- **App:** la página que usa el equipo. Está en la carpeta `web`.
- **Nube:** guarda los datos y los reparte al instante a todos los equipos.
- **Agente:** un programa que queda abierto en el PC de caja. Toma los tickets de la nube y los manda a las impresoras. Está en la carpeta `print-agent`.

**Si se corta internet,** cada equipo sigue tomando pedidos y cobrando, y sube todo cuando vuelve la conexión. Pero mientras dura el corte:

- Los tickets **no salen solos** en cocina y bar, porque pasan por la nube. Usa Impresión > **Imprimir en este equipo**, o avisa de viva voz.
- Los equipos no ven lo que hacen los demás. Atiende cada mesa desde un solo equipo, para no enviar o cobrar dos veces lo mismo.

## Qué hace y qué no hace

| Módulo | Hace | No hace |
|---|---|---|
| Mesas y cuentas | Varias cuentas por mesa, mover, separar, cuentas rápidas de barra | Reservas (siguen en el Libro de reservas) |
| Comandas | Manda cada producto a cocina o bar, con notas; imprime las anulaciones | Controlar inventario o recetas |
| Cobro | Propina, división en partes, varios medios de pago, vuelto | **Emitir boletas** ni comunicarse con la máquina de pago: el monto se digita en la máquina, y ahí sale la boleta |
| Caja | Turnos, fondo, retiros, ingresos, cierre y diferencia | Contabilidad o conciliación con el banco |
| Reportes | Ventas por día, hora, categoría, producto, garzón y medio de pago; descarga para Excel | Importar las ventas antiguas de Toteat |
| Administración | Carta, mesas, usuarios y configuración; importa productos desde Excel | Delivery |

## Probar la demo

Mientras `web/firebase-config.js` diga `null`, el sistema funciona en modo demo, con datos inventados que quedan solo en ese navegador.

No basta con hacer doble clic en `index.html`: el navegador lo bloquea. Hay dos maneras de abrirla:

- **Con Node.js:** instala la versión LTS desde <https://nodejs.org>. Abre el **Símbolo del sistema**, escribe `cd ` y la ruta de la carpeta `apero-pos` entre comillas, presiona Enter y luego ejecuta `npx serve web`. Abre la dirección que aparece.
- **Con Visual Studio Code:** instala la extensión **Live Server**, haz clic derecho en `web/index.html` y elige **Open with Live Server**.

PIN de la demo: Administrador 1234 · Caja 2222 · Pedro 1111 · Camila 3333 · Diego 4444.

## Dejarlo funcionando de verdad

Haz los pasos en orden. Los nombres de los menús de Firebase pueden cambiar un poco con el tiempo.

### 1. Crear el proyecto
1. Entra a <https://console.firebase.google.com> con la cuenta de Google del restaurante.
2. **Crear un proyecto**, con el nombre `apero-pos`. Google Analytics no hace falta.

### 2. Crear la base de datos
1. En el menú, abre **Firestore Database** > **Crear base de datos**.
2. Ubicación: `southamerica-west1 (Santiago)`. Después no se puede cambiar.
3. Elige **modo de producción**.

### 3. Pegar las reglas
1. En Firestore, abre la pestaña **Reglas**.
2. Borra lo que haya, pega todo el contenido de `firestore.rules` y presiona **Publicar**.

### 4. Crear la cuenta del local y cerrar el registro
1. Abre **Authentication** > **Comenzar** > **Correo electrónico/contraseña**, actívalo y guarda.
2. En **Usuarios** > **Agregar usuario**, crea la cuenta del local con una contraseña larga que no uses en otra parte. Esta cuenta conecta los equipos; el personal entra con PIN.
3. **No te saltes esto.** En **Configuración** > **Acciones del usuario**, desactiva **Habilitar la creación (registro)** y guarda. Si queda activado, cualquier persona podría crearse una cuenta y ver o cambiar tus datos.
4. Como segundo seguro, deja entrar solo a la cuenta del local. En **Usuarios**, copia su **UID**. En las reglas de Firestore, cambia la última condición por esta, con tu UID, y publica:

   ```
   allow read, write: if request.auth != null && request.auth.uid == "PEGA-AQUÍ-EL-UID";
   ```

   Si no encuentras la opción del punto 3, este punto es obligatorio.

### 5. Conectar la app
1. En **Configuración del proyecto** (la rueda) > **Tus apps**, agrega una **app web** (`</>`) llamada `Apero POS`.
2. Firebase muestra un bloque `const firebaseConfig = { ... }`. Copia lo que va desde `{` hasta `}`.
3. Abre `web/firebase-config.js` y reemplaza `null` en la última línea. Debe quedar `export const FIREBASE_CONFIG = { ... };`

### 6. Publicar

**Opción A: pos.elapero.cl desde cPanel**
1. En cPanel, abre **Dominios** > **Crear un dominio**, escribe `pos.elapero.cl` y anota la carpeta que le asigna.
2. Abre esa carpeta en el **Administrador de archivos** y sube **el contenido** de `web`, no la carpeta misma. El archivo `.htaccess` está oculto: actívalo en Configuración > Mostrar archivos ocultos.
3. En **SSL/TLS Status**, ejecuta **AutoSSL** para ese subdominio. Espera a que `https://pos.elapero.cl` abra con el candado.
4. En **Dominios**, activa **Forzar redirección HTTPS**.

**Opción B: Firebase Hosting.** Necesita Node.js. En el Símbolo del sistema, dentro de la carpeta `apero-pos`:

```
npx firebase-tools login
npx firebase-tools deploy --project ID-DE-TU-PROYECTO
```

Esto también publica `firestore.rules`. Si agregaste tu UID en el paso 4, ponlo antes en ese archivo o se perderá.

No subas a internet la carpeta `print-agent`: ahí queda la contraseña del local.

### 7. Primer uso
1. Abre la dirección y conecta el equipo con el correo y la contraseña de la cuenta del local. Se hace una vez por equipo.
2. Crea el primer administrador, con un PIN que no sea obvio.
3. En **Administración**, carga la carta (**Importar desde Excel**), crea las mesas y los usuarios, y escribe la dirección y las IP de las impresoras.
4. En **Caja**, abre un turno. Sin turno se pueden tomar pedidos, pero no cobrar.

### 8. Instalar el agente en el PC de caja
Antes, deja fija la IP de cada impresora. Suele hacerse en el router ("reserva de DHCP"). La mayoría imprime su IP si la enciendes con el botón de avance de papel presionado.

1. Instala **Node.js LTS** desde <https://nodejs.org>.
2. Copia la carpeta `print-agent` al PC de caja, por ejemplo en `C:\apero\print-agent`.
3. Abre el **Símbolo del sistema** y ejecuta:

   ```
   cd C:\apero\print-agent
   npm install
   npm run prueba -- 192.168.1.50
   ```

   Cambia la IP por la de tu impresora. Debe salir un ticket con tildes y eñes correctas. Repítelo con cada impresora.
4. Copia `config.example.json` con el nombre `config.json`. Ábrelo con el Bloc de notas y completa los datos de Firebase (los del paso 5), el correo y la contraseña de la cuenta del local. Aquí los nombres van **entre comillas**: `"apiKey": "..."`.
5. Deja vacías las `impresoras` para usar las IP de Administración.
6. Haz doble clic en `iniciar-agente.bat`. Debe decir "Agente de impresión conectado". En la app, la vista Impresión debe mostrar "Agente conectado".
7. Para que parta con Windows: presiona `Windows + R`, escribe `shell:startup` y pega ahí un **acceso directo** a `iniciar-agente.bat`.
8. En la configuración de energía de Windows, evita que el PC se suspenda durante el servicio.

### 9. Agregar la app a tablets y celulares
- **Android (Chrome):** menú ⋮ > **Agregar a la pantalla principal**.
- **iPhone y iPad (Safari):** Compartir > **Agregar a inicio**. Ábrela desde el ícono y conéctala ahí, porque no comparte la sesión con Safari.

## El cambio desde Toteat
1. **Descarga el historial de Toteat antes de darlo de baja:** ventas, cierres, productos y clientes. Después puede que no tengas acceso.
2. Usa ambos sistemas en paralelo una o dos semanas, empezando por un almuerzo tranquilo y con pocas mesas.
3. Al final de cada día, compara ventas, propinas y efectivo. Investiga cualquier diferencia.
4. Prueba también un jueves o viernes de karaoke y un corte de internet.
5. Da de baja Toteat solo después de varios cierres seguidos que cuadren. Confirma antes que las máquinas de pago emiten las boletas sin depender de Toteat.

## Seguridad
- **El PIN ordena el trabajo, pero no es una protección fuerte.** Lo que protege los datos es la cuenta del local: quien tenga su contraseña, o un equipo ya conectado, podría llegar a todo. No la compartas con el personal.
- Si se pierde un equipo, o se va alguien que conocía la contraseña, cámbiala en Firebase > Authentication y actualízala en `config.json`.
- Si alguien deja de trabajar en el local, desactívalo en Administración > Usuarios.
- Pon bloqueo de pantalla en tablets y celulares, y usa **Cambiar usuario** al dejar un equipo.
- Las impresoras y el PC de caja deben estar en una red distinta de la wifi de clientes.
- No envíes `config.json` por correo ni lo subas a GitHub.

## Costos y respaldo
- **No partas el servicio real con el plan gratuito sin revisar el consumo.** Tiene un límite diario: al llegar a él, el sistema deja de sincronizar hasta el día siguiente. Cada equipo abierto consume lecturas todo el tiempo, solo por la señal del agente. Revisa la pestaña **Uso** de Firestore durante la marcha en paralelo. Para el servicio real conviene el plan Blaze, que cobra por uso, con una alerta de presupuesto.
- No hay respaldo automático. Descarga cada mes los CSV de Reportes.

## Si algo falla

| Qué pasa | Qué revisar |
|---|---|
| No sale ningún ticket | La vista Impresión: ¿está conectado el agente? Si no, abre `iniciar-agente.bat` en el PC de caja |
| No imprime una sola impresora | Que esté encendida, con papel y con la IP correcta. El error aparece en el ticket. El agente reintenta solo |
| El ticket dice Impreso, pero no salió | Algunas impresoras aceptan el ticket aunque no tengan papel. Pon papel y usa **Reimprimir** |
| Salió una comanda repetida | Puede pasar si se corta la red o se cierra el agente justo mientras imprime. Compara la hora del ticket |
| No deja cobrar | Debe haber un turno abierto y nada sin enviar |
| Un cobro a medias no aparece en otro equipo | Los pagos parciales quedan en ese equipo hasta cerrar la cuenta. Termínala ahí |
