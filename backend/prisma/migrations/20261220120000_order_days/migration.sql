-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "orderDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- AlterTable
ALTER TABLE "order_lists" ADD COLUMN     "deliveryCheckedAt" TIMESTAMP(3),
ADD COLUMN     "dueDate" TEXT;

-- AlterTable
ALTER TABLE "order_list_items" ADD COLUMN     "carriedOver" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "employee_request_lines" ADD COLUMN     "orderItemId" TEXT;

-- CreateIndex
CREATE INDEX "employee_request_lines_orderItemId_idx" ON "employee_request_lines"("orderItemId");

-- AddForeignKey
ALTER TABLE "employee_request_lines" ADD CONSTRAINT "employee_request_lines_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_list_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

