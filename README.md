# Kinship — Family Tree

An offline-first, client-only family tree application built with Angular.

## Project principles

- Modular, feature-oriented architecture.
- Separate TypeScript, HTML and SCSS files for every component.
- Readable, maintainable and testable code.
- Local-first data: family information is not sent to an application backend.
- IndexedDB for primary persistence; portable, versioned backups for data safety.

## Requirements

- Node.js 20.19+ or 22.12+
- npm

## Getting started

```bash
npm install
npm start
```

Open http://localhost:4200.

## Build

```bash
npm run build
```

## Architecture

`src/app/core` contains application-wide services and infrastructure.
`src/app/shared` contains reusable UI and utilities.
`src/app/features` contains feature modules, each with its own components, services and models where appropriate.

Angular components must use external `.ts`, `.html` and `.scss` files. Inline templates and styles are not permitted.

## Data and privacy

The current workspace contains illustrative sample data only. Persistent local storage, import/export and privacy safeguards are implemented in subsequent milestones. Static hosting serves the application code; it does not provide cloud synchronization or protect files exported by users.

## Status

Initial Angular workspace and first visual workspace prototype.