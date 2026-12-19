-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'PENDING_MATCHING', 'MATCHED', 'DISPUTED', 'APPROVED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED', 'REVERSED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCESSFUL', 'FAILED');

-- CreateEnum
CREATE TYPE "InvoicePostingKind" AS ENUM ('RECOGNITION', 'REVERSAL');

-- AlterTable
ALTER TABLE "PurchaseOrderLine" ADD COLUMN     "kind" "CatalogueKind";

-- CreateTable
CREATE TABLE "MatchingPolicy" (
    "organizationId" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "priceTolerance" DECIMAL(22,4) NOT NULL,
    "taxTolerance" DECIMAL(22,4) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MatchingPolicy_pkey" PRIMARY KEY ("organizationId","currency")
);

-- CreateTable
CREATE TABLE "ServiceAcceptance" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "reference" TEXT NOT NULL,
    "referenceKey" TEXT NOT NULL,
    "quantity" DECIMAL(13,3) NOT NULL,
    "acceptedOn" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceAcceptance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierInvoice" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "numberKey" TEXT NOT NULL,
    "invoiceDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "subtotal" DECIMAL(22,4) NOT NULL,
    "tax" DECIMAL(22,4) NOT NULL,
    "discount" DECIMAL(22,4) NOT NULL,
    "total" DECIMAL(22,4) NOT NULL,
    "paid" DECIMAL(22,4) NOT NULL DEFAULT 0,
    "held" DECIMAL(22,4) NOT NULL DEFAULT 0,
    "commitmentUsed" DECIMAL(22,4) NOT NULL DEFAULT 0,
    "postingSequence" INTEGER,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "matchReport" JSONB,
    "reviewReason" TEXT,

    CONSTRAINT "SupplierInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierInvoiceLine" (
    "organizationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "quantity" DECIMAL(13,3) NOT NULL,
    "unitPrice" DECIMAL(22,4) NOT NULL,
    "total" DECIMAL(22,4) NOT NULL,

    CONSTRAINT "SupplierInvoiceLine_pkey" PRIMARY KEY ("organizationId","orderId","invoiceId","position")
);

-- CreateTable
CREATE TABLE "InvoiceAttachment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivateObject" (
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invoiceAttachmentId" TEXT,

    CONSTRAINT "PrivateObject_pkey" PRIMARY KEY ("organizationId","key")
);

-- CreateTable
CREATE TABLE "InvoicePosting" (
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "kind" "InvoicePostingKind" NOT NULL,
    "committedDelta" DECIMAL(22,4) NOT NULL,
    "expenditureDelta" DECIMAL(22,4) NOT NULL,
    "actorId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoicePosting_pkey" PRIMARY KEY ("organizationId","invoiceId","kind")
);

