const { google } = require('googleapis');

const SPREADSHEET_ID = '1aRcDxUFRK6NVRfT3e1aX_XyOD_iS3WlDv6A1C1S1mIE';

// Headers written to row 1 when a sheet tab is created automatically.
const SHEET_HEADERS = {
    ClockRequests: [
        'ID', 'Created At', 'Email', 'Name', 'Type', 'Requested Time',
        'Latitude', 'Longitude', 'Job Location', 'Notes', 'Status',
        'Resolved By', 'Resolved At', 'Final Time', 'Final Job', 'Admin Note'
    ],
    TimeEntries: [
        'ID', 'Email', 'Name', 'Type', 'Time', 'Job', 'Source', 'Recorded At'
    ]
};

// Last column letter for each managed sheet (matches header length).
const SHEET_LAST_COL = {
    ClockRequests: 'P',
    TimeEntries: 'H'
};

function getSheetsClient() {
    const credentials = JSON.parse(process.env.GOOGLE_SHEETS_CREDENTIALS);
    const auth = new google.auth.GoogleAuth({
        credentials: credentials,
        scopes: ['https://www.googleapis.com/auth/spreadsheets']
    });
    return google.sheets({ version: 'v4', auth });
}

// Creates the sheet tab (with headers) if it does not exist yet.
async function ensureSheet(sheets, title) {
    const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
    const exists = (meta.data.sheets || []).some(s => s.properties.title === title);
    if (exists) return;
    await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        resource: { requests: [{ addSheet: { properties: { title: title } } }] }
    });
    const headers = SHEET_HEADERS[title];
    if (headers) {
        await sheets.spreadsheets.values.update({
            spreadsheetId: SPREADSHEET_ID,
            range: `${title}!A1`,
            valueInputOption: 'RAW',
            resource: { values: [headers] }
        });
    }
}

async function readRows(title) {
    const sheets = getSheetsClient();
    await ensureSheet(sheets, title);
    const lastCol = SHEET_LAST_COL[title] || 'Z';
    const response = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: `${title}!A2:${lastCol}`
    });
    return response.data.values || [];
}

async function appendRow(title, row) {
    const sheets = getSheetsClient();
    await ensureSheet(sheets, title);
    const lastCol = SHEET_LAST_COL[title] || 'Z';
    await sheets.spreadsheets.values.append({
        spreadsheetId: SPREADSHEET_ID,
        range: `${title}!A:${lastCol}`,
        valueInputOption: 'RAW',
        resource: { values: [row] }
    });
}

// rowNumber is the 1-based sheet row (data starts at row 2).
async function updateRow(title, rowNumber, row) {
    const sheets = getSheetsClient();
    const lastCol = SHEET_LAST_COL[title] || 'Z';
    await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${title}!A${rowNumber}:${lastCol}${rowNumber}`,
        valueInputOption: 'RAW',
        resource: { values: [row] }
    });
}

async function readUsers() {
    const sheets = getSheetsClient();
    const response = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range: 'Users!A2:E'
    });
    return (response.data.values || []).map(row => ({
        email: row[0] || '',
        name: row[2] || '',
        role: row[3] || ''
    }));
}

module.exports = { SPREADSHEET_ID, getSheetsClient, ensureSheet, readRows, appendRow, updateRow, readUsers };
