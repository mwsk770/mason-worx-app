const nodemailer = require('nodemailer');

// Uses a Gmail account with an App Password.
// Required env vars: GMAIL_USER, GMAIL_APP_PASSWORD.
function getTransport() {
    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
        return null;
    }
    return nodemailer.createTransport({
        service: 'gmail',
        auth: {
            user: process.env.GMAIL_USER,
            pass: process.env.GMAIL_APP_PASSWORD
        }
    });
}

// Returns { sent: boolean, error?: string } — email failure must never
// block the underlying operation (the request is already saved).
async function sendEmail({ to, subject, text, html }) {
    const transport = getTransport();
    if (!transport) {
        console.warn('Email not sent: GMAIL_USER / GMAIL_APP_PASSWORD not configured.');
        return { sent: false, error: 'Email not configured (set GMAIL_USER and GMAIL_APP_PASSWORD).' };
    }
    try {
        await transport.sendMail({
            from: `"Mason Worx" <${process.env.GMAIL_USER}>`,
            to: to,
            subject: subject,
            text: text,
            html: html
        });
        return { sent: true };
    } catch (error) {
        console.error('Error sending email:', error.message);
        return { sent: false, error: error.message };
    }
}

module.exports = { sendEmail };
