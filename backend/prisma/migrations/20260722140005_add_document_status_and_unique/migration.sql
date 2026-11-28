/*
  Warnings:

  - A unique constraint covering the columns `[name]` on the table `Document` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'Processing';

-- CreateIndex
CREATE UNIQUE INDEX "Document_name_key" ON "Document"("name");
