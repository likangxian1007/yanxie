CREATE TABLE "compute_hosts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"category" text DEFAULT 'server' NOT NULL,
	"name" text NOT NULL,
	"host" text,
	"port" integer DEFAULT 22 NOT NULL,
	"username" text DEFAULT 'root' NOT NULL,
	"auth_type" text DEFAULT 'srh-key' NOT NULL,
	"secret_enc" text,
	"host_key_sha256" text,
	"cloud_instance_id" text,
	"info" jsonb,
	"last_check_at" timestamp with time zone,
	"last_check_ok" boolean,
	"last_check_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compute_user_keys" (
	"user_id" text PRIMARY KEY NOT NULL,
	"public_key" text NOT NULL,
	"private_enc" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "compute_cloud_instances" ADD COLUMN "manual" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "compute_cloud_instances" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "compute_cloud_instances" ADD COLUMN "main_ip" text;--> statement-breakpoint
ALTER TABLE "compute_cloud_instances" ADD COLUMN "vcpus" integer;--> statement-breakpoint
ALTER TABLE "compute_cloud_instances" ADD COLUMN "ram_mb" integer;--> statement-breakpoint
ALTER TABLE "compute_cloud_instances" ADD COLUMN "disk_gb" integer;--> statement-breakpoint
ALTER TABLE "compute_cloud_instances" ADD COLUMN "power" text;--> statement-breakpoint
ALTER TABLE "compute_cloud_instances" ADD COLUMN "auto_destroy_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "compute_hosts" ADD CONSTRAINT "compute_hosts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compute_hosts" ADD CONSTRAINT "compute_hosts_cloud_instance_id_compute_cloud_instances_id_fk" FOREIGN KEY ("cloud_instance_id") REFERENCES "public"."compute_cloud_instances"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "compute_user_keys" ADD CONSTRAINT "compute_user_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "compute_hosts_user_idx" ON "compute_hosts" USING btree ("user_id");