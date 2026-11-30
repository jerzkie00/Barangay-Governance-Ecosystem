import { getCurrentSession, logout } from '../server/residents-api.js';

export default function handleSession(request, response) {
  if (request.method === 'GET') return getCurrentSession(request, response);
  return logout(request, response);
}
