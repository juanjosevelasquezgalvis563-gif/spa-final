# JC Alta Peluquería — guía del sistema

Este documento describe cómo está organizado el proyecto y qué recorrido sigue la información desde la página web hasta la base de datos.


## 1. Arquitectura

El repositorio tiene dos aplicaciones:

| Parte | Ubicación | Responsabilidad |
| --- | --- | --- |
| Frontend | `frontend/` | Sitio público, inicio de sesión y paneles de cliente, empleado y administrador. Está hecho con React y Vite. |
| Backend | `backend/` | API HTTP, validaciones, sesiones, pagos, correos y acceso a MySQL mediante Sequelize. Está hecho con Express. |
| Base de datos | MySQL | Guarda usuarios, citas, servicios, pagos, puntos, reseñas, compras, productos y reportes. |

```mermaid
flowchart LR
    Navegador[React en Vercel] -->|/inser y /uploads| Proxy[Rewrites de Vercel]
    Proxy --> API[Express en Render]
    API --> DB[(MySQL / Aiven)]
    API --> Wompi[Wompi]
    API --> Gmail[Gmail API]
    API --> Twilio[Twilio opcional]
```

En producción el frontend usa rutas relativas. `frontend/vercel.json` envía `/inser/*` y `/uploads/products/*` al backend de Render. Así la sesión puede viajar en cookies entre páginas del mismo sitio.

## 2. Recorrido dentro del frontend

Las rutas principales están definidas en `src/App.jsx`:

| Ruta | Vista | Acceso |
| --- | --- | --- |
| `/` | Página pública con información del spa, profesionales y servicios. | Público |
| `/registro` | Creación de cuenta de cliente. | Público |
| `/login` | Inicio de sesión con correo y contraseña o Google. | Público |
| `/forgot-password` y `/reset-password/:token` | Solicitud y cambio de contraseña. | Público con token para el cambio |
| `/cliente` | Resumen, citas, fidelización y reseñas del cliente. | Cliente; el administrador puede abrir un perfil de cliente |
| `/cita` | Agendamiento de servicios. | Cliente |
| `/citas` y `/reprogramar/:id` | Historial y solicitud de cambio de cita. | Cliente |
| `/cliente/productos` | Catálogo de productos disponibles. | Cliente |
| `/empleado` y `/citasEmpleado` | Resumen, reseñas, citas y acciones del profesional. | Empleado o administrador con perfil de empleado |
| `/admin` | Panel administrativo por secciones, perfiles, compras, pagos e informes. | Administrador |
| `/admin/productos` y `/actualizarProducto/:id` | Inventario y edición de productos. | Administrador |
| `/perfil`, `/actualizar-datos` y `/actualizar-datos-empleado` | Actualización de datos personales según el rol. | Sesión activa |

`SessionProvider` consulta `/inser/me`, conserva el usuario activo en el contexto y sincroniza la sesión entre pestañas. `RutaProtegida` comprueba el rol antes de mostrar las rutas privadas. La sesión usa una cookie `httpOnly`; el token no se guarda en `localStorage`.

## 3. Registro, acceso y datos personales

1. En el registro se validan los datos de la cuenta, la contraseña y el desafío de Cloudflare Turnstile.
2. La API crea usuarios nuevos con rol `cliente`; los empleados y administradores los crea o gestiona un administrador.
3. El inicio de sesión verifica la contraseña con bcrypt y establece una cookie firmada con JWT. Google OAuth también permite iniciar sesión y, si el correo aún no existe, crea una cuenta de cliente.
4. El backend expone `/inser/me` para validar la sesión. Cerrar sesión elimina las cookies de autenticación y del perfil administrativo activo.
5. Para actualizar datos personales se solicita un código por correo o SMS, según la configuración. El código tiene expiración y límite de intentos.
6. La recuperación de contraseña envía un enlace con token temporal al correo y la API valida el token al guardar la nueva contraseña.

La sesión expira por inactividad. El frontend registra actividad y consulta el backend periódicamente mientras el usuario permanece activo.

## 4. Agendamiento de citas y pagos de reserva

El flujo está en `components/Cita.jsx` y `PagoReservaController.js`:

1. El cliente carga los servicios y, al seleccionar uno, consulta qué profesionales pueden realizarlo.
2. La API valida servicio, profesional, fecha y hora. El spa atiende de **8:00 a. m. a 6:00 p. m.**, hora de Bogotá; no permite horas anteriores o posteriores ni fechas pasadas. Para el día actual solo permite horas futuras.
3. Se comprueba que el profesional no tenga una cita en curso ni otra cita ocupando el mismo horario. La validación también se hace en el servidor.
4. Si el servicio no tiene un precio fijo, se crea una cita `pendiente` sin cobrar en línea; el precio se acuerda en el spa y se registra después.
5. Si el servicio tiene precio, el cliente puede pagar la reserva (20 % del valor con descuento) o el total. En producción la reserva utiliza Wompi; la cita se crea cuando el webhook confirma el pago.
6. La reserva aprobada genera la cita pendiente y registra el pago online. El cliente vuelve a `/cita` y consulta el estado de la reserva hasta que la API reporte el resultado.

