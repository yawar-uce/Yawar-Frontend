# Contracts

Snapshots of the OpenAPI files of the backend services the clients talk to (through the API Gateway). They are
vendored here because GitHub CI cannot read the backend repository.

| Snapshot | Backend file | Used by |
|---|---|---|
| `ms-appointments.openapi.yaml` | `docs/openapi/ms-appointments.yaml` of the backend checkout (see "Keep them in sync") | `shared/src/appointments.contract.test.ts` (points), `shared/src/appointmentOps.contract.test.ts` (appointments) |
| `ms-donors.openapi.yaml` | `docs/openapi/ms-donors.yaml` of the backend checkout (the backend's YAW-43 work) | `shared/src/donors.contract.test.ts` (the preferred donation point of the profile, YAW-248), `shared/src/bloodTypeStaff.contract.test.ts` (the confirmation of a blood type and the correction requests, YAW-431) |
| `ms-cold-chain.openapi.yaml` | `docs/openapi/ms-cold-chain.yaml` of the backend checkout (branch `feature/YAW-261-amazon-api-gateway`, commit `6b9f374`) | `shared/src/coldChain.contract.test.ts` (the five dashboard reads, YAW-249) |
| `ms-inventory.openapi.yaml` | `docs/openapi/ms-inventory.yaml` of the backend checkout (branch `dev`, commit `8e20721`) | `shared/src/inventory.contract.test.ts` (the nine operations of the inventory screens) |
| `ms-distribution.openapi.yaml` | `docs/openapi/ms-distribution.yaml` of the backend checkout (branch `dev`, commit `8e20721`) | `shared/src/distribution.contract.test.ts` (the seven operations of the blood requests) |
| `ms-traceability.openapi.yaml` | `docs/openapi/ms-traceability.yaml` of the backend checkout (branch `feature/YAW-382-traceability-contract`, commit `640a78c`, not in `dev` yet) | `shared/src/traceability.contract.test.ts` (the five reads of the traceability) |
| `ms-notifications.openapi.yaml` | `docs/openapi/ms-notifications.yaml` of the backend checkout (branch `feature/YAW-410-c-unsubscribe-link`, commit `dc6b263`, not in `dev` yet) | `shared/src/notifications.contract.test.ts` (the inbox, the channel of the donor, the deliveries, the contact requests and the public unsubscribe) |
| `ms-campaigns.openapi.yaml` | `docs/openapi/ms-campaigns.yaml` of the backend checkout (branch `feature/YAW-404-b-contract-additions`, commit `94bce89`, not in `dev` yet) | `shared/src/campaigns.contract.test.ts` (the ten operations of the campaigns) |
| `ms-analytics.openapi.yaml` | `docs/openapi/ms-analytics.yaml` of the backend checkout (branch `feature/YAW-423-i-forecast-holdout`, commit `f11b547d`, not in `dev` yet) | `shared/src/analytics.contract.test.ts` (the seven operations of the indicators, the forecast and the reports) |

`problem-texts.json` is not a snapshot of OpenAPI: the contracts fix the code and the shape of an error but not its words, so this
file has the status, title and detail each service answers by code (read from the `ProblemExceptionHandler` and the controllers of
the five services at backend commit `6b9f374`, YAW-345; the ones of ms-traceability and ms-notifications come from their contracts and the answers of the backend, YAW-384 and YAW-393,
and the generic codes from the services that share the same platform). The fixtures (`shared/src/testing/problemTexts.contract.test.ts`) and
every error the simulated backends serve (`web/e2e-mock/contractGuard.ts`) are checked against it, and `npm run e2e:real -w
@yawar/web` checks part of it against the running services. `contracts:check` does not compare it.

## What they are for

The simulated API of the end-to-end tests must match what the backend really answers. The payloads it serves live in
`shared/src/testing/appointmentsFixtures.ts` (the unit tests use the same objects), the list of what each response must
satisfy in `shared/src/testing/contractFixtures.ts`, and the contract test validates them against the snapshot:

- the operations the client calls exist (`GET /api/v1/donation-points`, `GET /api/v1/donation-points/{id}`, and for
  staff `POST /api/v1/donation-points` and `PUT /api/v1/donation-points/{id}`), their schemas are resolved from `paths`
  (200 and 400 of the list, 200 and 404 of one point, 201, 400 and 422 of the POST, 200, 400, 404, 409, 412, 422 and 428
  of the PUT), `page` and `size` exist with `size` from 1 to 50 and the defaults the client sends, and the ETag header of
  the single point, of the 201 and of the PUT is declared;
- the appointment operations (YAW-239) are pinned the same way in `appointmentOps.contract.test.ts`: `POST /appointments`
  declares `Idempotency-Key` as a required header (8 to 64 characters of `A-Za-z0-9._:-`), `PUT /appointments/{id}`
  declares `If-Match`, each documented status of the five operations exists (201, 400, 404, 409, 422 and 503 of the POST
  with `Retry-After` on the 409 and the 503; 200, 400, 404, 409, 412, 422, 428 and 503 of the PUT; 204, 404, 409, 422 and
  503 of the DELETE), the problem codes the client maps are named by the descriptions, and `status` and `cancelReason`
  equal the lists the client exports;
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

The validator (`shared/src/testing/openapiSchema.ts`) implements a subset of OpenAPI 3.1 and says so. It supports `oneOf`
(exactly one branch must accept the value, with no other constraint beside it: the backend writes a nullable reference as
`oneOf: [{ $ref }, { type: "null" }]`) and `type` lists such as `["string", "null"]`. A schema keyword it does not
implement (`anyOf`, `allOf`, `not`, `const`, `multipleOf`, `uniqueItems`...) or an unknown `format` makes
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

`npm run contracts:check` compares every snapshot byte for byte with the backend file. The backend checkout is the
folder in `YAWAR_BACKEND_DIR` when set; otherwise `../backend-ms` next to this repository, and nothing else is tried: a
different location is always chosen on purpose. The check prints which one it compared with (`comparing with <dir>`).
A snapshot can be ahead of the backend's `dev` branch (the backend work it describes is not merged yet). Until it is, the
check is run against a backend checkout that has that work, whichever folder it is in:

```sh
YAWAR_BACKEND_DIR=/path/to/a/backend/checkout/with/the/work npm run contracts:check -- --strict
```

Today that is the case for the reception operations of `ms-appointments` (YAW-240) and for `ms-donors` (YAW-43, see "The
ms-donors snapshot").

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

There are 60: 38 about `ms-appointments` (the number 28 appears twice), 5 about `ms-donors`, 10 about `ms-cold-chain` and 7
about `ms-inventory`, further down. The ones marked "Answered" are settled by the backend as built in December 2026 and stay here for the
record; the others are still open. Every service also answers, as a problem with a code, 404 `not-found`, 405
`method-not-allowed`, 415 `unsupported-media-type` and 500 `internal-error`.

1. **`validFrom` / `validTo`: null or omitted?** Answered: an explicit `null` for a FIXED point. The snapshot types them
   `["string", "null"]` and requires them, and the fixtures carry the null.
2. **`required` lists of the points.** Answered: `PointResponse`, `FreeSlot` and `PointPageResponse` list every member as
   required; the service always writes them all (the nullable ones as null).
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
8. **Schedules and the optional fields of a window.** Answered: `schedules` has `minItems: 1` (1 to 28 windows) and
   `PointSchedule` requires `slotMinutes` (5 to 240) and `capacity` (1 to 500).
9. **Closing a point cancels its future bookings.** Answered: `PUT` with `status` CLOSED cancels the future BOOKED
   appointments with `cancelReason` `POINT_CLOSED`, and the description of the operation says so now. The client tells
   staff in the dialog that the booked appointments will be cancelled and that each donor sees it in «Mis citas»; it
   promises no notification (there is no notifications service yet).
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

Appointments (HU-07, HU-08, YAW-239):

14. **`cancelReason`: null or omitted?** Answered: an explicit `null` unless the appointment is cancelled. The member is
    required, its `enum` is `DONOR`, `POINT_CLOSED` and null (`RESCHEDULED` is never stored), and the fixtures carry the
    null.
15. **FALTA EN API: the next eligible date.** The API gives `nextEligibleDate` only in the 422 `not-eligible` answer of a
    booking attempt. There is no operation to read it (HU-12 asks for it), so «Puedes donar desde <fecha>» appears only after
    an attempt and the client never works it out from the interval rules (RN-01). Is a read operation planned (for example
    in `GET /donors/me` or a new `GET /appointments/eligibility`)?
16. **Can `GET /appointments/me` filter?** It lists newest first with no `status` or `from` parameter, so the client reads
    pages and splits "upcoming" from "history" itself. A donor with a long history needs several pages to find the next
    appointment when it is not on the first one. A filter (`status=BOOKED`, `from=<instant>`) would avoid that.
17. **How long does an `Idempotency-Key` live?** The client keeps one key per booking intent and repeats the same request
    with it while the answer is unknown. For how long does the service remember a key, and what answers a repeat after
    that: 201 again, or a second booking (or 409 `already-booked`)?
18. **What happens to the key after a final answer?** After 409 `slot-full`, 409 `already-booked` or 422 `not-eligible`
    the client drops the key and makes a new one for the next attempt. Does the service store the key with those answers
    (so the same key repeated returns the same 409), or only with a 201? The client does not depend on it.
19. **`donor-not-ready` and the gateway.** The first answer of every donor is 409 `donor-not-ready` until the donor profile
    reaches `ms-appointments` (the eligibility projection is fed). Answered in part: `Retry-After: 5` is fixed, and the
    gateway does route the appointments now. The client repeats the same request three times after the `Retry-After`
    (clamped to 1 to 10 s) and then offers a manual retry; whether three repeats are always enough is not measured.
20. **`already-booked` on a move.** The description of the PUT lists 409 `already-booked` without saying when it can
    happen (the donor has one active appointment, which is the one being moved). Does it mean another appointment on
    the day of the new slot?
21. **`required` lists of the appointments.** Answered: `AppointmentResponse` and `AppointmentPageResponse` list every
    member as required, and so do the intake responses but `donationId`, which is left out until the donation exists.
    The contract tests pin the lists.
22. **Scope of the `Idempotency-Key`.** Is a key remembered per donor or globally? Two donors that send the same key (a
    client bug) must not see each other's appointment.
23. **Error precedence when several rules fail.** A booking on a started slot of a closed point by a donor who is not
    eligible and already has an appointment: which of 422 `slot-in-the-past`, 422 `point-closed`, 422 `not-eligible` and
    409 `already-booked` wins? The person sees only one message, so the order decides which one.
24. **Does `freeSlots` include `free: 0` or slots that already started?** The client filters both again (it cannot rely on
    the description alone), but a slot offered and refused at once is a bad experience.
25. **Is the `etag` of a list item exactly the strong value `PUT` accepts?** The client sends it back untouched in
    `If-Match`. If the list item and the `If-Match` comparison differ (quotes, a weak prefix, a version taken at another
    moment) every reschedule from the list would answer 412.
26. **`PUT` to the slot the appointment already holds.** The client does not list the current slot, but a second device
    can send it. Is the answer 200 with no change, 409 `already-booked`, or 422?
27. **`already-booked` on `PUT`.** See question 20: the client treats it like `slot-full` (back to the choice, with the
    message of the answer) because it cannot tell the two apart.
28. **How does staff identify the donor without names?** The intake list has ids, no names and no contact data, so the
    hour alone never says who is at the door. Until the service gives something better the clients use the end of the
    appointment id as a code: the donor reads «Cita …a1b2c3» in «Mis citas» and on the booking confirmation, and staff
    finds it on the line (longer than six characters only when two lines of the list share them), then verifies the
    document in person. Is a donor-visible identifier planned (a field of the list and of `AppointmentResponse`, such as
    a short booking code, initials or the last digits of the document), or is the end of the id acceptable?
29. **Who sets `NO_SHOW`?** The list can return it and the screen shows «No asistió», but no operation sets it. Is it a
    job after the slot, and when? A booked line of a past day stays BOOKED until then, and the screen offers no action
    for it (the donation is recorded on the day only).
30. **Should the administrator read the intake list?** The contract says recruitment only for both operations, and the
    route is guarded the same way (the administrator sees the unauthorized page). The administrator manages points and may
    need to see the day of a point.
31. **Date window and the clock.** The window is today by the database clock, one day either side. The screen counts the
    days with the clock of the device in Ecuador (read again when the window gets the focus, when a button is pressed and
    at the midnight of Ecuador) and answers 400 `invalid-request` (field `date`) with a message to read the list again.
    Near midnight, or with a device whose clock is wrong, the two can differ; can the list return the day the service takes
    as "today" (a header or a field), so the client never has to guess it? The same question decides what the client says
    when `POST .../donation` answers 422 `appointment-not-today` for a line the device believes is today («La fecha de este
    dispositivo no coincide con la del servidor.»).
32. **Confirming the blood type and completing data at intake (HU-11 scenario 2, HU-03 scenario 3, RF-15).** The
    recording has no body, so the type cannot be confirmed from the screen, and there is no operation for staff to complete
    the donor's profile: `profile-incomplete` only says it is missing. The screen asks the donor to complete the profile in
    Yawar. Is an operation (or a body with the confirmed type) planned?
33. **`donor-not-ready` and `Retry-After: 5`.** The client repeats up to three times after the header (at most 10 s each),
    then lets the staff member retry with the same key. Is that enough for the projection to arrive, and is the same key
    safe to reuse after a 409 `donor-not-ready` (nothing stored)?
34. **Does reading the intake list publish `PersonalDataAccessed` (RF-51)?** Every read of personal data by staff must be
    audited. The list has no names, but it exposes the donor id, whether the profile is complete and whether the donor can
    donate today, which are personal data about a person. Does `GET /api/v1/appointments` publish the event (one per
    page read, or per line), and does `POST .../donation` publish it too? The client does nothing for it, but a screen
    that polls or reloads often would flood the audit trail if each read counts.
35. **`GET /api/v1/appointments` is not in the documented REST surface.** The 27 operations of the gateway
    (`services.md` §6.1, ADR-019) do not list the intake list, and `POST /appointments/{id}/donation` is not there either,
    although both are in the OpenAPI of `ms-appointments`. FALTA EN API del documento: the document, the gateway routes and
    the OpenAPI must say the same. Until then the clients use both operations because the contract describes them.
36. **Offset paging of a list that changes.** The intake list pages by `page` and `size` and a line leaves it when it is
    cancelled, so the next page can skip a line that moved up. The client reads the loaded pages again before «Cargar más»
    when they are older than 10 s, but the window between two requests remains. Is a cursor (or a stable order by start
    and id, with the last seen value) possible?
37. **Can `Retry-After` be an HTTP date?** The contract declares it as seconds (an integer) on the 409 `donor-not-ready` and
    the 503 `busy-try-again`. The HTTP standard also allows a date (`Wed, 21 Oct 2026 07:28:00 GMT`), and a proxy or the
    gateway may send one. The client reads only seconds and ignores a date (it then uses its own delay). Does any layer
    send the date form, and should the contract say it cannot?

Reception (YAW-240):

28. **Which UUID version are the appointment ids?** Donor and staff screens show the last 6 hexadecimal characters of the
    appointment id as its code (`appointmentReference`, longer only when two lines of a list end the same way). That is
    only useful if those characters differ from one appointment to the next: with random UUIDs (version 4) they carry 24
    bits of randomness and with version 7 the tail is random too, so both are fine; with a time-based version 1 the last
    characters are the node (the same for every id generated by one server) and the code would be identical for all of
    them. The snapshot only says `format: uuid`. Which version does `ms-appointments` generate? If it is not 4 or 7 the
    code must be taken from another part of the id.

### The backend's current OpenAPI

The snapshot is the `ms-appointments` OpenAPI of the backend's YAW-240 work, which is ahead of the backend's `dev` branch
at the time of writing. Until that work is merged, `contracts:check` needs `YAWAR_BACKEND_DIR` pointing at a backend
checkout that has it (see "Keep them in sync"). Against the previous snapshot it only adds two operations, both for the
role `recruitment` and neither used by the donor screens:

- `GET /api/v1/appointments` (`listIntakeAppointments`): the intake list of a point (`pointId`) and local day (`date`,
  America/Guayaquil; today by the database clock or one day either side, else 400 with the field `date`), without the
  CANCELLED ones, by start time, at most 50 per page. Each item has `appointmentId`, `donorId`, `startsAt`, `status`
  (BOOKED, COMPLETED, NO_SHOW), `profileComplete`, `eligibleToday` and `donationId` (null until recorded). It carries no
  names and no contact data.
- `POST /api/v1/appointments/{id}/donation` (`recordDonation`): `Idempotency-Key` required; 201 with `DonationResponse`
  and an ETag; 400, 404 `appointment-not-found`, 409 (`appointment-not-bookable-state`, `donation-already-recorded`,
  `donor-not-ready` with `Retry-After`), 422 (`appointment-not-today`, `profile-incomplete`, `not-eligible` with
  `nextEligibleDate`, `idempotency-key-reused`) and 503 `busy-try-again` with `Retry-After`.

The client for them is in `shared/src/intake.ts` (YAW-240); its contract test pins both operations.

### The ms-donors snapshot (YAW-248)

`ms-donors.openapi.yaml` is the backend's `ms-donors` OpenAPI as of its YAW-43 work, which is not on the backend's `dev`
branch yet. To compare, point `YAWAR_BACKEND_DIR` at a backend checkout that has that work and run
`npm run contracts:check -- --strict` (the default `../backend-ms` holds an older head and differs). **This change must
merge after the backend's YAW-43 lands on its `dev`, or the snapshot must be vendored again from `dev` first**: until then
the snapshot describes a contract that is not released. Its contract test (`donors.contract.test.ts`) pins only what the preferred donation point reads and writes: `GET /api/v1/donors/me`
returns `preferredPointId` (a uuid or null, "null until chosen") and an ETag; `PUT /api/v1/donors/me` takes the whole
profile (`UpdateDonorRequest`: "a field left out or null is cleared", so a screen that does not edit the point must send it
back, and sending null clears it) with `If-Match` required, and answers 200 with the profile and a new ETag, 400, 404, 409
`concurrent-change`, 412, 422 (a blood type other than the confirmed one) and 428. Questions it leaves open:

1. **Is the preferred point validated?** The contract names no answer for a point that does not exist, is closed or was a
   drive that ended; the only candidate is the 400 "a value is not valid; the body names the fields", and the 422 is about
   the blood type. Does the service accept any uuid? The client maps a 400 that names `preferredPointId` to the field and
   shows a generic message otherwise; a saved point that closes later stays in the profile, and the screen keeps sending it
   back until the donor changes it.
2. **No name in the profile.** `DonorResponse` has the id only, and `GET /donation-points` lists open points only (a closed
   one answers 404 on `GET /donation-points/{id}`), so the name of a closed preferred point is unknowable for the client.
   It says «Punto guardado (ya no disponible)» and never invents a name. Could the profile carry `preferredPointName` and
   its status, or could the point read return closed points to the donor who prefers them?
3. **Where are the invalid fields of a 400?** Answered by the code of the service, not by the snapshot: `ms-donors` sends
   `fields` at the top level, with the code `invalid-profile`. Its schema (`ProblemDetail`) still declares a `properties`
   map instead, so the client keeps reading `fields` from both places. `instance` is `format: uri`; the service sends a
   path.
4. **The nullable enums.** Answered: `sex`, `preferredChannel` and `bloodType` list null in their `enum`, so the profile
   of a donor who has not completed it (a Google sign-up) is valid, and so is its PUT.
5. **Codes of the 412, 428 and 404.** Answered: they are `stale-profile`, `if-match-required` and `profile-not-found`. The
   descriptions of the snapshot do not name all of them; the texts of the donor screens go by code where the status is
   not enough (`web/src/pages/donorMessages.ts`).

### The ms-cold-chain snapshot (YAW-249)

`ms-cold-chain.openapi.yaml` is the backend's `ms-cold-chain` OpenAPI as of its YAW-242 (readings) and YAW-244 (dashboard,
detail, summary and excursion history) work. **That work is not on the backend's `dev` branch yet** (it is on feature
branches of the backend repository), so the snapshot describes a contract that is not released: this change must merge
after it, or the file must be vendored again from `dev` first. To compare, point `YAWAR_BACKEND_DIR` at a backend checkout
that has the work and run `npm run contracts:check -- --strict`.

