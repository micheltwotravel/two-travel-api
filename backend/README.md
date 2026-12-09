# Two Travel API (backend del sitio 2.0)

Backend derivado del diseño de Figma "Two Travel Website 2.0" (home, listado de villas, página de villa,
experiencias/barcos, checkout de 6 pasos). TypeScript + Fastify + Postgres (Drizzle) + Stripe.

## Arrancar
```bash
npm install
npm run db:migrate && npm run db:seed   # sin DATABASE_URL usa PGlite (Postgres embebido, solo dev)
npm run dev                              # http://localhost:3000
npm test                                 # 25 pruebas de integración
```
Producción: `DATABASE_URL`, `ADMIN_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (ver `.env.example`).
Webhook de Stripe → `POST /v1/webhooks/payments` (eventos `payment_intent.succeeded` y `payment_intent.payment_failed`).

## Staging / playground (para probar sin código)
```bash
npm run dev            # con DEMO_SEED=true y NODE_ENV=staging carga datos de ejemplo
# o, con Postgres real:  docker compose up --build
```
Abre **http://localhost:3000/** para ver el **sitio de staging** (listado → villa → checkout de 6 pasos → trip page, con las pantallas del diseño de Figma conectadas a esta API) o **http://localhost:3000/playground** para el recorrido técnico: recorrido de 6 pasos (buscar villa → cotizar → reservar → pagar → ver reserva → cancelar) que muestra la respuesta de la API en cada paso. Los pagos son simulados.
Solo existe con `NODE_ENV != production` y pagos simulados; en producción devuelve 404. CI (`.github/workflows/ci.yml`) corre las pruebas y además migra+siembra un Postgres real.

## Qué cubre del diseño
| Pantalla | Endpoints |
|---|---|
| Listado "4 villas in Cartagena" (filtros, sort, "Showing 4 of N", disponibilidad por fechas) | `GET /v1/villas` |
| Página de villa (galería, amenities, políticas, mapa aprox., "More in Cartagena", panel de precio) | `GET /v1/villas/:slug?checkIn&checkOut&guests`, `GET /v1/villas/:slug/availability` |
| Experiencias / barcos (itinerario, incluye/no incluye, formatos Private/Shared) | `GET /v1/experiences`, `GET /v1/experiences/:slug`, `POST /v1/experiences/:slug/quote` |
| Checkout pasos 1–6 (viaje, add-ons, seguro, viajeros, pago, revisión) | `POST /v1/quotes` (precio en vivo), `POST /v1/bookings` (crea reserva + hold + PaymentIntent) |
| "BOOK NOW" de experiencia | `POST /v1/experience-bookings` (queda como solicitud) |
| Trip page / cancelación / "Already have a reservation? add it" | `GET /v1/bookings/:code?token=`, `POST /v1/bookings/:code/cancel?token=`, `POST /v1/bookings/:code/items?token=` |
| "Plan your trip", "Chat with Luna" → se guardan y se sincronizan a **HubSpot** (contacto + deal) | `POST /v1/leads` |
| Calendario de una villa (para Airbnb/VRBO/Google Calendar) | `GET /v1/villas/:slug/calendar.ics` |
| CMS por slug (guías, journal) | `GET /v1/pages` (listado), `GET /v1/pages/*` |
| Imágenes subidas | `POST /v1/admin/media` (base64 JSON, máx. 5 MB, png/jpeg/webp/avif), `GET /v1/media/:id` |
| Migración desde WordPress | `GET /v1/redirects`, `/v1/redirects/resolve`, `GET /v1/sitemap` |
| Admin (Bearer `ADMIN_API_KEY`) | `PUT /v1/admin/{villas,experiences,pages,destinations}/:slug`, `PUT /v1/admin/redirects`, `PUT /v1/admin/villas/:slug/rates`, `POST /v1/admin/villas/:slug/blocks`, `POST /v1/admin/villas/:slug/ical-sync`, `GET/PATCH /v1/admin/{bookings,leads}` |

## Decisiones de diseño
- **Villas propias vs. intermediadas:** `booking_mode = instant` (propias: hold de 30 min + pago Stripe + confirmación por webhook) o `request` (intermediadas: queda `requested`, sin cobro ni bloqueo; un concierge confirma).
- **Sin dobles reservas:** `pg_advisory_xact_lock` por villa + chequeo de solapamiento dentro de la transacción. Holds vencidos se liberan solos (`expireStaleBookings`, cada 60 s).
- **Precios:** tarifa base + tarifas por temporada (`villa_rates`) + limpieza + fee de servicio (`SERVICE_FEE_PERCENT`). Todo en centavos.
- **Cancelación:** tramos por villa (`30 d → 100 %`, `14 d → 50 %`) congelados en la reserva; reembolso automático por Stripe.
- **Privacidad:** la dirección exacta solo aparece en la reserva confirmada; la reserva se consulta con `code + token` (sin cuentas).
- **HubSpot sigue siendo el CRM:** cada lead (y cada reserva) se guarda aquí y un proceso cada 30 s crea/actualiza el contacto por email y un deal asociado vía API de HubSpot. Necesita `HUBSPOT_ACCESS_TOKEN` (Private App con permisos de contactos y deals), `HUBSPOT_PIPELINE_ID` y `HUBSPOT_DEAL_STAGE_ID`. Sin token, los leads quedan pendientes y se envían al configurarlo. No se probó contra HubSpot real (solo con respuestas simuladas).
- **Outbox:** emails/WhatsApp/avisos salen por la tabla `outbox` hacia `OUTBOX_WEBHOOK_URL` (n8n, Zapier o el worker de Luna). Cada entrega incluye `message` ya redactado (`subject` + `text`) para confirmación, solicitud recibida, cancelación y lead (`src/domain/messages.ts`, en inglés); el worker solo tiene que enviarlo.
- **Extras en una reserva existente:** `POST /v1/bookings/:code/items` agrega una experiencia/barco a una reserva confirmada o en solicitud. No cambia lo ya cobrado: queda `requested` y el equipo confirma y cobra aparte.
- **Envío directo:** con `RESEND_API_KEY` los emails salen por Resend; con `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`, los WhatsApp por la Cloud API de Meta (texto libre solo llega dentro de la ventana de 24 h; fuera de ella Meta exige plantillas aprobadas). Lo que no tenga envío directo sigue yendo a `OUTBOX_WEBHOOK_URL`. Sin ninguna de las dos cosas, los eventos quedan pendientes.
- **Imágenes:** se guardan en Postgres (`media.data`) y se sirven con caché larga en `/v1/media/:id`; en `photos` se puede usar esa ruta o una URL absoluta. Para mucho tráfico conviene moverlas a un bucket/CDN.
- **iCal:** cada villa publica su calendario en `/v1/villas/:slug/calendar.ics` (sin reexportar bloqueos importados, para evitar bucles). Para villas intermediadas se pueden cargar calendarios externos (`icalImportUrls` en el admin, solo https): se sincronizan cada 15 min y bloquean fechas (`reason = ical`). Sync manual: `POST /v1/admin/villas/:slug/ical-sync`.

## Supuestos y pendientes (importante)
1. **Precios del diseño son `$[X]`.** El seed usa valores de ejemplo (Casa Cuartel 1.500 USD/noche). `SERVICE_FEE_PERCENT=10` es un supuesto.
2. **Seguro (Allianz):** no hay contrato ni documentación de API, así que es un proveedor *simulado* (`src/providers/insurance.ts`, prima 7 %). La oferta, la aceptación de la divulgación y los datos de viajeros ya se guardan; falta implementar `AllianzProvider`.
3. **Stripe en vivo y Postgres real no se probaron aquí** (sin llaves ni servidor Postgres). Las pruebas usan PGlite (Postgres real embebido) y un proveedor de pagos simulado con firma HMAC. Probar con llaves de test de Stripe antes de salir.
4. **Experiencias** no tienen inventario/capacidad: "BOOK NOW" y los extras agregados después crean una solicitud sin cobro; un concierge confirma.
5. Falta: integración directa con un PMS (hoy solo iCal), plantillas aprobadas de WhatsApp para mensajes fuera de la ventana de 24 h, y Luna (solo recibe leads por `POST /v1/leads`). El envío directo de email/WhatsApp no se probó contra Resend ni Meta reales (solo con respuestas simuladas).
6. Esquema de URLs públicas en `src/lib/paths.ts` (`/villas/:slug`, `/experiences/:slug`): ajustar al del front.

## Catálogo real (precios COP)

- Fuente: hoja "Concierge Services – COL/MEX". `python3 scripts/catalog-from-csv.py <csv> data/catalog.json` la convierte a JSON (88 productos: restaurantes, bares, beach clubs, tours, transporte, servicios).
- Con `CATALOG_IMPORT=true` el servidor importa `data/catalog.json` al arrancar (idempotente por slug) y oculta los 3 productos de ejemplo. También: `POST /v1/admin/catalog/import`.
- Precio: se guarda en COP (`price_cop`, columna tier_1) y el USD se calcula con `COP_PER_USD` (supuesto 3700, por confirmar con finanzas). Sin precio = "Price on request" (cotización manual).
- La API pública expone horario, dress code, depósito, mapa y menú; **no** expone tier_2, códigos QuickBooks ni notas internas.
