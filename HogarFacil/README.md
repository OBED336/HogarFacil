# HogarFácil
PWA de vivienda local de la UTCJ. Requiere Node.js 24 LTS y npm. Se utilizaron imágenes de la presentación del equipo. Las fotografías, los anuncios, los contactos y las tarifas son ilustrativos.

El catálogo incluye recorridos visuales animados. En el panel de inmobiliaria se puede generar y descargar un video promocional desde el navegador usando la foto y los datos del anuncio; descarga MP4 cuando el navegador lo admite y WebM en los demás casos. Esta herramienta no genera metraje con IA ni requiere un servicio externo.

## Arranque rápido
1. Descomprime HogarFacil y abre una terminal en la carpeta que contiene package.json.
2. Ejecuta `npm ci`. En PowerShell usa `Copy-Item .env.example .env`. En Ubuntu usa `cp .env.example .env`.
3. Ejecuta `npm start` y abre http://localhost:3001 en Chrome o Edge. El modo LOCAL_DEMO=1 usa un archivo demo.sqlite y sirve para ensayar sin instalar MySQL. Para la revisión con base de datos utiliza MySQL.
4. Registra una inmobiliaria y un ciudadano con correos ficticios diferentes y contraseñas de al menos ocho caracteres. Abre un perfil en una ventana privada para conservar ambas sesiones.
5. La agencia puede publicar un anuncio piloto. Desde la otra sesión filtra por zona, abre la ficha y envía una consulta. En el panel de la agencia comprueba la recepción y marca el contacto como atendido. Los tres anuncios precargados pertenecen a un anunciante de demostración.

## MySQL en tu equipo
Crea la base con CREATE DATABASE hogarfacil CHARACTER SET utf8mb4; y concede al usuario de la aplicación permisos sobre esa base. En .env establece LOCAL_DEMO=0 y DATABASE_URL=mysql://USUARIO:CLAVE@127.0.0.1:3306/hogarfacil y configura SESSION_SECRET. Reinicia npm start. Las tablas y los registros de muestra se crean al arrancar. El modo local y MySQL tienen datos independientes.

## Firebase SQL Connect (PostgreSQL)
El proyecto incluye el esquema de SQL Connect para las tablas `users`, `products`, `homes`, `leads` y `orders`, además de consultas administrativas de solo lectura. El backend Express conserva sus rutas actuales y escribe directamente en PostgreSQL; las consultas de SQL Connect están marcadas `NO_ACCESS` para que no se publiquen como operaciones accesibles desde el navegador. No pongas contraseñas ni claves de servicio en el frontend.

1. En Firebase Console abre el proyecto `hogarfacil-8deba`, selecciona SQL Connect y configura el servicio y Cloud SQL en `us-central1`. Los nombres `hogarfacil`, `hogarfacil-db` y `hogarfacil` para servicio, instancia y base son valores iniciales de estos archivos; si la consola ya muestra nombres distintos, actualiza `dataconnect/dataconnect.yaml` para que coincidan. La creación/despliegue de Cloud SQL depende de la facturación y puede generar cargos; revisa el precio en Firebase antes de aceptar la creación.
2. Instala Firebase CLI si aún no está disponible (`npm install -g firebase-tools`), inicia sesión con `firebase login` y desde esta carpeta ejecuta `firebase deploy --only dataconnect`. Revisa cuidadosamente la migración de esquema que presenta el CLI antes de aceptarla.
3. Para que Node.js acceda directamente a Cloud SQL, sigue el flujo oficial de acceso directo: la identidad del proxy necesita `roles/cloudsql.client` y un rol PostgreSQL con permisos de lectura y escritura. SQL Connect documenta el comando `firebase dataconnect:sql:grant --role writer --email TU_CORREO_GOOGLE`; el acceso local también requiere configurar las credenciales/usuario PostgreSQL admitidos por Cloud SQL Auth Proxy. No publiques el puerto de la base de datos en Internet.
4. En otra terminal inicia Cloud SQL Auth Proxy apuntando a la instancia del proyecto. En `.env` configura `LOCAL_DEMO=0`, `DB_PROVIDER=postgres`, `DATABASE_URL=postgresql://USUARIO:CLAVE@127.0.0.1:5432/hogarfacil` y `SESSION_SECRET`; reinicia con `npm start`. Los nombres de instancia, usuario y contraseña deben ser los que realmente muestre Cloud SQL.
5. Registros nuevos de usuarios, productos, viviendas, contactos y órdenes se guardan en PostgreSQL y aparecen en SQL Connect. Las operaciones de lectura preparadas están en `dataconnect/admin/queries.gql` (`ListUsers`, `ListHomes`, etc.); también puedes consultar las tablas con SQL desde un cliente PostgreSQL. Los datos que hoy están en MySQL o SQLite no se copian automáticamente; deben exportarse e importarse por separado.

