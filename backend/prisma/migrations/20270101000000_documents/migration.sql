-- The Documents tab: the signature library, Word files on their way to being signed, the document
-- library and the fonts from the Mac. Locked down like every other portal table.

-- CreateEnum
CREATE TYPE "portal"."LibrarySource" AS ENUM ('SIGNED', 'ADDED', 'GAZETTE', 'ETHOS', 'TOURISM');

-- AlterEnum

ALTER TYPE "portal"."AuthEventType" ADD VALUE 'SIGNATURE_ADDED';
ALTER TYPE "portal"."AuthEventType" ADD VALUE 'SIGNATURE_UPDATED';
ALTER TYPE "portal"."AuthEventType" ADD VALUE 'SIGNATURE_DELETED';
ALTER TYPE "portal"."AuthEventType" ADD VALUE 'DOCUMENT_SIGNED';
ALTER TYPE "portal"."AuthEventType" ADD VALUE 'DOCUMENT_ADDED';
ALTER TYPE "portal"."AuthEventType" ADD VALUE 'DOCUMENT_UPDATED';
ALTER TYPE "portal"."AuthEventType" ADD VALUE 'DOCUMENT_DELETED';
ALTER TYPE "portal"."AuthEventType" ADD VALUE 'DOCUMENT_GAZETTED';

-- CreateTable
CREATE TABLE "portal"."institutions" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "directory_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "institutions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal"."signatories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "image" BYTEA,
    "ratio" DOUBLE PRECISION,
    "width" INTEGER NOT NULL DEFAULT 48,
    "removed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signatories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal"."signatory_posts" (
    "id" UUID NOT NULL,
    "signatory_id" UUID NOT NULL,
    "institution_id" UUID NOT NULL,
    "post" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "signatory_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal"."signing_drafts" (
    "id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "reference" TEXT NOT NULL DEFAULT '',
    "signed_on" DATE NOT NULL,
    "has_ref" BOOLEAN NOT NULL,
    "has_date" BOOLEAN NOT NULL,
    "institution_id" UUID,
    "new_institution" TEXT,
    "type" TEXT,
    "places" JSONB NOT NULL DEFAULT '[]',
    "reading" JSONB NOT NULL DEFAULT '{}',
    "filed_by" JSONB NOT NULL DEFAULT '{}',
    "missing_fonts" TEXT[],
    "stand_ins" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "preview_of" INTEGER,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "signing_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal"."library_documents" (
    "id" UUID NOT NULL,
    "source" "portal"."LibrarySource" NOT NULL,
    "institution_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "reference" TEXT NOT NULL DEFAULT '',
    "dated_on" DATE NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "path" TEXT,
    "word_path" TEXT,
    "pages" INTEGER,
    "size" INTEGER,
    "sha256" TEXT,
    "marks" TEXT[],
    "gazette_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "library_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "portal"."library_signatures" (
    "document_id" UUID NOT NULL,
    "place" INTEGER NOT NULL,
    "signatory_id" UUID,
    "name" TEXT NOT NULL,
    "post" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "library_signatures_pkey" PRIMARY KEY ("document_id","place")
);

-- CreateTable
CREATE TABLE "portal"."fonts" (
    "id" UUID NOT NULL,
    "sha256" TEXT NOT NULL,
    "face" INTEGER NOT NULL DEFAULT 0,
    "ext" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "family" TEXT NOT NULL,
    "legacy_family" TEXT NOT NULL,
    "style" TEXT NOT NULL,
    "full" TEXT NOT NULL,
    "postscript" TEXT NOT NULL,
    "weight" INTEGER NOT NULL,
    "italic" BOOLEAN NOT NULL,
    "variable" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fonts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "institutions_name_key" ON "portal"."institutions"("name");

-- CreateIndex
CREATE UNIQUE INDEX "institutions_directory_id_key" ON "portal"."institutions"("directory_id");

-- CreateIndex
CREATE INDEX "signatory_posts_institution_id_idx" ON "portal"."signatory_posts"("institution_id");

-- CreateIndex
CREATE UNIQUE INDEX "signatory_posts_signatory_id_institution_id_post_key" ON "portal"."signatory_posts"("signatory_id", "institution_id", "post");

-- CreateIndex
CREATE INDEX "signing_drafts_updated_at_idx" ON "portal"."signing_drafts"("updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "library_documents_sha256_key" ON "portal"."library_documents"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "library_documents_gazette_id_key" ON "portal"."library_documents"("gazette_id");

-- CreateIndex
CREATE INDEX "library_documents_institution_id_type_year_idx" ON "portal"."library_documents"("institution_id", "type", "year");

-- CreateIndex
CREATE INDEX "library_signatures_signatory_id_idx" ON "portal"."library_signatures"("signatory_id");

-- CreateIndex
CREATE UNIQUE INDEX "fonts_sha256_face_key" ON "portal"."fonts"("sha256", "face");

-- AddForeignKey
ALTER TABLE "portal"."institutions" ADD CONSTRAINT "institutions_directory_id_fkey" FOREIGN KEY ("directory_id") REFERENCES "portal"."directory_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal"."signatory_posts" ADD CONSTRAINT "signatory_posts_signatory_id_fkey" FOREIGN KEY ("signatory_id") REFERENCES "portal"."signatories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal"."signatory_posts" ADD CONSTRAINT "signatory_posts_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "portal"."institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal"."signing_drafts" ADD CONSTRAINT "signing_drafts_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "portal"."institutions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal"."library_documents" ADD CONSTRAINT "library_documents_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "portal"."institutions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal"."library_documents" ADD CONSTRAINT "library_documents_gazette_id_fkey" FOREIGN KEY ("gazette_id") REFERENCES "portal"."gazette_documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal"."library_signatures" ADD CONSTRAINT "library_signatures_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "portal"."library_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal"."library_signatures" ADD CONSTRAINT "library_signatures_signatory_id_fkey" FOREIGN KEY ("signatory_id") REFERENCES "portal"."signatories"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Row-level security, as on the other tables (only the backend's own database user gets past it), and
-- nothing for Supabase's API roles, which only exist on Supabase (skipped on a local test database)
DO $$
DECLARE
  one text;
  api_role text;
BEGIN
  FOREACH one IN ARRAY ARRAY['institutions', 'signatories', 'signatory_posts', 'signing_drafts', 'library_documents', 'library_signatures', 'fonts'] LOOP
    EXECUTE format('ALTER TABLE "portal".%I ENABLE ROW LEVEL SECURITY', one);
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON "portal".%I FROM %I', one, api_role);
      END IF;
    END LOOP;
  END LOOP;
END $$;
