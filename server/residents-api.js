import { createHash, createHmac, randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { neon } from '@neondatabase/serverless';
import { createWorker } from 'tesseract.js';
import englishOcrData from '@tesseract.js-data/eng';
import jpeg from 'jpeg-js';
import {
  emailServiceConfigurationError,
  sendRequestApprovalEmail,
  sendResidentAccountApprovedEmail,
  sendResidentRegistrationReceivedEmail,
  sendResidentRegistrationVerificationCode
} from './registration-email.js';

const scrypt = promisify(scryptCallback);
const passwordKeyLength = 64;
const allowedResidentIdTypes = new Set([
  'national_id',
  'passport',
  'drivers_license',
  'umid',
  'sss_id',
  'gsis_id',
  'philhealth_id',
  'postal_id',
  'prc_id',
  'voters_id',
  'senior_id',
  'pwd_id',
  'solo_parent_id',
  'barangay_id',
  'other'
]);
let schemaPromise = null;
const sessionCookieName = 'bms_session';
const sessionDurationSeconds = 60 * 60 * 24 * 7;
const seedStaff = [
  { id: 'STF-2026-001', fullName: 'Barangay Administrator', position: 'Punong Barangay', email: 'admin@mercedes.gov.ph', contact: '0917-000-0001', password: 'admin123' },
  { id: 'STF-2026-002', fullName: 'Barangay Secretary', position: 'Barangay Secretary', email: 'secretary@mercedes.gov.ph', contact: '0918-000-0002', password: 'admin123' },
  { id: 'STF-2026-003', fullName: 'Barangay Treasurer', position: 'Barangay Treasurer', email: 'treasurer@mercedes.gov.ph', contact: '0920-000-0003', password: 'admin123' },
  { id: 'STF-2026-004', fullName: 'SK Chairperson', position: 'SK Chairperson', email: 'skchair@mercedes.gov.ph', contact: '0922-000-0004', password: 'admin123' }
];

class DatabaseConfigurationError extends Error {}

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request, maxBodySize = 16 * 1024) {
  if (request.body && typeof request.body === 'object') return request.body;

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodySize) throw new Error('Request body is too large.');
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('Request must contain valid JSON.');
  }
}

function decodeResidentIdPhoto(dataUrl) {
  const prefix = 'data:image/jpeg;base64,';
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) return null;

  const encoded = dataUrl.slice(prefix.length);
  if (
    encoded.length > 900_000 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)
  ) {
    return null;
  }

  const image = Buffer.from(encoded, 'base64');
  if (
    image.length > 650 * 1024 ||
    image.length < 1024 ||
    image[0] !== 0xff ||
    image[1] !== 0xd8 ||
    image[2] !== 0xff ||
    image[image.length - 2] !== 0xff ||
    image[image.length - 1] !== 0xd9
  ) {
    return null;
  }

  let width = 0;
  let height = 0;
  for (let offset = 2; offset + 9 < image.length;) {
    if (image[offset] !== 0xff) return null;
    while (image[offset] === 0xff) offset += 1;
    const marker = image[offset];
    offset += 1;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > image.length) return null;
    const segmentLength = image.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > image.length) return null;
    if (
      [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]
        .includes(marker)
    ) {
      if (segmentLength < 7) return null;
      height = image.readUInt16BE(offset + 3);
      width = image.readUInt16BE(offset + 5);
      break;
    }
    offset += segmentLength;
  }
  if (!width || !height || width > 5000 || height > 5000 || width * height > 12_000_000) {
    return null;
  }

  return image;
}

function normalizeOcrText(value) {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function histogramPercentile(histogram, pixelCount, percentile) {
  const target = Math.ceil(pixelCount * percentile);
  let cumulative = 0;
  for (let value = 0; value < histogram.length; value += 1) {
    cumulative += histogram[value];
    if (cumulative >= target) return value;
  }
  return histogram.length - 1;
}

export function sharpenResidentIdImageForOcr(image) {
  const decoded = jpeg.decode(image, {
    useTArray: true,
    formatAsRGBA: true,
    maxResolutionInMP: 12,
    maxMemoryUsageInMB: 128
  });
  const { width, height, data } = decoded;
  if (!width || !height || !data || data.length !== width * height * 4) {
    throw new Error('The ID photo could not be prepared for text recognition.');
  }

  const pixelCount = width * height;
  const luminance = new Uint8Array(pixelCount);
  const histogram = new Uint32Array(256);
  for (let index = 0; index < pixelCount; index += 1) {
    const offset = index * 4;
    const value = Math.round(
      data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114
    );
    luminance[index] = value;
    histogram[value] += 1;
  }

  const low = histogramPercentile(histogram, pixelCount, 0.005);
  const high = histogramPercentile(histogram, pixelCount, 0.995);
  if (high - low >= 16) {
    const range = high - low;
    for (let index = 0; index < pixelCount; index += 1) {
      luminance[index] = Math.max(
        0,
        Math.min(255, Math.round(((luminance[index] - low) * 255) / range))
      );
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const center = luminance[index];
      const sharpened = x > 0 && x < width - 1 && y > 0 && y < height - 1
        ? center * 1.5 - (
          luminance[index - 1] +
          luminance[index + 1] +
          luminance[index - width] +
          luminance[index + width]
        ) * 0.125
        : center;
      const value = Math.max(0, Math.min(255, Math.round(sharpened)));
      const offset = index * 4;
      data[offset] = value;
      data[offset + 1] = value;
      data[offset + 2] = value;
      data[offset + 3] = 255;
    }
  }

  return Buffer.from(jpeg.encode({ data, width, height }, 95).data);
}

export function analyzeResidentIdOcrPages(ocrPages) {
  const readablePages = ocrPages
    .map(page => ({
      ...page,
      normalizedText: normalizeOcrText(typeof page.text === 'string' ? page.text : '')
    }))
    .filter(page => page.normalizedText.length >= 20);

  return {
    readablePages,
    recognizedText: readablePages.map(page => page.normalizedText).join(' '),
    isReadable: readablePages.some(page => Number.isFinite(page.confidence) && page.confidence >= 40)
  };
}

export function hasResidentAddressOcrEvidence(text) {
  const normalizedText = normalizeOcrText(text);
  return /\bmercedes\b/.test(normalizedText) && /\bcatbalogan\b/.test(normalizedText);
}

export function needsEnhancedResidentIdOcrRetry(analysis, normalizedIdNumber = '') {
  const recognizedText = typeof analysis?.recognizedText === 'string'
    ? analysis.recognizedText.replace(/[^a-z0-9]/g, '')
    : '';
  return !analysis?.isReadable
    || !recognizedText
    || Boolean(normalizedIdNumber && !recognizedText.includes(normalizedIdNumber));
}

export async function verifyResidentIdentityProof(proof, resident) {
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)) {
    return { status: 400, error: 'Select an ID type and upload a clear photo of the front of your ID.' };
  }
  if (!allowedResidentIdTypes.has(proof.idType)) {
    return { status: 400, error: 'Select a valid type of government-issued or official ID.' };
  }

  const idNumber = typeof proof.idNumber === 'string' ? proof.idNumber.trim() : '';
  if (idNumber.length > 80 || (idNumber && idNumber.replace(/[^a-z0-9]/gi, '').length < 3)) {
    return { status: 400, error: 'Enter a valid ID number, or leave it blank if your ID has none.' };
  }
  const normalizedIdNumber = idNumber.replace(/[^a-z0-9]/gi, '').toLowerCase();

  const photos = Array.isArray(proof.photos) ? proof.photos : [];
  if (photos.length < 1 || photos.length > 2) {
    return { status: 400, error: 'Upload a clear photo of the front of your ID. A back photo is optional.' };
  }

  const images = photos.map(decodeResidentIdPhoto);
  if (images.some(image => !image)) {
    return {
      status: 400,
      error: 'ID photos must be clear JPEG images no larger than 650 KB each. Please upload the photos again.'
    };
  }

  if (proof.reviewConsent !== true) {
    return {
      status: 400,
      error: 'Consent to staff review of your ID photos and selfie is required to register.'
    };
  }
  const selfie = decodeResidentIdPhoto(proof.selfie);
  if (!selfie) {
    return {
      status: 400,
      error: 'Upload a clear JPEG selfie to be reviewed with the front of your ID.'
    };
  }

  const langPath = path.join(path.dirname(englishOcrData.langPath), '4.0.0_best_int');
  const worker = await createWorker('eng', 1, {
    langPath,
    gzip: true,
    cacheMethod: 'none'
  });
  let ocrAnalysis;
  try {
    const recognizeIdImages = async (idImages) => {
      const pages = [];
      for (const image of idImages) {
        const { data } = await worker.recognize(image);
        pages.push({ text: data.text, confidence: data.confidence });
      }
      return pages;
    };

    const ocrPages = await recognizeIdImages([images[0]]);
    ocrAnalysis = analyzeResidentIdOcrPages(ocrPages);
    if (needsEnhancedResidentIdOcrRetry(ocrAnalysis, normalizedIdNumber)) {
      const enhancedFrontImage = sharpenResidentIdImageForOcr(images[0]);
      ocrPages.push(...await recognizeIdImages([enhancedFrontImage]));
      ocrAnalysis = analyzeResidentIdOcrPages(ocrPages);
    }
  } finally {
    await worker.terminate();
  }

  const { recognizedText } = ocrAnalysis;
  if (!ocrAnalysis.isReadable || !recognizedText) {
    return {
      status: 422,
      error: 'We could not read the ID clearly. Retake the photo in good light, keep the full ID in frame, and try again.'
    };
  }

  const residentName = normalizeOcrText(`${resident.firstName} ${resident.lastName}`).split(' ');
  if (residentName.some(name => name.length > 1 && !recognizedText.includes(name))) {
    return {
      status: 422,
      error: 'The name on the ID must match the name entered in your registration.'
    };
  }

  const normalizedOcrText = recognizedText.replace(/[^a-z0-9]/g, '');
  if (normalizedIdNumber && !normalizedOcrText.includes(normalizedIdNumber)) {
    return {
      status: 422,
      error: 'The ID number could not be matched to the uploaded photo. Check the number or leave it blank if it is not shown.'
    };
  }

  return null;
}

export function resolveResidentDatabaseUrl(environment = process.env) {
  return environment.BMS_RESIDENT_DATABASE_URL || environment.DATABASE_URL;
}

