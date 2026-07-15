const { resolveClockRequest, isAdmin } = require('./_lib/clock');

// Approve/deny from the admin dashboard.
// POST { adminEmail, id, action: 'approve'|'deny', time?, job?, note? }
module.exports = async (req, res) => {
    try {
        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed. Use POST.' });
        }

        const { adminEmail, id, action, time, job, note } = req.body || {};
        if (!id || (action !== 'approve' && action !== 'deny')) {
            return res.status(400).json({ error: 'Missing or invalid fields: id and action ("approve" or "deny").' });
        }

        if (!(await isAdmin(adminEmail))) {
            return res.status(403).json({ error: 'Only admins can resolve clock requests.' });
        }

        const result = await resolveClockRequest(id, action, { time, job, note, resolvedBy: adminEmail });
        if (!result.ok) {
            return res.status(409).json({ error: result.error, request: result.request || null });
        }

        res.status(200).json({ success: true, request: result.request });
    } catch (error) {
        console.error('Error in clock-request-resolve:', error.message);
        res.status(500).json({ error: error.message });
    }
};
