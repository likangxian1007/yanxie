CREATE TABLE "publishing_manuscripts" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text,
	"state" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publishing_articles" (
	"id" text PRIMARY KEY NOT NULL,
	"venue" text NOT NULL,
	"article" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publishing_invites" (
	"digest" text PRIMARY KEY NOT NULL,
	"manuscript_id" text NOT NULL,
	"email" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publishing_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"manuscript_id" text NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"lease" text,
	"lease_until" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publishing_readings" (
	"id" text PRIMARY KEY NOT NULL,
	"manuscript_id" text NOT NULL,
	"rule" text NOT NULL,
	"model" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "publishing_manuscripts" ADD CONSTRAINT "publishing_manuscripts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_articles" ADD CONSTRAINT "publishing_articles_id_publishing_manuscripts_id_fk" FOREIGN KEY ("id") REFERENCES "public"."publishing_manuscripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_invites" ADD CONSTRAINT "publishing_invites_manuscript_id_publishing_manuscripts_id_fk" FOREIGN KEY ("manuscript_id") REFERENCES "public"."publishing_manuscripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_jobs" ADD CONSTRAINT "publishing_jobs_manuscript_id_publishing_manuscripts_id_fk" FOREIGN KEY ("manuscript_id") REFERENCES "public"."publishing_manuscripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_readings" ADD CONSTRAINT "publishing_readings_manuscript_id_publishing_manuscripts_id_fk" FOREIGN KEY ("manuscript_id") REFERENCES "public"."publishing_manuscripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publishing_manuscripts_project" ON "publishing_manuscripts" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "publishing_articles_venue" ON "publishing_articles" USING btree ("venue","created_at");--> statement-breakpoint
CREATE INDEX "publishing_jobs_due" ON "publishing_jobs" USING btree ("status","due_at");