La aplicación no puede conectarse a Firebase hasta que completes en tu cuenta el despliegue, los permisos, el proxy y los valores privados de `.env`. Mantén MySQL seleccionando `DB_PROVIDER=mysql`; `LOCAL_DEMO=1` sigue usando SQLite.

### MySQL local con Docker Desktop
Con Docker Desktop iniciado, configura en `.env` `LOCAL_DEMO=0`, `DATABASE_URL`, `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `SESSION_SECRET` y `DOMAIN=localhost`. Inicia solo la base con `docker compose -f compose.yaml -f compose.local.yaml up -d db`; después ejecuta `npm start`. `compose.local.yaml` publica MySQL únicamente en `127.0.0.1:3307`. Para detener la base sin borrar sus datos usa `docker compose -f compose.yaml -f compose.local.yaml stop db`.

## Integraciones
- OpenWeather: activa una clave con acceso al pronóstico de cinco días en intervalos de tres horas y configura OPENWEATHER_API_KEY. Al iniciar sesión concede ubicación. La aplicación usa cuatro periodos del pronóstico en español. La acción de reintento permite volver a solicitar GPS.
- OpenAI: crea una clave de API y configura OPENAI_API_KEY. También puedes cambiar OPENAI_MODEL (gpt-4o-mini por defecto). El agente usa únicamente el catálogo disponible y mantiene la clave fuera del navegador.
- Ollama: Docker Compose ejecuta el modelo local llama3.2:3b por defecto y descarga el modelo al iniciar. No necesitas clave para usar este modo. Puedes cambiar OLLAMA_MODEL en .env. Si configuraste OPENAI_API_KEY, el agente utilizará OpenAI en lugar de Ollama.
- PayPal Developer: crea una app Sandbox de vendedor y configura PAYPAL_CLIENT_ID y PAYPAL_SECRET. Usa una cuenta Personal Sandbox diferente del vendedor para autorizar. PUBLIC_URL debe coincidir exactamente con el origen desde el que se abre la PWA. Regresa por el enlace de PayPal para que Express capture la orden y active el plan. Los cobros son únicos por periodos de 30 días. Un nuevo pago inicia un periodo nuevo y sustituye el plan activo.
- OpenStreetMap: el mapa de Acerca de muestra la zona de servicio. Los datos de contacto son ficticios.
- Configura las variables únicamente en el servidor. Reinicia después de modificarlas.

## Publicar en una VM por HTTPS
1. Instala Docker Engine con Compose. Apunta un dominio o subdominio a la IP pública de la VM. Habilita TCP 80 y 443. Copia esta carpeta a la VM.
2. Copia .env.example a .env, configura DOMAIN con el dominio sin protocolo y añade las claves externas y tres valores aleatorios diferentes para SESSION_SECRET, MYSQL_PASSWORD y MYSQL_ROOT_PASSWORD. Usa contraseñas hexadecimales para evitar caracteres reservados en la URL. Puedes generar cada una con node -p "require('crypto').randomBytes(32).toString('hex')".
3. Ejecuta docker compose up -d --build y docker compose ps. Compose configura MySQL, el backend y Caddy. La configuración del contenedor usa MySQL y el dominio HTTPS. Caddy solicita el certificado para el dominio.
4. Abre https://TU-DOMINIO desde otro dispositivo. Registra el enlace exacto y la fecha de revisión docente en el reporte. docker compose logs app web permite revisar problemas. Los datos de MySQL se conservan en el volumen mysql_data. Las sesiones de este prototipo se reinician con el proceso Node.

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

#COMANDO PARA INICIARLO
docker compose --file compose.yaml --file compose.local.yaml up -d db

npm start
