# ADR 0001 — Modular monolith and realtime recovery

## Status

Superseded. The FastAPI/PostgreSQL stack described below has been removed. The active architecture is Firebase Authentication, Cloud Firestore, Cloud Functions, and the React applications. This note is kept only as the historical record of the retired Phase 1A decision.

Accepted — Phase 1A (retired)

## Context

The Voice IoT Waiter MVP must prove a reliable device → backend → manager path before audio, fleet management, or POS work begins. Introducing brokers, gateways, or multiple deployable services would slow delivery and add failure modes without an observed scale need.

Manager tablets must stay correct when WebSocket delivery is interrupted.

## Decision

1. **Modular monolith**: one FastAPI application with clear internal modules (`core`, `auth`, `tenancy`, `devices`, `service_requests`, `manager`, `voice`). Domain rules live in the service/domain layer; HTTP/WebSocket are adapters.
2. **PostgreSQL only**: development, integration tests, and local compose use PostgreSQL. SQLite is not used so uniqueness, timezone, and constraint behavior match production intent.
3. **In-process WebSocket hub**: branch-scoped fan-out inside the API process. No Redis/Kafka in Phase 1A.
4. **Commit-then-broadcast**: persist service-request mutations and status history, commit the transaction, then emit WebSocket events with stable `event_id`s.
5. **Reconnect recovery**: manager clients show Connected/Reconnecting, fetch a REST snapshot after reconnect, and deduplicate by `event_id` / request id so missed live events do not corrupt the queue.

## Consequences

- Correctness does not depend on every broadcast succeeding.
- Horizontal scaling of multiple API workers will later need a shared pub/sub; that is deferred until required.
- The `MockVoiceProvider` boundary exists so Phase 1B can add realtime audio without rewriting the domain model.

## Local runtime note

PostgreSQL is published on host port **5436** (container 5432) so the walking skeleton does not collide with other local Docker Postgres instances commonly bound to 5432. `make up` uses Compose for Postgres and native processes for the API and Vite apps for faster Phase 1A iteration.