async function getDatabase() {
  const databaseUrl = resolveResidentDatabaseUrl();
  if (!databaseUrl) {
    throw new DatabaseConfigurationError('Resident database is not configured. Set BMS_RESIDENT_DATABASE_URL or DATABASE_URL.');
  }
  let parsedDatabaseUrl;
  try {
    parsedDatabaseUrl = new URL(databaseUrl);
  } catch {
    throw new DatabaseConfigurationError('Resident database configuration is invalid. Set BMS_RESIDENT_DATABASE_URL or DATABASE_URL to a valid PostgreSQL connection string.');
  }
  if (!['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol) || !parsedDatabaseUrl.hostname) {
    throw new DatabaseConfigurationError('Resident database configuration is invalid. Set BMS_RESIDENT_DATABASE_URL or DATABASE_URL to a valid PostgreSQL connection string.');
  }

  const sql = neon(databaseUrl);
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await sql`CREATE SEQUENCE IF NOT EXISTS bms_resident_id_seq START WITH 1000`;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_residents (
          id TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          full_name TEXT NOT NULL,
          first_name TEXT NOT NULL,
          middle_name TEXT NOT NULL DEFAULT '',
          last_name TEXT NOT NULL,
          purok TEXT NOT NULL,
          household_no TEXT NOT NULL,
          dob DATE NOT NULL,
          gender TEXT NOT NULL DEFAULT '',
          civil_status TEXT NOT NULL DEFAULT '',
          contact TEXT NOT NULL DEFAULT '',
          email TEXT NOT NULL,
          profile_picture TEXT NOT NULL DEFAULT '',
          occupation TEXT NOT NULL DEFAULT '',
          voter_status TEXT NOT NULL DEFAULT '',
          tags JSONB NOT NULL DEFAULT '[]'::jsonb,
          date_registered DATE NOT NULL DEFAULT CURRENT_DATE,
          password_salt TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          identity_review_status TEXT NOT NULL DEFAULT 'approved',
          identity_review_evidence JSONB,
          identity_reviewed_at TIMESTAMPTZ,
          identity_reviewed_by TEXT
        )
      `;
      await sql`ALTER TABLE bms_residents ADD COLUMN IF NOT EXISTS profile_picture TEXT NOT NULL DEFAULT ''`;
      await sql`ALTER TABLE bms_residents ADD COLUMN IF NOT EXISTS identity_review_status TEXT NOT NULL DEFAULT 'approved'`;
      await sql`ALTER TABLE bms_residents ADD COLUMN IF NOT EXISTS identity_review_evidence JSONB`;
      await sql`ALTER TABLE bms_residents ADD COLUMN IF NOT EXISTS identity_reviewed_at TIMESTAMPTZ`;
      await sql`ALTER TABLE bms_residents ADD COLUMN IF NOT EXISTS identity_reviewed_by TEXT`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS bms_residents_username_unique ON bms_residents (LOWER(username))`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS bms_residents_email_unique ON bms_residents (LOWER(email))`;
      await sql`CREATE UNIQUE INDEX IF NOT EXISTS bms_residents_name_unique ON bms_residents (LOWER(full_name))`;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_registration_email_verifications (
          email TEXT PRIMARY KEY,
          code_hash TEXT,
          expires_at TIMESTAMPTZ,
          attempts SMALLINT NOT NULL DEFAULT 0,
          last_sent_at TIMESTAMPTZ NOT NULL,
          window_started_at TIMESTAMPTZ NOT NULL,
          requests_in_window SMALLINT NOT NULL DEFAULT 1,
          verified_token_hash TEXT,
          token_expires_at TIMESTAMPTZ
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_youth_registry (
          resident_id TEXT PRIMARY KEY REFERENCES bms_residents(id) ON DELETE CASCADE,
          education_status TEXT NOT NULL,
          employment_status TEXT NOT NULL,
          skills TEXT NOT NULL,
          consent BOOLEAN NOT NULL DEFAULT FALSE,
          submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_staff_accounts (
          id TEXT PRIMARY KEY,
          full_name TEXT NOT NULL,
          position TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          contact TEXT NOT NULL DEFAULT '',
          password_salt TEXT NOT NULL,
          password_hash TEXT NOT NULL
        )
      `;
      const initialStaffPassword = process.env.BMS_STAFF_PASSWORD || seedStaff[0].password;
      await Promise.all(seedStaff.map(async staff => {
        const { salt, hash } = await createPasswordHash(initialStaffPassword);
        await sql`
          INSERT INTO bms_staff_accounts (id, full_name, position, email, contact, password_salt, password_hash)
          VALUES (${staff.id}, ${staff.fullName}, ${staff.position}, ${staff.email}, ${staff.contact}, ${salt}, ${hash})
          ON CONFLICT (id) DO NOTHING
        `;
      }));
      await sql`
        CREATE TABLE IF NOT EXISTS bms_auth_sessions (
          token_hash TEXT PRIMARY KEY,
          subject_id TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('resident', 'admin')),
          expires_at TIMESTAMPTZ NOT NULL
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS bms_auth_sessions_expiry_idx ON bms_auth_sessions (expires_at)`;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_portal_records (
          id TEXT PRIMARY KEY,
          record_type TEXT NOT NULL CHECK (record_type IN ('document', 'incident')),
          resident_id TEXT NOT NULL,
          payload JSONB NOT NULL,
          status TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS bms_portal_records_resident_idx ON bms_portal_records (resident_id, created_at DESC)`;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_email_notifications (
          request_id TEXT NOT NULL REFERENCES bms_portal_records(id) ON DELETE CASCADE,
          notification_type TEXT NOT NULL CHECK (notification_type = 'request-approved'),
          recipient_email TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          sent_at TIMESTAMPTZ,
          PRIMARY KEY (request_id, notification_type)
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_resident_email_notifications (
          resident_id TEXT NOT NULL REFERENCES bms_residents(id) ON DELETE CASCADE,
          notification_type TEXT NOT NULL CHECK (
            notification_type IN ('registration-received', 'account-approved')
          ),
          recipient_email TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          sent_at TIMESTAMPTZ,
          PRIMARY KEY (resident_id, notification_type)
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_resident_notifications (
          id TEXT PRIMARY KEY,
          resident_id TEXT NOT NULL REFERENCES bms_residents(id) ON DELETE CASCADE,
          request_id TEXT NOT NULL REFERENCES bms_portal_records(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('info', 'success', 'warning', 'urgent')),
          icon TEXT NOT NULL,
          target_tab TEXT NOT NULL,
          read_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS bms_resident_notifications_resident_idx ON bms_resident_notifications (resident_id, created_at DESC)`;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_admin_notifications (
          id TEXT PRIMARY KEY,
          resident_id TEXT NOT NULL REFERENCES bms_residents(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          message TEXT NOT NULL,
          type TEXT NOT NULL CHECK (type IN ('info', 'success', 'warning', 'urgent')),
          icon TEXT NOT NULL,
          target_tab TEXT NOT NULL,
          read_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`CREATE INDEX IF NOT EXISTS bms_admin_notifications_created_idx ON bms_admin_notifications (created_at DESC)`;
      await sql`CREATE SEQUENCE IF NOT EXISTS bms_announcement_id_seq START WITH 1000`;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_announcements (
          id TEXT PRIMARY KEY,
          title TEXT,
          category TEXT,
          destination TEXT NOT NULL DEFAULT 'overview',
          target TEXT,
          announcement_date TEXT,
          pinned BOOLEAN NOT NULL DEFAULT FALSE,
          content TEXT,
          is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`ALTER TABLE bms_announcements ADD COLUMN IF NOT EXISTS destination TEXT NOT NULL DEFAULT 'overview'`;
      await sql`CREATE INDEX IF NOT EXISTS bms_announcements_updated_idx ON bms_announcements (updated_at DESC)`;
      await sql`
        CREATE TABLE IF NOT EXISTS bms_distribution_claims (
          id TEXT PRIMARY KEY,
          resident_id TEXT NOT NULL,
          resident_name TEXT NOT NULL,
          purok TEXT NOT NULL DEFAULT '',
          program TEXT NOT NULL,
          method TEXT NOT NULL,
          claimed_by TEXT NOT NULL,
          claimed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS bms_distribution_claims_resident_program_unique
        ON bms_distribution_claims (resident_id, LOWER(program))
      `;
    })().catch(error => {
      schemaPromise = null;
      throw error;
    });
  }

  await schemaPromise;
  return sql;
}

function normalizeResident(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;

  const value = field => typeof body[field] === 'string' ? body[field].trim() : '';
  const resident = {
    username: value('username'),
    fullName: value('fullName'),
    firstName: value('firstName'),
    middleName: value('middleName'),
    lastName: value('lastName'),
    purok: value('purok'),
    householdNo: value('householdNo'),
    dob: value('dob'),
    gender: value('gender'),
    civilStatus: value('civilStatus'),
    contact: value('contact'),
    email: value('email').toLowerCase(),
    occupation: value('occupation'),
    voterStatus: value('voterStatus'),
    password: typeof body.password === 'string' ? body.password : '',
    tags: Array.isArray(body.tags)
      ? body.tags.filter(tag => typeof tag === 'string').slice(0, 20).map(tag => tag.slice(0, 50))
      : ['Resident']
  };
  const dobDate = new Date(`${resident.dob}T00:00:00.000Z`);

  if (
    !resident.fullName ||
    resident.fullName.length > 200 ||
    !resident.firstName ||
    !resident.lastName ||
    !/^[a-zA-Z0-9._-]{6,80}$/.test(resident.username) ||
    resident.email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resident.email) ||
    !/^Purok [1-8]$/.test(resident.purok) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(resident.dob) ||
    Number.isNaN(dobDate.getTime()) ||
    dobDate.toISOString().slice(0, 10) !== resident.dob ||
    resident.dob > new Date().toISOString().slice(0, 10) ||
    resident.password.length < 6 ||
    resident.password.length > 128 ||
    !/^[A-Z][A-Za-z0-9]*$/.test(resident.password)
  ) {
    return null;
  }

  return resident;
}

function residentFromRow(row) {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    firstName: row.first_name,
    middleName: row.middle_name,
    lastName: row.last_name,
    purok: row.purok,
    householdNo: row.household_no,
    dob: databaseDateOnly(row.dob),
    gender: row.gender,
    civilStatus: row.civil_status,
    contact: row.contact,
    email: row.email,
    profilePicture: row.profile_picture || null,
    occupation: row.occupation,
    voterStatus: row.voter_status,
    tags: Array.isArray(row.tags) ? row.tags : [],
    dateRegistered: databaseDateOnly(row.date_registered),
    identityReviewStatus: row.identity_review_status || 'approved',
    identityReviewedAt: row.identity_reviewed_at || null
  };
}

