/**
 * ICSSync.js - TIER 1: Sync ICS Feeds to Intermediate Google Calendars
 * 
 * This module handles syncing external ICS/iCal feeds to intermediate Google calendars.
 * It is based on the GAS-ICS-Sync approach with the following features:
 * - Fetches events from multiple ICS feed URLs
 * - Creates intermediate calendars if they don't exist
 * - Tracks events with MD5 hashes to prevent duplicates
 * - Supports recurring events and event modifications
 * - Trigger setup for automatic syncing (installSyncTrigger)
 * 
 * USAGE:
 * syncICSToIntermediate(childName) - Syncs all ICS feeds for a child profile
 */

/**
 * Syncs all ICS feeds for a given child to their intermediate calendars
 * 
 * @param {string} childName - The child's profile name (e.g., "albie", "theo")
 * @return {Object} Map of intermediate calendar names to their Google Calendar IDs
 */
function syncICSToIntermediate(childName) {
  const profile = ICS_SYNC_PROFILES[childName];
  if (!profile) {
    Logger.log("ERROR: Child profile '" + childName + "' not found in ICS_SYNC_PROFILES");
    return {};
  }

  Logger.log("=".repeat(70));
  Logger.log("TIER 1 SYNC: ICS Feeds → Intermediate Calendars for " + childName);
  Logger.log("=".repeat(70));

  const settings = profile.settings;
  const intermediateCalendars = {};

  // Process each ICS feed
  for (let i = 0; i < profile.icsFeeds.length; i++) {
    const icsUrl = profile.icsFeeds[i][0];
    const intermediateCalendarName = profile.icsFeeds[i][1];

    Logger.log("\n" + "-".repeat(70));
    Logger.log("Processing ICS feed: " + icsUrl);
    Logger.log("Target calendar: " + intermediateCalendarName);
    Logger.log("-".repeat(70));

    try {
      // Get or create the intermediate calendar
      const intermediateCalendar = setupTargetCalendar(intermediateCalendarName);
      intermediateCalendars[intermediateCalendarName] = intermediateCalendar.id;
      Logger.log("Intermediate calendar ID: " + intermediateCalendar.id);

      // Fetch the ICS content
      const icsContent = fetchICSContent(icsUrl);
      if (!icsContent) {
        Logger.log("WARNING: Failed to fetch ICS content from " + icsUrl);
        continue;
      }

      // Parse ICS events
      const icsEvents = parseICSContent(icsContent);
      Logger.log("Parsed " + icsEvents.length + " events from ICS feed");

      // Get existing events in the calendar
      const existingEvents = getCalendarEvents(intermediateCalendar.id);
      Logger.log("Found " + existingEvents.length + " existing events in " + intermediateCalendarName);

      // Sync events (add, update, delete)
      syncEventsToCalendar(
        icsEvents,
        existingEvents,
        intermediateCalendar.id,
        settings
      );

      Logger.log("✓ Sync completed for " + intermediateCalendarName);
    } catch (error) {
      Logger.log("ERROR syncing " + intermediateCalendarName + ": " + error);
    }
  }

  Logger.log("\n" + "=".repeat(70));
  Logger.log("Tier 1 sync complete. Intermediate calendars: " + JSON.stringify(intermediateCalendars));
  Logger.log("=".repeat(70));

  return intermediateCalendars;
}

/**
 * Fetches ICS content from a URL
 * @param {string} url - The URL to fetch (supports both http:// and webcal://)
 * @return {string|null} The ICS content, or null if fetch fails
 */
function fetchICSContent(url) {
  try {
    // Convert webcal:// to https://
    const fetchUrl = url.replace("webcal://", "https://");
    
    const response = UrlFetchApp.fetch(fetchUrl, {
      validateHttpsCertificates: false,
      muteHttpExceptions: true,
      timeout: 30000
    });

    if (response.getResponseCode() === 200) {
      return response.getContentText();
    } else {
      Logger.log("ERROR: HTTP " + response.getResponseCode() + " when fetching " + url);
      return null;
    }
  } catch (error) {
    Logger.log("ERROR fetching ICS: " + error);
    return null;
  }
}

/**
 * Parses ICS content and extracts VEVENT components
 * @param {string} icsContent - The raw ICS content
 * @return {Array<Object>} Array of parsed event objects
 */
