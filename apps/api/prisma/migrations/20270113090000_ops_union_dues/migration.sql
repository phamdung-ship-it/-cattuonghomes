-- Members pay 1% union dues; off by default so no pay changes until HR ticks it.
ALTER TABLE "pay_profile" ADD COLUMN "union_member" BOOLEAN NOT NULL DEFAULT false;
