-- QT-KS-02 step 4: when a risk first reached 16 points (or was entered as high); the group report is due 2 days later.
ALTER TABLE "risk" ADD COLUMN "high_since" TIMESTAMP(3);
