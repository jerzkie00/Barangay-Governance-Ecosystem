const idNumberLabelPattern = /\b(?:PHILSYS(?:\s+CARD)?|NATIONAL\s+ID|IDENTIFICATION(?:\s+CARD)?|DRIVER'?S\s+(?:LICENSE|LICENCE)|PASSPORT|PHILHEALTH|UMID|SSS|GSIS|PCN|CRN|PIN|TIN|ID|CARD|LICENSE|LICENCE)(?:\s*(?:NUMBER|NO\.?|#))?\s*[:#.-]?\s*/i;
const nonIdNumberContextPattern = /\b(?:birth|dob|date|issued|expiry|expires|valid|phone|mobile|contact|telephone|tel|postal\s+code|zip|age)\b/i;

function candidateAfterLabel(value) {
  const tokens = value.match(/[A-Z0-9][A-Z0-9-]*/gi) || [];
  const numberTokens = [];
  for (const token of tokens) {
    if (!/\d/.test(token)) break;
    numberTokens.push(token);
    if (numberTokens.join('').length > 32) return '';
  }

  const candidate = numberTokens.join(' ');
  const normalized = candidate.replace(/[^a-z0-9]/gi, '');
  const digitCount = (normalized.match(/\d/g) || []).length;
  return normalized.length >= 5 && digitCount >= 3 ? candidate : '';
}

function unlabelledCandidate(line, idType) {
  if (nonIdNumberContextPattern.test(line)) return '';

  const tokens = line.match(/[A-Z0-9][A-Z0-9-]*/gi) || [];
  const compact = line.replace(/[^a-z0-9]/gi, '');
  const digitCount = (compact.match(/\d/g) || []).length;
  const letterCount = (compact.match(/[a-z]/gi) || []).length;
  const isPhilippineMobileNumber = /^(?:09\d{9}|639\d{9})$/.test(compact);
  const isNumericIdNumber = letterCount === 0
    && digitCount >= 9
    && digitCount <= 16
    && !isPhilippineMobileNumber;
  const isAlphanumericIdNumber = letterCount > 0
    && digitCount >= 5
    && compact.length <= 24;
  const isPassportNumber = idType === 'passport'
    && letterCount > 0
    && digitCount >= 6
    && compact.length <= 15;
  const isDriversLicenseNumber = idType === 'drivers_license'
    && line.includes('-')
    && digitCount >= 8
    && digitCount <= 12;

  if (
    !isNumericIdNumber &&
    !isAlphanumericIdNumber &&
    !isPassportNumber &&
    !isDriversLicenseNumber
  ) return '';
  if (tokens.some(token => !/\d/.test(token) && token.length > 2)) return '';
  return tokens.join(' ');
}

export function extractResidentIdNumber(text, idType = '') {
  if (typeof text !== 'string') return '';

  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const label = idNumberLabelPattern.exec(lines[index]);
    if (!label) continue;

    const sameLineValue = candidateAfterLabel(lines[index].slice(label.index + label[0].length));
    if (sameLineValue) return sameLineValue;

    for (let nextIndex = index + 1; nextIndex < Math.min(lines.length, index + 3); nextIndex += 1) {
      if (!lines[nextIndex].trim()) continue;
      const nextLineValue = candidateAfterLabel(lines[nextIndex]);
      if (nextLineValue) return nextLineValue;
      break;
    }
  }

  const unlabelledCandidates = lines
    .map(line => unlabelledCandidate(line, idType))
    .filter(Boolean);
  return unlabelledCandidates.length === 1 ? unlabelledCandidates[0] : '';
}
