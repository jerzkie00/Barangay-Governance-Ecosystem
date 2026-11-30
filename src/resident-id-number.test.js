import assert from 'node:assert/strict';
import test from 'node:test';
import { extractResidentIdNumber } from './resident-id-number.js';

test('extracts an ID number following an ID label', () => {
  assert.equal(extractResidentIdNumber('ID No: 1234-5678-9012'), '1234-5678-9012');
});

test('extracts an ID number printed on the line after its label', () => {
  assert.equal(extractResidentIdNumber('Passport Number\nP1234567\nName: Sample Person'), 'P1234567');
});

test('extracts common Philippine ID labels', () => {
  assert.equal(extractResidentIdNumber('PhilSys Card Number: 1234-5678-9012-3456'), '1234-5678-9012-3456');
  assert.equal(extractResidentIdNumber('National ID No.\n1234 5678 9012'), '1234 5678 9012');
});

test('extracts a unique unlabeled long ID number without selecting phone or date values', () => {
  assert.equal(
    extractResidentIdNumber('Cardholder: Sample Person\n1234 5678 9012'),
    '1234 5678 9012'
  );
  assert.equal(
    extractResidentIdNumber('Passport\nP1234567', 'passport'),
    'P1234567'
  );
});

test('extracts shorter unlabeled ID numbers after an ID type is selected', () => {
  assert.equal(extractResidentIdNumber('1234567890', 'other'), '1234567890');
  assert.equal(extractResidentIdNumber('12345678901', 'national_id'), '12345678901');
});

test('does not select an unlabeled Philippine mobile number as an ID number', () => {
  assert.equal(extractResidentIdNumber('09171234567', 'other'), '');
  assert.equal(extractResidentIdNumber('639171234567', 'other'), '');
});

test('does not mistake unlabeled dates or phone numbers for an ID number', () => {
  assert.equal(extractResidentIdNumber('Date of Birth: 1990-01-01\nMobile: 09123456789'), '');
});
