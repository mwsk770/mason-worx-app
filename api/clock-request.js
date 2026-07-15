const { ADMIN_EMAIL, createClockRequest, listClockRequests, signRequestId, formatTime } = require('./_lib/clock');
const { sendEmail } = require('./_lib/email');

function getBaseUrl(req) {
    if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, '');
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const proto = req.headers['x-forwarded-proto'] || 'https';
    return `${proto}://${host}`;
}

function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function buildAdminEmail(request, baseUrl) {
    const token = signRequestId(request.id);
    const actionUrl = (action) => `${baseUrl}/api/clock-request-action?id=${encodeURIComponent(request.id)}&token=${token}&action=${action}`;
    const mapsUrl = request.latitude && request.longitude
        ? `https://www.google.com/maps?q=${request.latitude},${request.longitude}` : null;

    const subject = `Clock ${request.type.toUpperCase()} request from ${request.name || request.email} — ${formatTime(request.requestedTime)}`;

    const text = [
        `${request.name || request.email} is requesting a CLOCK ${request.type.toUpperCase()}.`,
        ``,
        `Request ID: ${request.id}`,
        `Requested time: ${formatTime(request.requestedTime)}`,
        `Location when requested: ${mapsUrl || 'not captured'}`,
        `Job location written in: ${request.jobLocation || 'none (assigned job)'}`,
        `Notes: ${request.notes || 'none'}`,
        ``,
        `Approve: ${actionUrl('approve')}`,
        `Decline: ${actionUrl('deny')}`,
        `Adjust time/job: ${actionUrl('review')}`,
        ``,
        `You can also reply to this email in plain English (e.g. "approve but make it 7am and put it on the Oak Ave job") and the AI assistant will handle it, or ask the AI assistant on your dashboard.`
    ].join('\n');

    const html = `
        <div style="font-family:Arial,sans-serif;max-width:560px">
            <h2 style="margin:0 0 4px">Clock ${escapeHtml(request.type.toUpperCase())} request</h2>
            <p style="margin:0 0 16px;color:#555">from <strong>${escapeHtml(request.name || request.email)}</strong></p>
            <table style="border-collapse:collapse;width:100%;margin-bottom:16px">
                <tr><td style="padding:6px 8px;border:1px solid #ddd;color:#666">Request ID</td><td style="padding:6px 8px;border:1px solid #ddd">${escapeHtml(request.id)}</td></tr>
                <tr><td style="padding:6px 8px;border:1px solid #ddd;color:#666">Requested time</td><td style="padding:6px 8px;border:1px solid #ddd"><strong>${escapeHtml(formatTime(request.requestedTime))}</strong></td></tr>
                <tr><td style="padding:6px 8px;border:1px solid #ddd;color:#666">Their location</td><td style="padding:6px 8px;border:1px solid #ddd">${mapsUrl ? `<a href="${mapsUrl}">View on Google Maps</a> (${escapeHtml(request.latitude)}, ${escapeHtml(request.longitude)})` : 'not captured'}</td></tr>
                <tr><td style="padding:6px 8px;border:1px solid #ddd;color:#666">Job location written in</td><td style="padding:6px 8px;border:1px solid #ddd">${escapeHtml(request.jobLocation) || '<em>none (assigned job)</em>'}</td></tr>
                <tr><td style="padding:6px 8px;border:1px solid #ddd;color:#666">Notes</td><td style="padding:6px 8px;border:1px solid #ddd">${escapeHtml(request.notes) || '<em>none</em>'}</td></tr>
            </table>
            <p>
                <a href="${actionUrl('approve')}" style="background:#2e7d32;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold;margin-right:8px">Approve</a>
                <a href="${actionUrl('deny')}" style="background:#c62828;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold;margin-right:8px">Decline</a>
                <a href="${actionUrl('review')}" style="background:#f39c12;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold">Adjust time / job</a>
            </p>
            <p style="color:#777;font-size:13px">You can also reply to this email in plain English (e.g. "approve but make it 7am and put it on the Oak Ave job") and the AI assistant will handle it, or use the AI assistant on your dashboard.</p>
        </div>`;

    return { subject, text, html };
}

module.exports = async (req, res) => {
    try {
        if (req.method === 'GET') {
            // List requests, e.g. /api/clock-request?status=Pending
            const status = req.query && req.query.status ? req.query.status : null;
            const requests = await listClockRequests(status === 'All' ? null : status);
            return res.status(200).json({ requests });
        }

        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed. Use POST to create or GET to list.' });
        }

        const { email, name, type, requestedTime, latitude, longitude, jobLocation, notes } = req.body || {};
        if (!email || !type) {
            return res.status(400).json({ error: 'Missing required fields: email and type ("in" or "out").' });
        }

        const request = await createClockRequest({
            email, name, type, requestedTime, latitude, longitude, jobLocation, notes
        });

        const { subject, text, html } = buildAdminEmail(request, getBaseUrl(req));
        const emailResult = await sendEmail({ to: ADMIN_EMAIL, subject, text, html });

        res.status(200).json({
            success: true,
            request,
            emailSent: emailResult.sent,
            emailError: emailResult.error || null
        });
    } catch (error) {
        console.error('Error handling clock request:', error.message);
        res.status(500).json({ error: error.message });
    }
};
