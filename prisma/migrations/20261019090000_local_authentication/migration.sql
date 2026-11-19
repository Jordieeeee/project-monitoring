-- Local sign-in: replaces Supabase Auth so the application needs no cloud
-- identity service. Additive only. User ids are unchanged (they were the
-- Supabase auth ids), so every foreign key and audit row stays valid.
--
-- Everyone starts with no password: after cut-over each person sets one with a
-- one-time code an administrator issues (account_codes). Supabase's bcrypt
-- hashes are deliberately not imported.

CREATE TYPE "AccountCodePurpose" AS ENUM ('INVITE', 'RESET');

ALTER TABLE "users" ADD COLUMN "passwordHash" TEXT,
ADD COLUMN "passwordChangedAt" TIMESTAMP(3);

-- One signed-in browser. Only the SHA-256 of the cookie token is stored.
CREATE TABLE "user_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_sessions_token_hash_format" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "user_sessions_expiry_after_creation" CHECK ("expiresAt" > "createdAt")
);

-- One-time setup (INVITE) and reset (RESET) codes. Only the SHA-256 is stored.
CREATE TABLE "account_codes" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" "AccountCodePurpose" NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "issuedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_codes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "account_codes_hash_format" CHECK ("codeHash" ~ '^[0-9a-f]{64}$'),
    -- A code is consumed or withdrawn, never both.
    CONSTRAINT "account_codes_single_outcome" CHECK ("usedAt" IS NULL OR "revokedAt" IS NULL)
);

CREATE UNIQUE INDEX "user_sessions_tokenHash_key" ON "user_sessions"("tokenHash");
CREATE INDEX "user_sessions_userId_idx" ON "user_sessions"("userId");
CREATE INDEX "user_sessions_expiresAt_idx" ON "user_sessions"("expiresAt");
CREATE UNIQUE INDEX "account_codes_codeHash_key" ON "account_codes"("codeHash");
CREATE INDEX "account_codes_userId_purpose_idx" ON "account_codes"("userId", "purpose");

-- Sessions are not records: they go with the user. Codes are audited records.
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "account_codes" ADD CONSTRAINT "account_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "account_codes" ADD CONSTRAINT "account_codes_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Same deny-all posture as every other table (20260804080233_enable_rls).
ALTER TABLE "user_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "account_codes" ENABLE ROW LEVEL SECURITY;
