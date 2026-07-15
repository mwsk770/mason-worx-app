const crypto = require('crypto');
const { readRows, appendRow, updateRow, readUsers } = require('./sheets');

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'sendykantor@gmail.com';
const TIMEZONE = process.env.APP_TIMEZONE || 'America/New_York';

// Secret for signing approve/deny links in emails. Falls back to a value
// derived from the Google credentials so the app works without extra setup.
function getSecret() {
    if (process.env.CLOCK_SECRET) return process.env.CLOCK_SECRET;
    return crypto.createHash('sha256')
        .update('clock-secret:' + (process.env.GOOGLE_SHEETS_CREDENTIALS || 'dev'))
        .digest('hex');
}

function signRequestId(id) {
    return crypto.createHmac('sha256', getSecret()).update(String(id)).digest('hex').slice(0, 32);
}

function verifyToken(id, token) {
    const expected = signRequestId(id);
    try {
        return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(token || '')));
    } catch (e) {
        return false;
    }
}

function formatTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleString('en-US', {
        timeZone: TIMEZONE,
        month: 'short', day: 'numeric', year: 'numeric',
        hour: 'numeric', minute: '2-digit'
    });
}

// Row layout: A:P — see SHEET_HEADERS.ClockRequests in sheets.js
function rowToRequest(row, index) {
    return {
        id: row[0] || '',
        createdAt: row[1] || '',
        email: row[2] || '',
        name: row[3] || '',
        type: row[4] || '',
        requestedTime: row[5] || '',
        latitude: row[6] || '',
        longitude: row[7] || '',
        jobLocation: row[8] || '',
        notes: row[9] || '',
        status: row[10] || 'Pending',
        resolvedBy: row[11] || '',
        resolvedAt: row[12] || '',
        finalTime: row[13] || '',
        finalJob: row[14] || '',
        adminNote: row[15] || '',
        rowNumber: index + 2 // data starts at sheet row 2
    };
}

function requestToRow(r) {
    return [
        r.id, r.createdAt, r.email, r.name, r.type, r.requestedTime,
        r.latitude, r.longitude, r.jobLocation, r.notes, r.status,
        r.resolvedBy, r.resolvedAt, r.finalTime, r.finalJob, r.adminNote
    ];
}

async function createClockRequest(data) {
    const id = 'CR-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase();
    const request = {
        id: id,
        createdAt: new Date().toISOString(),
        email: data.email || '',
        name: data.name || '',
        type: data.type === 'out' ? 'out' : 'in',
        requestedTime: data.requestedTime || new Date().toISOString(),
        latitude: data.latitude != null ? String(data.latitude) : '',
        longitude: data.longitude != null ? String(data.longitude) : '',
        jobLocation: data.jobLocation || '',
        notes: data.notes || '',
        status: 'Pending',
        resolvedBy: '', resolvedAt: '', finalTime: '', finalJob: '', adminNote: ''
    };
    await appendRow('ClockRequests', requestToRow(request));
    return request;
}

async function listClockRequests(status) {
    const rows = await readRows('ClockRequests');
    let requests = rows.map(rowToRequest).filter(r => r.id);
    if (status) {
        requests = requests.filter(r => (r.status || '').toLowerCase() === status.toLowerCase());
    }
    return requests;
}

async function findClockRequest(id) {
    const rows = await readRows('ClockRequests');
    const requests = rows.map(rowToRequest);
    return requests.find(r => r.id === id) || null;
}

async function recordTimeEntry(entry) {
    await appendRow('TimeEntries', [
        'TE-' + Date.now().toString(36).toUpperCase(),
        entry.email || '', entry.name || '', entry.type || '',
        entry.time || new Date().toISOString(), entry.job || '',
        entry.source || 'app', new Date().toISOString()
    ]);
}

// action: 'approve' | 'deny'. options: { time, job, note, resolvedBy }
async function resolveClockRequest(id, action, options) {
    options = options || {};
    const request = await findClockRequest(id);
    if (!request) return { ok: false, error: `Clock request ${id} not found.` };
    if (request.status !== 'Pending') {
        return { ok: false, error: `Clock request ${id} was already ${request.status.toLowerCase()} — no changes made.`, request };
    }

    request.status = action === 'approve' ? 'Approved' : 'Denied';
    request.resolvedBy = options.resolvedBy || ADMIN_EMAIL;
    request.resolvedAt = new Date().toISOString();
    request.adminNote = options.note || '';

    if (action === 'approve') {
        request.finalTime = options.time || request.requestedTime;
        request.finalJob = options.job || request.jobLocation || '';
        await recordTimeEntry({
            email: request.email,
            name: request.name,
            type: request.type,
            time: request.finalTime,
            job: request.finalJob,
            source: 'clock-request:' + request.id
        });
    }

    await updateRow('ClockRequests', request.rowNumber, requestToRow(request));
    return { ok: true, request };
}

async function isAdmin(email) {
    if (!email) return false;
    if (email.toLowerCase() === ADMIN_EMAIL.toLowerCase()) return true;
    try {
        const users = await readUsers();
        const user = users.find(u => u.email.toLowerCase() === email.toLowerCase());
        return !!user && user.role === 'Admin';
    } catch (e) {
        return false;
    }
}

function describeRequest(r) {
    const lines = [
        `${r.name || r.email} requested a CLOCK ${(r.type || '').toUpperCase()} (${r.id})`,
        `  Requested time: ${formatTime(r.requestedTime)}`,
        `  Submitted at: ${formatTime(r.createdAt)}`,
        `  Location when requested: ${r.latitude && r.longitude ? `${r.latitude}, ${r.longitude} (https://www.google.com/maps?q=${r.latitude},${r.longitude})` : 'not captured'}`,
        `  Job location written in: ${r.jobLocation || 'none (use assigned job)'}`,
        `  Notes: ${r.notes || 'none'}`,
        `  Status: ${r.status}`
    ];
    if (r.status !== 'Pending') {
        lines.push(`  Resolved: ${r.status} by ${r.resolvedBy} at ${formatTime(r.resolvedAt)}${r.finalTime ? `, recorded time ${formatTime(r.finalTime)}` : ''}${r.finalJob ? `, job: ${r.finalJob}` : ''}`);
    }
    return lines.join('\n');
}

module.exports = {
    ADMIN_EMAIL, TIMEZONE,
    signRequestId, verifyToken, formatTime,
    createClockRequest, listClockRequests, findClockRequest,
    resolveClockRequest, recordTimeEntry, isAdmin, describeRequest
};
