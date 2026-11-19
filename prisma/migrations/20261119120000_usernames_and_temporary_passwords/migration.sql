-- Usernames and administrator-set temporary passwords (2026-11-19).
--
-- 1. users.username: a short sign-in name. Every existing account gets one
--    derived from the local part of its address, made unique with a numeric
--    suffix where two collide. Uniqueness is case-insensitive, like the email.
-- 2. users."mustChangePassword": set when an administrator chooses a password
--    for someone. The person must replace it before reaching anything else, so
--    nobody keeps working under a password another person knows.

ALTER TABLE users ADD COLUMN username TEXT;
ALTER TABLE users ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

WITH base AS (
  SELECT id,
         COALESCE(NULLIF(left(regexp_replace(lower(split_part(email, '@', 1)), '[^a-z0-9._-]', '', 'g'), 28), ''), 'user') AS stem,
         "createdAt"
  FROM users
), ranked AS (
  SELECT id, stem, row_number() OVER (PARTITION BY stem ORDER BY "createdAt", id) AS n FROM base
)
UPDATE users u
SET username = CASE WHEN r.n = 1 THEN r.stem ELSE r.stem || r.n::text END
FROM ranked r
WHERE r.id = u.id;

ALTER TABLE users ALTER COLUMN username SET NOT NULL;
CREATE UNIQUE INDEX users_username_lower_key ON users (lower(username));
ALTER TABLE users ADD CONSTRAINT username_format CHECK (username ~ '^[a-z0-9][a-z0-9._-]{1,31}$');
