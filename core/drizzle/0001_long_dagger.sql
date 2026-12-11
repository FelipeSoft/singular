CREATE TYPE "public"."absence_justification_status" AS ENUM('PENDING', 'APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."attendance_status" AS ENUM('PENDING', 'PRESENT', 'ABSENT', 'PARTIAL_ABSENCE', 'EXCUSED_ABSENCE');--> statement-breakpoint
CREATE TABLE "absence_justifications" (
	"absence_justification_id" uuid PRIMARY KEY NOT NULL,
	"attendance_id" uuid NOT NULL,
	"status" "absence_justification_status" DEFAULT 'PENDING' NOT NULL,
	"file_id" uuid,
	"reason" text NOT NULL,
	"response" text,
	"idempotency_key" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_absence_justifications_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "attendance_events" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"attendance_id" uuid NOT NULL,
	"event_type" varchar(60) NOT NULL,
	"previous_status" "attendance_status",
	"new_status" "attendance_status" NOT NULL,
	"reason" text,
	"actor_id" uuid NOT NULL,
	"correlation_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_attendance_events_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "attendances" (
	"attendance_id" uuid PRIMARY KEY NOT NULL,
	"status" "attendance_status" DEFAULT 'PENDING' NOT NULL,
	"lesson_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"idempotency_key" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_attendances_lesson_member" UNIQUE("lesson_id","member_id"),
	CONSTRAINT "uq_attendances_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "absence_justifications" ADD CONSTRAINT "absence_justifications_attendance_id_attendances_attendance_id_fk" FOREIGN KEY ("attendance_id") REFERENCES "public"."attendances"("attendance_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance_events" ADD CONSTRAINT "attendance_events_attendance_id_attendances_attendance_id_fk" FOREIGN KEY ("attendance_id") REFERENCES "public"."attendances"("attendance_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_absence_justifications_attendance" ON "absence_justifications" USING btree ("attendance_id","status");--> statement-breakpoint
CREATE INDEX "idx_absence_justifications_status" ON "absence_justifications" USING btree ("status","created_at" DESC NULLS LAST,"absence_justification_id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "uq_absence_justifications_active_per_attendance" ON "absence_justifications" USING btree ("attendance_id") WHERE "absence_justifications"."status" IN ('PENDING', 'APPROVED');--> statement-breakpoint
CREATE INDEX "idx_attendance_events_attendance_id" ON "attendance_events" USING btree ("attendance_id","occurred_at");--> statement-breakpoint
CREATE INDEX "idx_attendances_member_status" ON "attendances" USING btree ("member_id","status");