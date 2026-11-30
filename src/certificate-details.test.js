import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCertificateApplicantFields } from './certificate-details.js';

test('uses the values submitted on the certificate request over resident profile values', () => {
  const result = resolveCertificateApplicantFields({
    applicantName: 'Account Name',
    purok: 'Purok 1',
    purpose: 'Scholarship',
    applicantDetails: {
      fullName: 'Request Form Name',
      address: 'Purok 4',
      age: '22',
      dateOfBirth: '2004-03-15',
      civilStatus: 'Married',
      nationality: 'Filipino'
    }
  }, {
    fullName: 'Account Name',
    purok: 'Purok 1',
    age: 30,
    dob: '1996-01-01',
    civilStatus: 'Single',
    nationality: 'Other'
  });

  assert.deepEqual(result, {
    fullName: 'Request Form Name',
    address: 'Purok 4',
    age: '22',
    dateOfBirth: '2004-03-15',
    civilStatus: 'Married',
    nationality: 'Filipino',
    purpose: 'Scholarship'
  });
});

test('uses resident profile values as fallbacks for older certificate requests', () => {
  const result = resolveCertificateApplicantFields({
    purpose: 'Employment'
  }, {
    fullName: 'Resident Name',
    purok: 'Purok 2',
    age: 25,
    dob: '2001-08-20',
    civilStatus: 'Single',
    nationality: 'Filipino'
  });

  assert.deepEqual(result, {
    fullName: 'Resident Name',
    address: 'Purok 2',
    age: '25',
    dateOfBirth: '2001-08-20',
    civilStatus: 'Single',
    nationality: 'Filipino',
    purpose: 'Employment'
  });
});