The client reads five operations, all for the role logistics (403 with an empty body for every other role): `GET
/api/v1/fridges` (status filter, pages of at most 50), `GET /api/v1/fridges/summary`, `GET /api/v1/fridges/{id}`, `GET
/api/v1/fridges/{id}/excursions` and `GET /api/v1/fridges/{id}/readings` (`resolution=raw` for at most 24 hours or `5min`
for at most 31 days, oldest first, pages of at most 50). The server decides the status, the last reading, the open excursion
(`exceededAllowedTime`) and the silence of every fridge; the client derives none of them. The snapshot also has `POST
/api/v1/fridges` (register a fridge, `Idempotency-Key`), which no screen uses yet.

A file named `<service>.provisional.openapi.yaml` is still understood by the check (listed, never compared) for a service
the backend has not published; but it is also a tripwire: when the backend has `docs/openapi/<service>.yaml`, the check
fails and asks for the real file. There is none today.

Questions for the backend:

1. **Source of truth.** Which branch is the reference while YAW-242 and YAW-244 are not on `dev`? The snapshot was taken
   from `chore/YAW-243-cold-chain-e2e` of the backend checkout; it must be vendored again (or this work merged) after the
   backend merges it.
2. **A larger page, or another way, for the charts.** Raw readings come at most 50 per page, so a 6-hour chart needs
   several requests (one reading per minute is 360 readings, 8 pages; one every 10 seconds is 2,160, 44 pages) and the
   client reads them with at most two requests in flight and a hard bound of 12 pages: past it the chart keeps the newest
   contiguous part and says what is missing before it. Could the readings accept a larger `size` (for example 500), or could
   the aggregate (`5min`) serve the 6-hour window as well, so the chart needs one request?
