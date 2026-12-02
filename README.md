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
| Estado del pedido (INT-02) | Ziklo | Actualiza el `Order` cuyo Id llegó en `salesforceId`, manual |
| Stock del modelo (INT-01) | Ziklo | Upsert de `Bike_Model__c` por `Model_Code__c`, manual |
| Estado de la bicicleta | Ziklo | Upsert de `Bike__c` por `Frame_Number__c`, manual |
| Accesos al recinto (INT-03) | Txartela | Platform Event `Acceso__e` en lotes de 200, automático |
| Ventas de la web | Txartela | Apex REST `POST /services/apexrest/ventas`, automático |
| Recargas de pulsera | Txartela | Apex REST `POST /services/apexrest/recargas`, automático |

Los mensajes que van al mismo objeto se agrupan en una sola llamada `composite/sobjects` (hasta 200). Cada mensaje conserva su `idMensaje` aunque se reintente.

Para conectarse a Salesforce, el simulador usa **OAuth 2.0 client credentials** con una **External Client App** de vuestra org y la URL de My Domain.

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
