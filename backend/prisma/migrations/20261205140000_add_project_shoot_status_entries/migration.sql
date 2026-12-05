CREATE TABLE "ProjectShootStatus" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "statusDate" DATE NOT NULL,
    "status" TEXT NOT NULL,
    "tentativeShootDate" DATE,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProjectShootStatus_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProjectShootStatus_projectId_statusDate_key"
ON "ProjectShootStatus"("projectId", "statusDate");

CREATE INDEX "ProjectShootStatus_statusDate_idx"
ON "ProjectShootStatus"("statusDate");

ALTER TABLE "ProjectShootStatus"
ADD CONSTRAINT "ProjectShootStatus_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Project"
DROP COLUMN "shootStatus",
DROP COLUMN "tentativeShootDate",
DROP COLUMN "shootStatusReason";
