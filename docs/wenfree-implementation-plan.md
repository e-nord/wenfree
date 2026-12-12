# WenFree --- LLM Implementation Plan

**Project Type:** Self-hosted Single Page Web Application\
**Purpose:** Group coordination by selecting available **days** on a
shared calendar\
**Architecture:** SPA + API + SQLite\
**Deployment:** Docker Compose\
**Realtime:** ✅ Server-Sent Events (SSE) for live updates\
**Granularity:** ✅ Day-level only

------------------------------------------------------------------------

# 1. Product Overview

WenFree allows a group of participants to mark which **calendar days**
they are available.

All participants --- not only the organizer --- must be able to:

-   See their own selections
-   See selections made by others
-   View aggregated availability
-   Identify best matching overlap days

The UI must prioritize a **clean, calendar-first experience**.

------------------------------------------------------------------------

# 2. Core Principles (MANDATORY)

## Simplicity Constraints

-   Day-level availability only
-   No time-of-day scheduling
-   No authentication system (MVP)
-   No realtime sockets
-   SQLite as sole datastore
-   Single backend service
-   Single page frontend

------------------------------------------------------------------------

## Visibility Requirement

Availability is **shared visibility**.

Participants can see:

✅ which days others selected\
✅ overlap intensity across group\
✅ participant list

Participants cannot modify others' availability.

------------------------------------------------------------------------

# 3. High-Level Architecture

Browser SPA → Backend API → SQLite Database

Realtime updates: **Server-Sent Events (SSE)**

Manual refresh should also be available.

------------------------------------------------------------------------

# 4. Technology Choices (Locked Defaults)

## Backend

FastAPI (Python)

## Frontend

React + Vite

## Database

SQLite file stored in mounted Docker volume.

------------------------------------------------------------------------

# 5. Major Design Decision: Calendar UX

The application is **calendar-first**, not form-first.

### UI Priority Order

1.  Calendar grid dominates screen
2.  Availability heatmap visible immediately
3.  Interaction requires minimal clicks
4.  Participant context always visible

------------------------------------------------------------------------

## Calendar Interaction Model

### Selecting Availability

User interaction:

-   Click day → toggle availability
-   Click-drag → paint multiple days
-   Selected days visibly highlighted

------------------------------------------------------------------------

## Shared Visibility Layers

Each day cell displays:

Layer 1: User selection\
Layer 2: Group overlap intensity\
Layer 3: Participant count

------------------------------------------------------------------------

# 6. Data Model (SQLite)

## events

``` sql
CREATE TABLE events (
    id TEXT PRIMARY KEY,
    name TEXT,
    created_at DATETIME
);
```

## participants

``` sql
CREATE TABLE participants (
    id TEXT PRIMARY KEY,
    event_id TEXT,
    display_name TEXT,
    created_at DATETIME
);
```

## availability

``` sql
CREATE TABLE availability (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    participant_id TEXT,
    date TEXT,
    available INTEGER
);
```

Date format: YYYY-MM-DD

Recommended indexes:

``` sql
CREATE INDEX idx_participant_date
ON availability(participant_id, date);

CREATE INDEX idx_event_participants
ON participants(event_id);
```

------------------------------------------------------------------------

# 7. API Specification

## Create Event

POST /api/events

## Join Event

POST /api/events/{event_id}/participants

## Submit Availability

PUT /api/events/{event_id}/availability/{participant_id}

## Fetch Event State

GET /api/events/{event_id}/state

------------------------------------------------------------------------

# 8. Realtime Strategy

Frontend subscribes to Server-Sent Events (SSE) on `/api/events/{event_id}/stream` for live state updates.

------------------------------------------------------------------------

# 9. Frontend Structure

    src/
     ├ api/
     ├ components/
     │   ├ CalendarGrid
     │   ├ DayCell
     │   ├ ParticipantList
     │   └ HeatmapLegend
     ├ pages/
     │   ├ Home
     │   └ EventView
     └ App.tsx

------------------------------------------------------------------------

# 10. Docker Deployment

Directory:

    wenfree/
     ├ backend/
     ├ frontend/
     ├ deploy/
     ├ data/
     └ docker-compose.yml

docker-compose.yml:

``` yaml
version: "3.9"

services:
  backend:
    build: ./backend
    volumes:
      - ./data:/data
    environment:
      - DB_PATH=/data/wenfree.db
    restart: unless-stopped

  frontend:
    build: ./frontend
    restart: unless-stopped
    depends_on:
      - backend

  nginx:
    image: nginx:alpine
    ports:
      - "8080:80"
    volumes:
      - ./deploy/nginx.conf:/etc/nginx/nginx.conf
    depends_on:
      - frontend
      - backend
```

------------------------------------------------------------------------

# 11. Access Model

Security via unguessable UUID event links.

------------------------------------------------------------------------

# 12. Execution Phases

1.  Database schema
2.  FastAPI endpoints
3.  Join flow
4.  Calendar UI
5.  Availability logic
6.  Heatmap visualization
7.  SSE Realtime Updates
8.  Docker persistence validation

------------------------------------------------------------------------

# 13. Acceptance Criteria

-   Multiple participants join
-   Shared selections visible
-   Overlap updates after polling
-   Clean calendar UI
-   Data persists after restart

Run via:

    docker compose up

------------------------------------------------------------------------

# 14. Non-Goals

-   authentication
-   WebSocket connections (using simpler SSE instead)
-   microservices
-   cloud dependencies
-   time-slot scheduling

------------------------------------------------------------------------

# END OF PLAN
