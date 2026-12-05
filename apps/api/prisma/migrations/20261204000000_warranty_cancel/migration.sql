-- CL-10: a claim the contractor already has is cancelled with a reason, never erased.
ALTER TYPE "WarrantyStatus" ADD VALUE 'CANCELLED';
ALTER TABLE "warranty_claim" ADD COLUMN "cancel_reason" TEXT NOT NULL DEFAULT '';
