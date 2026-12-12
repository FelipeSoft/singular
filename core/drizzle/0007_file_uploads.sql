CREATE TYPE "public"."file_upload_purpose" AS ENUM('LESSON_MATERIAL', 'ABSENCE_JUSTIFICATION');--> statement-breakpoint
CREATE TYPE "public"."file_upload_status" AS ENUM('PENDING', 'ATTACHED', 'RELEASED');--> statement-breakpoint
CREATE TABLE "file_uploads" (
	"file_id" uuid PRIMARY KEY NOT NULL,
	"purpose" "file_upload_purpose" NOT NULL,
	"status" "file_upload_status" DEFAULT 'PENDING' NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"original_file_name" varchar(255) NOT NULL,
	"content_type" varchar(150) NOT NULL,
	"declared_size_bytes" bigint NOT NULL,
	"size_bytes" bigint,
	"idempotency_key" uuid NOT NULL,
	"expires_at" timestamp with time zone,
	"attached_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_file_uploads_idempotency_key" UNIQUE("idempotency_key"),
	CONSTRAINT "chk_file_uploads_declared_size" CHECK ("file_uploads"."declared_size_bytes" > 0),
	CONSTRAINT "chk_file_uploads_size" CHECK ("file_uploads"."size_bytes" IS NULL OR "file_uploads"."size_bytes" > 0),
	CONSTRAINT "chk_file_uploads_expiry" CHECK (("file_uploads"."status" = 'PENDING') = ("file_uploads"."expires_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX "idx_file_uploads_purge" ON "file_uploads" USING btree ("status","expires_at","created_at") WHERE "file_uploads"."status" IN ('PENDING', 'RELEASED');