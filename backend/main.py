import os
import sqlite3
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime
import uuid
import json
import asyncio
from collections import defaultdict
from fastapi.responses import StreamingResponse

app = FastAPI(title="WenFree API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DB_PATH = os.getenv("DB_PATH", "wenfree.db")

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_db()
    cursor = conn.cursor()
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS events (
            id TEXT PRIMARY KEY,
            name TEXT,
            created_at DATETIME
        )
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS participants (
            id TEXT PRIMARY KEY,
            event_id TEXT,
            display_name TEXT,
            created_at DATETIME
        )
    """)
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS availability (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            participant_id TEXT,
            date TEXT,
            available INTEGER
        )
    """)
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_participant_date ON availability(participant_id, date)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_event_participants ON participants(event_id)")
    conn.commit()
    conn.close()

@app.on_event("startup")
def startup_event():
    init_db()

@app.get("/api/health")
def health_check():
    return {"status": "ok"}

event_versions = defaultdict(int)

def bump_event_version(event_id: str):
    event_versions[event_id] += 1

# --- Models ---
class CreateEventRequest(BaseModel):
    name: str

class JoinEventRequest(BaseModel):
    display_name: str

class AvailabilityUpdate(BaseModel):
    date: str
    available: bool

class SubmitAvailabilityRequest(BaseModel):
    updates: List[AvailabilityUpdate]

# --- Endpoints ---

@app.post("/api/events")
def create_event(req: CreateEventRequest):
    conn = get_db()
    cursor = conn.cursor()
    event_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    cursor.execute("INSERT INTO events (id, name, created_at) VALUES (?, ?, ?)", (event_id, req.name, now))
    conn.commit()
    conn.close()
    return {"id": event_id, "name": req.name}

@app.post("/api/events/{event_id}/participants")
def join_event(event_id: str, req: JoinEventRequest):
    conn = get_db()
    cursor = conn.cursor()
    
    # Check if event exists
    cursor.execute("SELECT id FROM events WHERE id = ?", (event_id,))
    if not cursor.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Event not found")
        
    participant_id = str(uuid.uuid4())
    now = datetime.utcnow().isoformat()
    cursor.execute(
        "INSERT INTO participants (id, event_id, display_name, created_at) VALUES (?, ?, ?, ?)",
        (participant_id, event_id, req.display_name, now)
    )
    conn.commit()
    conn.close()
    bump_event_version(event_id)
    return {"id": participant_id, "display_name": req.display_name}

@app.put("/api/events/{event_id}/availability/{participant_id}")
def submit_availability(event_id: str, participant_id: str, req: SubmitAvailabilityRequest):
    conn = get_db()
    cursor = conn.cursor()
    
    # Verify participant belongs to event
    cursor.execute("SELECT id FROM participants WHERE id = ? AND event_id = ?", (participant_id, event_id))
    if not cursor.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Participant not found in this event")
        
    for update in req.updates:
        # Upsert availability
        cursor.execute("SELECT id FROM availability WHERE participant_id = ? AND date = ?", (participant_id, update.date))
        row = cursor.fetchone()
        if row:
            cursor.execute("UPDATE availability SET available = ? WHERE id = ?", (int(update.available), row["id"]))
        else:
            cursor.execute(
                "INSERT INTO availability (participant_id, date, available) VALUES (?, ?, ?)",
                (participant_id, update.date, int(update.available))
            )
            
    conn.commit()
    conn.close()
    bump_event_version(event_id)
    return {"status": "success"}

@app.get("/api/events/{event_id}/state")
def fetch_event_state(event_id: str):
    conn = get_db()
    cursor = conn.cursor()
    
    cursor.execute("SELECT id, name FROM events WHERE id = ?", (event_id,))
    event_row = cursor.fetchone()
    if not event_row:
        conn.close()
        raise HTTPException(status_code=404, detail="Event not found")
        
    cursor.execute("SELECT id, display_name FROM participants WHERE event_id = ?", (event_id,))
    participants = [{"id": r["id"], "display_name": r["display_name"]} for r in cursor.fetchall()]
    
    participant_ids = [p["id"] for p in participants]
    availability = []
    
    if participant_ids:
        placeholders = ",".join(["?"] * len(participant_ids))
        cursor.execute(f"SELECT participant_id, date, available FROM availability WHERE participant_id IN ({placeholders})", tuple(participant_ids))
        availability = [{"participant_id": r["participant_id"], "date": r["date"], "available": bool(r["available"])} for r in cursor.fetchall()]
        
    conn.close()
    
    return {
        "id": event_row["id"],
        "name": event_row["name"],
        "participants": participants,
        "availability": availability
    }

async def event_stream(event_id: str):
    last_version = -1
    loop = asyncio.get_event_loop()
    while True:
        current_version = event_versions[event_id]
        if current_version != last_version:
            try:
                state = await loop.run_in_executor(None, fetch_event_state, event_id)
                yield f"data: {json.dumps(state)}\n\n"
                last_version = current_version
            except HTTPException as e:
                if e.status_code == 404:
                    yield f"event: error\ndata: {json.dumps({'detail': 'Event not found'})}\n\n"
                    break
        await asyncio.sleep(0.5)

@app.get("/api/events/{event_id}/stream")
async def stream_event_state(event_id: str):
    return StreamingResponse(event_stream(event_id), media_type="text/event-stream")
