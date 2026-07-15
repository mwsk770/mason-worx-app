const Anthropic = require('@anthropic-ai/sdk');
const { betaTool } = require('@anthropic-ai/sdk/helpers/beta/json-schema');
const {
    ADMIN_EMAIL, TIMEZONE, listClockRequests, findClockRequest,
    resolveClockRequest, describeRequest
} = require('./clock');

const SYSTEM_PROMPT = `You are the Mason Worx office assistant for a masonry construction company in New Jersey. You help the owner/admin manage laborer clock in/out requests.

Laborers submit a clock request when the normal clock in isn't working where they are. Each request has: an ID, the worker's name and email, type (clock in or clock out), the requested time, the GPS location they submitted from, an optional job location/address they wrote in, and any notes.

You can list requests and approve, deny, or adjust them using your tools. When approving, the clock in/out is recorded at the requested time unless the admin gives a different time, and to the job address the worker wrote in unless the admin assigns a different job.

Guidelines:
- When asked about open/pending requests, list every pending request with the worker's name, whether it's a clock in or out, the requested time, the address/GPS location they requested from, the job location they wrote in, and their notes. Include the request ID so the admin can reference it.
- When the admin says to approve/deny a request, match it by ID if given, otherwise by worker name (if only one pending request matches). If it's ambiguous, list the matching requests and ask which one.
- The admin can adjust the time ("approve but make it 7am") or assign a different job ("approve and put it on the Oak Ave job") — pass those to the approve tool.
- Times are in the ${TIMEZONE} timezone. When the admin gives a time like "7am", interpret it as today's date in that timezone unless they say otherwise, and pass it as an ISO 8601 string with the correct UTC offset.
- Be concise and practical. Confirm exactly what was done after each action.`;

function buildTools(adminEmail) {
    return [
        betaTool({
            name: 'list_clock_requests',
            description: 'List clock in/out requests from laborers. Call this when the admin asks about open, pending, or past clock requests. Returns each request with ID, worker, type, requested time, GPS location, job location written in, and notes.',
            inputSchema: {
                type: 'object',
                properties: {
                    status: {
                        type: 'string',
                        enum: ['Pending', 'Approved', 'Denied', 'All'],
                        description: 'Filter by status. Use "Pending" for open requests (the default).'
                    }
                }
            },
            run: async (input) => {
                const status = input.status && input.status !== 'All' ? input.status : (input.status === 'All' ? null : 'Pending');
                const requests = await listClockRequests(status);
                if (requests.length === 0) {
                    return status ? `No ${status.toLowerCase()} clock requests.` : 'No clock requests on file.';
                }
                return requests.map(describeRequest).join('\n\n');
            }
        }),
        betaTool({
            name: 'approve_clock_request',
            description: 'Approve a clock in/out request. Records the time entry at the requested time (or an adjusted time) and to the job the worker wrote in (or a different job the admin assigns). Call this when the admin approves a request.',
            inputSchema: {
                type: 'object',
                properties: {
                    id: { type: 'string', description: 'The clock request ID, e.g. CR-ABC123-4F' },
                    time: { type: 'string', description: 'Optional adjusted time as ISO 8601 (with UTC offset). Omit to use the time the worker requested.' },
                    job: { type: 'string', description: 'Optional job name/address to assign the entry to. Omit to use the job location the worker wrote in.' },
                    note: { type: 'string', description: 'Optional note from the admin about this decision.' }
                },
                required: ['id']
            },
            run: async (input) => {
                const result = await resolveClockRequest(input.id, 'approve', {
                    time: input.time, job: input.job, note: input.note, resolvedBy: adminEmail
                });
                if (!result.ok) return result.error;
                return 'Approved and recorded:\n' + describeRequest(result.request);
            }
        }),
        betaTool({
            name: 'deny_clock_request',
            description: 'Deny a clock in/out request. No time entry is recorded. Call this when the admin denies or declines a request.',
            inputSchema: {
                type: 'object',
                properties: {
                    id: { type: 'string', description: 'The clock request ID' },
                    note: { type: 'string', description: 'Optional reason for denying.' }
                },
                required: ['id']
            },
            run: async (input) => {
                const result = await resolveClockRequest(input.id, 'deny', {
                    note: input.note, resolvedBy: adminEmail
                });
                if (!result.ok) return result.error;
                return 'Denied:\n' + describeRequest(result.request);
            }
        }),
        betaTool({
            name: 'get_clock_request',
            description: 'Get full details of one clock request by its ID.',
            inputSchema: {
                type: 'object',
                properties: {
                    id: { type: 'string', description: 'The clock request ID' }
                },
                required: ['id']
            },
            run: async (input) => {
                const request = await findClockRequest(input.id);
                return request ? describeRequest(request) : `Clock request ${input.id} not found.`;
            }
        })
    ];
}

// Runs one admin message through Claude with the clock-request tools and
// returns the assistant's final text reply.
async function runAssistant(message, adminEmail) {
    if (!process.env.ANTHROPIC_API_KEY) {
        throw new Error('AI assistant not configured: set the ANTHROPIC_API_KEY environment variable.');
    }
    const client = new Anthropic();
    const now = new Date().toLocaleString('en-US', { timeZone: TIMEZONE, dateStyle: 'full', timeStyle: 'short' });

    const finalMessage = await client.beta.messages.toolRunner({
        model: 'claude-opus-4-8',
        max_tokens: 4096,
        thinking: { type: 'adaptive' },
        system: SYSTEM_PROMPT + `\n\nCurrent date/time (${TIMEZONE}): ${now}. You are speaking with the admin (${adminEmail || ADMIN_EMAIL}).`,
        tools: buildTools(adminEmail || ADMIN_EMAIL),
        messages: [{ role: 'user', content: message }]
    });

    return finalMessage.content
        .filter(block => block.type === 'text')
        .map(block => block.text)
        .join('\n')
        .trim() || 'Done.';
}

module.exports = { runAssistant };
