import assert from 'node:assert/strict';
import test from 'node:test';
import jpeg from 'jpeg-js';
import {
  analyzeResidentIdOcrPages,
  hasResidentAddressOcrEvidence,
  needsEnhancedResidentIdOcrRetry,
  normalizeDistributionClaimInput,
  normalizeAnnouncement,
  resolveResidentDatabaseUrl,
  sharpenResidentIdImageForOcr
} from './residents-api.js';

test('normalizes valid relief claim input', () => {
  assert.deepEqual(normalizeDistributionClaimInput({
    residentId: ' RES:2026- 001 ',
    program: ' Emergency Food Pack ',
    method: 'QR Camera Scan'
  }), {
    residentId: 'RES:2026- 001',
    program: 'Emergency Food Pack',
    method: 'QR Camera Scan'
  });
});

test('rejects invalid relief claim input and unsupported methods', () => {
  assert.equal(normalizeDistributionClaimInput({ residentId: '', program: 'Food', method: 'Manual Entry' }), null);
  assert.equal(normalizeDistributionClaimInput({ residentId: 'RES-1', program: 'Food', method: 'Unknown' }), null);
  assert.equal(normalizeDistributionClaimInput({ residentId: 'RES-1', program: 'x'.repeat(121), method: 'Manual Entry' }), null);
});

test('defaults announcements to the overview dashboard', () => {
  const announcement = normalizeAnnouncement({
    title: 'Community Assembly',
    category: 'Assembly',
    target: 'All Residents of Brgy. Mercedes',
    date: '2026-01-15',
    content: 'The assembly will be held at the barangay hall.'
  });

  assert.equal(announcement.destination, 'overview');
});

test('accepts the public ledger destination and rejects unsupported destinations', () => {
  const announcement = {
    title: 'Public Notice',
    category: 'Other',
    target: 'All Residents of Brgy. Mercedes',
    date: '2026-01-15',
    content: 'A new public record is available.',
    destination: 'public-ledger'
  };

  assert.equal(normalizeAnnouncement(announcement).destination, 'public-ledger');
  assert.equal(normalizeAnnouncement({ ...announcement, destination: 'external-site' }), null);
});

test('prefers the resident-specific database URL', () => {
  assert.equal(
    resolveResidentDatabaseUrl({
      BMS_RESIDENT_DATABASE_URL: 'postgresql://resident-specific',
      DATABASE_URL: 'postgresql://integration-managed'
    }),
    'postgresql://resident-specific'
  );
});

test('falls back to the Neon integration database URL', () => {
  assert.equal(
    resolveResidentDatabaseUrl({
      BMS_RESIDENT_DATABASE_URL: '',
      DATABASE_URL: 'postgresql://integration-managed'
    }),
    'postgresql://integration-managed'
  );
});

test('accepts readable OCR when one ID page reaches the 40-point confidence threshold', () => {
  const result = analyzeResidentIdOcrPages([
    { text: 'Barangay Mercedes Catbalogan City resident name and address', confidence: 45 },
    { text: 'Additional identification information and official details', confidence: 20 }
  ]);

  assert.equal(result.isReadable, true);
  assert.equal(result.readablePages.length, 2);
});

test('rejects OCR pages when none reaches the confidence threshold', () => {
  const result = analyzeResidentIdOcrPages([
    { text: 'Barangay Mercedes Catbalogan City resident name and address', confidence: 39 }
  ]);

  assert.equal(result.isReadable, false);
});

test('recognizes the barangay and city names without requiring OCR to read short address labels', () => {
  assert.equal(hasResidentAddressOcrEvidence('Brgy. Mercedes, Catbalogan City'), true);
  assert.equal(hasResidentAddressOcrEvidence('Mercedes, Catbalogan'), true);
  assert.equal(hasResidentAddressOcrEvidence('Mercedes'), false);
});

test('does not retry OCR just because the address is not detected', () => {
  assert.equal(needsEnhancedResidentIdOcrRetry({
    isReadable: true,
    recognizedText: 'Juan Dela Cruz'
  }), false);
});

test('retries OCR when the ID is unreadable or its entered number was not recognized', () => {
  assert.equal(needsEnhancedResidentIdOcrRetry({
    isReadable: false,
    recognizedText: ''
  }), true);
  assert.equal(needsEnhancedResidentIdOcrRetry({
    isReadable: true,
    recognizedText: 'Juan Dela Cruz'
  }, '123456789'), true);
});

test('enhances low-contrast ID text for OCR without changing image dimensions', () => {
  const width = 64;
  const height = 48;
  const data = new Uint8Array(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    data[offset] = 178;
    data[offset + 1] = 178;
    data[offset + 2] = 178;
    data[offset + 3] = 255;
  }
  for (let y = 8; y < 40; y += 1) {
    for (const x of [12, 13, 14, 24, 25, 26, 36, 37, 38, 48, 49, 50]) {
      const offset = (y * width + x) * 4;
      data[offset] = 142;
      data[offset + 1] = 142;
      data[offset + 2] = 142;
    }
  }

  const input = jpeg.encode({ data, width, height }, 90).data;
  const enhanced = sharpenResidentIdImageForOcr(input);
  const decoded = jpeg.decode(enhanced, { useTArray: true, formatAsRGBA: true });
  const pixels = Array.from({ length: width * height }, (_, index) => decoded.data[index * 4]);

  assert.equal(decoded.width, width);
  assert.equal(decoded.height, height);
  assert.ok(Math.max(...pixels) - Math.min(...pixels) > 200);
});
