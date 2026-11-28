CREATE TABLE "project_page_submissions" (
	"id" text PRIMARY KEY NOT NULL,
	"page_id" text NOT NULL,
	"project_id" text NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"source" text NOT NULL,
	"submitted_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "project_pages" ADD COLUMN "share_token" text;--> statement-breakpoint
ALTER TABLE "project_page_submissions" ADD CONSTRAINT "project_page_submissions_page_id_project_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."project_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_page_submissions" ADD CONSTRAINT "project_page_submissions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_page_submissions_page_idx" ON "project_page_submissions" USING btree ("page_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "project_pages_share_token_uq" ON "project_pages" USING btree ("share_token");