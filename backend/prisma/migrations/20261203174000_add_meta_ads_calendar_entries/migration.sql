CREATE TABLE "MetaAdsCalendarEntry" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaAdsCalendarEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MetaAdsCalendarEntry_projectId_date_key"
ON "MetaAdsCalendarEntry"("projectId", "date");

CREATE INDEX "MetaAdsCalendarEntry_date_idx"
ON "MetaAdsCalendarEntry"("date");

ALTER TABLE "MetaAdsCalendarEntry"
ADD CONSTRAINT "MetaAdsCalendarEntry_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MetaAdsCalendarEntry"
ADD CONSTRAINT "MetaAdsCalendarEntry_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
