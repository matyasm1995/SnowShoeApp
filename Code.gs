var SPREADSHEET_ID = "1IIbTbdW2iXFpGfqyfWA1XspqtuNyXne0hloB9kRcCYE";
var MANAGER_NOTES_SPREADSHEET_ID = "18KZNOcoEvqWNqSMBZq9tGvSkVGnE180Yd-yV8V7-TjY";
var ENABLE_MANAGER_NOTES = false; // Disabled while guide manager is not using it (saves ~0.5s per sync)
var GUIDE_MANUAL_DOC_ID = "1WbaLe9Ef2cTMNu4jiQwp4hpajYmUgfOWACfNz5Ij8nM";
var GUIDE_MANUAL_FALLBACK_DOC_ID = "1QwoCOJYnax4mo4Jtr-v6ocFb5ovDHE-vTBUk_-Lv-Kc";
var SHARED_ROSTER_PREFIX = "ROSTER_V1_";
var FORM_RESPONSE_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSet1ZR3f0FfgFLuB1IqgSPxjWaq72tMdtfks9EEpz__FYFeFA/formResponse";
var BUG_REPORT_FORM_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSdBPkVDPkJrYCK2LKHsAEi3Lze0x_d-ZMTfdiD-WJz_EYFVRg/formResponse";

var MAX_ROWS = 260;
var MAX_COLS = 110; // Covers staff columns BQ..CZ (up to col 106) and ship column BB
var STYLE_MAX_COLS = 68; // Notes, backgrounds, and strikethrough are only used in cols 1..68 (tours & guide notes)
var FULL_V2_CACHE_TTL_SEC = 60; // Shared cache for automatic syncs; manual Sync sends force=1 for live read
var CACHE_CHUNK_CHARS = 85000;

var MONTH_NAMES = [
  "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
  "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"
];

function computeMd5Hex(inputStr) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.MD5,
    inputStr,
    Utilities.Charset.UTF_8
  );
  var hex = "";
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    var s = b.toString(16);
    if (s.length === 1) s = "0" + s;
    hex += s;
  }
  return hex;
}

function getChunkedScriptCache(baseKey) {
  try {
    var cache = CacheService.getScriptCache();
    var metaRaw = cache.get(baseKey + "_meta");
    if (!metaRaw) return null;
    var meta = JSON.parse(metaRaw);
    if (!meta || !meta.chunks || meta.chunks < 1) return null;
    return { meta: meta, cache: cache };
  } catch (e) {
    return null;
  }
}

function readChunkedScriptCachePayload(baseKey, meta, cache) {
  try {
    var keys = [];
    for (var i = 0; i < meta.chunks; i++) {
      keys.push(baseKey + "_" + i);
    }
    var map = cache.getAll(keys);
    var out = "";
    for (var j = 0; j < keys.length; j++) {
      var part = map[keys[j]];
      if (part === undefined || part === null) return null;
      out += part;
    }
    return out;
  } catch (e) {
    return null;
  }
}

function putChunkedScriptCache(baseKey, payloadStr, hash, ttlSec) {
  try {
    if (!payloadStr || payloadStr.length > CACHE_CHUNK_CHARS * 4) return;
    var cache = CacheService.getScriptCache();
    var chunks = Math.ceil(payloadStr.length / CACHE_CHUNK_CHARS);
    var toPut = {};
    for (var i = 0; i < chunks; i++) {
      toPut[baseKey + "_" + i] = payloadStr.substring(
        i * CACHE_CHUNK_CHARS,
        (i + 1) * CACHE_CHUNK_CHARS
      );
    }
    toPut[baseKey + "_meta"] = JSON.stringify({ chunks: chunks, hash: hash || "" });
    cache.putAll(toPut, ttlSec);
  } catch (e) {}
}

function buildWindowDateSet(daysAhead) {
  var allowed = {};
  var now = new Date();
  // Include 14 days in the past (for reviewing recent shifts/post-trip reports) through daysAhead
  for (var offset = -14; offset <= daysAhead; offset++) {
    var d = new Date(now.getTime() + offset * 86400000);
    var monthIdx = parseInt(Utilities.formatDate(d, "Europe/Oslo", "M"), 10) - 1;
    var dayNum = parseInt(Utilities.formatDate(d, "Europe/Oslo", "d"), 10);
    var monthName = MONTH_NAMES[monthIdx] || "";
    if (monthName && dayNum > 0) {
      allowed[monthName + ":" + dayNum] = true;
    }
  }
  return allowed;
}

