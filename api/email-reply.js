const { runAssistant } = require('./_lib/assistant');
const { ADMIN_EMAIL, isAdmin } = require('./_lib/clock');
const { sendEmail } = require('./_lib/email');

// Inbound email webhook: lets the admin reply to a clock-request email (or
// email the assistant directly) in plain English. Point an inbound-email
// service (e.g. CloudMailin, SendGrid Inbound Parse in JSON mode, Mailgun
// routes) at POST /api/email-reply. Expected fields (JSON or form-encoded):
//   from    - sender email address (may be "Name <addr>")
//   subject - original subject (echoed back on the reply)
//   text    - plain-text body of the email
module.exports = async (req, res) => {
    try {
        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed. Use POST.' });
        }

        const body = req.body || {};
        const rawFrom = body.from || body.sender || body.envelope_from || '';
        const subject = body.subject || 'Clock request';
        const text = body.text || body['body-plain'] || body.plain || '';

        const emailMatch = String(rawFrom).match(/[\w.+-]+@[\w-]+\.[\w.]+/);
        const fromEmail = emailMatch ? emailMatch[0].toLowerCase() : '';

        // Only an admin may drive actions by email.
        if (!fromEmail || !(await isAdmin(fromEmail))) {
            console.warn('Ignoring inbound email from unauthorized sender:', rawFrom);
            return res.status(200).json({ ignored: true });
        }

        // Strip quoted reply history — keep only what the admin typed.
        const cleaned = String(text)
            .split(/\r?\n/)
            .filter(line => !line.startsWith('>'))
            .join('\n')
            .split(/^On .+ wrote:$/m)[0]
            .split(/^-{2,}\s*Original Message/mi)[0]
            .trim();

        if (!cleaned) {
            return res.status(200).json({ ignored: true, reason: 'empty message' });
        }

        // Include the subject so the assistant can match the request the
        // admin is replying about (the subject names the worker and time).
        const message = `The admin replied by email.\nOriginal email subject: "${subject}"\nAdmin's reply: ${cleaned}`;
        const reply = await runAssistant(message, fromEmail);

        await sendEmail({
            to: fromEmail || ADMIN_EMAIL,
            subject: subject.startsWith('Re:') ? subject : `Re: ${subject}`,
            text: reply
        });

        res.status(200).json({ success: true });
    } catch (error) {
        console.error('Error in email-reply:', error.message);
        // Reply 200 so the mail provider does not retry forever.
        res.status(200).json({ error: error.message });
    }
};
