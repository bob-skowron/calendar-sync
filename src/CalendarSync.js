/**
 * Clears all events from all Tier 1 (intermediate) calendars for all profiles in ICS_SYNC_PROFILES
 */
function clearAllTier1Calendars() {
  for (const childName in ICS_SYNC_PROFILES) {
    const profile = ICS_SYNC_PROFILES[childName];
    if (!profile) continue;
    for (let i = 0; i < profile.icsFeeds.length; i++) {
      const intermediateCalendarName = profile.icsFeeds[i][1];
      // Find the calendar by name
      const calendarList = Calendar.CalendarList.list();
      let calendarId = null;
      for (let j = 0; j < calendarList.items.length; j++) {
        if (calendarList.items[j].summary === intermediateCalendarName) {
          calendarId = calendarList.items[j].id;
          break;
        }
      }
      if (!calendarId) {
        Logger.log('Tier 1 calendar not found: ' + intermediateCalendarName);
        continue;
      }
      // Fetch all events
      const events = getCalendarEvents(calendarId);
      Logger.log('Clearing ' + events.length + ' events from ' + intermediateCalendarName);
      for (let k = 0; k < events.length; k++) {
        Calendar.Events.remove(calendarId, events[k].id);
        Utilities.sleep(100); // 100ms delay to avoid rate limit
      }
    }
  }
  Logger.log('All Tier 1 calendars cleared.');
}
/**
 * Calendar Sync Engine
 * Core functionality for synchronizing calendars
 * 
 * TWO-TIER SYNC ARCHITECTURE:
 * ============================================================================
 * Tier 1: ICS Feeds → Intermediate Google Calendars
 *   Implemented in ICSSync.js
 *   Configuration: ICS_SYNC_PROFILES
 * 
 * Tier 2: Multiple Source Calendars → Final Destination
 *   Implemented in this file (CalendarSync.js)
 *   Configuration: CALENDAR_MERGE_PROFILES
 * 
 * MAIN ENTRY POINTS:
 * - syncChildCalendars(childName) - Runs both tiers for a specific child
 * - syncTier1AndTier2(childName) - Full orchestration with error handling
 * ============================================================================
 */

// ============================================================================
// ORCHESTRATION: TIER 1 + TIER 2 COMBINED SYNC
// ============================================================================

/**
 * Complete two-tier sync for a child
 * First syncs ICS feeds to intermediate calendars (Tier 1),
 * then syncs all calendars to the final destination (Tier 2)
 * 
 * @param {string} childName - The child's profile name (e.g., "albie", "theo")
 * @return {Object} Results object with tier1 and tier2 sync results
 */
function syncTier1AndTier2(childName) {
  Logger.log("=".repeat(80));
  Logger.log("COMPLETE SYNC: Both Tiers for " + childName);
  Logger.log("=".repeat(80));

  const results = {
    tier1: {},
    tier2: null,
    success: false,
    error: null
  };

  try {
    // ========================================================================
    // TIER 1: ICS Feeds → Intermediate Calendars
    // ========================================================================
    Logger.log("\n" + "#".repeat(80));
    Logger.log("TIER 1: Syncing ICS feeds to intermediate calendars");
    Logger.log("#".repeat(80));
    
    if (ICS_SYNC_PROFILES[childName]) {
      try {
        results.tier1 = syncICSToIntermediate(childName);
        Logger.log("✓ Tier 1 completed successfully");
      } catch (error) {
        Logger.log("✗ Tier 1 ERROR: " + error);
        results.error = "Tier 1 sync failed: " + error;
      }
    } else {
      Logger.log("ℹ No Tier 1 configuration for " + childName);
    }

    // ========================================================================
    // TIER 2: Intermediate + Direct Calendars → Final Destination
    // ========================================================================
    Logger.log("\n" + "#".repeat(80));
    Logger.log("TIER 2: Syncing calendars to final destination");
    Logger.log("#".repeat(80));
    
    if (CALENDAR_MERGE_PROFILES[childName]) {
      try {
        syncCalendars(childName);
        results.tier2 = "Completed";
        Logger.log("✓ Tier 2 completed successfully");
      } catch (error) {
        Logger.log("✗ Tier 2 ERROR: " + error);
        results.error = (results.error ? results.error + "; " : "") + "Tier 2 sync failed: " + error;
      }
    } else {
      Logger.log("✗ No Tier 2 configuration for " + childName);
      results.error = "No Tier 2 configuration found";
    }

    results.success = !results.error;
    
    Logger.log("\n" + "=".repeat(80));
    Logger.log("SYNC COMPLETE for " + childName);
    Logger.log("Success: " + (results.success ? "YES" : "NO"));
    if (results.error) {
      Logger.log("Errors: " + results.error);
    }
    Logger.log("=".repeat(80));

    return results;
  } catch (error) {
    Logger.log("FATAL ERROR in syncTier1AndTier2: " + error);
    results.error = "Fatal error: " + error;
    return results;
  }
}

