# HogarFácil

Aplicación web de vivienda para Ciudad Juárez. Express sirve la página y la API; Firestore guarda cuentas, anuncios y consultas. El asistente inmobiliario recomienda viviendas disponibles consultando el mismo catálogo, sin depender de una API de IA externa.

## Requisitos

- Node.js 24 o posterior y npm.
- Un proyecto de Firebase con Cloud Firestore habilitado.
- Una cuenta de servicio con permisos para leer y escribir en Firestore.

## Configuración local

1. En Firebase Console, crea una base de datos de Cloud Firestore. Mantén las reglas de acceso directo desde el navegador cerradas: la aplicación consulta Firestore únicamente desde Express mediante Firebase Admin.
2. Crea una cuenta de servicio para el servidor. No subas su archivo ni sus credenciales al repositorio.
3. En esta carpeta, copia `.env.example` a `.env` y configura `FIREBASE_PROJECT_ID`, `SESSION_SECRET` y las credenciales de servidor. Para desarrollo local puedes indicar la ruta del JSON con `GOOGLE_APPLICATION_CREDENTIALS`; para el despliegue Docker usa `FIREBASE_SERVICE_ACCOUNT_JSON`.
4. Ejecuta `npm ci` y luego `npm start`. Abre http://localhost:3001.

Las tres viviendas iniciales se agregan a Firestore si la colección `homes` está vacía. Las cuentas nuevas almacenan contraseñas cifradas con bcrypt. No compartas el JSON de servicio ni lo incluyas en el código del navegador.

### Estado de conexión PayPal

Para comprobar la conexión, configura `PAYPAL_CLIENT_ID` y `PAYPAL_SECRET` de una aplicación Sandbox en el servidor (por ejemplo, en `.env`). La página solicita un token OAuth de cliente a PayPal Sandbox y solo muestra “conectado” cuando PayPal acepta esas credenciales. La verificación no crea ni captura pagos. Sin credenciales o si PayPal no está disponible, la página muestra el estado correspondiente. Nunca pongas el secreto en código del navegador ni reutilices credenciales que se hayan compartido públicamente.

La sección de pago permite completar una transacción de demostración por $10 MXN en PayPal Sandbox. La orden se crea y captura desde el servidor; el importe es fijo y el checkout no activa anuncios ni servicios. Las transacciones Sandbox no representan cargos reales.

### Perfiles y fotos

Para guardar fotos, habilita Firebase Storage en el mismo proyecto y configura `FIREBASE_STORAGE_BUCKET` con el nombre del bucket. La cuenta de servicio de Firebase Admin necesita permisos para leer y escribir objetos en ese bucket. Los datos del perfil se guardan en el documento privado del usuario en Firestore; la foto se guarda como `profile-photos/<id-del-usuario>` y no se publica una URL abierta. Sin bucket configurado se pueden editar y guardar los datos del perfil, pero la aplicación indicará que la carga de fotos no está disponible.

## Funciones

- Buscar y filtrar viviendas disponibles.
- Crear cuenta como ciudadano o inmobiliaria e iniciar/cerrar sesión.
- Editar el perfil personal de cualquiera de los dos tipos de cuenta, incluyendo nombre público, teléfono, zona, preferencia y descripción.
- Subir una foto de perfil JPG, PNG o WebP de hasta 2 MB; la imagen se guarda en Firebase Storage y se sirve solo al usuario autenticado.
- Publicar y editar anuncios desde el panel inmobiliario.
- Enviar consultas a una inmobiliaria y marcarlas como atendidas.
- Consultar el catálogo con el chatbot y abrir las viviendas recomendadas.
- Instalar la PWA y consultar el último catálogo guardado sin conexión. Las cuentas, consultas y chatbot requieren internet.

Los anuncios precargados y sus fotografías son ilustrativos. El chatbot utiliza coincidencia local por zona, operación, tipo, presupuesto y habitaciones; si necesita respuestas generativas, puede conectarse a un proveedor posteriormente sin exponer claves al navegador.

## Publicar con Docker y HTTPS

1. Instala Docker con Compose y configura un dominio que apunte al servidor.
2. Copia `.env.example` a `.env`. Configura `DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_STORAGE_BUCKET` y un `SESSION_SECRET` aleatorio. Mantén `.env` fuera del control de versiones.
3. Inicia la aplicación con `docker compose up -d --build` y revisa `docker compose ps` o `docker compose logs app web`.
4. Caddy obtiene y renueva el certificado HTTPS automáticamente.

## Pruebas

Ejecuta `npm test`. Las pruebas ejercitan la página, el catálogo, el estado PayPal Sandbox contra un servidor falso local, el registro y las sesiones, los perfiles y las fotos en memoria, los anuncios y consultas, y el chatbot. No contactan PayPal real ni Firebase; el modo normal usa Firestore y, si se configura, Firebase Storage.
