# Architecture notes

## Principles

Kinship is a client-only, offline-first Angular application. The static host serves application assets; family data is intended to remain in the user's browser unless the user explicitly exports a backup.

## Feature-oriented structure

- `core/models`: domain contracts shared by features.
- `core/storage`: browser persistence infrastructure.
- `features`: user-facing feature areas.
- `shared`: reusable presentation components and utilities.

Keep components focused on presentation and interaction. Put business rules in domain services and persistence details behind repository interfaces.

## Component file convention

Every Angular component must use separate files:

- `*.component.ts`
- `*.component.html`
- `*.component.scss`
- `*.component.spec.ts`

Do not use inline templates or inline component styles.

## Data model

People and relationships are separate records. A relationship has a direction and a type. Canvas coordinates are presentation metadata and must never be used as proof of a family relationship.

Imported voter-list records are source material, not verified family facts. Household grouping and relationship suggestions must remain explicitly unverified until a user confirms them.

## Local persistence

IndexedDB is the primary persistence mechanism. Do not put family records in localStorage. Exported JSON backups must be versioned and validated before restore. Browser storage can be cleared or evicted, so the UI must encourage users to create backups.

## Privacy

Do not send family or voter-list information to external services. Avoid third-party analytics, remote avatars and runtime font dependencies. Treat imported content as untrusted input.