/**
 * Shorthand for running complete sync for a child
 * Calls syncTier1AndTier2
 * 
 * @param {string} childName - The child's profile name
 */
function syncChildCalendars(childName) {
  return syncTier1AndTier2(childName);
}

/**
 * Sync all children in one go
 * Runs complete two-tier sync for every configured child
 */
function syncAllChildren() {
  Logger.log("Starting complete sync for all children...");
  
  const children = Object.keys(CALENDAR_MERGE_PROFILES);
  const results = {};
  
  for (let i = 0; i < children.length; i++) {
    const childName = children[i];
    try {
      results[childName] = syncTier1AndTier2(childName);
    } catch (error) {
      Logger.log("ERROR syncing " + childName + ": " + error);
      results[childName] = {
        success: false,
        error: error
      };
    }
  }
  
  Logger.log("\n\nFINAL SUMMARY:");
  for (let childName in results) {
    Logger.log("  " + childName + ": " + (results[childName].success ? "SUCCESS" : "FAILED"));
  }
  
  return results;
}

// ============================================================================
// TIER 2 ONLY: Calendar Merge (used by two-tier orchestration above)
// ============================================================================

/**
 * Synchronize calendars for a specific profile
 * This is TIER 2 - it merges multiple source calendars into one destination
 * Use syncTier1AndTier2() instead for complete two-tier sync
 * 
 * @param {string} profileName - The name of the sync profile (e.g., "albie", "theo")
 */
function syncCalendars(profileName) {
  const profile = getSyncProfile(profileName);
  
  console.log(`Starting calendar sync for: ${profile.name}`);

  // Start time is today at midnight - SYNC_DAYS_IN_PAST
  const startTime = new Date();
  startTime.setHours(0, 0, 0, 0);
  startTime.setDate(startTime.getDate() - profile.syncSettings.syncDaysInPast);

  // End time is today at midnight + SYNC_DAYS_IN_FUTURE
  const endTime = new Date();
  endTime.setHours(0, 0, 0, 0);
  endTime.setDate(endTime.getDate() + profile.syncSettings.syncDaysInFuture + 1);

  // Delete any old events that have been already cloned over.
  const deleteStartTime = new Date();
  deleteStartTime.setFullYear(2000, 0, 1);
  deleteStartTime.setHours(0, 0, 0, 0);

  deleteEvents(profile, deleteStartTime, endTime);
  createEvents(profile, startTime, endTime);
  
  console.log(`Completed calendar sync for: ${profile.name}`);
}

/**
 * Delete old synced events from the destination calendar
 * Identifies synced events by the SEARCH_CHARACTER in the title
 * @param {Object} profile - The sync profile
 * @param {Date} startTime - Start time for deletion range
 * @param {Date} endTime - End time for deletion range
 */
