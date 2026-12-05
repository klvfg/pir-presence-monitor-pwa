const SPREADSHEET_ID = "";
const SECRET_TOKEN = ""; // <-- Make sure this matches GOOGLE_SHEETS_DEVICE_TOKEN in config.h
const SHEET_NAME = "Events";

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("Missing postData.contents");
    }

    const data = JSON.parse(e.postData.contents);

    if (data.token !== SECRET_TOKEN) {
      throw new Error("Unauthorized token: " + data.token);
    }

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    let sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
      sheet = ss.insertSheet(SHEET_NAME);
      sheet.appendRow(["Server Time", "Device", "Event", "Event ID"]);
    }

    sheet.appendRow([
      new Date(),
      data.device || "UNKNOWN_DEVICE",
      data.event || "UNKNOWN_EVENT",
      data.event_id || ""
    ]);

    return ContentService.createTextOutput(
      JSON.stringify({ status: "ok" })
    ).setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    console.error("doPost error:", err.stack || err.toString());
    return ContentService.createTextOutput(
      JSON.stringify({ status: "error", message: err.toString() })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet(e) {
  try {
    const token = e && e.parameter ? e.parameter.token : "";
    if (token !== SECRET_TOKEN) {
      return ContentService.createTextOutput(
        JSON.stringify({ status: "error", message: "Unauthorized" })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    const limitParam = e && e.parameter && e.parameter.limit ? parseInt(e.parameter.limit, 10) : 500;
    const limit = isNaN(limitParam) || limitParam <= 0 ? 500 : Math.min(limitParam, 2000);

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) {
      return ContentService.createTextOutput(
        JSON.stringify({ status: "ok", events: [] })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    const lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      return ContentService.createTextOutput(
        JSON.stringify({ status: "ok", events: [] })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    const startRow = Math.max(2, lastRow - limit + 1);
    const numRows = lastRow - startRow + 1;
    const values = sheet.getRange(startRow, 1, numRows, 4).getValues();

    const events = values
      .map((row) => ({
        timestamp: row[0] instanceof Date ? row[0].toISOString() : String(row[0]),
        device: String(row[1] || "UNKNOWN_DEVICE"),
        event: String(row[2] || "UNKNOWN_EVENT"),
        event_id: String(row[3] || "")
      }))
      .reverse();

    return ContentService.createTextOutput(
      JSON.stringify({ status: "ok", events: events })
    ).setMimeType(ContentService.MimeType.JSON);

  } catch (err) {
    console.error("doGet error:", err.stack || err.toString());
    return ContentService.createTextOutput(
      JSON.stringify({ status: "error", message: err.toString() })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

function testManualRow() {
  const mockEvent = {
    postData: {
      contents: JSON.stringify({
        token: SECRET_TOKEN,
        device: "ESP32C3_TEST",
        event: "MANUAL_TEST",
        event_id: "TEST-" + Date.now()
      })
    }
  };
  const res = doPost(mockEvent);
  Logger.log(res.getContent());
}