function fetchSheetCommentsForTab(tabName) {
  var comments = [];
  var result = Sheets.Spreadsheets.get(SPREADSHEET_ID, {
    commentsViewMode: "COMMENTS_VIEW_MODE_INCLUDED",
    fields:
      "comments(commentId,anchorId,status,plainTextQuote," +
      "headPost(postId,content,author(displayName,user,me)," +
      "createTime,updateTime)," +
      "replies(postId,content,author(displayName,user,me)," +
      "createTime,updateTime))," +
      "sheets(properties(sheetId,title)," +
      "commentAnchors(anchorId,range(sheetId,startRowIndex," +
      "endRowIndex,startColumnIndex,endColumnIndex)))"
  });

  var anchorMap = {};
  (result.sheets || []).forEach(function(s) {
    var sheetName = s.properties.title;
    (s.commentAnchors || []).forEach(function(anchor) {
      anchorMap[anchor.anchorId] = {
        sheet: sheetName,
        range: anchor.range
      };
    });
  });

  function columnLetter(n) {
    var letter = "";
    while (n > 0) {
      var remainder = (n - 1) % 26;
      letter = String.fromCharCode(65 + remainder) + letter;
      n = Math.floor((n - 1) / 26);
    }
    return letter;
  }

  function formatPost(post) {
    if (!post) return null;
    return {
      postId: post.postId || "",
      content: post.content || "",
      author: post.author ? post.author.displayName || "" : "",
      authorId: post.author ? post.author.user || "" : "",
      createdTime: post.createTime || "",
      updatedTime: post.updateTime || ""
    };
  }

  (result.comments || []).forEach(function(c) {
    var location = anchorMap[c.anchorId] || null;
    if (location && location.sheet !== tabName) {
      return;
    }

    var cell = null;
    var cellRange = null;
    var row = null;
    var column = null;

    if (location && location.range) {
      var r = location.range;
      var startRow = r.startRowIndex + 1;
      var endRow = r.endRowIndex;
      var startCol = r.startColumnIndex + 1;
      var endCol = r.endColumnIndex;

      var startCell = columnLetter(startCol) + startRow;
      var endCell = columnLetter(endCol) + endRow;

      cell = startCell === endCell ? startCell : startCell + ":" + endCell;
      cellRange = {
        startRow: startRow,
        endRow: endRow,
        startColumn: startCol,
        endColumn: endCol
      };
      row = startRow;
      column = startCol;
    }

    var headPost = formatPost(c.headPost);
    var replies = (c.replies || []).map(function(reply) {
      return formatPost(reply);
    });

    comments.push({
      commentId: c.commentId || "",
      comment: headPost ? headPost.content : "",
      author: headPost ? headPost.author : "",
      authorId: headPost ? headPost.authorId : "",
      createdTime: headPost ? headPost.createTime : "",
      updatedTime: headPost ? headPost.updateTime : "",
      status: c.status || "UNKNOWN",
      quotedText: c.plainTextQuote || "",
      sheet: location ? location.sheet : null,
      cell: cell,
      row: row,
      column: column,
      cellRange: cellRange,
      replyCount: replies.length,
      replies: replies
    });
  });

  return comments;
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = String(params.action || "").trim();
    if (action === "guideManual") {
      return handleGetGuideManual(params);
    }
    if (action === "sharedRoster") {
      return handleGetSharedRoster(params);
    }
    if (action === "morningBriefing") {
      return handleGetMorningBriefing(params);
    }
    if (action === "fullSeason") {
      return handleGetFullSeason(params);
    }

    var isCompactV2 = String(params.v || "") === "2";
    var isLite = isCompactV2 && String(params.lite || "") === "1";
    var forceRefresh = String(params.force || "") === "1";
    var daysAhead = parseInt(params.days || "40", 10);
    if (!isFinite(daysAhead) || daysAhead < 7) daysAhead = 40;
    if (daysAhead > 90) daysAhead = 90;
    var clientHash = String(params.hash || "").trim();

    var liteCacheKey = "cal_lite_v2_" + daysAhead;
    var fullCacheKey = "sched_full_v2_" + daysAhead;

    if (isLite && !forceRefresh) {
      try {
        var cachedLite = CacheService.getScriptCache().get(liteCacheKey);
        if (cachedLite) {
          return ContentService
            .createTextOutput(cachedLite)
            .setMimeType(ContentService.MimeType.JSON);
        }
      } catch (cacheErr) {}
    }

    if (isCompactV2 && !isLite && !forceRefresh) {
      var cachedFull = getChunkedScriptCache(fullCacheKey);
      if (cachedFull) {
        if (clientHash && cachedFull.meta.hash && clientHash === cachedFull.meta.hash) {
          return ContentService
            .createTextOutput(JSON.stringify({
              status: "not_modified",
              hash: cachedFull.meta.hash
            }))
            .setMimeType(ContentService.MimeType.JSON);
        }
        var cachedJson = readChunkedScriptCachePayload(
          fullCacheKey,
          cachedFull.meta,
          cachedFull.cache
        );
        if (cachedJson) {
          return ContentService
            .createTextOutput(cachedJson)
            .setMimeType(ContentService.MimeType.JSON);
        }
      }
    }

    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var sheet = ss.getSheets()[0];

    if (!sheet) {
      throw new Error("First sheet not found in spreadsheet.");
    }

    var tabName = sheet.getName();
    var lastRow = Math.min(sheet.getLastRow(), MAX_ROWS);
    var lastCol = Math.min(sheet.getLastColumn(), MAX_COLS);
    var styleLastCol = Math.min(lastCol, STYLE_MAX_COLS);

    var managerNotes = [];
    if (ENABLE_MANAGER_NOTES && !isLite) {
      try {
        var notesSs = SpreadsheetApp.openById(MANAGER_NOTES_SPREADSHEET_ID);
        var notesSheet = notesSs.getSheets()[0];
        if (notesSheet && notesSheet.getLastRow() > 0 && notesSheet.getLastColumn() > 0) {
          managerNotes = notesSheet
            .getRange(1, 1, notesSheet.getLastRow(), notesSheet.getLastColumn())
            .getDisplayValues();
        }
      } catch (notesErr) {
        managerNotes = [];
      }
    }

    // Compact v2 response: window-sliced sheet read (~85% fewer cells) + MD5 not_modified check
    if (isCompactV2) {
      var abValues = (lastRow > 0 && lastCol > 0)
        ? sheet.getRange(1, 1, lastRow, Math.min(2, lastCol)).getValues()
        : [];

      var allowedDates = buildWindowDateSet(daysAhead);
      var keptIndices = [];
      var keptIndexSet = {};

      function keepRow(idx) {
        if (idx >= 0 && idx < abValues.length && !keptIndexSet[idx]) {
          keptIndexSet[idx] = true;
          keptIndices.push(idx);
        }
      }

      // Always keep header rows 0 and 1
      keepRow(0);
      keepRow(1);

      var currentMonth = "";
      var currentMonthHeaderIdx = -1;
      var matchedDateRows = 0;

      for (var ri = 2; ri < abValues.length; ri++) {
        var rowArr = abValues[ri] || [];
        var col0 = String(rowArr[0] || "").trim().toUpperCase();
        if (MONTH_NAMES.indexOf(col0) !== -1) {
          currentMonth = col0;
          currentMonthHeaderIdx = ri;
          continue;
        }
        var col1Day = parseInt(String(rowArr[1] || "").trim(), 10);
        if (currentMonth && col1Day > 0 && allowedDates[currentMonth + ":" + col1Day]) {
          if (currentMonthHeaderIdx !== -1) {
            keepRow(currentMonthHeaderIdx);
          }
          keepRow(ri);
          matchedDateRows++;
        }
      }

      // Fallback: if sheet date headers didn't match (e.g. off-season tab), include all rows
      if (matchedDateRows === 0) {
        for (var fi = 2; fi < abValues.length; fi++) {
          keepRow(fi);
        }
      }

      keptIndices.sort(function(a, b) { return a - b; });

      // Read only the exact contiguous row slice needed (headers + active date window)
      // and only columns 1..68 for notes/backgrounds/strikethrough.
      var bodyStartIdx = -1;
      var bodyEndIdx = -1;
      for (var bi = 0; bi < keptIndices.length; bi++) {
        if (keptIndices[bi] >= 2) {
          if (bodyStartIdx === -1) bodyStartIdx = keptIndices[bi];
          bodyEndIdx = keptIndices[bi];
        }
      }

      var headerValues = [];
      var bodyValues = [];
      var bodyNotes = [];
      var bodyBackgrounds = [];
      var bodyFontLines = [];
      var singleBlock = false;

      if (lastRow > 0 && lastCol > 0) {
        if (bodyStartIdx === -1) {
          headerValues = sheet.getRange(1, 1, Math.min(2, lastRow), lastCol).getValues();
        } else if (bodyStartIdx <= 4) {
          // Date window starts right near top of sheet: read rows 1..(bodyEndIdx+1) in one range
          singleBlock = true;
          var blockRows = bodyEndIdx + 1;
          bodyValues = sheet.getRange(1, 1, blockRows, lastCol).getValues();
          var blockStyleRange = sheet.getRange(1, 1, blockRows, styleLastCol);
          bodyFontLines = blockStyleRange.getFontLines();
          if (!isLite) {
            bodyNotes = blockStyleRange.getNotes();
            bodyBackgrounds = blockStyleRange.getBackgrounds();
          }
        } else {
          // Read 2 header rows (values only) + contiguous active date window
          headerValues = sheet.getRange(1, 1, 2, lastCol).getValues();
          var bodyCount = bodyEndIdx - bodyStartIdx + 1;
          bodyValues = sheet.getRange(bodyStartIdx + 1, 1, bodyCount, lastCol).getValues();
          var bodyStyleRange = sheet.getRange(bodyStartIdx + 1, 1, bodyCount, styleLastCol);
          bodyFontLines = bodyStyleRange.getFontLines();
          if (!isLite) {
            bodyNotes = bodyStyleRange.getNotes();
            bodyBackgrounds = bodyStyleRange.getBackgrounds();
          }
        }
      }

      var comments = isLite ? [] : fetchSheetCommentsForTab(tabName);

      var origRow1ToCompactRow1 = {};
      var compactRows = [];

      for (var k = 0; k < keptIndices.length; k++) {
        var origIdx = keptIndices[k];
        origRow1ToCompactRow1[origIdx + 1] = k + 1;

        var vRow;
        var nRow;
        var bRow;
        var fRow;

        if (singleBlock) {
          vRow = bodyValues[origIdx] || [];
          nRow = bodyNotes[origIdx] || [];
          bRow = bodyBackgrounds[origIdx] || [];
          fRow = bodyFontLines[origIdx] || [];
        } else if (origIdx < 2) {
          vRow = headerValues[origIdx] || [];
          nRow = [];
          bRow = [];
          fRow = [];
        } else {
          var rel = origIdx - bodyStartIdx;
          vRow = bodyValues[rel] || [];
          nRow = bodyNotes[rel] || [];
          bRow = bodyBackgrounds[rel] || [];
          fRow = bodyFontLines[rel] || [];
        }

        var sparseV = {};
        var sparseN = {};
        var sparseB = {};
        var strikeCols = [];
        var hasN = false;
        var hasB = false;

        for (var ci = 0; ci < lastCol; ci++) {
          var vVal = vRow[ci];
          if (vVal !== "" && vVal !== null && vVal !== undefined) {
            var vStr = String(vVal);
            if (vStr.length > 0) sparseV[ci] = vStr;
          }

          if (ci < styleLastCol) {
            var nStr = String(nRow[ci] || "").trim();
            if (nStr.length > 0) {
              sparseN[ci] = nStr;
              hasN = true;
            }

            var bStr = String(bRow[ci] || "").trim().toLowerCase();
            if (bStr.length > 0 && bStr !== "#ffffff" && bStr !== "#fff") {
              sparseB[ci] = bStr;
              hasB = true;
            }

            var fStr = String(fRow[ci] || "").toLowerCase();
            if (fStr.indexOf("line-through") !== -1) {
              strikeCols.push(ci);
            }
          }
        }

        var rowObj = { v: sparseV };
        if (hasN) rowObj.n = sparseN;
        if (hasB) rowObj.b = sparseB;
        if (strikeCols.length > 0) rowObj.f = strikeCols;
        compactRows.push(rowObj);
      }

      var compactComments = [];
      for (var cm = 0; cm < comments.length; cm++) {
        var item = comments[cm];
        var mappedRow = item.row ? origRow1ToCompactRow1[item.row] : null;
        if (!mappedRow) continue;
        compactComments.push({
          commentId: item.commentId,
          comment: item.comment,
          author: item.author,
          row: mappedRow,
          column: item.column,
          cell: item.cell,
          replies: (item.replies || []).map(function(rep) {
            return {
              content: rep ? rep.content : "",
              author: rep ? rep.author : ""
            };
          })
        });
      }

      if (isLite) {
        var liteOut = JSON.stringify({
          status: "success",
          format: "v2",
          lite: true,
          tabUsed: tabName,
          totalColumns: lastCol,
          rows: compactRows
        });
        if (liteOut.length < 95000) {
          try {
            CacheService.getScriptCache().put(liteCacheKey, liteOut, 300);
          } catch (putErr) {}
        }
        return ContentService
          .createTextOutput(liteOut)
          .setMimeType(ContentService.MimeType.JSON);
      }

      var corePayload = {
        tabUsed: tabName,
        totalColumns: lastCol,
        rows: compactRows,
        comments: compactComments,
        managerNotes: managerNotes
      };

      var payloadHash = computeMd5Hex(JSON.stringify(corePayload));
      var fullResponseJson = JSON.stringify({
        status: "success",
        format: "v2",
        hash: payloadHash,
        tabUsed: tabName,
        totalColumns: lastCol,
        rows: compactRows,
        comments: compactComments,
        managerNotes: managerNotes
      });

      // Populate short shared cache for other guides' automatic syncs
      putChunkedScriptCache(fullCacheKey, fullResponseJson, payloadHash, FULL_V2_CACHE_TTL_SEC);

      if (clientHash && clientHash === payloadHash) {
        return ContentService
          .createTextOutput(JSON.stringify({
            status: "not_modified",
            hash: payloadHash
          }))
          .setMimeType(ContentService.MimeType.JSON);
      }

      return ContentService
        .createTextOutput(fullResponseJson)
        .setMimeType(ContentService.MimeType.JSON);
    }

    // Legacy v1 response for older app versions
    var values = [];
    var notes = [];
    var backgrounds = [];
    var fontLines = [];
    if (lastRow > 0 && lastCol > 0) {
      var range = sheet.getRange(1, 1, lastRow, lastCol);
      values = range.getValues();
      fontLines = range.getFontLines();
      notes = range.getNotes();
      backgrounds = range.getBackgrounds();
    }
    var comments = fetchSheetCommentsForTab(tabName);
    var foundNotes = [];
    for (var nr = 0; nr < notes.length; nr++) {
      for (var nc = 0; nc < notes[nr].length; nc++) {
        var noteText = (notes[nr][nc] || "").toString().trim();
        if (noteText.length > 0) {
          foundNotes.push({
            row: nr + 1,
            col: nc + 1,
            cellText: String(values[nr][nc] || ""),
            noteText: noteText
          });
        }
      }
    }

    var response = {
      status: "success",
      spreadsheet: ss.getName(),
      spreadsheetID: SPREADSHEET_ID,
      tabUsed: tabName,
      totalRows: lastRow,
      totalColumns: lastCol,
      totalNotesFound: foundNotes.length,
      totalComments: comments.length,
      foundNotesSummary: foundNotes,
      comments: comments,
      values: values,
      notes: notes,
      backgrounds: backgrounds,
      fontLines: fontLines,
      managerNotes: managerNotes
    };

    return ContentService
      .createTextOutput(JSON.stringify(response))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({
        status: "error",
        message: err.toString(),
        stack: err.stack || ""
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");

    if (body.action === "register_push") {
      return handleRegisterPush(body);
    }
    if (body.action === "unregister_push") {
      return handleUnregisterPush(body);
    }
    if (body.action === "register_web_push") {
      return handleRegisterWebPush(body);
    }
    if (body.action === "unregister_web_push") {
      return handleUnregisterWebPush(body);
    }
    if (body.action === "sync_shared_roster") {
      return handleSyncSharedRoster(body);
    }
    if (body.action === "submit_bug_report") {
      return handleSubmitBugReport(body);
    }
    if (body.action === "update_road_alert_prefs") {
      return handleUpdateRoadAlertPrefs(body);
    }
    if (body.action === "update_notification_prefs") {
      return handleUpdateNotificationPrefs(body);
    }

    var pairs = [
      "fvv=1",
      "pageHistory=0",
      "fbzx="
    ];

    if (body.dateIso) {
      var parts = String(body.dateIso).split("-");
      if (parts.length === 3) {
        pairs.push("entry.697979218=" + encodeURIComponent(body.dateIso));
        pairs.push("entry.697979218_year=" + encodeURIComponent(parts[0]));
        pairs.push("entry.697979218_month=" + encodeURIComponent(parts[1]));
        pairs.push("entry.697979218_day=" + encodeURIComponent(parts[2]));
      } else {
        pairs.push("entry.697979218=" + encodeURIComponent(body.dateIso));
      }
    }

    pairs.push("entry.1132009206=" + encodeURIComponent(body.guideName || ""));
    pairs.push("entry.807838289=" + encodeURIComponent(String(body.attendedPax || 0)));
    pairs.push("entry.2061766555=" + encodeURIComponent(body.notes || ""));

    if (body.tripOption === "Other") {
      pairs.push("entry.2012610289=__other_option__");
      pairs.push(
        "entry.2012610289.other_option_response=" +
          encodeURIComponent(body.otherTripText || "Other")
      );
    } else if (body.tripOption) {
      pairs.push("entry.2012610289=" + encodeURIComponent(body.tripOption));
    }

    if (body.hillHikeLocation && String(body.hillHikeLocation).trim().length > 0) {
      var loc = String(body.hillHikeLocation).trim();
      if (loc.toLowerCase().indexOf("tver") !== -1) {
        loc = "Tverfjellet";
      }
      pairs.push("entry.1039943902=" + encodeURIComponent(loc));
    }

    var res = UrlFetchApp.fetch(FORM_RESPONSE_URL, {
      method: "post",
      contentType: "application/x-www-form-urlencoded",
      payload: pairs.join("&"),
      followRedirects: false,
      muteHttpExceptions: true
    });

    var code = res.getResponseCode();
    if (code === 200 || code === 302) {
      try {
        recordSubmittedTripReport(body);
      } catch (recErr) {}
      return ContentService
        .createTextOutput(JSON.stringify({ status: "success", httpCode: code }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    return ContentService
      .createTextOutput(JSON.stringify({
        status: "error",
        httpCode: code,
        message: "Google Form rejected submission (HTTP " + code + ")"
      }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({
        status: "error",
        message: err.toString()
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// ============================================================================
// SERVER-SIDE 18:30 PUSH NOTIFICATIONS (Expo Push API)
// ============================================================================

var EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
var PUSH_SUBSCRIBERS_PROP_KEY = "PUSH_SUBSCRIBERS_V1";
var PUSH_RENTAL_COL = 2;      // Column C
var PUSH_GUIDES_DUTY_COL = 41; // Column AP
var PUSH_SHIP_COL_BB = 53;    // Column BB
var PUSH_STAFF_START = 68;    // Column BQ
var PUSH_STAFF_END = 105;     // Column DB
var PUSH_MICHAL_COL = 95;

var PUSH_AMBIGUOUS_INITIALS = {
  to: 1, he: 1, "in": 1, no: 1, at: 1, on: 1, or: 1, as: 1, is: 1, by: 1,
  an: 1, am: 1, pm: 1, so: 1, "do": 1, go: 1, up: 1, my: 1, we: 1, me: 1,
  be: 1, "if": 1, of: 1, it: 1, us: 1, ok: 1
};

var PUSH_SHIP_KEYWORDS = [
  { name: "Havila Capella", keywords: ["capella"] },
  { name: "Havila Castor", keywords: ["castor"] },
  { name: "Havila Polaris", keywords: ["polaris"] },
  { name: "Havila Pollux", keywords: ["pollux"] },
  { name: "MS Kong Harald", keywords: ["kong harald"] },
  { name: "MS Nordkapp", keywords: ["nordkapp"] },
  { name: "MS Nordlys", keywords: ["nordlys"] },
  { name: "MS Nordnorge", keywords: ["nordnorge"] },
  { name: "MS Polarlys", keywords: ["polarlys"] },
  { name: "MS Richard With", keywords: ["richard with"] },
  { name: "MS Trollfjord", keywords: ["trollfjord"] },
  { name: "MS Finnmarken", keywords: ["finnmarken"] },
  { name: "MS Vesterålen", keywords: ["vesterålen", "vesteralen"] },
  { name: "MS Midnatsol", keywords: ["midnatsol", "midnattsol"] }
];

var PUSH_PARTNERS = [
  { pattern: /\bnext\s+travel\s+nordic\b/i, label: "Next Travel Nordic" },
  { pattern: /\bdelta\s+of\s+scandinavia\b/i, label: "Delta of Scandinavia" },
  { pattern: /\bbest\s+arctic\b/i, label: "Best Arctic" },
  { pattern: /\bnordic\s+tours\b/i, label: "Nordic Tours" },
  { pattern: /\bbaraka\b/i, label: "Baraka" },
  { pattern: /\bintrepid\b/i, label: "Intrepid" },
  { pattern: /\bs\.h\.tours\b/i, label: "S.H.Tours" },
  { pattern: /\btui\b/i, label: "TUI" },
  { pattern: /\becs\b/i, label: "ECS" }
];

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function loadPushSubscribers() {
  var raw = PropertiesService.getScriptProperties().getProperty(PUSH_SUBSCRIBERS_PROP_KEY);
  if (!raw) return {};
  try {
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function savePushSubscribers(map) {
  PropertiesService.getScriptProperties().setProperty(
    PUSH_SUBSCRIBERS_PROP_KEY,
    JSON.stringify(map || {})
  );
}

function handleRegisterPush(body) {
  var token = String(body.token || "").trim();
  var initials = String(body.initials || "").trim();
  var fullName = String(body.fullName || "").trim();
  var contractType = String(body.contractType || "full-time").trim();

  var validToken =
    token.indexOf("ExponentPushToken[") === 0 ||
    token.indexOf("ExpoPushToken[") === 0;
  if (!validToken || !initials) {
    return jsonOut({ status: "error", message: "Missing valid Expo push token or initials." });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var subs = loadPushSubscribers();
    subs[token] = {
      token: token,
      initials: initials,
      fullName: fullName,
      contractType: contractType === "part-time" ? "part-time" : "full-time",
      updatedAt: new Date().toISOString()
    };
    savePushSubscribers(subs);
  } finally {
    lock.releaseLock();
  }

  if (body.roadAlertPrefs && typeof body.roadAlertPrefs === "object") {
    v2SaveGuideRoadAlertPrefs(initials, body.roadAlertPrefs);
  }
  if (body.notificationPrefs && typeof body.notificationPrefs === "object") {
    v2SaveGuideNotificationPrefs(initials, body.notificationPrefs);
  }

  return jsonOut({ status: "success", registered: true });
}

function handleUnregisterPush(body) {
  var token = String(body.token || "").trim();
  if (!token) return jsonOut({ status: "success", removed: false });

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var subs = loadPushSubscribers();
    if (subs[token]) {
      delete subs[token];
      savePushSubscribers(subs);
    }
  } finally {
    lock.releaseLock();
  }
  return jsonOut({ status: "success", removed: true });
}

function pushNormalizeHeader(val) {
  return String(val || "").replace(/\n/g, " ").replace(/\s+/g, " ").trim();
}

function pushParseIntOrZero(val) {
  var n = parseInt(String(val || "").trim(), 10);
  return isFinite(n) && n > 0 ? n : 0;
}

function pushParseOptionalInt(val) {
  var raw = String(val === null || val === undefined ? "" : val).trim();
  if (!raw) return null;
  var m = /\d+/.exec(raw);
  if (!m) return null;
  var n = parseInt(m[0], 10);
  return isFinite(n) ? n : null;
}

function pushCellContainsInitials(cellValue, guideInitials) {
  var targetClean = String(guideInitials || "").trim();
  if (!targetClean) return false;
  var targetLower = targetClean.toLowerCase();
  var raw = String(cellValue || "").trim();
  if (!raw) return false;

  var tokens = raw.split(/[^A-Za-z0-9ÆØÅæøå]+/).filter(function(t) { return t.length > 0; });
  if (tokens.length === 0) return false;

  var isAmbiguous = Boolean(PUSH_AMBIGUOUS_INITIALS[targetLower]);
  var allShort = tokens.every(function(t) { return t.length <= 3 && !/^\d+$/.test(t); });

  for (var i = 0; i < tokens.length; i++) {
    var tok = tokens[i];
    if (tok.toLowerCase() !== targetLower) continue;
    if (!isAmbiguous) return true;
    if (/[A-ZÆØÅ]/.test(tok) || allShort) return true;
  }
  return false;
}

function pushIsTourColumn(colIndex, headerText) {
  var clean = String(headerText || "").trim();
  if (!clean) return false;
  var lower = clean.toLowerCase();

  if (
    lower.indexOf("meeting") !== -1 ||
    lower.indexOf("on duty") !== -1 ||
    lower.indexOf("available guides") !== -1 ||
    lower.indexOf("needed guides") !== -1 ||
    lower.indexOf("workshop") !== -1 ||
    lower.indexOf("tasks") !== -1 ||
    lower.indexOf("deliver") !== -1 ||
    lower.indexOf("pick up") !== -1 ||
    lower.indexOf("extra opening") !== -1 ||
    lower === "t-ø" ||
    lower === "t-o" ||
    lower === "l-s" ||
    lower === "forecast" ||
    lower === "on board" ||
    lower === "shop" ||
    lower === "ship" ||
    lower === "pax" ||
    lower === "minibus" ||
    lower.indexOf("minibus driver") !== -1 ||
    lower.indexOf("caravelle") === 0
  ) {
    return false;
  }

  return (
    (colIndex >= 22 && colIndex <= 39) ||
    (colIndex >= 44 && colIndex <= 53) ||
    (colIndex >= 54 && colIndex <= 63)
  );
}

function pushFormatHHMM(minutes) {
  var h = Math.floor(minutes / 60) % 24;
  var m = minutes % 60;
  return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
}

function pushParseStartTime(text) {
  if (!text) return null;
  var rangeRegex = /\b(\d{1,2})([:.])\s*(\d{2})\s*[-–]\s*(\d{1,2})(?:([:.])\s*(\d{2}))?\b/g;
  var match;
  while ((match = rangeRegex.exec(text)) !== null) {
    var sh = parseInt(match[1], 10);
    var sSep = match[2];
    var sm = parseInt(match[3], 10);
    var eh = parseInt(match[4], 10);
    var eSep = match[5];
    var em = match[6] ? parseInt(match[6], 10) : 0;
    if (sh >= 7 && sh <= 23 && sm >= 0 && sm <= 59 && eh >= 7 && eh <= 23 && em >= 0 && em <= 59) {
      if (sSep === "." && match[6] && eSep === "." && (sm % 5 !== 0 || em % 5 !== 0)) continue;
      if (eh * 60 + em > sh * 60 + sm) {
        var startMin = sh * 60 + sm;
        var endMin = eh * 60 + em;
        return {
          startMinutes: startMin,
          endMinutes: endMin,
          startLabel: pushFormatHHMM(startMin),
          endLabel: pushFormatHHMM(endMin)
        };
      }
    }
  }

  var singleRegex = /(?:^|\s|at\s+)(\d{1,2})([:.])\s*(\d{2})(?!\.\d)\b/gi;
  var smatch;
  while ((smatch = singleRegex.exec(text)) !== null) {
    var h = parseInt(smatch[1], 10);
    var sep = smatch[2];
    var m = parseInt(smatch[3], 10);
    if (h >= 7 && h <= 23 && m >= 0 && m <= 59) {
      if (sep === "." && m % 5 !== 0) continue;
      var sMin = h * 60 + m;
      return {
        startMinutes: sMin,
        endMinutes: null,
        startLabel: pushFormatHHMM(sMin),
        endLabel: null
      };
    }
  }
  return null;
}

function pushDetectShip(text) {
  var lower = String(text || "").toLowerCase();
  for (var i = 0; i < PUSH_SHIP_KEYWORDS.length; i++) {
    var entry = PUSH_SHIP_KEYWORDS[i];
    for (var j = 0; j < entry.keywords.length; j++) {
      if (lower.indexOf(entry.keywords[j]) !== -1) return entry.name;
    }
  }
  var mein = /mein\s*schiff(?:\s*\d+)?/i.exec(text || "");
  if (mein) return mein[0].replace(/\s+/g, " ").trim();
  if (/fred\s*olsen/i.test(text || "")) return "Fred Olsen";
  if (/\b(?:ms\s*)?hamburg\b/i.test(text || "")) return "MS Hamburg";
  return null;
}

function pushInferCategory(headerTitle, cellText) {
  var combined = (headerTitle + " " + cellText).toLowerCase();
  if (
    combined.indexOf("lyngen") !== -1 ||
    combined.indexOf("fjord tour") !== -1 ||
    combined.indexOf("fjord adventure") !== -1 ||
    combined.indexOf("fjordtour") !== -1
  ) return "Lyngen Fjord Tour";
  if (
    combined.indexOf("coffe") !== -1 ||
    combined.indexOf("coffee") !== -1 ||
    combined.indexOf("cafe") !== -1 ||
    combined.indexOf("tove") !== -1 ||
    combined.indexOf("malangen") !== -1
  ) return "Coffee Trip";
  if (combined.indexOf("fatbik") !== -1 || combined.indexOf("bike") !== -1) return "Fatbike";
  if (
    combined.indexOf("hill hike") !== -1 ||
    combined.indexOf("brosmetind") !== -1 ||
    combined.indexOf("nattmål") !== -1 ||
    combined.indexOf("tverrfjell") !== -1 ||
    combined.indexOf("rundfjell") !== -1 ||
    combined.indexOf("sightseeing hike") !== -1 ||
    combined.indexOf("hike") !== -1
  ) return "Hill Hike";
  if (combined.indexOf("snowshoe") !== -1) return "Snowshoe Trip";
  if (combined.indexOf("ski") !== -1) return "Ski Trip";
  if (
    combined.indexOf("trollfjord") !== -1 ||
    combined.indexOf("finnmarken") !== -1 ||
    combined.indexOf("midnatsol") !== -1 ||
    combined.indexOf("midnattsol") !== -1
  ) return "Ski Trip";
  return "Snowshoe Trip";
}

function pushMatchRegularTitle(headerTitle) {
  var lower = String(headerTitle || "").toLowerCase();
  if (lower.indexOf("lyngen") !== -1 || lower.indexOf("fjord tour") !== -1 || lower.indexOf("fjord adventure") !== -1) return "Lyngen Fjord Tour";
  if (/\bm5\b/.test(lower) || (lower.indexOf("ski") !== -1 && /14[:.]15/.test(lower))) return "HG ski trip";
  if (/\bn5\b/.test(lower) || (lower.indexOf("snowshoe") !== -1 && /14[:.]15/.test(lower))) return "HG snowshoe trip";
  if (lower.indexOf("coffe") !== -1 || lower.indexOf("coffee") !== -1) return "Coffee trip";
  if (lower.indexOf("fatbik") !== -1) return "Fatbike trip";
  if (lower.indexOf("brosmetind") !== -1 || lower.indexOf("sightseeing hike") !== -1) return "Sightseeing hike";
  if (lower.indexOf("w 104") !== -1 || lower.indexOf("hill hike") !== -1) return "Hill hike";
  if (lower.indexOf("w 103") !== -1 || (lower.indexOf("snowshoe") !== -1 && /10[:.]00/.test(lower))) return "Easy snowshoe trip";
  if (lower.indexOf("w 101") !== -1 || lower.indexOf("ski trip") !== -1) {
    if (lower.indexOf("extra") !== -1) return "Ski trip extra";
    if (/1[3-9][:.]\d\d|afternoon/.test(lower)) return "Ski trip afternoon";
    return "Ski trip morning";
  }
  return null;
}

function pushBuildDisplayName(headerTitle, cellText, shipName) {
  var regular = pushMatchRegularTitle(headerTitle);
  if (regular) {
    var isHgTrip = regular === "HG ski trip" || regular === "HG snowshoe trip";
    if (!isHgTrip && shipName && regular.toLowerCase().indexOf(shipName.toLowerCase()) === -1) {
      return regular + " · " + shipName;
    }
    return regular;
  }

  var lowerHeader = String(headerTitle || "").toLowerCase();
  var actLabel = pushInferCategory(headerTitle, cellText);
  if (lowerHeader.indexOf("group booking") === 0 || lowerHeader.indexOf("multyday") === 0) {
    if (shipName) return shipName + " · " + actLabel;
    for (var i = 0; i < PUSH_PARTNERS.length; i++) {
      if (PUSH_PARTNERS[i].pattern.test(cellText)) {
        return PUSH_PARTNERS[i].label + " · " + actLabel;
      }
    }
    if (/\bprivate\b/i.test(cellText)) return "Private · " + actLabel;
    return actLabel + " (" + headerTitle + ")";
  }
  if (shipName && lowerHeader.indexOf(shipName.toLowerCase()) === -1) {
    return headerTitle + " · " + shipName;
  }
  return headerTitle || "Scheduled Tour";
}

function pushFindRowForOsloDate(values, monthName, dayNum) {
  var currentMonth = "";
  for (var r = 0; r < values.length; r++) {
    var row = values[r] || [];
    var col0 = String(row[0] || "").trim().toUpperCase();
    if (MONTH_NAMES.indexOf(col0) !== -1) {
      currentMonth = col0;
      continue;
    }
    var col1Day = parseInt(String(row[1] || "").trim(), 10);
    if (currentMonth === monthName && col1Day === dayNum) {
      return r;
    }
  }
  return -1;
}

function pushNormalizeName(raw) {
  var s = String(raw || "");
  if (typeof s.normalize === "function") {
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  return s
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function pushExtractHeaderPrimaryName(rawHeader) {
  var withoutParens = String(rawHeader || "").replace(/\([^)]*\)/g, " ");
  var beforePercent = withoutParens.split(/\d+\s*%/)[0] || withoutParens;
  return pushNormalizeName(beforePercent);
}

function pushExtractHeaderParenInitials(rawHeader) {
  var out = [];
  var re = /\(([^)]+)\)/g;
  var m;
  while ((m = re.exec(String(rawHeader || ""))) !== null) {
    var inside = String(m[1] || "").trim().toLowerCase();
    if (/^[a-zæøå]{2,3}$/.test(inside)) {
      out.push(inside);
    }
  }
  return out;
}

function pushStaffCellHasToken(rawCell, targetLower) {
  if (!targetLower) return false;
  var tokens = String(rawCell || "")
    .toLowerCase()
    .split(/[^a-z0-9æøå]+/);
  for (var i = 0; i < tokens.length; i++) {
    if (tokens[i] === targetLower) return true;
  }
  return false;
}

function pushIsOnDutyText(cellLower) {
  return (
    cellLower.indexOf("work") !== -1 ||
    cellLower.indexOf("rc") !== -1 ||
    cellLower.indexOf("sato") !== -1 ||
    cellLower.indexOf("first aid") !== -1 ||
    cellLower.indexOf("training") !== -1 ||
    cellLower.indexOf("inventory") !== -1 ||
    cellLower.indexOf("email") !== -1 ||
    cellLower.indexOf("guiding") !== -1 ||
    cellLower.indexOf("course") !== -1 ||
    cellLower.indexOf("military") !== -1
  );
}

function pushFindStaffCol(headerRow, subscriber, values) {
  var targetNorm = pushNormalizeName(subscriber.fullName || "");
  var targetFirst = targetNorm ? targetNorm.split(" ")[0] : "";
  var targetInit = String(subscriber.initials || "").trim().toLowerCase();
  var maxCol = Math.min(PUSH_STAFF_END, headerRow.length - 1);

  var cols = [];
  for (var c = PUSH_STAFF_START; c <= maxCol; c++) {
    var raw = pushNormalizeHeader(headerRow[c]);
    if (!raw) continue;
    cols.push({
      c: c,
      raw: raw,
      primary: pushExtractHeaderPrimaryName(raw),
      parenInits: pushExtractHeaderParenInitials(raw)
    });
  }

  if (targetNorm) {
    for (var i = 0; i < cols.length; i++) {
      var p = cols[i].primary;
      if (!p) continue;
      if (
        p === targetNorm ||
        targetNorm.indexOf(p + " ") === 0 ||
        (targetFirst.length >= 2 && p === targetFirst)
      ) {
        return cols[i].c;
      }
    }
  }

  if (targetInit) {
    for (var j = 0; j < cols.length; j++) {
      if (cols[j].parenInits.indexOf(targetInit) !== -1) {
        return cols[j].c;
      }
    }
  }

  if (targetFirst.length >= 2) {
    for (var k = 0; k < cols.length; k++) {
      var toks = cols[k].primary.split(" ");
      if (toks.indexOf(targetFirst) !== -1) {
        return cols[k].c;
      }
    }
  }

  if (targetInit && values && values.length > 2) {
    var bestCol = -1;
    var bestHits = 0;
    for (var m = 0; m < cols.length; m++) {
      var hits = 0;
      for (var r = 2; r < values.length; r++) {
        var cell = String((values[r] && values[r][cols[m].c]) || "").trim().toLowerCase();
        if (!cell) continue;
        if (cell === targetInit) {
          hits += 3;
        } else if (pushStaffCellHasToken(cell, targetInit) && !pushIsOnDutyText(cell)) {
          hits += 1;
        }
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestCol = cols[m].c;
      }
    }
    if (bestCol !== -1) return bestCol;
  }

  if (
    (targetFirst === "michal" || targetInit === "mh") &&
    headerRow.length > PUSH_MICHAL_COL
  ) {
    return PUSH_MICHAL_COL;
  }
  return -1;
}

function pushBuildDayRoleContext(headerRow, row, fontLineRow) {
  var guidesCol = 41; // Column AP default
  var minibusCol = -1;
  var maxScan = Math.min(68, (headerRow || []).length);
  for (var c = 20; c < maxScan; c++) {
    var h = pushNormalizeHeader(headerRow[c]).toLowerCase();
    if (h.indexOf("guides on duty") !== -1) guidesCol = c;
    if (
      h.indexOf("minibus driver") !== -1 ||
      h.indexOf("drivers on duty") !== -1 ||
      h.indexOf("driver on duty") !== -1
    ) {
      minibusCol = c;
    }
  }

  var ignoredDuty = { rc: true, cl: true, wfa: true, ok: true, bc: true, off: true };
  function cleanTokens(raw) {
    return String(raw || "")
      .replace(/\([^)]*\)/g, " ")
      .split(/[^A-Za-zÆØÅæøå]+/)
      .map(function(t) { return t.trim().toLowerCase(); })
      .filter(function(t) { return t.length >= 2 && !ignoredDuty[t]; });
  }

  // Build simple initials -> first name list from staff headers (cols 68..105)
  var knownInitialsByName = {
    magne: "ma",
    marta: "mt",
    mohamed: "mm",
    mohammed: "mm"
  };
  var staffFirstNames = [];
  var initialsToNames = {
    ma: ["magne"],
    mt: ["marta"],
    mm: ["mohamed", "mohammed"]
  };
  var maxStaff = Math.min(106, (headerRow || []).length);
  for (var sc = 68; sc < maxStaff; sc++) {
    var rawH = pushNormalizeHeader(headerRow[sc]);
    if (!rawH) continue;
    var cleanName = rawH
      .replace(/\([^)]*\)/g, " ")
      .replace(/\b\d+\s*%/g, " ")
      .replace(/\b(?:rc|guiding|driver|drivers|guide|guides)\b/gi, " ")
      .trim();
    var firstWord = (cleanName.split(/[^A-Za-zÆØÅæøå]+/)[0] || "").toLowerCase();
    if (firstWord.length >= 3) {
      staffFirstNames.push(firstWord);
      var knownKey = knownInitialsByName[firstWord];
      if (knownKey) {
        if (!initialsToNames[knownKey]) initialsToNames[knownKey] = [];
        if (initialsToNames[knownKey].indexOf(firstWord) === -1) initialsToNames[knownKey].push(firstWord);
      } else {
        var key2 = firstWord.slice(0, 2);
        if (!initialsToNames[key2]) initialsToNames[key2] = [];
        if (initialsToNames[key2].indexOf(firstWord) === -1) initialsToNames[key2].push(firstWord);
      }
    }
    var pm = /\(([A-Za-zÆØÅæøå]{2,3})\)/.exec(rawH);
    if (pm && pm[1] && firstWord.length >= 3) {
      var pKey = pm[1].toLowerCase();
      if (!initialsToNames[pKey]) initialsToNames[pKey] = [];
      if (initialsToNames[pKey].indexOf(firstWord) === -1) initialsToNames[pKey].push(firstWord);
    }
  }

  var guidesOnDuty = {};
  var gTokens = cleanTokens(row && row[guidesCol]);
  for (var gi = 0; gi < gTokens.length; gi++) {
    var gt = gTokens[gi];
    guidesOnDuty[gt] = true;
    var mappedG = initialsToNames[gt];
    if (mappedG && mappedG.length === 1) {
      guidesOnDuty[mappedG[0]] = true;
    }
  }

  var minibusDrivers = {};
  var minibusStrike =
    minibusCol !== -1 &&
    String((fontLineRow && fontLineRow[minibusCol]) || "").toLowerCase().indexOf("line-through") !== -1;
  var mTokens = (minibusCol !== -1 && !minibusStrike) ? cleanTokens(row && row[minibusCol]) : [];
  for (var mi = 0; mi < mTokens.length; mi++) {
    var mt = mTokens[mi];
    if (!guidesOnDuty[mt]) minibusDrivers[mt] = true;
    var mappedM = initialsToNames[mt] || [];
    for (var mm = 0; mm < mappedM.length; mm++) {
      if (!guidesOnDuty[mappedM[mm]]) minibusDrivers[mappedM[mm]] = true;
    }
    if (mappedM.length === 0 && mt.length === 2) {
      for (var sf = 0; sf < staffFirstNames.length; sf++) {
        if (staffFirstNames[sf].indexOf(mt) === 0 && !guidesOnDuty[staffFirstNames[sf]]) {
          minibusDrivers[staffFirstNames[sf]] = true;
        }
      }
    }
  }

  return { guidesOnDuty: guidesOnDuty, minibusDrivers: minibusDrivers };
}

function pushSplitDriverClause(cellText, roleContext) {
  var driverChunks = [];
  var driverDirSets = {};
  var guidesOnDuty = (roleContext && roleContext.guidesOnDuty) || {};
  var minibusDrivers = (roleContext && roleContext.minibusDrivers) || {};
  var nonDriverAnyCase = {
    minibus: true, caravelle: true, caravelles: true, carvelle: true, carvelles: true,
    taxi: true, taxis: true, maxitaxi: true, maxi: true, bus: true, van: true, car: true, cars: true,
    c2: true, c3: true, c4: true, pax: true, up: true, down: true,
    drive: true, drives: true, driver: true, drivers: true, driving: true,
    guide: true, guides: true,
    her: true, him: true, his: true, she: true, you: true, our: true, its: true, them: true, they: true,
    ski: true, skis: true, bike: true, bikes: true, snowshoe: true, snowshoes: true,
    gear: true, equipment: true, bag: true, bags: true, sled: true,
    guest: true, guests: true, everyone: true, everybody: true, people: true, group: true,
    trailer: true, trailers: true, roofbox: true, skibox: true, customers: true, customer: true, clients: true, client: true,
    open: true, closed: true, extra: true, "private": true, "new": true, vip: true, plus: true,
    small: true, large: true, joins: true, more: true, than: true, "if": true
  };
  var nonDriverLowerOnly = {
    go: true, be: true, is: true, "in": true, on: true, or: true, by: true, of: true,
    it: true, us: true, we: true, my: true, me: true, so: true, "do": true, "if": true,
    ok: true, no: true, at: true, as: true, an: true, am: true, a: true,
    set: true, get: true, got: true, put: true, run: true, cut: true, let: true, pay: true,
    buy: true, see: true, sit: true, lie: true, lay: true, top: true, way: true,
    far: true, all: true, not: true, and: true, "for": true, the: true, but: true,
    now: true, out: true, off: true, too: true, any: true, big: true, end: true,
    add: true, eat: true, use: true, mix: true, fix: true, own: true, act: true,
    dry: true, tie: true, low: true, mid: true, sub: true, "try": true, can: true,
    has: true, had: true, are: true, was: true, did: true, few: true, yet: true,
    who: true, how: true, why: true, day: true,
    pick: true, drop: true, meet: true, walk: true, head: true, come: true, take: true,
    wait: true, stay: true, turn: true, move: true, step: true, look: true, slow: true,
    cool: true, warm: true, shut: true, hold: true, pull: true, push: true, fall: true,
    calm: true, hand: true, send: true, back: true, both: true, half: true, full: true,
    next: true, last: true, just: true, only: true, also: true, then: true, when: true,
    from: true, "with": true, our: true, extra: true, "private": true
  };
  function extractDriverParts(raw) {
    return String(raw || "").split(/[^A-Za-zÆØÅæøå]+/).filter(function(t) {
      if (t.length < 2) return false;
      var low = t.toLowerCase();
      if (nonDriverAnyCase[low]) return false;
      if (t === low && nonDriverLowerOnly[low]) return false;
      return true;
    });
  }
  function recordDriverParts(parts, dir1, dir2) {
    var d1 = String(dir1 || "").toLowerCase();
    var d2 = String(dir2 || "").toLowerCase();
    for (var pi = 0; pi < parts.length; pi++) {
      var key = parts[pi].toLowerCase();
      if (!driverDirSets[key]) driverDirSets[key] = {};
      if (d1 === "up" || d1 === "down") driverDirSets[key][d1] = true;
      if (d2 === "up" || d2 === "down") driverDirSets[key][d2] = true;
    }
    driverChunks.push(parts.join("/"));
  }
  // Step 1: Handle "Kt drives with Heli" -> Kt is the guide riding with driver Heli
  var afterRidesWith = String(cellText || "").replace(
    /([A-Za-zÆØÅæøå]{2,}(?:\s*\/\s*[A-Za-zÆØÅæøå]{2,})*)\s+\b(?:drives?|drivers?|driving)\b(?:\s+\b(up|down)\b)?\s+\bwith\b\s+([A-Za-zÆØÅæøå]{2,}(?:\s*\/\s*[A-Za-zÆØÅæøå]{2,})*)(?:\s+\b(up|down)\b)?(?:\s*(?:&|\/|\+|and)\s*\b(up|down)\b)?/gi,
    function(fullMatch, riderRaw, dirBeforeWith, driverRaw, dirAfterDriver, dirSecond) {
      var parts = extractDriverParts(driverRaw);
      if (parts.length === 0) return fullMatch;
      recordDriverParts(
        parts,
        dirBeforeWith || dirAfterDriver,
        dirBeforeWith && dirAfterDriver ? dirAfterDriver : dirSecond
      );
      return " " + riderRaw + " ";
    }
  );
  // Step 2: Standard driver clauses ("Mh drives", "To drives up", "Mh down")
  var afterStandardDrivers = afterRidesWith.replace(
    /([A-Za-zÆØÅæøå]{2,}(?:\s*\/\s*[A-Za-zÆØÅæøå]{2,})*)\s+(?:\b(?:drives?|drivers?|driving)\b(?:\s+\b(?:her|him|them|us|everyone|everybody|all|guests?|pax|group|people|gear|skis|snowshoes|bikes|equipment|bags?)\b)?(?:\s+\b(up|down)\b)?|\b(up|down)\b)(?:\s*(?:&|\/|\+|and)\s*\b(up|down)\b)?/gi,
    function(fullMatch, groupRaw, dirAfterVerb, dirStandalone, dirSecond) {
      var parts = extractDriverParts(groupRaw);
      if (parts.length === 0) return fullMatch;
      recordDriverParts(parts, dirAfterVerb || dirStandalone, dirSecond);
      return " ";
    }
  );
  // Step 3: Dedicated minibus driver pattern ("Ls Magne minibus", "Kt+To 16 open Magne minibus")
  var guideText = afterStandardDrivers.replace(
    /([A-Za-zÆØÅæøå]{2,}(?:\s*\/\s*[A-Za-zÆØÅæøå]{2,})*)\s+\bminibus\b/gi,
    function(fullMatch, groupRaw, matchOffset, fullStr) {
      var parts = extractDriverParts(groupRaw);
      if (parts.length === 0) return fullMatch;
      var withoutMatch =
        fullStr.slice(0, matchOffset) + " " + fullStr.slice(matchOffset + fullMatch.length);
      var otherPeople = extractDriverParts(withoutMatch).length > 0;
      var allEligible = parts.every(function(p) {
        var low = p.toLowerCase();
        if (minibusDrivers[low] && !guidesOnDuty[low]) return true;
        return otherPeople && !guidesOnDuty[low];
      });
      if (!allEligible) return fullMatch;
      recordDriverParts(parts, "", "");
      return " ";
    }
  );

  // Step 4: Move people listed only in today's Minibus drivers column from guideText -> driverText
  // when at least one other guide remains.
  var remainingGuideTokens = extractDriverParts(guideText);
  if (remainingGuideTokens.length >= 2) {
    var movedMinibus = [];
    var keptGuides = [];
    for (var rgi = 0; rgi < remainingGuideTokens.length; rgi++) {
      var tok = remainingGuideTokens[rgi];
      var tokLow = tok.toLowerCase();
      if (minibusDrivers[tokLow] && !guidesOnDuty[tokLow]) {
        movedMinibus.push(tok);
      } else {
        keptGuides.push(tok);
      }
    }
    if (movedMinibus.length > 0 && keptGuides.length >= 1) {
      recordDriverParts(movedMinibus, "", "");
      for (var mi2 = 0; mi2 < movedMinibus.length; mi2++) {
        var esc = movedMinibus[mi2].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        guideText = guideText.replace(new RegExp("\\b" + esc + "\\b", "gi"), " ");
      }
      remainingGuideTokens = keptGuides;
    }
  }

  // Step 5: If no clear guide remains in guideText (e.g. "Kt/Mh drives") and 2+ people
  // were captured as drivers, the first person is always the guide.
  var allDriverNames = [];
  for (var ci = 0; ci < driverChunks.length; ci++) {
    driverChunks[ci].split("/").forEach(function(n) {
      if (n && allDriverNames.indexOf(n) === -1) allDriverNames.push(n);
    });
  }
  if (remainingGuideTokens.length === 0 && allDriverNames.length >= 2) {
    var promoted = allDriverNames.shift();
    guideText = promoted + " " + guideText;
    delete driverDirSets[promoted.toLowerCase()];
    driverChunks = [allDriverNames.join("/")];
  }

  var driverDirections = {};
  Object.keys(driverDirSets).forEach(function(k) {
    var dirs = Object.keys(driverDirSets[k]);
    if (dirs.length === 1) {
      driverDirections[k] = dirs[0];
    } else {
      driverDirections[k] = "both";
    }
  });
  return {
    guideText: guideText,
    driverText: driverChunks.join(" "),
    driverDirections: driverDirections
  };
}

function pushCellMarksGuideSupervisor(rawGuidesCell, initials) {
  var text = String(rawGuidesCell || "").trim();
  var init = String(initials || "").trim();
  if (!text || !init) return false;
  var escaped = init.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  var re = new RegExp(
    "(?:^|[^A-Za-zÆØÅæøå])" + escaped + "(?:\\s*\\([^)]*\\))*\\s*\\([^)]*\\bgs\\b[^)]*\\)",
    "i"
  );
  return re.test(text);
}

function pushBuildNotificationForGuide(headerRow, row, fontLineRow, subscriber, dayLabel, syncedClock, values) {
  var initials = String(subscriber.initials || "").trim();
  var dayRoleContext = pushBuildDayRoleContext(headerRow, row, fontLineRow);
  var tours = [];

  for (var c = 22; c < Math.min(66, headerRow.length); c++) {
    var headerTitle = pushNormalizeHeader(headerRow[c]);
    if (!pushIsTourColumn(c, headerTitle)) continue;

    var cellText = String(row[c] || "").trim();
    if (!cellText) continue;

    var lowerCell = cellText.toLowerCase();
    if (
      lowerCell.indexOf("closed") !== -1 ||
      lowerCell.indexOf("canceled") !== -1 ||
      lowerCell.indexOf("cancelled") !== -1
    ) {
      continue;
    }

    var fl = String((fontLineRow && fontLineRow[c]) || "").toLowerCase();
    if (fl.indexOf("line-through") !== -1) continue;

    var split = pushSplitDriverClause(cellText, dayRoleContext);
    var isGuideMatch = pushCellContainsInitials(split.guideText, initials);
    var isDriverMatch =
      split.driverText.length > 0 && pushCellContainsInitials(split.driverText, initials);
    if (!isGuideMatch && !isDriverMatch) continue;
    var isDriverOnly = !isGuideMatch && isDriverMatch;
    var driverDir = isDriverOnly
      ? (split.driverDirections && split.driverDirections[initials.toLowerCase()]) || "both"
      : "";

    var h1 = pushNormalizeHeader(headerRow[c + 1]).toLowerCase();
    var h2 = pushNormalizeHeader(headerRow[c + 2]).toLowerCase();
    var h3 = pushNormalizeHeader(headerRow[c + 3]).toLowerCase();
    var isShipBlock = h1 === "forecast" && h2 === "on board" && h3 === "shop";

    var guestCount = 0;
    var shipName = null;
    if (isShipBlock) {
      var forecastPax = pushParseIntOrZero(row[c + 1]);
      var onBoardVal = pushParseOptionalInt(row[c + 2]);
      var shopPax = pushParseIntOrZero(row[c + 3]);
      guestCount = (onBoardVal !== null ? onBoardVal : forecastPax) + shopPax;
      var maxShipCol = Math.max(c + 8, PUSH_SHIP_COL_BB);
      for (var s = c + 4; s <= Math.min(maxShipCol, headerRow.length - 1); s++) {
        if (pushNormalizeHeader(headerRow[s]).toLowerCase() === "ship" || s === PUSH_SHIP_COL_BB) {
          var rawShip = String(row[s] || "").trim();
          if (rawShip) {
            shipName = pushDetectShip(rawShip) || rawShip;
            break;
          }
        }
      }
    } else {
      guestCount = pushParseIntOrZero(row[c + 1]);
      if (guestCount === 0) {
        var inlinePax = /(\d+)\s*pax\b/i.exec(cellText);
        if (inlinePax && inlinePax[1]) guestCount = pushParseIntOrZero(inlinePax[1]);
      }
    }

    if (!shipName) {
      shipName = pushDetectShip(cellText);
    }

    var parsedTime = pushParseStartTime(cellText) || pushParseStartTime(headerTitle);
    var displayName = pushBuildDisplayName(headerTitle, cellText, shipName);

    tours.push({
      tourName: displayName,
      startMinutes: parsedTime ? parsedTime.startMinutes : 9999,
      startLabel: parsedTime ? parsedTime.startLabel : "",
      guestCount: guestCount,
      isDriverOnly: isDriverOnly,
      driverDir: driverDir
    });
  }

  tours.sort(function(a, b) { return a.startMinutes - b.startMinutes; });

  // Check Rental Center (Col C) and Guides on Duty (Col AO)
  var rentalCol = PUSH_RENTAL_COL;
  for (var rc = 0; rc <= Math.min(10, headerRow.length - 1); rc++) {
    var rh = pushNormalizeHeader(headerRow[rc]).toLowerCase();
    if (rh.indexOf("rental center") !== -1 || rh.indexOf("rental centre") !== -1) {
      rentalCol = rc;
      break;
    }
  }
  var guidesCol = PUSH_GUIDES_DUTY_COL;
  for (var gc = 20; gc < Math.min(PUSH_STAFF_START, headerRow.length); gc++) {
    if (pushNormalizeHeader(headerRow[gc]).toLowerCase().indexOf("guides on duty") !== -1) {
      guidesCol = gc;
      break;
    }
  }

  var rawRental = String(row[rentalCol] || "").trim();
  var rawGuides = String(row[guidesCol] || "").trim();
  var guidesStrike =
    String((fontLineRow && fontLineRow[guidesCol]) || "").toLowerCase().indexOf("line-through") !== -1;
  var inRental = pushCellContainsInitials(rawRental, initials);
  var inGuides = !guidesStrike && pushCellContainsInitials(rawGuides, initials);
  var isGuideSupervisor = !guidesStrike && pushCellMarksGuideSupervisor(rawGuides, initials);

  var title = isGuideSupervisor
    ? "Tomorrow's Schedule · Guide Supervisor (" + dayLabel + ")"
    : "Tomorrow's Schedule (" + dayLabel + ")";
  var body = "";

  if (tours.length > 0) {
    var summaries = [];
    if (isGuideSupervisor) summaries.push("Guide Supervisor (GS)");
    for (var ti = 0; ti < tours.length; ti++) {
      var t = tours[ti];
      var timePrefix = t.startLabel ? t.startLabel + " " : "";
      var roleSuffix = t.isDriverOnly
        ? (t.driverDir === "up" ? " [Drive up]" : t.driverDir === "down" ? " [Drive down]" : " [Driver]")
        : "";
      var paxSuffix = t.guestCount > 0 ? " (" + t.guestCount + " pax)" : "";
      summaries.push(timePrefix + t.tourName + roleSuffix + paxSuffix);
    }
    if (inRental) summaries.push("Rental Center");
    body = summaries.join(" · ");
  } else if (inRental && inGuides) {
    title = isGuideSupervisor
      ? "Tomorrow: Guide Supervisor + RC (" + dayLabel + ")"
      : "Tomorrow: Rental Center + Guiding (" + dayLabel + ")";
    body = (isGuideSupervisor ? "You are Guide Supervisor (GS) tomorrow. " : "") +
      'Listed in Rental Center ("' + rawRental + '") and Guides on Duty.';
  } else if (inRental) {
    title = isGuideSupervisor
      ? "Tomorrow: Guide Supervisor + RC (" + dayLabel + ")"
      : "Tomorrow: Rental Center (" + dayLabel + ")";
    body = (isGuideSupervisor ? "You are Guide Supervisor (GS) tomorrow. " : "") +
      'Listed in Rental Center (Col C): "' + rawRental + '".';
  } else if (inGuides) {
    title = isGuideSupervisor
      ? "Tomorrow: Guide Supervisor (" + dayLabel + ")"
      : "Tomorrow: Guiding — No Tour Assigned (" + dayLabel + ")";
    body = isGuideSupervisor
      ? "You are Guide Supervisor (GS) tomorrow (no tour assigned yet)."
      : "Listed in Guides on Duty, with no tour assigned yet.";
  } else {
    var staffCol = pushFindStaffCol(headerRow, subscriber, values);
    var isPartTime = subscriber.contractType === "part-time";
    var staffCell = staffCol !== -1 ? String(row[staffCol] || "").trim() : "";
    var staffLower = staffCell.toLowerCase();
    var initLower = String(initials || "").trim().toLowerCase();
    var hasOwnInit = pushStaffCellHasToken(staffCell, initLower);
    var isAmbiguousInit = !!PUSH_AMBIGUOUS_INITIALS[initLower];

    var isOff = false;
    if (staffCol === -1) {
      isOff = isPartTime;
    } else if (!staffLower) {
      isOff = isPartTime;
    } else if (
      staffLower.indexOf("off") !== -1 ||
      staffLower.indexOf("holiday") !== -1 ||
      staffLower.indexOf("avspasering") !== -1 ||
      staffLower.indexOf("unpaid") !== -1 ||
      staffLower.indexOf("leave") !== -1 ||
      staffLower.indexOf("request") !== -1 ||
      staffLower.indexOf("permisjon") !== -1 ||
      staffLower.indexOf("not available") !== -1 ||
      staffLower.indexOf("unavailable") !== -1 ||
      (hasOwnInit && !isAmbiguousInit)
    ) {
      isOff = true;
    } else if (pushIsOnDutyText(staffLower)) {
      isOff = false;
    } else if (hasOwnInit) {
      isOff = true;
    } else {
      isOff = !isPartTime;
    }

    if (isOff) {
      title = "Tomorrow: Day Off (" + dayLabel + ")";
      body = "No tours or shift assigned tomorrow. Enjoy your day off!";
    } else {
      title = "Tomorrow: Base / Workshop Duty (" + dayLabel + ")";
      body = staffCell
        ? 'Schedule note: "' + staffCell + '".'
        : "On duty at Tromsø Outdoor tomorrow.";
    }
  }

  return {
    title: title,
    body: body + " · synced " + syncedClock
  };
}

/**
 * Daily 18:30 Europe/Oslo trigger target:
 * Reads the live 1.6 schedule sheet right now and pushes each registered guide's
 * tomorrow schedule directly via Expo Push API (bypasses Android Doze / Battery Saver).
 */
function sendDailyTomorrowNotifications() {
  var subs = loadPushSubscribers();
  var tokens = Object.keys(subs);
  var webSubsCheck = loadWebPushSubscribers();
  var webTokensCheck = Object.keys(webSubsCheck);
  if (tokens.length === 0 && webTokensCheck.length === 0) {
    Logger.log("No registered Android or Web push subscribers yet.");
    return;
  }

  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheets()[0];
  if (!sheet) {
    Logger.log("Main schedule sheet not found.");
    return;
  }

  var lastRow = Math.min(sheet.getLastRow(), MAX_ROWS);
  var lastCol = Math.min(sheet.getLastColumn(), MAX_COLS);
  var range = sheet.getRange(1, 1, lastRow, lastCol);
  var values = range.getValues();
  var fontLines = range.getFontLines();
  var headerRow = values[1] || [];

  var now = new Date();
  var tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  var monthIdx = parseInt(Utilities.formatDate(tomorrow, "Europe/Oslo", "M"), 10) - 1;
  var dayNum = parseInt(Utilities.formatDate(tomorrow, "Europe/Oslo", "d"), 10);
  var monthName = MONTH_NAMES[monthIdx] || "";
  var tomorrowIso = Utilities.formatDate(tomorrow, "Europe/Oslo", "yyyy-MM-dd");
  var dayLabel = Utilities.formatDate(tomorrow, "Europe/Oslo", "EEE d MMM");
  var syncedClock = Utilities.formatDate(now, "Europe/Oslo", "HH:mm");

  var rowIdx = pushFindRowForOsloDate(values, monthName, dayNum);
  if (rowIdx === -1) {
    Logger.log("Could not find sheet row for tomorrow (" + monthName + " " + dayNum + ").");
    return;
  }

  var row = values[rowIdx] || [];
  var fontLineRow = fontLines[rowIdx] || [];
  var allNotifPrefs = loadJsonPropObject(NOTIFICATION_PREFS_PROP_KEY);
  var messages = [];

  for (var i = 0; i < tokens.length; i++) {
    var sub = subs[tokens[i]];
    if (!sub || !sub.token || !sub.initials) continue;
    if (!v2GetGuideNotificationPrefs(allNotifPrefs, sub.initials).eveningDispatch) continue;
    try {
      var msg = pushBuildNotificationForGuide(headerRow, row, fontLineRow, sub, dayLabel, syncedClock, values);
      messages.push({
        to: sub.token,
        sound: "default",
        priority: "high",
        channelId: "default",
        title: msg.title,
        body: msg.body,
        data: {
          type: "tomorrow_dispatch",
          targetDateIso: tomorrowIso
        }
      });
    } catch (guideErr) {
      Logger.log("Tomorrow Expo notification error for " + sub.initials + ": " + guideErr);
    }
  }

  var staleTokens = [];
  for (var b = 0; b < messages.length; b += 100) {
    var chunk = messages.slice(b, b + 100);
    var res = UrlFetchApp.fetch(EXPO_PUSH_URL, {
      method: "post",
      contentType: "application/json",
      headers: { Accept: "application/json" },
      payload: JSON.stringify(chunk),
      muteHttpExceptions: true
    });
    Logger.log("Expo Push HTTP " + res.getResponseCode() + ": " + res.getContentText());

    try {
      var parsed = JSON.parse(res.getContentText());
      var tickets = Array.isArray(parsed.data) ? parsed.data : [];
      for (var t = 0; t < tickets.length; t++) {
        var ticket = tickets[t];
        if (ticket && ticket.status === "error" && ticket.details && ticket.details.error === "DeviceNotRegistered") {
          staleTokens.push(chunk[t].to);
        }
      }
    } catch (parseErr) {}
  }

  if (staleTokens.length > 0) {
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var currentSubs = loadPushSubscribers();
      for (var s = 0; s < staleTokens.length; s++) {
        delete currentSubs[staleTokens[s]];
      }
      savePushSubscribers(currentSubs);
    } finally {
      lock.releaseLock();
    }
  }

  Logger.log("Sent " + messages.length + " Expo (Android) tomorrow notifications for " + tomorrowIso + ".");

  // Also send FCM HTTP v1 Web Push notifications for iPhone PWA / Web guides
  sendDailyWebPushNotifications(headerRow, row, fontLineRow, dayLabel, syncedClock, tomorrowIso, values);
}

// ============================================================================
// WEB / iPHONE PWA PUSH NOTIFICATIONS (Firebase Cloud Messaging HTTP v1)
// ============================================================================

var WEB_PUSH_SUBSCRIBERS_PROP_KEY = "WEB_PUSH_SUBSCRIBERS_V1";
var FCM_PROJECT_ID = "to-guides";
var FCM_SEND_URL = "https://fcm.googleapis.com/v1/projects/" + FCM_PROJECT_ID + "/messages:send";
var FCM_TOKEN_CACHE_KEY = "FCM_V1_ACCESS_TOKEN_CACHE";

function loadWebPushSubscribers() {
  var raw = PropertiesService.getScriptProperties().getProperty(WEB_PUSH_SUBSCRIBERS_PROP_KEY);
  if (!raw) return {};
  try {
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveWebPushSubscribers(map) {
  PropertiesService.getScriptProperties().setProperty(
    WEB_PUSH_SUBSCRIBERS_PROP_KEY,
    JSON.stringify(map || {})
  );
}

function handleRegisterWebPush(body) {
  var fcmToken = String(body.fcmToken || body.token || "").trim();
  var initials = String(body.initials || "").trim();
  var fullName = String(body.fullName || "").trim();
  var contractType = String(body.contractType || "full-time").trim();

  if (fcmToken.length < 30 || !initials) {
    return jsonOut({ status: "error", message: "Missing valid FCM web token or initials." });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var subs = loadWebPushSubscribers();
    subs[fcmToken] = {
      fcmToken: fcmToken,
      initials: initials,
      fullName: fullName,
      contractType: contractType === "part-time" ? "part-time" : "full-time",
      platform: "web",
      updatedAt: new Date().toISOString()
    };
    saveWebPushSubscribers(subs);
  } finally {
    lock.releaseLock();
  }

  if (body.roadAlertPrefs && typeof body.roadAlertPrefs === "object") {
    v2SaveGuideRoadAlertPrefs(initials, body.roadAlertPrefs);
  }
  if (body.notificationPrefs && typeof body.notificationPrefs === "object") {
    v2SaveGuideNotificationPrefs(initials, body.notificationPrefs);
  }

  return jsonOut({ status: "success", registered: true, platform: "web" });
}

function handleUnregisterWebPush(body) {
  var fcmToken = String(body.fcmToken || body.token || "").trim();
  if (!fcmToken) return jsonOut({ status: "success", removed: false });

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var subs = loadWebPushSubscribers();
    if (subs[fcmToken]) {
      delete subs[fcmToken];
      saveWebPushSubscribers(subs);
    }
  } finally {
    lock.releaseLock();
  }
  return jsonOut({ status: "success", removed: true });
}

function base64UrlEncodeBytes(bytes) {
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, "");
}

function base64UrlEncodeJson(obj) {
  return base64UrlEncodeBytes(Utilities.newBlob(JSON.stringify(obj)).getBytes());
}

/**
 * Generates an OAuth2 access token for FCM HTTP v1 using Script Properties:
 *   FCM_CLIENT_EMAIL  (from Firebase Service Account JSON -> client_email)
 *   FCM_PRIVATE_KEY   (from Firebase Service Account JSON -> private_key)
 */
function getFcmV1AccessToken() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get(FCM_TOKEN_CACHE_KEY);
  if (cached) return cached;

  var props = PropertiesService.getScriptProperties();
  var clientEmail = String(props.getProperty("FCM_CLIENT_EMAIL") || "")
    .trim()
    .replace(/^["']|["']$/g, "");
  var rawKey = String(props.getProperty("FCM_PRIVATE_KEY") || "")
    .trim()
    .replace(/^["']|["']$/g, "");

  if (!clientEmail || !rawKey) {
    Logger.log("FCM_CLIENT_EMAIL or FCM_PRIVATE_KEY Script Properties not configured; skipping Web Push.");
    return null;
  }

  // Handle literal "\n" sequences if pasted straight from the JSON file
  var privateKeyPem = rawKey.replace(/\\n/g, "\n");
  var nowSec = Math.floor(Date.now() / 1000);

  var header = { alg: "RS256", typ: "JWT" };
  var claimSet = {
    iss: clientEmail,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: nowSec,
    exp: nowSec + 3600
  };

  var signingInput = base64UrlEncodeJson(header) + "." + base64UrlEncodeJson(claimSet);
  var sigBytes = Utilities.computeRsaSha256Signature(signingInput, privateKeyPem);
  var jwt = signingInput + "." + base64UrlEncodeBytes(sigBytes);

  var tokenRes = UrlFetchApp.fetch("https://oauth2.googleapis.com/token", {
    method: "post",
    contentType: "application/x-www-form-urlencoded",
    payload:
      "grant_type=" +
      encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") +
      "&assertion=" +
      encodeURIComponent(jwt),
    muteHttpExceptions: true
  });

  if (tokenRes.getResponseCode() !== 200) {
    Logger.log("FCM OAuth2 token error HTTP " + tokenRes.getResponseCode() + ": " + tokenRes.getContentText());
    return null;
  }

  var tokenJson = JSON.parse(tokenRes.getContentText());
  if (!tokenJson.access_token) return null;

  // Cache for 50 minutes (tokens are valid for 60 minutes)
  cache.put(FCM_TOKEN_CACHE_KEY, tokenJson.access_token, 3000);
  return tokenJson.access_token;
}

function sendDailyWebPushNotifications(headerRow, row, fontLineRow, dayLabel, syncedClock, tomorrowIso, values) {
  var webSubs = loadWebPushSubscribers();
  var webTokens = Object.keys(webSubs);
  if (webTokens.length === 0) {
    Logger.log("No registered Web / iPhone PWA push subscribers yet.");
    return;
  }

  var accessToken = getFcmV1AccessToken();
  if (!accessToken) return;

  var allNotifPrefs = loadJsonPropObject(NOTIFICATION_PREFS_PROP_KEY);
  var staleWebTokens = [];
  var sentCount = 0;

  for (var i = 0; i < webTokens.length; i++) {
    var sub = webSubs[webTokens[i]];
    if (!sub || !sub.fcmToken || !sub.initials) continue;
    if (!v2GetGuideNotificationPrefs(allNotifPrefs, sub.initials).eveningDispatch) continue;

    try {
      var msg = pushBuildNotificationForGuide(headerRow, row, fontLineRow, sub, dayLabel, syncedClock, values);
      var fcmPayload = {
        message: {
          token: sub.fcmToken,
          data: {
            title: msg.title,
            body: msg.body,
            type: "tomorrow_dispatch",
            targetDateIso: tomorrowIso
          },
          webpush: {
            headers: {
              Urgency: "high",
              TTL: "43200"
            }
          }
        }
      };

      var res = UrlFetchApp.fetch(FCM_SEND_URL, {
        method: "post",
        contentType: "application/json",
        headers: {
          Authorization: "Bearer " + accessToken,
          Accept: "application/json"
        },
        payload: JSON.stringify(fcmPayload),
        muteHttpExceptions: true
      });

      var code = res.getResponseCode();
      var text = res.getContentText();
      if (code >= 200 && code < 300) {
        sentCount++;
      } else {
        Logger.log("FCM Web Push HTTP " + code + " for " + sub.initials + ": " + text);
        if (code === 404 || text.indexOf("UNREGISTERED") !== -1) {
          staleWebTokens.push(sub.fcmToken);
        }
      }
    } catch (webGuideErr) {
      Logger.log("Tomorrow Web Push error for " + sub.initials + ": " + webGuideErr);
    }
  }

  if (staleWebTokens.length > 0) {
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var currentWebSubs = loadWebPushSubscribers();
      for (var s = 0; s < staleWebTokens.length; s++) {
        delete currentWebSubs[staleWebTokens[s]];
      }
      saveWebPushSubscribers(currentWebSubs);
    } finally {
      lock.releaseLock();
    }
  }

  Logger.log("Sent " + sentCount + "/" + webTokens.length + " Web / iPhone PWA notifications for " + tomorrowIso + ".");
}

/**
 * Run ONCE in Apps Script Editor to schedule the daily 18:30 Europe/Oslo trigger.
 */
function setupDaily1830Trigger() {
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === "sendDailyTomorrowNotifications") {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }
  ScriptApp.newTrigger("sendDailyTomorrowNotifications")
    .timeBased()
    .inTimezone("Europe/Oslo")
    .everyDays(1)
    .atHour(18)
    .nearMinute(30)
    .create();
  Logger.log("Daily ~18:30 Europe/Oslo trigger created for sendDailyTomorrowNotifications.");
}

/**
 * Helper: run in Apps Script Editor to inspect registered Android & iPhone/Web devices.
 */
function listPushSubscribers() {
  Logger.log("=== Android (Expo Push) ===\n" + JSON.stringify(loadPushSubscribers(), null, 2));
  Logger.log("=== iPhone / Web (FCM v1) ===\n" + JSON.stringify(loadWebPushSubscribers(), null, 2));
}

/**
 * Helper: run in Apps Script Editor to verify FCM_CLIENT_EMAIL & FCM_PRIVATE_KEY Script Properties.
 */
function testFcmAuth() {
  var tok = getFcmV1AccessToken();
  Logger.log(tok ? "FCM v1 OAuth2 OK! Token prefix: " + tok.slice(0, 20) + "..." : "FCM v1 auth failed — check Script Properties.");
}

/**
 * Helper: run in Apps Script Editor to immediately test sending tomorrow's push to all devices.
 */
function testSendNotificationsNow() {
  sendDailyTomorrowNotifications();
}

function testAuth() {
  UrlFetchApp.fetch("https://google.com");
}

// ============================================================================
// POST-TRIP REPORT REMINDERS FOR WEB / iPHONE PWA (FCM HTTP v1)
// ============================================================================

var SUBMITTED_REPORTS_PROP_KEY = "SUBMITTED_TRIP_REPORTS_V1";
var POST_TRIP_SENT_PROP_KEY = "POST_TRIP_WEB_SENT_V1";

function loadJsonPropObject(key) {
  var raw = PropertiesService.getScriptProperties().getProperty(key);
  if (!raw) return {};
  try {
    var parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveJsonPropObject(key, obj) {
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(obj || {}));
}

function getRecentOsloDateSet(daysBack) {
  var allowed = {};
  var now = new Date();
  for (var d = 0; d <= daysBack; d++) {
    var dt = new Date(now.getTime() - d * 24 * 60 * 60 * 1000);
    allowed[Utilities.formatDate(dt, "Europe/Oslo", "yyyy-MM-dd")] = true;
  }
  return allowed;
}

/**
 * Called from doPost() whenever a guide submits a post-trip report via the app.
 * Stores a compact 3-day record so Web Push reminders are skipped for already-submitted trips.
 */
function recordSubmittedTripReport(body) {
  var dateIso = String((body && body.dateIso) || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    dateIso = Utilities.formatDate(new Date(), "Europe/Oslo", "yyyy-MM-dd");
  }
  var guideNorm = pushNormalizeName((body && body.guideName) || "");
  var tourKey = String((body && body.tourKey) || "").trim();
  var tripOpt = String((body && body.tripOption) || "").trim().toLowerCase();
  if (!guideNorm && !tourKey) return;

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var map = loadJsonPropObject(SUBMITTED_REPORTS_PROP_KEY);
    var keepDates = getRecentOsloDateSet(3);
    keepDates[dateIso] = true;

    var cleaned = {};
    var existingDates = Object.keys(map);
    for (var i = 0; i < existingDates.length; i++) {
      var dk = existingDates[i];
      if (keepDates[dk] && Array.isArray(map[dk])) {
        cleaned[dk] = map[dk];
      }
    }

    if (!Array.isArray(cleaned[dateIso])) {
      cleaned[dateIso] = [];
    }
    cleaned[dateIso].push({
      g: guideNorm,
      k: tourKey,
      o: tripOpt
    });

    // Keep list bounded
    if (cleaned[dateIso].length > 100) {
      cleaned[dateIso] = cleaned[dateIso].slice(-100);
    }
    saveJsonPropObject(SUBMITTED_REPORTS_PROP_KEY, cleaned);
  } finally {
    lock.releaseLock();
  }
}

function pushDefaultDurationMinutes(headerTitle, cellText) {
  var combined = (String(headerTitle || "") + " " + String(cellText || "")).toLowerCase();
  if (
    combined.indexOf("hill hike") !== -1 ||
    combined.indexOf("w 104") !== -1 ||
    combined.indexOf("brosmetind") !== -1 ||
    combined.indexOf("nattmål") !== -1 ||
    combined.indexOf("tverrfjell") !== -1 ||
    combined.indexOf("rundfjell") !== -1 ||
    combined.indexOf("sightseeing hike") !== -1 ||
    combined.indexOf("hike") !== -1
  ) {
    return 300;
  }
  if (
    combined.indexOf("coffe") !== -1 ||
    combined.indexOf("coffee") !== -1 ||
    combined.indexOf("cafe") !== -1 ||
    combined.indexOf("tove") !== -1 ||
    combined.indexOf("malangen") !== -1
  ) {
    return 270;
  }
  var isShip =
    combined.indexOf("14:15") !== -1 ||
    combined.indexOf("14.15") !== -1 ||
    /\bhg\b/.test(combined) ||
    /\bm5\b/.test(combined) ||
    /\bn5\b/.test(combined);
  if (
    !isShip &&
    (combined.indexOf("w 103") !== -1 ||
      (combined.indexOf("snowshoe") !== -1 && combined.indexOf("10:00") !== -1) ||
      (combined.indexOf("snowshoe") !== -1 && combined.indexOf("10.00") !== -1))
  ) {
    return 150;
  }
  return 180;
}

function pushExtractGuideToursForRow(headerRow, row, fontLineRow, noteRow, initials) {
  var dayRoleContext = pushBuildDayRoleContext(headerRow, row, fontLineRow);
  var tours = [];

  for (var c = 22; c < Math.min(66, headerRow.length); c++) {
    var headerTitle = pushNormalizeHeader(headerRow[c]);
    if (!pushIsTourColumn(c, headerTitle)) continue;

    var cellText = String(row[c] || "").trim();
    if (!cellText) continue;

    var lowerCell = cellText.toLowerCase();
    if (
      lowerCell.indexOf("closed") !== -1 ||
      lowerCell.indexOf("canceled") !== -1 ||
      lowerCell.indexOf("cancelled") !== -1
    ) {
      continue;
    }

    var fl = String((fontLineRow && fontLineRow[c]) || "").toLowerCase();
    if (fl.indexOf("line-through") !== -1) continue;

    var split = pushSplitDriverClause(cellText, dayRoleContext);
    var isGuideMatch = pushCellContainsInitials(split.guideText, initials);
    var isDriverMatch =
      split.driverText.length > 0 && pushCellContainsInitials(split.driverText, initials);
    if (!isGuideMatch && !isDriverMatch) continue;
    var isDriverOnly = !isGuideMatch && isDriverMatch;

    var h1 = pushNormalizeHeader(headerRow[c + 1]).toLowerCase();
    var h2 = pushNormalizeHeader(headerRow[c + 2]).toLowerCase();
    var h3 = pushNormalizeHeader(headerRow[c + 3]).toLowerCase();
    var isShipBlock = h1 === "forecast" && h2 === "on board" && h3 === "shop";

    var shipName = null;
    if (isShipBlock) {
      var maxShipCol = Math.max(c + 8, PUSH_SHIP_COL_BB);
      for (var s = c + 4; s <= Math.min(maxShipCol, headerRow.length - 1); s++) {
        if (pushNormalizeHeader(headerRow[s]).toLowerCase() === "ship" || s === PUSH_SHIP_COL_BB) {
          var rawShip = String(row[s] || "").trim();
          if (rawShip) {
            shipName = pushDetectShip(rawShip) || rawShip;
            break;
          }
        }
      }
    }

    var noteText = String((noteRow && noteRow[c]) || "").trim();
    var combinedText = noteText ? cellText + "\n" + noteText : cellText;
    if (!shipName) {
      shipName = pushDetectShip(combinedText);
    }

    var parsedTime =
      pushParseStartTime(cellText) ||
      (noteText ? pushParseStartTime(noteText) : null) ||
      pushParseStartTime(headerTitle);

    var startMinutes = parsedTime ? parsedTime.startMinutes : null;
    var defaultDur = pushDefaultDurationMinutes(headerTitle, combinedText);
    var endMinutes =
      parsedTime && parsedTime.endMinutes !== null
        ? parsedTime.endMinutes
        : startMinutes !== null
          ? startMinutes + defaultDur
          : null;

    var displayName = pushBuildDisplayName(headerTitle, combinedText, shipName);
    var category = pushInferCategory(headerTitle, combinedText);

    tours.push({
      colIndex: c,
      headerTitle: headerTitle,
      tourName: displayName,
      category: category,
      startMinutes: startMinutes !== null ? startMinutes : 9999,
      endMinutes: endMinutes,
      startLabel: parsedTime ? parsedTime.startLabel : "",
      endLabel:
        parsedTime && parsedTime.endLabel
          ? parsedTime.endLabel
          : endMinutes !== null
            ? pushFormatHHMM(endMinutes)
            : "",
      isDriverOnly: isDriverOnly
    });
  }

  tours.sort(function(a, b) { return a.startMinutes - b.startMinutes; });
  return tours;
}

function guideNameMatchesSubscriber(submittedGuideNorm, subscriber) {
  if (!submittedGuideNorm) return false;
  var subNorm = pushNormalizeName((subscriber && subscriber.fullName) || "");
  var subInit = String((subscriber && subscriber.initials) || "").trim().toLowerCase();
  if (subNorm) {
    if (submittedGuideNorm === subNorm) return true;
    var subFirst = subNorm.split(" ")[0] || "";
    var repFirst = submittedGuideNorm.split(" ")[0] || "";
    if (subFirst.length >= 2 && subFirst === repFirst) return true;
  }
  if (subInit && submittedGuideNorm === subInit) return true;
  return false;
}

function isTourReportSubmittedOnServer(submittedList, todayIso, subscriber, tour, tourIdx, guidedTourCount) {
  if (!Array.isArray(submittedList) || submittedList.length === 0) return false;
  var expectedKey = todayIso + "_" + tour.tourName.replace(/\s+/g, "_") + "_" + tourIdx;
  var tourLower = (tour.tourName + " " + tour.category + " " + tour.headerTitle).toLowerCase();

  for (var i = 0; i < submittedList.length; i++) {
    var rec = submittedList[i];
    if (!rec) continue;
    if (rec.k && rec.k === expectedKey) return true;
    if (!guideNameMatchesSubscriber(rec.g, subscriber)) continue;

    // If the guide only has 1 guided tour today, any report submitted by them today covers it
    if (guidedTourCount <= 1) return true;

    // On multi-tour days, match by tour kind/keyword
    var opt = String(rec.o || "").toLowerCase();
    if (!opt) continue;
    if (opt.indexOf("hill") !== -1 && tourLower.indexOf("hill") !== -1) return true;
    if (opt.indexOf("coffee") !== -1 && tourLower.indexOf("coffee") !== -1) return true;
    if (opt.indexOf("14:15") !== -1 && tourLower.indexOf("hg") !== -1) return true;
    if (opt.indexOf("bike") !== -1 && (tourLower.indexOf("bike") !== -1 || tourLower.indexOf("fatbik") !== -1)) return true;
    if (opt.indexOf("ski") !== -1 && tourLower.indexOf("ski") !== -1) return true;
    if (opt.indexOf("snowshoe") !== -1 && tourLower.indexOf("snowshoe") !== -1) return true;
  }
  return false;
}

/**
 * Runs every 15 minutes via Apps Script trigger.
 * Sends FCM HTTP v1 Web Push post-trip report reminders (~15-30 min after a guided tour ends)
 * to registered Web / iPhone PWA guides who haven't submitted their report yet.
 */
function checkAndSendPostTripWebNotifications() {
  var now = new Date();
  var osloHour = parseInt(Utilities.formatDate(now, "Europe/Oslo", "H"), 10);
  var osloMinute = parseInt(Utilities.formatDate(now, "Europe/Oslo", "m"), 10);
  var nowMinutes = osloHour * 60 + osloMinute;

  // Only active during tour finish hours (10:30 - 21:30 Europe/Oslo)
  if (nowMinutes < 630 || nowMinutes > 1290) {
    return;
  }

  var webSubs = loadWebPushSubscribers();
  var webTokens = Object.keys(webSubs);
  if (webTokens.length === 0) {
    return;
  }

  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheets()[0];
  if (!sheet) return;

  var lastRow = Math.min(sheet.getLastRow(), MAX_ROWS);
  var lastCol = Math.min(sheet.getLastColumn(), MAX_COLS);
  if (lastRow < 3 || lastCol < 25) return;

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headerRow = values[1] || [];

  var monthIdx = parseInt(Utilities.formatDate(now, "Europe/Oslo", "M"), 10) - 1;
  var dayNum = parseInt(Utilities.formatDate(now, "Europe/Oslo", "d"), 10);
  var monthName = MONTH_NAMES[monthIdx] || "";
  var todayIso = Utilities.formatDate(now, "Europe/Oslo", "yyyy-MM-dd");

  var rowIdx = pushFindRowForOsloDate(values, monthName, dayNum);
  if (rowIdx === -1) return;

  var row = values[rowIdx] || [];
  var todayRange = sheet.getRange(rowIdx + 1, 1, 1, lastCol);
  var fontLineRow = todayRange.getFontLines()[0] || [];
  var noteRow = todayRange.getNotes()[0] || [];

  var submittedMap = loadJsonPropObject(SUBMITTED_REPORTS_PROP_KEY);
  var todaySubmitted = Array.isArray(submittedMap[todayIso]) ? submittedMap[todayIso] : [];
  var sentMap = loadJsonPropObject(POST_TRIP_SENT_PROP_KEY);
  var allNotifPrefs = loadJsonPropObject(NOTIFICATION_PREFS_PROP_KEY);

  var accessToken = null;
  var staleWebTokens = [];
  var newlySentKeys = [];
  var sentCount = 0;

  for (var i = 0; i < webTokens.length; i++) {
    var sub = webSubs[webTokens[i]];
    if (!sub || !sub.fcmToken || !sub.initials) continue;
    if (!v2GetGuideNotificationPrefs(allNotifPrefs, sub.initials).tripReportReminders) continue;

    var tours = pushExtractGuideToursForRow(headerRow, row, fontLineRow, noteRow, sub.initials);
    if (tours.length === 0) continue;

    var guidedTourCount = 0;
    for (var g = 0; g < tours.length; g++) {
      if (!tours[g].isDriverOnly) guidedTourCount++;
    }

    for (var t = 0; t < tours.length; t++) {
      var tour = tours[t];
      if (tour.isDriverOnly) continue;
      if (tour.endMinutes === null) continue;

      var remindAt = tour.endMinutes + 15;
      if (nowMinutes < remindAt || nowMinutes > tour.endMinutes + 180) continue;

      var sentKey = todayIso + "|" + sub.fcmToken.slice(0, 32) + "|c" + tour.colIndex;
      if (sentMap[sentKey]) continue;

      if (isTourReportSubmittedOnServer(todaySubmitted, todayIso, sub, tour, t, guidedTourCount)) {
        continue;
      }

      if (!accessToken) {
        accessToken = getFcmV1AccessToken();
        if (!accessToken) return;
      }

      var tourKey = todayIso + "_" + tour.tourName.replace(/\s+/g, "_") + "_" + t;
      var title = "Post-Trip Report Reminder";
      var body = tour.endLabel
        ? tour.tourName + " ended at " + tour.endLabel + ". Tap to submit your post-trip report."
        : "Don't forget to submit your post-trip report for " + tour.tourName + ".";

      var fcmPayload = {
        message: {
          token: sub.fcmToken,
          data: {
            title: title,
            body: body,
            type: "trip_report",
            dateIso: todayIso,
            targetDateIso: todayIso,
            tourIdx: String(t),
            tourKey: tourKey,
            openReport: "1"
          },
          webpush: {
            headers: {
              Urgency: "high",
              TTL: "10800"
            }
          }
        }
      };

      var res = UrlFetchApp.fetch(FCM_SEND_URL, {
        method: "post",
        contentType: "application/json",
        headers: {
          Authorization: "Bearer " + accessToken,
          Accept: "application/json"
        },
        payload: JSON.stringify(fcmPayload),
        muteHttpExceptions: true
      });

      var code = res.getResponseCode();
      var text = res.getContentText();
      if (code >= 200 && code < 300) {
        sentCount++;
        newlySentKeys.push(sentKey);
        sentMap[sentKey] = true;
      } else {
        Logger.log("Post-trip Web Push HTTP " + code + " for " + sub.initials + ": " + text);
        if (code === 404 || text.indexOf("UNREGISTERED") !== -1) {
          staleWebTokens.push(sub.fcmToken);
          break;
        }
      }
    }
  }

  if (newlySentKeys.length > 0) {
    var keepDates = getRecentOsloDateSet(1);
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var latestSent = loadJsonPropObject(POST_TRIP_SENT_PROP_KEY);
      var prunedSent = {};
      var oldKeys = Object.keys(latestSent);
      for (var k = 0; k < oldKeys.length; k++) {
        var prefixDate = oldKeys[k].slice(0, 10);
        if (keepDates[prefixDate]) {
          prunedSent[oldKeys[k]] = true;
        }
      }
      for (var n = 0; n < newlySentKeys.length; n++) {
        prunedSent[newlySentKeys[n]] = true;
      }
      saveJsonPropObject(POST_TRIP_SENT_PROP_KEY, prunedSent);
    } finally {
      lock.releaseLock();
    }
  }

  if (staleWebTokens.length > 0) {
    var tokenLock = LockService.getScriptLock();
    tokenLock.waitLock(10000);
    try {
      var currentWebSubs = loadWebPushSubscribers();
      for (var st = 0; st < staleWebTokens.length; st++) {
        delete currentWebSubs[staleWebTokens[st]];
      }
      saveWebPushSubscribers(currentWebSubs);
    } finally {
      tokenLock.releaseLock();
    }
  }

  if (sentCount > 0) {
    Logger.log("Sent " + sentCount + " post-trip report Web Push reminder(s) for " + todayIso + ".");
  }
}

/**
 * Run ONCE in Apps Script Editor to enable 15-minute post-trip report Web Push checks
 * for iPhone PWA and desktop web guides.
 */
function setupPostTripReportTrigger() {
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === "checkAndSendPostTripWebNotifications") {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }
  ScriptApp.newTrigger("checkAndSendPostTripWebNotifications")
    .timeBased()
    .everyMinutes(15)
    .create();
  Logger.log("15-minute trigger created for checkAndSendPostTripWebNotifications.");
}

// ============================================================================
// COMPANY GUIDE MANUAL SYNC (v2.0)
// ============================================================================

function fetchGuideManualRawText(docId) {
  // 1. Prefer native Google Docs API when authorized
  try {
    var doc = DocumentApp.openById(docId);
    var text = doc.getBody().getText();
    if (text && text.trim().length > 100) {
      return {
        docId: docId,
        title: doc.getName() || "Tromsø Outdoor Guide Manual",
        rawText: text
      };
    }
  } catch (docErr) {}

  // 2. Fallback to public/link-shared plain text export
  try {
    var exportUrl = "https://docs.google.com/document/d/" + encodeURIComponent(docId) + "/export?format=txt";
    var res = UrlFetchApp.fetch(exportUrl, {
      followRedirects: true,
      muteHttpExceptions: true
    });
    if (res.getResponseCode() === 200) {
      var txt = res.getContentText("UTF-8");
      if (txt && txt.trim().length > 100 && txt.indexOf("<!DOCTYPE html") === -1) {
        return {
          docId: docId,
          title: "Tromsø Outdoor Guide Manual",
          rawText: txt
        };
      }
    }
  } catch (fetchErr) {}

  return null;
}

function handleGetGuideManual(params) {
  var clientHash = String((params && params.hash) || "").trim();
  var cacheKey = "guide_manual_payload_v1";
  var cache = CacheService.getScriptCache();

  try {
    var cached = cache.get(cacheKey);
    if (cached) {
      var cachedObj = JSON.parse(cached);
      if (clientHash && cachedObj && cachedObj.hash === clientHash) {
        return jsonOut({ status: "not_modified", hash: cachedObj.hash });
      }
      if (cachedObj && cachedObj.rawText) {
        return jsonOut(cachedObj);
      }
    }
  } catch (cacheReadErr) {}

  var fetched =
    fetchGuideManualRawText(GUIDE_MANUAL_DOC_ID) ||
    fetchGuideManualRawText(GUIDE_MANUAL_FALLBACK_DOC_ID);

  if (!fetched) {
    return jsonOut({
      status: "error",
      message: "Unable to read Guide Manual Google Doc. Check doc sharing permissions."
    });
  }

  var hash = computeMd5Hex(fetched.rawText);
  if (clientHash && clientHash === hash) {
    return jsonOut({ status: "not_modified", hash: hash });
  }

  var payload = {
    status: "success",
    format: "guide_manual",
    title: fetched.title,
    docId: fetched.docId,
    updatedAt: new Date().toISOString(),
    hash: hash,
    rawText: fetched.rawText
  };

  try {
    var serialized = JSON.stringify(payload);
    if (serialized.length < 98000) {
      cache.put(cacheKey, serialized, 21600); // 6 hours
    }
  } catch (cacheWriteErr) {}

  return jsonOut(payload);
}

// ============================================================================
// SHARED ROSTER FOR DOUBLE DEPARTURES (v2.0)
// ============================================================================

function sanitizeSharedRosterKey(rawKey) {
  return String(rawKey || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 80);
}

function normalizeSharedGuestName(name) {
  return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeSharedGuestObj(g) {
  if (!g || typeof g !== "object") return null;
  var id = String(g.id || "").trim();
  var name = String(g.name || "").trim();
  if (!id || !name) return null;
  var partySize = parseInt(g.partySize, 10);
  if (!isFinite(partySize) || partySize < 1) partySize = 1;
  var updatedAt = Number(g.updatedAt);
  if (!isFinite(updatedAt) || updatedAt < 0) updatedAt = 0;

  var members = [];
  if (Array.isArray(g.members)) {
    for (var mi = 0; mi < g.members.length && mi < partySize; mi++) {
      var rawM = g.members[mi] || {};
      members.push({
        label: String(rawM.label || "").trim(),
        bootSize: String(rawM.bootSize || "").trim(),
        height: String(rawM.height || "").trim(),
        weight: String(rawM.weight || "").trim(),
        skiLength: String(rawM.skiLength || "").trim(),
        poleLength: String(rawM.poleLength || "").trim()
      });
    }
  }

  return {
    id: id,
    name: name,
    partySize: partySize,
    bootSize: String(g.bootSize || "").trim(),
    height: String(g.height || "").trim(),
    weight: String(g.weight || "").trim(),
    skiLength: String(g.skiLength || "").trim(),
    poleLength: String(g.poleLength || "").trim(),
    members: members,
    medicalNotes: String(g.medicalNotes || "").trim(),
    phone: String(g.phone || "").trim(),
    bookingRef: String(g.bookingRef || "").trim(),
    checkedIn: Boolean(g.checkedIn),
    assignedGuide: String(g.assignedGuide || "").trim(),
    updatedAt: updatedAt,
    deleted: Boolean(g.deleted)
  };
}

function hasAnySharedMemberData(members) {
  if (!Array.isArray(members) || members.length === 0) return false;
  for (var i = 0; i < members.length; i++) {
    var m = members[i] || {};
    if (m.label || m.bootSize || m.height || m.weight || m.skiLength || m.poleLength) return true;
  }
  return false;
}

function compactGuestForStorage(g) {
  var out = {
    id: g.id,
    name: g.name,
    partySize: g.partySize || 1,
    checkedIn: Boolean(g.checkedIn),
    updatedAt: g.updatedAt || 0
  };
  if (g.bootSize) out.bootSize = g.bootSize;
  if (g.height) out.height = g.height;
  if (g.weight) out.weight = g.weight;
  if (g.skiLength) out.skiLength = g.skiLength;
  if (g.poleLength) out.poleLength = g.poleLength;
  if (hasAnySharedMemberData(g.members)) {
    out.members = g.members.map(function (m) {
      var cm = {};
      if (m.label) cm.label = m.label;
      if (m.bootSize) cm.bootSize = m.bootSize;
      if (m.height) cm.height = m.height;
      if (m.weight) cm.weight = m.weight;
      if (m.skiLength) cm.skiLength = m.skiLength;
      if (m.poleLength) cm.poleLength = m.poleLength;
      return cm;
    });
  }
  if (g.medicalNotes) out.medicalNotes = g.medicalNotes;
  if (g.phone) out.phone = g.phone;
  if (g.bookingRef) out.bookingRef = g.bookingRef;
  if (g.assignedGuide) out.assignedGuide = g.assignedGuide;
  if (g.deleted) out.deleted = true;
  return out;
}

function pickNewerSharedGuest(a, b) {
  var aTs = a.updatedAt || 0;
  var bTs = b.updatedAt || 0;
  var winner = bTs > aTs ? b : a;
  var loser = bTs > aTs ? a : b;

  if (winner.deleted && bTs !== aTs) {
    return {
      id: winner.id,
      name: winner.name,
      partySize: winner.partySize || 1,
      bootSize: "",
      height: "",
      weight: "",
      skiLength: "",
      poleLength: "",
      members: [],
      medicalNotes: "",
      phone: "",
      bookingRef: "",
      checkedIn: false,
      assignedGuide: "",
      updatedAt: Math.max(aTs, bTs),
      deleted: true
    };
  }

  var mergedMembers = hasAnySharedMemberData(winner.members)
    ? winner.members
    : (hasAnySharedMemberData(loser.members) ? loser.members : []);

  return {
    id: winner.id,
    name: winner.name || loser.name,
    partySize: winner.partySize || loser.partySize || 1,
    bootSize: winner.bootSize || loser.bootSize || "",
    height: winner.height || loser.height || "",
    weight: winner.weight || loser.weight || "",
    skiLength: winner.skiLength !== undefined ? winner.skiLength : (loser.skiLength || ""),
    poleLength: winner.poleLength !== undefined ? winner.poleLength : (loser.poleLength || ""),
    members: mergedMembers,
    medicalNotes: winner.medicalNotes || loser.medicalNotes || "",
    phone: winner.phone || loser.phone || "",
    bookingRef: winner.bookingRef || loser.bookingRef || "",
    checkedIn: Boolean(winner.checkedIn),
    assignedGuide: winner.assignedGuide !== "" ? winner.assignedGuide : (loser.assignedGuide || ""),
    updatedAt: Math.max(aTs, bTs),
    deleted: Boolean(winner.deleted)
  };
}

function mergeSharedRosterLists(existingList, incomingList) {
  var byId = {};
  var idByName = {};
  var order = [];

  function upsert(rawGuest) {
    var g = normalizeSharedGuestObj(rawGuest);
    if (!g) return;
    var nameKey = normalizeSharedGuestName(g.name);
    if (!nameKey) return;

    if (byId[g.id]) {
      byId[g.id] = pickNewerSharedGuest(byId[g.id], g);
      idByName[nameKey] = g.id;
      return;
    }

    var matchedId = idByName[nameKey];
    if (matchedId && byId[matchedId]) {
      var aligned = normalizeSharedGuestObj(g);
      aligned.id = matchedId;
      byId[matchedId] = pickNewerSharedGuest(byId[matchedId], aligned);
      return;
    }

    byId[g.id] = g;
    idByName[nameKey] = g.id;
    order.push(g.id);
  }

  for (var i = 0; i < existingList.length; i++) upsert(existingList[i]);
  for (var j = 0; j < incomingList.length; j++) upsert(incomingList[j]);

  var result = [];
  for (var k = 0; k < order.length; k++) {
    result.push(byId[order[k]]);
  }
  return result;
}

function pruneOldSharedRosters(props) {
  try {
    var all = props.getProperties();
    var keys = Object.keys(all);
    var cutoffMs = Date.now() - 2 * 86400000; // Auto-delete shared rosters after 48h (GDPR hygiene)
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k.indexOf(SHARED_ROSTER_PREFIX) !== 0) continue;
      try {
        var parsed = JSON.parse(all[k]);
        var updatedMs = parsed && parsed.updatedAt ? new Date(parsed.updatedAt).getTime() : 0;
        if (!updatedMs || updatedMs < cutoffMs) {
          props.deleteProperty(k);
        }
      } catch (e) {
        props.deleteProperty(k);
      }
    }
  } catch (pruneErr) {}
}

function handleGetSharedRoster(params) {
  var sharedKey = sanitizeSharedRosterKey(params && params.sharedKey);
  if (!sharedKey) {
    return jsonOut({ status: "error", message: "Missing sharedKey." });
  }
  var propKey = SHARED_ROSTER_PREFIX + sharedKey;
  var raw = PropertiesService.getScriptProperties().getProperty(propKey);
  if (!raw) {
    return jsonOut({
      status: "success",
      format: "shared_roster",
      sharedKey: sharedKey,
      guests: [],
      updatedAt: null,
      updatedBy: null
    });
  }
  try {
    var record = JSON.parse(raw);
    var guests = Array.isArray(record.guests) ? record.guests.map(normalizeSharedGuestObj).filter(Boolean) : [];
    return jsonOut({
      status: "success",
      format: "shared_roster",
      sharedKey: sharedKey,
      guests: guests,
      updatedAt: record.updatedAt || null,
      updatedBy: record.updatedBy || null
    });
  } catch (e) {
    return jsonOut({
      status: "success",
      format: "shared_roster",
      sharedKey: sharedKey,
      guests: [],
      updatedAt: null,
      updatedBy: null
    });
  }
}

function handleSyncSharedRoster(body) {
  var sharedKey = sanitizeSharedRosterKey(body && body.sharedKey);
  if (!sharedKey) {
    return jsonOut({ status: "error", message: "Missing sharedKey." });
  }
  var guideInitials = String((body && body.guideInitials) || "").trim().toUpperCase().slice(0, 12);
  var incomingGuests = Array.isArray(body && body.guests) ? body.guests : [];
  var propKey = SHARED_ROSTER_PREFIX + sharedKey;

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var props = PropertiesService.getScriptProperties();
    var existingRecord = null;
    var rawExisting = props.getProperty(propKey);
    if (rawExisting) {
      try {
        existingRecord = JSON.parse(rawExisting);
      } catch (parseErr) {
        existingRecord = null;
      }
    }

    var existingGuests =
      existingRecord && Array.isArray(existingRecord.guests) ? existingRecord.guests : [];
    var merged = mergeSharedRosterLists(existingGuests, incomingGuests);

    var nowIso = new Date().toISOString();
    var compactGuests = merged.map(compactGuestForStorage);
    var prevUpdatedBy = existingRecord && existingRecord.updatedBy ? existingRecord.updatedBy : null;
    var hasChanges =
      JSON.stringify(existingGuests.map(compactGuestForStorage)) !== JSON.stringify(compactGuests);
    var updatedBy = hasChanges ? (guideInitials || prevUpdatedBy) : prevUpdatedBy;
    var updatedAt = hasChanges ? nowIso : (existingRecord && existingRecord.updatedAt ? existingRecord.updatedAt : nowIso);

    if (hasChanges || !existingRecord) {
      var recordToSave = {
        sharedKey: sharedKey,
        updatedAt: updatedAt,
        updatedBy: updatedBy,
        guests: compactGuests
      };
      var serialized = JSON.stringify(recordToSave);
      if (serialized.length < 8800) {
        props.setProperty(propKey, serialized);
      } else {
        // Fallback: drop older deleted tombstones if roster is very large
        var trimmed = compactGuests.filter(function(g) { return !g.deleted; });
        recordToSave.guests = trimmed;
        props.setProperty(propKey, JSON.stringify(recordToSave));
      }
      pruneOldSharedRosters(props);
    }

    return jsonOut({
      status: "success",
      format: "shared_roster",
      sharedKey: sharedKey,
      guests: merged,
      updatedAt: updatedAt,
      updatedBy: updatedBy
    });
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// IN-APP BUG REPORT SUBMISSION (v2.0)
// ============================================================================

function handleSubmitBugReport(body) {
  var guideName = String((body && body.guideName) || "").trim() || "Unknown Guide";
  var initials = String((body && body.initials) || "").trim() || "-";
  var versionPlatform = String((body && body.versionPlatform) || "").trim() || "2.0.0";
  var typeScreen = String((body && body.typeScreen) || "").trim() || "Bug";
  var description = String((body && body.description) || "").trim();

  var pairs = [
    "fvv=1",
    "pageHistory=0",
    "fbzx=",
    "entry.647085247=" + encodeURIComponent(guideName),
    "entry.2147405408=" + encodeURIComponent(initials),
    "entry.417391356=" + encodeURIComponent(versionPlatform),
    "entry.276572682=" + encodeURIComponent(typeScreen),
    "entry.1574388655=" + encodeURIComponent(description)
  ];

  var res = UrlFetchApp.fetch(BUG_REPORT_FORM_URL, {
    method: "post",
    contentType: "application/x-www-form-urlencoded",
    payload: pairs.join("&"),
    followRedirects: false,
    muteHttpExceptions: true
  });

  var code = res.getResponseCode();
  if (code === 200 || code === 302) {
    return jsonOut({
      status: "success",
      format: "bug_report",
      httpCode: code
    });
  }

  return jsonOut({
    status: "error",
    format: "bug_report",
    httpCode: code,
    message: "Google Form rejected bug report (HTTP " + code + ")"
  });
}

// ============================================================================
// BATCH 3: AI MORNING BRIEFING (08:30) + LAST-MINUTE SCHEDULE CHANGE PUSH (v2.0)
// ============================================================================

var MORNING_BRIEFINGS_PROP_KEY = "MORNING_BRIEFINGS_V1";
var MORNING_BRIEFING_SENT_PROP_KEY = "MORNING_BRIEFING_SENT_V1";
var SCHEDULE_SNAPSHOT_PROP_KEY = "SCHEDULE_SNAPSHOT_V1";
var ENABLE_SCHEDULE_CHANGE_PUSH = false;
var GEMINI_API_KEY_PROP = "GEMINI_API_KEY";
var GEMINI_MODELS = [
  "gemini-flash-lite-latest",
  "gemini-3.8-flash",
  "gemini-flash-latest"
];
var MET_BRIEFING_UA = "TOGuides/2.0.0 (https://to-guides.pages.dev; guide@tromsooutdoor.no)";

function v2ClassifyCellBg(hexRaw) {
  var hex = String(hexRaw || "").trim().toLowerCase();
  if (!hex || hex === "#ffffff" || hex === "#fff") return "open";
  if (hex.indexOf("#") !== 0 || hex.length !== 7) return "open";
  var r = parseInt(hex.slice(1, 3), 16);
  var g = parseInt(hex.slice(3, 5), 16);
  var b = parseInt(hex.slice(5, 7), 16);
  if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return "open";
  if (g >= 150 && g > r + 20 && g > b + 20) return "confirmed";
  if (r >= 190 && g >= 165 && b <= 155) return "pending";
  if ((r > 190 && g < 80 && b < 80) || (r >= 200 && r - g >= 50 && r - b >= 50)) return "canceled";
  return "open";
}

function v2DetectVehicle(text) {
  var t = String(text || "");
  if (!t) return "";
  var regex = /\b(?:carav?elle\s*#?\s*([234](?:\s*(?:\/|\bor\b)\s*#?(?:carav?elle\s*#?|c)?[234])+)|c([234](?:\s*(?:\/|\bor\b)\s*c?[234])+)|carav?elle\s*#?\s*([234])|c([234])|(carav?elle)|(minibus)|(maxi[\s-]?taxis?)|(taxis?)|(shuttle)|(sprinter)|(bus))(?:\s+\b(up|down)\b(?:\s*(?:&|\/|\+|and)\s*\b(up|down)\b)?)?\b/gi;
  var order = [];
  var dirByBase = {};
  var hasNumberedCaravelle = false;
  var m;

  while ((m = regex.exec(t)) !== null) {
    var base = "";
    if (m[1] || m[2]) {
      var rawNums = String(m[1] || m[2] || "").match(/[234]/g) || [];
      var uniqueNums = [];
      for (var ni = 0; ni < rawNums.length; ni++) {
        if (uniqueNums.indexOf(rawNums[ni]) === -1) uniqueNums.push(rawNums[ni]);
      }
      base = uniqueNums.length > 1
        ? ("Caravelle " + uniqueNums.join("/"))
        : (uniqueNums.length === 1 ? ("Caravelle #" + uniqueNums[0]) : "Caravelle");
      hasNumberedCaravelle = true;
    } else if (m[3] || m[4]) {
      base = "Caravelle #" + (m[3] || m[4]);
      hasNumberedCaravelle = true;
    } else if (m[5]) {
      base = "Caravelle";
    } else if (m[6]) {
      base = "Minibus";
    } else if (m[7]) {
      base = "Maxi Taxi";
    } else if (m[8]) {
      base = "Taxi";
    } else if (m[9]) {
      base = "Shuttle";
    } else if (m[10]) {
      base = "Sprinter";
    } else if (m[11]) {
      base = "Bus";
    }
    if (!base) continue;

    if (!dirByBase[base]) {
      dirByBase[base] = {};
      order.push(base);
    }
    var d1 = String(m[12] || "").toLowerCase();
    var d2 = String(m[13] || "").toLowerCase();
    if (d1 === "up" || d1 === "down") dirByBase[base][d1] = true;
    if (d2 === "up" || d2 === "down") dirByBase[base][d2] = true;
  }

  var filtered = (hasNumberedCaravelle && dirByBase["Caravelle"])
    ? order.filter(function(v) { return v !== "Caravelle"; })
    : order;

  return filtered.map(function(base) {
    var dirs = Object.keys(dirByBase[base] || {});
    return dirs.length === 1 ? (base + " (" + dirs[0] + ")") : base;
  }).join(" + ");
}

function v2FetchAnchoredCommentsByRowCol(tabName) {
  var map = {};
  try {
    var result = Sheets.Spreadsheets.get(SPREADSHEET_ID, {
      commentsViewMode: "COMMENTS_VIEW_MODE_INCLUDED",
      fields:
        "comments(anchorId,status,headPost(content,author(displayName)),replies(content,author(displayName)))," +
        "sheets(properties(title),commentAnchors(anchorId,range(startRowIndex,startColumnIndex)))"
    });
    var anchorMap = {};
    (result.sheets || []).forEach(function(s) {
      var sName = s.properties && s.properties.title ? s.properties.title : "";
      if (tabName && sName !== tabName) return;
      (s.commentAnchors || []).forEach(function(a) {
        if (a && a.anchorId && a.range) {
          anchorMap[a.anchorId] = {
            rowIdx: a.range.startRowIndex || 0,
            colIdx: a.range.startColumnIndex || 0
          };
        }
      });
    });

    (result.comments || []).forEach(function(c) {
      if (!c || c.status === "RESOLVED") return;
      var loc = anchorMap[c.anchorId];
      if (!loc) return;
      var key = loc.rowIdx + ":" + loc.colIdx;
      if (!map[key]) map[key] = [];
      var headText = c.headPost && c.headPost.content ? String(c.headPost.content).trim() : "";
      if (headText) map[key].push(headText);
      (c.replies || []).forEach(function(r) {
        var rText = r && r.content ? String(r.content).trim() : "";
        if (rText) map[key].push(rText);
      });
    });
  } catch (err) {}
  return map;
}

function v2BuildStaffInitialsMap(values) {
  var headerRow = (values && values[1]) || [];
  var maxCol = Math.min(105, headerRow.length - 1);
  var ignored = {
    rc: true, off: true, of: true, ok: true, no: true, yes: true, wfa: true,
    e: true, d: true, cl: true, up: true, wr: true, hr: true, am: true, pm: true,
    sato: true, tbd: true, day: true, min: true, max: true, key: true,
    hrs: true, new: true, old: true, all: true
  };
  var knownByFirstName = {
    magne: "ma",
    marta: "mt",
    mohamed: "mm",
    mohammed: "mm"
  };
  var map = {};
  var firstNamesLower = {};
  var fallbacks = {};

  for (var c = 68; c <= maxCol; c++) {
    var rawH = pushNormalizeHeader(headerRow[c]);
    if (!rawH) continue;
    var displayName = rawH
      .replace(/\([^)]*\)/g, " ")
      .replace(/\b\d+\s*%/g, " ")
      .replace(/\b(?:rc|guiding|driver|drivers|guide|guides)\b/gi, " ")
      .replace(/[,/]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!displayName) continue;

    var firstWord = displayName.split(/[\s-]+/)[0] || "";
    var firstLower = firstWord.toLowerCase();
    if (firstLower.length >= 3) firstNamesLower[firstLower] = firstWord;

    var code = null;
    var pm = /\(([A-Za-zÆØÅæøå]{2,3})\)/.exec(rawH);
    if (pm && pm[1] && !ignored[pm[1].toLowerCase()]) {
      code = pm[1].toLowerCase();
    }
    if (!code && knownByFirstName[firstLower]) {
      code = knownByFirstName[firstLower];
    }
    if (!code && values) {
      var counts = {};
      for (var r = 2; r < values.length; r++) {
        var cell = String((values[r] && values[r][c]) || "").trim();
        if (!/^[A-Za-zÆØÅæøå]{2}$/.test(cell)) continue;
        var low = cell.toLowerCase();
        if (ignored[low]) continue;
        counts[low] = (counts[low] || 0) + 1;
      }
      var bestCode = null;
      var bestCount = 0;
      var ck = Object.keys(counts);
      for (var ci = 0; ci < ck.length; ci++) {
        if (counts[ck[ci]] > bestCount) {
          bestCode = ck[ci];
          bestCount = counts[ck[ci]];
        }
      }
      if (bestCode) code = bestCode;
    }

    if (code) {
      if (!map[code]) map[code] = firstWord || displayName;
    } else if (firstLower.length >= 2) {
      var k2 = firstLower.slice(0, 2);
      if (!fallbacks[k2]) fallbacks[k2] = [];
      if (fallbacks[k2].indexOf(firstWord) === -1) fallbacks[k2].push(firstWord);
    }
  }

  var fk = Object.keys(fallbacks);
  for (var fi = 0; fi < fk.length; fi++) {
    if (!map[fk[fi]] && fallbacks[fk[fi]].length === 1) {
      map[fk[fi]] = fallbacks[fk[fi]][0];
    }
  }
  if (!map.ma) map.ma = "Magne";
  if (!map.mt) map.mt = "Marta";
  if (!map.mm) map.mm = "Mohammed";

  return { map: map, firstNamesLower: firstNamesLower };
}

function v2ExtractCoGuidesForCell(guideText, myInitials, staffInfo, dayRoleContext) {
  if (!guideText) return [];
  var myLower = String(myInitials || "").trim().toLowerCase();
  var staffMap = (staffInfo && staffInfo.map) || {};
  var firstNamesLower = (staffInfo && staffInfo.firstNamesLower) || {};
  var guidesOnDuty = (dayRoleContext && dayRoleContext.guidesOnDuty) || {};

  var nonGuide = {
    c2: true, c3: true, c4: true, caravelle: true, caravelles: true, carvelle: true, carvelles: true,
    minibus: true, taxi: true, taxis: true, maxitaxi: true, maxi: true, bus: true, van: true, car: true, cars: true,
    drive: true, drives: true, driver: true, drivers: true, driving: true, guide: true, guides: true,
    up: true, down: true, pax: true, kai: true, prostneset: true, breivika: true, radisson: true, shop: true,
    hg: true, hurtigruten: true, havila: true, ski: true, skis: true, xc: true, bc: true, snowshoe: true, snowshoes: true,
    fatbike: true, bike: true, bikes: true, hill: true, hike: true, coffee: true, trip: true, tour: true, charter: true,
    gear: true, equipment: true, bag: true, bags: true, sled: true, guest: true, guests: true,
    rc: true, cl: true, wfa: true, ok: true,
    open: true, closed: true, yes: true, tbd: true, new: true, extra: true, group: true, private: true, vip: true,
    hrs: true, hr: true, min: true, max: true, day: true, etc: true,
    key: true, keys: true, box: true, map: true, kit: true, aid: true, tel: true, sms: true, pin: true, gps: true,
    ice: true, wet: true, dry: true, hot: true, tea: true, cup: true, tag: true, hat: true, fee: true, pay: true,
    and: true, for: true, the: true, but: true, not: true, per: true, via: true, from: true, with: true, or: true, of: true, if: true,
    her: true, him: true, his: true, she: true, you: true, our: true, its: true, them: true, they: true,
    all: true, any: true, out: true, off: true, now: true, too: true, yet: true, far: true, few: true, own: true, way: true, end: true,
    are: true, was: true, has: true, had: true, did: true, can: true, get: true, got: true, let: true, put: true, set: true, run: true, see: true, use: true, try: true,
    add: true, big: true, low: true, top: true, back: true, both: true, then: true, also: true, only: true, just: true, take: true
  };
  var lowerStop = {
    to: true, he: true, in: true, no: true, at: true, on: true, as: true, is: true, by: true, an: true,
    am: true, pm: true, so: true, do: true, go: true, up: true, my: true, we: true, me: true, be: true, if: true,
    it: true, us: true, ok: true
  };

  var cleaned = String(guideText || "")
    .replace(/\b\d{1,2}[:.]\d{2}\s*[-–]\s*\d{1,2}(?:[:.]\d{2})?\b/g, " ")
    .replace(/\b\d{1,2}:\d{2}\b/g, " ")
    .replace(/\bcarav?elle\s*#?\s*[234]\b/gi, " ")
    .replace(/\bkai\s*(?:8|21)\b/gi, " ")
    .replace(/\b\d+\s*pax\b/gi, " ");

  var hasKnownStaffList = Object.keys(staffMap).length > 0 || Object.keys(guidesOnDuty).length > 0;
  var tokens = cleaned.split(/[^A-Za-zÆØÅæøå]+/).filter(function(t) { return t.length > 0; });
  var myNameLower = staffMap[myLower] ? String(staffMap[myLower]).toLowerCase() : "";
  var results = [];
  var seen = {};

  for (var i = 0; i < tokens.length; i++) {
    var tok = tokens[i];
    var low = tok.toLowerCase();
    if (nonGuide[low]) continue;
    var isAllLower = tok === low;
    if (lowerStop[low] && isAllLower) continue;

    var isKnownInitials = Boolean(staffMap[low] || guidesOnDuty[low]);
    var isStaffName = Boolean(firstNamesLower[low]);
    var isFallbackTwo = tok.length === 2 && !hasKnownStaffList;
    if (!isKnownInitials && !isStaffName && !isFallbackTwo) continue;

    if (low === myLower || (myNameLower && low === myNameLower)) continue;
    if (seen[low]) continue;
    seen[low] = true;

    if (staffMap[low]) {
      var niceName = staffMap[low];
      if (myNameLower && niceName.toLowerCase() === myNameLower) continue;
      results.push(niceName + " (" + tok + ")");
    } else if (firstNamesLower[low]) {
      results.push(firstNamesLower[low]);
    } else {
      results.push(tok);
    }
  }
  return results;
}

function v2ExtractRichGuideDayState(values, notes, backgrounds, fontLines, commentsByRowCol, rowIdx, headerRow, subscriber) {
  var initials = String((subscriber && subscriber.initials) || "").trim();
  var row = values[rowIdx] || [];
  var noteRow = (notes && notes[rowIdx]) || [];
  var bgRow = (backgrounds && backgrounds[rowIdx]) || [];
  var fontLineRow = (fontLines && fontLines[rowIdx]) || [];
  var dayRoleContext = pushBuildDayRoleContext(headerRow, row, fontLineRow);
  var staffInfo = v2BuildStaffInitialsMap(values);

  var tours = [];
  for (var c = 22; c < Math.min(66, headerRow.length); c++) {
    var headerTitle = pushNormalizeHeader(headerRow[c]);
    if (!pushIsTourColumn(c, headerTitle)) continue;

    var cellText = String(row[c] || "").trim();
    if (!cellText) continue;

    var lowerCell = cellText.toLowerCase();
    var fl = String(fontLineRow[c] || "").toLowerCase();
    var isStrikethrough = fl.indexOf("line-through") !== -1;
    var bgStatus = v2ClassifyCellBg(bgRow[c]);
    var isCanceledText =
      lowerCell.indexOf("closed") !== -1 ||
      lowerCell.indexOf("canceled") !== -1 ||
      lowerCell.indexOf("cancelled") !== -1;

    var split = pushSplitDriverClause(cellText, dayRoleContext);
    var isGuideMatch = pushCellContainsInitials(split.guideText, initials);
    var isDriverMatch =
      split.driverText.length > 0 && pushCellContainsInitials(split.driverText, initials);
    if (!isGuideMatch && !isDriverMatch) continue;

    var isDriverOnly = !isGuideMatch && isDriverMatch;
    var coGuides = isDriverOnly
      ? []
      : v2ExtractCoGuidesForCell(split.guideText, initials, staffInfo, dayRoleContext);
    var driverDir = isDriverOnly
      ? (split.driverDirections && split.driverDirections[initials.toLowerCase()]) || "both"
      : "";
    var h1 = pushNormalizeHeader(headerRow[c + 1]).toLowerCase();
    var h2 = pushNormalizeHeader(headerRow[c + 2]).toLowerCase();
    var h3 = pushNormalizeHeader(headerRow[c + 3]).toLowerCase();
    var isShipBlock = h1 === "forecast" && h2 === "on board" && h3 === "shop";

    var guestCount = 0;
    var shipName = null;
    if (isShipBlock) {
      var forecastPax = pushParseIntOrZero(row[c + 1]);
      var onBoardVal = pushParseOptionalInt(row[c + 2]);
      var shopPax = pushParseIntOrZero(row[c + 3]);
      guestCount = (onBoardVal !== null ? onBoardVal : forecastPax) + shopPax;
      var maxShipCol = Math.max(c + 8, PUSH_SHIP_COL_BB);
      for (var s = c + 4; s <= Math.min(maxShipCol, headerRow.length - 1); s++) {
        if (pushNormalizeHeader(headerRow[s]).toLowerCase() === "ship" || s === PUSH_SHIP_COL_BB) {
          var rawShip = String(row[s] || "").trim();
          if (rawShip) {
            shipName = pushDetectShip(rawShip) || rawShip;
            break;
          }
        }
      }
    } else {
      guestCount = pushParseIntOrZero(row[c + 1]);
      if (guestCount === 0) {
        var inlinePax = /(\d+)\s*pax\b/i.exec(cellText);
        if (inlinePax && inlinePax[1]) guestCount = pushParseIntOrZero(inlinePax[1]);
      }
    }

    var noteCols = isShipBlock ? [c, c + 1, c + 2, c + 3] : [c, c + 1];
    var notePieces = [];
    var cellComments = [];
    for (var nc = 0; nc < noteCols.length; nc++) {
      var colIdx = noteCols[nc];
      var nt = String(noteRow[colIdx] || "").trim();
      if (nt && notePieces.indexOf(nt) === -1) notePieces.push(nt);
      var colComs = commentsByRowCol[rowIdx + ":" + colIdx] || [];
      for (var cc = 0; cc < colComs.length; cc++) {
        if (colComs[cc] && cellComments.indexOf(colComs[cc]) === -1) {
          cellComments.push(colComs[cc]);
        }
      }
    }
    var cellNote = notePieces.join(" • ");
    var combinedText = [cellText, cellNote, cellComments.join(" ")].filter(Boolean).join("\n");
    if (!shipName) shipName = pushDetectShip(combinedText);

    var parsedTime =
      pushParseStartTime(cellText) ||
      (cellNote ? pushParseStartTime(cellNote) : null) ||
      pushParseStartTime(headerTitle);
    var startMinutes = parsedTime ? parsedTime.startMinutes : 9999;
    var displayName = pushBuildDisplayName(headerTitle, combinedText, shipName);
    var category = pushInferCategory(headerTitle, combinedText);
    var vehicle = v2DetectVehicle(combinedText);
    var isCanceled = isStrikethrough || isCanceledText || bgStatus === "canceled";

    tours.push({
      colIndex: c,
      headerTitle: headerTitle,
      tourName: displayName,
      category: category,
      startMinutes: startMinutes,
      startLabel: parsedTime ? parsedTime.startLabel : "",
      guestCount: guestCount,
      vehicle: vehicle,
      coGuides: coGuides,
      statusColor: isCanceled ? "canceled" : bgStatus,
      isCanceled: isCanceled,
      isDriverOnly: isDriverOnly,
      driverDir: driverDir,
      cellNote: cellNote,
      comments: cellComments
    });
  }

  tours.sort(function(a, b) { return a.startMinutes - b.startMinutes; });
  var activeTours = tours.filter(function(t) { return !t.isCanceled; });

  var rentalCol = PUSH_RENTAL_COL;
  for (var rc = 0; rc <= Math.min(10, headerRow.length - 1); rc++) {
    var rh = pushNormalizeHeader(headerRow[rc]).toLowerCase();
    if (rh.indexOf("rental center") !== -1 || rh.indexOf("rental centre") !== -1) {
      rentalCol = rc;
      break;
    }
  }
  var guidesCol = PUSH_GUIDES_DUTY_COL;
  for (var gc = 20; gc < Math.min(PUSH_STAFF_START, headerRow.length); gc++) {
    if (pushNormalizeHeader(headerRow[gc]).toLowerCase().indexOf("guides on duty") !== -1) {
      guidesCol = gc;
      break;
    }
  }

  var inRental = pushCellContainsInitials(String(row[rentalCol] || ""), initials);
  var inGuides = pushCellContainsInitials(String(row[guidesCol] || ""), initials);

  var duty = "day_off";
  if (activeTours.length > 0) {
    duty = "tour";
  } else if (inRental || inGuides) {
    duty = "base";
  } else {
    var staffCol = pushFindStaffCol(headerRow, subscriber, values);
    if (staffCol !== -1) {
      var staffText = String(row[staffCol] || "").trim().toLowerCase();
      if (pushIsOnDutyText(staffText)) {
        duty = "base";
      }
    }
  }

  var guideNotesColL = String(row[11] || "").trim();
  var guideNotesComment = (commentsByRowCol[rowIdx + ":11"] || []).join(" ");
  if (guideNotesComment) {
    guideNotesColL = guideNotesColL ? guideNotesColL + " | " + guideNotesComment : guideNotesComment;
  }

  return {
    duty: duty,
    inRental: inRental,
    tours: activeTours,
    allToursIncludingCanceled: tours,
    guideNotesColL: guideNotesColL
  };
}

function v2HumanizeMetSymbol(sym) {
  var s = String(sym || "").toLowerCase().replace(/_(?:day|night|polartwilight)$/, "");
  if (!s) return "";
  if (s.indexOf("heavysnow") !== -1) return "heavy snow";
  if (s.indexOf("lightsnowshowers") !== -1) return "light snow showers";
  if (s.indexOf("snowshowers") !== -1) return "snow showers";
  if (s.indexOf("lightsnow") !== -1) return "light snow";
  if (s.indexOf("snow") !== -1) return "snow";
  if (s.indexOf("sleet") !== -1) return "sleet";
  if (s.indexOf("heavyrain") !== -1) return "heavy rain";
  if (s.indexOf("lightrainshowers") !== -1) return "light rain showers";
  if (s.indexOf("rainshowers") !== -1) return "rain showers";
  if (s.indexOf("lightrain") !== -1) return "light rain";
  if (s.indexOf("rain") !== -1) return "rain";
  if (s.indexOf("fog") !== -1) return "fog";
  if (s === "clearsky") return "clear skies";
  if (s === "fair") return "mostly clear";
  if (s === "partlycloudy") return "partly cloudy";
  if (s === "cloudy") return "overcast";
  return "";
}

function v2SummarizeMetSeriesForDate(series, dateIso) {
  if (!Array.isArray(series) || series.length === 0) return null;

  function summarizeItems(items) {
    var minT = null;
    var maxT = null;
    var morningTemps = [];
    var afternoonTemps = [];
    var maxWind = 0;
    var maxGust = 0;
    var totalPrecip = 0;
    var cloudSum = 0;
    var cloudCount = 0;
    var skyCounts = {};
    var precipSky = "";
    var count = 0;

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var inst = item && item.data && item.data.instant && item.data.instant.details;
      if (!inst) continue;
      var hr = item.time ? parseInt(Utilities.formatDate(new Date(item.time), "Europe/Oslo", "H"), 10) : 12;
      if (typeof inst.air_temperature === "number") {
        if (minT === null || inst.air_temperature < minT) minT = inst.air_temperature;
        if (maxT === null || inst.air_temperature > maxT) maxT = inst.air_temperature;
        if (hr >= 8 && hr <= 12) morningTemps.push(inst.air_temperature);
        if (hr >= 13 && hr <= 17) afternoonTemps.push(inst.air_temperature);
      }
      if (typeof inst.wind_speed === "number" && inst.wind_speed > maxWind) {
        maxWind = inst.wind_speed;
      }
      if (typeof inst.wind_speed_of_gust === "number" && inst.wind_speed_of_gust > maxGust) {
        maxGust = inst.wind_speed_of_gust;
      }
      if (typeof inst.cloud_area_fraction === "number") {
        cloudSum += inst.cloud_area_fraction;
        cloudCount++;
      }
      var next1 = item.data.next_1_hours && item.data.next_1_hours.details;
      if (next1 && typeof next1.precipitation_amount === "number") {
        totalPrecip += next1.precipitation_amount;
      }
      var sym =
        (item.data.next_1_hours && item.data.next_1_hours.summary && item.data.next_1_hours.summary.symbol_code) ||
        (item.data.next_6_hours && item.data.next_6_hours.summary && item.data.next_6_hours.summary.symbol_code) ||
        "";
      var skyLabel = v2HumanizeMetSymbol(sym);
      if (skyLabel) {
        skyCounts[skyLabel] = (skyCounts[skyLabel] || 0) + 1;
        if (
          !precipSky &&
          (skyLabel.indexOf("snow") !== -1 || skyLabel.indexOf("sleet") !== -1 || skyLabel.indexOf("rain") !== -1 || skyLabel === "fog")
        ) {
          precipSky = skyLabel;
        }
      }
      count++;
    }

    if (count === 0 || minT === null) return null;

    var dominantSky = precipSky;
    if (!dominantSky) {
      var bestSkyCount = 0;
      Object.keys(skyCounts).forEach(function(k) {
        if (skyCounts[k] > bestSkyCount) {
          bestSkyCount = skyCounts[k];
          dominantSky = k;
        }
      });
    }

    function avgArr(arr) {
      if (!arr.length) return null;
      var s = 0;
      for (var k = 0; k < arr.length; k++) s += arr[k];
      return Math.round((s / arr.length) * 10) / 10;
    }

    return {
      minTempC: Math.round(minT * 10) / 10,
      maxTempC: Math.round(maxT * 10) / 10,
      morningTempC: avgArr(morningTemps),
      afternoonTempC: avgArr(afternoonTemps),
      maxWindMs: Math.round(maxWind * 10) / 10,
      maxGustMs: Math.round(Math.max(maxGust, maxWind) * 10) / 10,
      totalPrecipMm: Math.round(totalPrecip * 10) / 10,
      sky: dominantSky || "mixed skies",
      avgCloudPct: cloudCount > 0 ? Math.round(cloudSum / cloudCount) : null
    };
  }

  var daytimeItems = [];
  var sameDateItems = [];
  for (var i = 0; i < series.length; i++) {
    var item = series[i];
    if (!item || !item.time) continue;
    var d = new Date(item.time);
    var itemDate = Utilities.formatDate(d, "Europe/Oslo", "yyyy-MM-dd");
    if (itemDate !== dateIso) continue;
    sameDateItems.push(item);
    var hr = parseInt(Utilities.formatDate(d, "Europe/Oslo", "H"), 10);
    if (hr >= 8 && hr <= 17) {
      daytimeItems.push(item);
    }
  }

  if (daytimeItems.length > 0) return summarizeItems(daytimeItems);
  if (sameDateItems.length > 0) return summarizeItems(sameDateItems);
  return summarizeItems(series.slice(0, 3));
}

function v2BlendWeatherSummaries(a, b) {
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  function avgNum(x, y) {
    if (typeof x === "number" && typeof y === "number") return Math.round(((x + y) / 2) * 10) / 10;
    return typeof x === "number" ? x : (typeof y === "number" ? y : null);
  }
  return {
    minTempC: avgNum(a.minTempC, b.minTempC),
    maxTempC: avgNum(a.maxTempC, b.maxTempC),
    morningTempC: avgNum(a.morningTempC, b.morningTempC),
    afternoonTempC: avgNum(a.afternoonTempC, b.afternoonTempC),
    maxWindMs: avgNum(a.maxWindMs, b.maxWindMs),
    maxGustMs: avgNum(a.maxGustMs, b.maxGustMs),
    totalPrecipMm: avgNum(a.totalPrecipMm, b.totalPrecipMm),
    sky: a.sky || b.sky || "mixed skies",
    avgCloudPct: avgNum(a.avgCloudPct, b.avgCloudPct)
  };
}

function v2IsMountainTour(t) {
  var cat = String((t && t.category) || "").toLowerCase();
  return cat === "hill hike" || cat === "hill_hike";
}

function v2IsCoffeeTour(t) {
  var cat = String((t && t.category) || "").toLowerCase();
  return cat === "coffee trip" || cat === "coffee_snowshoe";
}

function v2IsStorelvaTour(t) {
  var cat = String((t && t.category) || "").toLowerCase();
  return (
    cat === "ski trip" ||
    cat === "ski" ||
    cat === "snowshoe trip" ||
    cat === "easy_snowshoe"
  );
}

function v2CrossesKvaloyaBridge(guideState) {
  var tours = (guideState && guideState.tours) || [];
  for (var i = 0; i < tours.length; i++) {
    if (v2IsMountainTour(tours[i]) || v2IsCoffeeTour(tours[i]) || v2IsStorelvaTour(tours[i])) {
      return true;
    }
  }
  return false;
}

function v2SelectBriefingWeather(guideState, env) {
  var tours = (guideState && guideState.tours) || [];
  var mountainTour = null;
  var coffeeTour = null;
  var storelvaTour = null;
  for (var i = 0; i < tours.length; i++) {
    if (!mountainTour && v2IsMountainTour(tours[i])) mountainTour = tours[i];
    if (!coffeeTour && v2IsCoffeeTour(tours[i])) coffeeTour = tours[i];
    if (!storelvaTour && v2IsStorelvaTour(tours[i])) storelvaTour = tours[i];
  }

  if (mountainTour) {
    var blob = (
      String(mountainTour.tourName || "") + " " +
      String(mountainTour.cellNote || "") + " " +
      (mountainTour.comments || []).join(" ")
    ).toLowerCase();

    if (blob.indexOf("rundfjell") !== -1 && env.rundfjellet) {
      return {
        isMountain: true,
        weatherArea: "Rundfjellet summit (472m)",
        wx: env.rundfjellet,
        summitBreakdown: null
      };
    }
    if (blob.indexOf("tverrfjell") !== -1 && env.tverrfjellet) {
      return {
        isMountain: true,
        weatherArea: "Tverrfjellet summit (524m)",
        wx: env.tverrfjellet,
        summitBreakdown: null
      };
    }
    var summitWx = env.kvaloya || env.tverrfjellet || env.rundfjellet || env.tromso;
    var breakdown = (env.tverrfjellet && env.rundfjellet)
      ? {
          tverrfjellet524m: {
            tempRangeC: Math.round(env.tverrfjellet.minTempC) + " to " + Math.round(env.tverrfjellet.maxTempC),
            maxWindMs: env.tverrfjellet.maxWindMs,
            maxGustMs: env.tverrfjellet.maxGustMs,
            sky: env.tverrfjellet.sky
          },
          rundfjellet472m: {
            tempRangeC: Math.round(env.rundfjellet.minTempC) + " to " + Math.round(env.rundfjellet.maxTempC),
            maxWindMs: env.rundfjellet.maxWindMs,
            maxGustMs: env.rundfjellet.maxGustMs,
            sky: env.rundfjellet.sky
          }
        }
      : null;
    return {
      isMountain: true,
      weatherArea: "Kvaløya summits (Tverrfjellet 524m / Rundfjellet 472m)",
      wx: summitWx,
      summitBreakdown: breakdown
    };
  }

  if (coffeeTour && env.malangen) {
    return {
      isMountain: false,
      weatherArea: "Malangen (Coffee Trip)",
      wx: env.malangen,
      summitBreakdown: null
    };
  }

  if (storelvaTour && env.storelva) {
    return {
      isMountain: false,
      weatherArea: "Storelva Ski Stadium (Kvaløya)",
      wx: env.storelva,
      summitBreakdown: null
    };
  }

  return {
    isMountain: false,
    weatherArea: "Tromsøya",
    wx: env.tromso || env.kvaloya,
    summitBreakdown: null
  };
}

function v2FetchBriefingEnvironment(dateIso) {
  var cacheKey = "briefing_env_v5_" + dateIso;
  var cache = CacheService.getScriptCache();
  try {
    var cached = cache.get(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch (e) {}

  var reqs = [
    {
      // Charlottenlund / Tromsøya trailhead (100m)
      url: "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=69.6640&lon=18.9400&altitude=100",
      method: "get",
      headers: { "User-Agent": MET_BRIEFING_UA },
      muteHttpExceptions: true
    },
    {
      // Tverrfjellet summit (524m)
      url: "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=69.6501&lon=18.4292&altitude=524",
      method: "get",
      headers: { "User-Agent": MET_BRIEFING_UA },
      muteHttpExceptions: true
    },
    {
      // Rundfjellet summit (472m)
      url: "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=69.6486&lon=18.6789&altitude=472",
      method: "get",
      headers: { "User-Agent": MET_BRIEFING_UA },
      muteHttpExceptions: true
    },
    {
      // Malangen / Coffee Trip (35m)
      url: "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=69.5261&lon=18.8527&altitude=35",
      method: "get",
      headers: { "User-Agent": MET_BRIEFING_UA },
      muteHttpExceptions: true
    },
    {
      // Sandnessundbrua bridge (41m)
      url: "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=69.6910&lon=18.9025&altitude=41",
      method: "get",
      headers: { "User-Agent": MET_BRIEFING_UA },
      muteHttpExceptions: true
    },
    {
      url:
        "https://api01.nve.no/hydrology/forecast/avalanche/v6.3.0/api/AvalancheWarningByRegion/Simple/3011/2/" +
        dateIso +
        "/" +
        dateIso,
      method: "get",
      muteHttpExceptions: true
    },
    {
      // Storelva Ski Stadium, Kvaløysletta (20m) — temporary ski & easy snowshoe location
      url: "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=69.6857&lon=18.7884&altitude=20",
      method: "get",
      headers: { "User-Agent": MET_BRIEFING_UA },
      muteHttpExceptions: true
    }
  ];

  var tromso = null;
  var tverrfjellet = null;
  var rundfjellet = null;
  var malangen = null;
  var bridge = null;
  var storelva = null;
  var avalancheLevel = null;

  try {
    var responses = UrlFetchApp.fetchAll(reqs);
    function parseMet(res) {
      if (!res || res.getResponseCode() !== 200) return null;
      try {
        var j = JSON.parse(res.getContentText("UTF-8"));
        return v2SummarizeMetSeriesForDate(j && j.properties && j.properties.timeseries, dateIso);
      } catch (e) {
        return null;
      }
    }
    tromso = parseMet(responses[0]);
    tverrfjellet = parseMet(responses[1]);
    rundfjellet = parseMet(responses[2]);
    malangen = parseMet(responses[3]);
    bridge = parseMet(responses[4]);
    storelva = parseMet(responses[6]);

    if (responses[5] && responses[5].getResponseCode() === 200) {
      try {
        var arr = JSON.parse(responses[5].getContentText("UTF-8"));
        if (Array.isArray(arr) && arr.length > 0 && arr[0] && arr[0].DangerLevel) {
          var lvl = parseInt(arr[0].DangerLevel, 10);
          if (isFinite(lvl) && lvl > 0) avalancheLevel = lvl;
        }
      } catch (avErr) {}
    }
  } catch (fetchAllErr) {}

  var kvaloya = v2BlendWeatherSummaries(tverrfjellet, rundfjellet);

  var env = {
    tromso: tromso,
    storelva: storelva,
    tverrfjellet: tverrfjellet,
    rundfjellet: rundfjellet,
    malangen: malangen,
    kvaloya: kvaloya,
    bridgePeakGustMs: bridge ? bridge.maxGustMs : null,
    avalancheDangerLevel: avalancheLevel
  };

  try {
    cache.put(cacheKey, JSON.stringify(env), 1800); // 30 minutes
  } catch (e) {}
  return env;
}

function v2BuildBriefingHighlights(guideState, env) {
  var tags = [];
  var selected = v2SelectBriefingWeather(guideState, env);
  var crossesBridge = v2CrossesKvaloyaBridge(guideState);
  var wx = selected.wx;
  var hasOutdoorGuidedTour = guideState.tours.some(function(t) { return !t.isDriverOnly; });

  if (wx && hasOutdoorGuidedTour) {
    var effWind = Math.max(wx.maxWindMs || 0, (wx.maxGustMs || 0) * 0.75);
    if (wx.minTempC <= -8 || (wx.minTempC <= -3 && effWind >= 8)) {
      tags.push("Goggles & Extra Gloves");
    } else if (wx.minTempC <= -2 && effWind >= 6) {
      tags.push("Windproof + Spare Gloves");
    }
    if (wx.totalPrecipMm >= 1.5 && wx.maxTempC >= 0) {
      tags.push("Waterproof Shell");
    } else if (wx.totalPrecipMm >= 2 && wx.maxTempC < 0 && tags.indexOf("Goggles & Extra Gloves") === -1) {
      tags.push("Snowfall · Goggles");
    }
  }
  if (crossesBridge && env.bridgePeakGustMs && env.bridgePeakGustMs >= 18) {
    tags.push("Bridge Gusts " + Math.round(env.bridgePeakGustMs) + " m/s");
  }
  if (env.avalancheDangerLevel && env.avalancheDangerLevel >= 3) {
    tags.push("Avalanche Lvl " + env.avalancheDangerLevel);
  }
  var hasCellNote = guideState.tours.some(function(t) {
    return (t.cellNote && t.cellNote.length > 0) || (t.comments && t.comments.length > 0);
  });
  var firstCoGuides = [];
  for (var cgIdx = 0; cgIdx < guideState.tours.length; cgIdx++) {
    var tourCg = guideState.tours[cgIdx];
    if (!tourCg.isDriverOnly && tourCg.coGuides && tourCg.coGuides.length > 0) {
      firstCoGuides = tourCg.coGuides;
      break;
    }
  }
  if (firstCoGuides.length > 0) {
    tags.push("With " + firstCoGuides.join(" + "));
  }
  if (hasCellNote) tags.push("Trip Cell Note");
  return tags.slice(0, 4);
}

function v2FormatDriverAction(driverDir) {
  if (driverDir === "up") return "driving up";
  if (driverDir === "down") return "driving down";
  return "driving";
}

function v2ComposeSmartRulesMorningBriefing(guideState, env, dateIso, subscriber) {
  var sentences = [];
  var selected = v2SelectBriefingWeather(guideState, env);
  var crossesBridge = v2CrossesKvaloyaBridge(guideState);
  var wx = selected.wx;

  var guidedTours = guideState.tours.filter(function(t) { return !t.isDriverOnly; });
  var driverTours = guideState.tours.filter(function(t) { return t.isDriverOnly; });
  var hasOutdoorGuidedTour = guidedTours.length > 0;

  if (guidedTours.length > 0 || driverTours.length > 0) {
    var parts = [];
    if (guidedTours.length > 0) {
      var gList = guidedTours.map(function(t) {
        var s = t.tourName + (t.startLabel ? " at " + t.startLabel : "");
        if (t.coGuides && t.coGuides.length > 0) s += " with " + t.coGuides.join(" & ");
        if (t.guestCount > 0) s += " (" + t.guestCount + " pax)";
        if (t.vehicle) s += " [" + t.vehicle + "]";
        return s;
      }).join(" and ");
      parts.push("You're guiding " + gList);
    }
    if (driverTours.length > 0) {
      var dList = driverTours.map(function(t) {
        var s = v2FormatDriverAction(t.driverDir) + " for " + t.tourName + (t.startLabel ? " at " + t.startLabel : "");
        if (t.guestCount > 0) s += " (" + t.guestCount + " pax)";
        return s;
      }).join(" and ");
      parts.push(guidedTours.length > 0 ? "plus only " + dList : "You're only " + dList);
    }
    sentences.push(parts.join(", ") + ".");
  } else {
    sentences.push("You're on base / Rental Center duty today (no guided trip assigned yet).");
  }

  if (wx) {
    var tempPart =
      Math.round(wx.minTempC) !== Math.round(wx.maxTempC)
        ? Math.round(wx.minTempC) + "° to " + Math.round(wx.maxTempC) + "°C"
        : "around " + Math.round(wx.minTempC) + "°C";
    var skyPart = wx.sky ? wx.sky + ", " : "";
    var effWind = Math.max(wx.maxWindMs || 0, (wx.maxGustMs || 0) * 0.75);
    var windPart =
      effWind >= 11
        ? "strong wind (" + Math.round(wx.maxWindMs) + " m/s, gusts " + Math.round(wx.maxGustMs) + " m/s)"
        : effWind >= 7
          ? "breezy (" + Math.round(wx.maxWindMs) + " m/s)"
          : "light wind";
    var prep = [];
    if (hasOutdoorGuidedTour) {
      if (wx.minTempC <= -10 || (wx.minTempC <= -6 && effWind >= 8)) {
        prep.push("goggles and extra warm layers");
      }
      if (wx.totalPrecipMm >= 1.5 && wx.maxTempC >= 0) {
        prep.push("waterproof shell");
      }
    }
    var prepStr = prep.length > 0 ? " — pack " + prep.join(" and ") : "";
    sentences.push("On " + selected.weatherArea + ": " + skyPart + tempPart + " with " + windPart + prepStr + ".");
  }

  if (crossesBridge && env.bridgePeakGustMs && env.bridgePeakGustMs >= 18) {
    sentences.push("Watch Kvaløya bridge gusts near " + Math.round(env.bridgePeakGustMs) + " m/s.");
  }
  if (env.avalancheDangerLevel && env.avalancheDangerLevel >= 3) {
    sentences.push("Varsom avalanche danger is Level " + env.avalancheDangerLevel + " today.");
  }

  var noteFound = "";
  for (var i = 0; i < guideState.tours.length; i++) {
    var t = guideState.tours[i];
    if (t.comments && t.comments.length > 0) {
      noteFound = t.comments[0];
      break;
    }
    if (t.cellNote) {
      noteFound = t.cellNote;
      break;
    }
  }
  if (noteFound) {
    var trimmedNote = noteFound.replace(/\s+/g, " ").trim();
    if (trimmedNote.length > 100) trimmedNote = trimmedNote.slice(0, 99) + "…";
    sentences.push('Trip note: "' + trimmedNote + '"');
  } else if (guideState.guideNotesColL) {
    var trimmedDaily = guideState.guideNotesColL.replace(/\s+/g, " ").trim();
    if (trimmedDaily.length > 100) trimmedDaily = trimmedDaily.slice(0, 99) + "…";
    sentences.push('Daily note: "' + trimmedDaily + '"');
  }

  var title =
    guideState.tours.length > 0
      ? "Morning Briefing · " + guideState.tours[0].tourName
      : "Morning Briefing";

  return {
    dateIso: dateIso,
    initials: String(subscriber.initials || "").trim().toUpperCase(),
    source: "rules",
    title: title,
    message: sentences.join(" "),
    highlights: v2BuildBriefingHighlights(guideState, env),
    generatedAt: new Date().toISOString()
  };
}

function v2GenerateMorningBriefingWithGemini(guideState, env, dateIso, subscriber) {
  var apiKey = String(PropertiesService.getScriptProperties().getProperty(GEMINI_API_KEY_PROP) || "").trim();
  if (!apiKey) return null;

  var selected = v2SelectBriefingWeather(guideState, env);
  var wx = selected.wx;

  var tripFacts = guideState.tours.map(function(t) {
    var item = {
      tour: t.tourName,
      start: t.startLabel || "scheduled",
      guests: t.guestCount,
      vehicle: t.vehicle || "unspecified",
      role: t.isDriverOnly ? "driver_only" : "guide",
      cellNote: t.cellNote || "",
      cellComments: t.comments || []
    };
    if (!t.isDriverOnly && t.coGuides && t.coGuides.length > 0) {
      item.coGuides = t.coGuides;
    }
    if (t.isDriverOnly) {
      item.drivingTask =
        t.driverDir === "up"
          ? "driving up only (not guiding)"
          : t.driverDir === "down"
            ? "driving down only (not guiding)"
            : "driving only (not guiding)";
    }
    return item;
  });

  var hasOutdoorGuidedTour = guideState.tours.some(function(t) { return !t.isDriverOnly; });
  var contextObj = {
    guideFirstName: String(subscriber.fullName || subscriber.initials || "Guide").split(" ")[0],
    date: dateIso,
    duty: guideState.duty,
    isRentalCenter: !!guideState.inRental,
    hasOutdoorGuidedTour: hasOutdoorGuidedTour,
    tours: tripFacts,
    guideNotesColumnL: guideState.guideNotesColL || "",
    weatherArea: selected.weatherArea,
    weather: wx,
    crossesKvaloyaBridge: v2CrossesKvaloyaBridge(guideState),
    kvaloyaBridgePeakGustMs: env.bridgePeakGustMs,
    avalancheDangerLevel: env.avalancheDangerLevel
  };
  if (selected.summitBreakdown) {
    contextObj.summitBreakdown = selected.summitBreakdown;
  }
  var contextJson = JSON.stringify(contextObj);

  var prompt =
    "You are an upbeat, experienced Tromsø Outdoor lead guide texting a colleague their morning briefing over coffee.\n" +
    "Write a lively, genuinely useful 3–4 sentence message (max 380 characters, plain text, NO markdown, NO bullet points) using ONLY the facts in this JSON:\n" +
    contextJson + "\n\n" +
    "Style & accuracy rules:\n" +
    "- CRITICAL VOICE RULE: ALWAYS address the guide directly in the second person ('you' / 'your', e.g. 'Morning Michal! You are at the Rental Center today...'). NEVER use first-person pronouns ('I', 'me', 'my', 'we', 'our', 'us') anywhere in the message — never speak as the guide or say 'we have' / 'for us'.\n" +
    "- Sound warm, sharp, and human — never robotic or list-like. NEVER mention the date string, NEVER say 'on tour duty', NEVER read raw field names or raw millimeter decimals like '7.5 mm' (say 'steady rain', 'light snow showers', 'sleet', etc.).\n" +
    "- ALWAYS refer to the exact forecast location from weatherArea (e.g. 'Kvaløya summits' / 'Tverrfjellet & Rundfjellet', 'Storelva Ski Stadium' / 'Kvaløya', 'Malangen', or 'Tromsøya'). NEVER say 'Tromsøya' when weatherArea is Kvaløya, Storelva Ski Stadium, or Malangen! If summitBreakdown is present and one summit is noticeably calmer/warmer than the other, you may briefly note that.\n" +
    "- CRITICAL: Clearly separate guided tours (role='guide') from driver-only duties (role='driver_only')! When role='driver_only', explicitly state they are ONLY driving (including direction like 'driving down' or 'driving up' from drivingTask) so it never sounds like they are guiding that trip.\n" +
    "- CO-GUIDES RULE: If a guided tour has coGuides (other guides on the same trip), naturally mention who they are guiding with (e.g. 'with Luisa' or 'alongside Heli') so they immediately know it is a shared departure.\n" +
    "- Keep start times, guest counts, and vehicles exact (e.g. 'Caravelle 3/4'). Skip vehicle if 'unspecified' and skip guest count if 0.\n" +
    "- Give a vivid, useful weather picture: mention sky/clouds or snow/sleet/rain (from weather.sky), morning-to-afternoon temperature trend if it shifts noticeably (using morningTempC & afternoonTempC, rounded to whole °C), wind/gust feel, and what that means for snow/tracks/visibility.\n" +
    "- Clothing & gear rule: If hasOutdoorGuidedTour is false (e.g. Rental Center / base shift indoors or driver-only shift), NEVER tell the guide to wear or pack a jacket, waterproof shell, goggles, or outdoor clothing — just briefly note the weather outside as shop/customer context. If hasOutdoorGuidedTour is true, do NOT give clothing advice in normal winter weather; ONLY mention gear if there is rain/sleet/wet weather (precip > 0.5 mm above 0°C -> waterproof shell) or extra cold (<= -10°C or harsh wind chill -> goggles & extra warm gloves/layers).\n" +
    "- Mention Kvaløya bridge gusts ONLY if >= 18 m/s when crossesKvaloyaBridge is true, and avalanche danger ONLY if >= 3.\n" +
    "- Weave in any useful cellComments, cellNote, or guideNotesColumnL naturally.\n\n" +
    "Good examples:\n" +
    "- 'Morning Michal! Busy ski day ahead: you are guiding the 09:00 trip (8 pax) and 13:30 afternoon (5 pax), plus just driving down for the 14:15 HG ski and snowshoe trips (2 pax each). At Storelva Ski Stadium it starts crisp at -3°C under partly cloudy skies before warming near +2°C with light winds, so expect firmer morning tracks softening up later. Heads up: new guides training AM!'\n" +
    "- 'Morning Heli! You are guiding the 09:30 Hill Hike with 2 guests in Caravelle 3/4. Up on the Kvaløya summits (Tverrfjellet & Rundfjellet) expect sleet/wet snow around 0°C with 5–7 m/s winds — Rundfjellet looks slightly calmer, and definitely pack a waterproof shell today.'\n" +
    "- 'Morning Michal! You are at the Rental Center today with no guided tours on your schedule. Outside on Tromsøya expect overcast skies, steady sleet around 0°C, and light winds up to 7 m/s — messy trail conditions, so expect plenty of weather questions at the counter. Have a smooth shift!'";

  var modelsToTry = GEMINI_MODELS.slice();
  var triedAutoDiscover = false;

  for (var m = 0; m < modelsToTry.length; m++) {
    try {
      var modelName = modelsToTry[m];
      var endpoint =
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        modelName +
        ":generateContent?key=" +
        encodeURIComponent(apiKey);
      var genConfig = {
        temperature: 0.55,
        maxOutputTokens: 1024,
        thinkingConfig: { thinkingBudget: 0 }
      };
      var res = UrlFetchApp.fetch(endpoint, {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: genConfig
        }),
        muteHttpExceptions: true
      });
      var code = res.getResponseCode();
      if (code === 400 && genConfig.thinkingConfig) {
        delete genConfig.thinkingConfig;
        genConfig.maxOutputTokens = 4096;
        res = UrlFetchApp.fetch(endpoint, {
          method: "post",
          contentType: "application/json",
          payload: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: genConfig
          }),
          muteHttpExceptions: true
        });
        code = res.getResponseCode();
      }
      if (code !== 200) {
        Logger.log("Gemini " + modelName + " HTTP " + code + ": " + String(res.getContentText("UTF-8") || "").slice(0, 180));
        if (!triedAutoDiscover && m === modelsToTry.length - 1) {
          triedAutoDiscover = true;
          var discovered = v2DiscoverGeminiFlashModels(apiKey);
          for (var d = 0; d < discovered.length; d++) {
            if (modelsToTry.indexOf(discovered[d]) === -1) {
              modelsToTry.push(discovered[d]);
            }
          }
        }
        continue;
      }
      var parsed = JSON.parse(res.getContentText("UTF-8"));
      var firstCand = parsed && parsed.candidates && parsed.candidates[0];
      if (!firstCand || firstCand.finishReason === "MAX_TOKENS") {
        Logger.log("Gemini " + modelName + " skipped (finishReason=" + (firstCand ? firstCand.finishReason : "none") + ")");
        continue;
      }
      var partsArr = (firstCand.content && firstCand.content.parts) || [];
      var candidate = "";
      for (var p = 0; p < partsArr.length; p++) {
        if (partsArr[p] && !partsArr[p].thought && partsArr[p].text) {
          candidate += partsArr[p].text;
        }
      }
      if (candidate && String(candidate).trim().length >= 25) {
        var cleanMsg = String(candidate)
          .replace(/[*_`#]+/g, "")
          .replace(/\s+/g, " ")
          .trim();
        // Reject accidentally truncated output that doesn't end cleanly
        if (!/[.!?"]$/.test(cleanMsg)) {
          Logger.log("Gemini " + modelName + " truncated output: " + cleanMsg);
          continue;
        }
        // Reject first-person pronoun slips ("I am...", "we have...", "for us...")
        if (/\b(I am|I'm|I’m|I have|I've|I’ve|we have|we're|we’re|we are|for us|with us|on us|our shift|our day|my shift|my day)\b/i.test(cleanMsg)) {
          Logger.log("Gemini " + modelName + " rejected first-person pronoun slip: " + cleanMsg);
          continue;
        }
        return {
          dateIso: dateIso,
          initials: String(subscriber.initials || "").trim().toUpperCase(),
          source: "ai",
          model: modelName,
          title: "Morning Briefing",
          message: cleanMsg,
          highlights: v2BuildBriefingHighlights(guideState, env),
          generatedAt: new Date().toISOString()
        };
      }
    } catch (gemErr) {
      Logger.log("Gemini " + modelsToTry[m] + " error: " + gemErr);
    }
  }
  return null;
}

function v2DiscoverGeminiFlashModels(apiKey) {
  var cacheKey = "gemini_flash_models_v2";
  var cache = CacheService.getScriptCache();
  try {
    var cached = cache.get(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch (e) {}

  var found = [];
  try {
    var res = UrlFetchApp.fetch(
      "https://generativelanguage.googleapis.com/v1beta/models?key=" + encodeURIComponent(apiKey),
      { muteHttpExceptions: true }
    );
    if (res.getResponseCode() === 200) {
      var data = JSON.parse(res.getContentText("UTF-8"));
      var models = (data && data.models) || [];
      for (var i = 0; i < models.length; i++) {
        var mod = models[i];
        var name = String((mod && mod.name) || "").replace(/^models\//, "");
        var methods = (mod && mod.supportedGenerationMethods) || [];
        if (
          name.indexOf("gemini-") === 0 &&
          name.indexOf("flash") !== -1 &&
          name.indexOf("omni") === -1 &&
          name.indexOf("image") === -1 &&
          name.indexOf("tts") === -1 &&
          name.indexOf("audio") === -1 &&
          name.indexOf("live") === -1 &&
          methods.indexOf("generateContent") !== -1
        ) {
          found.push(name);
        }
      }
      found.sort().reverse();
      found = found.slice(0, 5);
      if (found.length > 0) {
        try { cache.put(cacheKey, JSON.stringify(found), 21600); } catch (e) {}
      }
    }
  } catch (err) {}
  return found;
}

function v2GenerateMorningBriefingForGuide(guideState, env, dateIso, subscriber) {
  return (
    v2GenerateMorningBriefingWithGemini(guideState, env, dateIso, subscriber) ||
    v2ComposeSmartRulesMorningBriefing(guideState, env, dateIso, subscriber)
  );
}

function v2SendPushToGuideInitials(targetInitials, title, body, pushType, targetDateIso, extraData) {
  var normTarget = String(targetInitials || "").trim().toUpperCase();
  if (!normTarget) return { expoSent: 0, webSent: 0 };

  var expoSent = 0;
  var webSent = 0;

  var baseData = {
    type: pushType,
    targetDateIso: targetDateIso
  };
  if (extraData && typeof extraData === "object") {
    Object.keys(extraData).forEach(function(k) {
      if (extraData[k] !== undefined && extraData[k] !== null) {
        baseData[k] = String(extraData[k]);
      }
    });
  }

  // 1. Expo Push (Android APK)
  var expoSubs = loadPushSubscribers();
  var expoKeys = Object.keys(expoSubs);
  var expoMessages = [];
  for (var i = 0; i < expoKeys.length; i++) {
    var sub = expoSubs[expoKeys[i]];
    if (!sub || !sub.token || String(sub.initials || "").trim().toUpperCase() !== normTarget) continue;
    expoMessages.push({
      to: sub.token,
      sound: "default",
      title: title,
      body: body,
      priority: "high",
      channelId: "default",
      data: baseData
    });
  }

  if (expoMessages.length > 0) {
    try {
      var expoRes = UrlFetchApp.fetch(EXPO_PUSH_URL, {
        method: "post",
        contentType: "application/json",
        headers: { Accept: "application/json" },
        payload: JSON.stringify(expoMessages),
        muteHttpExceptions: true
      });
      if (expoRes.getResponseCode() >= 200 && expoRes.getResponseCode() < 300) {
        expoSent = expoMessages.length;
      }
    } catch (expoErr) {}
  }

  // 2. Web Push / iPhone PWA (FCM v1)
  var webSubs = loadWebPushSubscribers();
  var webKeys = Object.keys(webSubs);
  var matchingWebSubs = [];
  for (var w = 0; w < webKeys.length; w++) {
    var wSub = webSubs[webKeys[w]];
    if (!wSub || !wSub.fcmToken || String(wSub.initials || "").trim().toUpperCase() !== normTarget) continue;
    matchingWebSubs.push(wSub);
  }

  if (matchingWebSubs.length > 0) {
    var accessToken = getFcmV1AccessToken();
    if (accessToken) {
      var staleWeb = [];
      var webDataPayload = {
        title: title,
        body: body,
        type: pushType,
        targetDateIso: targetDateIso
      };
      if (extraData && typeof extraData === "object") {
        Object.keys(extraData).forEach(function(k) {
          if (extraData[k] !== undefined && extraData[k] !== null) {
            webDataPayload[k] = String(extraData[k]);
          }
        });
      }
      for (var m = 0; m < matchingWebSubs.length; m++) {
        var ws = matchingWebSubs[m];
        try {
          var fcmRes = UrlFetchApp.fetch(FCM_SEND_URL, {
            method: "post",
            contentType: "application/json",
            headers: {
              Authorization: "Bearer " + accessToken,
              Accept: "application/json"
            },
            payload: JSON.stringify({
              message: {
                token: ws.fcmToken,
                data: webDataPayload,
                webpush: {
                  headers: { Urgency: "high", TTL: "21600" }
                }
              }
            }),
            muteHttpExceptions: true
          });
          var code = fcmRes.getResponseCode();
          var txt = fcmRes.getContentText();
          if (code >= 200 && code < 300) {
            webSent++;
          } else if (code === 404 || txt.indexOf("UNREGISTERED") !== -1) {
            staleWeb.push(ws.fcmToken);
          }
        } catch (webErr) {}
      }

      if (staleWeb.length > 0) {
        var lock = LockService.getScriptLock();
        lock.waitLock(10000);
        try {
          var latestWeb = loadWebPushSubscribers();
          for (var s = 0; s < staleWeb.length; s++) delete latestWeb[staleWeb[s]];
          saveWebPushSubscribers(latestWeb);
        } finally {
          lock.releaseLock();
        }
      }
    }
  }

  return { expoSent: expoSent, webSent: webSent };
}

function v2CollectUniqueSubscribedGuides() {
  var byInitials = {};
  var expoSubs = loadPushSubscribers();
  Object.keys(expoSubs).forEach(function(k) {
    var s = expoSubs[k];
    if (!s || !s.initials) return;
    var key = String(s.initials).trim().toUpperCase();
    if (!byInitials[key]) byInitials[key] = s;
  });
  var webSubs = loadWebPushSubscribers();
  Object.keys(webSubs).forEach(function(k) {
    var s = webSubs[k];
    if (!s || !s.initials) return;
    var key = String(s.initials).trim().toUpperCase();
    if (!byInitials[key]) byInitials[key] = s;
  });
  return byInitials;
}

function v2LoadSheetBundle() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheets()[0];
  if (!sheet) return null;
  var lastRow = Math.min(sheet.getLastRow(), MAX_ROWS);
  var lastCol = Math.min(sheet.getLastColumn(), MAX_COLS);
  var range = sheet.getRange(1, 1, lastRow, lastCol);
  var tabName = sheet.getName();
  return {
    tabName: tabName,
    values: range.getValues(),
    notes: range.getNotes(),
    backgrounds: range.getBackgrounds(),
    fontLines: range.getFontLines(),
    commentsByRowCol: v2FetchAnchoredCommentsByRowCol(tabName)
  };
}

function v2MorningBriefingPropKey(initials) {
  return "BRIEFING_V1_" + String(initials || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "_").slice(0, 20);
}

function v2LoadGuideMorningBriefing(initials, dateIso) {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(v2MorningBriefingPropKey(initials));
    if (!raw) return null;
    var parsed = JSON.parse(raw);
    if (parsed && parsed.dateIso === dateIso && parsed.message) {
      return parsed;
    }
  } catch (e) {}
  return null;
}

function v2SaveGuideMorningBriefing(initials, briefing) {
  try {
    PropertiesService.getScriptProperties().setProperty(
      v2MorningBriefingPropKey(initials),
      JSON.stringify(briefing)
    );
  } catch (e) {}
}

function handleGetMorningBriefing(params) {
  var initials = String((params && params.initials) || "").trim().toUpperCase();
  if (!initials) {
    return jsonOut({ status: "error", message: "Missing initials." });
  }
  var todayIso = String((params && params.dateIso) || "").trim() ||
    Utilities.formatDate(new Date(), "Europe/Oslo", "yyyy-MM-dd");
  var fullName = String((params && params.fullName) || "").trim();
  var forceRefresh = String((params && params.refresh) || "") === "1";

  if (!forceRefresh) {
    var cached = v2LoadGuideMorningBriefing(initials, todayIso);
    if (cached) {
      return jsonOut({
        status: "success",
        format: "morning_briefing",
        briefing: cached
      });
    }
  }

  var bundle = v2LoadSheetBundle();
  if (!bundle) {
    return jsonOut({ status: "error", message: "Schedule sheet unavailable." });
  }

  var parts = todayIso.split("-");
  var monthIdx = parseInt(parts[1], 10) - 1;
  var dayNum = parseInt(parts[2], 10);
  var monthName = MONTH_NAMES[monthIdx] || "";
  var rowIdx = pushFindRowForOsloDate(bundle.values, monthName, dayNum);
  if (rowIdx === -1) {
    return jsonOut({ status: "success", format: "morning_briefing", briefing: null });
  }

  var subscriber = { initials: initials, fullName: fullName };
  var guideState = v2ExtractRichGuideDayState(
    bundle.values,
    bundle.notes,
    bundle.backgrounds,
    bundle.fontLines,
    bundle.commentsByRowCol,
    rowIdx,
    bundle.values[1] || [],
    subscriber
  );

  if (guideState.duty === "day_off") {
    return jsonOut({ status: "success", format: "morning_briefing", briefing: null });
  }

  var env = v2FetchBriefingEnvironment(todayIso);
  var briefing = v2GenerateMorningBriefingForGuide(guideState, env, todayIso, subscriber);
  v2SaveGuideMorningBriefing(initials, briefing);

  return jsonOut({
    status: "success",
    format: "morning_briefing",
    briefing: briefing
  });
}

function sendMorningBriefingNotifications() {
  var now = new Date();
  var todayIso = Utilities.formatDate(now, "Europe/Oslo", "yyyy-MM-dd");
  var monthIdx = parseInt(Utilities.formatDate(now, "Europe/Oslo", "M"), 10) - 1;
  var dayNum = parseInt(Utilities.formatDate(now, "Europe/Oslo", "d"), 10);
  var monthName = MONTH_NAMES[monthIdx] || "";

  var guidesMap = v2CollectUniqueSubscribedGuides();
  var guideKeys = Object.keys(guidesMap);
  if (guideKeys.length === 0) {
    Logger.log("No subscribers registered for Morning Briefing.");
    return;
  }

  var bundle = v2LoadSheetBundle();
  if (!bundle) return;
  var rowIdx = pushFindRowForOsloDate(bundle.values, monthName, dayNum);
  if (rowIdx === -1) {
    Logger.log("Morning Briefing: row not found for " + todayIso);
    return;
  }

  var env = v2FetchBriefingEnvironment(todayIso);
  var sentMap = loadJsonPropObject(MORNING_BRIEFING_SENT_PROP_KEY);
  var allNotifPrefs = loadJsonPropObject(NOTIFICATION_PREFS_PROP_KEY);
  var newlySent = [];
  var totalNotified = 0;

  for (var i = 0; i < guideKeys.length; i++) {
    var initials = guideKeys[i];
    if (!v2GetGuideNotificationPrefs(allNotifPrefs, initials).morningBriefing) continue;
    var sub = guidesMap[initials];
    var dedupKey = todayIso + ":" + initials;
    if (sentMap[dedupKey]) continue;

    var guideState = v2ExtractRichGuideDayState(
      bundle.values,
      bundle.notes,
      bundle.backgrounds,
      bundle.fontLines,
      bundle.commentsByRowCol,
      rowIdx,
      bundle.values[1] || [],
      sub
    );

    if (guideState.duty === "day_off") continue;

    var briefing = v2GenerateMorningBriefingForGuide(guideState, env, todayIso, sub);
    v2SaveGuideMorningBriefing(initials, briefing);

    var pushBody = briefing.message.length > 260
      ? briefing.message.slice(0, 259) + "…"
      : briefing.message;
    var sent = v2SendPushToGuideInitials(
      initials,
      briefing.title,
      pushBody,
      "morning_briefing",
      todayIso
    );
    if (sent.expoSent > 0 || sent.webSent > 0) {
      newlySent.push(dedupKey);
      totalNotified++;
    }

    // Gentle pacing so Gemini free-tier RPM is never tripped when 10-12 guides work
    if (i < guideKeys.length - 1) {
      Utilities.sleep(300);
    }
  }

  if (newlySent.length > 0) {
    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var keep = getRecentOsloDateSet(1);
      var nextSent = {};
      Object.keys(sentMap).forEach(function(k) {
        if (keep[k.slice(0, 10)]) nextSent[k] = true;
      });
      for (var n = 0; n < newlySent.length; n++) nextSent[newlySent[n]] = true;
      saveJsonPropObject(MORNING_BRIEFING_SENT_PROP_KEY, nextSent);
    } finally {
      lock.releaseLock();
    }
  }

  Logger.log("Sent Morning Briefing to " + totalNotified + " guide(s) for " + todayIso + ".");
}

function v2SnapshotFromGuideDay(guideState) {
  var tourMap = {};
  for (var i = 0; i < guideState.allToursIncludingCanceled.length; i++) {
    var t = guideState.allToursIncludingCanceled[i];
    var tKey = String(t.colIndex);
    tourMap[tKey] = {
      name: t.tourName,
      start: t.startLabel || "",
      pax: t.guestCount || 0,
      veh: t.vehicle || "",
      status: t.statusColor || "open",
      canceled: Boolean(t.isCanceled),
      noteHash: t.cellNote || (t.comments && t.comments.length > 0)
        ? computeMd5Hex((t.cellNote || "") + "|" + (t.comments || []).join("|")).slice(0, 8)
        : ""
    };
  }
  return {
    duty: guideState.duty,
    tours: tourMap
  };
}

function v2DiffGuideDaySnapshots(prev, curr) {
  var changes = [];
  if (!prev || !curr) return changes;

  var prevTours = prev.tours || {};
  var currTours = curr.tours || {};
  var allCols = {};
  Object.keys(prevTours).forEach(function(k) { allCols[k] = true; });
  Object.keys(currTours).forEach(function(k) { allCols[k] = true; });

  Object.keys(allCols).forEach(function(col) {
    var p = prevTours[col];
    var c = currTours[col];

    if (!p && c && !c.canceled) {
      changes.push("New trip: " + c.name + (c.start ? " " + c.start : "") + (c.pax > 0 ? " (" + c.pax + " pax)" : ""));
      return;
    }
    if (p && !p.canceled && (!c || c.canceled)) {
      changes.push("Canceled/removed: " + p.name);
      return;
    }
    if (!p || !c || c.canceled) return;

    if (p.status !== "confirmed" && c.status === "confirmed") {
      changes.push("Confirmed: " + c.name + (c.pax > 0 ? " (" + c.pax + " pax)" : ""));
    }
    if (p.pax !== c.pax) {
      changes.push(c.name + " pax: " + p.pax + " → " + c.pax);
    }
    if (p.start !== c.start && c.start) {
      changes.push(c.name + " time: " + (p.start || "TBD") + " → " + c.start);
    }
    if (p.veh !== c.veh && c.veh) {
      changes.push(c.name + " vehicle: " + (p.veh || "none") + " → " + c.veh);
    }
    if (p.noteHash !== c.noteHash && c.noteHash) {
      changes.push("New note/comment on " + c.name);
    }
  });

  if (changes.length === 0 && prev.duty !== curr.duty) {
    if (curr.duty === "day_off") {
      changes.push("Status changed to Day Off");
    } else if (prev.duty === "day_off") {
      changes.push("Now on duty (" + curr.duty + ")");
    }
  }

  return changes;
}

function checkAndSendScheduleChangeNotifications() {
  if (!ENABLE_SCHEDULE_CHANGE_PUSH) return;
  var now = new Date();
  var osloHour = parseInt(Utilities.formatDate(now, "Europe/Oslo", "H"), 10);
  // Respect quiet night hours (23:00–06:00 Oslo); changes overnight are picked up at 06:00
  if (osloHour < 6 || osloHour >= 23) return;

  var guidesMap = v2CollectUniqueSubscribedGuides();
  var guideKeys = Object.keys(guidesMap);
  if (guideKeys.length === 0) return;

  var bundle = v2LoadSheetBundle();
  if (!bundle) return;

  var targets = [];
  for (var offset = 0; offset <= 1; offset++) {
    var d = new Date(now.getTime() + offset * 86400000);
    var dateIso = Utilities.formatDate(d, "Europe/Oslo", "yyyy-MM-dd");
    var mIdx = parseInt(Utilities.formatDate(d, "Europe/Oslo", "M"), 10) - 1;
    var dNum = parseInt(Utilities.formatDate(d, "Europe/Oslo", "d"), 10);
    var rowIdx = pushFindRowForOsloDate(bundle.values, MONTH_NAMES[mIdx] || "", dNum);
    if (rowIdx !== -1) {
      targets.push({
        dateIso: dateIso,
        label: offset === 0 ? "Today" : "Tomorrow",
        rowIdx: rowIdx
      });
    }
  }
  if (targets.length === 0) return;

  var prevSnapshots = loadJsonPropObject(SCHEDULE_SNAPSHOT_PROP_KEY);
  var nextSnapshots = {};
  var keepDates = {};
  targets.forEach(function(t) { keepDates[t.dateIso] = true; });

  var sentCount = 0;

  for (var tIdx = 0; tIdx < targets.length; tIdx++) {
    var target = targets[tIdx];
    for (var gIdx = 0; gIdx < guideKeys.length; gIdx++) {
      var initials = guideKeys[gIdx];
      var sub = guidesMap[initials];
      var snapKey = target.dateIso + ":" + initials;

      var state = v2ExtractRichGuideDayState(
        bundle.values,
        bundle.notes,
        bundle.backgrounds,
        bundle.fontLines,
        bundle.commentsByRowCol,
        target.rowIdx,
        bundle.values[1] || [],
        sub
      );
      var currSnap = v2SnapshotFromGuideDay(state);
      nextSnapshots[snapKey] = currSnap;

      var prevSnap = prevSnapshots[snapKey];
      if (!prevSnap) {
        // First time seeing this guide/date — seed baseline silently
        continue;
      }

      var diffs = v2DiffGuideDaySnapshots(prevSnap, currSnap);
      if (diffs.length === 0) continue;

      var title = target.label + "'s Schedule Changed";
      var body = diffs.slice(0, 3).join(" · ");
      var res = v2SendPushToGuideInitials(
        initials,
        title,
        body,
        "schedule_change",
        target.dateIso
      );
      if (res.expoSent > 0 || res.webSent > 0) {
        sentCount++;
      }
    }
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    saveJsonPropObject(SCHEDULE_SNAPSHOT_PROP_KEY, nextSnapshots);
  } finally {
    lock.releaseLock();
  }

  if (sentCount > 0) {
    Logger.log("Sent " + sentCount + " last-minute schedule change notification(s).");
  }
}

/**
 * Run ONCE in Apps Script Editor to schedule the daily 08:30 Europe/Oslo Morning Briefing push.
 * Make sure your Apps Script Project Settings timezone is set to Europe/Oslo!
 */
function setupMorningBriefingTrigger() {
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === "sendMorningBriefingNotifications") {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }
  ScriptApp.newTrigger("sendMorningBriefingNotifications")
    .timeBased()
    .everyDays(1)
    .atHour(8)
    .nearMinute(30)
    .inTimezone("Europe/Oslo")
    .create();
  Logger.log("Daily 08:30 Europe/Oslo Morning Briefing trigger created.");
}

function disableScheduleChangeTrigger() {
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === "checkAndSendScheduleChangeNotifications") {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }
  Logger.log("Last-Minute Schedule Change trigger disabled.");
}

/**
 * Run ONCE in Apps Script Editor if you later enable ENABLE_SCHEDULE_CHANGE_PUSH = true.
 */
function setupScheduleChangeTrigger() {
  disableScheduleChangeTrigger();
  if (!ENABLE_SCHEDULE_CHANGE_PUSH) {
    Logger.log("ENABLE_SCHEDULE_CHANGE_PUSH is false — trigger not created.");
    return;
  }
  ScriptApp.newTrigger("checkAndSendScheduleChangeNotifications")
    .timeBased()
    .everyMinutes(15)
    .create();
  Logger.log("15-minute Last-Minute Schedule Change trigger created.");
}

/**
 * Convenience helper: sets up the daily 08:30 Morning Briefing trigger,
 * the 5-minute Vegvesen Road Status trigger (active 08:00-18:30 Oslo time),
 * and ensures the disabled Schedule Change trigger is removed.
 */
function setupAllV2Triggers() {
  setupMorningBriefingTrigger();
  setupVegvesenRoadTrigger();
  disableScheduleChangeTrigger();
}

function v2RunMorningBriefingTestForOffset(dayOffset) {
  var t0 = Date.now();
  var targetDate = new Date(Date.now() + dayOffset * 86400000);
  var dateIso = Utilities.formatDate(targetDate, "Europe/Oslo", "yyyy-MM-dd");
  var monthIdx = parseInt(Utilities.formatDate(targetDate, "Europe/Oslo", "M"), 10) - 1;
  var dayNum = parseInt(Utilities.formatDate(targetDate, "Europe/Oslo", "d"), 10);
  var bundle = v2LoadSheetBundle();
  var tSheet = Date.now();
  var rowIdx = pushFindRowForOsloDate(bundle.values, MONTH_NAMES[monthIdx] || "", dayNum);
  var env = v2FetchBriefingEnvironment(dateIso);
  var tEnv = Date.now();
  Logger.log(
    "Test " + dateIso + " timings -> sheet: " + ((tSheet - t0) / 1000).toFixed(1) +
    "s, weather/varsom: " + ((tEnv - tSheet) / 1000).toFixed(1) +
    "s | env: " + JSON.stringify(env)
  );
  if (rowIdx === -1) {
    Logger.log("Row not found for " + dateIso);
    return;
  }
  var guides = v2CollectUniqueSubscribedGuides();
  Object.keys(guides).forEach(function(initials) {
    var state = v2ExtractRichGuideDayState(
      bundle.values,
      bundle.notes,
      bundle.backgrounds,
      bundle.fontLines,
      bundle.commentsByRowCol,
      rowIdx,
      bundle.values[1] || [],
      guides[initials]
    );
    if (state.duty === "day_off") {
      Logger.log(initials + ": Day off (skipped)");
      return;
    }
    var tAi = Date.now();
    var b = v2GenerateMorningBriefingForGuide(state, env, dateIso, guides[initials]);
    Logger.log(
      initials + " [" + b.source + (b.model ? ":" + b.model : "") + ", " +
      ((Date.now() - tAi) / 1000).toFixed(1) + "s]: " +
      b.title + " — " + b.message
    );
  });
}

/**
 * Manual test helper in Apps Script Editor: generates & logs today's briefing for all subscribed guides
 * without waiting for 08:30 (does not send push notifications).
 */
function testMorningBriefingNow() {
  v2RunMorningBriefingTestForOffset(0);
}

/**
 * Manual test helper: previews tomorrow's full 08:00-17:00 weather + schedule briefing (great for evening testing).
 */
function testMorningBriefingForTomorrow() {
  v2RunMorningBriefingTestForOffset(1);
}

// ============================================================================
// BATCH 4: STATENS VEGVESEN ROAD STATUS & ROUTE PUSH NOTIFICATIONS (v2.0)
// ============================================================================

var ROAD_ALERT_PREFS_PROP_KEY = "ROAD_ALERT_PREFS_V1";
var ROAD_ALERT_STATE_PROP_KEY = "ROAD_ALERT_STATE_V1";
var VEGVESEN_WFS_ROADS_URL =
  "https://ogckart-sn1.atlas.vegvesen.no/datex_3_1/ows?service=WFS&version=1.0.0&request=GetFeature&typeName=datex_3_1:SituationSimple&outputFormat=application/json&bbox=18.2,69.1,20.6,69.9,EPSG:4326";

var VEGVESEN_ROAD_CORRIDORS = [
  {
    id: "storelva",
    title: "Storelva · Sandnessundbrua",
    shortLabel: "Storelva (Fv862)",
    allowedRoads: ["F862", "E8"],
    hasFerryCrossing: false,
    polyline: [
      [18.95623, 69.64993], [18.95388, 69.6478], [18.95113, 69.64828], [18.95102, 69.65132],
      [18.93895, 69.65009], [18.93834, 69.65413], [18.93119, 69.65658], [18.92775, 69.66186],
      [18.91451, 69.66761], [18.92134, 69.66991], [18.91778, 69.67211], [18.90837, 69.67266],
      [18.90081, 69.67939], [18.90834, 69.6857], [18.9079, 69.68855], [18.9025, 69.6910],
      [18.89474, 69.69389], [18.88371, 69.69585], [18.84572, 69.68541], [18.79506, 69.68329],
      [18.78838, 69.68567]
    ]
  },
  {
    id: "kvaloya",
    title: "Tverrfjellet · Kvaløya",
    shortLabel: "Tverrfjellet (Fv862)",
    allowedRoads: ["F862", "E8"],
    hasFerryCrossing: false,
    polyline: [
      [18.95623, 69.64993], [18.95388, 69.6478], [18.95113, 69.64828], [18.95102, 69.65132],
      [18.93895, 69.65009], [18.93834, 69.65413], [18.93119, 69.65658], [18.92775, 69.66186],
      [18.91451, 69.66761], [18.92134, 69.66991], [18.91778, 69.67211], [18.90837, 69.67266],
      [18.90081, 69.67939], [18.90834, 69.6857], [18.9079, 69.68855], [18.89474, 69.69389],
      [18.88371, 69.69585], [18.84572, 69.68541], [18.79506, 69.68329], [18.78332, 69.68125],
      [18.76703, 69.67518], [18.76009, 69.6742], [18.74794, 69.67715], [18.7461, 69.68055],
      [18.7391, 69.68215], [18.71666, 69.68215], [18.70508, 69.68445], [18.67651, 69.68588],
      [18.66211, 69.68456], [18.65342, 69.68548], [18.62821, 69.6723], [18.57143, 69.66295],
      [18.54136, 69.6523], [18.48571, 69.64945], [18.47144, 69.64504]
    ]
  },
  {
    id: "malangen",
    title: "Coffee Trip · Malangen",
    shortLabel: "Coffee Trip (Fv858)",
    allowedRoads: ["F862", "E8", "F858"],
    hasFerryCrossing: false,
    polyline: [
      [18.95623, 69.64993], [18.95388, 69.6478], [18.95102, 69.65132], [18.93895, 69.65009],
      [18.93834, 69.65413], [18.93119, 69.65658], [18.92775, 69.66186], [18.91451, 69.66761],
      [18.92134, 69.66991], [18.91778, 69.67211], [18.90837, 69.67266], [18.90081, 69.67939],
      [18.90834, 69.6857], [18.9079, 69.68855], [18.88703, 69.69549], [18.8801, 69.69522],
      [18.84502, 69.68531], [18.79506, 69.68329], [18.76051, 69.67423], [18.74858, 69.6771],
      [18.74605, 69.67656], [18.74484, 69.67194], [18.75506, 69.66378], [18.74632, 69.65951],
      [18.7427, 69.65241], [18.72871, 69.64359], [18.72007, 69.63344], [18.72481, 69.62966],
      [18.73142, 69.6285], [18.74321, 69.62972], [18.76964, 69.62688], [18.79349, 69.62817],
      [18.80504, 69.62522], [18.80686, 69.60929], [18.81189, 69.60403], [18.80412, 69.60002],
      [18.80067, 69.5918], [18.77931, 69.57275], [18.81671, 69.56074], [18.8176, 69.55861],
      [18.81309, 69.55733], [18.81624, 69.56096], [18.82771, 69.56248], [18.85063, 69.55503],
      [18.85864, 69.53686], [18.85744, 69.53127], [18.86284, 69.52609]
    ]
  },
  {
    id: "lyngen",
    title: "Lyngen Fjord Tour",
    shortLabel: "Lyngen Loop",
    allowedRoads: ["F862", "E8", "F91", "F868", "E6"],
    hasFerryCrossing: true,
    polyline: [
      [18.95623, 69.64993], [18.95259, 69.648], [18.96386, 69.65442], [18.98614, 69.64764],
      [18.94515, 69.62394], [18.9348, 69.59935], [18.93942, 69.5871], [18.95791, 69.57326],
      [18.96216, 69.55801], [18.97393, 69.54613], [18.98324, 69.54391], [19.00894, 69.54633],
      [19.06973, 69.55781], [19.12752, 69.56361], [19.14329, 69.56304], [19.17156, 69.57231],
      [19.1844, 69.57031], [19.18156, 69.56208], [19.18688, 69.56142], [19.1987, 69.56755],
      [19.24803, 69.57907], [19.34258, 69.60707], [19.38647, 69.61333], [19.40765, 69.6198],
      [19.41097, 69.62168], [19.40444, 69.62787], [19.41565, 69.63216], [19.47327, 69.64331],
      [19.52206, 69.64467], [19.53325, 69.65012], [19.55573, 69.65255], [19.58019, 69.65908],
      [19.63467, 69.66526], [19.65009, 69.66996], [19.81093, 69.66349], [19.81963, 69.65842],
      [19.81779, 69.64285], [19.83713, 69.62372], [19.85591, 69.61897], [19.86874, 69.61889],
      [19.86942, 69.61585], [19.88571, 69.61176], [19.94512, 69.60486], [19.97803, 69.59338],
      [20.04865, 69.58656], [20.11367, 69.58889], [20.14198, 69.5856], [20.19844, 69.57414],
      [20.21891, 69.57629], [20.22416, 69.56878], [20.21821, 69.55855], [20.2208, 69.51877],
      [20.19507, 69.49435], [20.19807, 69.4921], [20.17012, 69.47788], [20.15803, 69.45629],
      [20.16038, 69.45131], [20.15176, 69.4452], [20.15477, 69.41269], [20.1442, 69.40185],
      [20.10502, 69.38565], [20.04513, 69.37376], [19.98018, 69.35048], [19.96002, 69.33746],
      [19.97531, 69.33724], [19.97626, 69.33513], [19.91978, 69.29601], [19.87985, 69.25876],
      [19.88384, 69.25542], [19.85507, 69.24807], [19.84183, 69.23845], [19.76936, 69.20112],
      [19.75945, 69.1977], [19.72467, 69.19417], [19.72709, 69.19194], [19.72101, 69.18917],
      [19.687, 69.1856], [19.66602, 69.18835], [19.65187, 69.19147], [19.62286, 69.20763],
      [19.58081, 69.21314], [19.5616, 69.21681], [19.55772, 69.21951], [19.51023, 69.22309],
      [19.44235, 69.24839], [19.42743, 69.26088], [19.42936, 69.26841], [19.41436, 69.29278],
      [19.43181, 69.31888], [19.41392, 69.32729], [19.39655, 69.34289], [19.35823, 69.36512],
      [19.36345, 69.37434], [19.3547, 69.37523], [19.32142, 69.37139], [19.29819, 69.37397],
      [19.28642, 69.37745], [19.27743, 69.40019], [19.28161, 69.4159], [19.27788, 69.42362],
      [19.23776, 69.44272], [19.2361, 69.45794], [19.25257, 69.47999], [19.24829, 69.5207],
      [19.19462, 69.54992], [19.18263, 69.55903], [19.18512, 69.56965], [19.17688, 69.57231],
      [19.16407, 69.57104], [19.14293, 69.56299], [19.12752, 69.56361], [19.06973, 69.55781],
      [18.98994, 69.54408], [18.97514, 69.54547], [18.96171, 69.55856], [18.95753, 69.57377],
      [18.93967, 69.58689], [18.9348, 69.59935], [18.94515, 69.62394], [18.98614, 69.64764],
      [18.96367, 69.65444], [18.95623, 69.64993]
    ]
  }
];

function v2NormalizeRoadPrefs(raw) {
  var autoAssigned = true;
  if (raw && typeof raw.autoAssignedTour === "boolean") {
    autoAssigned = raw.autoAssignedTour;
  }
  var includeOpenRoad = true;
  if (raw && typeof raw.includeOpenRoadIncidents === "boolean") {
    includeOpenRoad = raw.includeOpenRoadIncidents;
  }
  var manual = [];
  if (raw && Array.isArray(raw.manualCorridors)) {
    for (var i = 0; i < raw.manualCorridors.length; i++) {
      var cid = String(raw.manualCorridors[i] || "").trim().toLowerCase();
      if ((cid === "storelva" || cid === "kvaloya" || cid === "malangen" || cid === "lyngen") && manual.indexOf(cid) === -1) {
        manual.push(cid);
      }
    }
  }
  return {
    autoAssignedTour: autoAssigned,
    manualCorridors: manual,
    includeOpenRoadIncidents: includeOpenRoad
  };
}

function v2SaveGuideRoadAlertPrefs(initials, rawPrefs) {
  var normInit = String(initials || "").trim().toUpperCase();
  if (!normInit) return null;
  var normalized = v2NormalizeRoadPrefs(rawPrefs);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var allPrefs = loadJsonPropObject(ROAD_ALERT_PREFS_PROP_KEY);
    allPrefs[normInit] = {
      autoAssignedTour: normalized.autoAssignedTour,
      manualCorridors: normalized.manualCorridors,
      includeOpenRoadIncidents: normalized.includeOpenRoadIncidents,
      updatedAt: new Date().toISOString()
    };
    saveJsonPropObject(ROAD_ALERT_PREFS_PROP_KEY, allPrefs);
  } finally {
    lock.releaseLock();
  }
  return normalized;
}

function v2GetGuideRoadAlertPrefs(allPrefsMap, initials) {
  var normInit = String(initials || "").trim().toUpperCase();
  var entry = allPrefsMap && allPrefsMap[normInit];
  return v2NormalizeRoadPrefs(entry);
}

function handleUpdateRoadAlertPrefs(body) {
  var initials = String((body && body.initials) || "").trim().toUpperCase();
  if (!initials) {
    return jsonOut({ status: "error", message: "Missing initials." });
  }
  var saved = v2SaveGuideRoadAlertPrefs(initials, body.roadAlertPrefs || {});
  return jsonOut({
    status: "success",
    initials: initials,
    roadAlertPrefs: saved
  });
}

var NOTIFICATION_PREFS_PROP_KEY = "GUIDE_NOTIFICATION_PREFS_V1";

function v2NormalizeNotificationPrefs(raw) {
  return {
    morningBriefing: raw && typeof raw.morningBriefing === "boolean" ? raw.morningBriefing : true,
    eveningDispatch: raw && typeof raw.eveningDispatch === "boolean" ? raw.eveningDispatch : true,
    tripReportReminders: raw && typeof raw.tripReportReminders === "boolean" ? raw.tripReportReminders : true
  };
}

function v2SaveGuideNotificationPrefs(initials, rawPrefs) {
  var normInit = String(initials || "").trim().toUpperCase();
  if (!normInit) return null;
  var normalized = v2NormalizeNotificationPrefs(rawPrefs);
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var allPrefs = loadJsonPropObject(NOTIFICATION_PREFS_PROP_KEY);
    allPrefs[normInit] = {
      morningBriefing: normalized.morningBriefing,
      eveningDispatch: normalized.eveningDispatch,
      tripReportReminders: normalized.tripReportReminders,
      updatedAt: new Date().toISOString()
    };
    saveJsonPropObject(NOTIFICATION_PREFS_PROP_KEY, allPrefs);
  } finally {
    lock.releaseLock();
  }
  return normalized;
}

function v2GetGuideNotificationPrefs(allPrefsMap, initials) {
  var normInit = String(initials || "").trim().toUpperCase();
  var entry = allPrefsMap && allPrefsMap[normInit];
  return v2NormalizeNotificationPrefs(entry);
}

function handleUpdateNotificationPrefs(body) {
  var initials = String((body && body.initials) || "").trim().toUpperCase();
  if (!initials) {
    return jsonOut({ status: "error", message: "Missing initials." });
  }
  var saved = v2SaveGuideNotificationPrefs(initials, body.notificationPrefs || {});
  return jsonOut({
    status: "success",
    initials: initials,
    notificationPrefs: saved
  });
}

function v2RoadSeverityRank(sev) {
  var s = String(sev || "").toLowerCase();
  if (s === "highest") return 4;
  if (s === "high") return 3;
  if (s === "medium") return 2;
  if (s === "low") return 1;
  return 0;
}

function v2RoadFormatLabel(roadNum) {
  var clean = String(roadNum || "").trim().toUpperCase();
  if (!clean) return "Road";
  if (clean.indexOf("R") === 0) return "Rv" + clean.slice(1);
  if (clean.indexOf("F") === 0) return "Fv" + clean.slice(1);
  return clean;
}

function v2CleanVegvesenText(raw) {
  return String(raw || "")
    .replace(/\|+/g, " · ")
    .replace(/\s*\n+\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function v2SegDistMeters(px, py, ax, ay, bx, by) {
  var cosLat = Math.cos((69.6 * Math.PI) / 180);
  var kx = 111320 * cosLat;
  var ky = 110574;
  var x = (px - ax) * kx;
  var y = (py - ay) * ky;
  var dx = (bx - ax) * kx;
  var dy = (by - ay) * ky;
  var l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.sqrt(x * x + y * y);
  var t = Math.max(0, Math.min(1, (x * dx + y * dy) / l2));
  var rx = x - t * dx;
  var ry = y - t * dy;
  return Math.sqrt(rx * rx + ry * ry);
}

function v2MinDistToPolylineM(lon, lat, poly) {
  var best = 1e9;
  for (var i = 0; i < poly.length - 1; i++) {
    var d = v2SegDistMeters(lon, lat, poly[i][0], poly[i][1], poly[i + 1][0], poly[i + 1][1]);
    if (d < best) best = d;
  }
  return best;
}

function v2ExtractGeomPoints(geom) {
  if (!geom || !geom.type || !Array.isArray(geom.coordinates)) return [];
  var gtype = geom.type;
  var coords = geom.coordinates;
  var pts = [];
  var i, j, line;

  if (gtype === "Point") {
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      return [[coords[0], coords[1]]];
    }
    return [];
  }
  if (gtype === "LineString" || gtype === "MultiPoint") {
    for (i = 0; i < coords.length; i++) {
      if (Array.isArray(coords[i]) && typeof coords[i][0] === "number") {
        pts.push([coords[i][0], coords[i][1]]);
      }
    }
    return pts;
  }
  if (gtype === "MultiLineString" || gtype === "Polygon") {
    for (i = 0; i < coords.length; i++) {
      line = coords[i];
      if (!Array.isArray(line)) continue;
      for (j = 0; j < line.length; j++) {
        if (Array.isArray(line[j]) && typeof line[j][0] === "number") {
          pts.push([line[j][0], line[j][1]]);
        }
      }
    }
    return pts;
  }
  return [];
}

function v2GeometryMatchesCorridor(geometries, corridor, isFerryAlert) {
  var thresh = (isFerryAlert && corridor.hasFerryCrossing) ? 2500 : 180;
  for (var g = 0; g < geometries.length; g++) {
    var geom = geometries[g];
    var pts = v2ExtractGeomPoints(geom);
    if (pts.length === 0) continue;

    if (geom.type === "Point" || pts.length <= 3) {
      for (var p = 0; p < pts.length; p++) {
        if (v2MinDistToPolylineM(pts[p][0], pts[p][1], corridor.polyline) <= thresh) {
          return true;
        }
      }
      continue;
    }

    var step = Math.max(1, Math.floor(pts.length / 25));
    var sampled = [];
    for (var s = 0; s < pts.length; s += step) {
      sampled.push(pts[s]);
    }
    var lastPt = pts[pts.length - 1];
    var prevLast = sampled[sampled.length - 1];
    if (!prevLast || prevLast[0] !== lastPt[0] || prevLast[1] !== lastPt[1]) {
      sampled.push(lastPt);
    }

    var closeCount = 0;
    for (var c = 0; c < sampled.length; c++) {
      if (v2MinDistToPolylineM(sampled[c][0], sampled[c][1], corridor.polyline) <= thresh) {
        closeCount++;
      }
    }
    if (closeCount / sampled.length >= 0.25 || closeCount >= 4) {
      return true;
    }
  }
  return false;
}

function v2FetchAndParseVegvesenUrgentAlerts() {
  var res = UrlFetchApp.fetch(VEGVESEN_WFS_ROADS_URL, {
    method: "get",
    headers: {
      "User-Agent": MET_BRIEFING_UA,
      Accept: "application/json"
    },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    Logger.log("Vegvesen WFS HTTP " + res.getResponseCode());
    return null;
  }

  var raw = JSON.parse(res.getContentText("UTF-8"));
  var features = (raw && Array.isArray(raw.features)) ? raw.features : [];
  var bySit = {};

  for (var i = 0; i < features.length; i++) {
    var feat = features[i];
    var props = feat && feat.properties;
    if (!props) continue;
    var sid = String(props.situationId || "").trim();
    if (!sid) continue;

    var laneImpact = Math.max(0, Number(props.impactNumberOfLanes) || 0);
    if (!bySit[sid]) {
      bySit[sid] = {
        situationId: sid,
        version: Number(props.version) || 1,
        severityRank: v2RoadSeverityRank(props.severity),
        situationTypes: {},
        secondaryTypes: {},
        roadNumber: String(props.roadNumber || "").trim().toUpperCase(),
        locationDescription: String(props.locationDescription || "").trim(),
        description: String(props.description || "").trim(),
        impactNumberOfLanes: laneImpact,
        activeNowFlag: Number(props.activePeriodAtLastUpdate) === 1,
        numPeriods: Number(props.numPeriods) || 0,
        startTime: String(props.startTime || "").trim(),
        endTime: String(props.endTime || "").trim(),
        geometries: []
      };
    } else {
      var m = bySit[sid];
      m.version = Math.max(m.version, Number(props.version) || 1);
      m.severityRank = Math.max(m.severityRank, v2RoadSeverityRank(props.severity));
      m.impactNumberOfLanes = Math.max(m.impactNumberOfLanes, laneImpact);
      if (Number(props.activePeriodAtLastUpdate) === 1) m.activeNowFlag = true;
      m.numPeriods = Math.max(m.numPeriods, Number(props.numPeriods) || 0);
      if (!m.roadNumber && props.roadNumber) {
        m.roadNumber = String(props.roadNumber).trim().toUpperCase();
      }
      if (props.description && String(props.description).length > m.description.length) {
        m.description = String(props.description).trim();
      }
    }

    if (props.situationType) {
      bySit[sid].situationTypes[String(props.situationType).trim()] = true;
    }
    if (props.secondaryTypes) {
      String(props.secondaryTypes).split(",").forEach(function(tok) {
        var t = tok.trim();
        if (t) bySit[sid].secondaryTypes[t] = true;
      });
    }
    if (feat.geometry) {
      bySit[sid].geometries.push(feat.geometry);
    } else {
      var dLat = Number(props.coordinatesForDisplayLatitude);
      var dLon = Number(props.coordinatesForDisplayLongitude);
      if (isFinite(dLat) && isFinite(dLon) && (dLat !== 0 || dLon !== 0) && dLat >= -90 && dLat <= 90 && dLon >= -180 && dLon <= 180) {
        bySit[sid].geometries.push({ type: "Point", coordinates: [dLon, dLat] });
      }
    }
  }

  var nowMs = Date.now();
  var sids = Object.keys(bySit);
  var urgentByCorridor = { storelva: {}, kvaloya: {}, malangen: {}, lyngen: {} };

  for (var cIdx = 0; cIdx < VEGVESEN_ROAD_CORRIDORS.length; cIdx++) {
    var corridor = VEGVESEN_ROAD_CORRIDORS[cIdx];
    for (var sIdx = 0; sIdx < sids.length; sIdx++) {
      var sit = bySit[sids[sIdx]];
      if (sit.roadNumber && corridor.allowedRoads.indexOf(sit.roadNumber) === -1) {
        continue;
      }

      var typesArr = Object.keys(sit.situationTypes);
      var secsArr = Object.keys(sit.secondaryTypes);
      var typesLower = typesArr.join(" ").toLowerCase();
      var secsLower = secsArr.join(" ").toLowerCase();
      var textLower = (sit.locationDescription + " " + sit.description).toLowerCase();
      var combined = typesLower + " " + secsLower + " " + textLower;

      var isFerry =
        Boolean(sit.situationTypes.TransitInformation) ||
        secsLower.indexOf("ferry") !== -1 ||
        /\b(ferje|ferge)\b/.test(textLower);

      var matched = false;
      if (
        isFerry &&
        corridor.hasFerryCrossing &&
        (sit.roadNumber === "F91" || /\b(breivikeidet|svensby|ullsfjord)\b/.test(textLower))
      ) {
        matched = true;
      } else if (v2GeometryMatchesCorridor(sit.geometries, corridor, isFerry)) {
        matched = true;
      }
      if (!matched) continue;

      var endMs = sit.endTime ? Date.parse(sit.endTime) : NaN;
      var startMs = sit.startTime ? Date.parse(sit.startTime) : NaN;
      var isActiveNow = true;
      if (isFinite(endMs) && endMs < nowMs - 300000) {
        isActiveNow = false;
      } else if (sit.activeNowFlag) {
        isActiveNow = true;
      } else if (sit.numPeriods > 0) {
        isActiveNow = false;
      } else if (isFinite(startMs) && startMs > nowMs + 600000) {
        isActiveNow = false;
      }

      var durationDays = (isFinite(startMs) && isFinite(endMs) && endMs > startMs)
        ? ((endMs - startMs) / 86400000)
        : 0;

      var isMaintenanceOnly =
        Boolean(sit.situationTypes.MaintenanceWorks) &&
        !sit.situationTypes.WeatherRelatedRoadConditions &&
        !sit.situationTypes.EnvironmentalObstruction &&
        !sit.situationTypes.Accident &&
        !sit.situationTypes.VehicleObstruction &&
        !sit.situationTypes.AbnormalTraffic &&
        !sit.situationTypes.TransitInformation;

      var hasLaneImpact = sit.impactNumberOfLanes > 0;
      var isConvoy = /\b(kolonne|kolonnekjøring|convoy)\b/.test(combined);
      var isSlide =
        Boolean(sit.situationTypes.EnvironmentalObstruction) ||
        /\b(skred|snøskred|jordskred|steinskred|steinsprang|ras|landslips|rockfalls|avalanches|utglidning)\b/.test(combined);
      var isRoadClosed =
        secsLower.indexOf("roadclosed") !== -1 ||
        secsLower.indexOf("closedpermanentlyforthewinter") !== -1 ||
        /\b(vegen er stengt|veg stengt|stengt på grunn av|midlertidig stengt)\b/.test(textLower);
      var isHeavyOnly = /\b(totalvekt større enn|over 3,5 tonn)\b/.test(textLower);
      var isAccident =
        Boolean(sit.situationTypes.Accident) ||
        secsLower.indexOf("accident") !== -1 ||
        /\b(ulykke|trafikkuhell|kollisjon|påkjørsel|utforkjøring|accident|crash|collision)\b/.test(combined);
      var isBrokenDownVehicle =
        Boolean(sit.situationTypes.VehicleObstruction) ||
        secsLower.indexOf("brokendownvehicle") !== -1 ||
        secsLower.indexOf("vehiclestuck") !== -1 ||
        secsLower.indexOf("vehicleobstruction") !== -1 ||
        secsLower.indexOf("abandonedvehicle") !== -1 ||
        /\b(kjøretøy stanset|stanset kjøretøy|bil stanset|trailer stanset|havari|motorstopp|berging|broken[- ]down|stalled vehicle|vehicle obstruction|abandoned vehicle)\b/.test(combined);
      var isLaneRestriction =
        secsLower.indexOf("singlealternatelinetraffic") !== -1 ||
        secsLower.indexOf("laneclosed") !== -1 ||
        secsLower.indexOf("carriagewaypartiallyobstructed") !== -1 ||
        secsLower.indexOf("obstructionontheroad") !== -1 ||
        (Boolean(sit.situationTypes.GeneralObstruction) && !isMaintenanceOnly) ||
        /\b(ett kjørefelt|et kjørefelt|stengt kjørefelt|manuell dirigering|dirigering|delvis stengt|redusert fremkommelighet|innsnevret|lane closed|single[- ]lane|alternating traffic)\b/.test(combined) ||
        (hasLaneImpact && !isMaintenanceOnly && !isRoadClosed);
      var isTrafficDelay =
        Boolean(sit.situationTypes.AbnormalTraffic) ||
        secsLower.indexOf("queuingtraffic") !== -1 ||
        secsLower.indexOf("slowtraffic") !== -1 ||
        secsLower.indexOf("stationarytraffic") !== -1 ||
        /\b(kø|forsinkelse|forsinkelser|ventetid|ekstra reisetid|saktegående|stillestående|queue|queuing|slow traffic|stationary traffic|extra travel time|expected delay|delay)\b/.test(combined);
      var isWeatherHazard =
        Boolean(sit.situationTypes.WeatherRelatedRoadConditions) ||
        /\b(uvær|snøfokk|sterk vind|glatt|isete|slippery|redusert sikt)\b/.test(combined);

      var level = null;
      var category = null;
      var badge = "";
      var isRoadOpen = true;

      if (isFerry) {
        var isCancelled = /\b(innstilt|kanseller|stengt)\b/.test(textLower);
        level = (isCancelled && isActiveNow) ? "critical" : "warning";
        category = isCancelled ? "closure" : "hazard";
        badge = isCancelled ? (isActiveNow ? "FERRY CANCELLED" : "FERRY SCHEDULED") : "FERRY NOTICE";
        isRoadOpen = !(isCancelled && isActiveNow);
      } else if (isSlide) {
        var slideClosed = isRoadClosed && !isHeavyOnly;
        level = (slideClosed || sit.severityRank >= 3) ? "critical" : "warning";
        category = slideClosed ? "closure" : "hazard";
        badge = slideClosed ? "CLOSED · SLIDE" : "SLIDE / ROCKFALL";
        isRoadOpen = !slideClosed;
      } else if (isConvoy) {
        level = isActiveNow ? "critical" : "warning";
        category = "closure";
        badge = "CONVOY DRIVING";
        isRoadOpen = false;
      } else if (isAccident && isActiveNow) {
        var accClosed = isRoadClosed && !isHeavyOnly;
        level = (accClosed || sit.severityRank >= 3) ? "critical" : "warning";
        category = accClosed ? "closure" : "open_incident";
        badge = accClosed ? "CLOSED · ACCIDENT" : "ACCIDENT";
        isRoadOpen = !accClosed;
      } else if (isRoadClosed && !isHeavyOnly && isActiveNow && !(isMaintenanceOnly && durationDays > 30)) {
        level = "critical";
        category = "closure";
        badge = isWeatherHazard ? "CLOSED · WEATHER" : "ROAD CLOSED";
        isRoadOpen = false;
      } else if (isBrokenDownVehicle && isActiveNow) {
        level = "warning";
        category = "open_incident";
        badge = "BROKEN-DOWN VEHICLE";
        isRoadOpen = true;
      } else if (isLaneRestriction && isActiveNow) {
        level = "warning";
        category = "open_incident";
        badge = "LANE CLOSED";
        isRoadOpen = true;
      } else if (isTrafficDelay && isActiveNow) {
        level = "warning";
        category = "open_incident";
        badge = "TRAFFIC DELAY";
        isRoadOpen = true;
      } else if (isWeatherHazard && isActiveNow) {
        level = "warning";
        category = "hazard";
        badge = "WEATHER / ROAD";
        isRoadOpen = true;
      }

      if (!level) continue;

      urgentByCorridor[corridor.id][sit.situationId] = {
        level: level,
        category: category,
        isRoadOpen: isRoadOpen,
        badge: badge,
        road: v2RoadFormatLabel(sit.roadNumber),
        loc: v2CleanVegvesenText(sit.locationDescription || v2RoadFormatLabel(sit.roadNumber)),
        desc: v2CleanVegvesenText(sit.description || "")
      };
    }
  }

  return urgentByCorridor;
}

function v2CorridorsForGuideDayState(guideState) {
  var list = [];
  var tours = (guideState && guideState.tours) || [];
  for (var i = 0; i < tours.length; i++) {
    var cat = String(tours[i].category || "").toLowerCase();
    var name = String(tours[i].tourName || "").toLowerCase();
    var cid = null;
    if (cat === "hill hike" || cat === "hill_hike" || name.indexOf("hill") !== -1 || name.indexOf("tverrfjell") !== -1 || name.indexOf("rundfjell") !== -1) {
      cid = "kvaloya";
    } else if (cat === "coffee trip" || cat === "coffee_snowshoe" || name.indexOf("coffee") !== -1 || name.indexOf("malangen") !== -1) {
      cid = "malangen";
    } else if (cat === "lyngen fjord tour" || name.indexOf("lyngen") !== -1 || name.indexOf("fjord") !== -1) {
      cid = "lyngen";
    } else if (
      cat === "ski trip" ||
      cat === "ski" ||
      cat === "snowshoe trip" ||
      cat === "easy_snowshoe" ||
      name.indexOf("storelva") !== -1 ||
      name.indexOf("ski") !== -1 ||
      name.indexOf("snowshoe") !== -1
    ) {
      cid = "storelva";
    }
    if (cid && list.indexOf(cid) === -1) {
      list.push(cid);
    }
  }
  return list;
}

function checkAndSendVegvesenRoadNotifications() {
  var now = new Date();
  var osloHour = parseInt(Utilities.formatDate(now, "Europe/Oslo", "H"), 10);
  var osloMinute = parseInt(Utilities.formatDate(now, "Europe/Oslo", "m"), 10);
  var osloMinutes = osloHour * 60 + osloMinute;
  // Strictly send road alerts only between 08:00 and 18:30 Oslo time (ending at evening schedule dispatch)
  if (osloMinutes < 8 * 60 || osloMinutes > 18 * 60 + 30) return;

  var guidesMap = v2CollectUniqueSubscribedGuides();
  var guideKeys = Object.keys(guidesMap);
  if (guideKeys.length === 0) return;

  var currUrgent = v2FetchAndParseVegvesenUrgentAlerts();
  if (!currUrgent) return;

  var prevState = loadJsonPropObject(ROAD_ALERT_STATE_PROP_KEY);
  var todayIso = Utilities.formatDate(now, "Europe/Oslo", "yyyy-MM-dd");

  // First run: seed baseline state cleanly without spamming pre-existing notices
  if (!prevState.initialized || !prevState.activeByCorridor) {
    saveJsonPropObject(ROAD_ALERT_STATE_PROP_KEY, {
      initialized: true,
      updatedAt: now.toISOString(),
      activeByCorridor: currUrgent
    });
    Logger.log("Vegvesen Road Status baseline initialized.");
    return;
  }

  var prevByCorridor = prevState.activeByCorridor || {};
  var eventsToNotify = []; // { corridor, type: 'alert'|'reopened', item? }

  for (var c = 0; c < VEGVESEN_ROAD_CORRIDORS.length; c++) {
    var corridor = VEGVESEN_ROAD_CORRIDORS[c];
    var cid = corridor.id;
    var prevMap = prevByCorridor[cid] || {};
    var currMap = currUrgent[cid] || {};

    var currIds = Object.keys(currMap);
    for (var i = 0; i < currIds.length; i++) {
      var sid = currIds[i];
      var currItem = currMap[sid];
      var prevItem = prevMap[sid];
      var isNew = !prevItem;
      var isEscalated = Boolean(prevItem && prevItem.level === "warning" && currItem.level === "critical");
      if (isNew || isEscalated) {
        eventsToNotify.push({
          corridor: corridor,
          type: "alert",
          item: currItem
        });
      }
    }

    // Check if a previously critical closure/convoy/ferry cancellation cleared and route is now clear of critical blocks
    var hadPrevCritical = Object.keys(prevMap).some(function(k) { return prevMap[k] && prevMap[k].level === "critical"; });
    var hasCurrCritical = currIds.some(function(k) { return currMap[k] && currMap[k].level === "critical"; });
    if (hadPrevCritical && !hasCurrCritical) {
      eventsToNotify.push({
        corridor: corridor,
        type: "reopened"
      });
    }
  }

  // Save updated state right away
  saveJsonPropObject(ROAD_ALERT_STATE_PROP_KEY, {
    initialized: true,
    updatedAt: now.toISOString(),
    activeByCorridor: currUrgent
  });

  if (eventsToNotify.length === 0) return;

  var allPrefs = loadJsonPropObject(ROAD_ALERT_PREFS_PROP_KEY);
  var bundle = v2LoadSheetBundle();
  var monthIdx = parseInt(Utilities.formatDate(now, "Europe/Oslo", "M"), 10) - 1;
  var dayNum = parseInt(Utilities.formatDate(now, "Europe/Oslo", "d"), 10);
  var rowIdx = bundle ? pushFindRowForOsloDate(bundle.values, MONTH_NAMES[monthIdx] || "", dayNum) : -1;

  var assignedCorridorsByGuide = {};
  if (bundle && rowIdx !== -1) {
    for (var g = 0; g < guideKeys.length; g++) {
      var init = guideKeys[g];
      var gState = v2ExtractRichGuideDayState(
        bundle.values,
        bundle.notes,
        bundle.backgrounds,
        bundle.fontLines,
        bundle.commentsByRowCol,
        rowIdx,
        bundle.values[1] || [],
        guidesMap[init]
      );
      assignedCorridorsByGuide[init] = v2CorridorsForGuideDayState(gState);
    }
  }

  var totalSent = 0;
  for (var e = 0; e < eventsToNotify.length; e++) {
    var ev = eventsToNotify[e];
    var targetCid = ev.corridor.id;
    var title = "";
    var body = "";

    if (ev.type === "reopened") {
      title = "Route Reopened · " + ev.corridor.shortLabel;
      body = ev.corridor.title + " is open again on Statens vegvesen.";
    } else {
      title = ev.item.badge + " · " + ev.corridor.shortLabel;
      var openPrefix = (ev.item.category === "open_incident" && ev.item.isRoadOpen) ? "Open road · " : "";
      var rawBody = openPrefix + ev.item.loc + (ev.item.desc ? ": " + ev.item.desc : "");
      body = rawBody.length > 220 ? (rawBody.slice(0, 219) + "…") : rawBody;
    }

    for (var gk = 0; gk < guideKeys.length; gk++) {
      var initials = guideKeys[gk];
      var prefs = v2GetGuideRoadAlertPrefs(allPrefs, initials);
      var manualMatch = prefs.manualCorridors.indexOf(targetCid) !== -1;
      var autoList = assignedCorridorsByGuide[initials] || [];
      var autoMatch = prefs.autoAssignedTour && autoList.indexOf(targetCid) !== -1;
      if (!manualMatch && !autoMatch) continue;
      if (ev.type === "alert" && ev.item.category === "open_incident" && !prefs.includeOpenRoadIncidents) {
        continue;
      }

      var res = v2SendPushToGuideInitials(
        initials,
        title,
        body,
        "road_status",
        todayIso,
        { corridorId: targetCid }
      );
      if (res.expoSent > 0 || res.webSent > 0) {
        totalSent++;
      }
    }
  }

  if (totalSent > 0) {
    Logger.log("Sent " + totalSent + " Vegvesen road alert notification(s).");
  }
}

/**
 * Run ONCE in Apps Script Editor (or via setupAllV2Triggers) to start 5-minute
 * Statens vegvesen road status monitoring (active strictly 08:00-18:30 Oslo time).
 */
function setupVegvesenRoadTrigger() {
  var existing = ScriptApp.getProjectTriggers();
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].getHandlerFunction() === "checkAndSendVegvesenRoadNotifications") {
      ScriptApp.deleteTrigger(existing[i]);
    }
  }
  ScriptApp.newTrigger("checkAndSendVegvesenRoadNotifications")
    .timeBased()
    .everyMinutes(5)
    .create();
  Logger.log("5-minute Statens vegvesen Road Status trigger created (active 08:00-18:30 Oslo time).");
}

/**
 * Manual test helper in Apps Script Editor: fetches live Statens vegvesen alerts
 * and logs current urgent conditions + guide notification routing without sending push.
 */
function testVegvesenRoadStatusNow() {
  var urgent = v2FetchAndParseVegvesenUrgentAlerts();
  Logger.log("Live Vegvesen urgent alerts by corridor:\n" + JSON.stringify(urgent, null, 2));
  var allPrefs = loadJsonPropObject(ROAD_ALERT_PREFS_PROP_KEY);
  Logger.log("Saved guide road alert preferences:\n" + JSON.stringify(allPrefs, null, 2));
}

/**
 * Fast full-season schedule endpoint for the desktop /stats dashboard.
 * Returns all rows of the selected tab (up to 400 rows) in compact v2 sparse format
 * (values, backgrounds, strikethrough only — skipping slow comments and notes).
 * Supports optional ?tab=<sheetName> and ?force=1.
 */
function handleGetFullSeason(params) {
  var FULL_SEASON_MAX_ROWS = 400;
  var FULL_SEASON_CACHE_TTL_SEC = 120;

  var requestedTab = String((params && params.tab) || "").trim();
  var forceRefresh = String((params && params.force) || "") === "1";
  var cacheKey = "full_season_v1_" + computeMd5Hex(requestedTab || "__first__").substring(0, 12);

  if (!forceRefresh) {
    var cached = getChunkedScriptCache(cacheKey);
    if (cached) {
      var cachedJson = readChunkedScriptCachePayload(cacheKey, cached.meta, cached.cache);
      if (cachedJson) {
        return ContentService
          .createTextOutput(cachedJson)
          .setMimeType(ContentService.MimeType.JSON);
      }
    }
  }

  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var allSheets = ss.getSheets();
  var availableTabs = [];
  for (var si = 0; si < allSheets.length; si++) {
    var sh = allSheets[si];
    if (!sh.isSheetHidden()) {
      availableTabs.push(sh.getName());
    }
  }

  var sheet = requestedTab ? ss.getSheetByName(requestedTab) : null;
  if (!sheet) {
    sheet = allSheets[0];
  }
  if (!sheet) {
    throw new Error("Sheet not found in spreadsheet.");
  }

  var tabName = sheet.getName();
  var lastRow = Math.min(sheet.getLastRow(), FULL_SEASON_MAX_ROWS);
  var lastCol = Math.min(sheet.getLastColumn(), MAX_COLS);
  var styleLastCol = Math.min(lastCol, STYLE_MAX_COLS);

  var values = [];
  var backgrounds = [];
  var fontLines = [];

  if (lastRow > 0 && lastCol > 0) {
    values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    var styleRange = sheet.getRange(1, 1, lastRow, styleLastCol);
    fontLines = styleRange.getFontLines();
    backgrounds = styleRange.getBackgrounds();
  }

  var compactRows = [];
  for (var r = 0; r < values.length; r++) {
    var vRow = values[r] || [];
    var bRow = backgrounds[r] || [];
    var fRow = fontLines[r] || [];

    var sparseV = {};
    var sparseB = {};
    var strikeCols = [];
    var hasB = false;

    for (var c = 0; c < lastCol; c++) {
      var vVal = vRow[c];
      if (vVal !== "" && vVal !== null && vVal !== undefined) {
        var vStr = vVal instanceof Date
          ? Utilities.formatDate(vVal, "Europe/Oslo", "yyyy-MM-dd")
          : String(vVal);
        if (vStr.length > 0) sparseV[c] = vStr;
      }

      if (c < styleLastCol) {
        var bStr = String(bRow[c] || "").trim().toLowerCase();
        if (bStr.length > 0 && bStr !== "#ffffff" && bStr !== "#fff") {
          sparseB[c] = bStr;
          hasB = true;
        }
        var fStr = String(fRow[c] || "").toLowerCase();
        if (fStr.indexOf("line-through") !== -1) {
          strikeCols.push(c);
        }
      }
    }

    var rowObj = { v: sparseV };
    if (hasB) rowObj.b = sparseB;
    if (strikeCols.length > 0) rowObj.f = strikeCols;
    compactRows.push(rowObj);
  }

  var payloadJson = JSON.stringify({
    status: "success",
    format: "v2",
    tabUsed: tabName,
    availableTabs: availableTabs,
    totalRows: lastRow,
    totalColumns: lastCol,
    rows: compactRows
  });

  putChunkedScriptCache(cacheKey, payloadJson, "", FULL_SEASON_CACHE_TTL_SEC);

  return ContentService
    .createTextOutput(payloadJson)
    .setMimeType(ContentService.MimeType.JSON);
}
