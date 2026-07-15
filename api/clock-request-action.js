const { verifyToken, findClockRequest, resolveClockRequest, formatTime, ADMIN_EMAIL, TIMEZONE } = require('./_lib/clock');

function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function page(title, body) {
    return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)} — Mason Worx</title>
<style>
    body{font-family:Arial,sans-serif;background:#1a1a1a;color:#e0e0e0;margin:0;padding:20px}
    .card{max-width:520px;margin:40px auto;background:#252525;border-radius:12px;padding:24px}
    h1{font-size:1.3rem;color:#fff;margin-top:0}
    a{color:#f39c12}
    table{border-collapse:collapse;width:100%;margin:12px 0}
    td{padding:6px 8px;border:1px solid #444;font-size:14px}
    td:first-child{color:#999;width:40%}
    input,button{width:100%;padding:10px;margin:6px 0;border-radius:8px;border:1px solid #444;background:#333;color:#e0e0e0;box-sizing:border-box}
    button{background:#f39c12;color:#fff;border:none;font-weight:bold;cursor:pointer}
    .ok{color:#7bc67b}.bad{color:#e57373}
</style></head><body><div class="card">${body}</div></body></html>`;
}

function requestTable(r) {
    const maps = r.latitude && r.longitude
        ? `<a href="https://www.google.com/maps?q=${r.latitude},${r.longitude}" target="_blank">View on map</a>` : 'not captured';
    return `<table>
        <tr><td>Worker</td><td>${escapeHtml(r.name || r.email)}</td></tr>
        <tr><td>Type</td><td>Clock ${escapeHtml(r.type)}</td></tr>
        <tr><td>Requested time</td><td>${escapeHtml(formatTime(r.requestedTime))}</td></tr>
        <tr><td>Their location</td><td>${maps}</td></tr>
        <tr><td>Job written in</td><td>${escapeHtml(r.jobLocation) || '<em>none</em>'}</td></tr>
        <tr><td>Notes</td><td>${escapeHtml(r.notes) || '<em>none</em>'}</td></tr>
        <tr><td>Status</td><td>${escapeHtml(r.status)}</td></tr>
    </table>`;
}

// datetime-local value ("2026-07-15T07:00") has no timezone; treat it as
// TIMEZONE local time and convert to an ISO instant.
function localToIso(value) {
    if (!value) return null;
    const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    if (!m) return null;
    const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    // Offset of TIMEZONE at that moment: what the wall clock there reads for
    // the instant asUtc, minus asUtc itself.
    const wallClock = new Date(new Date(asUtc).toLocaleString('en-US', { timeZone: TIMEZONE }));
    const offset = wallClock.getTime() - asUtc;
    return new Date(asUtc - offset).toISOString();
}

module.exports = async (req, res) => {
    try {
        const params = req.method === 'POST' ? (req.body || {}) : (req.query || {});
        const { id, token, action } = params;

        if (!id || !verifyToken(id, token)) {
            return res.status(403).send(page('Invalid link', '<h1 class="bad">Invalid or expired link</h1><p>This action link is not valid. Use the AI assistant on your dashboard instead.</p>'));
        }

        const request = await findClockRequest(id);
        if (!request) {
            return res.status(404).send(page('Not found', `<h1 class="bad">Request not found</h1><p>Clock request ${escapeHtml(id)} was not found.</p>`));
        }

        // Review screen: approve with adjusted time and/or job.
        if (action === 'review') {
            if (request.status !== 'Pending') {
                return res.status(200).send(page('Already handled', `<h1>Already ${escapeHtml(request.status.toLowerCase())}</h1>${requestTable(request)}`));
            }
            const body = `<h1>Review clock ${escapeHtml(request.type)} request</h1>
                ${requestTable(request)}
                <form method="POST" action="/api/clock-request-action">
                    <input type="hidden" name="id" value="${escapeHtml(id)}">
                    <input type="hidden" name="token" value="${escapeHtml(token)}">
                    <input type="hidden" name="action" value="approve">
                    <label>Adjust time (optional, ${escapeHtml(TIMEZONE)}):</label>
                    <input type="datetime-local" name="adjustedTime">
                    <label>Assign to job (optional — overrides what the worker wrote):</label>
                    <input type="text" name="adjustedJob" placeholder="${escapeHtml(request.jobLocation || 'e.g. MW515 — 458 Oak Ave')}">
                    <label>Note (optional):</label>
                    <input type="text" name="note">
                    <button type="submit">Approve with these settings</button>
                </form>
                <form method="POST" action="/api/clock-request-action">
                    <input type="hidden" name="id" value="${escapeHtml(id)}">
                    <input type="hidden" name="token" value="${escapeHtml(token)}">
                    <input type="hidden" name="action" value="deny">
                    <button type="submit" style="background:#c62828">Decline request</button>
                </form>`;
            return res.status(200).send(page('Review request', body));
        }

        if (action !== 'approve' && action !== 'deny') {
            return res.status(400).send(page('Unknown action', '<h1 class="bad">Unknown action</h1>'));
        }

        const options = { resolvedBy: ADMIN_EMAIL, note: params.note || '' };
        if (action === 'approve') {
            if (params.adjustedTime) options.time = localToIso(params.adjustedTime) || undefined;
            if (params.adjustedJob) options.job = params.adjustedJob;
        }

        const result = await resolveClockRequest(id, action, options);
        if (!result.ok) {
            const r = result.request;
            return res.status(200).send(page('Already handled', `<h1>${escapeHtml(result.error)}</h1>${r ? requestTable(r) : ''}`));
        }

        const r = result.request;
        const heading = action === 'approve'
            ? `<h1 class="ok">Approved ✓</h1><p>Clock ${escapeHtml(r.type)} recorded for <strong>${escapeHtml(r.name || r.email)}</strong> at <strong>${escapeHtml(formatTime(r.finalTime))}</strong>${r.finalJob ? ` on job <strong>${escapeHtml(r.finalJob)}</strong>` : ''}.</p>`
            : `<h1 class="bad">Declined</h1><p>The request from ${escapeHtml(r.name || r.email)} was declined. No time was recorded.</p>`;
        return res.status(200).send(page(action === 'approve' ? 'Approved' : 'Declined', heading + requestTable(r)));
    } catch (error) {
        console.error('Error in clock-request-action:', error.message);
        res.status(500).send(page('Error', `<h1 class="bad">Error</h1><p>${escapeHtml(error.message)}</p>`));
    }
};
