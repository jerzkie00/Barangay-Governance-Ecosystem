import './load-env.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const recentConfirmationRequests = new Map();
const emailRateLimitWindow = 60 * 60 * 1000;
const maxEmailRequestsPerHour = 3;
const maxRequestBodySize = 16 * 1024;
const emailJsEndpoint = 'https://api.emailjs.com/api/v1.0/email/send';
let emailJsDeliveryQueue = Promise.resolve();
let lastEmailJsRequestAt = 0;

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request) {
  if (request.body && typeof request.body === 'object') return request.body;

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxRequestBodySize) {
      const error = new Error('Request body is too large.');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Request must contain valid JSON.');
    error.statusCode = 400;
    throw error;
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function isRateLimited(requestMap, email, now) {
  for (const [key, requests] of requestMap) {
    const activeRequests = requests.filter(requestTime => now - requestTime < emailRateLimitWindow);
    if (activeRequests.length) {
      requestMap.set(key, activeRequests);
    } else {
      requestMap.delete(key);
    }
  }

  const key = email.toLowerCase();
  const requests = requestMap.get(key) || [];
  const recentRequests = requests.filter(requestTime => now - requestTime < emailRateLimitWindow);
  if (recentRequests.length >= maxEmailRequestsPerHour) return true;

  recentRequests.push(now);
  requestMap.set(key, recentRequests);
  return false;
}

async function readRegistrationEmailBody(request, response) {
  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    sendJson(response, error.statusCode || 400, { error: error.message });
    return null;
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    sendJson(response, 400, { error: 'Please provide a valid email address.' });
    return null;
  }

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (email.length > 254 || !emailPattern.test(email)) {
    sendJson(response, 400, { error: 'Please enter a valid email address.' });
    return null;
  }

  return { body, email };
}

export function emailServiceConfigurationError() {
  const requiredSettings = [
    'EMAILJS_SERVICE_ID',
    'EMAILJS_TEMPLATE_ID',
    'EMAILJS_PUBLIC_KEY',
    'EMAILJS_PRIVATE_KEY'
  ];
  const missingSettings = requiredSettings.filter(setting => !process.env[setting]?.trim());
  if (missingSettings.length) {
    return `Email delivery is not configured. Add ${missingSettings.join(', ')} in the server environment.`;
  }

  return null;
}

function sanitizeEmailJsResponse(responseBody) {
  let diagnostic = String(responseBody)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const setting of [
    'EMAILJS_SERVICE_ID',
    'EMAILJS_TEMPLATE_ID',
    'EMAILJS_PUBLIC_KEY',
    'EMAILJS_PRIVATE_KEY'
  ]) {
    const value = process.env[setting]?.trim();
    if (value) diagnostic = diagnostic.split(value).join('[redacted]');
  }

  return diagnostic
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b\d{6}\b/g, '[code]')
    .slice(0, 240);
}

async function sendEmailJsRequest(message) {
  try {
    const response = await fetch(emailJsEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        service_id: process.env.EMAILJS_SERVICE_ID.trim(),
        template_id: process.env.EMAILJS_TEMPLATE_ID.trim(),
        user_id: process.env.EMAILJS_PUBLIC_KEY.trim(),
        accessToken: process.env.EMAILJS_PRIVATE_KEY.trim(),
        template_params: {
          to_email: message.to[0],
          subject: message.subject,
          message_html: message.html
        }
      })
    });

    if (!response.ok) {
      const responseBody = await response.text();
      const diagnostic = sanitizeEmailJsResponse(responseBody);
      console.error('EmailJS rejected an email request:', {
        status: response.status,
        response: diagnostic || '[empty response]'
      });
      if (
        response.status === 401 ||
        (response.status === 403 && /public key|private key|access.?token|authenticat/i.test(diagnostic))
      ) {
        return {
          sent: false,
          statusCode: 502,
          error: 'EmailJS authentication failed. Check EMAILJS_PUBLIC_KEY and EMAILJS_PRIVATE_KEY.'
        };
      }
      if (response.status === 403) {
        return {
          sent: false,
          statusCode: 502,
          error: 'EmailJS rejected the request. Please try again later or contact the barangay office.'
        };
      }
      if (response.status === 429) {
        return {
          sent: false,
          statusCode: 429,
          error: 'EmailJS rate limit reached. Please try again shortly.'
        };
      }
      return {
        sent: false,
        statusCode: 502,
        error: 'EmailJS could not send the message. Check the service, template, and recipient settings.'
      };
    }

    return { sent: true };
  } catch (error) {
    const errorName = typeof error?.name === 'string' ? error.name : 'UnknownError';
    const errorCode = typeof error?.code === 'string' ? error.code : 'UNKNOWN';
    console.error('EmailJS request failed with:', errorName, errorCode);
    return {
      sent: false,
      statusCode: 502,
      error: errorName === 'TimeoutError'
        ? 'EmailJS request timed out. Please try again shortly.'
        : 'Could not reach EmailJS. Check server network access and try again.'
    };
  }
}

