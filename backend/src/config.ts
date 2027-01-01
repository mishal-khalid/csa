import 'dotenv/config';
import { z } from 'zod';

// The backend's settings, from the environment (.env locally, the project's settings on Vercel).
// It refuses to start if any are missing or malformed, rather than running half-protected.
const schema = z.object({
  DATABASE_URL: z.string().min(1),
  // the only site allowed to call the API, e.g. https://portal.agee.pro
  PORTAL_ORIGIN: z.url(),
  // signs the cookies the API hands out besides the session (e.g. the fingerprint account picker)
  COOKIE_SECRET: z.string().min(32),
  // encrypts the passwords User Management can show: 32 random bytes, base64
  PASSWORD_KEY: z.base64().refine((key) => Buffer.from(key, 'base64').length === 32, 'must be 32 bytes'),
  PORT: z.coerce.number().int().default(3300),
  // the Gazette's file storage: Supabase Storage, with the project's address and a secret key (the
  // "gazette" and "gazette-drafts" buckets, made by npm run gazette:storage). Without them, files
  // are kept on this computer instead (local development only).
  SUPABASE_URL: z.preprocess((v) => v || undefined, z.url().optional()),
  SUPABASE_SECRET_KEY: z.preprocess((v) => v || undefined, z.string().min(20).optional()),
  // where this API is reached, for links to files kept on this computer (local development)
  API_URL: z.preprocess((v) => v || undefined, z.url().optional()),
  // the Documents tab. The converter turns Word files into PDFs (../converter), and the font helper on
  // the Mac sends it fonts; each has a key of its own. Without them, everything but that works.
  CONVERTER_URL: z.preprocess((v) => v || undefined, z.url().optional()),
  CONVERTER_KEY: z.preprocess((v) => v || undefined, z.string().min(32).optional()),
  FONTS_KEY: z.preprocess((v) => v || undefined, z.string().min(32).optional()),
  // set by Vercel on its servers
  VERCEL: z.string().optional(),
});

const env = schema.parse(process.env);

export const config = {
  databaseUrl: env.DATABASE_URL,
  portalOrigin: env.PORTAL_ORIGIN.replace(/\/$/, ''),
  cookieSecret: env.COOKIE_SECRET,
  passwordKey: Buffer.from(env.PASSWORD_KEY, 'base64'),
  port: env.PORT,
  storage:
    env.SUPABASE_URL && env.SUPABASE_SECRET_KEY
      ? { kind: 'supabase' as const, url: env.SUPABASE_URL.replace(/\/$/, ''), key: env.SUPABASE_SECRET_KEY }
      : { kind: 'local' as const, apiUrl: (env.API_URL ?? `http://localhost:${env.PORT}`).replace(/\/$/, '') },
  converter: env.CONVERTER_URL && env.CONVERTER_KEY ? { url: env.CONVERTER_URL.replace(/\/$/, ''), key: env.CONVERTER_KEY } : null,
  fontsKey: env.FONTS_KEY ?? null,
  onVercel: Boolean(env.VERCEL),
};
