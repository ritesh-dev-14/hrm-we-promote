CREATE TYPE "WorkdayAppealStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "AttendanceWorkdayAppeal" (
    "id" TEXT NOT NULL,
    "attendanceId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "pendingWork" JSONB NOT NULL,
    "status" "WorkdayAppealStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,

    CONSTRAINT "AttendanceWorkdayAppeal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AttendanceWorkdayAppeal_attendanceId_key" ON "AttendanceWorkdayAppeal"("attendanceId");
CREATE INDEX "AttendanceWorkdayAppeal_status_createdAt_idx" ON "AttendanceWorkdayAppeal"("status", "createdAt");

ALTER TABLE "AttendanceWorkdayAppeal"
ADD CONSTRAINT "AttendanceWorkdayAppeal_attendanceId_fkey"
FOREIGN KEY ("attendanceId") REFERENCES "Attendance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AttendanceWorkdayAppeal"
ADD CONSTRAINT "AttendanceWorkdayAppeal_reviewedById_fkey"
FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