function parseICSContent(icsContent) {
  try {
    // Use ical.js for robust ICS parsing
    var icalComponent = ICAL.parse(icsContent);
    var comp = new ICAL.Component(icalComponent);
    var veventComponents = comp.getAllSubcomponents("vevent");
    return veventComponents.map(function(vcomp) {
      var event = new ICAL.Event(vcomp);
      return {
        uid: event.uid || "",
        summary: event.summary || "Untitled",
        dtstart: event.startDate,
        dtend: event.endDate,
        description: event.description || "",
        location: event.location || "",
        md5: md5Hex(vcomp.toString()),
        raw: vcomp.toString(),
        icalEvent: event
      };
    });
  } catch (error) {
    Logger.log("ERROR parsing ICS: " + error);
    return [];
  }
}

/**
 * Compute a deterministic hex MD5 string for stable event comparisons
 */
function md5Hex(str) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, str);
  return bytes
    .map(function(b) {
      const unsigned = b < 0 ? b + 256 : b;
      return unsigned.toString(16).padStart(2, "0");
    })
    .join("");
}

/**
 * Gets all events from a Google Calendar
 * @param {string} calendarId - The Google Calendar ID
 * @return {Array<Object>} Array of calendar events
 */
function getCalendarEvents(calendarId) {
  try {
    const events = [];
    let pageToken;

    do {
      const options = {
        showDeleted: false,
        privateExtendedProperty: "fromGAS=true",
        maxResults: 2500,
        pageToken: pageToken
      };

      const response = Calendar.Events.list(calendarId, options);
      if (response.items) {
        events.push(...response.items);
      }
      pageToken = response.nextPageToken;
    } while (pageToken);

    return events;
  } catch (error) {
    Logger.log("ERROR fetching calendar events: " + error);
    return [];
  }
}

/**
 * Syncs ICS events to a Google Calendar
 * Handles adding new events, updating existing ones, and removing deleted ones
 * 
 * @param {Array<Object>} icsEvents - Events parsed from ICS feed
 * @param {Array<Object>} calendarEvents - Existing events in Google Calendar
 * @param {string} calendarId - Target Google Calendar ID
 * @param {Object} settings - Sync settings
 */
function syncEventsToCalendar(icsEvents, calendarEvents, calendarId, settings) {
  let addCount = 0;
  let updateCount = 0;
  let deleteCount = 0;

  // Build maps for quick lookup
  const icsUidMap = {};
  const calendarMd5Map = {};
  const calendarUidMap = {};

  icsEvents.forEach(function(evt) {
    icsUidMap[evt.uid] = evt;
  });

  calendarEvents.forEach(function(evt) {
    if (evt.extendedProperties && evt.extendedProperties.private) {
      const uid = evt.extendedProperties.private["id"];
      const md5 = evt.extendedProperties.private["MD5"];
      if (uid) calendarUidMap[uid] = evt;
      if (md5) calendarMd5Map[md5] = evt;
    }
  });

  // Process each ICS event
  icsEvents.forEach(function(icsEvent) {
    if (!settings.addEventsToCalendar && !settings.modifyExistingEvents) {
      return;
    }

    // Check if event already exists
    const existingEvent = calendarUidMap[icsEvent.uid] || calendarMd5Map[icsEvent.md5];

    if (existingEvent) {
      // Event exists - check if it needs updating
      if (settings.modifyExistingEvents && existingEvent.extendedProperties.private["MD5"] !== icsEvent.md5) {
        Logger.log("Updating event: " + icsEvent.summary);
        updateEventInCalendar(icsEvent, existingEvent, calendarId);
        updateCount++;
      } else {
        Logger.log("Skipping unchanged event: " + icsEvent.summary);
      }
    } else {
      // New event - add it
      if (settings.addEventsToCalendar) {
        Logger.log("Adding new event: " + icsEvent.summary);
        createEventInCalendar(icsEvent, calendarId);
        addCount++;
      }
    }
  });

  // Remove events that no longer exist in ICS feed
  if (settings.removeEventsFromCalendar) {
    calendarEvents.forEach(function(calEvent) {
      if (calEvent.extendedProperties && calEvent.extendedProperties.private) {
        const uid = calEvent.extendedProperties.private["id"];
        if (uid && !icsUidMap[uid]) {
          Logger.log("Removing deleted event: " + calEvent.summary);
          Calendar.Events.remove(calendarId, calEvent.id);
          deleteCount++;
        }
      }
    });
  }

  Logger.log("Sync results - Added: " + addCount + ", Updated: " + updateCount + ", Deleted: " + deleteCount);
}

