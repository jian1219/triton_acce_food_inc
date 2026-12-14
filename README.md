# Triton ACCE Food Inc. — Operations Platform

React 19 + Vite + Tailwind CSS v4, backed by Supabase. An upgraded, more secure copy of `tafi_system`.

## Run
```
npm install
npm run dev
```

## Links
| Path | Who | Notes |
|---|---|---|
| `/` | Everyone | Portal |
| `/login` | Super Admin, TAFI Admin, Branch Admin, Accountant, Owner | One sign-in; opens the right workspace |
| `/control` | Super Admin | Accounts, branches, devices, sessions, audit log |
| `/attendance` | Branch tablet (attendance device account) | Face recognition attendance; installable app |
| `/scanner` | Cellphone (scanner device account) | Camera stock scan IN / OUT; installable app. Camera needs **https** |

## Security model
- Everyone signs in with **Supabase Auth**. `public.app_user` links each user to a role (and branch).
- Role session tables live in the `private` schema. The views with the old names only show a session
  to the user who owns it, while the account is active, and, for device accounts, only inside the
  few functions that device may call (`private.device_scope_rpc`).
- No database function is callable without signing in (except the employee mobile app's, for now).
- Sessions end after 12 hours, when the Super Admin disables an account, resets a password or signs it out.

## Database
```
npm run db -- tables | describe <table> | query "<sql>" | snapshot | status
npm run db -- new <name>        # new migration in supabase/migrations
npm run db -- migrate           # dry run; add --yes to apply
npm run test:security           # end-to-end security checks against the live project
```
`SUPABASE_DB_URL` in `.env` is server-only and must never get a `VITE_` prefix.
