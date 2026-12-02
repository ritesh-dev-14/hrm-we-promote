CREATE TABLE "ProjectMonthlyBudget" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectMonthlyBudget_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProjectMonthlyBudget_projectId_year_month_key"
ON "ProjectMonthlyBudget"("projectId", "year", "month");

CREATE INDEX "ProjectMonthlyBudget_year_month_idx"
ON "ProjectMonthlyBudget"("year", "month");

ALTER TABLE "ProjectMonthlyBudget"
ADD CONSTRAINT "ProjectMonthlyBudget_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