3. **`§6.1` of YAW-DOC-07 lists 3 operations, the file has 6.** The document names `GET /fridges`, `POST /fridges` and
   `GET /fridges/{id}/readings`; the OpenAPI adds the summary, the detail and the excursion history. The document, the
   gateway routes and the OpenAPI must say the same (the same gap as question 35 of `ms-appointments`). Until the document
   is updated the client uses the operations the contract describes.
4. **The alert on `WS /ws`.** HU-14 and HU-16 ask for a real-time alert to logistics staff within 30 s, but no payload is
   documented. The client has a typed seam (`shared/src/coldChainLive.ts`) that assumes `{ type, fridgeId, occurredAt }`
   with `type` one of `TemperatureExcursionDetected`, `ExcursionClosed` and `SensorSilent`. What does ms-notifications
   send, and is the label of the fridge in it? Socket.IO is not a dependency of this repository and no transport is
   mounted, so **automatic alerts are not active on the screen yet**; the screen says so and has «Actualizar».
5. **The staleness limit.** The description of `GET /fridges` says a sensor that reported nothing for longer than the
   staleness limit (default one minute) is silent. RF-31 and HU-16 say three reporting intervals. Is the limit the same
   (does it follow the interval of each sensor), and can the client read it (a field of the summary or the item)? Today the
   client shows only what `silent` says and never computes it.
