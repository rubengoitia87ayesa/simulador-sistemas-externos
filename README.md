# Simulador de sistemas externos

El **ERP de Ziklo** y los **sistemas de Txartela** (venta web, pulseras cashless, pasarela de pago y tornos), simulados para practicar integraciones con Salesforce en el programa de formación de Ayesa Digital.

- **Una API** que Salesforce puede llamar con una Named Credential: stock, pedidos, entradas, pulseras, pagos…
- **Un panel web** desde el que cambiar datos y lanzar integraciones hacia Salesforce con un botón.
- **Un registro** de todas las llamadas, en los dos sentidos: qué llegó, qué se respondió, cuánto tardó y si falló.
- **Escenarios de fallo** (500, 503, 429, timeouts, JSON roto…) para probar reintentos y tests.
- **Rutas simuladas** para probar un contrato de integración sin el otro sistema.

Todo funciona gratis en Cloudflare (Workers + D1): no se duerme, no caduca y guarda los datos.

> **Todos los datos son ficticios.** No uses datos reales de clientes ni credenciales de orgs reales.

## Desplegar tu copia

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/rubengoitia87ayesa/simulador-sistemas-externos)

1. Necesitas una cuenta de **GitHub** y otra de **Cloudflare** (las dos gratuitas). Usa el mismo email en las dos.
2. Pulsa el botón. Cloudflare te pide entrar y conectar tu GitHub.
3. En la pantalla de configuración deja los nombres que vienen y, si te lo pide, escribe una **contraseña para el panel** (`CLAVE_PANEL`, mínimo 8 caracteres).
4. Pulsa **Create and deploy**. En uno o dos minutos tendrás tu copia en `https://simulador-sistemas-externos.<tu-subdominio>.workers.dev`.
5. Abre esa dirección. La primera vez el simulador crea sus tablas y carga los datos ficticios (tarda unos segundos). Si no pusiste `CLAVE_PANEL`, el panel te pedirá crear la contraseña: hazlo nada más desplegar.

Cloudflare crea en tu GitHub un repositorio con este código y una base de datos D1. Cada vez que hagas un cambio en tu repositorio, se vuelve a desplegar solo.

**Otra forma:** si ya tienes el código en un repositorio tuyo, en Cloudflare ve a **Workers & Pages › Create › Import a repository**, elige el repositorio y deja el comando de despliegue que viene (`npx wrangler deploy`). Wrangler crea la base de datos D1 en el primer despliegue y el simulador prepara sus tablas solo.

La guía paso a paso, con capturas (cuentas, despliegue, uso del panel y configuración de Salesforce), está en el material del curso: `Simulador_01_Guia_de_despliegue_y_uso.docx`.

## Qué simula

| Proyecto | Sistema | Base de la API |
|---|---|---|
| Ziklo (Ola 1) | ERP: stock de modelos y recambios, pedidos, bicicletas y telemetría de baterías | `/api/ziklo` |
| Marea Fest (Ola 2) | Txartela: festivales, venta web, entradas, pulseras, recargas, pasarela de pago y tornos | `/api/txartela` |
| Marea Fest (Ola 2) | La otra org, según el contrato de integración v0 (rutas simuladas y configurables) | `/simulado` |

La documentación interactiva (Swagger) está en `/docs.html`, y las especificaciones OpenAPI 3.0 en `/openapi/ziklo.json` y `/openapi/txartela.json`. Esas especificaciones también se pueden importar en Salesforce con **External Services**.

### API del ERP de Ziklo