function deleteEvents(profile, startTime, endTime) {
  const destinationCalendarId = profile.destinationCalendar;
  const sharedCalendar = CalendarApp.getCalendarById(destinationCalendarId);

  if (!sharedCalendar) {
    console.log(`Warning: Destination calendar not found: ${destinationCalendarId}`);
    return;
  }

  // Find events with the search character in the title.
  // The `.filter` method is used since the getEvents method seems to return all events.
  // It's a safety check to ensure we only delete marked events.
  const events = sharedCalendar
    .getEvents(startTime, endTime, { search: SEARCH_CHARACTER })
    .filter((event) => event.getTitle().includes(SEARCH_CHARACTER));

  const requestBody = events.map((e) => ({
    method: "DELETE",
    endpoint: `${ENDPOINT_BASE}/${destinationCalendarId}/events/${e.getId().replace("@google.com", "")}`,
  }));

  if (requestBody && requestBody.length) {
    const result = new BatchRequest({
      useFetchAll: true,
      batchPath: "batch/calendar/v3",
      requests: requestBody,
    });

    if (result.length !== requestBody.length) {
      console.log("Warning: Some delete requests failed");
      console.log(result);
    }

    console.log(`${result.length} deleted events between ${startTime} and ${endTime}.`);
  } else {
    console.log("No events to delete.");
  }
}

/**
 * Create new synced events in the destination calendar
 * @param {Object} profile - The sync profile
 * @param {Date} startTime - Start time for event retrieval
 * @param {Date} endTime - End time for event retrieval
 */
function createEvents(profile, startTime, endTime) {
  let requestBody = [];
  const sourceCalendars = profile.sourceCalendars;
  const destinationCalendarId = profile.destinationCalendar;
  const defaultTitle = profile.syncSettings.defaultEventTitle;

  // ============================================================
  // SYNC GOOGLE CALENDARS (INCLUDING TIER 1 INTERMEDIATES)
  // ============================================================
  // Note: Tier 1 ICS syncs should have already completed before this
  // So all calendars here (both direct Google and intermediate) are accessed via Calendar API
  
  for (let calendarName in sourceCalendars) {
    let calendarId = sourceCalendars[calendarName];
    // If placeholder, resolve actual Tier 1 calendar ID by name
    if (calendarId === "GENERATED_BY_TIER_1") {
      // Find the intermediate calendar by name
      const calendarList = Calendar.CalendarList.list();
      let foundId = null;
      for (let j = 0; j < calendarList.items.length; j++) {
        if (calendarList.items[j].summary === calendarName) {
          foundId = calendarList.items[j].id;
          break;
        }
      }
      if (!foundId) {
        console.log(`Tier 1 calendar not found for merge: '${calendarName}'`);
        continue;
      }
      calendarId = foundId;
    }

    try {
      // Find events using the Calendar API for more detailed filtering
      const events = Calendar.Events.list(calendarId, {
        timeMin: startTime.toISOString(),
        timeMax: endTime.toISOString(),
        singleEvents: true,
        orderBy: "startTime",
      });

      // If nothing found, move to next calendar
      if (!(events.items && events.items.length > 0)) {
        console.log(`No events found for calendar: '${calendarName}'.`);
        continue;
      } else {
        console.log(`Found ${events.items.length} events for calendar: '${calendarName}'.`);
      }

      events.items.forEach((event) => {
        // Don't copy "free" events.
        if (event.transparency && event.transparency === "transparent") {
          return;
        }

        // If event.summary is undefined, empty, or null, set it to default title
        if (!event.summary || event.summary === "") {
          event.summary = defaultTitle;
        }

        requestBody.push({
          method: "POST",
          endpoint: `${ENDPOINT_BASE}/${destinationCalendarId}/events?conferenceDataVersion=1`,
          requestBody: {
            summary: `${SEARCH_CHARACTER}${calendarName} ${event.summary}`,
            location: event.location,
            description: event.description,
            start: event.start,
            end: event.end,
            conferenceData: event.conferenceData,
          },
        });
      });
    } catch (error) {
      console.log(`Error processing calendar '${calendarName}': ${error}`);
    }
  }

  if (requestBody && requestBody.length) {
    const result = new BatchRequest({
      batchPath: "batch/calendar/v3",
      requests: requestBody,
    });

    if (result.length !== requestBody.length) {
      console.log("Warning: Some create requests failed");
      console.log(result);
    }

    console.log(`${result.length} events created from calendars between ${startTime} and ${endTime}.`);
  } else {
    console.log("No events to create.");
  }
}