6. **Time of the server.** `ExcursionItem.durationSeconds` and `OpenExcursion.durationSeconds` are counted to "the time of
   the response", and `FridgeOverview.generatedAt` is the server instant of the counts, but the list and the detail carry
   no timestamp of their own. The client uses the `Date` header of the response when the browser exposes it (CORS), else
   `generatedAt` of the summary. Should every dashboard answer carry its `generatedAt`, and should the gateway expose
   `Date` and `X-Data-Age`?
7. **Nullable members.** Answered: `lastReading` and `openExcursion` are `oneOf` a reference and `null`; `endedAt` and
   `exceededAt` are `["string", "null"]`. All four are required: the service sends an explicit null, and so do the
   fixtures. Only `readings` or `buckets` of a readings page is left out.
8. **`required` lists.** Answered: every response schema lists all its members as required, but `readings` and `buckets`
   of `ReadingsPage`, of which one is sent.
9. **`5min` buckets and the open bucket.** The aggregate lags by up to about 10 minutes and leaves the open bucket out, so
   the last readings of a 24-hour chart are missing and the last point can be older than the status of the fridge. The
   screen says «Los tramos de 5 minutos llegan con hasta 10 min de retraso.» next to the 24-hour chart and takes the last
   value of the header from `lastReading` of the fridge (the server), never from the last bucket. Is there a way to fill
   the tail (the last raw hour) in the same answer?