### Profesionales y servicios

La selección se filtra en el backend por especialidad. Melany Arango y Juliana Correa atienden servicios de uñas; Stiven/Steven Piedrahita y Evelyn Niño atienden servicios de estilista; Luz Mariela y Mariangel están marcadas para ambos grupos. Los profesionales retirados no se ofrecen. La clasificación se basa en el nombre del servicio y las reglas de `backend/src/utils/servicios.js`.

### Descuentos por puntos al reservar

El sistema ofrece estos niveles, si el saldo alcanza el mínimo:

| Descuento | Puntos requeridos | Tope del descuento |
| --- | ---: | ---: |
| 5 % | 300 | $6.000 COP |
| 10 % | 600 | $12.000 COP |
| 15 % | 900 | $18.000 COP |

El descuento se calcula sobre el precio del servicio y no supera el tope del nivel. Los puntos comprometidos en reservas online pendientes se restan temporalmente del saldo disponible para evitar usarlos dos veces.

## 5. Estados y gestión de citas

Los estados que maneja el modelo son:

```text
pendiente → confirmada → en_curso → finalizada
     └───────────────→ cancelada
```

- El empleado confirma citas pendientes. El estado se guarda primero y el envío del correo de confirmación se procesa aparte; la cita conserva el resultado aunque el correo falle. El campo `correo_confirmacion_estado` permite conocer o reintentar el envío.
- Al comenzar una cita se guarda `inicio_atencion`; al finalizar se guarda `fin_atencion` y se calcula la duración.
- Para un servicio sin precio fijo, el empleado ingresa el precio acordado antes de finalizarlo.
- El cliente puede cancelar o solicitar reprogramación mientras la cita no esté finalizada ni cancelada. El empleado puede aceptar la nueva hora o enviar una recomendación escrita. Si el cliente acepta una propuesta horaria, la cita pasa a pendiente para una confirmación final del empleado.
- Al agendar o aceptar un cambio se vuelve a validar que no haya cruce con otra cita del profesional ni una cita en curso.

## 6. Pagos de citas

Hay dos registros relacionados, pero con propósitos distintos:

- `pagos_reserva`: reserva online, referencia de Wompi, estado del pago, monto, crédito usado y datos de la cita reservada.
- `pagos`: resumen financiero final de la cita, con `total_pago`, `monto_online`, `monto_local`, `medio_pago`, fecha y estado.

Cuando una cita queda finalizada, el administrador o el profesional correspondiente puede registrar lo recibido. El sistema valida el total, lo pagado online, el monto local recibido y el saldo pendiente. Si se recibieron montos por ambos canales, `medio_pago` se registra como mixto; `monto_online` y `monto_local` conservan cada valor por separado. En servicios sin precio fijo, el precio se define durante el cierre/registro del pago.

Los pagos simulados solo se permiten cuando `PAGOS_SIMULADOS=true` y `NODE_ENV` no es `production`. El reporte identifica pagos de prueba a partir de esa configuración o de una llave pública de prueba de Wompi.

## 7. Fidelización, puntos y reseñas

- Al finalizar un servicio se acreditan puntos de acuerdo con el precio original: `floor(precio_original / 3.000)`.
- Una reseña válida de una cita finalizada otorga 5 puntos. La reseña se asocia a su cliente y cita; la API del panel de empleado filtra las reseñas por el profesional asignado.
- El historial de movimientos usa `acumulacion`, `canje` y `ajuste`. El saldo suma acumulaciones y ajustes, y resta canjes.
- La pantalla de reseñas del cliente solo ofrece citas finalizadas que todavía no tengan reseña. Al publicar una reseña, esa cita deja de estar disponible para calificar.
- Los puntos se usan al reservar, según los niveles indicados en la sección de agendamiento.

## 8. Catálogo e inventario

El cliente puede consultar el catálogo de productos disponibles; el catálogo no realiza compras desde la web. El administrador crea, actualiza, retira o elimina productos, y registra compras de inventario. Cada compra queda en el historial y aumenta el stock del producto.

Las imágenes cargadas se sirven desde `/uploads/products`. En contenedores, configura `PRODUCT_IMAGES_DIR` en una ruta persistente (por ejemplo, el volumen de Render) para que no desaparezcan al reiniciar el servicio. Las compras de inventario se guardan en `compras`; son egresos usados por los reportes.

