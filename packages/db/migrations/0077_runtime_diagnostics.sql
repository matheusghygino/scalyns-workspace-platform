CREATE TABLE "worker_heartbeats" (
  "worker_name" text PRIMARY KEY NOT NULL,
  "version" text NOT NULL,
  "build" text NOT NULL,
  "status" text DEFAULT 'ok' NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL
);