10. **`demo` in the dashboard reads.** Answered: `FridgeDashboardItem` and `ExcursionItem` carry `demo`, always present (YAW-343).
   The summary still counts the demonstration fridges with the real ones; the screen says so.

### The ms-inventory snapshot

`ms-inventory.openapi.yaml` is the backend's `ms-inventory` OpenAPI, copied from its `dev` branch (commit `8e20721`). To compare,
point `YAWAR_BACKEND_DIR` at a checkout of that branch and run `npm run contracts:check -- --strict`.

The client uses the nine operations of the file: `GET /api/v1/stock` (hospital, logistics, administrator, auditor), `GET
/api/v1/stock/summary`, `GET /api/v1/units` (pages from 0, at most 50), `GET /api/v1/units/{id}`, `GET /api/v1/units/{id}/history` (pages from 0, at most 50, oldest change first) and `GET
/api/v1/thresholds` (logistics, administrator, auditor), `PATCH /api/v1/units/{id}/state` and `POST /api/v1/units/{id}/release` (logistics) and `PUT
/api/v1/thresholds` (administrator). Every write sends `If-Match` with the ETag of the last read (`"<version>"`) and takes the
new ETag from the answer. The server counts the stock, says which lines are `critical` (also the ones that ran out, listed with
`available` 0 and a null `earliestExpiry` while their minimum is above 0) and whether a unit is `expired`; the client derives none
of them. The history is written by the service; the `note` of a quarantine or a discard is kept there.

