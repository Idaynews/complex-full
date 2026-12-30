import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSafeSmtpHost,
  getEmailDeliveryStatus,
  isSmtpAvailable,
  sendSmtpTestEmail,
} from '../server/services/mailer.ts';

function restoreEnv(snapshot: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(snapshot)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

test('getEmailDeliveryStatus reports none, smtp, edge-relay, and both accurately', () => {
  const prev = {
    url: process.env.EMAIL_RELAY_URL,
    secret: process.env.EMAIL_RELAY_SIGNING_SECRET,
    host: process.env.SMTP_HOST,
  };
  delete process.env.EMAIL_RELAY_URL;
  delete process.env.EMAIL_RELAY_SIGNING_SECRET;
  delete process.env.SMTP_HOST;

  try {
    assert.deepEqual(getEmailDeliveryStatus(), {
      mode: 'AUTO',
      relay: { urlConfigured: false, secretConfigured: false, configured: false },
      smtpConfigured: false,
      configured: false,
      source: 'none',
    });

    const smtpOnly = getEmailDeliveryStatus({ host: 'smtp-relay.brevo.com', port: 587 });
    assert.equal(smtpOnly.source, 'smtp');
    assert.equal(smtpOnly.configured, true);
    assert.equal(isSmtpAvailable({ host: 'smtp-relay.brevo.com', port: 587 }), true);
    assert.equal(
      isSmtpAvailable({ transportMode: 'RESEND_RELAY', host: 'smtp-relay.brevo.com', port: 587 }),
      false,
    );

    process.env.EMAIL_RELAY_URL = 'https://mail-relay.example.invalid/functions/v1/restomax-mailer';
    process.env.EMAIL_RELAY_SIGNING_SECRET = 'unit-test-secret-only';

    const relayOnly = getEmailDeliveryStatus();
    assert.equal(relayOnly.source, 'edge-relay');
    assert.equal(relayOnly.configured, true);
    assert.equal(isSmtpAvailable({ transportMode: 'SMTP' }), false);

    const both = getEmailDeliveryStatus({
      transportMode: 'AUTO',
      host: 'smtp.mailgun.org',
      port: 587,
    });
    assert.equal(both.source, 'both');
    assert.equal(both.configured, true);
  } finally {
    restoreEnv({
      EMAIL_RELAY_URL: prev.url,
      EMAIL_RELAY_SIGNING_SECRET: prev.secret,
      SMTP_HOST: prev.host,
    });
  }
});

test('assertSafeSmtpHost blocks loopback, metadata, private, and internal hosts', async () => {
  await assert.rejects(() => assertSafeSmtpHost('127.0.0.1'), /refusé/i);
  await assert.rejects(() => assertSafeSmtpHost('localhost'), /refusé/i);
  await assert.rejects(() => assertSafeSmtpHost('169.254.169.254'), /refusé/i);
  await assert.rejects(() => assertSafeSmtpHost('10.0.0.5'), /refusé/i);
  await assert.rejects(() => assertSafeSmtpHost('192.168.1.25'), /refusé/i);
  await assert.rejects(() => assertSafeSmtpHost('mail.internal'), /refusé/i);
});

test('sendSmtpTestEmail rejects disallowed SMTP hosts without exposing password', async () => {
  const prev = {
    url: process.env.EMAIL_RELAY_URL,
    secret: process.env.EMAIL_RELAY_SIGNING_SECRET,
    host: process.env.SMTP_HOST,
  };
  delete process.env.EMAIL_RELAY_URL;
  delete process.env.EMAIL_RELAY_SIGNING_SECRET;
  delete process.env.SMTP_HOST;

  try {
    const result = await sendSmtpTestEmail({
      restaurantName: 'RestoMAX Universal',
      recipients: ['qa@example.com'],
      smtpConfig: {
        transportMode: 'SMTP',
        host: '127.0.0.1',
        port: 587,
        user: 'admin@example.com',
        pass: 'SuperSecretSmtpPass!',
      },
    });
    assert.equal(result.dispatched, false);
    assert.equal(result.status, 'QUEUED_NO_SMTP');
    assert.doesNotMatch(result.errorMessage || '', /SuperSecretSmtpPass!/);
  } finally {
    restoreEnv({
      EMAIL_RELAY_URL: prev.url,
      EMAIL_RELAY_SIGNING_SECRET: prev.secret,
      SMTP_HOST: prev.host,
    });
  }
});

test('AUTO mode falls back cleanly to universal SMTP when Resend relay fails', async () => {
  const prev = {
    url: process.env.EMAIL_RELAY_URL,
    secret: process.env.EMAIL_RELAY_SIGNING_SECRET,
    fetch: globalThis.fetch,
  };
  process.env.EMAIL_RELAY_URL = 'https://mail-relay.example.invalid/functions/v1/restomax-mailer';
  process.env.EMAIL_RELAY_SIGNING_SECRET = 'unit-test-relay-secret';
  let relayCalled = false;
  globalThis.fetch = (async () => {
    relayCalled = true;
    return Response.json({ error: 'Relay temporarily down.' }, { status: 502 });
  }) as typeof fetch;

  try {
    // Pass a disallowed loopback host only to avoid opening a real socket in unit tests:
    // verify relay was attempted first; when relay fails and SMTP is configured, errors
    // surface combined without leaking secrets.
    const result = await sendSmtpTestEmail({
      restaurantName: 'RestoMAX Failover',
      recipients: ['qa@example.com'],
      smtpConfig: {
        transportMode: 'AUTO',
        host: 'smtp.invalid',
        port: 587,
        user: 'u@example.com',
        pass: 'DoNotLeakThisPassword',
      },
    });
    assert.equal(relayCalled, true);
    assert.equal(result.dispatched, false);
    assert.equal(result.status, 'FAILED');
    assert.equal(result.transportUsed, 'SMTP');
    assert.match(result.errorMessage || '', /HTTP 502/);
    assert.match(result.errorMessage || '', /Repli/);
    assert.doesNotMatch(result.errorMessage || '', /DoNotLeakThisPassword/);
    assert.doesNotMatch(result.errorMessage || '', /unit-test-relay-secret/);
  } finally {
    restoreEnv({
      EMAIL_RELAY_URL: prev.url,
      EMAIL_RELAY_SIGNING_SECRET: prev.secret,
    });
    globalThis.fetch = prev.fetch;
  }
});
