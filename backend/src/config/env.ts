import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  CLIENT_URL: z.string().default("http://localhost:5173"),
  MONGODB_URI: z.string().optional(),
  JWT_SECRET: z.string().min(16).optional(),
  JWT_EXPIRES_IN: z.string().default("7d"),
  ADMIN_NAME: z.string().default("Match Admin"),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(500).max(3000).default(2500),
  ENABLE_SIMULATOR: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  LLM_PROVIDER: z.enum(["gemini", "groq", "openrouter"]).default("gemini"),
  LLM_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  REDIS_URL: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  throw new Error("Environment validation failed");
}

const resolvedApiKey =
  parsed.data.LLM_API_KEY?.trim() || parsed.data.GEMINI_API_KEY?.trim() || undefined;

export const env = {
  ...parsed.data,
  LLM_API_KEY: resolvedApiKey,
};
