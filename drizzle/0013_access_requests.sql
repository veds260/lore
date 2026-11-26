-- Request-access queue and Telegram link token issue time
CREATE TABLE IF NOT EXISTS "access_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind" text NOT NULL DEFAULT 'access',
  "email" text NOT NULL,
  "name" text,
  "note" text,
  "user_id" text,
  "ip_hash" text,
  "status" text NOT NULL DEFAULT 'pending',
  "invite_code" text,
  "decided_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "access_requests_status_idx" ON "access_requests" ("status", "created_at");
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "telegram_link_token_at" timestamp;