Unlike the other snapshots, this one shares its parameters and its error responses by reference (`#/components/parameters`,
`#/components/responses`); `inventory.contract.test.ts` follows those references itself.

Questions for the backend:

1. **Names of the banks.** `bankId` is the id of a donation point and no operation gives its name. The screens name a bank
   from the catalogue of OPEN donation points (`GET /api/v1/donation-points` of `ms-appointments`) and show «Banco 7f3c1d0e»
   for one the catalogue does not list (a closed point). Could the stock, the summary and the units carry the name, or is
   there a catalogue of banks?
2. **Names of the fridges.** `fridgeId` is an id of `ms-cold-chain`, whose reads are for the role logistics only, so an
   administrator or an auditor cannot be shown a label. The detail shows the short id; the release form (logistics) offers the
   first 50 fridges of `GET /api/v1/fridges`. Should the unit carry the label of its fridge?
3. **The stock a hospital sees.** `GET /stock` answers the lines by bank; a line below its minimum is only known from
   `critical` of the summary, which a hospital may not read. The hospital screen therefore shows counts and the earliest
   expiry, and no «low stock» mark. Should `StockItem` carry a `critical` (or `minimum`) member?
4. **ETag through CORS.** The client reads the `ETag` header and, when the browser does not expose it, builds `"<version>"`
   from the `version` member (the contract says both are the same number). Does the gateway list `ETag` and `Retry-After` in
   `Access-Control-Expose-Headers`?