-- CreateTable
CREATE TABLE "SupplierPayment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "authorization" TEXT NOT NULL,
    "amount" DECIMAL(22,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "simulationFailure" BOOLEAN NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reconciledAt" TIMESTAMP(3),

    CONSTRAINT "SupplierPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAttempt" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "reference" TEXT NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimulatorTransaction" (
    "organizationId" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "amount" DECIMAL(22,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "PaymentStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SimulatorTransaction_pkey" PRIMARY KEY ("organizationId","attemptId")
);

-- CreateTable
CREATE TABLE "PaymentWebhook" (
    "organizationId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentWebhook_pkey" PRIMARY KEY ("organizationId","eventId")
);

-- CreateIndex
CREATE INDEX "ServiceAcceptance_organizationId_orderId_createdAt_idx" ON "ServiceAcceptance"("organizationId", "orderId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ServiceAcceptance_organizationId_orderId_position_reference_key" ON "ServiceAcceptance"("organizationId", "orderId", "position", "referenceKey");

-- CreateIndex
CREATE INDEX "SupplierInvoice_organizationId_orderId_status_idx" ON "SupplierInvoice"("organizationId", "orderId", "status");

-- CreateIndex
CREATE INDEX "SupplierInvoice_organizationId_status_dueDate_idx" ON "SupplierInvoice"("organizationId", "status", "dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierInvoice_organizationId_id_key" ON "SupplierInvoice"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierInvoice_organizationId_orderId_id_key" ON "SupplierInvoice"("organizationId", "orderId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierInvoice_organizationId_supplierId_numberKey_key" ON "SupplierInvoice"("organizationId", "supplierId", "numberKey");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierInvoice_organizationId_orderId_postingSequence_key" ON "SupplierInvoice"("organizationId", "orderId", "postingSequence");

-- CreateIndex
CREATE INDEX "SupplierInvoiceLine_organizationId_orderId_position_idx" ON "SupplierInvoiceLine"("organizationId", "orderId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceAttachment_objectKey_key" ON "InvoiceAttachment"("objectKey");

-- CreateIndex
CREATE INDEX "InvoiceAttachment_organizationId_invoiceId_idx" ON "InvoiceAttachment"("organizationId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceAttachment_organizationId_id_key" ON "InvoiceAttachment"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceAttachment_organizationId_objectKey_key" ON "InvoiceAttachment"("organizationId", "objectKey");

-- CreateIndex
CREATE INDEX "SupplierPayment_organizationId_invoiceId_createdAt_idx" ON "SupplierPayment"("organizationId", "invoiceId", "createdAt");

-- CreateIndex
CREATE INDEX "SupplierPayment_organizationId_status_createdAt_idx" ON "SupplierPayment"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayment_organizationId_id_key" ON "SupplierPayment"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierPayment_organizationId_requestKey_key" ON "SupplierPayment"("organizationId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_reference_key" ON "PaymentAttempt"("reference");

-- CreateIndex
CREATE INDEX "PaymentAttempt_status_createdAt_idx" ON "PaymentAttempt"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_organizationId_id_key" ON "PaymentAttempt"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_organizationId_paymentId_sequence_key" ON "PaymentAttempt"("organizationId", "paymentId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "SimulatorTransaction_reference_key" ON "SimulatorTransaction"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "SimulatorTransaction_eventId_key" ON "SimulatorTransaction"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "SimulatorTransaction_organizationId_eventId_key" ON "SimulatorTransaction"("organizationId", "eventId");

-- CreateIndex
CREATE INDEX "PaymentWebhook_organizationId_attemptId_idx" ON "PaymentWebhook"("organizationId", "attemptId");

-- AddForeignKey
ALTER TABLE "MatchingPolicy" ADD CONSTRAINT "MatchingPolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceAcceptance" ADD CONSTRAINT "ServiceAcceptance_organizationId_orderId_position_fkey" FOREIGN KEY ("organizationId", "orderId", "position") REFERENCES "PurchaseOrderLine"("organizationId", "orderId", "position") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierInvoice" ADD CONSTRAINT "SupplierInvoice_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "PurchaseOrder"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierInvoice" ADD CONSTRAINT "SupplierInvoice_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "Supplier"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierInvoiceLine" ADD CONSTRAINT "SupplierInvoiceLine_organizationId_orderId_invoiceId_fkey" FOREIGN KEY ("organizationId", "orderId", "invoiceId") REFERENCES "SupplierInvoice"("organizationId", "orderId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierInvoiceLine" ADD CONSTRAINT "SupplierInvoiceLine_organizationId_orderId_position_fkey" FOREIGN KEY ("organizationId", "orderId", "position") REFERENCES "PurchaseOrderLine"("organizationId", "orderId", "position") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceAttachment" ADD CONSTRAINT "InvoiceAttachment_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "SupplierInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivateObject" ADD CONSTRAINT "PrivateObject_invoiceAttachmentId_fkey" FOREIGN KEY ("invoiceAttachmentId") REFERENCES "InvoiceAttachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoicePosting" ADD CONSTRAINT "InvoicePosting_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "SupplierInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_organizationId_invoiceId_fkey" FOREIGN KEY ("organizationId", "invoiceId") REFERENCES "SupplierInvoice"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_organizationId_paymentId_fkey" FOREIGN KEY ("organizationId", "paymentId") REFERENCES "SupplierPayment"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulatorTransaction" ADD CONSTRAINT "SimulatorTransaction_organizationId_attemptId_fkey" FOREIGN KEY ("organizationId", "attemptId") REFERENCES "PaymentAttempt"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentWebhook" ADD CONSTRAINT "PaymentWebhook_organizationId_attemptId_fkey" FOREIGN KEY ("organizationId", "attemptId") REFERENCES "PaymentAttempt"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "SupplierInvoice" ADD CONSTRAINT "SupplierInvoice_valid_amounts" CHECK (
  "dueDate" >= "invoiceDate" AND "subtotal" >= 0 AND "tax" >= 0 AND "discount" >= 0 AND "total" > 0
  AND "total" = "subtotal" + "tax" - "discount" AND "paid" >= 0 AND "held" >= 0
  AND "paid" + "held" <= "total" AND "commitmentUsed" >= 0
);
ALTER TABLE "SupplierInvoiceLine" ADD CONSTRAINT "SupplierInvoiceLine_valid_amounts" CHECK ("quantity" > 0 AND "unitPrice" >= 0 AND "total" >= 0);
ALTER TABLE "ServiceAcceptance" ADD CONSTRAINT "ServiceAcceptance_positive_quantity" CHECK ("quantity" > 0);
ALTER TABLE "MatchingPolicy" ADD CONSTRAINT "MatchingPolicy_nonnegative" CHECK ("priceTolerance" >= 0 AND "taxTolerance" >= 0);
ALTER TABLE "SupplierPayment" ADD CONSTRAINT "SupplierPayment_positive_amount" CHECK ("amount" > 0);
ALTER TABLE "SimulatorTransaction" ADD CONSTRAINT "SimulatorTransaction_valid_outcome"
  CHECK ("amount" > 0 AND "status" IN ('SUCCESSFUL', 'FAILED'));