Nombres en inglés, como el resto del código de Ziklo.

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/stock/{code}` | Stock de un modelo (`MENDI-TR`) o recambio (`BT-720`): `available`, `reserved`, `leadTimeDays`, `nextDeliveryDate`… |
| GET | `/stock?codes=A,B&type=model` | Stock de varios códigos |
| GET | `/parts?model=MENDI-TR` | Recambios compatibles con un modelo |
| POST | `/orders` | Crea un pedido (INT-02): reserva stock y devuelve `orderNumber` y `deliveryDate`. Admite `Idempotency-Key` |
| GET | `/orders/{orderNumber}` | Consulta un pedido |
| POST | `/orders/{orderNumber}/cancel` | Cancela un pedido que no se ha enviado |
| GET | `/bikes/{frameNumber}` | Bicicleta por número de cuadro, con la salud de su batería |
| POST | `/bikes/{frameNumber}/sale` | Comunica al ERP la venta de una bici (INT-06): `saleDate` y `ownerType` (`Ciclista` o `Empresa`) |

Errores: `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 INSUFFICIENT_STOCK`, `422 UNKNOWN_CODE`, `401 UNAUTHORIZED`.

### API de los sistemas de Txartela

En español y con las convenciones del contrato de Marea Fest: `version`, `idMensaje` (un mensaje repetido responde `409 DUPLICADO`) y errores `CAMPO_OBLIGATORIO`, `NO_ENCONTRADO`, `DUPLICADO` y `ERROR_INTERNO`.

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/festivales` y `/festivales/{codigoFestival}` | Festivales, con tipos de entrada, cupos y vendidas |
| PUT | `/festivales/{codigoFestival}` | Actualiza el evento, sus tipos de entrada y cupos |
| GET | `/entradas?email=…` o `?idPulsera=…` | Entradas de un comprador o de una pulsera |
| GET | `/entradas/{codigoEntrada}` | Una entrada (el comprador solo viaja si comparte sus datos) |
| POST | `/entradas` | Emite una entrada (por ejemplo, del cupo de la promotora) |
| PUT | `/entradas/{codigoEntrada}/titular` | Cambio de titular |
| POST | `/entradas/{codigoEntrada}/anular` y `/reembolso` | Anula o reembolsa (bloquea la pulsera) |
| GET | `/pulseras/{idPulsera}` | Estado, saldo y últimas recargas |
| POST | `/pulseras/{idPulsera}/bloquear`, `/desbloquear`, `/recargas`, `/devolucion` | Gestión de la pulsera y su saldo |
| POST | `/pagos` | Pasarela de pago: autoriza o deniega (tarjeta terminada en `0002` o `9995`: denegada) |
| GET / POST | `/pagos/{referencia}` y `/pagos/{referencia}/devolucion` | Consulta y devolución |

## Del simulador a Salesforce

Los cambios del panel generan **mensajes** que salen hacia Salesforce según su **flujo**. Cada flujo se puede adaptar en el panel (objeto, campos, mecanismo y plantilla JSON con `{{variables}}`) y enviar solo o esperar en la bandeja a que alguien pulse «Enviar».

| Flujo | Proyecto | Por defecto |
|---|---|---|
| Batería en riesgo (INT-03) | Ziklo | Platform Event `Battery_Critical__e` (`Frame_Number__c`, `Battery_Health__c`), automático |
| Seguimiento del pedido (INT-05) | Ziklo | Servicio Apex REST propio: `PATCH /services/apexrest/erp/orders/{orderNumber}` con `messageId`, `status` y `deliveryDate`, automático |
| Stock del modelo (INT-01) | Ziklo | Upsert de `Bike_Model__c` por `Model_Code__c`, manual |
| Estado de la bicicleta | Ziklo | Upsert de `Bike__c` por `Frame_Number__c`, manual |
| Accesos al recinto (INT-03) | Txartela | Platform Event `Acceso__e` en lotes de 200, automático |
| Ventas de la web | Txartela | Apex REST `POST /services/apexrest/ventas`, automático |
| Recargas de pulsera | Txartela | Apex REST `POST /services/apexrest/recargas`, automático |

Los mensajes que van al mismo objeto se agrupan en una sola llamada `composite/sobjects` (hasta 200). Cada mensaje conserva su `idMensaje` aunque se reintente.

Los servicios Apex REST (ventas, recargas y seguimiento del pedido) no existen en una org nueva: los programáis vosotros con `@RestResource`. Hasta entonces, esos mensajes quedan con error `NOT_FOUND` en la bandeja, y se reintentan cuando el servicio exista.

## Conectar con Salesforce

La guía (`Simulador_01_Guia_de_despliegue_y_uso.docx`, apartados 7 y 8) lo explica paso a paso. En resumen:

### De Salesforce al simulador (callouts)

1. En el panel, **API y seguridad**: copia la clave de API y la URL base (`…/api/ziklo` o `…/api/txartela`).
2. En Salesforce, **Named Credentials › External Credentials › New**: protocolo *Custom*, un principal *Named Principal* con el parámetro `ApiKey` y un *Custom Header* `x-api-key` con el valor `{!$Credential.Ziklo_ERP_Auth.ApiKey}`.
3. **Named Credentials › New**: la URL base del panel y la External Credential anterior, sin *Generate Authorization Header*.
4. Un **permission set** con acceso al principal (*External Credential Principal Access*), asignado a los usuarios que hacen el callout.
5. Prueba en *Execute Anonymous*:

