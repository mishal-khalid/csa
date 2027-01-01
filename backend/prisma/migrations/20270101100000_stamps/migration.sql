-- Stamps: one or more for each institution, where one goes on a draft, and whose is on a signed document.

-- AlterEnum

ALTER TYPE "portal"."AuthEventType" ADD VALUE 'STAMP_ADDED';
ALTER TYPE "portal"."AuthEventType" ADD VALUE 'STAMP_UPDATED';
ALTER TYPE "portal"."AuthEventType" ADD VALUE 'STAMP_DELETED';

-- AlterTable
ALTER TABLE "portal"."library_documents" ADD COLUMN "stamp" TEXT;

-- AlterTable
ALTER TABLE "portal"."signing_drafts" ADD COLUMN "drawn" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "stamp" JSONB;

-- CreateTable
CREATE TABLE "portal"."stamps" (
    "id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "image" BYTEA,
    "ratio" DOUBLE PRECISION,
    "width" INTEGER NOT NULL DEFAULT 38,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stamps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stamps_institution_id_name_key" ON "portal"."stamps"("institution_id", "name");

-- AddForeignKey
ALTER TABLE "portal"."stamps" ADD CONSTRAINT "stamps_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "portal"."institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row-level security, as on the other tables, and nothing for Supabase's API roles (which only exist on
-- Supabase, so this is skipped on a local test database)
ALTER TABLE "portal"."stamps" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON "portal"."stamps" FROM %I', api_role);
    END IF;
  END LOOP;
END $$;
