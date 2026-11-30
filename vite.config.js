import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import sendRegistrationConfirmation from './api/send-registration-confirmation.js'
import sendApprovedRequestEmail from './api/send-request-approval-email.js'
import handleResidents from './api/residents.js'
import residentLogin from './api/resident-login.js'
import residentPassword from './api/resident-password.js'
import staffLogin from './api/staff-login.js'
import staffPassword from './api/staff-password.js'
import handleAnnouncements from './api/announcements.js'
import handleSession from './api/session.js'
import portalData from './api/portal-data.js'
import portalRecord from './api/portal-records.js'
import youthRegistry from './api/youth-registry.js'

function registrationEmailApi() {
  const endpoints = new Map([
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
  ])
  const installEndpoint = server => {
    server.middlewares.use((request, response, next) => {
      const pathname = request.url.split('?')[0]
      const handler = endpoints.get(pathname)
      if (!handler) return next()
      handler(request, response)
    })
  }

  return {
    name: 'registration-email-api',
    configureServer: installEndpoint,
    configurePreviewServer: installEndpoint
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), registrationEmailApi()],
  build: {
    target: ['chrome111', 'edge111', 'firefox121', 'safari16.2']
  },
  server: {
    port: 3000,
    strictPort: true
  }
})
