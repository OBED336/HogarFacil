# HogarFácil
PWA de vivienda local de la UTCJ. Requiere Node.js 24 LTS y npm. Se utilizaron imágenes de la presentación del equipo. Las fotografías, los anuncios, los contactos y las tarifas son ilustrativos.

El catálogo incluye recorridos visuales animados. En el panel de inmobiliaria se puede generar y descargar un video promocional desde el navegador usando la foto y los datos del anuncio; descarga MP4 cuando el navegador lo admite y WebM en los demás casos. Esta herramienta no genera metraje con IA ni requiere un servicio externo.

## Arranque rápido
1. Descomprime HogarFacil y abre una terminal en la carpeta que contiene package.json.
2. Ejecuta `npm ci`. En PowerShell usa `Copy-Item .env.example .env`. En Ubuntu usa `cp .env.example .env`.
3. Ejecuta `npm start` y abre http://localhost:3001 en Chrome o Edge. El modo `LOCAL_DEMO=1` usa el archivo local `demo.sqlite`. Para compartir registros entre computadoras, configura Firebase SQL Connect siguiendo la sección correspondiente.
4. Registra una inmobiliaria y un ciudadano con correos ficticios diferentes y contraseñas de al menos ocho caracteres. Abre un perfil en una ventana privada para conservar ambas sesiones.
5. La agencia puede publicar un anuncio piloto. Desde la otra sesión filtra por zona, abre la ficha y envía una consulta. En el panel de la agencia comprueba la recepción y marca el contacto como atendido. Los tres anuncios precargados pertenecen a un anunciante de demostración.

## MySQL en tu equipo
Crea la base con CREATE DATABASE hogarfacil CHARACTER SET utf8mb4; y concede al usuario de la aplicación permisos sobre esa base. En .env establece LOCAL_DEMO=0 y DATABASE_URL=mysql://USUARIO:CLAVE@127.0.0.1:3306/hogarfacil y configura SESSION_SECRET. Reinicia npm start. Las tablas y los registros de muestra se crean al arrancar. El modo local y MySQL tienen datos independientes.

## Firebase SQL Connect (PostgreSQL)
El proyecto `hogarfacil-8deba` ya tiene desplegado SQL Connect en `us-central1` y estas tablas: `users`, `products`, `homes`, `leads` y `orders`. Express se conecta a PostgreSQL con `pg`. La autenticación de cada computadora se hace con su propia cuenta Google mediante Cloud SQL Auth Proxy; GitHub no comparte credenciales ni bases locales.

> **Aviso:** una cuenta o vivienda se guarda en Firebase solo si HogarFácil se inicia con `LOCAL_DEMO=0`, `DB_PROVIDER=postgres` y el Cloud SQL Auth Proxy conectado. Con `LOCAL_DEMO=1`, se queda en el archivo SQLite de esa computadora. Subir el repositorio a GitHub no comparte `.env` ni ejecuta el backend.

Comandos de uso diario, con el proxy ya configurado y `.env` listo. Mantén el primer comando en su propia terminal:

```powershell
.\cloud-sql-proxy.x64.exe --auto-iam-authn --port 5432 hogarfacil-8deba:us-central1:hogarfacil-db
```

En otra terminal, dentro de la carpeta del proyecto:

```powershell
npm run check:firebase
npm start
```

`npm run check:firebase` debe confirmar la conexión y mostrar conteos de las cinco tablas. Solo después inicia `npm start` en esa terminal y abre `http://localhost:3001`. Mantén abierta la terminal del proxy mientras uses la aplicación. No inicies a la vez MySQL de Docker cuando el `.env` apunta a PostgreSQL.

#### Diagnóstico de conexión

- `ECONNREFUSED` al iniciar suele indicar que no hay un proxy escuchando en `127.0.0.1:5432`. Inicia el comando del Cloud SQL Auth Proxy en una terminal propia y mantenla abierta.
- Si `npm start` muestra `HogarFácil listo` y luego aparece `ECONNRESET`, ejecuta `npm run check:firebase` en otra terminal. Si confirma la conexión, revisa la ruta que ahora acompaña el error en la consola de Express, por ejemplo `ECONNRESET en GET /api/...`; el fallo ocurrió durante esa solicitud y no en la conexión inicial de SQL Connect.
- Los mensajes `client closed the connection` del proxy pueden aparecer al cerrarse las conexiones del cliente. Si registra `failed to connect to instance`, repite `npm run check:firebase`; si falla, comprueba que el proxy siga activo y revisa permisos IAM y el correo configurado en `DATABASE_URL`.
- Para SQL Connect, usa `LOCAL_DEMO=0`, `DB_PROVIDER=postgres` y `DATABASE_URL` con el correo IAM URL-encoded (`@` como `%40`), host `127.0.0.1`, puerto del proxy y base `hogarfacil`. No añadas contraseña con `--auto-iam-authn`.