## 9. Reportes mensuales

Las rutas de reportes están protegidas para administrador. El panel permite consultar el mes actual, generar/consultar informes de meses cerrados, abrir cada reporte histórico por su propio ID, descargar el PDF y enviarlo por correo.

- El mes actual se calcula con los datos disponibles en vivo. Los meses cerrados se guardan como registros independientes en `reportes_mensuales`; pedir otro reporte no reinicia ni mezcla los datos anteriores.
- El resumen considera pagos registrados como pagados y reservas aprobadas, evitando volver a contar una reserva vinculada a un pago de cita. También calcula compras de inventario, diferencia ingresos menos compras, cantidad de citas por estado, citas finalizadas, clientes frecuentes, servicios y profesionales solicitados.
- Las cifras dependen de las fechas y montos registrados en la base. El reporte no reemplaza contabilidad externa ni incluye operaciones que no se hayan registrado en el sistema.
- Si `REPORTES_MENSUALES_ACTIVO=true`, el backend revisa el periodo anterior durante la primera semana del mes y programa intentos diarios a las 8:00 a. m. en `REPORTES_TIMEZONE`. `enviado_en` evita repetir un correo ya enviado. Si está desactivado, el administrador puede pedir el envío manualmente.

Rutas principales: `/inser/administrador/reportes/mensual`, `/historial`, `/historial/:id`, `/mensual/generar`, `/mensual/enviar` y `/historial/:id/enviar`.

## 10. Correos y recordatorios

El envío de correos usa Gmail API mediante OAuth y una cuenta emisora configurada en el backend. Se usa para confirmaciones, cambios de cita, recuperación de contraseña, códigos de actualización y reportes. El destinatario puede ser el cliente, el profesional o el administrador según el evento. La integración SMS de Twilio es opcional para códigos de verificación.

El backend inicia el proceso de recordatorios de citas al arrancar. Los mensajes se envían solo si están configuradas las credenciales del servicio correspondiente.

## 11. API por áreas

Todas las rutas descritas usan el prefijo `/inser`, salvo `/health`, `/`, `/uploads/products/*` y el webhook de Wompi.

| Área | Rutas representativas |
| --- | --- |
| Cuenta y sesión | `POST /registrar`, `POST /login`, `POST /auth/google`, `GET /me`, `POST /logout`, `POST /forgot-password`, `POST /reset-password` |
| Perfil | `GET /actualizar-datos`, `POST /actualizar-datos/codigo`, `PUT /registrarr` |
| Cliente | `GET /cliente/servicios`, `/cliente/empleados`, `/cliente/productos`; `POST /cliente`; `GET /cliente`, `/cliente/citasPendientes`, `/cliente/citasComfirmadas`, `/cliente/citasFinalizadas`, `/cliente/fidelizacion`, `/cliente/resenas`; `PUT /cliente/cancelar/:id`, `/cliente/actualizar/:id` |
| Reprogramación | `GET /cliente/reprogramaciones`, `PUT /cliente/reprogramaciones/:id/aceptar`; `GET /empleado/reprogramaciones`, `PUT /empleado/reprogramaciones/:id/aceptar` y `/:id/proponer` |
| Empleado | `GET /empleado`, `/empleado/citasHoy`, `/empleado/citasPendientesEmpleado`, `/empleado/citasFinalizadasEmpleado`, `/empleado/resenas`; `PUT /empleado/comfirmar/:id`, `/comenzar/:id`, `/finalizar/:id`, `/cancelar/:id`; `POST /empleado/registrarPago` |
| Administrador | `/administrador` para perfiles, usuarios, productos, compras e historial de pagos; `/administrador/reportes/*` para informes |
| Integraciones | `POST /wompi/webhook`; `GET /health` para revisar que la API está activa |

Las rutas privadas usan middleware de autenticación y autorización. El administrador puede activar un perfil de empleado cuando la cuenta tiene la capacidad de empleado habilitada (`es_empleado`).

## 12. Datos principales

Los modelos de Sequelize están en `backend/src/models/`:

| Modelo/tabla | Uso |
| --- | --- |
| `usuarios` | Clientes, profesionales y administradores. |
| `servicios` | Catálogo de servicios y precios configurados. |
| `citas` | Reserva, estado, precio, descuento e inicio/fin de atención. |
| `pagos_reserva` | Reservas y confirmaciones online de Wompi. |
| `pagos` | Resumen de pagos online/local de citas. |
| `movimientos_puntos` | Acumulación, canjes y ajustes de fidelización. |
| `resenas` | Calificaciones y comentarios vinculados a cliente y cita. |
| `productos`, `compras` | Catálogo e inventario/egresos por compra. |
| `reprogramaciones` | Solicitudes, decisiones y mensajes de cambio de cita. |
| `reportes_mensuales` | Capturas mensuales independientes con fecha de generación y envío. |
| `recordatorios_citas`, `password_resets` | Recordatorios y recuperación de cuenta. |

