# Calendar Sync (Apps Script)

Google Apps Script project that pulls ICS feeds (Playmetrics, GameChanger/Team Manager, etc.) and Google calendars into one destination calendar per profile (for example, one per child), using a two-tier pipeline.

## How It Works

```
ICS Feeds (Playmetrics, Team Manager, etc.)
    ↓ Tier 1 (ICSSync.js)
Intermediate Google Calendars (auto-created, one per feed)
    ↓ Tier 2 (CalendarSync.js)
Destination Calendar (one per profile)
    ↑
Direct Google Calendars (optional, e.g. a school calendar)
```

- **Tier 1** fetches each ICS feed and mirrors its events into an intermediate Google calendar named after the feed. It creates the calendar if it doesn't exist, then adds, updates and removes events to match the feed.
- **Tier 2** clears previously synced events from the destination calendar and copies in events from the profile's intermediate calendars plus any direct Google calendars you list. Synced events are marked with an invisible zero-width character (`​`) at the start of the title. Only marked events are ever deleted, so events you add by hand to the destination calendar are left alone.

---

## Setup Guide

### Step 1: Create the destination calendar(s)

Create one destination calendar per profile. This is the calendar you (and anyone you share it with) will look at.

1. Open [Google Calendar](https://calendar.google.com) in a browser, signed in as the account that will run the script.
2. In the left sidebar, click **+** next to **Other calendars** and choose **Create new calendar**.
3. Enter a name (e.g. `Child 1 – All Activities`) and click **Create calendar**.
4. Repeat for each profile.

> Do **not** create the intermediate (Tier 1) calendars yourself. The script creates them on its first run.

### Step 2: Find a Google calendar ID

You need the ID of every destination calendar and every direct source calendar.

1. In Google Calendar, hover over the calendar in the left sidebar, click the **⋮** menu, and choose **Settings and sharing**.
2. Scroll down to the **Integrate calendar** section.
3. Copy the **Calendar ID**. It looks like:
   ```
   abc123def456...@group.calendar.google.com
   ```
   For your main (primary) calendar, the ID is your Gmail address.

### Step 3 (optional): Add calendars owned by someone else

To merge a calendar that belongs to another account, such as a school calendar or a partner's calendar:

1. The owner opens **Settings and sharing** for that calendar → **Share with specific people or groups** → adds the account that runs the script, with at least **See all event details**.
2. The script's account accepts the invite, or adds the calendar via **Other calendars → + → Subscribe to calendar**.
3. Get the Calendar ID as in Step 2 (the owner can copy it from their settings).

### Step 4 (optional): Share the destination calendar

To let family members see the merged calendar, open the destination calendar's **Settings and sharing** → **Share with specific people or groups** → add them with **See all event details**.

### Step 5: Get your ICS feed URLs

In each team or club app, look for a **Subscribe**, **Sync to calendar**, or **Export calendar** option and copy the link. Both `https://` and `webcal://` links work (`webcal://` is converted to `https://` automatically).

To test a link, paste it into a browser (use `https://` in place of `webcal://`). It should download or show a text file that starts with `BEGIN:VCALENDAR`.

> These URLs usually contain a private token. Treat them like passwords (see [Security](#security--hygiene)).

### Step 6: Create the Apps Script project

1. Go to [script.google.com](https://script.google.com) and click **New project**. Rename it (e.g. `Calendar Sync`).
2. **Enable the Calendar advanced service:** in the left sidebar, click **+** next to **Services**, choose **Google Calendar API**, keep version **v3** and identifier **Calendar**, then click **Add**.
3. **Show the manifest:** open **Project Settings** (gear icon) and tick **Show "appsscript.json" manifest file in editor**. Replace its contents with `config/appscript.json` from this repo. This sets the time zone, OAuth scopes and Calendar service.
   - Change `"timeZone"` if you are not in `America/Chicago`. It controls how Tier 2 computes "today" for the sync window.
4. **Add the script files:** click **+** next to **Files** → **Script** for each file below, then paste in its contents (Apps Script adds the `.gs` extension itself):

   | Apps Script file | Copy from |
   |---|---|
   | `calendars` | `config/calendars.js` (your filled-in copy, see Step 7) |
   | `BatchRequest` | `src/BatchRequest.js` |
   | `CalendarSync` | `src/CalendarSync.js` |
   | `ICSSync` | `src/ICSSync.js` |
   | `ical.js` | `src/ical.js` |

### Step 7: Fill in the configuration

Copy `config/calendars.js.example` to `config/calendars.js` (git-ignored) and edit it. Profile keys (`child1`, etc.) must match between `ICS_SYNC_PROFILES` and `CALENDAR_MERGE_PROFILES`.

```javascript
const ICS_SYNC_PROFILES = {
  child1: {
    icsFeeds: [
      // [ ICS URL from Step 5,         name for the auto-created intermediate calendar ]
      ["webcal://example.com/team.ics", "Child 1 Soccer"],
      ["https://example.com/club.ics",  "Child 1 Club"],
    ],
    settings: {
      howFrequent: 15,
      addEventsToCalendar: true,
      modifyExistingEvents: true,
      removeEventsFromCalendar: true,
      // ...
    },
  },
};

const CALENDAR_MERGE_PROFILES = {
  child1: {
    name: "Child 1 Calendar Sync",
    sourceCalendars: {
      // Direct Google calendars only (Step 2 / Step 3). Tier 1 calendars are added automatically.
      "School": "school-calendar-id@group.calendar.google.com",
    },
    destinationCalendar: "destination-id@group.calendar.google.com", // from Step 1 + 2
    syncSettings: {
      syncDaysInPast: 7,
      syncDaysInFuture: 120,
      defaultEventTitle: "Busy",
    },
  },
};
```

Rules for intermediate calendar names (the second value in each `icsFeeds` entry):
- Each name must be **unique** across all profiles and must not match any existing calendar in the account. The script finds calendars by name and uses the first match.
- Don't rename an intermediate calendar in Google Calendar later. The script would no longer find it and would create a new one. To rename one, change the name in the config, then delete the old calendar.

### Step 8: Authorize and run the first sync

1. In the Apps Script editor, open `CalendarSync`, select `syncAllObjects` in the function dropdown, and click **Run**.
2. Approve the authorization prompts. If you see *"Google hasn't verified this app"*, click **Advanced → Go to Calendar Sync (unsafe)**. This is expected for your own personal scripts.
3. Check the **Execution log**. You should see the intermediate calendars being created and events added. The intermediate calendars also appear in your Google Calendar sidebar, and you can hide them there.

To sync a single profile, you can instead run `syncTier1AndTier2("child1")`. The editor's Run button can't pass arguments, so either add a small wrapper function (e.g. `function syncChild1() { syncTier1AndTier2("child1"); }`) or use `syncAllObjects`.

### Step 9: Schedule automatic syncs

In the Apps Script editor, select `installSyncTrigger` in the function dropdown and click **Run**. It will:
- Remove any existing sync triggers, including old Tier 1-only ones, so only one remains.
- Create one time-driven trigger that runs `syncAllObjects` (both tiers, all profiles).
- Use the smallest `howFrequent` across your ICS profiles, rounded up to an interval Apps Script supports (5, 10, 15 or 30 minutes; 1, 2, 4, 6, 8 or 12 hours; or daily).

To confirm it worked, open **Triggers** (alarm clock icon). To stop automatic syncing, run `deleteAllTriggers()`.

---

## Function Reference

| Function | What it does |
|---|---|
| `syncAllObjects()` | Tier 1 for every ICS profile, then Tier 2 for every merge profile. **Best for triggers.** |
| `syncAllChildren()` | `syncTier1AndTier2` for each profile in `CALENDAR_MERGE_PROFILES`. |
| `syncTier1AndTier2(name)` | Full sync (Tier 1 + Tier 2) for one profile. `syncChildCalendars(name)` is an alias. |
| `syncICSToIntermediate(name)` | Tier 1 only: ICS feeds → intermediate calendars. |
| `syncCalendars(name)` | Tier 2 only: intermediate + direct calendars → destination. |
| `clearAllTier1Calendars()` | Deletes all script-created events from every intermediate calendar. They repopulate on the next sync. |
| `installSyncTrigger()` | Replaces existing sync triggers with one time-driven trigger for `syncAllObjects` (see Step 9). |
| `deleteAllTriggers()` | Removes all sync triggers (`syncAllObjects`, plus legacy `syncICSToIntermediate` / `installICSyncTrigger`). |

## Configuration Reference

### Tier 1: `ICS_SYNC_PROFILES`
- `icsFeeds`: array of `[icsUrl, intermediateCalendarName]` pairs.
- `settings.addEventsToCalendar`: add new feed events.
- `settings.modifyExistingEvents`: update events whose content changed in the feed.
- `settings.removeEventsFromCalendar`: delete events that disappeared from the feed.
- `settings.howFrequent`: minutes between syncs. `installSyncTrigger` uses the smallest value across all profiles.
- The other keys in the example (`addAlerts`, `onlyFutureEvents`, `removePastEventsFromCalendar`, `addOrganizerToTitle`, `descriptionAsTitles`, `addCalendarNameToTitle`, reminders, `addTasks`, `emailSummary`, `emailAddress`) are **not currently used** by the code. Intermediate events are always created with no reminders.

### Tier 2: `CALENDAR_MERGE_PROFILES`
- `name`: label used in logs.
- `sourceCalendars`: `{ "Label": "calendarId" }` for direct Google calendars. The profile's Tier 1 calendars are added automatically.
- `destinationCalendar`: destination calendar ID.
- `syncSettings.syncDaysInPast` / `syncDaysInFuture`: the window of events copied into the destination.
- `syncSettings.defaultEventTitle`: title used when a source event has none.

Tier 2 notes:
- Events marked **Free** (transparent) in a source calendar are skipped.
- Each run deletes **all** previously synced events in the destination, back to the year 2000, then recreates only those inside the window. Synced events older than `syncDaysInPast` therefore disappear from the destination.

### Global constants
- `SEARCH_CHARACTER`: invisible marker for synced events. Don't change it after the first sync, or old events won't be cleaned up.
- `ENDPOINT_BASE`: Calendar API base URL for batch requests.
- `TIME_ZONE`: currently unused. The time zone comes from `appsscript.json`.

## Troubleshooting
- **No events syncing:** open the ICS URL in a browser (Step 5) and double-check the destination calendar ID (Step 2). Read the Execution log for `HTTP 4xx` or `ERROR` lines.
- **"Tier 1 calendar not found for merge":** run `syncICSToIntermediate` (or `syncAllObjects`) first, and check that nobody renamed the intermediate calendar.
- **"Destination calendar not found":** the ID is wrong, or the script's account lacks edit access to that calendar.
- **Duplicate events in the destination:** make sure only one trigger runs the sync (check **Triggers**) and that `SEARCH_CHARACTER` hasn't changed.
- **Stale events in an intermediate calendar:** make sure `removeEventsFromCalendar` is `true`, or run `clearAllTier1Calendars()` and sync again.
- **Timeouts (6-minute limit):** reduce `syncDaysInFuture`, cut the number of feeds, or split profiles across separate triggers.
- **Permission errors:** confirm the Calendar advanced service is enabled (Step 6), re-run a function to re-authorize, and confirm edit access to the destination calendar.

## Security & Hygiene
- Real config lives in `config/calendars.js`, which is git-ignored. Keep ICS URLs and calendar IDs there only.
- A project export from Apps Script (the Download project JSON) **includes your config with live ICS tokens**. Don't share or commit it.
- Rotate ICS links in the team apps if they were ever exposed.

## File Map
```
config/
  appscript.json        # GAS manifest (paste into appsscript.json in the editor)
  calendars.js          # Your private config (gitignored)
  calendars.js.example  # Example config
src/
  CalendarSync.js       # Tier 2 + orchestration
  ICSSync.js            # Tier 1 ICS ingestion
  BatchRequest.js       # Batch API helper (used by Tier 2)
  ical.js               # ICS parser library (upstream)
```

## Licensing
- `src/ical.js` is MPL 2.0 (see file header). All other files remain under the repo's license.
