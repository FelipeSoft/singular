-- Várias roles por pessoa (2026-12-12): uma pessoa pode ter vários vínculos (ex.: professor que também é
-- aluno) e uma conta de acesso por vínculo, cada uma com e-mail próprio e um único papel. A coluna escalar
-- `member_affiliation_type` vira array (o 1º é o principal) e `members.user_id` vira a tabela `member_accounts`.
-- Os dados atuais são preservados: cada pessoa fica com 1 vínculo e, se tinha conta, 1 conta para ele.
CREATE TABLE "member_accounts" (
	"member_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "member_affiliation_type" NOT NULL,
	"linked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_member_accounts_user_id" UNIQUE("user_id"),
	CONSTRAINT "uq_member_accounts_member_role" UNIQUE("member_id","role")
);
--> statement-breakpoint
ALTER TABLE "member_accounts" ADD CONSTRAINT "fk_member_accounts_member_id" FOREIGN KEY ("member_id") REFERENCES "public"."members"("member_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
INSERT INTO "member_accounts" ("member_id", "user_id", "role", "linked_at")
  SELECT "member_id", "user_id", "member_affiliation_type", "updated_at" FROM "members" WHERE "user_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN "member_affiliation_types" "member_affiliation_type"[];--> statement-breakpoint
UPDATE "members" SET "member_affiliation_types" = ARRAY["member_affiliation_type"];--> statement-breakpoint
ALTER TABLE "members" ALTER COLUMN "member_affiliation_types" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "members" DROP CONSTRAINT "uq_members_user_id";--> statement-breakpoint
DROP INDEX "idx_members_affiliation_status";--> statement-breakpoint
ALTER TABLE "members" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "members" DROP COLUMN "member_affiliation_type";--> statement-breakpoint
CREATE INDEX "idx_members_affiliation_types" ON "members" USING gin ("member_affiliation_types");--> statement-breakpoint
CREATE INDEX "idx_members_status" ON "members" USING btree ("status");--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "ck_members_affiliation_types_not_empty" CHECK (cardinality("members"."member_affiliation_types") > 0);