```apex
HttpRequest req = new HttpRequest();
req.setEndpoint('callout:Ziklo_ERP/stock/MENDI-TR');
req.setMethod('GET');
HttpResponse res = new Http().send(req);
System.debug(res.getStatusCode() + ' ' + res.getBody());   // 200 y "available": 42
```

La llamada aparece en el panel, en **Registro › Recibidas**. Si da 401, el registro dice por qué.

### Del simulador a Salesforce (OAuth 2.0 client credentials)

1. En Salesforce, **Setup › External Client App Manager › New External Client App**: *Distribution State* Local, *Enable OAuth*, *Callback URL* `https://login.salesforce.com/services/oauth2/success`, scope *Manage user data via APIs (api)* y *Enable Client Credentials Flow*.
2. Pestaña **Policies › OAuth Policies**: marca *Enable Client Credentials Flow* y elige el usuario **Run As** (sus permisos son los que tendrá el simulador).
3. Pestaña **Settings › OAuth Settings › Consumer Key and Secret**: copia las dos claves (te piden un código que llega por email).
4. Copia la URL de **My Domain** (Setup › My Domain), por ejemplo `https://tu-org-dev-ed.develop.my.salesforce.com`. No vale `login.salesforce.com`.
5. En el panel, **Configuración › Conexión con Salesforce**: URL de My Domain, Consumer Key, Consumer Secret y versión de la API. Pulsa **Guardar y probar la conexión**: debe decir con qué usuario te has conectado y cuántas llamadas a la API te quedan hoy.
6. Prueba un flujo: en **Bicicletas y telemetría**, envía una lectura del 65 % y mira **Envíos a Salesforce** y **Registro › A Salesforce**.

| Error al probar | Causa probable |
|---|---|
| `request not supported on this domain` | Has puesto `login.salesforce.com` en lugar de la URL de My Domain |
| `invalid_client` | Consumer Key o Secret mal copiadas, o la app recién creada aún no está activa (espera unos minutos) |
| `no client credentials user enabled` | Falta el usuario *Run As* en las políticas de la app |
| `NOT_FOUND` o `INVALID_FIELD` al enviar | El objeto, el campo o el servicio Apex REST no existe en la org, o el usuario *Run As* no tiene permiso |

## Límites del plan gratuito

Cloudflare Workers Free admite 100.000 peticiones al día y D1 Free, 100.000 filas escritas y 5 millones leídas al día. Para un equipo en formación es de sobra. Aun así:

- El panel solo se refresca solo mientras la pestaña está visible y hay actividad.
- El registro guarda las últimas 3.000 llamadas.
- Los accesos del simulacro viajan en mensajes de 200.

Si un día se agota la cuota, las consultas a la base de datos fallan hasta las 00:00 UTC.

## Actualizar a una versión nueva

Tu copia es un repositorio independiente. Para traer los cambios de este repositorio:

```bash
git clone https://github.com/<tu-usuario>/<tu-repositorio>.git
cd <tu-repositorio>
git remote add original https://github.com/rubengoitia87ayesa/simulador-sistemas-externos.git
git pull original main
git push
```

Al hacer `push`, Cloudflare vuelve a desplegar. Si la versión nueva trae cambios en la base de datos, el simulador los aplica solo al arrancar, sin borrar tus datos.

## Desarrollo local

```bash
npm install
cp .dev.vars.example .dev.vars   # y pon tu contraseña
npm run dev                      # http://localhost:8787 (la base de datos local se prepara sola)
```

## Estructura

```
src/index.js         Enrutado, autenticación, escenarios de fallo, OAuth y registro de la API
src/api_ziklo.js     API del ERP de Ziklo
src/api_txartela.js  API de los sistemas de Txartela
src/flujos.js        Flujos, bandeja de mensajes y envío a Salesforce
src/salesforce.js    Token OAuth y llamadas a la REST API de Salesforce
src/admin.js         API del panel
src/rutas.js         Rutas simuladas (contrato)
src/openapi.js       Especificaciones OpenAPI
src/esquema.js       Crea las tablas y carga los datos la primera vez (y aplica migraciones nuevas)
src/migraciones.js   Generado desde migrations/ con «npm run migraciones»
public/              Panel web (HTML, CSS y JavaScript sin dependencias) y Swagger
migrations/          Esquema y datos ficticios de partida, en SQL
```

El simulador no necesita `wrangler d1 migrations apply`: las migraciones van dentro del Worker y se aplican solas. Si cambias algo en `migrations/`, ejecuta `npm run migraciones` antes de subirlo.
