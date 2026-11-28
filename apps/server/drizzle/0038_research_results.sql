CREATE TABLE "research_results" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"title" text NOT NULL,
	"prompt" text DEFAULT '' NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"method" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"figure" integer,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"source_kind" text NOT NULL,
	"source_id" text,
	"source_title" text,
	"checked" jsonb,
	"visibility" text DEFAULT 'project' NOT NULL,
	"public_slug" text,
	"featured" boolean DEFAULT false NOT NULL,
	"content_hash" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" jsonb NOT NULL,
	"owner_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "research_results" ADD CONSTRAINT "research_results_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_results" ADD CONSTRAINT "research_results_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "research_results_project_idx" ON "research_results" USING btree ("project_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "research_results_slug_uq" ON "research_results" USING btree ("public_slug");--> statement-breakpoint
CREATE INDEX "research_results_public_idx" ON "research_results" USING btree ("visibility","featured");