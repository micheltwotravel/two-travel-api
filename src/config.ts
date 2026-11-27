import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'staging', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('0.0.0.0'),
  // Postgres en producción. Sin esto se usa PGlite (Postgres embebido) para desarrollo/pruebas.
  DATABASE_URL: z.string().optional(),
  PGLITE_DIR: z.string().optional(),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3001'),
  ADMIN_API_KEY: z.string().min(16).optional(),
  PUBLIC_SITE_URL: z.string().default('https://two.travel'),
  // Precios
  COP_PER_USD: z.coerce.number().min(500).max(20000).default(3700), // tasa para convertir los precios del catálogo (COP) a USD; definirla con finanzas
  CATALOG_IMPORT: z.enum(['true', 'false']).default('false'), // importa data/catalog.json al arrancar (staging)
  SERVICE_FEE_PERCENT: z.coerce.number().min(0).max(50).default(10),
  DEMO_SEED: z.enum(['true', 'false']).default('false'), // carga datos de ejemplo al arrancar (staging/demo)
  // Reservas
  HOLD_MINUTES: z.coerce.number().default(30),
  // Stripe (sin STRIPE_SECRET_KEY se usa el proveedor simulado)
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  MOCK_PAYMENT_WEBHOOK_SECRET: z.string().default('mock-webhook-secret'),
  // HubSpot (CRM). Sin token, los leads se guardan y quedan pendientes de sincronizar.
  HUBSPOT_ACCESS_TOKEN: z.string().optional(), // token de una "Private App" con scopes crm.objects.contacts.write y crm.objects.deals.write
  HUBSPOT_PIPELINE_ID: z.string().default('default'),
  HUBSPOT_DEAL_STAGE_ID: z.string().default('appointmentscheduled'), // etapa inicial; cambiar por el ID real de la etapa
  // Notificaciones salientes (opcional): URL que recibe eventos del outbox
  OUTBOX_WEBHOOK_URL: z.string().optional(),
  // Envío directo (opcional). Si están, tienen prioridad sobre el webhook para ese canal.
  RESEND_API_KEY: z.string().optional(), // email vía Resend (el dominio de EMAIL_FROM debe estar verificado en Resend)
  EMAIL_FROM: z.string().default('Two Travel <reservations@two.travel>'),
  WHATSAPP_TOKEN: z.string().optional(), // WhatsApp Cloud API (Meta)
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
});

export type Config = z.infer<typeof schema>;
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => {
  const cfg = schema.parse(env);
  if (cfg.NODE_ENV === 'production') {
    if (!cfg.DATABASE_URL) throw new Error('DATABASE_URL es obligatorio en producción');
    if (!cfg.ADMIN_API_KEY) throw new Error('ADMIN_API_KEY es obligatorio en producción');
    if (!cfg.STRIPE_SECRET_KEY || !cfg.STRIPE_WEBHOOK_SECRET) throw new Error('STRIPE_SECRET_KEY y STRIPE_WEBHOOK_SECRET son obligatorios en producción');
  }
  return cfg;
};