export function databaseDateOnly(value) {
  if (typeof value === 'string') {
    const isoDate = value.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoDate) return isoDate[1];
  }

  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error('Resident database returned an invalid date.');

  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function sessionCookie(request, token, maxAge) {
  const forwardedProtocol = request.headers['x-forwarded-proto'];
  const secure = process.env.NODE_ENV === 'production' || forwardedProtocol === 'https';
  return `${sessionCookieName}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function getSessionToken(request) {
  const cookieHeader = request.headers.cookie || '';
  const cookie = cookieHeader.split(';').map(value => value.trim()).find(value => value.startsWith(`${sessionCookieName}=`));
  return cookie ? cookie.slice(sessionCookieName.length + 1) : '';
}

async function createSession(sql, request, response, subjectId, role) {
  const token = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  await sql`
    INSERT INTO bms_auth_sessions (token_hash, subject_id, role, expires_at)
    VALUES (${tokenHash}, ${subjectId}, ${role}, NOW() + INTERVAL '7 days')
  `;
  response.setHeader('Set-Cookie', sessionCookie(request, token, sessionDurationSeconds));
}

async function getSession(sql, request) {
  const token = getSessionToken(request);
  if (!token) return null;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const [session] = await sql`
    SELECT session.subject_id, session.role
    FROM bms_auth_sessions AS session
    WHERE session.token_hash = ${tokenHash}
      AND session.expires_at > NOW()
      AND (
        session.role = 'admin' OR EXISTS (
          SELECT 1
          FROM bms_residents AS resident
            WHERE resident.id = session.subject_id
              AND resident.identity_review_status = 'approved'
        )
      )
    LIMIT 1
  `;
  return session ? { subjectId: session.subject_id, role: session.role, tokenHash } : null;
}

function currentDate() {
  return new Date().toISOString().slice(0, 10);
}

function recordPayload(row) {
  const payload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
  return { ...payload, id: row.id, status: row.status };
}

export function normalizeAnnouncement(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const value = field => typeof source[field] === 'string' ? source[field].trim() : '';
  const date = value('date');
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  const announcement = {
    id: value('id'),
    title: value('title'),
    category: value('category'),
    destination: value('destination') || 'overview',
    target: value('target'),
    date,
    pinned: source.pinned === true,
    content: value('content')
  };

  if (
    !announcement.title ||
    announcement.title.length > 200 ||
    !announcement.category ||
    announcement.category.length > 80 ||
    !['overview', 'public-ledger'].includes(announcement.destination) ||
    announcement.target.length > 250 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date ||
    !announcement.content ||
    announcement.content.length > 8000
  ) {
    return null;
  }

  return announcement;
}

const distributionClaimMethods = new Set(['Manual Entry', 'QR Camera Scan', 'QR Image Scan']);

export function normalizeDistributionClaimInput(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const residentId = typeof source.residentId === 'string' ? source.residentId.trim() : '';
  const program = typeof source.program === 'string' ? source.program.trim() : '';
  const method = typeof source.method === 'string' ? source.method.trim() : '';
  if (!residentId || residentId.length > 100 || !program || program.length > 120 || !distributionClaimMethods.has(method)) {
    return null;
  }
  return { residentId, program, method };
}

function distributionClaimFromRow(row) {
  const claimedAt = row.claimed_at instanceof Date ? row.claimed_at : new Date(row.claimed_at);
  return {
    id: row.id,
    residentId: row.resident_id,
    residentName: row.resident_name,
    purok: row.purok,
    program: row.program,
    status: 'Already Claimed',
    method: row.method,
    claimedBy: row.claimed_by,
    claimedAt: claimedAt.toISOString(),
    time: claimedAt.toLocaleString('en-PH', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Manila'
    })
  };
}

function announcementFromRow(row) {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    destination: row.destination || 'overview',
    target: row.target,
    date: row.announcement_date,
    pinned: row.pinned,
    content: row.content
  };
}

async function readResidentForSession(sql, residentId) {
  const [row] = await sql`
    SELECT * FROM bms_residents WHERE id = ${residentId} LIMIT 1
  `;
  return row ? residentFromRow(row) : null;
}

async function createPasswordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scrypt(password, salt, passwordKeyLength);
  return { salt, hash: hash.toString('hex') };
}

async function passwordMatches(password, salt, storedHash) {
  const expected = Buffer.from(storedHash, 'hex');
  const actual = await scrypt(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function deliverResidentEmailNotification(sql, resident, notificationType) {
  if (!['registration-received', 'account-approved'].includes(notificationType)) {
    throw new Error('Unsupported resident email notification type.');
  }

  const residentId = String(resident.id || '').trim();
  const recipientEmail = typeof resident.email === 'string' ? resident.email.trim() : '';
  const [claim] = await sql`
    INSERT INTO bms_resident_email_notifications (
      resident_id, notification_type, recipient_email, status
    )
    VALUES (${residentId}, ${notificationType}, ${recipientEmail}, 'sending')
    ON CONFLICT (resident_id, notification_type) DO UPDATE
    SET recipient_email = EXCLUDED.recipient_email,
        status = 'sending',
        updated_at = NOW(),
        sent_at = NULL
    WHERE bms_resident_email_notifications.status = 'failed'
       OR (
         bms_resident_email_notifications.status = 'sending'
         AND bms_resident_email_notifications.updated_at < NOW() - INTERVAL '5 minutes'
       )
    RETURNING resident_id
  `;

  if (!claim) {
    const [existingNotification] = await sql`
      SELECT status
      FROM bms_resident_email_notifications
      WHERE resident_id = ${residentId}
        AND notification_type = ${notificationType}
      LIMIT 1
    `;
    if (existingNotification?.status === 'sent') {
      return { sent: true, status: 'sent', alreadySent: true };
    }
    if (existingNotification?.status === 'sending') {
      return { sent: false, status: 'sending', pending: true };
    }
    throw new Error('Could not claim the resident email notification.');
  }

  const delivery = notificationType === 'registration-received'
    ? await sendResidentRegistrationReceivedEmail({
        email: recipientEmail,
        fullName: resident.full_name,
        residentId,
        username: resident.username
      })
    : await sendResidentAccountApprovedEmail({
        email: recipientEmail,
        fullName: resident.full_name,
        residentId
      });

  if (!delivery.sent) {
    await sql`
      UPDATE bms_resident_email_notifications
      SET status = 'failed', updated_at = NOW()
      WHERE resident_id = ${residentId}
        AND notification_type = ${notificationType}
    `;
    return {
      sent: false,
      status: 'failed',
      error: delivery.error || 'The email service did not confirm delivery.'
    };
  }

  await sql`
    UPDATE bms_resident_email_notifications
    SET status = 'sent', sent_at = NOW(), updated_at = NOW()
    WHERE resident_id = ${residentId}
      AND notification_type = ${notificationType}
  `;
  return { sent: true, status: 'sent' };
}

function residentEmailNotificationStatus(notifications, notificationType) {
  return notifications.find(notification => notification.notification_type === notificationType)?.status || 'not-sent';
}

export async function registerResident(request, response) {
  if (request.method === 'PATCH') {
    return updateResidentProfile(request, response);
  }

  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST, PATCH');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  let body;
  try {
    body = await readJsonBody(request, 3.2 * 1024 * 1024);
  } catch (error) {
    return sendJson(response, 400, { error: error.message });
  }

  const resident = normalizeResident(body);
  if (!resident) {
    return sendJson(response, 400, { error: 'Please provide valid resident registration details.' });
  }

  try {
    const sql = await getDatabase();
    const session = await getSession(sql, request);
    const isAdminRegistration = session?.role === 'admin';
    const verificationToken = typeof body.emailVerificationToken === 'string'
      ? body.emailVerificationToken.trim()
      : '';
    if (!isAdminRegistration) {
      if (!/^[a-f0-9]{64}$/i.test(verificationToken)) {
        return sendJson(response, 403, { error: 'Verify your email address before creating a resident account.' });
      }
      const verificationTokenHash = createHash('sha256').update(verificationToken).digest('hex');
      const [verification] = await sql`
        SELECT email
        FROM bms_registration_email_verifications
        WHERE email = ${resident.email}
          AND verified_token_hash = ${verificationTokenHash}
          AND token_expires_at > NOW()
      `;
      if (!verification) {
        return sendJson(response, 403, { error: 'Your email verification expired or is missing. Request and verify a new code.' });
      }

      try {
        const proofError = await verifyResidentIdentityProof(body.residencyProof, resident);
        if (proofError) {
          return sendJson(response, proofError.status, { error: proofError.error });
        }
      } catch (error) {
        console.error('Resident identity verification could not run:', error);
        return sendJson(response, 503, {
          error: 'ID verification is temporarily unavailable. Your email verification is still valid; please try again later.'
        });
      }
    }

    const { salt, hash } = await createPasswordHash(resident.password);
    const tagsJson = JSON.stringify(resident.tags);
    const identityReviewEvidence = isAdminRegistration
      ? null
      : JSON.stringify({
          photos: body.residencyProof.photos,
          selfie: body.residencyProof.selfie
        });
    const verificationTokenHash = verificationToken
      ? createHash('sha256').update(verificationToken).digest('hex')
      : '';
    const [row] = await sql`
      WITH claimed_verification AS (
        DELETE FROM bms_registration_email_verifications
        WHERE email = ${resident.email}
          AND verified_token_hash = ${verificationTokenHash}
          AND token_expires_at > NOW()
          AND ${!isAdminRegistration}
        RETURNING email
      ),
      registration_authorization AS (
        SELECT TRUE AS allowed WHERE ${isAdminRegistration}
        UNION ALL
        SELECT TRUE FROM claimed_verification
      ),
      next_id AS (
        SELECT nextval('bms_resident_id_seq') AS sequence_number
        FROM registration_authorization
        LIMIT 1
      )
      INSERT INTO bms_residents (
        id, username, full_name, first_name, middle_name, last_name, purok,
        household_no, dob, gender, civil_status, contact, email, occupation,
        voter_status, tags, password_salt, password_hash, identity_review_status,
        identity_review_evidence
      )
      SELECT
        'RES-' || EXTRACT(YEAR FROM CURRENT_DATE)::integer::text || '-' ||
          sequence_number::text,
        ${resident.username}, ${resident.fullName}, ${resident.firstName},
        ${resident.middleName}, ${resident.lastName}, ${resident.purok},
        ${resident.householdNo}, ${resident.dob}, ${resident.gender},
        ${resident.civilStatus}, ${resident.contact}, ${resident.email},
        ${resident.occupation}, ${resident.voterStatus}, ${tagsJson}::jsonb,
        ${salt}, ${hash}, ${isAdminRegistration ? 'approved' : 'pending'},
        ${identityReviewEvidence}::jsonb
      FROM next_id
      RETURNING *
    `;
    if (!row) {
      return sendJson(response, 403, { error: 'Your email verification expired or was already used. Request and verify a new code.' });
    }

    let registrationEmail = { sent: false, status: 'not-sent' };
    if (!isAdminRegistration) {
      try {
        registrationEmail = await deliverResidentEmailNotification(sql, row, 'registration-received');
      } catch (error) {
        console.error('Resident registration email notification failed:', {
          name: error?.name || 'UnknownError',
          code: error?.code || 'unknown'
        });
        registrationEmail = {
          sent: false,
          status: 'failed',
          error: 'The registration was saved, but its email notification could not be recorded. Staff can retry it from the pending account.'
        };
      }
    }

    return sendJson(response, 201, {
      resident: residentFromRow(row),
      registrationEmail
    });
  } catch (error) {
    if (error.code === '23505') {
      const conflictMessages = {
        bms_residents_username_unique: `Username "${resident.username}" is already taken. Please choose another one.`,
        bms_residents_email_unique: 'This email address is already registered.',
        bms_residents_name_unique: 'A resident profile with this name is already registered.'
      };
      return sendJson(response, 409, {
        error: conflictMessages[error.constraint] || 'A resident with these details is already registered.'
      });
    }
    if (error instanceof DatabaseConfigurationError) {
      return sendJson(response, 503, { error: error.message });
    }
    console.error('Resident registration database operation failed:', {
      name: error?.name || 'UnknownError',
      code: error?.code || 'unknown'
    });
    return sendJson(response, 500, { error: 'Could not save the registration. Please try again later.' });
  }
}

export function handleResidents(request, response) {
  const requestUrl = new URL(request.url, 'http://localhost');
  if (requestUrl.searchParams.get('resource') === 'identity-review') {
    return handleResidentIdentityReview(request, response, requestUrl);
  }
  if (requestUrl.searchParams.get('resource') === 'notifications') {
    return handleResidentNotifications(request, response);
  }
  if (requestUrl.searchParams.get('resource') === 'resident-account') {
    return handleResidentAccount(request, response);
  }
  if (requestUrl.searchParams.get('resource') === 'registration-verification') {
    return handleRegistrationVerification(request, response);
  }
  return registerResident(request, response);
}

async function handleResidentIdentityReview(request, response, requestUrl) {
  if (!['GET', 'POST'].includes(request.method)) {
    response.setHeader('Allow', 'GET, POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  let body = {};
  if (request.method === 'POST') {
    try {
      body = await readJsonBody(request);
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  const residentId = typeof (request.method === 'GET'
    ? requestUrl.searchParams.get('residentId')
    : body.residentId) === 'string'
    ? (request.method === 'GET' ? requestUrl.searchParams.get('residentId') : body.residentId).trim()
    : '';
  if (!residentId || residentId.length > 80) {
    return sendJson(response, 400, { error: 'Please provide a valid resident ID.' });
  }

  if (
    request.method === 'POST' &&
    !['approve', 'reject', 'retry-registration-email', 'retry-approval-email'].includes(body.action)
  ) {
    return sendJson(response, 400, { error: 'Choose whether to approve or reject this identity review.' });
  }

  try {
    const sql = await getDatabase();
    const session = await getSession(sql, request);
    if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });
    if (session.role !== 'admin') {
      return sendJson(response, 403, { error: 'Only staff can access identity review evidence.' });
    }

    if (request.method === 'GET') {
      const [resident] = await sql`
        SELECT identity_review_status, identity_review_evidence, identity_reviewed_at
        FROM bms_residents
        WHERE id = ${residentId}
        LIMIT 1
      `;
      if (!resident) return sendJson(response, 404, { error: 'The resident account was not found.' });
      const emailNotifications = await sql`
        SELECT notification_type, status
        FROM bms_resident_email_notifications
        WHERE resident_id = ${residentId}
      `;
      const emailStatuses = {
        registrationEmailStatus: residentEmailNotificationStatus(emailNotifications, 'registration-received'),
        approvalEmailStatus: residentEmailNotificationStatus(emailNotifications, 'account-approved')
      };
      if (resident.identity_review_status !== 'pending') {
        return sendJson(response, 200, {
          status: resident.identity_review_status,
          reviewedAt: resident.identity_reviewed_at,
          ...emailStatuses
        });
      }
      if (!resident.identity_review_evidence) {
        return sendJson(response, 409, { error: 'Identity review evidence is unavailable. Contact the system administrator.' });
      }
      return sendJson(response, 200, {
        status: resident.identity_review_status,
        evidence: resident.identity_review_evidence,
        ...emailStatuses
      });
    }

    if (body.action === 'retry-registration-email' || body.action === 'retry-approval-email') {
      const notificationType = body.action === 'retry-registration-email'
        ? 'registration-received'
        : 'account-approved';
      const [resident] = await sql`
        SELECT id, full_name, email, username, identity_review_status
        FROM bms_residents
        WHERE id = ${residentId}
        LIMIT 1
      `;
      if (!resident) return sendJson(response, 404, { error: 'The resident account was not found.' });
      if (notificationType === 'account-approved' && resident.identity_review_status !== 'approved') {
        return sendJson(response, 409, { error: 'The resident account must be approved before its approval email can be sent.' });
      }
      if (notificationType === 'registration-received' && resident.identity_review_status === 'rejected') {
        return sendJson(response, 409, { error: 'Registration emails cannot be retried for rejected accounts.' });
      }

      const emailNotification = await deliverResidentEmailNotification(sql, resident, notificationType);
      return sendJson(response, 200, {
        status: resident.identity_review_status,
        emailNotification
      });
    }

    const status = body.action === 'approve' ? 'approved' : 'rejected';
    const [resident] = await sql`
      UPDATE bms_residents
      SET identity_review_status = ${status},
          identity_review_evidence = NULL,
          identity_reviewed_at = NOW(),
          identity_reviewed_by = ${session.subjectId}
      WHERE id = ${residentId}
        AND identity_review_status = 'pending'
        AND identity_review_evidence IS NOT NULL
      RETURNING id, full_name, email, identity_review_status, identity_reviewed_at
    `;
    if (!resident) {
      const [existingResident] = await sql`
        SELECT id FROM bms_residents WHERE id = ${residentId} LIMIT 1
      `;
      if (!existingResident) return sendJson(response, 404, { error: 'The resident account was not found.' });
      return sendJson(response, 409, { error: 'This identity review is already complete or its evidence is unavailable.' });
    }

    let approvalEmail = { sent: false, status: 'not-sent' };
    if (status === 'approved') {
      try {
        approvalEmail = await deliverResidentEmailNotification(sql, resident, 'account-approved');
      } catch (error) {
        console.error('Resident account approval email could not be recorded:', {
          name: error?.name || 'UnknownError',
          code: error?.code || 'unknown'
        });
        approvalEmail = {
          sent: false,
          status: 'failed',
          error: 'The account was approved, but its email notification could not be recorded. Retry it from the resident profile.'
        };
      }
    }

    return sendJson(response, 200, {
      status: resident.identity_review_status,
      reviewedAt: resident.identity_reviewed_at,
      evidenceDeleted: true,
      emailNotification: approvalEmail
    });
  } catch (error) {
    if (error instanceof DatabaseConfigurationError) {
      return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
    }
    console.error('Resident identity review operation failed.');
    return sendJson(response, 500, { error: 'Could not complete the identity review. Please try again later.' });
  }
}

async function handleResidentAccount(request, response) {
  if (request.method !== 'DELETE') {
    response.setHeader('Allow', 'DELETE');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return sendJson(response, 400, { error: error.message });
  }

  const residentId = typeof body?.residentId === 'string' ? body.residentId.trim() : '';
  if (!residentId || residentId.length > 80) {
    return sendJson(response, 400, { error: 'Please provide a valid resident ID.' });
  }

  try {
    const sql = await getDatabase();
    const session = await getSession(sql, request);
    if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });
    if (session.role !== 'admin') {
      return sendJson(response, 403, { error: 'Only staff can delete resident accounts.' });
    }

    const [deletedResident] = await sql`
      WITH deleted_resident AS (
        DELETE FROM bms_residents
        WHERE id = ${residentId}
        RETURNING id, email
      ),
      deleted_sessions AS (
        DELETE FROM bms_auth_sessions
        WHERE role = 'resident'
          AND subject_id IN (SELECT id FROM deleted_resident)
        RETURNING token_hash
      ),
      deleted_verifications AS (
        DELETE FROM bms_registration_email_verifications
        WHERE email IN (SELECT email FROM deleted_resident)
        RETURNING email
      )
      SELECT id FROM deleted_resident
    `;

    if (!deletedResident) {
      return sendJson(response, 404, { error: 'The resident account was not found. It may already have been deleted.' });
    }

    return sendJson(response, 200, { deleted: true, residentId: deletedResident.id });
  } catch (error) {
    if (error instanceof DatabaseConfigurationError) {
      return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
    }
    console.error('Resident account deletion failed.');
    return sendJson(response, 500, { error: 'Could not delete the resident account. Please try again later.' });
  }
}

function registrationCodeHash(email, code) {
  const secret = process.env.REGISTRATION_CODE_SECRET || process.env.DATABASE_URL;
  return createHmac('sha256', secret).update(`${email}\0${code}`).digest('hex');
}

async function handleRegistrationVerification(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return sendJson(response, 400, { error: error.message });
  }

  const action = typeof body?.action === 'string' ? body.action : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!['send-code', 'verify-code'].includes(action) ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return sendJson(response, 400, { error: 'Please provide a valid email address and verification action.' });
  }

  if (action === 'send-code') {
    const configurationError = emailServiceConfigurationError();
    if (configurationError) {
      return sendJson(response, 503, { error: configurationError });
    }
  } else if (typeof body.code !== 'string' || !/^\d{6}$/.test(body.code.trim())) {
    return sendJson(response, 400, { error: 'Enter the 6-digit code sent to your email.' });
  }

  try {
    const sql = await getDatabase();

    if (action === 'send-code') {
      await sql`
        DELETE FROM bms_registration_email_verifications
        WHERE last_sent_at < NOW() - INTERVAL '1 day'
          AND (token_expires_at IS NULL OR token_expires_at < NOW())
      `;
      const [existingResident] = await sql`
        SELECT id FROM bms_residents
        WHERE LOWER(email) = ${email}
        LIMIT 1
      `;
      if (existingResident) {
        return sendJson(response, 409, { error: 'An account already uses this email address. Please sign in instead.' });
      }

      const code = String(randomInt(100000, 1000000));
      const codeHash = registrationCodeHash(email, code);
      const [issued] = await sql`
        INSERT INTO bms_registration_email_verifications AS verification (
          email, code_hash, expires_at, attempts, last_sent_at,
          window_started_at, requests_in_window, verified_token_hash, token_expires_at
        )
        VALUES (
          ${email}, ${codeHash}, NOW() + INTERVAL '10 minutes', 0, NOW(),
          NOW(), 1, NULL, NULL
        )
        ON CONFLICT (email) DO UPDATE SET
          code_hash = EXCLUDED.code_hash,
          expires_at = EXCLUDED.expires_at,
          attempts = 0,
          last_sent_at = NOW(),
          window_started_at = CASE
            WHEN verification.window_started_at <= NOW() - INTERVAL '1 hour' THEN NOW()
            ELSE verification.window_started_at
          END,
          requests_in_window = CASE
            WHEN verification.window_started_at <= NOW() - INTERVAL '1 hour' THEN 1
            ELSE verification.requests_in_window + 1
          END,
          verified_token_hash = NULL,
          token_expires_at = NULL
        WHERE verification.last_sent_at <= NOW() - INTERVAL '60 seconds'
          AND (
            verification.window_started_at <= NOW() - INTERVAL '1 hour' OR
            verification.requests_in_window < 5
          )
        RETURNING email
      `;
      if (!issued) {
        return sendJson(response, 429, { error: 'Wait 60 seconds before requesting another code. Up to 5 codes can be sent per hour.' });
      }

      const delivery = await sendResidentRegistrationVerificationCode({ email, code });
      if (!delivery.sent) {
        await sql`
          UPDATE bms_registration_email_verifications
          SET code_hash = NULL,
              expires_at = NULL,
              last_sent_at = NOW() - INTERVAL '60 seconds',
              requests_in_window = GREATEST(requests_in_window - 1, 0)
          WHERE email = ${email} AND code_hash = ${codeHash}
        `;
        return sendJson(response, delivery.statusCode || 502, { error: delivery.error });
      }

      return sendJson(response, 200, { sent: true });
    }

    const code = body.code.trim();
    const [attempt] = await sql`
      UPDATE bms_registration_email_verifications
      SET attempts = attempts + 1
      WHERE email = ${email}
        AND code_hash IS NOT NULL
        AND expires_at > NOW()
        AND attempts < 5
      RETURNING code_hash, attempts
    `;
    if (!attempt) {
      return sendJson(response, 400, { error: 'The code is invalid, expired, or has reached its attempt limit. Request a new code.' });
    }

    const suppliedCodeHash = registrationCodeHash(email, code);
    const expectedHash = Buffer.from(attempt.code_hash, 'hex');
    const suppliedHash = Buffer.from(suppliedCodeHash, 'hex');
    if (expectedHash.length !== suppliedHash.length || !timingSafeEqual(expectedHash, suppliedHash)) {
      return sendJson(response, 400, { error: 'That code is incorrect. Check your email and try again.' });
    }

    const verificationToken = randomBytes(32).toString('hex');
    const verificationTokenHash = createHash('sha256').update(verificationToken).digest('hex');
    const [verified] = await sql`
      UPDATE bms_registration_email_verifications
      SET code_hash = NULL,
          expires_at = NULL,
          verified_token_hash = ${verificationTokenHash},
          token_expires_at = NOW() + INTERVAL '15 minutes'
      WHERE email = ${email}
        AND code_hash = ${attempt.code_hash}
        AND expires_at > NOW()
        AND attempts <= 5
      RETURNING email
    `;
    if (!verified) {
      return sendJson(response, 400, { error: 'The code expired or was already used. Request a new code.' });
    }

    return sendJson(response, 200, { verified: true, verificationToken });
  } catch (error) {
    if (error instanceof DatabaseConfigurationError) {
      return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
    }
    console.error('Resident registration email verification failed.');
    return sendJson(response, 500, { error: 'Could not verify the email address. Please try again later.' });
  }
}

async function updateResidentProfile(request, response) {
  let body;
  try {
    body = await readJsonBody(request, 256 * 1024);
  } catch (error) {
    return sendJson(response, 400, { error: error.message });
  }

  const value = field => typeof body?.[field] === 'string' ? body[field].trim() : '';
  const residentId = value('residentId');
  const firstName = value('firstName');
  const middleName = value('middleName');
  const lastName = value('lastName');
  const fullName = [firstName, middleName, lastName].filter(Boolean).join(' ');
  const contact = value('contact');
  const email = value('email').toLowerCase();
  const occupation = value('occupation');
  const profilePictureProvided = Boolean(
    body && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, 'profilePicture')
  );
  const profilePicture = typeof body?.profilePicture === 'string' ? body.profilePicture.trim() : '';

  if (
    !residentId ||
    residentId.length > 80 ||
    !firstName ||
    !lastName ||
    fullName.length > 200 ||
    contact.length > 40 ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    occupation.length > 120 ||
    (profilePictureProvided && (
      typeof body.profilePicture !== 'string' ||
      profilePicture.length > 150000 ||
      (profilePicture !== '' && !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(profilePicture))
    ))
  ) {
    return sendJson(response, 400, { error: 'Please provide valid applicant profile details.' });
  }

  try {
    const sql = await getDatabase();
    const session = await getSession(sql, request);
    if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });
    const canUpdateResident = session.role === 'admin' ||
      (session.role === 'resident' && session.subjectId === residentId);
    if (!canUpdateResident) {
      return sendJson(response, 403, { error: 'You can only update your own resident profile.' });
    }
    const isResidentSelfUpdate = session.role === 'resident';

    const [row] = await sql`
      WITH previous_resident AS MATERIALIZED (
        SELECT *
        FROM bms_residents
        WHERE id = ${residentId}
      ),
      updated_resident AS (
        UPDATE bms_residents
        SET full_name = ${fullName},
            first_name = ${firstName},
            middle_name = ${middleName},
            last_name = ${lastName},
            contact = ${contact},
            email = ${email},
            profile_picture = CASE
              WHEN ${profilePictureProvided} THEN ${profilePicture}
              ELSE profile_picture
            END,
            occupation = ${occupation}
        WHERE id = ${residentId}
        RETURNING *
      ),
      admin_notification_insert AS (
        INSERT INTO bms_admin_notifications (
          id, resident_id, title, message, type, icon, target_tab
        )
        SELECT
          'ANTF-' || replace(gen_random_uuid()::text, '-', ''),
          updated.id,
          'Resident Profile Updated',
          updated.full_name || ' (' || updated.id || ') edited their profile. ' ||
          concat_ws('; ',
            CASE WHEN previous.full_name IS DISTINCT FROM updated.full_name
              THEN 'Name: ' || updated.full_name END,
            CASE WHEN previous.contact IS DISTINCT FROM updated.contact
              THEN 'Contact: ' || COALESCE(NULLIF(updated.contact, ''), '(cleared)') END,
            CASE WHEN previous.email IS DISTINCT FROM updated.email
              THEN 'Email: ' || updated.email END,
            CASE WHEN previous.occupation IS DISTINCT FROM updated.occupation
              THEN 'Occupation: ' || COALESCE(NULLIF(updated.occupation, ''), '(cleared)') END,
            CASE WHEN previous.profile_picture IS DISTINCT FROM updated.profile_picture
              THEN 'Profile picture: updated' END
          ) || '. Open Residents to review.',
          'info',
          'info',
          'residents'
        FROM previous_resident AS previous
        JOIN updated_resident AS updated ON updated.id = previous.id
        WHERE ${isResidentSelfUpdate}
          AND (
            previous.full_name IS DISTINCT FROM updated.full_name OR
            previous.contact IS DISTINCT FROM updated.contact OR
            previous.email IS DISTINCT FROM updated.email OR
            previous.occupation IS DISTINCT FROM updated.occupation OR
            previous.profile_picture IS DISTINCT FROM updated.profile_picture
          )
        RETURNING id
      ),
      previous_requests AS MATERIALIZED (
        SELECT id, resident_id, record_type, payload, status
        FROM bms_portal_records
        WHERE resident_id = ${residentId}
          AND record_type IN ('document', 'incident')
          AND status NOT IN ('Issued', 'Rejected', 'Resolved', 'Dismissed')
      ),
      updated_requests AS (
        UPDATE bms_portal_records AS portal
        SET payload = CASE
              WHEN portal.record_type = 'document' THEN
                portal.payload || jsonb_build_object(
                  'applicantName', resident.full_name,
                  'applicantDetails',
                    COALESCE(portal.payload->'applicantDetails', '{}'::jsonb)
                    || jsonb_build_object(
                      'fullName', resident.full_name,
                      'firstName', resident.first_name,
                      'middleName', resident.middle_name,
                      'lastName', resident.last_name,
                      'contact', resident.contact,
                      'email', resident.email,
                      'occupation', resident.occupation
                    )
                )
              ELSE portal.payload || jsonb_build_object('complainant', resident.full_name)
            END,
            updated_at = NOW()
        FROM updated_resident AS resident, previous_requests AS previous
        WHERE portal.resident_id = resident.id
          AND portal.id = previous.id
        RETURNING portal.id, portal.record_type, portal.resident_id, portal.payload
      ),
      notification_insert AS (
        INSERT INTO bms_resident_notifications (
          id, resident_id, request_id, title, message, type, icon, target_tab
        )
        SELECT
          'RNTF-' || replace(gen_random_uuid()::text, '-', ''),
          updated.resident_id,
          updated.id,
          CASE WHEN updated.record_type = 'document' THEN 'Request details updated' ELSE 'Incident report updated' END,
          CASE
            WHEN updated.record_type = 'document' THEN
              'Your ' || COALESCE(NULLIF(updated.payload->>'docType', ''), 'document') ||
              ' request (' || COALESCE(NULLIF(updated.payload->>'controlNo', ''), updated.id) ||
              ') details were updated by barangay staff. Check your requests for the latest information.'
            ELSE
              'Your blotter report (' || COALESCE(NULLIF(updated.payload->>'caseNo', ''), updated.id) ||
              ') details were updated by barangay staff. Check your report for the latest information.'
          END,
          'info',
          'info',
          CASE WHEN updated.record_type = 'document' THEN 'request-documents' ELSE 'blotter-reports' END
        FROM updated_requests AS updated
        JOIN previous_requests AS previous ON previous.id = updated.id
        WHERE updated.payload IS DISTINCT FROM previous.payload
        RETURNING id
      )
      SELECT resident.*, (SELECT count(*) FROM updated_requests) AS updated_request_count
      FROM updated_resident AS resident
    `;

    if (!row) return sendJson(response, 404, { error: 'The resident applicant was not found.' });
    return sendJson(response, 200, { resident: residentFromRow(row) });
  } catch (error) {
    if (error.code === '23505') {
      return sendJson(response, 409, { error: 'That email address or resident name is already associated with another account.' });
    }
    if (error instanceof DatabaseConfigurationError) {
      return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
    }
    console.error('Resident applicant profile update failed.');
    return sendJson(response, 500, { error: 'Could not save the applicant profile. Please try again later.' });
  }
}

export async function loginResident(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return sendJson(response, 400, { error: error.message });
  }

  const identifier = typeof body?.identifier === 'string' ? body.identifier.trim() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!identifier || identifier.length > 254 || !password || password.length > 128) {
    return sendJson(response, 400, { error: 'Please enter your account details.' });
  }

  try {
    const sql = await getDatabase();
    const phoneDigits = identifier.replace(/\D/g, '');
    const [row] = await sql`
      SELECT * FROM bms_residents
      WHERE LOWER(username) = LOWER(${identifier})
        OR LOWER(id) = LOWER(${identifier})
        OR LOWER(full_name) = LOWER(${identifier})
        OR (${phoneDigits.length >= 7} AND regexp_replace(contact, '[^0-9]', '', 'g') = ${phoneDigits})
      LIMIT 1
    `;
    if (row && await passwordMatches(password.trim(), row.password_salt, row.password_hash)) {
      if (row.identity_review_status !== 'approved') {
        const error = row.identity_review_status === 'pending'
          ? 'Your registration is awaiting staff identity review. You can sign in after it is approved.'
          : row.identity_review_status === 'rejected'
            ? 'Your registration was not approved. Please contact the barangay office for assistance.'
            : 'Your registration review is incomplete. Please contact the barangay office for assistance.';
        return sendJson(response, 403, { error });
      }
      await createSession(sql, request, response, row.id, 'resident');
      return sendJson(response, 200, { resident: residentFromRow(row) });
    }
    return sendJson(response, 401, { error: 'The resident ID or password is incorrect.' });
  } catch (error) {
    if (error instanceof DatabaseConfigurationError) {
      return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
    }
    console.error('Resident login database operation failed.');
    return sendJson(response, 500, { error: 'Could not sign in right now. Please try again later.' });
  }
}

export async function loginStaff(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return sendJson(response, 400, { error: error.message });
  }

  const identifier = typeof body?.identifier === 'string' ? body.identifier.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password.trim() : '';
  if (!identifier || identifier.length > 254 || !password || password.length > 128) {
    return sendJson(response, 400, { error: 'Please enter your staff account details.' });
  }

  const staff = seedStaff.find(account =>
    account.email.toLowerCase() === identifier ||
    account.id.toLowerCase() === identifier ||
    account.fullName.toLowerCase() === identifier
  );
  const configuredStaffPassword = process.env.BMS_STAFF_PASSWORD;
  if (process.env.NODE_ENV === 'production' && !configuredStaffPassword) {
    return sendJson(response, 503, { error: 'Staff sign-in is not configured. Please contact the system administrator.' });
  }
  if (!staff) {
    return sendJson(response, 401, { error: 'The staff email or password is incorrect.' });
  }

  try {
    const sql = await getDatabase();
    const [staffRow] = await sql`
      SELECT id, full_name, position, email, contact, password_salt, password_hash
      FROM bms_staff_accounts
      WHERE id = ${staff.id}
      LIMIT 1
    `;
    if (!staffRow || !(await passwordMatches(password, staffRow.password_salt, staffRow.password_hash))) {
      return sendJson(response, 401, { error: 'The staff email or password is incorrect.' });
    }
    await createSession(sql, request, response, staff.id, 'admin');
    return sendJson(response, 200, {
      staff: {
        id: staffRow.id,
        fullName: staffRow.full_name,
        position: staffRow.position,
        email: staffRow.email,
        contact: staffRow.contact,
        role: 'admin'
      }
    });
  } catch (error) {
    if (error instanceof DatabaseConfigurationError) {
      return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
    }
    console.error('Staff login database operation failed.');
    return sendJson(response, 500, { error: 'Could not sign in right now. Please try again later.' });
  }
}

export async function changeStaffPassword(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return sendJson(response, 400, { error: error.message });
  }

  const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
  if (
    !currentPassword ||
    newPassword.length < 6 ||
    newPassword.length > 128 ||
    newPassword !== newPassword.trim()
  ) {
    return sendJson(response, 400, { error: 'Please provide valid password details.' });
  }

  try {
    const sql = await getDatabase();
    const session = await getSession(sql, request);
    if (!session || session.role !== 'admin') {
      return sendJson(response, 401, { error: 'Please sign in again to change your staff password.' });
    }
    const [staff] = await sql`
      SELECT password_salt, password_hash
      FROM bms_staff_accounts
      WHERE id = ${session.subjectId}
      LIMIT 1
    `;
    if (!staff || !(await passwordMatches(currentPassword.trim(), staff.password_salt, staff.password_hash))) {
      return sendJson(response, 401, { error: 'Your current password is incorrect.' });
    }

    const { salt, hash } = await createPasswordHash(newPassword);
    await sql`
      UPDATE bms_staff_accounts
      SET password_salt = ${salt}, password_hash = ${hash}
      WHERE id = ${session.subjectId}
    `;
    return sendJson(response, 200, { changed: true });
  } catch (error) {
    if (error instanceof DatabaseConfigurationError) {
      return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
    }
    console.error('Staff password update failed.');
    return sendJson(response, 500, { error: 'Could not change your staff password right now. Please try again later.' });
  }
}

export async function logout(request, response) {
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        return sendJson(response, 405, { error: 'Method not allowed.' });
      }

      try {
        const token = getSessionToken(request);
        if (token) {
          const sql = await getDatabase();
          const tokenHash = createHash('sha256').update(token).digest('hex');
          await sql`DELETE FROM bms_auth_sessions WHERE token_hash = ${tokenHash}`;
        }
        response.setHeader('Set-Cookie', sessionCookie(request, '', 0));
        return sendJson(response, 200, { loggedOut: true });
      } catch {
        return sendJson(response, 500, { error: 'Could not end the session. Please try again.' });
      }
    }

    export async function getCurrentSession(request, response) {
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET');
        return sendJson(response, 405, { error: 'Method not allowed.' });
      }

      try {
        const sql = await getDatabase();
        const session = await getSession(sql, request);
        if (!session) return sendJson(response, 401, { error: 'No active session.' });

        if (session.role === 'admin') {
          const [staff] = await sql`
            SELECT id, full_name, position, email, contact
            FROM bms_staff_accounts
            WHERE id = ${session.subjectId}
            LIMIT 1
          `;
          if (!staff) {
            await sql`DELETE FROM bms_auth_sessions WHERE token_hash = ${session.tokenHash}`;
            return sendJson(response, 401, { error: 'The staff account is no longer available.' });
          }

          return sendJson(response, 200, {
            user: {
              id: staff.id,
              fullName: staff.full_name,
              role: 'admin',
              position: `${staff.position} (Admin)`,
              email: staff.email,
              contact: staff.contact,
              purok: 'Barangay Hall',
              initials: staff.full_name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()
            }
          });
        }

        const resident = await readResidentForSession(sql, session.subjectId);
        if (!resident) {
          await sql`DELETE FROM bms_auth_sessions WHERE token_hash = ${session.tokenHash}`;
          return sendJson(response, 401, { error: 'The resident account is no longer available.' });
        }

        return sendJson(response, 200, {
          user: {
            ...resident,
            role: 'resident',
            position: `Resident • ${resident.purok}`,
            initials: resident.fullName.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()
          }
        });
      } catch (error) {
        if (error instanceof DatabaseConfigurationError) {
          return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
        }
        console.error('Current session could not be restored.');
        return sendJson(response, 500, { error: 'Could not restore the signed-in session. Please try again later.' });
      }
    }

    export async function getPortalData(request, response) {
      if (request.method !== 'GET') {
        response.setHeader('Allow', 'GET');
        return sendJson(response, 405, { error: 'Method not allowed.' });
      }

      try {
        const sql = await getDatabase();
        const session = await getSession(sql, request);
        if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });

        const isStaff = session.role === 'admin';
        const residentQuery = isStaff
          ? sql`SELECT * FROM bms_residents ORDER BY date_registered DESC, id`
          : sql`SELECT * FROM bms_residents WHERE id = ${session.subjectId}`;
        const recordsQuery = isStaff
          ? sql`SELECT id, record_type, resident_id, payload, status FROM bms_portal_records ORDER BY created_at DESC`
          : sql`SELECT id, record_type, resident_id, payload, status FROM bms_portal_records WHERE resident_id = ${session.subjectId} ORDER BY created_at DESC`;
        const notificationsQuery = isStaff
          ? sql`
              SELECT id, title, message, type, icon, target_tab, read_at, created_at
              FROM bms_admin_notifications
              ORDER BY created_at DESC
              LIMIT 100
            `
          : sql`
              SELECT id, title, message, type, icon, target_tab, read_at, created_at
              FROM bms_resident_notifications
              WHERE resident_id = ${session.subjectId}
              ORDER BY created_at DESC
              LIMIT 100
            `;
        const youthRegistryQuery = isStaff
          ? sql`
              SELECT y.resident_id, y.education_status, y.employment_status, y.skills, y.consent, y.submitted_at
              FROM bms_youth_registry y
              ORDER BY y.submitted_at DESC
            `
          : sql`
              SELECT resident_id, education_status, employment_status, skills, consent, submitted_at
              FROM bms_youth_registry
              WHERE resident_id = ${session.subjectId}
            `;
        const distributionClaimsQuery = isStaff
          ? sql`
              SELECT id, resident_id, resident_name, purok, program, method, claimed_by, claimed_at
              FROM bms_distribution_claims
              ORDER BY claimed_at DESC
            `
          : Promise.resolve([]);
        const [residentRows, recordRows, youthRows, notificationRows, distributionClaimRows] = await Promise.all([
          residentQuery,
          recordsQuery,
          youthRegistryQuery,
          notificationsQuery,
          distributionClaimsQuery
        ]);
        const residents = residentRows.map(residentFromRow);
        const youthRegistry = Object.fromEntries(youthRows.map(row => [row.resident_id, {
          education: row.education_status,
          employment: row.employment_status,
          skills: row.skills,
          consent: row.consent,
          updatedAt: row.submitted_at
        }]));

        return sendJson(response, 200, {
          residents,
          documents: recordRows.filter(row => row.record_type === 'document').map(recordPayload),
          incidents: recordRows.filter(row => row.record_type === 'incident').map(recordPayload),
          youthRegistry,
          distributionClaims: distributionClaimRows.map(distributionClaimFromRow),
          notifications: notificationRows.map(row => ({
            id: row.id,
            title: row.title,
            message: row.message,
            type: row.type,
            icon: row.icon,
            targetTab: row.target_tab,
            recipientId: isStaff ? 'admin' : session.subjectId,
            read: Boolean(row.read_at),
            time: new Date(row.created_at).toLocaleString('en-PH', {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: 'Asia/Manila'
            })
          }))
        });
      } catch (error) {
        if (error instanceof DatabaseConfigurationError) {
          return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
        }
        console.error('Shared portal data could not be loaded.');
        return sendJson(response, 500, { error: 'Could not load shared portal records. Please try again later.' });
      }
    }

    export async function handleDistributionClaim(request, response) {
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        return sendJson(response, 405, { error: 'Method not allowed.' });
      }

      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        return sendJson(response, 400, { error: error.message });
      }

      const input = normalizeDistributionClaimInput(body);
      if (!input) {
        return sendJson(response, 400, { error: 'Provide a resident ID, a program name, and a valid claim method.' });
      }

      try {
        const sql = await getDatabase();
        const session = await getSession(sql, request);
        if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });
        if (session.role !== 'admin') return sendJson(response, 403, { error: 'Only staff can record relief distribution claims.' });

        const [resident] = await sql`
          SELECT id, full_name, purok
          FROM bms_residents
          WHERE id = ${input.residentId}
          LIMIT 1
        `;
        if (!resident) return sendJson(response, 404, { error: 'The resident ID could not be verified in the database.' });

        const claimId = `CLM-${new Date().getUTCFullYear()}-${randomBytes(8).toString('hex').toUpperCase()}`;
        const [row] = await sql`
          INSERT INTO bms_distribution_claims (
            id, resident_id, resident_name, purok, program, method, claimed_by
          )
          VALUES (
            ${claimId}, ${resident.id}, ${resident.full_name}, ${resident.purok || ''},
            ${input.program}, ${input.method}, ${session.subjectId}
          )
          ON CONFLICT DO NOTHING
          RETURNING id, resident_id, resident_name, purok, program, method, claimed_by, claimed_at
        `;
        if (!row) {
          const [existingClaim] = await sql`
            SELECT id, resident_id, resident_name, purok, program, method, claimed_by, claimed_at
            FROM bms_distribution_claims
            WHERE resident_id = ${resident.id}
              AND LOWER(program) = LOWER(${input.program})
            LIMIT 1
          `;
          if (!existingClaim) throw new Error('The duplicate claim could not be retrieved.');
          return sendJson(response, 409, {
            error: `Already Claimed: ${resident.full_name} already claimed "${input.program}" on ${distributionClaimFromRow(existingClaim).time}.`,
            claim: distributionClaimFromRow(existingClaim)
          });
        }

        return sendJson(response, 201, { claim: distributionClaimFromRow(row) });
      } catch (error) {
        if (error instanceof DatabaseConfigurationError) {
          return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
        }
        console.error('Relief distribution claim could not be saved.');
        return sendJson(response, 500, { error: 'Could not save this distribution claim. Please verify the ledger and try again.' });
      }
    }

    export async function submitYouthRegistry(request, response) {
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        return sendJson(response, 405, { error: 'Method not allowed.' });
      }

      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        return sendJson(response, 400, { error: error.message });
      }

      const education = typeof body?.education === 'string' ? body.education.trim() : '';
      const employment = typeof body?.employment === 'string' ? body.employment.trim() : '';
      const skills = typeof body?.skills === 'string' ? body.skills.trim() : '';
      const consent = body?.consent === true;
      const allowedEducation = [
        'Junior High School',
        'Senior High School',
        'College / University',
        'Technical-Vocational Training',
        'Graduate',
        'Not currently studying'
      ];
      const allowedEmployment = [
        'Student',
        'Employed',
        'Self-employed',
        'Looking for work',
        'Not currently working'
      ];

      if (
        !allowedEducation.includes(education) ||
        !allowedEmployment.includes(employment) ||
        !skills ||
        skills.length > 3000 ||
        !consent
      ) {
        return sendJson(response, 400, { error: 'Please complete the youth application and allow SK contact.' });
      }

      try {
        const sql = await getDatabase();
        const session = await getSession(sql, request);
        if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });
        if (session.role !== 'resident') {
          return sendJson(response, 403, { error: 'Only signed-in residents can submit a youth application.' });
        }

        const resident = await readResidentForSession(sql, session.subjectId);
        if (!resident) {
          return sendJson(response, 403, { error: 'The signed-in resident account could not be verified.' });
        }
        if (calculateAge(resident.dob) < 15 || calculateAge(resident.dob) > 30) {
          return sendJson(response, 403, { error: 'The SK Youth & Skills Registry is available to residents ages 15 to 30.' });
        }

        const [row] = await sql`
          INSERT INTO bms_youth_registry (
            resident_id, education_status, employment_status, skills, consent, submitted_at
          )
          VALUES (${resident.id}, ${education}, ${employment}, ${skills}, ${consent}, NOW())
          ON CONFLICT (resident_id) DO UPDATE SET
            education_status = EXCLUDED.education_status,
            employment_status = EXCLUDED.employment_status,
            skills = EXCLUDED.skills,
            consent = EXCLUDED.consent,
            submitted_at = NOW()
          RETURNING resident_id, education_status, employment_status, skills, consent, submitted_at
        `;

        return sendJson(response, 201, {
          profile: {
            education: row.education_status,
            employment: row.employment_status,
            skills: row.skills,
            consent: row.consent,
            updatedAt: row.submitted_at
          }
        });
      } catch (error) {
        if (error instanceof DatabaseConfigurationError) {
          return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
        }
        console.error('Youth registry submission failed.');
        return sendJson(response, 500, { error: 'Could not submit your youth application. Please try again later.' });
      }
    }

    function calculateAge(dob) {
      const birthDate = new Date(`${String(dob).slice(0, 10)}T00:00:00.000Z`);
      const today = new Date();
      let age = today.getUTCFullYear() - birthDate.getUTCFullYear();
      const birthdayHasPassed = today.getUTCMonth() > birthDate.getUTCMonth()
        || (today.getUTCMonth() === birthDate.getUTCMonth() && today.getUTCDate() >= birthDate.getUTCDate());
      if (!birthdayHasPassed) age -= 1;
      return age;
    }

    export async function handleAnnouncements(request, response) {
      if (!['GET', 'POST', 'PUT', 'DELETE'].includes(request.method)) {
        response.setHeader('Allow', 'GET, POST, PUT, DELETE');
        return sendJson(response, 405, { error: 'Method not allowed.' });
      }

      let body = {};
      if (request.method !== 'GET') {
        try {
          body = await readJsonBody(request);
        } catch (error) {
          return sendJson(response, 400, { error: error.message });
        }
      }

      try {
        const sql = await getDatabase();
        const session = await getSession(sql, request);
        if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });

        if (request.method === 'GET') {
          const [rows, deletedRows] = await Promise.all([
            sql`
              SELECT id, title, category, destination, target, announcement_date, pinned, content
              FROM bms_announcements
              WHERE is_deleted = FALSE
              ORDER BY updated_at DESC, id
            `,
            sql`SELECT id FROM bms_announcements WHERE is_deleted = TRUE`
          ]);
          return sendJson(response, 200, {
            announcements: rows.map(announcementFromRow),
            deletedIds: deletedRows.map(row => row.id)
          });
        }

        if (session.role !== 'admin') {
          return sendJson(response, 403, { error: 'Only staff can manage announcements.' });
        }

        if (request.method === 'POST' || request.method === 'PUT') {
          const announcement = normalizeAnnouncement(body.announcement);
          if (!announcement) {
            return sendJson(response, 400, { error: 'Please provide valid announcement details.' });
          }

          if (request.method === 'POST') {
            const [{ sequence_number: sequenceNumber }] = await sql`
              SELECT nextval('bms_announcement_id_seq') AS sequence_number
            `;
            announcement.id = `ANN-${currentDate().slice(0, 4)}-${String(sequenceNumber).padStart(3, '0')}`;
            const [row] = await sql`
              INSERT INTO bms_announcements (
                id, title, category, destination, target, announcement_date, pinned, content, is_deleted
              )
              VALUES (
                ${announcement.id}, ${announcement.title}, ${announcement.category}, ${announcement.destination},
                ${announcement.target}, ${announcement.date}, ${announcement.pinned},
                ${announcement.content}, FALSE
              )
              RETURNING id, title, category, destination, target, announcement_date, pinned, content
            `;
            return sendJson(response, 201, { announcement: announcementFromRow(row) });
          }

          if (!/^ANN-\d{4}-[A-Za-z0-9-]{1,40}$/.test(announcement.id)) {
            return sendJson(response, 400, { error: 'Please provide a valid announcement identifier.' });
          }
          const [row] = await sql`
            INSERT INTO bms_announcements (
              id, title, category, destination, target, announcement_date, pinned, content, is_deleted
            )
            VALUES (
              ${announcement.id}, ${announcement.title}, ${announcement.category}, ${announcement.destination},
              ${announcement.target}, ${announcement.date}, ${announcement.pinned},
              ${announcement.content}, FALSE
            )
            ON CONFLICT (id) DO UPDATE SET
              title = EXCLUDED.title,
              category = EXCLUDED.category,
              destination = EXCLUDED.destination,
              target = EXCLUDED.target,
              announcement_date = EXCLUDED.announcement_date,
              pinned = EXCLUDED.pinned,
              content = EXCLUDED.content,
              is_deleted = FALSE,
              updated_at = NOW()
            RETURNING id, title, category, destination, target, announcement_date, pinned, content
          `;
          return sendJson(response, 200, { announcement: announcementFromRow(row) });
        }

        const announcementId = typeof body?.id === 'string' ? body.id.trim() : '';
        if (!/^ANN-\d{4}-[A-Za-z0-9-]{1,40}$/.test(announcementId)) {
          return sendJson(response, 400, { error: 'Please provide a valid announcement identifier.' });
        }
        await sql`
          INSERT INTO bms_announcements (id, is_deleted)
          VALUES (${announcementId}, TRUE)
          ON CONFLICT (id) DO UPDATE SET is_deleted = TRUE, updated_at = NOW()
        `;
        return sendJson(response, 200, { deleted: true });
      } catch (error) {
        if (error instanceof DatabaseConfigurationError) {
          return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
        }
        console.error('Shared announcement operation failed.');
        return sendJson(response, 500, { error: 'Could not load or save announcements right now. Please try again later.' });
      }
    }

    export async function handlePortalRecord(request, response) {
      const operation = new URL(request.url || '/', 'http://localhost').searchParams.get('operation');
      if (operation === 'distribution-claim') return handleDistributionClaim(request, response);

      if (!['POST', 'PATCH', 'DELETE'].includes(request.method)) {
        response.setHeader('Allow', 'POST, PATCH, DELETE');
        return sendJson(response, 405, { error: 'Method not allowed.' });
      }

      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        return sendJson(response, 400, { error: error.message });
      }

      try {
        const sql = await getDatabase();
        const session = await getSession(sql, request);
        if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });

        if (request.method === 'POST') {
          if (session.role !== 'resident') return sendJson(response, 403, { error: 'Only signed-in residents can submit requests.' });
          const recordType = body?.type;
          const source = body?.record;
          if (!['document', 'incident'].includes(recordType) || !source || typeof source !== 'object' || Array.isArray(source)) {
            return sendJson(response, 400, { error: 'Please provide a valid resident request.' });
          }
          if (JSON.stringify(source).length > 16 * 1024) {
            return sendJson(response, 413, { error: 'The request details are too large.' });
          }

          const resident = await readResidentForSession(sql, session.subjectId);
          if (!resident) return sendJson(response, 403, { error: 'The signed-in resident account could not be verified.' });
          const year = new Date().getUTCFullYear();
          const shortId = randomBytes(4).toString('hex').toUpperCase();
          const id = `${recordType === 'document' ? 'DOC' : 'INC'}-${year}-${shortId}`;
          const record = recordType === 'document'
            ? {
                ...source,
                id,
                controlNo: `${source.businessApplication ? 'BIZ' : 'BMC'}-${year}-${shortId}`,
                applicantName: resident.fullName,
                requesterId: resident.id,
                purok: resident.purok,
                dateRequested: currentDate(),
                status: 'Pending'
              }
            : {
                ...source,
                id,
                caseNo: `BLT-${year}-${shortId}`,
                complainant: resident.fullName,
                complainantId: resident.id,
                dateFiled: currentDate(),
                status: 'Pending Review'
              };
          const payload = JSON.stringify(record);
          const [row] = await sql`
            INSERT INTO bms_portal_records (id, record_type, resident_id, payload, status)
            VALUES (${id}, ${recordType}, ${resident.id}, ${payload}::jsonb, ${record.status})
            RETURNING id, record_type, resident_id, payload, status
          `;
          return sendJson(response, 201, { record: recordPayload(row) });
        }

        const recordId = typeof body?.id === 'string' ? body.id.trim() : '';
        const recordType = body?.type;
        if (!recordId || recordId.length > 100 || !['document', 'incident'].includes(recordType)) {
          return sendJson(response, 400, { error: 'Please provide a valid request identifier.' });
        }

        if (request.method === 'PATCH') {
          if (session.role !== 'admin') return sendJson(response, 403, { error: 'Only staff can update resident requests.' });
          const source = body?.record;
          if (!source || typeof source !== 'object' || Array.isArray(source) || JSON.stringify(source).length > 16 * 1024) {
            return sendJson(response, 400, { error: 'Please provide valid request updates.' });
          }
          const notificationId = `RNTF-${randomBytes(12).toString('hex')}`;
          const [row] = await sql`
            WITH previous AS (
              SELECT id, status, payload
              FROM bms_portal_records
              WHERE id = ${recordId} AND record_type = ${recordType}
            ),
            updated AS (
              UPDATE bms_portal_records AS portal
              SET payload = ${JSON.stringify({ ...source, id: recordId })}::jsonb,
                  status = ${typeof source.status === 'string' ? source.status.slice(0, 80) : 'Pending'},
                  updated_at = NOW()
              FROM previous
              WHERE portal.id = previous.id
              RETURNING portal.id, portal.record_type, portal.resident_id, portal.payload, portal.status
            ),
            notification_insert AS (
              INSERT INTO bms_resident_notifications (
                id, resident_id, request_id, title, message, type, icon, target_tab
              )
              SELECT
                ${notificationId},
                updated.resident_id,
                updated.id,
                CASE
                  WHEN updated.record_type = 'document' AND updated.status IS DISTINCT FROM previous.status AND updated.status = 'Approved' THEN 'Request approved'
                  WHEN updated.record_type = 'document' AND updated.status IS DISTINCT FROM previous.status AND updated.status = 'Rejected' THEN 'Request declined'
                  WHEN updated.record_type = 'document' AND updated.status IS DISTINCT FROM previous.status THEN 'Request status updated'
                  WHEN updated.record_type = 'document' THEN 'Request details updated'
                  WHEN updated.status IS DISTINCT FROM previous.status AND updated.status = 'Resolved' THEN 'Incident report resolved'
                  WHEN updated.status IS DISTINCT FROM previous.status THEN 'Incident report status updated'
                  ELSE 'Incident report updated'
                END,
                CASE
                  WHEN updated.record_type = 'document' THEN
                    'Your ' || COALESCE(NULLIF(updated.payload->>'docType', ''), 'document') ||
                    ' request (' || COALESCE(NULLIF(updated.payload->>'controlNo', ''), updated.id) || ') ' ||
                    CASE
                      WHEN updated.status IS DISTINCT FROM previous.status THEN 'status changed to ' || updated.status || '.'
                      ELSE 'details were updated by barangay staff. Check your requests for the latest information.'
                    END
                  ELSE
                    'Your blotter report (' || COALESCE(NULLIF(updated.payload->>'caseNo', ''), updated.id) || ') ' ||
                    CASE
                      WHEN updated.status IS DISTINCT FROM previous.status THEN 'status changed to ' || updated.status || '.'
                      ELSE 'details were updated by barangay staff. Check your report for the latest information.'
                    END
                END,
                CASE
                  WHEN updated.status = 'Rejected' THEN 'warning'
                  WHEN updated.status IN ('Approved', 'Issued', 'Resolved') THEN 'success'
                  ELSE 'info'
                END,
                CASE
                  WHEN updated.status = 'Rejected' THEN 'triangle-alert'
                  WHEN updated.status IN ('Approved', 'Issued', 'Resolved') THEN 'circle-check'
                  ELSE 'info'
                END,
                CASE
                  WHEN updated.record_type = 'document' THEN 'request-documents'
                  ELSE 'blotter-reports'
                END
              FROM updated
              JOIN previous ON previous.id = updated.id
              WHERE updated.status IS DISTINCT FROM previous.status
                 OR updated.payload IS DISTINCT FROM previous.payload
              RETURNING id
            )
            SELECT id, record_type, resident_id, payload, status
            FROM updated
          `;
          if (!row) return sendJson(response, 404, { error: 'The resident request was not found.' });
          return sendJson(response, 200, { record: recordPayload(row) });
        }

        const [row] = await sql`
          DELETE FROM bms_portal_records
          WHERE id = ${recordId}
            AND record_type = ${recordType}
            AND (
              ${session.role === 'admin'} OR (
                resident_id = ${session.subjectId} AND (
                  record_type = 'incident' OR status = 'Approved'
                )
              )
            )
          RETURNING id
        `;
        if (!row) return sendJson(response, 404, { error: 'The resident request was not found.' });
        return sendJson(response, 200, { deleted: true });
      } catch (error) {
        if (error instanceof DatabaseConfigurationError) {
          return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
        }
        console.error('Resident request database operation failed.');
        return sendJson(response, 500, { error: 'Could not save this request. Please try again later.' });
      }
    }

    export async function handleResidentNotifications(request, response) {
      if (!['PATCH', 'DELETE'].includes(request.method)) {
        response.setHeader('Allow', 'PATCH, DELETE');
        return sendJson(response, 405, { error: 'Method not allowed.' });
      }

      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        return sendJson(response, 400, { error: error.message });
      }

      try {
        const sql = await getDatabase();
        const session = await getSession(sql, request);
        if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });
        if (!['resident', 'admin'].includes(session.role)) {
          return sendJson(response, 403, { error: 'You cannot manage these notifications.' });
        }
        const isAdmin = session.role === 'admin';

        if (request.method === 'PATCH') {
          if (typeof body?.read !== 'boolean') {
            return sendJson(response, 400, { error: 'Please specify whether the notification should be read.' });
          }
          if (body.all === true) {
            const rows = isAdmin
              ? await sql`
                  UPDATE bms_admin_notifications
                  SET read_at = CASE WHEN ${body.read} THEN COALESCE(read_at, NOW()) ELSE NULL END
                  RETURNING id
                `
              : await sql`
                  UPDATE bms_resident_notifications
                  SET read_at = CASE WHEN ${body.read} THEN COALESCE(read_at, NOW()) ELSE NULL END
                  WHERE resident_id = ${session.subjectId}
                  RETURNING id
                `;
            return sendJson(response, 200, { updated: rows.length });
          }

          const notificationId = typeof body.id === 'string' ? body.id.trim() : '';
          if (!notificationId || notificationId.length > 100) {
            return sendJson(response, 400, { error: 'Please provide a valid notification identifier.' });
          }
          const [row] = isAdmin
            ? await sql`
                UPDATE bms_admin_notifications
                SET read_at = CASE WHEN ${body.read} THEN COALESCE(read_at, NOW()) ELSE NULL END
                WHERE id = ${notificationId}
                RETURNING id
              `
            : await sql`
                UPDATE bms_resident_notifications
                SET read_at = CASE WHEN ${body.read} THEN COALESCE(read_at, NOW()) ELSE NULL END
                WHERE id = ${notificationId} AND resident_id = ${session.subjectId}
                RETURNING id
              `;
          if (!row) return sendJson(response, 404, { error: 'The notification was not found.' });
          return sendJson(response, 200, { updated: true });
        }

        if (body?.all === true && body?.read === true) {
          const rows = isAdmin
            ? await sql`
                DELETE FROM bms_admin_notifications
                WHERE read_at IS NOT NULL
                RETURNING id
              `
            : await sql`
                DELETE FROM bms_resident_notifications
                WHERE resident_id = ${session.subjectId} AND read_at IS NOT NULL
                RETURNING id
              `;
          return sendJson(response, 200, { deleted: rows.length });
        }

        const notificationId = typeof body?.id === 'string' ? body.id.trim() : '';
        if (!notificationId || notificationId.length > 100) {
          return sendJson(response, 400, { error: 'Please provide a valid notification identifier.' });
        }
        if (isAdmin) {
          await sql`
            DELETE FROM bms_admin_notifications
            WHERE id = ${notificationId}
          `;
        } else {
          await sql`
            DELETE FROM bms_resident_notifications
            WHERE id = ${notificationId} AND resident_id = ${session.subjectId}
          `;
        }
        return sendJson(response, 200, { deleted: true });
      } catch (error) {
        if (error instanceof DatabaseConfigurationError) {
          return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
        }
        console.error('Resident notification update failed.');
        return sendJson(response, 500, { error: 'Could not update your notifications. Please try again later.' });
      }
    }

export async function sendApprovedRequestEmail(request, response) {
      if (request.method !== 'POST') {
        response.setHeader('Allow', 'POST');
        return sendJson(response, 405, { error: 'Method not allowed.' });
      }

      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        return sendJson(response, 400, { error: error.message });
      }

      const requestId = typeof body?.requestId === 'string' ? body.requestId.trim() : '';
      if (!requestId || requestId.length > 100) {
        return sendJson(response, 400, { error: 'Please provide a valid request identifier.' });
      }

      try {
        const sql = await getDatabase();
        const session = await getSession(sql, request);
        if (!session) return sendJson(response, 401, { error: 'Please sign in again to continue.' });
        if (session.role !== 'admin') return sendJson(response, 403, { error: 'Only staff can send request approval notifications.' });

        const [record] = await sql`
          SELECT portal.id, portal.status, portal.payload, resident.full_name, resident.email
          FROM bms_portal_records AS portal
          JOIN bms_residents AS resident ON resident.id = portal.resident_id
          WHERE portal.id = ${requestId} AND portal.record_type = 'document'
          LIMIT 1
        `;
        if (!record) return sendJson(response, 404, { error: 'The resident request or its account was not found.' });
        if (record.status !== 'Approved') {
          return sendJson(response, 409, { error: 'The request must be approved before an email can be sent.' });
        }

        const recipientEmail = typeof record.email === 'string' ? record.email.trim() : '';
        if (recipientEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
          return sendJson(response, 422, { error: 'The resident does not have a valid email address on their account.' });
        }

        const [claim] = await sql`
          INSERT INTO bms_email_notifications (
            request_id, notification_type, recipient_email, status
          )
          VALUES (${requestId}, 'request-approved', ${recipientEmail}, 'sending')
          ON CONFLICT (request_id, notification_type) DO UPDATE
          SET recipient_email = EXCLUDED.recipient_email,
              status = 'sending',
              updated_at = NOW(),
              sent_at = NULL
          WHERE bms_email_notifications.status = 'failed'
             OR (
               bms_email_notifications.status = 'sending'
               AND bms_email_notifications.updated_at < NOW() - INTERVAL '5 minutes'
             )
          RETURNING request_id
        `;
        if (!claim) {
          const [existingNotification] = await sql`
            SELECT status
            FROM bms_email_notifications
            WHERE request_id = ${requestId} AND notification_type = 'request-approved'
            LIMIT 1
          `;
          if (existingNotification?.status === 'sent') {
            return sendJson(response, 200, { sent: true, alreadySent: true });
          }
          if (existingNotification?.status === 'sending') {
            return sendJson(response, 202, { sent: false, pending: true });
          }
          throw new Error('Could not claim the request approval email notification.');
        }

        const payload = typeof record.payload === 'string' ? JSON.parse(record.payload) : record.payload;
        const delivery = await sendRequestApprovalEmail({
          email: recipientEmail,
          fullName: record.full_name,
          docType: typeof payload?.docType === 'string' ? payload.docType : 'document',
          controlNo: typeof payload?.controlNo === 'string' ? payload.controlNo : requestId
        });

        if (!delivery.sent) {
          await sql`
            UPDATE bms_email_notifications
            SET status = 'failed', updated_at = NOW()
            WHERE request_id = ${requestId} AND notification_type = 'request-approved'
          `;
          return sendJson(response, delivery.statusCode, { error: delivery.error });
        }

        await sql`
          UPDATE bms_email_notifications
          SET status = 'sent', sent_at = NOW(), updated_at = NOW()
          WHERE request_id = ${requestId} AND notification_type = 'request-approved'
        `;
        return sendJson(response, 200, { sent: true });
      } catch (error) {
        if (error instanceof DatabaseConfigurationError) {
          return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
        }
        console.error('Request approval email notification failed.');
        return sendJson(response, 500, { error: 'The request was approved, but its email notification could not be completed.' });
      }
    }

export async function changeResidentPassword(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    return sendJson(response, 400, { error: error.message });
  }

  const residentId = typeof body?.residentId === 'string' ? body.residentId.trim() : '';
  const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
  if (!residentId || residentId.length > 80 || !currentPassword || !newPassword || newPassword.length < 6 || newPassword.length > 128) {
    return sendJson(response, 400, { error: 'Please provide valid password details.' });
  }

  try {
    const sql = await getDatabase();
    const [row] = await sql`
      SELECT id, password_salt, password_hash
      FROM bms_residents
      WHERE id = ${residentId}
      LIMIT 1
    `;
    if (!row || !(await passwordMatches(currentPassword.trim(), row.password_salt, row.password_hash))) {
      return sendJson(response, 401, { error: 'Your current password is incorrect.' });
    }

    const { salt, hash } = await createPasswordHash(newPassword);
    await sql`
      UPDATE bms_residents
      SET password_salt = ${salt}, password_hash = ${hash}
      WHERE id = ${residentId}
    `;
    return sendJson(response, 200, { changed: true });
  } catch (error) {
    if (error instanceof DatabaseConfigurationError) {
      return sendJson(response, 503, { error: 'Resident database is not configured. Please contact the system administrator.' });
    }
    console.error('Resident password update failed.');
    return sendJson(response, 500, { error: 'Could not change your password right now. Please try again later.' });
  }
}
