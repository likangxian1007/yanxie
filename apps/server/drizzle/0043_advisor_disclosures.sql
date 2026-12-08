CREATE TABLE "advisor_disclosures" (
	"project_id" text NOT NULL,
	"provider" text NOT NULL,
	"concept" text NOT NULL,
	"advice" text,
	CONSTRAINT "advisor_disclosures_project_id_provider_concept_pk" PRIMARY KEY("project_id","provider","concept")
);
--> statement-breakpoint
ALTER TABLE "advisor_disclosures" ADD CONSTRAINT "advisor_disclosures_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;