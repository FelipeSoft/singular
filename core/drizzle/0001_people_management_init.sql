CREATE TYPE "public"."member_affiliation_type" AS ENUM('STUDENT', 'TEACHER', 'COORDINATOR', 'ADMINISTRATIVE_STAFF');--> statement-breakpoint
CREATE TYPE "public"."member_status" AS ENUM('ACTIVE', 'INACTIVE');--> statement-breakpoint
CREATE TABLE "member_audit_events" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"member_id" uuid NOT NULL,
	"event_type" varchar(60) NOT NULL,
	"previous_status" "member_status",
	"new_status" "member_status" NOT NULL,
	"reason" text,
	"actor_id" uuid NOT NULL,
	"correlation_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_member_audit_events_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "members" (
	"member_id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"full_name" varchar(150) NOT NULL,
	"cpf" varchar(11) NOT NULL,
	"cnpj" varchar(14),
	"phone_country_code" varchar(5) NOT NULL,
	"phone_area_code" varchar(5) NOT NULL,
	"phone_number" varchar(15) NOT NULL,
	"email" varchar(255) NOT NULL,
	"address_street" varchar(255) NOT NULL,
	"address_number" varchar(20) NOT NULL,
	"address_complement" varchar(120),
	"address_neighborhood" varchar(120) NOT NULL,
	"address_city" varchar(120) NOT NULL,
	"address_state" varchar(50) NOT NULL,
	"address_zip_code" varchar(15) NOT NULL,
	"address_country" varchar(60) NOT NULL,
	"status" "member_status" DEFAULT 'ACTIVE' NOT NULL,
	"member_affiliation_type" "member_affiliation_type" NOT NULL,
	"idempotency_key" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_members_user_id" UNIQUE("user_id"),
	CONSTRAINT "uq_members_cpf" UNIQUE("cpf"),
	CONSTRAINT "uq_members_cnpj" UNIQUE("cnpj"),
	CONSTRAINT "uq_members_email" UNIQUE("email"),
	CONSTRAINT "uq_members_idempotency_key" UNIQUE("idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "member_audit_events" ADD CONSTRAINT "fk_member_audit_events_member_id" FOREIGN KEY ("member_id") REFERENCES "public"."members"("member_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_member_audit_events_member_id" ON "member_audit_events" USING btree ("member_id","occurred_at");--> statement-breakpoint
CREATE INDEX "idx_members_affiliation_status" ON "members" USING btree ("member_affiliation_type","status");