function deliverEmail(message) {
  const delivery = emailJsDeliveryQueue.then(async () => {
    const waitMs = Math.max(0, 1100 - (Date.now() - lastEmailJsRequestAt));
    if (waitMs) await new Promise(resolve => setTimeout(resolve, waitMs));
    lastEmailJsRequestAt = Date.now();
    return sendEmailJsRequest(message);
  });
  emailJsDeliveryQueue = delivery.catch(() => {});
  return delivery;
}

export async function sendResidentRegistrationVerificationCode({ email, code }) {
  const configurationError = emailServiceConfigurationError();
  if (configurationError) {
    return { sent: false, statusCode: 503, error: configurationError };
  }

  if (!/^\d{6}$/.test(code)) {
    return { sent: false, statusCode: 400, error: 'A valid registration verification code is required.' };
  }

  return deliverEmail({
    to: [email],
    subject: 'Your Barangay Mercedes email verification code',
    html: `
      <p>Use this code to verify the email address for your Barangay Mercedes Resident Portal registration:</p>
      <p style="font-size: 28px; font-weight: 700; letter-spacing: 6px;">${code}</p>
      <p>This code expires in 10 minutes. Do not share it with anyone.</p>
      <p>If you did not request it, you can ignore this email.</p>
    `
  });
}

export async function sendRequestApprovalEmail({ email, fullName, docType, controlNo }) {
  const configurationError = emailServiceConfigurationError();
  if (configurationError) {
    return { sent: false, statusCode: 503, error: configurationError };
  }

  const safeName = escapeHtml(fullName);
  const safeDocType = escapeHtml(docType);
  const safeControlNo = escapeHtml(controlNo);
  return deliverEmail({
    to: [email],
    subject: 'Aprubado na ang iyong request | Barangay Mercedes',
    html: `
      <p>Magandang araw, <strong>${safeName}</strong>,</p>
      <h2>APRUBADO NA ANG IYONG REQUEST</h2>
      <p>Aprubado na ng Barangay Mercedes ang iyong request para sa <strong>${safeDocType}</strong> (Control No.: <strong>${safeControlNo}</strong>).</p>
      <p>Mag-sign in sa Resident Portal upang makita ang status ng request at ang mga susunod na hakbang.</p>
      <p>Paalala: hindi pa ibig sabihin ng approval na na-issue na o maaari nang kunin ang iyong sertipiko. Padadalhan ka namin ng hiwalay na abiso kapag na-issue na ito.</p>
      <p>Salamat,<br>Barangay Mercedes</p>
    `
  });
}

export default async function sendRegistrationConfirmation(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  const emailRequest = await readRegistrationEmailBody(request, response);
  if (!emailRequest) return;
  const { body, email } = emailRequest;
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const residentId = typeof body.residentId === 'string' ? body.residentId.trim() : '';
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  if (
    !fullName ||
    fullName.length > 200 ||
    !residentId ||
    residentId.length > 80 ||
    !username ||
    username.length > 80
  ) {
    return sendJson(response, 400, { error: 'Please provide valid registration details and email address.' });
  }

  const now = Date.now();
  const configurationError = emailServiceConfigurationError();
  if (configurationError) {
    return sendJson(response, 503, { error: configurationError });
  }

  if (isRateLimited(recentConfirmationRequests, email, now)) {
    return sendJson(response, 429, { error: 'Too many confirmation emails were requested for this address. Try again later.' });
  }

  const safeName = escapeHtml(fullName);
  const safeResidentId = escapeHtml(residentId);
  const safeUsername = escapeHtml(username);
  const emailHtml = `
    <p>Hello ${safeName},</p>
    <p>Your Barangay Mercedes Resident Portal registration was received and is awaiting staff identity review.</p>
    <p><strong>Resident ID:</strong> ${safeResidentId}<br>
    <strong>Username:</strong> ${safeUsername}</p>
    <p>You can sign in after staff approves your registration. For your security, this email does not include your password.</p>
  `;

  const delivery = await deliverEmail({
    to: [email],
    subject: 'Barangay Mercedes registration received',
    html: emailHtml
  });
  if (!delivery.sent) {
    return sendJson(response, delivery.statusCode, { error: delivery.error });
  }

  return sendJson(response, 200, { sent: true });
}
