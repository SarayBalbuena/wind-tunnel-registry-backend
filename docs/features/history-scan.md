# Feature: history-scan

**Status**: In progress | **Last updated**: 2026-12-17
**Scope**: route/screen: `POST /sync/windoor/history`, `GET /sync/windoor/history/estimate` (frontend: "Escanear historial") | markets/variants: default weekdays (Thursdays) and user-chosen weekdays; users with and without earlier forward progress | devices: not applicable (API)
**Source**: user request

## User Story
- **As a** user who flew in the tunnel recently
- **I want** the history scan to find my recent flights first and not stop halfway
- **So that** my logbook fills with the flights I care about in one go

## Acceptance Criteria
<!-- layer: ac = checkable against the deployed API · regression = automated test in the repo · manual = judged by a person -->
- [ ] **AC-01: Newest period first** `layer: regression` `critical`
  - **Given** a user with no history progress and plenty of hourly requests left
  - **When** they start a history scan
  - **Then** the scan covers `today - 185` to `today` (186 days), and the newest 31-day range is read first. `derived`: "la segunda tira desde 2024, ya no desde 2023"

- [ ] **AC-02: Progress goes back in time** `layer: regression` `critical`
  - **Given** a scan that completes its ranges without unreadable days
  - **When** each range ends
  - **Then** `windoorHistoryScannedFrom` is set to that range's first day (never moved forward, `$min`), and `windoorHistoryScannedUntil` is not changed. `derived`

- [ ] **AC-03: Next scan continues back** `layer: regression`
  - **Given** `windoorHistoryScannedFrom` is `2026-06-15`
  - **When** the next scan starts
  - **Then** it covers `2025-12-11` to `2026-06-14`. `derived`

- [ ] **AC-04: Stops at older forward progress** `layer: regression`
  - **Given** `windoorHistoryScannedUntil` is `2024-03-26` (from the old forward scans) and `windoorHistoryScannedFrom` is `2024-06-01`
  - **When** the next scan starts
  - **Then** it covers `2024-03-27` to `2024-05-31`; with `windoorHistoryScannedFrom` `2024-03-27` it answers 400 "The history is already fully scanned". Without forward progress the oldest day is `2023-09-23`. `derived`

- [ ] **AC-05: Fits in the hourly request limit** `layer: regression` `critical`
  - **Given** every weekday selected and 30 requests left in the hour (limit 150 by default, `WINDOOR_MAX_REQUESTS_PER_HOUR`)
  - **When** the scan starts
  - **Then** it reads 20 days (30 minus a margin of 10 for everyone else), from `today - 19` to `today`, and does not stop with the hourly limit. `derived`: "todo el rato se pausa"

- [ ] **AC-06: Refuses when the limit is used up** `layer: regression`
  - **Given** 10 or fewer requests left in the hour
  - **When** the user starts a scan
  - **Then** the API answers 429 with "The hourly limit of requests to the tunnel is used up. Try again later in the hour" and reads no day. `derived`

- [ ] **AC-07: Estimate matches the scan** `layer: regression`
  - **Given** every weekday selected and 25 requests left
  - **When** the frontend asks for the estimate
  - **Then** it reports `days: 15` up to `today`; with 0 left it shows the whole next period (`today - 185` to `today`) and `complete: false`. `derived`

## Edge Cases and Validations
- [ ] **AC-08: Gaps keep the progress** `layer: regression`
  - **Given** a day of the newest range cannot be read, or the user stops the scan during it
  - **When** the scan ends
  - **Then** `windoorHistoryScannedFrom` is not changed, so the next scan reads that range again. `derived`

- [ ] **AC-09: Explicit ranges unchanged** `layer: regression`
  - **Given** a scan with `from` and `to`
  - **When** it runs
  - **Then** it reads oldest first, is not cut by the hourly margin, and changes neither `windoorHistoryScannedFrom` nor `windoorHistoryScannedUntil`. `derived`

- [ ] **AC-10: Days after the first scan** `layer: manual` `needs-clarification`
  - **Given** a user who finished scanning back weeks ago
  - **When** they start a new history scan
  - **Then** the history scan does not revisit days after its first scan's end; those days are covered only by "Sincronizar ahora" (last 14 days). Missing: decide whether a history scan should also read the days since its first scan.

## Manual checks
- [ ] On the deployed app, with both accounts: the first scan shows recent flights (or recent pending sessions) and finishes without "límite horario".
