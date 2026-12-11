CREATE TYPE "public"."classroom_group_status" AS ENUM('OPEN', 'IN_PROGRESS', 'CLOSED', 'CANCELED');--> statement-breakpoint
CREATE TYPE "public"."course_status" AS ENUM('ACTIVE', 'INACTIVE');--> statement-breakpoint
CREATE TABLE "catalog_audit_events" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"aggregate_type" varchar(40) NOT NULL,
	"aggregate_id" uuid NOT NULL,
	"event_type" varchar(60) NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"actor_id" uuid NOT NULL,
	"correlation_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_catalog_audit_events_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "classroom_groups" (
	"classroom_group_id" uuid PRIMARY KEY NOT NULL,
	"course_id" uuid NOT NULL,
	"academic_term" varchar(20) NOT NULL,
	"sort_key" integer NOT NULL,
	"max_capacity" integer NOT NULL,
	"enrolled_count" integer DEFAULT 0 NOT NULL,
	"min_subjects_per_term" integer,
	"min_credits_per_term" integer,
	"status" "classroom_group_status" DEFAULT 'OPEN' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"idempotency_key" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_classroom_groups_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "classroom_subject_offerings" (
	"classroom_group_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"schedule_slot" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pk_classroom_subject_offerings" PRIMARY KEY("classroom_group_id","subject_id"),
	CONSTRAINT "uq_classroom_schedule_slot" UNIQUE("classroom_group_id","schedule_slot")
);
--> statement-breakpoint
CREATE TABLE "courses" (
	"course_id" uuid PRIMARY KEY NOT NULL,
	"name" varchar(200) NOT NULL,
	"description" text,
	"total_workload_hours" integer DEFAULT 0 NOT NULL,
	"min_subjects_per_term" integer,
	"min_credits_per_term" integer,
	"status" "course_status" DEFAULT 'ACTIVE' NOT NULL,
	"idempotency_key" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_courses_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "subjects" (
	"subject_id" uuid PRIMARY KEY NOT NULL,
	"course_id" uuid NOT NULL,
	"name" varchar(200) NOT NULL,
	"workload_hours" integer NOT NULL,
	"sort_key" integer NOT NULL,
	"prerequisite_subject_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_subjects_course_name" UNIQUE("course_id","name")
);
--> statement-breakpoint
ALTER TABLE "classroom_groups" ADD CONSTRAINT "fk_classroom_groups_course_id" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("course_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classroom_subject_offerings" ADD CONSTRAINT "fk_offerings_classroom_group_id" FOREIGN KEY ("classroom_group_id") REFERENCES "public"."classroom_groups"("classroom_group_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "classroom_subject_offerings" ADD CONSTRAINT "fk_offerings_subject_id" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("subject_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subjects" ADD CONSTRAINT "fk_subjects_course_id" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("course_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_catalog_audit_events_aggregate" ON "catalog_audit_events" USING btree ("aggregate_type","aggregate_id","occurred_at");--> statement-breakpoint
CREATE INDEX "idx_classroom_groups_course_term" ON "classroom_groups" USING btree ("course_id","academic_term","status");--> statement-breakpoint
CREATE INDEX "idx_offerings_teacher_id" ON "classroom_subject_offerings" USING btree ("teacher_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_courses_active_name" ON "courses" USING btree ("name") WHERE "courses"."status" = 'ACTIVE';--> statement-breakpoint
CREATE INDEX "idx_subjects_course_sort_key" ON "subjects" USING btree ("course_id","sort_key");