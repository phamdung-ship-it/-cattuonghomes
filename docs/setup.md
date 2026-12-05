# Setup

The one-time steps, in order. Each says who does it and how to check it worked.

## 1. Developer machine

| Step | Command | Check |
|---|---|---|
| Node ≥ 22.12, Docker running | `node -v`, `docker info` | versions print |
| Install | `npm install` | `npm audit` reports 0 |
| Local database | `npm run db:up` | `docker ps` shows `erp-for-home-db-1` on :5440 |
| Test database (once) | `docker exec erp-for-home-db-1 psql -U home -d erp_for_home -c "create database erp_for_home_test"` | — |
| Env files | `cp apps/api/.env.example apps/api/.env`, `cp apps/web/.env.example apps/web/.env.local`; fill `AUTH_PRIVATE_KEY` (command in the file) and `SEED_ADMIN_PASSWORD` | — |
| Schema and seed | `cd apps/api && npx prisma migrate deploy && npm run seed` | prints `positions: 18` |
| Run | `npm run dev` | http://localhost:3041 → sign in as `admin`, asked to change the password |
| Two local copies (optional) | create `erp_for_home_dev` once (command at the top of `scripts/local-dev.sh`), then run `scripts/local-test.sh` and `scripts/local-dev.sh` | test copy: a build on http://localhost:3041 against `erp_for_home`; development: http://localhost:3051 against `erp_for_home_dev`. A half-finished change never breaks what is being tested; rebuild the test copy when a batch is done (`--no-build` serves the last build) |
| Tests | `npm test` | all green |
| Stop | Ctrl-C, then `npm run db:down` | `lsof -i :3040 -i :3041` empty |

## 2. Repository

GitHub `phamdung-ship-it/-cattuonghomes`. Branches and how a change travels are in README.md
(«Nhánh và quy trình đưa code»).

## 3. Deployment

CI/CD, images and the server are DevOps's. The environment each app needs is in
`apps/api/.env.example` and `apps/web/.env.example`. On every release, before the new api starts:
`npx prisma migrate deploy`, then `npm run seed` (adds missing positions, cost groups and approval
rules; never overwrites edits).

The inbox takes `.zip` archives up to 2 GB (`POST /intake/:project/archive`), so the proxy in front of
the api needs `client_max_body_size 2g` and a read timeout of several minutes on that path. Without
an AI key papers wait in the queue and nothing else breaks. The key can be set on the web («Cấu hình AI», HOME-ADM-04):
it is tried before it is kept, stored sealed with `AUTH_PRIVATE_KEY`, and wins over `OPENAI_API_KEY`, which stays the fallback.

## 4. First data on the server

1. The first deploy runs the migrations and the seed, which creates the admin from `env/api.env`.
2. Sign in as admin, change the password.
3. Catalogues: copy the QLDA Excel folder to the server, run
   `docker compose run --rm -v <folder>:/qlda:ro api npm run import:qlda -- /qlda`, hand
   its report to HOME-PMO-04, then delete the copy. It also creates the investors as legal entities.
4. Papers the Khối already holds: `npm run intake:folder -- <project> <folder> [--batch 100] [--workers 4]`
   drops them into the project's inbox batch by batch and reads them; it skips content the project already has.
5. Trial accounts of the walkthrough (one per position, password in `scripts/trial-accounts.ts`): `npm run accounts:trial`. Replace them with the real people of the 18 positions once the Khối names them.
6. Đại Hưng Phát's plan and records: `npm run load:dhp -- <03_Danh-muc-cong-viec-Phong-QLDA.xlsx>`.
7. «Dự án mẫu» (code 99, sample data so every project screen has something to show while the real projects
   have not broken ground): `npm run load:sample -- <same workbook>` (plan with T1 in June 2023, so today is
   about T42; progress, site diary, contacts, weekly reports), then `node scripts/sample-site.mjs <API URL>`
   (drawings, acceptance, a non-conformity, payment claims on the lots still being built, filed papers), then
   `node scripts/sample-flow.mjs <API URL>` (lot G09 from the decision approving it to the decision approving its
   final account, and the social-housing sale price: the PDFs in `scripts/sample-docs/` go through the inbox and
   are filed by the trial accounts). All three run again rebuild the project. The PDFs are rendered from
   `scripts/sample-docs/*.mjs` by `make-pdfs.mjs` (needs Playwright; see the file).
8. Sales, Pháp chế and internal control sample data (after step 5; sales go on «Dự án mẫu»):
   `node scripts/sample-office-sales.mjs <API URL>` — templates and clauses, contract reviews, licences, duties, law
   changes, cases; a price round, units, deals from signed-and-late to held, receipts, CRM, marketing, tickets; risks,
   the year's plan, checks, findings, actions and a pending seat-rights change. Parts already there are skipped.
9. Finance sample data (after step 5): `node scripts/sample-office-finance.mjs <API URL>` — project and operating
   budgets, spending requests paid by bank order, a credit line and a term loan, guarantees, the cash plan, MISA debts,
   a statement to a contractor, month reports. Run it before the sales script so the anomaly scan has spending to read.
10. Operations sample data (after step 5 and `sample-site.mjs`): `node scripts/sample-office-ops.mjs <API URL>` — staff
   files, pay profiles, three KPI quarters, hiring with probation and one leaver, leave and punches, September paid and
   October payroll waiting for BOD-01, the competency round, training, work plans, meetings, assets and car trips,
   office purchases, letters, staff and weekly executive reports. Parts already there are skipped.
11. Projects shown: only active ones appear in pickers and the Khối views; set `project.active = false` to put
   one away without losing its data.

