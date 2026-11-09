-- M1b: master data & Data Hub (ADR-011, ADR-012). Generated DDL + hand-written data migration.


-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brands" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_uoms" (
    "id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "factor_to_base" DECIMAL(18,4) NOT NULL,
    "is_base" BOOLEAN NOT NULL DEFAULT false,
    "is_purchase_default" BOOLEAN NOT NULL DEFAULT false,
    "is_sales_default" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "product_uoms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "barcodes" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "code" VARCHAR(32) NOT NULL,

    CONSTRAINT "barcodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "partners" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "is_customer" BOOLEAN NOT NULL DEFAULT false,
    "is_supplier" BOOLEAN NOT NULL DEFAULT false,
    "phone" VARCHAR(32),
    "email" VARCHAR(120),
    "npwp" VARCHAR(16),
    "notes" VARCHAR(500),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_profiles" (
    "partner_id" UUID NOT NULL,
    "customer_class" VARCHAR(16) NOT NULL,
    "price_list_id" UUID,
    "credit_limit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "payment_term_days" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "customer_profiles_pkey" PRIMARY KEY ("partner_id")
);

-- CreateTable
CREATE TABLE "supplier_profiles" (
    "partner_id" UUID NOT NULL,
    "payment_term_days" INTEGER NOT NULL DEFAULT 30,
    "lead_time_days" INTEGER NOT NULL DEFAULT 3,

    CONSTRAINT "supplier_profiles_pkey" PRIMARY KEY ("partner_id")
);

-- CreateTable
CREATE TABLE "partner_addresses" (
    "id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "label" VARCHAR(40) NOT NULL,
    "recipient" VARCHAR(120),
    "phone" VARCHAR(32),
    "address" VARCHAR(300) NOT NULL,
    "city" VARCHAR(80),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_lists" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(16) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "channel" VARCHAR(16) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "price_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_list_items" (
    "id" UUID NOT NULL,
    "price_list_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "uom_code" VARCHAR(8) NOT NULL,
    "branch_id" UUID NOT NULL,
    "min_qty" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "price" DECIMAL(18,2) NOT NULL,
    "valid_from" DATE NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "price_list_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "entity" VARCHAR(32) NOT NULL,
    "file_name" VARCHAR(200) NOT NULL,
    "status" VARCHAR(16) NOT NULL,
    "summary" JSONB NOT NULL,
    "rows" JSONB NOT NULL,
    "plan" JSONB NOT NULL,
    "error_count" INTEGER NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committed_at" TIMESTAMPTZ(6),

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "categories_company_id_code_key" ON "categories"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "brands_company_id_code_key" ON "brands"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "product_uoms_product_id_uom_code_key" ON "product_uoms"("product_id", "uom_code");

-- CreateIndex
CREATE INDEX "barcodes_product_id_idx" ON "barcodes"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "barcodes_company_id_code_key" ON "barcodes"("company_id", "code");

-- CreateIndex
CREATE INDEX "partners_company_id_is_active_name_idx" ON "partners"("company_id", "is_active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "partners_company_id_code_key" ON "partners"("company_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "partner_addresses_partner_id_label_key" ON "partner_addresses"("partner_id", "label");

-- CreateIndex
CREATE UNIQUE INDEX "price_lists_company_id_code_key" ON "price_lists"("company_id", "code");

-- CreateIndex
CREATE INDEX "price_list_items_product_id_price_list_id_valid_from_idx" ON "price_list_items"("product_id", "price_list_id", "valid_from");

-- CreateIndex
CREATE UNIQUE INDEX "price_list_items_price_list_id_product_id_uom_code_branch_i_key" ON "price_list_items"("price_list_id", "product_id", "uom_code", "branch_id", "min_qty", "valid_from");

-- CreateIndex
CREATE INDEX "import_jobs_company_id_created_at_idx" ON "import_jobs"("company_id", "created_at" DESC);



-- ─── Data migration (hand-written, ADR-012) ───────────────────────────────
-- 1) new nullable columns first
ALTER TABLE "products" ADD COLUMN "category_id" UUID, ADD COLUMN "brand_id" UUID;

-- 2) categories from the old free-text column (code = normalized name)
INSERT INTO "categories" ("id", "company_id", "code", "name")
SELECT gen_random_uuid(), company_id, norm, min(category)
FROM (
  SELECT company_id, category,
         left(trim(both '-' from upper(regexp_replace(category, '[^A-Za-z0-9]+', '-', 'g'))), 32) AS norm
  FROM "products"
) s
GROUP BY company_id, norm;

UPDATE "products" p SET "category_id" = c."id"
FROM "categories" c
WHERE c."company_id" = p."company_id"
  AND c."code" = left(trim(both '-' from upper(regexp_replace(p."category", '[^A-Za-z0-9]+', '-', 'g'))), 32);

-- 3) every product gets its base unit (factor 1, default for buying & selling)
INSERT INTO "product_uoms" ("id", "product_id", "uom_code", "factor_to_base", "is_base", "is_purchase_default", "is_sales_default")
SELECT gen_random_uuid(), "id", "base_uom", 1, true, true, true FROM "products";

-- 4) old single barcode → barcodes table (bound to the base unit)
INSERT INTO "barcodes" ("id", "company_id", "product_id", "uom_code", "code")
SELECT gen_random_uuid(), "company_id", "id", "base_uom", "barcode" FROM "products" WHERE "barcode" IS NOT NULL;

-- 5) default price lists per company
INSERT INTO "price_lists" ("id", "company_id", "code", "name", "channel")
SELECT gen_random_uuid(), c."id", v.code, v.name, v.channel
FROM "companies" c
CROSS JOIN (VALUES ('RETAIL', 'Retail (toko)', 'RETAIL'),
                   ('GROSIR-1', 'Grosir 1 (warung/toko kecil)', 'WHOLESALE'),
                   ('GROSIR-2', 'Grosir 2 (agen/minimarket)', 'WHOLESALE')) AS v(code, name, channel);

-- 6) old retail price → RETAIL item, all branches, min qty 1, valid from today (Jakarta)
INSERT INTO "price_list_items" ("id", "price_list_id", "product_id", "uom_code", "branch_id", "min_qty", "price", "valid_from")
SELECT gen_random_uuid(), pl."id", p."id", p."base_uom", '00000000-0000-0000-0000-000000000000', 1, p."retail_price",
       (now() AT TIME ZONE 'Asia/Jakarta')::date
FROM "products" p
JOIN "price_lists" pl ON pl."company_id" = p."company_id" AND pl."code" = 'RETAIL';

-- 7) now the old columns can go
ALTER TABLE "products" ALTER COLUMN "category_id" SET NOT NULL;
DROP INDEX "products_company_id_barcode_key";
ALTER TABLE "products" DROP COLUMN "barcode", DROP COLUMN "category", DROP COLUMN "retail_price";
CREATE INDEX "products_category_id_idx" ON "products"("category_id");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_uoms" ADD CONSTRAINT "product_uoms_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "barcodes" ADD CONSTRAINT "barcodes_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_profiles" ADD CONSTRAINT "customer_profiles_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "price_lists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_profiles" ADD CONSTRAINT "supplier_profiles_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "partner_addresses" ADD CONSTRAINT "partner_addresses_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_price_list_id_fkey" FOREIGN KEY ("price_list_id") REFERENCES "price_lists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_list_items" ADD CONSTRAINT "price_list_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

