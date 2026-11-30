function textValue(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).trim();
}

export function resolveCertificateApplicantFields(documentRecord, residentRecord = null) {
  const details = documentRecord?.applicantDetails
    && typeof documentRecord.applicantDetails === 'object'
    && !Array.isArray(documentRecord.applicantDetails)
    ? documentRecord.applicantDetails
    : {};

  return {
    fullName: textValue(details.fullName)
      || textValue(documentRecord?.applicantName)
      || textValue(residentRecord?.fullName),
    address: textValue(details.address)
      || textValue(documentRecord?.purok)
      || textValue(residentRecord?.purok),
    age: textValue(details.age) || textValue(residentRecord?.age),
    dateOfBirth: textValue(details.dateOfBirth) || textValue(residentRecord?.dob),
    civilStatus: textValue(details.civilStatus) || textValue(residentRecord?.civilStatus),
    nationality: textValue(details.nationality) || textValue(residentRecord?.nationality),
    purpose: textValue(documentRecord?.purpose)
  };
}
