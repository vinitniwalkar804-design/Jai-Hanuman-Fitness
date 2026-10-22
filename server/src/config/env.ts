import 'dotenv/config';
import { z } from 'zod';

/**
 * Environment validation for the values the server needs in this scaffold phase.
 *
 * Planned integrations (MongoDB, Brevo, Razorpay, Cloudinary, JWT, Socket.IO) add more
 * required variables in later phases. See docs/10-environment.md for the full reference.
 * Provider credentials are intentionally NOT required to run the scaffold or its tests.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  APP_NAME: z.string().min(1).default('Jai Hanuman Fitness API'),
  APP_VERSION: z.string().min(1).default('0.1.0'),
  CORS_ORIGINS: z.string().min(1).default('http://localhost:5173,http://localhost:5174'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = parsed.data;

export const allowedOrigins = env.CORS_ORIGINS.split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);
