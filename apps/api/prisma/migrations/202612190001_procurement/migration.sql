-- CreateEnum
CREATE TYPE "SupplierStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "CatalogueKind" AS ENUM ('PRODUCT', 'SERVICE');

-- CreateEnum
CREATE TYPE "RequisitionStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ApprovalDecision" AS ENUM ('APPROVE', 'REJECT', 'REQUEST_CHANGES');

-- CreateEnum
CREATE TYPE "ApprovalScope" AS ENUM ('DEPARTMENT', 'ORGANIZATION');

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "taxIdentifier" TEXT,
    "paymentTerms" TEXT NOT NULL,
    "categories" TEXT[],
    "contacts" JSONB NOT NULL,
    "addresses" JSONB NOT NULL,
    "status" "SupplierStatus" NOT NULL DEFAULT 'ACTIVE',
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogueItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CatalogueKind" NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "unitPrice" DECIMAL(22,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogueItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogueSupplier" (
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,

    CONSTRAINT "CatalogueSupplier_pkey" PRIMARY KEY ("organizationId","itemId","supplierId")
);

-- CreateTable
CREATE TABLE "DepartmentBudget" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "periodEnd" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "allocated" DECIMAL(22,4) NOT NULL,
    "reserved" DECIMAL(22,4) NOT NULL DEFAULT 0,
    "committed" DECIMAL(22,4) NOT NULL DEFAULT 0,
    "spent" DECIMAL(22,4) NOT NULL DEFAULT 0,

    CONSTRAINT "DepartmentBudget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalWorkflow" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "version" INTEGER NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApprovalWorkflow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApprovalRule" (
    "organizationId" TEXT NOT NULL,
    "workflowId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "scope" "ApprovalScope" NOT NULL,
    "minimum" DECIMAL(22,4) NOT NULL,

    CONSTRAINT "ApprovalRule_pkey" PRIMARY KEY ("organizationId","workflowId","position")
);

-- CreateTable
CREATE TABLE "Requisition" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "requesterName" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "justification" TEXT NOT NULL,
    "deliveryDate" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "total" DECIMAL(22,4) NOT NULL,
    "status" "RequisitionStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "round" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Requisition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RequisitionLine" (
    "organizationId" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(13,3) NOT NULL,
    "unitPrice" DECIMAL(22,4) NOT NULL,
    "total" DECIMAL(22,4) NOT NULL,

    CONSTRAINT "RequisitionLine_pkey" PRIMARY KEY ("organizationId","requisitionId","position")
);

-- CreateTable
CREATE TABLE "ApprovalRun" (
    "organizationId" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "workflowId" TEXT NOT NULL,
    "budgetId" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "amount" DECIMAL(22,4) NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "outcome" "RequisitionStatus",

    CONSTRAINT "ApprovalRun_pkey" PRIMARY KEY ("organizationId","requisitionId","round")
);

-- CreateTable
CREATE TABLE "ApprovalStage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "scope" "ApprovalScope" NOT NULL,
    "openedAt" TIMESTAMP(3),
    "decision" "ApprovalDecision",
    "decidedAt" TIMESTAMP(3),
    "decidedBy" TEXT,
    "decidedByName" TEXT,
    "comment" TEXT,

    CONSTRAINT "ApprovalStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcurementAudit" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProcurementAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcurementOutbox" (
    "organizationId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "requesterId" TEXT,
    "stageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),

    CONSTRAINT "ProcurementOutbox_pkey" PRIMARY KEY ("organizationId","eventId")
);

-- CreateTable
CREATE TABLE "ProcurementNotification" (
    "organizationId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "ProcurementNotification_pkey" PRIMARY KEY ("organizationId","eventId","userId")
);