### A. Permitir que otro colaborador acceda (lo hace el administrador)

Primero invita el correo del colaborador al proyecto `hogarfacil-8deba` desde Firebase Console → Configuración del proyecto → Usuarios y permisos. Después, abre **PowerShell** en la carpeta del proyecto, verifica que `gcloud` esté disponible y ejecuta el bloque. Cuando solicite el correo, escribe la cuenta Google del colaborador:

```powershell
$correo = Read-Host "Correo Google del colaborador"
gcloud config set project hogarfacil-8deba
gcloud projects add-iam-policy-binding hogarfacil-8deba --member="user:$correo" --role="roles/cloudsql.client"
gcloud projects add-iam-policy-binding hogarfacil-8deba --member="user:$correo" --role="roles/cloudsql.instanceUser"
gcloud sql users create $correo --instance=hogarfacil-db --type=cloud_iam_user --project=hogarfacil-8deba
firebase use hogarfacil-8deba
firebase dataconnect:sql:grant --role writer --email $correo
```

Si `gcloud sql users create` dice que el usuario ya existe, continúa con Firebase CLI. La cuenta que ejecuta estos comandos necesita permisos administrativos en el proyecto. Los permisos `writer` autorizan lectura y escritura en las tablas; no compartas la contraseña ni el archivo de credenciales ADC.

### B. Preparar la otra computadora

