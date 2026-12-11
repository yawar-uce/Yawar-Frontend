# Contracts

Snapshots of the OpenAPI files of the backend services the clients talk to (through the API Gateway). They are
vendored here because GitHub CI cannot read the backend repository.

| Snapshot | Backend file | Used by |
|---|---|---|
| `ms-appointments.openapi.yaml` | `docs/openapi/ms-appointments.yaml` | `shared/src/appointments.contract.test.ts` |

## What they are for

The simulated API of the end-to-end tests must match what the backend really answers. The payloads it serves live in
`shared/src/testing/appointmentsFixtures.ts` (the unit tests use the same objects), and the contract test validates them
against the schemas of the snapshot:

- a property the schema does not declare fails (a renamed field is caught in the fixture or in the backend);
- a `required` property that is missing, a wrong type, format (`uuid`, `date`, `date-time`) or enum value fails;
- the members the client reads (`CLIENT_READS` in the test) must still be declared by the snapshot.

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

In GitHub CI the check is skipped and the contract test still guards the fixtures against the snapshot; the sync check
is for the developer's machine, before opening a pull request.