Las asociaciones principales de Sequelize están en `backend/src/models/associations.js`. Las migraciones SQL están en `backend/database/migrations/`; como la aplicación no las ejecuta automáticamente, deben aplicarse en MySQL/Aiven antes de desplegar el código que las necesita:

- `20261116_wompi_reservas.sql`
- `20261125_cita_estado_correo_confirmacion.sql`
- `20261125_solicitudes_reprogramacion.sql`
- `20261125_pagos_medio_mixto.sql` y `20261125_normalizar_pagos_mixtos.sql`
- `20261126_productos_activos.sql`
- `20261127_admin_empleada.sql`
- `20261130_resenas_unicas_por_cita.sql`
- `20261130_movimientos_puntos_permitir_movimientos_por_cita.sql`

Confirma que seleccionaste la misma base indicada en `DB_NAME` antes de ejecutar una migración. Las migraciones no sustituyen una copia de seguridad.

## 13. Configuración y ejecución

### Desarrollo local

```bash
# Frontend
cd frontend
npm install
npm run dev

# En otra terminal, backend
cd backend
npm install
node index.js
```

El backend escucha `PORT` (3000 por defecto). Si el frontend local debe llamar al backend local, configura `VITE_API_URL=http://localhost:3000` en `frontend/.env`. En producción, Vite utiliza rutas relativas y los rewrites de Vercel.

### Variables de entorno

Configura los valores en el `.env` local o en el panel del proveedor de despliegue. **No incluyas secretos ni el contenido de `.env` en Git.**

| Variable | Uso |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión a MySQL. |
| `JWT_SECRET`, `NODE_ENV`, `PORT`, `FRONTEND_URL` | Sesión, entorno, puerto y URL pública del sitio. |
| `GOOGLE_CLIENT_ID` o `GOOGLE_CLIENTE_ID` | Audiencia usada por el backend para validar el inicio de sesión con Google. |
| `WOMPI_PUBLIC_KEY`, `WOMPI_INTEGRITY_SECRET`, `WOMPI_EVENTS_SECRET` | Checkout, firma y validación del webhook Wompi. |
| `PAGOS_SIMULADOS` | Pruebas locales de pagos; no se aceptan en producción. |
| `EMAIL_USER`, `GMAIL_OAUTH_CLIENT_ID`, `GMAIL_OAUTH_CLIENT_SECRET`, `GMAIL_OAUTH_REFRESH_TOKEN` | Cuenta y OAuth para Gmail API. |
| `TURNSTILE_SECRET_KEY`, `VITE_TURNSTILE_SITE_KEY` | Validación Turnstile en backend y clave pública en frontend. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` o `TWILIO_MESSAGING_SERVICE_SID` | Envío SMS opcional. |
| `REPORTES_MENSUALES_ACTIVO`, `REPORTES_TIMEZONE`, `REPORTES_UTC_OFFSET_HORAS`, `REPORTES_EMAIL_TO` | Envío programado, zona horaria, cálculo de periodos y destinatarios de informes. |
| `PRODUCT_IMAGES_DIR` | Directorio persistente para imágenes cargadas de productos. |
| `VITE_API_URL` | URL de API para el modo de desarrollo del frontend; la compilación de producción usa rutas relativas. |

### Despliegue actual

- **Vercel:** configura `frontend/` como directorio raíz, `npm run build` como comando de compilación y `dist` como salida. `frontend/vercel.json` contiene los rewrites para la API y las imágenes.
- **Render:** ejecuta `backend/` con Node 22 (`node index.js`) o su `Dockerfile`. Configura las variables del backend en el panel de Render, incluida la conexión MySQL, `JWT_SECRET`, `FRONTEND_URL` y las integraciones habilitadas.
- **Imágenes:** usa almacenamiento persistente para `/uploads/products`; el sistema permite definir su ruta con `PRODUCT_IMAGES_DIR`.
- **Cookies:** las cookies de autenticación son `httpOnly`, `Secure` y `SameSite=None` fuera del entorno `development`, requisito de la sesión en producción HTTPS.
- **Docker Compose:** `docker-compose.yml` levanta frontend en el puerto 5173 y backend en el 3000 y declara un volumen para imágenes. La API necesita las variables de entorno de backend.

Comandos del frontend: `npm run dev`, `npm run build`, `npm run preview` y `npm run lint`. El proyecto backend no tiene un script de pruebas automatizadas configurado en `package.json`.
