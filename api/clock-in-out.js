const { recordTimeEntry, formatTime } = require('./_lib/clock');
const { readRows } = require('./_lib/sheets');

// Direct clock in/out (when it IS working). Records straight to TimeEntries.
module.exports = async (req, res) => {
    try {
        if (req.method === 'GET') {
            // Latest entries for a user: /api/clock-in-out?email=...
            const email = req.query && req.query.email;
            const rows = await readRows('TimeEntries');
            let entries = rows.map(row => ({
                id: row[0] || '', email: row[1] || '', name: row[2] || '',
                type: row[3] || '', time: row[4] || '', job: row[5] || '',
                source: row[6] || '', recordedAt: row[7] || ''
            }));
            if (email) entries = entries.filter(e => e.email.toLowerCase() === String(email).toLowerCase());
            entries = entries.slice(-20).reverse();
            return res.status(200).json({ entries });
        }

        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed.' });
        }

        const { email, name, type, job, latitude, longitude } = req.body || {};
        if (!email || !type) {
            return res.status(400).json({ error: 'Missing required fields: email and type ("in" or "out").' });
        }

        const time = new Date().toISOString();
        await recordTimeEntry({
            email, name,
            type: type === 'out' ? 'out' : 'in',
            time,
            job: job || '',
            source: latitude && longitude ? `app @ ${latitude},${longitude}` : 'app'
        });

        res.status(200).json({ success: true, time, display: formatTime(time) });
    } catch (error) {
        console.error('Error in clock-in-out:', error.message);
        res.status(500).json({ error: error.message });
    }
};
