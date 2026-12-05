# How a feature is built

Every screen is built the same way, so the app stays one app as it grows. Copy the reference
screens: `tai-khoan` (catalogue with actions) and `vi-tri` (a record with child rows).

## Folders

| Where | What |
|---|---|
| `apps/api/src/<feature>/<feature>.controller.ts` | Endpoints, DTOs and Prisma calls. Add a `*.service.ts` only for logic two controllers share or a test needs alone. |
| `apps/api/src/<feature>/*.spec.ts` | Unit tests for pure logic. |
| `apps/api/test/<area>.e2e.spec.ts` | One e2e file per area, using `test/harness.ts`. |
| `apps/web/src/app/(app)/<route>/page.tsx` | Server component: `pageFor(perm)`, then the screen. |
| `apps/web/src/app/(app)/<route>/<feature>-screen.tsx` | Client component: list, sheet, form. |

A subsystem gets a folder per area (`apps/api/src/finance/payment-requests/`), never a single
controller for the whole subsystem.

## API rules

1. **Lists are paged.** `paged(findMany({ ...pageArgs(q, sortable, fallback) }), count())` returns
   `{ items, total }`, at most 100 rows a page. Search uses a `search` column holding
   `searchText(...)` and `searchWhere(q.q)`. Filters are query params, several values comma
   separated (`?status=ACTIVE,DISABLED`), parsed with `listParam`.
2. **Every resource has the full set**: `GET` list, `POST` create, `PATCH /:id` update,
   `DELETE /:id` delete. If a record cannot be deleted once used, the API says why (409) and the
   screen offers the alternative: «Ngưng dùng», «Khoá», an end date, «Thu hồi».
3. **Writes go through `friendlyWriteError`**, which turns duplicate keys, missing rows and rows
   still in use into 409/404 messages in Vietnamese.
4. **Rights**: `@Need('<perm>')` on the controller or method. A new permission goes in
   `src/access/permissions.ts` with the positions that hold it. Separation of duties (CLAUDE.md §4)
   is checked in the API, never only by hiding a button.
5. **DTOs** validate with class-validator through `body(Dto)`. Fields that identify a record (code,
   username) are not in the update DTO.
6. The audit log records every write by itself; nothing to add.

## Screen rules

1. A list screen is `PageHeader` + `DataTable` fed by `useList(path, defaultSort)`, with `search`,
   `filters`, `sort` and `paging`. `npm run check:design` fails a `DataTable` without `paging`
   unless a `short list:` comment explains why (fixed small sets only).
2. Add and edit use `RecordSheet` inside `<Sheet>`: the same Huỷ / Lưu / Xoá buttons in the same
   place, the server's refusal shown in the panel, a toast on success, and the list reloaded.
   Delete asks first. Other actions for the record (reset password, revoke) go in `actions`.
3. A document with lines or steps (a payment request, a contract) gets its own page
   (`/<route>/[id]`, `/<route>/moi`) instead of a sheet.
4. People and other long lists are picked with `SearchSelect` loading from the paged API.
5. Menu entries come from permissions in `app/(app)/layout.tsx`; a page checks the same
   permission with `pageFor`.

## Shared services a subsystem uses

- **Approval**: build the document, then `ApprovalsService.submit({ ruleCode, docRef, title, amount,
  link, partnerKey, packageCode, createdById, preparerPosition })`. Never check thresholds or who signs
  in the subsystem: the matrix (`/ma-tran-duyet`) and the engine own that. A new kind of document is a
  new line in the matrix, added in `scripts/seed.ts` so every server gets it.
- **Files**: add the document's owner to `OWNERS` in `src/files/files.controller.ts` (its permission
  and how to check it exists), then put `<Attachments ownerType ownerId canEdit />` on its page.
- **Notifications**: `NotificationsService.notify(userIds, { title, link })`, or `holdersOf(position)`
  to reach whoever sits in a seat today, delegates included.

## Definition of done

API e2e test for list paging, create, update, delete or its refusal, and a 403 for someone
without the right · screen with all of the above · `npm run check:design`, typecheck and tests
green · `docs/plan.md` updated.
