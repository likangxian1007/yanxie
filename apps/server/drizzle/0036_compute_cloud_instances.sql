CREATE TABLE "compute_cloud_instances" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"provider" text DEFAULT 'vultr' NOT NULL,
	"instance_id" text,
	"plan" text NOT NULL,
	"region" text NOT NULL,
	"status" text NOT NULL,
	"node_id" text,
	"hourly_usd" double precision NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ready_at" timestamp with time zone,
	"destroyed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "compute_cloud_instances" ADD CONSTRAINT "compute_cloud_instances_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "compute_cloud_instances_user_idx" ON "compute_cloud_instances" USING btree ("user_id");