/**
 * Creates a Google Calendar event from an ICS event
 * @param {Object} icsEvent - Parsed ICS event object
 * @param {string} calendarId - Target Google Calendar ID
 */
function createEventInCalendar(icsEvent, calendarId) {
  try {
    const eventData = {
      summary: icsEvent.summary,
      description: icsEvent.description,
      location: icsEvent.location,
      start: getEventStartTime(icsEvent),
      end: getEventEndTime(icsEvent),
      extendedProperties: {
        private: {
          "id": icsEvent.uid,
          "MD5": icsEvent.md5,
          "fromGAS": "true"
        }
      },
      reminders: {
        useDefault: false,
        overrides: []
      }
    };

    Calendar.Events.insert(eventData, calendarId);
  } catch (error) {
    Logger.log("ERROR creating event: " + error);
  }
}

/**
 * Updates a Google Calendar event with ICS event data
 * @param {Object} icsEvent - Parsed ICS event object
 * @param {Object} existingEvent - Existing Google Calendar event
 * @param {string} calendarId - Target Google Calendar ID
 */
function updateEventInCalendar(icsEvent, existingEvent, calendarId) {
  try {
    existingEvent.summary = icsEvent.summary;
    existingEvent.description = icsEvent.description;
    existingEvent.location = icsEvent.location;
    existingEvent.start = getEventStartTime(icsEvent);
    existingEvent.end = getEventEndTime(icsEvent);
    
    if (!existingEvent.extendedProperties) {
      existingEvent.extendedProperties = { private: {} };
    }
    existingEvent.extendedProperties.private["MD5"] = icsEvent.md5;

    Calendar.Events.update(existingEvent, calendarId, existingEvent.id);
  } catch (error) {
    Logger.log("ERROR updating event: " + error);
  }
}

/**
 * Extracts start time from an ICS event
 * @param {Object} icsEvent - Parsed ICS event
 * @return {Object} Google Calendar event start time object
 */
function getEventStartTime(icsEvent) {
  const dtstart = icsEvent.dtstart;
  if (!dtstart) {
    return { date: new Date().toISOString().split("T")[0] };
  }
  // Parse ICS date string
  // All-day event: YYYYMMDD
  // Timed event: YYYYMMDDTHHMMSSZ or YYYYMMDDTHHMMSS
  let dateObj;
  if (/^\d{8}$/.test(dtstart)) {
    // All-day event
    const year = dtstart.substr(0,4);
    const month = dtstart.substr(4,2);
    const day = dtstart.substr(6,2);
    dateObj = new Date(year + '-' + month + '-' + day);
    return { date: dateObj.toISOString().split('T')[0] };
  } else if (/^\d{8}T\d{6}Z?$/.test(dtstart)) {
    // Timed event
    const year = dtstart.substr(0,4);
    const month = dtstart.substr(4,2);
    const day = dtstart.substr(6,2);
    const hour = dtstart.substr(9,2);
    const min = dtstart.substr(11,2);
    const sec = dtstart.substr(13,2);
    if (dtstart.endsWith('Z')) {
      dateObj = new Date(Date.UTC(year, month-1, day, hour, min, sec));
    } else {
      dateObj = new Date(year, month-1, day, hour, min, sec);
    }
    return { dateTime: dateObj.toISOString() };
  } else {
    // Fallback: try to parse as ISO
    dateObj = new Date(dtstart);
    if (!isNaN(dateObj.getTime())) {
      return { dateTime: dateObj.toISOString() };
    } else {
      return { date: new Date().toISOString().split('T')[0] };
    }
  }
}

/**
 * Extracts end time from an ICS event
 * @param {Object} icsEvent - Parsed ICS event
 * @return {Object} Google Calendar event end time object
 */
