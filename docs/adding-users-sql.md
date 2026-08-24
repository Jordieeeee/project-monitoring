# Adding a user from the Supabase SQL editor

The supported path is `/users` in the app (module 7): it does the dual write, throttles
resends and writes an `ActivityLog` row. **Use it when it works.** Right now it does not
end-to-end, because custom SMTP is not configured (CLAUDE.md §4, NOT STARTED) — the
invitation email never arrives, so the invited person can never set a password.

This file is the fallback for that situation only. It creates an account that can sign in
immediately, with a password you hand over out of band.

---

## What an account actually is here

Two rows in two schemas, joined by one id:

| Row | Holds | Written by |
|---|---|---|
| `auth.users` | the **address people type** and the bcrypt password | GoTrue |
| `public.users` | org, role, status, display name | Prisma |
| `auth.identities` | the email/password identity | GoTrue |

`public.users.id` is the `auth.users.id` — **it has no `@default`, you set it explicitly.**
`getCurrentUser()` joins on that id and never on the address, which is exactly how the
seeded accounts drifted (CLAUDE.md §4 — three accounts whose two email columns disagree).
Write the same lowercase address into both columns and the drift never starts.

`auth.identities` is not optional. Without it some GoTrue flows treat the account as having
no linked provider.

---

## The script

Supabase SQL editor → New query → paste → Run. Edit the three values at the top.

```sql
do $$
declare
  -- Tanauan Water District. SLW is '6347f21e-6dff-4b15-8102-9961646a28dd'.
  -- Must match the role: ADMIN/GM/TWD_VIEWER are TWD, SLW_SUBMITTER is SLW.
  v_org  text := '8ba8c998-dca5-4e94-8aa0-aac30a7fbcc9';
  v_role text := 'ADMIN';
  v_pass text := '<a temporary password — never commit the real one>';
  v_id   uuid;
  r      record;
begin
  for r in
    select * from (values
      ('someone@example.gov.ph', 'Their Full Name')
    ) as t(email, full_name)
  loop
    -- Idempotent: re-running never inserts a duplicate.
    if exists (select 1 from auth.users where email = r.email) then
      raise notice 'skipped, already exists: %', r.email;
      continue;
    end if;

    v_id := gen_random_uuid();

    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data,
      confirmation_token, recovery_token, email_change, email_change_token_new
    ) values (
      '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
      r.email, extensions.crypt(v_pass, extensions.gen_salt('bf')),
      now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('email_verified', true, 'name', r.full_name),
      '', '', '', ''
    );

    insert into auth.identities (
      id, user_id, provider_id, provider, identity_data,
      last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), v_id, v_id::text, 'email',
      jsonb_build_object('sub', v_id::text, 'email', r.email,
                         'email_verified', true, 'phone_verified', false),
      null, now(), now()
    );

    insert into public.users (id, "orgId", name, email, role, status,
                              "createdAt", "activatedAt")
    values (v_id::text, v_org, r.full_name, lower(trim(r.email)),
            v_role::"UserRole", 'ACTIVE', now(), now());

    raise notice 'created % as %', r.email, v_id;
  end loop;
end $$;
```

Add more people by adding rows to the `values` list. Everything inside `do $$ … $$` is one
transaction, so a failure on the third person rolls back the first two as well.

### Why each awkward bit is there

- **`extensions.crypt` / `extensions.gen_salt`, not bare `crypt`.** `pgcrypto` is installed
  in the `extensions` schema on this project, which is not on the SQL editor's `search_path`.
  Unqualified calls fail with *function does not exist*.
- **`gen_salt('bf')`** — bcrypt. GoTrue verifies `$2a$`; an md5 or sha hash stores fine and
  then rejects every sign-in with no useful error.
- **`v_id::text`** — `public.users.id` is `text` (Prisma `String`), `auth.users.id` is
  `uuid`. Any join between them needs the cast; so does the insert.
- **`v_role::"UserRole"`** — the enum type name is quoted and case-sensitive.
- **The four `''` token columns** — `confirmation_token`, `recovery_token`, `email_change`,
  `email_change_token_new`. Some GoTrue versions scan these into non-nullable Go strings and
  error on `NULL` during sign-in. Empty string is what GoTrue itself writes.
- **`email_confirmed_at := now()`** — skips the confirmation email, which is the whole point
  given SMTP is down.
- **`lower(trim(...))` on the profile email** — there is a unique index on `lower(email)`
  (migration `20260806120000_user_provisioning`). Inserting `Foo@x.com` when `foo@x.com`
  exists fails there, deliberately.
- **camelCase columns are quoted.** `"orgId"`, `"createdAt"`, `"activatedAt"`. Unquoted,
  Postgres folds them to lowercase and cannot find the column.
- **`activatedAt := now()`** — the account has a password, so it is genuinely activated.
  Leaving it null makes a later reactivation restore it to `PENDING_ACTIVATION`, locking out
  someone who does have a password.

## Verify

```sql
select u.name, u.email as profile_email, a.email as auth_email, u.role, u.status,
       o.type as org,
       (a.encrypted_password is not null) as has_password,
       (a.email_confirmed_at is not null) as confirmed,
       (i.id is not null)                 as has_identity
from public.users u
join auth.users a on a.id::text = u.id
join public.organizations o on o.id = u."orgId"
left join auth.identities i on i.user_id = a.id and i.provider = 'email'
order by u."createdAt" desc;
```

`profile_email` and `auth_email` must match on every row. Where they do not, the `auth`
one is the address that actually signs in.

## What this path gives up

- **No `ActivityLog` row.** CLAUDE.md §7.4 requires every state change to be audited, and a
  raw insert writes nothing — the register will not show who created this account or when.
  Not fixable from SQL in any meaningful way, since there is no acting user to attribute it
  to. It is the main reason to prefer `/users` once SMTP exists.
- **A shared secret in transit.** You now know the person's password. Have them change it at
  `/forgot-password` once SMTP is configured. §7.6 (no shared accounts) is not violated —
  each person still has their own row — but the credential is not private until they rotate
  it.
- **No last-admin guard, no role matrix.** Nothing stops this script from creating a role
  the actor would not be allowed to issue through the app.

## Undoing one

```sql
-- children first: public.users FKs are ON DELETE RESTRICT
delete from public.users   where email = 'someone@example.gov.ph';
delete from auth.users     where email = 'someone@example.gov.ph';  -- cascades to identities
```

Only safe for an account that has not yet created a project, filed a report or uploaded an
attachment. If it has, **deactivate instead** — `/users`, or
`update public.users set status = 'DEACTIVATED' where …`. Nothing in this system is
hard-deleted (§6).
