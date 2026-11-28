ALTER TABLE "credit_ledger" ADD COLUMN "session_id" text;--> statement-breakpoint
ALTER TABLE "credit_ledger" ADD COLUMN "cached_tokens" integer;--> statement-breakpoint
ALTER TABLE "credit_ledger" ADD COLUMN "scope" text;