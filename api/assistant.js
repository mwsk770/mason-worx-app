const { runAssistant } = require('./_lib/assistant');
const { isAdmin } = require('./_lib/clock');

// Dashboard AI assistant. POST { email, message } -> { reply }
module.exports = async (req, res) => {
    try {
        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed. Use POST.' });
        }

        const { email, message } = req.body || {};
        if (!message) {
            return res.status(400).json({ error: 'Missing required field: message.' });
        }

        if (!(await isAdmin(email))) {
            return res.status(403).json({ error: 'Only admins can use the assistant.' });
        }

        const reply = await runAssistant(message, email);
        res.status(200).json({ reply });
    } catch (error) {
        console.error('Error in assistant:', error.message);
        res.status(500).json({ error: error.message });
    }
};