1. Instala [Node.js 24 o superior](https://nodejs.org/), [Google Cloud CLI](https://docs.cloud.google.com/sdk/docs/downloads-interactive) y [Cloud SQL Auth Proxy para Windows](https://docs.cloud.google.com/sql/docs/postgres/connect-instance-auth-proxy). Instala Firebase CLI solo si también administrará SQL Connect. Clona el repositorio y abre PowerShell en la carpeta que contiene `package.json`.

   ```powershell
   npm ci
   ```

2. Autentica la cuenta Google a la que el administrador dio permisos. Si `gcloud` no se reconoce, cierra y vuelve a abrir PowerShell o usa Google Cloud SDK Shell.

   ```powershell
   gcloud init
   gcloud config set project hogarfacil-8deba
   gcloud auth application-default login
   ```

3. Crea la configuración local. `.env` está excluido de Git y cada colaborador debe crear el suyo. Copia la plantilla y ábrela:

   ```powershell
   if (-not (Test-Path .env)) { Copy-Item .env.example .env } else { Write-Host ".env ya existe; se conserva sin sobrescribirlo." }
   notepad .env
   ```

   En `.env`, cambia estas líneas; sustituye el correo por el de esa computadora y codifica `@` como `%40`:

   ```dotenv
   LOCAL_DEMO=0
   DB_PROVIDER=postgres
   DATABASE_URL=postgresql://correo%40gmail.com@127.0.0.1:5432/hogarfacil
   SESSION_SECRET=PEGA_AQUI_UN_SECRETO_ALEATORIO
   ```

   Genera un secreto local y pega su resultado en `SESSION_SECRET`:

   ```powershell
   node -p "require('crypto').randomBytes(32).toString('hex')"
   ```

   No agregues una contraseña a `DATABASE_URL` cuando uses `--auto-iam-authn`. Mantén las demás claves en `.env` privadas y no subas este archivo a GitHub.

4. En la carpeta del proyecto debe estar el ejecutable `cloud-sql-proxy.x64.exe` (descárgalo de la documentación oficial; no se recomienda subir binarios al repositorio). Inícialo en una terminal y déjalo abierta:

   ```powershell
   .\cloud-sql-proxy.x64.exe --auto-iam-authn --port 5432 hogarfacil-8deba:us-central1:hogarfacil-db
   ```

   Debe mostrar `Listening on 127.0.0.1:5432` y `ready for new connections`. Si el puerto 5432 está ocupado, inicia el proxy con `--port 5433` y usa `127.0.0.1:5433` en `DATABASE_URL`.

5. En otra terminal, dentro de la carpeta del proyecto, comprueba la conexión y tablas. Este comando solo lee el nombre de la base y los conteos; no crea ni borra registros:

   ```powershell
   npm run check:firebase
   ```

   Debe indicar que se conectó a `hogarfacil` y listar conteos de las cinco tablas. Si falla, confirma que el proxy sigue abierto, `LOCAL_DEMO=0`, `DB_PROVIDER=postgres`, el correo IAM coincide con `DATABASE_URL` y el administrador otorgó ambos roles.

6. Arranca HogarFácil desde esa misma terminal:

   ```powershell
   npm start
   ```

   Abre `http://localhost:3001`. Los registros y viviendas creados por esa instancia se guardarán en Cloud SQL. La terminal del proxy debe permanecer abierta mientras uses la aplicación.

### C. Pruebas y consulta de registros

Las pruebas automatizadas usan una base SQLite temporal y no escriben en Firebase:

```powershell
npm test
```

Para consultar los datos en Firebase Console abre Databases & Storage → SQL Connect → servicio `hogarfacil` → Data. Usa las consultas `ListUsers`, `ListHomes`, `ListProducts`, `ListLeads` y `ListOrders` del conector administrativo.

El modo predeterminado de `.env.example` es local (`LOCAL_DEMO=1`). Si se deja así, las cuentas van a SQLite en esa computadora. GitHub Pages tampoco ejecuta Express ni las rutas `/api`. El procedimiento anterior conecta otra computadora de desarrollo a la base común, pero para que visitantes públicos compartan una URL y un solo backend se debe desplegar Express en un servidor central conectado a Cloud SQL. Los datos que aún estén en MySQL/SQLite necesitan una migración aparte.

### MySQL local con Docker Desktop
Con Docker Desktop iniciado, configura en `.env` `LOCAL_DEMO=0`, `DATABASE_URL`, `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `SESSION_SECRET` y `DOMAIN=localhost`. Inicia solo la base con `docker compose -f compose.yaml -f compose.local.yaml up -d db`; después ejecuta `npm start`. `compose.local.yaml` publica MySQL únicamente en `127.0.0.1:3307`. Para detener la base sin borrar sus datos usa `docker compose -f compose.yaml -f compose.local.yaml stop db`.

## Integraciones
- OpenWeather: activa una clave con acceso al pronóstico de cinco días en intervalos de tres horas y configura OPENWEATHER_API_KEY. Al iniciar sesión concede ubicación. La aplicación usa cuatro periodos del pronóstico en español. La acción de reintento permite volver a solicitar GPS.
- OpenAI: crea una clave de API y configura OPENAI_API_KEY. También puedes cambiar OPENAI_MODEL (gpt-4o-mini por defecto). El agente usa únicamente el catálogo disponible y mantiene la clave fuera del navegador.
- Ollama: Docker Compose ejecuta el modelo local llama3.2:3b por defecto y descarga el modelo al iniciar. No necesitas clave para usar este modo. Puedes cambiar OLLAMA_MODEL en .env. Si configuraste OPENAI_API_KEY, el agente utilizará OpenAI en lugar de Ollama.
- PayPal Developer: crea una app Sandbox de vendedor y configura `PAYPAL_CLIENT_ID` y `PAYPAL_SECRET`. Usa una cuenta Personal Sandbox diferente del vendedor para autorizar. `PUBLIC_URL` debe coincidir exactamente con el origen desde el que se abre la PWA. En Planes, Express captura la orden y activa el plan por 30 días. PayPal demo verifica la conexión y procesa un pago de prueba fijo de $10 MXN; no activa anuncios ni servicios. Ambas opciones son Sandbox y no representan cargos reales.
- OpenStreetMap: el mapa de Acerca de muestra la zona de servicio. Los datos de contacto son ficticios.
- Configura las variables únicamente en el servidor. Reinicia después de modificarlas.

## Publicar en una VM por HTTPS
1. Instala Docker Engine con Compose. Apunta un dominio o subdominio a la IP pública de la VM. Habilita TCP 80 y 443. Copia esta carpeta a la VM.
2. Copia .env.example a .env, configura DOMAIN con el dominio sin protocolo y añade las claves externas y tres valores aleatorios diferentes para SESSION_SECRET, MYSQL_PASSWORD y MYSQL_ROOT_PASSWORD. Usa contraseñas hexadecimales para evitar caracteres reservados en la URL. Puedes generar cada una con node -p "require('crypto').randomBytes(32).toString('hex')".
3. Ejecuta docker compose up -d --build y docker compose ps. Compose configura MySQL, el backend y Caddy. La configuración del contenedor usa MySQL y el dominio HTTPS. Caddy solicita el certificado para el dominio.
4. Abre https://TU-DOMINIO desde otro dispositivo. Registra el enlace exacto y la fecha de revisión docente en el reporte. docker compose logs app web permite revisar problemas. Los datos de MySQL se conservan en el volumen mysql_data. Las sesiones de este prototipo se reinician con el proceso Node.

## Publicar en Render (HTTPS gratuito)
El archivo `render.yaml` de la raíz del repositorio crea el servicio web y una base PostgreSQL gratuita.
1. Entra a https://render.com e inicia sesión con GitHub.
2. Elige New > Blueprint y selecciona este repositorio. Render detecta `render.yaml`.
3. Cuando lo solicite, captura `OPENWEATHER_API_KEY`, `PAYPAL_CLIENT_ID` y `PAYPAL_SECRET` (Sandbox). `SESSION_SECRET` y `DATABASE_URL` se generan solos.
4. Pulsa Apply y espera a que el servicio aparezca como Live. El enlace tiene la forma `https://hogarfacil-xxxx.onrender.com`.
5. Las tablas y los datos de muestra se crean al arrancar. PayPal regresa automáticamente a la URL pública de Render.

Notas: el plan gratuito se suspende tras 15 minutos sin visitas y tarda cerca de un minuto en despertar; abre el enlace un momento antes de la revisión. La base gratuita de Render vence 30 días después de crearse.

## Geolocalización
Al iniciar sesión se solicita el GPS del navegador. Si el permiso se niega o el GPS no responde, la app calcula una ubicación aproximada por IP (get.geojs.io) y consulta el clima con esas coordenadas.

## Evidencias para Teams
Registro, inicio de sesión, pronóstico con iconos, catálogo, pago Sandbox confirmado, instalación en Chrome o Edge y prueba de recarga offline. Oculta credenciales e identificadores de pago. El modo offline permite consultar el último catálogo descargado; autenticación, mensajes, pagos y clima requieren conexión. Para probarlo abre el sitio con red, espera que el service worker controle la página, activa Offline en DevTools y recarga. Usa la opción de instalación del navegador y abre la PWA desde su icono. La entrega individual es RAU2_APLWEBPROG.PDF.

Los iconos de clima de public/img/clima proceden de OpenWeather y se sirven desde el proyecto para mantener su visualización cuando un navegador bloquea imágenes remotas.

## Pruebas automatizadas

Ejecuta `npm test`. Las pruebas usan una base SQLite temporal, sin modificar MySQL ni los datos reales. Cubren la página principal, los catálogos, CSRF, registro, inicio de sesión y autorización del panel.

## Cumplimiento de la actividad

- Express sirve el backend y las API REST.
- El catálogo contiene tres planes y tres viviendas de demostración.
- Registro e inicio de sesión usan credenciales validadas y contraseñas cifradas.
- La ubicación se solicita al iniciar sesión y el pronóstico utiliza OpenWeather con iconos locales.
- El mapa del apartado Acerca de utiliza OpenStreetMap.
- PayPal Sandbox crea y captura una orden de 30 días.
- Manifest, Service Worker, iconos y caché permiten instalación y uso offline del catálogo.
- Docker Compose publica la aplicación por HTTPS con Caddy.
- Las operaciones POST usan un token CSRF y existe un límite básico de intentos de inicio de sesión y registro.
## Secuencia recomendada para SQL Connect en Windows

En PowerShell, desde la carpeta que contiene `package.json`, deja el proxy corriendo en una primera terminal:

```powershell
.\cloud-sql-proxy.x64.exe --auto-iam-authn --port 5432 hogarfacil-8deba:us-central1:hogarfacil-db
```

Cuando indique que está escuchando, abre una segunda terminal en la misma carpeta:

```powershell
npm run check:firebase
npm start
```

`npm run check:firebase` debe confirmar la conexión y mostrar conteos de las cinco tablas. Después `npm start` inicia el sitio en `http://localhost:3001`. Mantén abierta la terminal del proxy. No ejecutes `docker compose ... up -d db` en este flujo: ese comando es solo para MySQL local y no se necesita para SQL Connect.

Si aparece `ECONNREFUSED`, comprueba que el proxy esté escuchando en `127.0.0.1:5432`. Si aparece `ECONNRESET` después de `HogarFácil listo`, ejecuta otra vez `npm run check:firebase`. Si conecta, revisa la ruta que Express imprime junto al error para localizar la solicitud interrumpida.
