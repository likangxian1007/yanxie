ALTER TABLE "projects" ADD COLUMN "settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_sessions" ADD COLUMN "goal_status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_sessions" ADD COLUMN "goal_note" text;--> statement-breakpoint
ALTER TABLE "agent_sessions" ADD COLUMN "goal_set_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_sessions" ADD COLUMN "goal_set_by" jsonb;--> statement-breakpoint
ALTER TABLE "agent_sessions" ADD COLUMN "model_pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "coordinator_muted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "threads" ADD COLUMN "coordinator_muted_by" jsonb;