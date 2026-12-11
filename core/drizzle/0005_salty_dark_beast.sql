CREATE TYPE "public"."lesson_status" AS ENUM('SCHEDULED', 'TAUGHT', 'CANCELED');--> statement-breakpoint
CREATE TABLE "lesson_events" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"lesson_id" uuid NOT NULL,
	"event_type" varchar(60) NOT NULL,
	"previous_status" "lesson_status",
	"new_status" "lesson_status" NOT NULL,
	"reason" text,
	"actor_id" uuid NOT NULL,
	"correlation_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_lesson_events_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "lessons" (
	"lesson_id" uuid PRIMARY KEY NOT NULL,
	"status" "lesson_status" DEFAULT 'SCHEDULED' NOT NULL,
	"classroom_group_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"content" text NOT NULL,
	"scheduled_for" date NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	"lesson_duration_minutes" integer NOT NULL,
	"room" varchar(60),
	"file_ids" uuid[] DEFAULT '{}' NOT NULL,
	"idempotency_key" uuid,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_lessons_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "subjects" ADD COLUMN "credits" integer;--> statement-breakpoint
ALTER TABLE "lesson_events" ADD CONSTRAINT "fk_lesson_events_lesson_id" FOREIGN KEY ("lesson_id") REFERENCES "public"."lessons"("lesson_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_lesson_events_lesson_id" ON "lesson_events" USING btree ("lesson_id","occurred_at");--> statement-breakpoint
CREATE INDEX "idx_lessons_classroom_date" ON "lessons" USING btree ("classroom_group_id","scheduled_for","status");--> statement-breakpoint
CREATE INDEX "idx_lessons_teacher_date" ON "lessons" USING btree ("member_id","scheduled_for");