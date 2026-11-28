CREATE TABLE "skill_usages" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"slug" text NOT NULL,
	"source" text NOT NULL,
	"ref" text NOT NULL,
	"skill_id" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "meta" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "skills" ADD COLUMN "origin" jsonb;--> statement-breakpoint
ALTER TABLE "skill_usages" ADD CONSTRAINT "skill_usages_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "skill_usages_ref_uq" ON "skill_usages" USING btree ("project_id","slug","ref");--> statement-breakpoint
CREATE INDEX "skill_usages_project_idx" ON "skill_usages" USING btree ("project_id","slug");