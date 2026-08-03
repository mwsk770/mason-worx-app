const Anthropic = require('@anthropic-ai/sdk');

module.exports = async (req, res) => {
    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, error: 'Method not allowed. Use POST.' });
    }

    if (!process.env.ANTHROPIC_API_KEY) {
        return res.status(500).json({
            success: false,
            error: 'ANTHROPIC_API_KEY is not set. Add it in the Vercel dashboard under Settings > Environment Variables.'
        });
    }

    try {
        const { leadName, leadEmail, regarding, notes, tone, senderName } = req.body || {};

        if (!notes || !notes.trim()) {
            return res.status(400).json({ success: false, error: 'Please provide notes for the response.' });
        }

        const client = new Anthropic();

        const systemPrompt = `You are an assistant for Mason Worx, a masonry and site work contractor in New Jersey. You turn the owner's rough notes into a polished, professional email reply to a potential lead or client.

Rules:
- Write a complete, ready-to-send email: greeting, body, and sign-off.
- Use only the facts given in the notes. Never invent prices, dates, availability, or commitments that are not in the notes.
- Keep it concise and courteous - a busy contractor's email, not a marketing letter.
- Sign off with the sender's name and "Mason Worx".
- Write a short, specific subject line appropriate for a reply to this lead.`;

        const userPrompt = [
            leadName ? `Lead name: ${leadName}` : null,
            leadEmail ? `Lead email: ${leadEmail}` : null,
            regarding ? `They contacted us about: ${regarding}` : null,
            `Tone: ${tone || 'Professional'}`,
            `Sender (sign-off) name: ${senderName || 'The Mason Worx Team'}`,
            '',
            'My rough notes for the response:',
            notes
        ].filter(v => v !== null).join('\n');

        const response = await client.beta.messages.create({
            model: 'claude-opus-5',
            max_tokens: 8000,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            system: systemPrompt,
            output_config: {
                format: {
                    type: 'json_schema',
                    schema: {
                        type: 'object',
                        properties: {
                            subject: { type: 'string', description: 'Email subject line' },
                            body: { type: 'string', description: 'Full email body, ready to send' }
                        },
                        required: ['subject', 'body'],
                        additionalProperties: false
                    }
                }
            },
            messages: [{ role: 'user', content: userPrompt }]
        });

        if (response.stop_reason === 'refusal') {
            return res.status(422).json({
                success: false,
                error: 'The AI declined to draft this email. Try rewording your notes.'
            });
        }

        const textBlock = response.content.find(block => block.type === 'text');
        if (!textBlock) {
            throw new Error('No text content in AI response.');
        }

        const draft = JSON.parse(textBlock.text);
        return res.status(200).json({ success: true, subject: draft.subject, body: draft.body });
    } catch (error) {
        console.error('Error drafting email:', error);
        return res.status(500).json({ success: false, error: error.message || 'Failed to draft email.' });
    }
};
