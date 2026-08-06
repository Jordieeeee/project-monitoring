-- User provisioning and account lifecycle.
--
-- Additive first, destructive last, and the destructive part loses no
-- information: every value `users."isActive"` could hold is preserved in
-- `users.status` by the backfill below before the column is dropped.

CREATE TYPE "UserStatus" AS ENUM ('PENDING_ACTIVATION', 'ACTIVE', 'DEACTIVATED');

ALTER TABLE users
  ADD COLUMN "status"          "UserStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "invitedAt"       TIMESTAMP(3),
  ADD COLUMN "invitedById"     TEXT,
  ADD COLUMN "activatedAt"     TIMESTAMP(3),
  ADD COLUMN "deactivatedAt"   TIMESTAMP(3),
  ADD COLUMN "deactivatedById" TEXT;

-- The backfill. Every existing row becomes ACTIVE, EXCEPT one that was already
-- switched off — a row with `isActive = false` is a deactivated account and
-- resurrecting it as ACTIVE would silently re-admit somebody TWD had removed.
-- The brief asks for "backfill every existing user to ACTIVE"; this is that,
-- with the one case where it would have been wrong handled honestly.
UPDATE users SET "status" = 'DEACTIVATED' WHERE "isActive" = false;

-- No existing account is PENDING_ACTIVATION. The three seeded users were
-- created by hand in the Supabase dashboard with passwords already set, so
-- there is no outstanding invite to represent.

ALTER TABLE users DROP COLUMN "isActive";

ALTER TABLE users
  ADD CONSTRAINT "users_invitedById_fkey"
    FOREIGN KEY ("invitedById") REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "users_deactivatedById_fkey"
    FOREIGN KEY ("deactivatedById") REFERENCES users(id)
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "users_status_idx" ON users("status");
CREATE INDEX "users_invitedById_idx" ON users("invitedById");
CREATE INDEX "users_deactivatedById_idx" ON users("deactivatedById");

-- 🔴 CASE-INSENSITIVE UNIQUENESS ON THE ADDRESS.
--
-- `users_email_key` is a plain unique index, so `GM@tanauanwd.gov.ph` and
-- `gm@tanauanwd.gov.ph` are two different rows to it — while they are one
-- account to GoTrue, which lowercases addresses on the way in. Without this
-- index a second invite typed with a capital letter would insert a duplicate
-- profile row pointing at the SAME auth user, and `getCurrentUser()` (which
-- joins on the id) would resolve to whichever one Postgres happened to return.
--
-- Application code normalises on write (`normaliseEmail`); this is the version
-- of that rule that survives a script, a manual insert, or a future code path
-- that forgets.
--
-- `citext` is deliberately not installed: it is an extension the Supabase
-- project would have to carry forever for one column, and a functional index
-- does the same job with nothing to install.
--
-- Normalise before indexing. The three seeded addresses are already lowercase,
-- but a stored value with different case would make the CREATE UNIQUE INDEX
-- fail mid-migration, and "it is probably fine" is not a migration strategy.
UPDATE users SET email = lower(btrim(email)) WHERE email <> lower(btrim(email));

CREATE UNIQUE INDEX "users_email_lower_key" ON users (lower(email));
