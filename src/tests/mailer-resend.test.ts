import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { sendSmtpTestEmail } from '../server/services/mailer.ts';

function expectedSignature(timestamp: string, body: string, rootSecret: string): string {
  const derived = createHmac('sha256', rootSecret)
    .update('restomax-edge-mailer:v1')
    .digest();
  return createHmac('sha256', derived)
    .update(`${timestamp}.${body}`)
    .digest('hex');
}

test('transactional email is sent through the signed Edge relay', async () => {
  const previous = {
    appKey: process.env.EMAIL_RELAY_SIGNING_SECRET,
    relayUrl: process.env.EMAIL_RELAY_URL,
    databaseUrl: process.env.DATABASE_URL,
    apiKey: process.env.RESEND_API_KEY,
    smtpPass: process.env.SMTP_PASS,
    resendFrom: process.env.RESEND_FROM,
    smtpFrom: process.env.SMTP_FROM,
    fetch: globalThis.fetch,
  };

  process.env.EMAIL_RELAY_SIGNING_SECRET = 'unit-test-mailer-signing-root';
  process.env.EMAIL_RELAY_URL = 'https://mail-relay.example.invalid/functions/v1/restomax-mailer';
  delete process.env.RESEND_API_KEY;
  delete process.env.SMTP_PASS;
  process.env.RESEND_FROM = 'RestoMAX <no-reply@example.com>';

  let requestUrl = '';
  let requestInit: RequestInit | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requestUrl = String(input);
    requestInit = init;
    return Response.json({ id: 'email_test_123' }, { status: 200 });
  }) as typeof fetch;

  try {
    const result = await sendSmtpTestEmail({
      restaurantName: 'RestoMAX test',
      recipients: ['qa@example.com'],
    });

    assert.equal(result.dispatched, true);
    assert.equal(result.status, 'SENT');
    assert.equal(requestUrl, 'https://mail-relay.example.invalid/functions/v1/restomax-mailer');
    assert.equal(requestInit?.method, 'POST');
    const headers = new Headers(requestInit?.headers);
    const timestamp = headers.get('x-restomax-timestamp') || '';
    const signature = headers.get('x-restomax-signature') || '';
    const body = String(requestInit?.body);
    assert.match(timestamp, /^\d{13}$/);
    assert.equal(signature, expectedSignature(timestamp, body, 'unit-test-mailer-signing-root'));
    const payload = JSON.parse(body);
    assert.equal(payload.from, 'RestoMAX <no-reply@example.com>');
    assert.deepEqual(payload.to, ['qa@example.com']);
    assert.match(payload.subject, /Test e-mail réussi/);
    assert.equal(headers.has('authorization'), false);
  } finally {
    if (previous.appKey === undefined) delete process.env.EMAIL_RELAY_SIGNING_SECRET;
    else process.env.EMAIL_RELAY_SIGNING_SECRET = previous.appKey;
    if (previous.relayUrl === undefined) delete process.env.EMAIL_RELAY_URL;
    else process.env.EMAIL_RELAY_URL = previous.relayUrl;
    if (previous.databaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous.databaseUrl;
    if (previous.apiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = previous.apiKey;
    if (previous.smtpPass === undefined) delete process.env.SMTP_PASS;
    else process.env.SMTP_PASS = previous.smtpPass;
    if (previous.resendFrom === undefined) delete process.env.RESEND_FROM;
    else process.env.RESEND_FROM = previous.resendFrom;
    if (previous.smtpFrom === undefined) delete process.env.SMTP_FROM;
    else process.env.SMTP_FROM = previous.smtpFrom;
    globalThis.fetch = previous.fetch;
  }
});

test('relay errors are surfaced without exposing signing material', async () => {
  const previousAppKey = process.env.EMAIL_RELAY_SIGNING_SECRET;
  const previousUrl = process.env.EMAIL_RELAY_URL;
  const previousFetch = globalThis.fetch;
  process.env.EMAIL_RELAY_SIGNING_SECRET = 'unit-test-mailer-signing-root';
  process.env.EMAIL_RELAY_URL = 'https://mail-relay.example.invalid/functions/v1/restomax-mailer';
  globalThis.fetch = (async () =>
    Response.json({ error: 'Resend delivery failed.' }, { status: 502 })) as typeof fetch;

  try {
    const result = await sendSmtpTestEmail({
      restaurantName: 'RestoMAX test',
      recipients: ['qa@example.com'],
    });
    assert.equal(result.dispatched, false);
    assert.equal(result.status, 'FAILED');
    assert.match(result.errorMessage || '', /HTTP 502/);
    assert.doesNotMatch(result.errorMessage || '', /unit-test-mailer-signing-root/);
  } finally {
    if (previousAppKey === undefined) delete process.env.EMAIL_RELAY_SIGNING_SECRET;
    else process.env.EMAIL_RELAY_SIGNING_SECRET = previousAppKey;
    if (previousUrl === undefined) delete process.env.EMAIL_RELAY_URL;
    else process.env.EMAIL_RELAY_URL = previousUrl;
    globalThis.fetch = previousFetch;
  }
});