-- CreateIndex
CREATE INDEX "Supplier_organizationId_archivedAt_status_name_idx" ON "Supplier"("organizationId", "archivedAt", "status", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_organizationId_id_key" ON "Supplier"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_organizationId_nameKey_key" ON "Supplier"("organizationId", "nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_organizationId_taxIdentifier_key" ON "Supplier"("organizationId", "taxIdentifier");

-- CreateIndex
CREATE INDEX "CatalogueItem_organizationId_active_name_idx" ON "CatalogueItem"("organizationId", "active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogueItem_organizationId_id_key" ON "CatalogueItem"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogueItem_organizationId_sku_key" ON "CatalogueItem"("organizationId", "sku");

-- CreateIndex
CREATE INDEX "CatalogueSupplier_organizationId_supplierId_idx" ON "CatalogueSupplier"("organizationId", "supplierId");

-- CreateIndex
CREATE INDEX "DepartmentBudget_organizationId_periodEnd_idx" ON "DepartmentBudget"("organizationId", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "DepartmentBudget_organizationId_id_key" ON "DepartmentBudget"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DepartmentBudget_organizationId_departmentId_currency_perio_key" ON "DepartmentBudget"("organizationId", "departmentId", "currency", "periodStart");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalWorkflow_organizationId_id_key" ON "ApprovalWorkflow"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalWorkflow_organizationId_departmentId_currency_versi_key" ON "ApprovalWorkflow"("organizationId", "departmentId", "currency", "version");

-- CreateIndex
CREATE INDEX "Requisition_organizationId_requesterId_createdAt_idx" ON "Requisition"("organizationId", "requesterId", "createdAt");

-- CreateIndex
CREATE INDEX "Requisition_organizationId_status_createdAt_idx" ON "Requisition"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Requisition_organizationId_departmentId_idx" ON "Requisition"("organizationId", "departmentId");

-- CreateIndex
CREATE INDEX "Requisition_organizationId_supplierId_idx" ON "Requisition"("organizationId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "Requisition_organizationId_id_key" ON "Requisition"("organizationId", "id");

-- CreateIndex
CREATE INDEX "RequisitionLine_organizationId_itemId_idx" ON "RequisitionLine"("organizationId", "itemId");

-- CreateIndex
CREATE INDEX "ApprovalRun_organizationId_workflowId_idx" ON "ApprovalRun"("organizationId", "workflowId");

-- CreateIndex
CREATE INDEX "ApprovalRun_organizationId_budgetId_idx" ON "ApprovalRun"("organizationId", "budgetId");

-- CreateIndex
CREATE INDEX "ApprovalStage_organizationId_role_decision_openedAt_idx" ON "ApprovalStage"("organizationId", "role", "decision", "openedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalStage_organizationId_id_key" ON "ApprovalStage"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalStage_organizationId_requisitionId_round_position_key" ON "ApprovalStage"("organizationId", "requisitionId", "round", "position");

-- CreateIndex
CREATE INDEX "ProcurementAudit_organizationId_entity_entityId_createdAt_idx" ON "ProcurementAudit"("organizationId", "entity", "entityId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProcurementAudit_organizationId_id_key" ON "ProcurementAudit"("organizationId", "id");

-- CreateIndex
CREATE INDEX "ProcurementOutbox_deliveredAt_createdAt_idx" ON "ProcurementOutbox"("deliveredAt", "createdAt");

-- CreateIndex
CREATE INDEX "ProcurementOutbox_organizationId_stageId_idx" ON "ProcurementOutbox"("organizationId", "stageId");

-- CreateIndex
CREATE INDEX "ProcurementNotification_organizationId_userId_createdAt_idx" ON "ProcurementNotification"("organizationId", "userId", "createdAt");

-- AddForeignKey
ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogueItem" ADD CONSTRAINT "CatalogueItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogueSupplier" ADD CONSTRAINT "CatalogueSupplier_organizationId_itemId_fkey" FOREIGN KEY ("organizationId", "itemId") REFERENCES "CatalogueItem"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CatalogueSupplier" ADD CONSTRAINT "CatalogueSupplier_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "Supplier"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepartmentBudget" ADD CONSTRAINT "DepartmentBudget_organizationId_departmentId_fkey" FOREIGN KEY ("organizationId", "departmentId") REFERENCES "Department"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalWorkflow" ADD CONSTRAINT "ApprovalWorkflow_organizationId_departmentId_fkey" FOREIGN KEY ("organizationId", "departmentId") REFERENCES "Department"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRule" ADD CONSTRAINT "ApprovalRule_organizationId_workflowId_fkey" FOREIGN KEY ("organizationId", "workflowId") REFERENCES "ApprovalWorkflow"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Requisition" ADD CONSTRAINT "Requisition_organizationId_departmentId_fkey" FOREIGN KEY ("organizationId", "departmentId") REFERENCES "Department"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Requisition" ADD CONSTRAINT "Requisition_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "Supplier"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequisitionLine" ADD CONSTRAINT "RequisitionLine_organizationId_requisitionId_fkey" FOREIGN KEY ("organizationId", "requisitionId") REFERENCES "Requisition"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RequisitionLine" ADD CONSTRAINT "RequisitionLine_organizationId_itemId_fkey" FOREIGN KEY ("organizationId", "itemId") REFERENCES "CatalogueItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRun" ADD CONSTRAINT "ApprovalRun_organizationId_requisitionId_fkey" FOREIGN KEY ("organizationId", "requisitionId") REFERENCES "Requisition"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRun" ADD CONSTRAINT "ApprovalRun_organizationId_workflowId_fkey" FOREIGN KEY ("organizationId", "workflowId") REFERENCES "ApprovalWorkflow"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalRun" ADD CONSTRAINT "ApprovalRun_organizationId_budgetId_fkey" FOREIGN KEY ("organizationId", "budgetId") REFERENCES "DepartmentBudget"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApprovalStage" ADD CONSTRAINT "ApprovalStage_organizationId_requisitionId_round_fkey" FOREIGN KEY ("organizationId", "requisitionId", "round") REFERENCES "ApprovalRun"("organizationId", "requisitionId", "round") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcurementAudit" ADD CONSTRAINT "ProcurementAudit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcurementOutbox" ADD CONSTRAINT "ProcurementOutbox_organizationId_eventId_fkey" FOREIGN KEY ("organizationId", "eventId") REFERENCES "ProcurementAudit"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcurementOutbox" ADD CONSTRAINT "ProcurementOutbox_organizationId_stageId_fkey" FOREIGN KEY ("organizationId", "stageId") REFERENCES "ApprovalStage"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcurementNotification" ADD CONSTRAINT "ProcurementNotification_organizationId_eventId_fkey" FOREIGN KEY ("organizationId", "eventId") REFERENCES "ProcurementOutbox"("organizationId", "eventId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Financial invariants are also enforced for writes outside the HTTP API.
ALTER TABLE "DepartmentBudget"
  ADD CONSTRAINT "DepartmentBudget_valid_period" CHECK ("periodStart" <= "periodEnd"),
  ADD CONSTRAINT "DepartmentBudget_valid_balances" CHECK (
    "reserved" >= 0 AND "committed" >= 0 AND "spent" >= 0
    AND "allocated" >= "reserved" + "committed" + "spent"
  );
ALTER TABLE "CatalogueItem"
  ADD CONSTRAINT "CatalogueItem_nonnegative_price" CHECK ("unitPrice" >= 0);
ALTER TABLE "RequisitionLine"
  ADD CONSTRAINT "RequisitionLine_valid_amounts" CHECK ("quantity" > 0 AND "unitPrice" >= 0 AND "total" >= 0);
ALTER TABLE "ApprovalRule"
  ADD CONSTRAINT "ApprovalRule_nonnegative_minimum" CHECK ("minimum" >= 0);
ALTER TABLE "ApprovalRun"
  ADD CONSTRAINT "ApprovalRun_valid_resolution" CHECK (
    "amount" > 0 AND (("resolvedAt" IS NULL AND "outcome" IS NULL) OR
    ("resolvedAt" IS NOT NULL AND "outcome" IS NOT NULL AND "outcome" IN ('APPROVED', 'REJECTED', 'CHANGES_REQUESTED', 'CANCELLED')))
  );
ALTER TABLE "ApprovalStage"
  ADD CONSTRAINT "ApprovalStage_valid_decision" CHECK (
    ("decision" IS NULL AND "decidedAt" IS NULL AND "decidedBy" IS NULL AND "decidedByName" IS NULL) OR
    ("decision" IS NOT NULL AND "openedAt" IS NOT NULL AND "decidedAt" IS NOT NULL AND "decidedBy" IS NOT NULL AND "decidedByName" IS NOT NULL)
  );