5. **Names in `fields`.** The contract does not say how a member of a list is named (`rules[2].minimum`, `rules.minimum`?).
   The forms match a name by its last word.
6. **Who discarded a unit, and when.** A unit carries the reason and the note of its discard but no instant and no history of
   its transitions, so the detail cannot show them (HU-19 asks for a traceable discard; `ms-traceability` may be the answer).
7. **The documents.** YAW-DOC lists four inventory operations (`GET /stock`, `PATCH /units/{id}/state`, `POST
   /units/{id}/release`, `PUT /thresholds`) and gives the role hospital no stock view; the contract has eight and lets a
   hospital read the stock. The documents should follow the contract.

### The ms-distribution snapshot

Vendored for the blood request screens (YAW-299) from the backend's `dev` branch (commit `8e20721`). The client uses its seven operations. `shared/src/distribution.contract.test.ts` checks the calls, the enums and
the fixtures, and the simulated service of the tests (`shared/src/testing/distributionBackend.ts`) is validated against it.

Open questions and what the client assumes meanwhile:

1. **The hospitals.** No operation lists the codes the service accepts (its setting `DISTRIBUTION_HOSPITALS`). They are copied in
   `shared/src/hospitals.ts` with display names confirmed by the product owner (HCAM and HTMC of the IESS); RF-24 should replace the file.
2. **The end of a step.** The result of a 202 is read again for ten seconds at most, because nothing serves `/ws` yet.
3. **The stock for a hospital.** The form reads `GET /stock` of ms-inventory, the aggregate of every bank. It is a reference: a
   request is accepted whatever it says.
