CREATE TABLE "WeeklyVoiceCalendarEntry" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeeklyVoiceCalendarEntry_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WeeklyVoiceCalendarEntry_projectId_date_key"
ON "WeeklyVoiceCalendarEntry"("projectId", "date");

CREATE INDEX "WeeklyVoiceCalendarEntry_date_idx"
ON "WeeklyVoiceCalendarEntry"("date");

ALTER TABLE "WeeklyVoiceCalendarEntry"
ADD CONSTRAINT "WeeklyVoiceCalendarEntry_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "WeeklyVoiceCalendarEntry"
ADD CONSTRAINT "WeeklyVoiceCalendarEntry_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "WeeklyVoiceReport"
ADD COLUMN "scheduledDate" DATE;
