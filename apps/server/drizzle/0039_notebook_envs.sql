CREATE TABLE "notebook_project_settings" (
	"project_id" text PRIMARY KEY NOT NULL,
	"default_env" text DEFAULT 'general' NOT NULL,
	"updated_by" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notebooks" ADD COLUMN "env" text DEFAULT 'general' NOT NULL;--> statement-breakpoint
ALTER TABLE "notebook_project_settings" ADD CONSTRAINT "notebook_project_settings_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;