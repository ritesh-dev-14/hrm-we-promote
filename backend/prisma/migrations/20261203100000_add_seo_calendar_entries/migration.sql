CREATE TABLE "SeoCalendarEntry" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeoCalendarEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SeoCalendarEntry_projectId_date_key"
ON "SeoCalendarEntry"("projectId", "date");

CREATE INDEX "SeoCalendarEntry_date_idx"
ON "SeoCalendarEntry"("date");

ALTER TABLE "SeoCalendarEntry"
ADD CONSTRAINT "SeoCalendarEntry_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SeoCalendarEntry"
ADD CONSTRAINT "SeoCalendarEntry_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
