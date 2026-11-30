import assert from 'node:assert/strict';
import test from 'node:test';
import sendRegistrationConfirmation, {
  sendRequestApprovalEmail,
  sendResidentRegistrationVerificationCode
} from './registration-email.js';

const emailJsSettings = [
  'EMAILJS_SERVICE_ID',
  'EMAILJS_TEMPLATE_ID',
  'EMAILJS_PUBLIC_KEY',
  'EMAILJS_PRIVATE_KEY'
];

test('sends approval email through EmailJS with escaped template content', async t => {
  const previousSettings = Object.fromEntries(
    emailJsSettings.map(setting => [setting, process.env[setting]])
  );
  const previousFetch = globalThis.fetch;
  for (const setting of emailJsSettings) {
    process.env[setting] = ` test-${setting.toLowerCase()} `;
  }

  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, body: JSON.parse(options.body) });
    return { ok: true, status: 200 };
  };
  t.after(() => {
    for (const setting of emailJsSettings) {
      if (previousSettings[setting] === undefined) delete process.env[setting];
      else process.env[setting] = previousSettings[setting];
    }
    globalThis.fetch = previousFetch;
  });

  const approvalResult = await sendRequestApprovalEmail({
    email: 'resident@example.com',
    fullName: '<img src=x onerror=alert(1)>',
    docType: 'Clearance',
    controlNo: 'BMS-123'
  });
  assert.deepEqual(approvalResult, { sent: true });

  const registrationResponse = {
    setHeader() {},
    end(body) {
      this.body = body;
    }
  };
  await sendRegistrationConfirmation({
    method: 'POST',
    body: {
      email: 'new-resident@example.com',
      fullName: 'New Resident',
      residentId: 'BMS-456',
      username: 'newresident'
    }
  }, registrationResponse);

  assert.equal(registrationResponse.statusCode, 200);
  assert.deepEqual(JSON.parse(registrationResponse.body), { sent: true });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, 'https://api.emailjs.com/api/v1.0/email/send');
  const approvalRequest = requests[0].body;
  const messageHtml = approvalRequest.template_params.message_html;
  assert.match(messageHtml, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.deepEqual(approvalRequest, {
    service_id: process.env.EMAILJS_SERVICE_ID.trim(),
    template_id: process.env.EMAILJS_TEMPLATE_ID.trim(),
    user_id: process.env.EMAILJS_PUBLIC_KEY.trim(),
    accessToken: process.env.EMAILJS_PRIVATE_KEY.trim(),
    template_params: {
      to_email: 'resident@example.com',
      subject: 'Aprubado na ang iyong request | Barangay Mercedes',
      message_html: messageHtml
    }
  });
  assert.equal(requests[1].body.template_params.to_email, 'new-resident@example.com');
  assert.equal(
    requests[1].body.template_params.subject,
    'Barangay Mercedes registration received'
  );
  assert.match(requests[1].body.template_params.message_html, /BMS-456/);
  assert.match(requests[1].body.template_params.message_html, /awaiting staff identity review/);
  assert.match(requests[1].body.template_params.message_html, /after staff approves/);
});

test('reports non-authentication 403 responses without logging resident data or keys', async t => {
  const previousSettings = Object.fromEntries(
    emailJsSettings.map(setting => [setting, process.env[setting]])
  );
  const previousFetch = globalThis.fetch;
  const previousConsoleError = console.error;
  const logs = [];
  for (const setting of emailJsSettings) {
    process.env[setting] = `test-${setting.toLowerCase()}`;
  }
  globalThis.fetch = async () => ({
    ok: false,
    status: 403,
    text: async () => `Domain blocked for resident@example.com; code 123456; key ${process.env.EMAILJS_PRIVATE_KEY}`
  });
  console.error = (...args) => logs.push(args);
  t.after(() => {
    for (const setting of emailJsSettings) {
      if (previousSettings[setting] === undefined) delete process.env[setting];
      else process.env[setting] = previousSettings[setting];
    }
    globalThis.fetch = previousFetch;
    console.error = previousConsoleError;
  });

  const result = await sendResidentRegistrationVerificationCode({
    email: 'resident@example.com',
    code: '123456'
  });

  assert.deepEqual(result, {
    sent: false,
    statusCode: 502,
    error: 'EmailJS rejected the request. Please try again later or contact the barangay office.'
  });
  const loggedDetails = JSON.stringify(logs);
  assert.match(loggedDetails, /Domain blocked/);
  assert.doesNotMatch(loggedDetails, /resident@example\.com|123456|test-emailjs/);
});
