-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InventoryOperationKind" AS ENUM ('RECEIPT', 'TRANSFER', 'ADJUSTMENT');

-- AlterTable
ALTER TABLE "CatalogueItem" ADD COLUMN     "stockTracked" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ProcurementOutbox" ADD COLUMN     "audience" "Role"[] DEFAULT ARRAY[]::"Role"[];

-- CreateTable
CREATE TABLE "Warehouse" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Warehouse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderCounter" (
    "organizationId" TEXT NOT NULL,
    "lastNumber" INTEGER NOT NULL,

    CONSTRAINT "PurchaseOrderCounter_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "supplierId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "issuerName" TEXT NOT NULL,
    "supplierName" TEXT NOT NULL,
    "paymentTerms" TEXT NOT NULL,
    "shipToName" TEXT NOT NULL,
    "shipToAddress" TEXT NOT NULL,
    "departmentName" TEXT NOT NULL,
    "deliveryDate" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "total" DECIMAL(22,4) NOT NULL,
    "receivedValue" DECIMAL(22,4) NOT NULL DEFAULT 0,
    "releasedValue" DECIMAL(22,4) NOT NULL DEFAULT 0,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedAt" TIMESTAMP(3),

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderLine" (
    "organizationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "stockTracked" BOOLEAN NOT NULL,
    "quantity" DECIMAL(13,3) NOT NULL,
    "unitPrice" DECIMAL(22,4) NOT NULL,
    "total" DECIMAL(22,4) NOT NULL,
    "accepted" DECIMAL(13,3) NOT NULL DEFAULT 0,
    "damaged" DECIMAL(13,3) NOT NULL DEFAULT 0,
    "rejected" DECIMAL(13,3) NOT NULL DEFAULT 0,

    CONSTRAINT "PurchaseOrderLine_pkey" PRIMARY KEY ("organizationId","orderId","position")
);

-- CreateTable
CREATE TABLE "GoodsReceipt" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "warehouseName" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "referenceKey" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "receiptDate" DATE NOT NULL,
    "notes" TEXT NOT NULL,
    "receivedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GoodsReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoodsReceiptLine" (
    "organizationId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "accepted" DECIMAL(13,3) NOT NULL,
    "damaged" DECIMAL(13,3) NOT NULL,
    "rejected" DECIMAL(13,3) NOT NULL,

    CONSTRAINT "GoodsReceiptLine_pkey" PRIMARY KEY ("organizationId","orderId","receiptId","position")
);

-- CreateTable
CREATE TABLE "StockBalance" (
    "organizationId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" DECIMAL(16,3) NOT NULL DEFAULT 0,
    "threshold" DECIMAL(16,3),
    "low" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "StockBalance_pkey" PRIMARY KEY ("organizationId","warehouseId","itemId")
);

-- CreateTable
CREATE TABLE "InventoryOperation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "InventoryOperationKind" NOT NULL,
    "requestKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "receiptId" TEXT,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "organizationId" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "delta" DECIMAL(16,3) NOT NULL,
    "balanceAfter" DECIMAL(16,3) NOT NULL,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("organizationId","operationId","warehouseId","itemId")
);

