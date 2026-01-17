# Calendar Sync (Apps Script)

Google Apps Script project that syncs multiple ICS feeds and Google calendars into a single destination calendar per profile using a two-tier pipeline.

## Architecture

```
ICS Feeds (Playmetrics, Team Manager, etc.)
    ↓ Tier 1 (ICSSync.js)
Intermediate Google Calendars (auto-created)
    ↓ Tier 2 (CalendarSync.js)
Final Destination Calendar (one per profile)
    ↑
Direct Google Calendars (optional)
```

## What You Get
- Tiered sync: ICS → intermediate → merged destination.
- Automatic creation/lookup of intermediate calendars.
- Batch API writes to reduce rate limits.
- Triggerable time-based syncs in Apps Script.

## Prerequisites
- Google account with Calendar access and permission to create calendars.
- Apps Script project with the Calendar API enabled.
- Copy `config/calendars.js.example` to `config/calendars.js` (kept out of git).

## Quick Start

```javascript
// Complete sync (Tier 1 + Tier 2) for a profile
syncTier1AndTier2("child1")

// Sync all configured profiles
syncAllChildren()

// Tier 1 only (ICS feeds → intermediate)
syncICSToIntermediate("child1")

// Tier 2 only (merge to destination)


// Create a trigger based on Tier 1 frequency
installICSyncTrigger("child1")
```

## Setup
1. Copy `config/calendars.js.example` to `config/calendars.js` and fill in your data.
2. Add ICS URLs and destination calendar IDs for each profile.
3. Open the Apps Script editor and run `syncTier1AndTier2("child1")` once to authorize.
4. (Optional) Run `installICSyncTrigger("child1")` to schedule automatic syncs.

## Configuration Reference

### Tier 1: ICS Sync (`ICS_SYNC_PROFILES`)
- `icsFeeds`: Array of `[icsUrl, intermediateCalendarName]` pairs.
- `settings.howFrequent`: Minutes between syncs (used for trigger setup).
- `settings.modifyExistingEvents` / `removeEventsFromCalendar`: Control updates/deletes.
- `addAlerts`: `"yes" | "no" | "default"` for reminder handling.

### Tier 2: Merge (`CALENDAR_MERGE_PROFILES`)
- `sourceCalendars`: Direct Google calendar IDs to merge; Tier 1 calendars are auto-added.
- `destinationCalendar`: Target calendar ID for the merged events.
- `syncSettings`: `syncDaysInPast`, `syncDaysInFuture`, `defaultEventTitle`.

## Operating the Sync
- Manual run: `syncTier1AndTier2("child1")` from the Apps Script editor.
- All profiles: `syncAllChildren()`.
- Clearing intermediate calendars: `clearAllTier1Calendars()` (removes all events in Tier 1 calendars).

## Troubleshooting
- No events syncing: verify ICS URLs in a browser and confirm destination calendar ID.
- Intermediate calendars missing: run `syncICSToIntermediate("child1")` first.
- Duplicate events: ensure `modifyExistingEvents` is `true`; rerun sync.
- Slow or timing out: reduce `syncDaysInPast` / `syncDaysInFuture` or lower the number of feeds.
- Permission errors: re-authorize in Apps Script and confirm calendar edit access.

## Security & Hygiene
- Real config lives in `config/calendars.js` and is git-ignored; keep secrets there.
- Do not commit ICS URLs or calendar IDs from private accounts; use the example file for sharing.
- Rotate ICS tokens/links if they were ever exposed.

## File Map
```
config/
  calendars.js          # Your private config (gitignored)
  calendars.js.example  # Example config
src/
  CalendarSync.js       # Tier 2 + orchestration
  ICSSync.js            # Tier 1 ICS ingestion
  BatchRequest.js       # Batch API helper
  ical.js               # ICS parser library (upstream)
appsscript.json         # GAS manifest
```

## Licensing
- `src/ical.js` is MPL 2.0 (see file header). All other files remain under the repo's license.
