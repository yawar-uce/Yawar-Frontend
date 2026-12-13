# Contracts

Snapshots of the OpenAPI files of the backend services the clients talk to (through the API Gateway). They are
vendored here because GitHub CI cannot read the backend repository.

| Snapshot | Backend file | Used by |
|---|---|---|
| `ms-appointments.openapi.yaml` | `docs/openapi/ms-appointments.yaml` | `shared/src/appointments.contract.test.ts` |

## What they are for

The simulated API of the end-to-end tests must match what the backend really answers. The payloads it serves live in
`shared/src/testing/appointmentsFixtures.ts` (the unit tests use the same objects), the list of what each response must
satisfy in `shared/src/testing/contractFixtures.ts`, and the contract test validates them against the snapshot:

- the operations the client calls exist (`GET /api/v1/donation-points`, `GET /api/v1/donation-points/{id}`, and for
  staff `POST /api/v1/donation-points` and `PUT /api/v1/donation-points/{id}`), their schemas are resolved from `paths`
  (200 and 400 of the list, 200 and 404 of one point, 201, 400 and 422 of the POST, 200, 400, 404, 409, 412, 422 and 428
  of the PUT), `page` and `size` exist with `size` from 1 to 50 and the defaults the client sends, and the ETag header of
  the single point, of the 201 and of the PUT is declared;
- the request bodies the client sends (`REQUEST_FIXTURES`, and the PUT body built from a point) are validated against
  `CreatePointRequest` and `UpdatePointRequest` taken from `requestBody` of the operations, `If-Match` is declared as a
  required header of the PUT, and the limits of `pointDraft.ts` (name 120, address 250, coordinates, 28 windows, slot 5 to
  240 minutes, capacity 1 to 500) are the ones the snapshot declares;
- a property the schema does not declare fails (a renamed field is caught in the fixture or in the backend);
- a `required` property that is missing, a wrong type, format (`uuid`, `date`, `date-time`) or enum value fails;
- the members the client reads (`CLIENT_READS` in the test) must still be declared by the snapshot, and the members the
  client models (the TypeScript interfaces, checked by the compiler) must be exactly the ones the snapshot declares;
- the enum values of `PointResponse.type`, `PointResponse.status` and `PointSchedule.dayOfWeek` must equal the lists the
  client exports (`POINT_TYPES`, `POINT_STATUSES`, `DAYS_OF_WEEK`): a value added or removed fails.

The validator (`shared/src/testing/openapiSchema.ts`) implements a subset of OpenAPI 3.1 and says so: a schema keyword it
does not implement (`oneOf`, `anyOf`, `allOf`, `not`, `const`, `multipleOf`, `uniqueItems`...) or an unknown `format` makes
the test **throw** `unsupported keyword`, anywhere in the snapshot, instead of passing by ignoring it. Annotations
(`description`, `example`, `default`, `title`, `deprecated`...) and `x-` extensions are known to change nothing. A `$ref`
that does not resolve or that loops back on itself throws as well. To see what a change of the contract does without
touching the snapshot, copy it and run `CONTRACT_SNAPSHOT=/path/to/copy.yaml npx vitest run shared`.

## Refresh a snapshot

When the backend changes its OpenAPI file:

```sh
cp ../backend-ms/docs/openapi/ms-appointments.yaml contracts/ms-appointments.openapi.yaml
npx vitest run shared      # fix fixtures, types and client until it passes
npm run contracts:check    # the snapshot equals the backend file again
```

Commit the snapshot together with the fixture and client changes it forces.

## Keep them in sync

`npm run contracts:check` compares every snapshot byte for byte with the backend file. The backend checkout is
`../backend-ms` next to this repository, or the folder in `YAWAR_BACKEND_DIR`.

| Situation | Result |
|---|---|
| Every snapshot equals its backend file | exit 0 |
| A snapshot differs or its backend file is gone | exit 1, with a summary of the first differing lines |
| No backend checkout found (GitHub CI) | exit 0, "skipped: backend checkout not found" |
| No backend checkout found, with `--strict` or `CONTRACTS_REQUIRED=1` | exit 1, "strict mode is on" |

