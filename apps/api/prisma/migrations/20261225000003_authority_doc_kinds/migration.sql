-- CTG One signing_authority_scope.doc_kind: the kinds of document a grant covers; empty keeps today's meaning, every kind.
ALTER TABLE "signing_authority" ADD COLUMN "doc_kinds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
