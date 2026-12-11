CREATE TYPE "public"."enrollment_lock_request_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELED');--> statement-breakpoint
CREATE TYPE "public"."enrollment_status" AS ENUM('PENDING', 'ACTIVE', 'LOCKED', 'CANCELED', 'COMPLETED', 'FAILED');--> statement-breakpoint
CREATE TABLE "enrollment_events" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"event_type" varchar(60) NOT NULL,
	"previous_status" "enrollment_status",
	"new_status" "enrollment_status" NOT NULL,
	"status_reason" text,
	"actor_id" uuid NOT NULL,
	"correlation_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"command_type" varchar(60) NOT NULL,
	"command_event" boolean DEFAULT true NOT NULL,
	"replay_result" jsonb,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "enrollments" (
	"enrollment_id" uuid PRIMARY KEY NOT NULL,
	"status" "enrollment_status" DEFAULT 'PENDING' NOT NULL,
	"student_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"classroom_group_id" uuid NOT NULL,
	"subject_ids" uuid[] DEFAULT '{}' NOT NULL,
	"sort_key" integer NOT NULL,
	"status_reason" text,
	"lock_request_status" "enrollment_lock_request_status",
	"lock_request_reason" text,
	"lock_request_response" text,
	"lock_requested_at" timestamp with time zone,
	"lock_request_decided_at" timestamp with time zone,
	"lock_request_decided_by_id" uuid,
	"idempotency_key" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_enrollments_idempotency_key" UNIQUE("idempotency_key"),
	CONSTRAINT "enrollments_subject_ids_check" CHECK (cardinality("enrollments"."subject_ids") > 0),
	CONSTRAINT "enrollments_sort_key_check" CHECK ("enrollments"."sort_key" >= 1),
	CONSTRAINT "chk_enrollments_lock_request_fields" CHECK (("enrollments"."lock_request_status" IS NULL) = ("enrollments"."lock_requested_at" IS NULL)
    AND ("enrollments"."lock_request_status" IS NULL) = ("enrollments"."lock_request_reason" IS NULL)),
	CONSTRAINT "chk_enrollments_lock_request_decision" CHECK ("enrollments"."lock_request_status" IS NULL
    OR ("enrollments"."lock_request_status" = 'PENDING') = ("enrollments"."lock_request_decided_at" IS NULL)),
	CONSTRAINT "chk_enrollments_lock_request_reject_response" CHECK ("enrollments"."lock_request_status" IS DISTINCT FROM 'REJECTED'
    OR "enrollments"."lock_request_response" IS NOT NULL),
	CONSTRAINT "chk_enrollments_lock_request_pending_active" CHECK ("enrollments"."lock_request_status" IS DISTINCT FROM 'PENDING' OR "enrollments"."status" = 'ACTIVE')
);
--> statement-breakpoint
ALTER TABLE "enrollment_events" ADD CONSTRAINT "enrollment_events_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("enrollment_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_enrollment_events_idempotency_key" ON "enrollment_events" USING btree ("idempotency_key") WHERE "enrollment_events"."command_event";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_enrollment_events_key_type" ON "enrollment_events" USING btree ("idempotency_key","event_type");--> statement-breakpoint
CREATE INDEX "idx_enrollment_events_enrollment_id" ON "enrollment_events" USING btree ("enrollment_id","occurred_at");--> statement-breakpoint
CREATE INDEX "idx_enrollments_student_sort_key" ON "enrollments" USING btree ("student_id","sort_key");--> statement-breakpoint
CREATE INDEX "idx_enrollments_classroom_status" ON "enrollments" USING btree ("classroom_group_id","status");--> statement-breakpoint
CREATE INDEX "idx_enrollments_created_at" ON "enrollments" USING btree ("created_at" DESC NULLS LAST,"enrollment_id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_enrollments_lock_request" ON "enrollments" USING btree ("lock_request_status","lock_requested_at" DESC NULLS LAST,"enrollment_id" DESC NULLS LAST) WHERE "enrollments"."lock_request_status" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_enrollments_active_or_pending_per_term" ON "enrollments" USING btree ("student_id","classroom_group_id","sort_key") WHERE "enrollments"."status" IN ('PENDING', 'ACTIVE');