function getEventEndTime(icsEvent) {
  const dtend = icsEvent.dtend;
  if (!dtend) {
    const startTime = getEventStartTime(icsEvent);
    if (startTime.date) {
      // All-day event - end date is one day later
      const date = new Date(startTime.date);
      date.setDate(date.getDate() + 1);
      return { date: date.toISOString().split('T')[0] };
    } else {
      // Timed event - add 1 hour
      const dateTime = new Date(startTime.dateTime);
      dateTime.setHours(dateTime.getHours() + 1);
      return { dateTime: dateTime.toISOString() };
    }
  }
  // Parse ICS date string
  let dateObj;
  if (/^\d{8}$/.test(dtend)) {
    // All-day event
    const year = dtend.substr(0,4);
    const month = dtend.substr(4,2);
    const day = dtend.substr(6,2);
    dateObj = new Date(year + '-' + month + '-' + day);
    return { date: dateObj.toISOString().split('T')[0] };
  } else if (/^\d{8}T\d{6}Z?$/.test(dtend)) {
    // Timed event
    const year = dtend.substr(0,4);
    const month = dtend.substr(4,2);
    const day = dtend.substr(6,2);
    const hour = dtend.substr(9,2);
    const min = dtend.substr(11,2);
    const sec = dtend.substr(13,2);
    if (dtend.endsWith('Z')) {
      dateObj = new Date(Date.UTC(year, month-1, day, hour, min, sec));
    } else {
      dateObj = new Date(year, month-1, day, hour, min, sec);
    }
    return { dateTime: dateObj.toISOString() };
  } else {
    // Fallback: try to parse as ISO
    dateObj = new Date(dtend);
    if (!isNaN(dateObj.getTime())) {
      return { dateTime: dateObj.toISOString() };
    } else {
      return { date: new Date().toISOString().split('T')[0] };
    }
  }
}

/**
 * Gets or creates a Google Calendar with the specified name
 * This function is called by Tier 1 to create intermediate calendars
 * 
 * @param {string} calendarName - The name for the calendar
 * @return {Object} The Calendar resource object with 'id' and 'summary' properties
 */
function setupTargetCalendar(calendarName) {
  try {
    // First, try to find an existing calendar with this name
    const calendarList = Calendar.CalendarList.list();
    for (let i = 0; i < calendarList.items.length; i++) {
      if (calendarList.items[i].summary === calendarName) {
        Logger.log("Found existing calendar: " + calendarName);
        return calendarList.items[i];
      }
    }

    // Calendar doesn't exist, create it
    Logger.log("Creating new calendar: " + calendarName);
    const newCalendar = Calendar.Calendars.insert({
      summary: calendarName,
      description: "Intermediate calendar created by GAS-ICS-Sync for syncing ICS feeds"
    });

    Logger.log("Created calendar with ID: " + newCalendar.id);
    return newCalendar;
  } catch (error) {
    Logger.log("ERROR in setupTargetCalendar: " + error);
    throw error;
  }
}

/**
 * Installs a time-based trigger that runs syncAllObjects (Tier 1 + Tier 2 for all profiles)
 * This should be called once to set up the sync schedule
 *
 * Time-driven triggers can't pass arguments, so a single trigger covers every profile.
 * Frequency is the smallest settings.howFrequent across ICS_SYNC_PROFILES (default 15).
 */
function installSyncTrigger() {
  let frequency = null;
  for (const childName in ICS_SYNC_PROFILES) {
    const howFrequent = ICS_SYNC_PROFILES[childName].settings && ICS_SYNC_PROFILES[childName].settings.howFrequent;
    if (howFrequent && (frequency === null || howFrequent < frequency)) {
      frequency = howFrequent;
    }
  }
  const adjustedMinutes = getValidTriggerFrequency(frequency || 15);

  // Delete any existing sync triggers so only one remains
  deleteAllTriggers();

  // Create new trigger
  let trigger = ScriptApp.newTrigger("syncAllObjects").timeBased();
  if (adjustedMinutes >= 1440) {
    trigger = trigger.everyDays(1);
  } else if (adjustedMinutes >= 60) {
    trigger = trigger.everyHours(adjustedMinutes / 60);
  } else {
    trigger = trigger.everyMinutes(adjustedMinutes);
  }
  trigger.create();

  Logger.log("Installed syncAllObjects trigger every " + adjustedMinutes + " minutes");
}

/**
 * Validates and adjusts trigger frequency to values Apps Script supports
 * (everyMinutes: 5, 10, 15, 30; everyHours: 1, 2, 4, 6, 8, 12; everyDays: 1)
 * @param {number} minutes - Requested frequency in minutes
 * @return {number} Valid frequency in minutes
 */
function getValidTriggerFrequency(minutes) {
  const validFrequencies = [5, 10, 15, 30, 60, 120, 240, 360, 480, 720, 1440];

  for (let i = 0; i < validFrequencies.length; i++) {
    if (validFrequencies[i] >= minutes) {
      return validFrequencies[i];
    }
  }

  return 1440; // Max 24 hours
}

/**
 * Deletes all sync triggers (including legacy Tier 1-only triggers)
 */
function deleteAllTriggers() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (["syncAllObjects", "syncICSToIntermediate", "installICSyncTrigger"].includes(triggers[i].getHandlerFunction())) {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
}