-- CreateIndex
CREATE INDEX "Warehouse_organizationId_active_name_idx" ON "Warehouse"("organizationId", "active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_organizationId_id_key" ON "Warehouse"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Warehouse_organizationId_code_key" ON "Warehouse"("organizationId", "code");

-- CreateIndex
CREATE INDEX "PurchaseOrder_organizationId_supplierId_createdAt_idx" ON "PurchaseOrder"("organizationId", "supplierId", "createdAt");

-- CreateIndex
CREATE INDEX "PurchaseOrder_organizationId_warehouseId_idx" ON "PurchaseOrder"("organizationId", "warehouseId");

-- CreateIndex
CREATE INDEX "PurchaseOrder_organizationId_status_createdAt_idx" ON "PurchaseOrder"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_organizationId_id_key" ON "PurchaseOrder"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_organizationId_requisitionId_key" ON "PurchaseOrder"("organizationId", "requisitionId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_organizationId_requisitionId_round_key" ON "PurchaseOrder"("organizationId", "requisitionId", "round");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseOrder_organizationId_number_key" ON "PurchaseOrder"("organizationId", "number");

-- CreateIndex
CREATE INDEX "PurchaseOrderLine_organizationId_itemId_idx" ON "PurchaseOrderLine"("organizationId", "itemId");

-- CreateIndex
CREATE INDEX "GoodsReceipt_organizationId_warehouseId_idx" ON "GoodsReceipt"("organizationId", "warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "GoodsReceipt_organizationId_id_key" ON "GoodsReceipt"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GoodsReceipt_organizationId_orderId_id_key" ON "GoodsReceipt"("organizationId", "orderId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "GoodsReceipt_organizationId_orderId_referenceKey_key" ON "GoodsReceipt"("organizationId", "orderId", "referenceKey");

-- CreateIndex
CREATE UNIQUE INDEX "GoodsReceipt_organizationId_orderId_requestKey_key" ON "GoodsReceipt"("organizationId", "orderId", "requestKey");

-- CreateIndex
CREATE INDEX "GoodsReceiptLine_organizationId_orderId_position_idx" ON "GoodsReceiptLine"("organizationId", "orderId", "position");

-- CreateIndex
CREATE INDEX "StockBalance_organizationId_itemId_idx" ON "StockBalance"("organizationId", "itemId");

-- CreateIndex
CREATE INDEX "StockBalance_organizationId_low_idx" ON "StockBalance"("organizationId", "low");

-- CreateIndex
CREATE INDEX "InventoryOperation_organizationId_createdAt_idx" ON "InventoryOperation"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryOperation_organizationId_id_key" ON "InventoryOperation"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryOperation_organizationId_requestKey_key" ON "InventoryOperation"("organizationId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryOperation_organizationId_receiptId_key" ON "InventoryOperation"("organizationId", "receiptId");

-- CreateIndex
CREATE INDEX "StockMovement_organizationId_warehouseId_itemId_idx" ON "StockMovement"("organizationId", "warehouseId", "itemId");

-- AddForeignKey
ALTER TABLE "Warehouse" ADD CONSTRAINT "Warehouse_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderCounter" ADD CONSTRAINT "PurchaseOrderCounter_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_organizationId_requisitionId_round_fkey" FOREIGN KEY ("organizationId", "requisitionId", "round") REFERENCES "ApprovalRun"("organizationId", "requisitionId", "round") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_organizationId_supplierId_fkey" FOREIGN KEY ("organizationId", "supplierId") REFERENCES "Supplier"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "Warehouse"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "PurchaseOrder"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_organizationId_itemId_fkey" FOREIGN KEY ("organizationId", "itemId") REFERENCES "CatalogueItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_organizationId_orderId_fkey" FOREIGN KEY ("organizationId", "orderId") REFERENCES "PurchaseOrder"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceipt" ADD CONSTRAINT "GoodsReceipt_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "Warehouse"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT "GoodsReceiptLine_organizationId_orderId_receiptId_fkey" FOREIGN KEY ("organizationId", "orderId", "receiptId") REFERENCES "GoodsReceipt"("organizationId", "orderId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT "GoodsReceiptLine_organizationId_orderId_position_fkey" FOREIGN KEY ("organizationId", "orderId", "position") REFERENCES "PurchaseOrderLine"("organizationId", "orderId", "position") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_organizationId_warehouseId_fkey" FOREIGN KEY ("organizationId", "warehouseId") REFERENCES "Warehouse"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_organizationId_itemId_fkey" FOREIGN KEY ("organizationId", "itemId") REFERENCES "CatalogueItem"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryOperation" ADD CONSTRAINT "InventoryOperation_organizationId_receiptId_fkey" FOREIGN KEY ("organizationId", "receiptId") REFERENCES "GoodsReceipt"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_organizationId_operationId_fkey" FOREIGN KEY ("organizationId", "operationId") REFERENCES "InventoryOperation"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_organizationId_warehouseId_itemId_fkey" FOREIGN KEY ("organizationId", "warehouseId", "itemId") REFERENCES "StockBalance"("organizationId", "warehouseId", "itemId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CatalogueItem" ADD CONSTRAINT "CatalogueItem_physical_stock" CHECK (NOT "stockTracked" OR "kind" = 'PRODUCT');
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_valid_amounts" CHECK (
  "total" > 0 AND "receivedValue" >= 0 AND "releasedValue" >= 0 AND "receivedValue" + "releasedValue" <= "total"
);
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_valid_quantities" CHECK (
  "quantity" > 0 AND "unitPrice" >= 0 AND "total" >= 0 AND "accepted" >= 0 AND "damaged" >= 0 AND "rejected" >= 0
  AND "accepted" + "damaged" + "rejected" <= "quantity"
);
ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT "GoodsReceiptLine_valid_quantities" CHECK (
  "accepted" >= 0 AND "damaged" >= 0 AND "rejected" >= 0 AND "accepted" + "damaged" + "rejected" > 0
);
ALTER TABLE "StockBalance" ADD CONSTRAINT "StockBalance_valid_quantities" CHECK (
  "quantity" >= 0 AND ("threshold" IS NULL OR "threshold" >= 0) AND "low" = COALESCE("quantity" < "threshold", false)
);
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_valid_quantities" CHECK ("delta" <> 0 AND "balanceAfter" >= 0);