/**
 * Sync all configured profiles
 * Useful for running a complete synchronization across all calendars
 */

// ============================================================================
// CONSTANTS AND HELPERS
// ============================================================================
/**
 * Get a sync profile by name from CALENDAR_MERGE_PROFILES
 * Automatically merges in Tier 1 intermediate calendars from ICS_SYNC_PROFILES
 * so you don't have to define them in both places.
 *
 * @param {string} profileName - Profile name
 * @return {Object} The profile configuration with merged source calendars
 */
function getSyncProfile(profileName) {
  const profile = CALENDAR_MERGE_PROFILES[profileName];

  if (!profile) {
    throw new Error("Profile '" + profileName + "' not found in CALENDAR_MERGE_PROFILES");
  }

  // Create a copy to avoid modifying the original config
  const mergedProfile = JSON.parse(JSON.stringify(profile));

  // Auto-derive Tier 1 intermediate calendars from ICS_SYNC_PROFILES
  // This eliminates the need to define them in both places
  const icsProfile = ICS_SYNC_PROFILES[profileName];
  if (icsProfile && icsProfile.icsFeeds) {
    for (let i = 0; i < icsProfile.icsFeeds.length; i++) {
      const calendarName = icsProfile.icsFeeds[i][1];
      // Only add if not already explicitly defined in sourceCalendars
      if (!mergedProfile.sourceCalendars.hasOwnProperty(calendarName)) {
        mergedProfile.sourceCalendars[calendarName] = "GENERATED_BY_TIER_1";
      }
    }
  }

  return mergedProfile;
}

/**
 * Get list of all available profile names
 * @return {Array<string>} Array of profile names
 */
function getAvailableProfiles() {
  return Object.keys(CALENDAR_MERGE_PROFILES);
}


/**
 * Syncs all ICS feeds for all child profiles, then triggers Tier 2 sync
 * Tier 1: Each child profile's ICS feeds are synced according to their schedule
 * Tier 2: The merge sync is triggered every hour
 */
function syncAllObjects() {
  Logger.log("==== SYNC ALL OBJECTS ====");
  // Sync all ICS feeds for each child profile
  for (var childName in ICS_SYNC_PROFILES) {
    if (ICS_SYNC_PROFILES.hasOwnProperty(childName)) {
      Logger.log("Syncing ICS feeds for: " + childName);
      try {
        syncICSToIntermediate(childName);
      } catch (err) {
        Logger.log("ERROR syncing ICS for " + childName + ": " + err);
      }
    }
  }

  // Merge all Tier 1 calendars into their Tier 2 destination calendars
  try {
    Logger.log("Merging Tier 1 calendars into Tier 2 destination calendars...");
    const children = Object.keys(CALENDAR_MERGE_PROFILES);
    for (let i = 0; i < children.length; i++) {
      const childName = children[i];
      try {
        Logger.log(`Merging for child: ${childName}`);
        syncCalendars(childName);
      } catch (error) {
        Logger.log(`ERROR merging calendars for ${childName}: ${error}`);
      }
    }
  } catch (err) {
    Logger.log("ERROR in Tier 2 merge: " + err);
  }
  Logger.log("==== SYNC ALL OBJECTS COMPLETE ====");
}