import { createReadStream } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import sendRegistrationConfirmation from './api/send-registration-confirmation.js';
import sendApprovedRequestEmail from './api/send-request-approval-email.js';
import handleResidents from './api/residents.js';
import residentLogin from './api/resident-login.js';
import residentPassword from './api/resident-password.js';
import staffLogin from './api/staff-login.js';
import staffPassword from './api/staff-password.js';
import handleAnnouncements from './api/announcements.js';
import handleSession from './api/session.js';
import portalData from './api/portal-data.js';
import portalRecord from './api/portal-records.js';
import youthRegistry from './api/youth-registry.js';

const rootDirectory = fileURLToPath(new URL('.', import.meta.url));
const distDirectory = resolve(rootDirectory, 'dist');
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp'
};
const apiEndpoints = new Map([
  ['/api/send-registration-confirmation', sendRegistrationConfirmation],
  ['/api/send-request-approval-email', sendApprovedRequestEmail],
  ['/api/residents', handleResidents],
  ['/api/resident-login', residentLogin],
  ['/api/resident-password', residentPassword],
  ['/api/staff-login', staffLogin],
  ['/api/staff-password', staffPassword],
  ['/api/announcements', handleAnnouncements],
  ['/api/session', handleSession],
  ['/api/portal-data', portalData],
  ['/api/portal-records', portalRecord],
  ['/api/youth-registry', youthRegistry]
]);

async function serveStaticFile(request, response) {
  const requestUrl = new URL(request.url, 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(requestUrl.pathname);
  } catch {
    response.writeHead(400).end('Invalid URL.');
    return;
  }

  let filePath = resolve(distDirectory, `.${pathname}`);
  if (filePath !== distDirectory && !filePath.startsWith(`${distDirectory}${sep}`)) {
    response.writeHead(403).end('Forbidden.');
    return;
  }

  try {
    await access(filePath);
    if ((await stat(filePath)).isDirectory()) filePath = join(filePath, 'index.html');
    await access(filePath);
  } catch {
    filePath = join(distDirectory, 'index.html');
  }

  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      response.writeHead(404).end('Not found.');
      return;
    }
    response.writeHead(200, {
      'Content-Length': fileStat.size,
      'Content-Type': contentTypes[extname(filePath).toLowerCase()] || 'application/octet-stream'
    });
    if (request.method === 'HEAD') {
      response.end();
    } else {
      createReadStream(filePath).pipe(response);
    }
  } catch {
    response.writeHead(404).end('Not found.');
  }
}

const server = createServer((request, response) => {
  const endpoint = apiEndpoints.get(request.url.split('?')[0]);
  if (endpoint) {
    endpoint(request, response);
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end('Method not allowed.');
    return;
  }
  serveStaticFile(request, response);
});

const port = Number(process.env.PORT) || 4173;
server.listen(port, '0.0.0.0', () => {
  console.log(`Barangay Mercedes portal listening on port ${port}.`);
});
