-- Keep the birth details entered for each consultation separate from customer profile data.
ALTER TABLE "consultation_bookings"
  ADD COLUMN "submittedBirthDate" TEXT,
  ADD COLUMN "submittedBirthTime" TEXT,
  ADD COLUMN "submittedBirthPlace" TEXT;