In GitHub CI the check is skipped and the contract test still guards the fixtures against the snapshot; the sync check
is for the developer's machine, before opening a pull request. There use the strict form, so that a wrong
`YAWAR_BACKEND_DIR` or a missing checkout cannot pass as "skipped":

```sh
npm run contracts:check -- --strict     # or: CONTRACTS_REQUIRED=1 npm run contracts:check
```

## Open questions for the backend

What the snapshot does not settle, and what the client does meanwhile. None of them is a bug of the client; each one is
a question to answer in `ms-appointments` (or the gateway) so the contract says it.

1. **`validFrom` / `validTo`: null or omitted?** The snapshot types them `string` (`format: date`) but describes "null for a
   FIXED point". Which is it: `null`, or omitted? The type should say `["string", "null"]` if it is null. The client
   accepts null, absent and a date alike, and the fixtures omit them for a FIXED point (a fixture with `null` would be
   rejected by the snapshot as it is written).
2. **No `required` lists** in `PointResponse`, `FreeSlot` and `PointPageResponse` (`PointSchedule` and `Problem` have
   them). Every member is optional for the schema, so a missing `freeSlots` or `items` is "valid". Which members are
   always present? The client assumes all but `validFrom` and `validTo`; `CLIENT_READS` checks the fixtures meanwhile.
3. **Does `freeSlots` contain only slots with `free > 0`?** The description says "slots with free places", but the client
   filters `free > 0` again because the schema does not guarantee it.
4. **CORS `Access-Control-Expose-Headers`.** A browser hides every response header that is not exposed, so the gateway
   must list `ETag`, `X-Data-Age` and `Retry-After`. Without them the client cannot send `If-Match`, cannot show
   "Actualizado hace N s" and cannot honour the retry delay: they would silently be `undefined` in a browser.
5. **Strong ETags.** `If-Match` only matches the strong form (`"<version>"`; weak `W/"..."`, `*` and lists answer 412). Do
   the gateway or a proxy in front of it (compression, CDN) ever weaken the ETag to `W/`? The client sends back what it
   read, so a weakened tag would make every edit fail with 412.
6. **Can `GET /donation-points` answer 503 `busy-try-again` or 429?** Neither is documented for the operation (only 200,
   400 and 401). The client treats both as transient (one retry, waiting the Retry-After seconds when
   given) and the fixtures include a 503 problem checked against the `Problem` schema only.
7. **Stable order across pages.** The description says "ordered by name". Two points with the same name could swap between
   page requests (a point repeated or lost while the donor loads more). Is the order name, then id? The client drops a
   repeated id when it appends a page, but cannot find a missing one.
8. **Schedules and the optional fields of a window.** The snapshot says `schedules` has `minItems: 0` and leaves
   `slotMinutes` and `capacity` optional, but the real service rejects a point with no schedules and requires both
   fields. `schedules` should have `minItems: 1` and `PointSchedule` should list `slotMinutes` and `capacity` as
   required. The client already requires a window (issue `no-windows`) and both fields; the snapshot is not edited until
   the backend file changes.
9. **What does closing a point do to booked appointments?** After YAW-239, does `PUT` with `status` CLOSED cancel the
   future BOOKED appointments and notify their donors (RN-04, HU-10 scenario 2)? The description of the operation should
   say so. Until it does, the client promises nothing about them.
10. **Idempotency-Key on `POST /donation-points`.** The operation does not declare it, so a create that fails on the
    network cannot be retried safely: a second POST may create a second point. The client tells the user to check the list
    before trying again. Should the operation accept the header like `POST /appointments`?
11. **Error precedence on a closed point.** Does a PUT to a closed point answer 422 `point-closed` before 412 (stale
    `If-Match`) and before 400 (invalid body), or after? The client handles every one of them, but the order decides
    which message the person sees.
12. **Closed and expired points for staff, and ETags in the list.** `GET /donation-points` lists only points that are open
    to donors; staff cannot list closed or expired ones, and the list items carry no ETag, so every edit needs a second
    request for the single point. Is a staff view (a filter or another operation) planned?
13. **Does closing re-validate the stored data?** A point stored before today's rules (for example a legacy point without
    schedules) may fail to close with 422 `invalid-point` because the PUT body is validated like an edit. Should closing
    skip the validation of the data, or is the legacy data migrated?
