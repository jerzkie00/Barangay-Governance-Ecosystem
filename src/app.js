import './styles.css';
import { resolveCertificateApplicantFields } from './certificate-details.js';
import { readResidentIdNumber } from './resident-id-ocr.js';

/* ==========================================================================
   BARANGAY GOVERNANCE ECOSYSTEM - MAIN JAVASCRIPT ENGINE
   Brgy. Mercedes, Catbalogan City, Samar • Samar State University Capstone
   ========================================================================== */

(function () {
  'use strict';

  // --------------------------------------------------------------------------
  // 1. Initial Data Configuration for Brgy. Mercedes
  // --------------------------------------------------------------------------
  const SEED_DATA = {
    residents: [],
    documents: [],
    incidents: [],
    distributionClaims: [],
    budgetProposals: [
      { id: "BUD-2026-001", title: "Purok 3 Flood Drainage Improvements", summary: "Clear and widen drainage routes near the central residential area.", sector: "Disaster Resilience", budget: "PHP 850,000", votes: 0, votedBy: [], feedback: [] },
      { id: "BUD-2026-002", title: "Senior Citizen Wellness Program", summary: "Monthly checkups, medicine support, and mobility activities for seniors.", sector: "Health", budget: "PHP 420,000", votes: 0, votedBy: [], feedback: [] },
      { id: "BUD-2026-003", title: "Street Lighting and Repairs", summary: "Install solar lights and repair priority roads across Puroks 1 to 8.", sector: "Infrastructure", budget: "PHP 1,200,000", votes: 0, votedBy: [], feedback: [] }
    ],
    youthRegistry: {},
    ledgerRecords: [
      { type: "Ordinance", reference: "ORD-2026-001", title: "Community Disaster Preparedness and Evacuation Readiness", date: "2026-07-12", summary: "Requires annual household preparedness checks and updated evacuation rosters." },
      { type: "Executive Order", reference: "EO-2026-002", title: "Rainy Season Emergency Coordination", date: "2026-07-20", summary: "Activates barangay monitoring teams for river, drainage, and coastal conditions." },
      { type: "Budget Project", reference: "BUD-2026-001", title: "Purok 3 Flood Drainage Improvements", date: "2026-08-01", summary: "Allocation: PHP 850,000 · Completion: 45% · Implementing office: Barangay Engineering Desk." }
    ],
    announcements: [
      {
        id: "ANN-2026-001",
        title: "BARANGAY GENERAL ASSEMBLY & PUBLIC CONSULTATION",
        category: "Assembly",
        target: "All Residents of Purok 1 to 8",
        date: "2026-08-14",
        pinned: true,
        content: "Notice is hereby given to all residents of Brgy. Mercedes for the 2nd Semester Barangay General Assembly at the Mercedes Covered Court. Agenda includes Barangay Budget Report, SK Youth Development Plan, and Ordinance Consultation."
      },
      {
        id: "ANN-2026-002",
        title: "FREE DENTAL, MEDICAL & OPTICAL MISSION",
        category: "Health & Medical",
        target: "Senior Citizens, Children & PWDs",
        date: "2026-08-16",
        pinned: false,
        content: "In partnership with Samar Provincial Health Office, Brgy. Mercedes will conduct a free medical & optical checkup with free prescription glasses and vitamins at the Barangay Health Center from 8:00 AM to 3:00 PM."
      },
      {
        id: "ANN-2026-003",
        title: "FISHERFOLK & FARMER FUEL SUBSIDY (AYUDA) DISTRIBUTION",
        category: "Financial / Ayuda",
        target: "Registered Fisherfolk & Farmers (Purok 1 & 7)",
        date: "2026-08-18",
        pinned: false,
        content: "Distribution of LGU Fuel & Fertilizer Subsidies for registered agricultural and coastal workers will take place at the Barangay Hall lobby. Please present your Barangay Resident ID."
      }
    ],
    appointments: [],
    auditLogs: [
      { action: "System initialized for Barangay Mercedes Governance Portal", time: "Just now" }
    ],
    notifications: [
      {
        id: "NTF-2026-001",
        title: "Welcome to Barangay Mercedes Portal",
        message: "Digital governance ecosystem initialized for citizen services and document processing.",
        type: "info",
        icon: "shield-check",
        time: "Just now",
        read: false,
        targetTab: "overview"
      },
      {
        id: "NTF-2026-002",
        title: "Barangay General Assembly",
        message: "2nd Semester General Assembly notice posted on bulletin board.",
        type: "urgent",
        icon: "alert-triangle",
        time: "Today",
        read: false,
        recipientId: "all",
        targetTab: "announcements"
      }
    ]
  };

  // Initial Staff Database for Brgy. Mercedes
  const SEED_STAFF = [
    {
      id: "STF-2026-001",
      fullName: "Barangay Administrator",
      position: "Punong Barangay",
      email: "admin@mercedes.gov.ph",
      contact: "0917-000-0001",
      role: "admin"
    },
    {
      id: "STF-2026-002",
      fullName: "Barangay Secretary",
      position: "Barangay Secretary",
      email: "secretary@mercedes.gov.ph",
      contact: "0918-000-0002",
      role: "admin"
    },
    {
      id: "STF-2026-003",
      fullName: "Barangay Treasurer",
      position: "Barangay Treasurer",
      email: "treasurer@mercedes.gov.ph",
      contact: "0920-000-0003",
      role: "admin"
    },
    {
      id: "STF-2026-004",
      fullName: "SK Chairperson",
      position: "SK Chairperson",
      email: "skchair@mercedes.gov.ph",
      contact: "0922-000-0004",
      role: "admin"
    }
  ];

  // --------------------------------------------------------------------------
  // 2. Application State Management
  // --------------------------------------------------------------------------
  let activeNotifFilter = 'all';
  let editingIncidentId = null;
  let pendingDeleteIncidentId = null;
  let pickingIncidentLocation = false;
  let selectedProfilePicture = null;

  function getRememberMePreference() {
    return localStorage.getItem("bms_remember_me") === "true";
  }

  const localUserDataResetKey = "bms_local_user_data_reset_v1";
  const shouldResetLocalUserData = localStorage.getItem(localUserDataResetKey) !== "true";

  let databasePromise = null;
  let databaseWriteQueue = Promise.resolve();
  let databaseRestorePromise = Promise.resolve();
  let persistenceFailureNotified = false;
  let sharedDataSyncInFlight = null;
  let sharedAnnouncementSyncInFlight = null;
  let sharedDataPoll = null;
  let sharedAnnouncementPoll = null;
  let reliefQrScannerControls = null;
  let reliefQrCameraRequestId = 0;
  const cloudRecordIds = {
    documents: new Set(),
    incidents: new Set()
  };
  const deletedSharedRecordIds = {
    documents: new Set(),
    incidents: new Set()
  };
  let protectedResidentRecords = [];
  let deletedResidentIds = new Set();
  try {
    const storedDeletedResidentIds = JSON.parse(localStorage.getItem("bms_deleted_resident_ids") || "[]");
    if (Array.isArray(storedDeletedResidentIds)) {
      deletedResidentIds = new Set(storedDeletedResidentIds.filter(id => typeof id === "string"));
    }
  } catch (error) {
    console.warn("Deleted resident record list could not be restored:", error);
    localStorage.removeItem("bms_deleted_resident_ids");
  }
  const residentAccountUpdates = new Map();
  const residentEditableAccountFields = [
    "fullName",
    "firstName",
    "middleName",
    "lastName",
    "contact",
    "email",
    "occupation",
    "profilePicture",
    "initials",
    "password"
  ];

  function residentIdentity(resident) {
    return resident.id ? `id:${resident.id}` : null;
  }

  function residentFingerprint(resident) {
    return JSON.stringify(resident);
  }

  function mergeResidentRecords(protectedRecords, currentRecords) {
    const protectedById = new Map();
    protectedRecords.forEach((resident) => {
      const id = residentIdentity(resident);
      if (id && !protectedById.has(id)) protectedById.set(id, resident);
    });

    const merged = [];
    const includedIds = new Set();
    const includedFingerprints = new Set();
    const append = (resident) => {
      if (resident?.id && deletedResidentIds.has(resident.id)) return;
      const fingerprint = residentFingerprint(resident);
      if (includedFingerprints.has(fingerprint)) return;
      includedFingerprints.add(fingerprint);
      merged.push(resident);
    };

    currentRecords.forEach((resident) => {
      const id = residentIdentity(resident);
      if (id && includedIds.has(id)) return;
      if (id) includedIds.add(id);
      append(id && protectedById.has(id) ? protectedById.get(id) : resident);
    });
    protectedRecords.forEach((resident) => {
      append(resident);
    });

    return JSON.parse(JSON.stringify(merged));
  }

  function collectResidentRecords(...recordLists) {
    const merged = [];
    const includedIds = new Set();
    const includedFingerprints = new Set();
    recordLists.flat().forEach((resident) => {
      if (resident?.id && deletedResidentIds.has(resident.id)) return;
      if (resident?.id && includedIds.has(resident.id)) return;
      if (resident?.id) includedIds.add(resident.id);
      const fingerprint = residentFingerprint(resident);
      if (includedFingerprints.has(fingerprint)) return;
      includedFingerprints.add(fingerprint);
      merged.push(resident);
    });
    return JSON.parse(JSON.stringify(merged));
  }

  function protectResidentRecords() {
    appState.data.residents = mergeResidentRecords(
      protectedResidentRecords,
      Array.isArray(appState.data.residents) ? appState.data.residents : []
    );
    protectedResidentRecords = mergeResidentRecords(protectedResidentRecords, appState.data.residents);
  }

  function updateResidentAccount(resident, updates, persisted = false) {
    if (!resident?.id) return;

    const allowedUpdates = {};
    residentEditableAccountFields.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(updates, field)) {
        allowedUpdates[field] = updates[field];
      }
    });

    Object.assign(resident, allowedUpdates);
    const protectedRecord = protectedResidentRecords.find(item => item.id === resident.id);
    if (protectedRecord) Object.assign(protectedRecord, allowedUpdates);

    if (persisted) {
      residentAccountUpdates.delete(resident.id);
      return;
    }

    const pendingUpdates = residentAccountUpdates.get(resident.id) || {};
    Object.assign(pendingUpdates, allowedUpdates);
    residentAccountUpdates.set(resident.id, pendingUpdates);
  }

  function openDatabase() {
    if (!('indexedDB' in window)) {
      return Promise.reject(new Error('IndexedDB is not supported in this browser.'));
    }
    if (databasePromise) return databasePromise;

    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('bms_database', 1);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        const storeNames = ['residents', 'staff', 'data', 'currentUser', 'settings'];

        storeNames.forEach((storeName) => {
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName, { keyPath: 'id' });
          }
        });
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          databasePromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        databasePromise = null;
        reject(request.error || new Error('Failed to open the database.'));
      };
    });

    return databasePromise;
  }

  function readDatabaseRecord(storeName, key) {
    return new Promise((resolve, reject) => {
      openDatabase().then((db) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const request = store.get(key);

        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error(`Failed to read ${storeName}.`));
      }).catch(reject);
    });
  }

  async function persistDatabaseSnapshot() {
    protectResidentRecords();
    appState.data.deletedResidentIds = Array.from(deletedResidentIds);
    const dataSnapshotValue = JSON.parse(JSON.stringify(appState.data || {}));
    const residents = Array.isArray(dataSnapshotValue.residents) ? dataSnapshotValue.residents : [];
    const snapshots = [
      ['residents', { id: 'resident-root', residents, deletedResidentIds: Array.from(deletedResidentIds) }],
      ['staff', { id: 'staff-root', staff: JSON.parse(JSON.stringify(appState.staffList || [])) }],
      ['data', { id: 'data-root', data: dataSnapshotValue }],
      ['currentUser', { id: 'current-user', user: appState.currentUser ? JSON.parse(JSON.stringify(appState.currentUser)) : null }],
      ['settings', { id: 'settings-root', role: appState.role, theme: appState.theme }]
    ];

    const write = databaseWriteQueue.then(async () => {
      const db = await openDatabase();
      await new Promise((resolve, reject) => {
        const storeNames = snapshots.map(([storeName]) => storeName);
        const tx = db.transaction(storeNames, 'readwrite');
        const residentStore = tx.objectStore('residents');
        const dataStore = tx.objectStore('data');
        const residentRootRequest = residentStore.get('resident-root');
        const dataRootRequest = dataStore.get('data-root');
        let existingResidentRoot = null;
        let existingDataRoot = null;
        let readsRemaining = 2;

        const writeSnapshot = () => {
          readsRemaining -= 1;
          if (readsRemaining > 0) return;

          const existingRecords = collectResidentRecords(
            Array.isArray(existingResidentRoot?.residents) ? existingResidentRoot.residents : [],
            Array.isArray(existingDataRoot?.data?.residents) ? existingDataRoot.data.residents : []
          );
          deletedResidentIds = new Set([
            ...deletedResidentIds,
            ...(Array.isArray(existingResidentRoot?.deletedResidentIds) ? existingResidentRoot.deletedResidentIds : []),
            ...(Array.isArray(existingDataRoot?.data?.deletedResidentIds) ? existingDataRoot.data.deletedResidentIds : [])
          ]);
          appState.data.deletedResidentIds = Array.from(deletedResidentIds);
          try {
            localStorage.setItem("bms_deleted_resident_ids", JSON.stringify(Array.from(deletedResidentIds)));
          } catch (error) {
            console.warn("Deleted resident record list could not be cached:", error);
          }
          const retainedResidents = mergeResidentRecords(existingRecords, residents).map((resident) => {
            const updates = residentAccountUpdates.get(resident.id);
            return updates ? { ...resident, ...updates } : resident;
          });
          const dataRecord = {
            id: 'data-root',
            data: {
              ...dataSnapshotValue,
              residents: retainedResidents,
              deletedResidentIds: Array.from(deletedResidentIds)
            }
          };

          snapshots.forEach(([storeName, record]) => {
            if (storeName === 'residents') {
              residentStore.put({
                id: 'resident-root',
                residents: retainedResidents,
                deletedResidentIds: Array.from(deletedResidentIds)
              });
            } else if (storeName === 'data') {
              dataStore.put(dataRecord);
            } else {
              tx.objectStore(storeName).put(record);
            }
          });
        };

        residentRootRequest.onsuccess = () => {
          existingResidentRoot = residentRootRequest.result;
          writeSnapshot();
        };
        dataRootRequest.onsuccess = () => {
          existingDataRoot = dataRootRequest.result;
          writeSnapshot();
        };
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Failed to persist the application snapshot.'));
        tx.onabort = () => reject(tx.error || new Error('Failed to persist the application snapshot.'));
      });
    });

    databaseWriteQueue = write.then(() => {
      persistenceFailureNotified = false;
      return true;
    }, (error) => {
      console.error('IndexedDB persistence failed:', error);
      if (!persistenceFailureNotified) {
        persistenceFailureNotified = true;
        showToast(
          "Database save failed",
          "The latest changes could not be saved. Keep this page open and contact the system administrator.",
          "error"
        );
      }
      return false;
    });
    return databaseWriteQueue;
  }

  async function requestPersistentStorage() {
    if (!navigator.storage?.persist) return;

    try {
      if (await navigator.storage.persisted()) return;
      const granted = await navigator.storage.persist();
      if (!granted) {
        console.info('Persistent browser storage is unavailable; IndexedDB remains the active local store.');
      }
    } catch (error) {
      console.warn('Could not request persistent browser storage:', error);
    }
  }

  async function restoreDatabaseSnapshot() {
    try {
      const [residentRoot, staffRoot, dataRoot, settingsRoot] = await Promise.all([
        readDatabaseRecord('residents', 'resident-root'),
        readDatabaseRecord('staff', 'staff-root'),
        readDatabaseRecord('data', 'data-root'),
        readDatabaseRecord('settings', 'settings-root')
      ]);

      const currentResidents = Array.isArray(appState.data.residents) ? appState.data.residents : [];
      if (staffRoot && Array.isArray(staffRoot.staff)) {
        appState.staffList = staffRoot.staff;
      }
      if (dataRoot && dataRoot.data) {
        appState.data = { ...appState.data, ...dataRoot.data };
      }
      deletedResidentIds = new Set([
        ...deletedResidentIds,
        ...(Array.isArray(appState.data.deletedResidentIds) ? appState.data.deletedResidentIds : []),
        ...(Array.isArray(residentRoot?.deletedResidentIds) ? residentRoot.deletedResidentIds : [])
      ]);
      const persistedResidents = collectResidentRecords(
        Array.isArray(residentRoot?.residents) ? residentRoot.residents : [],
        Array.isArray(dataRoot?.data?.residents) ? dataRoot.data.residents : []
      );
      appState.data.residents = mergeResidentRecords(persistedResidents, currentResidents).map((resident) => {
        const updates = residentAccountUpdates.get(resident.id);
        return updates ? { ...resident, ...updates } : resident;
      });
      appState.data.deletedResidentIds = Array.from(deletedResidentIds);
      try {
        localStorage.setItem("bms_deleted_resident_ids", JSON.stringify(Array.from(deletedResidentIds)));
      } catch (error) {
        console.warn("Deleted resident record list could not be cached:", error);
      }
      protectedResidentRecords = mergeResidentRecords([], appState.data.residents);
      if (settingsRoot) {
        appState.role = settingsRoot.role || appState.role;
        appState.theme = settingsRoot.theme || appState.theme;
      }
      if (!dataRoot) {
        await persistDatabaseSnapshot();
      }
      try {
        localStorage.setItem("bms_governance_data", JSON.stringify(appState.data));
        localStorage.setItem("bms_staff_list", JSON.stringify(appState.staffList));
        localStorage.setItem("bms_deleted_resident_ids", JSON.stringify(Array.from(deletedResidentIds)));
      } catch (error) {
        console.warn('Local storage cache could not be updated; IndexedDB remains the primary store:', error);
      }
    } catch (error) {
      console.warn('IndexedDB restore failed:', error);
    }
  }

  function saveUserState(rememberMe = getRememberMePreference()) {
    if (appState.currentUser && rememberMe) {
      localStorage.setItem('bms_current_user', JSON.stringify(appState.currentUser));
      localStorage.setItem('bms_remember_me', 'true');
      localStorage.setItem('bms_last_logged_in', JSON.stringify(appState.currentUser));
    } else {
      localStorage.removeItem('bms_current_user');
      localStorage.setItem('bms_remember_me', 'false');
      localStorage.removeItem('bms_last_logged_in');
    }

    persistDatabaseSnapshot();
  }

  let editingAnnouncementId = null;

  let appState = {
    role: "resident", // 'resident' | 'admin'
    theme: "light",    // 'light' | 'dark'
    activeTab: localStorage.getItem("bms_active_tab") || "overview",
    currentUser: (() => {
      if (shouldResetLocalUserData) {
        localStorage.removeItem("bms_current_user");
        localStorage.removeItem("bms_last_logged_in");
        localStorage.setItem("bms_remember_me", "false");
        return null;
      }
      const rememberMe = getRememberMePreference();
      let storedUser = null;
      try {
        const savedUser = JSON.parse(localStorage.getItem("bms_current_user") || localStorage.getItem("bms_last_logged_in") || "null");
        storedUser = rememberMe ? savedUser : null;
      } catch {
        localStorage.removeItem("bms_current_user");
        localStorage.removeItem("bms_last_logged_in");
      }
      return storedUser || null;
    })(),
    staffList: (() => {
      let storedStaff = null;
      try {
        storedStaff = JSON.parse(localStorage.getItem("bms_staff_list"));
      } catch {
        localStorage.removeItem("bms_staff_list");
      }
      if (storedStaff) return storedStaff;
      return SEED_STAFF;
    })(),
    data: (() => {
      let stored = null;
      try {
        stored = JSON.parse(localStorage.getItem("bms_governance_data"));
      } catch {
        localStorage.removeItem("bms_governance_data");
      }
      if (stored) {
        if (Array.isArray(stored.deletedResidentIds)) {
          deletedResidentIds = new Set([
            ...deletedResidentIds,
            ...stored.deletedResidentIds.filter(id => typeof id === "string")
          ]);
        }
        stored.residents = (Array.isArray(stored.residents) ? stored.residents : SEED_DATA.residents)
          .filter(resident => !deletedResidentIds.has(resident.id));
        stored.documents = Array.isArray(stored.documents) && stored.documents.length > 0 ? stored.documents : SEED_DATA.documents;
        stored.incidents = Array.isArray(stored.incidents) && stored.incidents.length > 0 ? stored.incidents : SEED_DATA.incidents;
        stored.distributionClaims = Array.isArray(stored.distributionClaims) ? stored.distributionClaims : [];
        stored.budgetProposals = Array.isArray(stored.budgetProposals) ? stored.budgetProposals : SEED_DATA.budgetProposals;
        stored.youthRegistry = stored.youthRegistry && typeof stored.youthRegistry === "object" ? stored.youthRegistry : {};
        stored.ledgerRecords = Array.isArray(stored.ledgerRecords) ? stored.ledgerRecords : SEED_DATA.ledgerRecords;
        stored.announcements = Array.isArray(stored.announcements) ? stored.announcements : SEED_DATA.announcements;
        stored.appointments = Array.isArray(stored.appointments) ? stored.appointments : [];
        stored.auditLogs = Array.isArray(stored.auditLogs) ? stored.auditLogs : [];
        if (!stored.notifications) stored.notifications = SEED_DATA.notifications;
        return stored;
      }
      return {
        ...SEED_DATA,
        residents: SEED_DATA.residents.filter(resident => !deletedResidentIds.has(resident.id))
      };
    })()
  };

  // Save State Helper
  function saveData() {
    protectResidentRecords();
    const persistence = persistDatabaseSnapshot();
    try {
      localStorage.setItem("bms_governance_data", JSON.stringify(appState.data));
      localStorage.setItem("bms_deleted_resident_ids", JSON.stringify(Array.from(deletedResidentIds)));
    } catch (error) {
      console.warn('Local storage cache could not be updated; IndexedDB remains the primary store:', error);
    }
    return persistence;
  }

  async function resetLegacyUserData() {
    protectedResidentRecords = [];
    deletedResidentIds = new Set();
    residentAccountUpdates.clear();
    cloudRecordIds.documents.clear();
    cloudRecordIds.incidents.clear();
    deletedSharedRecordIds.documents.clear();
    deletedSharedRecordIds.incidents.clear();
    appState.currentUser = null;
    appState.role = "resident";
    appState.staffList = [...SEED_STAFF];
    appState.data.residents = [];
    appState.data.documents = [];
    appState.data.incidents = [];
    appState.data.distributionClaims = [];
    appState.data.youthRegistry = {};
    appState.data.appointments = [];
    appState.data.auditLogs = [];
    appState.data.notifications = [];
    appState.data.budgetProposals = (appState.data.budgetProposals || []).map(proposal => ({
      ...proposal,
      votes: 0,
      votedBy: [],
      feedback: []
    }));

    localStorage.removeItem("bms_current_user");
    localStorage.removeItem("bms_last_logged_in");
    localStorage.removeItem("bms_deleted_resident_ids");
    localStorage.setItem("bms_remember_me", "false");
    localStorage.setItem("bms_staff_list", JSON.stringify(appState.staffList));

    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["residents", "data"], "readwrite");
      tx.objectStore("residents").clear();
      tx.objectStore("data").clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error || new Error("Failed to clear legacy resident data."));
      tx.onabort = () => reject(tx.error || new Error("Failed to clear legacy resident data."));
    });

    if (!await persistDatabaseSnapshot()) {
      throw new Error("Failed to save the cleared resident data.");
    }
    localStorage.setItem("bms_governance_data", JSON.stringify(appState.data));
    localStorage.setItem("bms_deleted_resident_ids", "[]");
    localStorage.setItem(localUserDataResetKey, "true");
  }

  async function portalApiRequest(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(result.error || 'The shared portal service could not complete the request.');
      error.status = response.status;
      throw error;
    }
    return result;
  }

  function stopReliefQrCamera() {
    reliefQrCameraRequestId += 1;
    reliefQrScannerControls?.stop();
    reliefQrScannerControls = null;

    const video = document.getElementById('reliefQrVideo');
    const stream = video?.srcObject;
    if (stream && typeof stream.getTracks === 'function') {
      stream.getTracks().forEach(track => track.stop());
    }
    if (video) {
      video.pause();
      video.srcObject = null;
    }
    document.getElementById('reliefQrCameraPanel')?.classList.add('hidden');
  }

  async function syncSharedPortalData() {
    if (sharedDataSyncInFlight) return sharedDataSyncInFlight;
    sharedDataSyncInFlight = (async () => {
      const result = await portalApiRequest('/api/portal-data');
      let changed = false;
      let newRequestCount = 0;
      let newNotificationCount = 0;
      const remoteResidents = Array.isArray(result.residents) ? result.residents : [];
      const remoteResidentIds = new Set(remoteResidents.map(resident => resident.id));
      const localResidents = appState.data.residents || [];
      if (appState.role === 'admin') {
        localResidents.forEach(resident => {
          if (resident.id && resident.email && !remoteResidentIds.has(resident.id)) {
            deletedResidentIds.add(resident.id);
          }
        });
      }
      const residentById = new Map((appState.role === 'admin'
        ? localResidents.filter(resident =>
          !deletedResidentIds.has(resident.id) && (!resident.email || remoteResidentIds.has(resident.id))
        )
        : localResidents
      ).map(resident => [resident.id, resident]));
      remoteResidents.forEach(resident => residentById.set(resident.id, {
        ...residentById.get(resident.id),
        ...resident
      }));
      const residents = Array.from(residentById.values());
      if (JSON.stringify(residents) !== JSON.stringify(appState.data.residents || [])) {
        appState.data.residents = residents;
        changed = true;
      }
      if (appState.role === 'admin') {
        protectedResidentRecords = mergeResidentRecords([], residents);
      }

      ['documents', 'incidents'].forEach(key => {
        const remoteRecords = (Array.isArray(result[key]) ? result[key] : [])
          .filter(record => !deletedSharedRecordIds[key].has(record.id));
        newRequestCount += remoteRecords.filter(record => !cloudRecordIds[key].has(record.id)).length;
        const localRecords = (appState.data[key] || []).filter(record =>
          !cloudRecordIds[key].has(record.id) && !deletedSharedRecordIds[key].has(record.id)
        );
        const mergedRecords = [...remoteRecords, ...localRecords];
        const currentRecords = appState.data[key] || [];
        if (JSON.stringify(mergedRecords) !== JSON.stringify(currentRecords)) changed = true;
        appState.data[key] = mergedRecords;
        cloudRecordIds[key] = new Set(remoteRecords.map(record => record.id));
      });

      const currentNotifications = appState.data.notifications || [];
      const currentNotificationIds = new Set(currentNotifications.map(notification => notification.id));
      const remoteNotifications = Array.isArray(result.notifications) ? result.notifications : [];
      newNotificationCount = remoteNotifications.filter(notification =>
        !currentNotificationIds.has(notification.id) && isVisibleNotification(notification)
      ).length;
      const localNotifications = currentNotifications.filter(notification =>
        !isSharedPortalNotification(notification)
      );
      const mergedNotifications = [...remoteNotifications, ...localNotifications];
      if (JSON.stringify(mergedNotifications) !== JSON.stringify(currentNotifications)) changed = true;
      appState.data.notifications = mergedNotifications;

      const currentYouthProfiles = appState.data.youthRegistry || {};
      const remoteYouthProfiles = result.youthRegistry && typeof result.youthRegistry === 'object'
        ? result.youthRegistry
        : {};
      const newYouthCount = Object.keys(remoteYouthProfiles)
        .filter(residentId => !Object.prototype.hasOwnProperty.call(currentYouthProfiles, residentId))
        .length;
      if (JSON.stringify(remoteYouthProfiles) !== JSON.stringify(currentYouthProfiles)) {
        appState.data.youthRegistry = remoteYouthProfiles;
        changed = true;
      }

      if (appState.role === 'admin') {
        const remoteClaims = Array.isArray(result.distributionClaims) ? result.distributionClaims : [];
        const currentClaims = appState.data.distributionClaims || [];
        const remoteClaimKeys = new Set(remoteClaims.map(claim =>
          `${String(claim.residentId || '').toLowerCase()}|${String(claim.program || '').toLowerCase()}`
        ));
        const localUnmigratedClaims = currentClaims.filter(claim =>
          !claim.id && !remoteClaimKeys.has(
            `${String(claim.residentId || '').toLowerCase()}|${String(claim.program || '').toLowerCase()}`
          )
        );
        const mergedClaims = [...remoteClaims, ...localUnmigratedClaims];
        if (JSON.stringify(mergedClaims) !== JSON.stringify(currentClaims)) changed = true;
        appState.data.distributionClaims = mergedClaims;
      }

      const announcementSync = await syncSharedAnnouncements();
      if (announcementSync.changed) changed = true;
      if (changed) await saveData();
      return {
        changed,
        newRequestCount,
        newNotificationCount,
        newYouthCount,
        newAnnouncementCount: announcementSync.newAnnouncementCount
      };
    })();

    try {
      return await sharedDataSyncInFlight;
    } finally {
      sharedDataSyncInFlight = null;
    }
  }

  async function submitSharedRequest(type, record) {
    const result = await portalApiRequest('/api/portal-records', {
      method: 'POST',
      body: JSON.stringify({ type, record })
    });
    const key = type === 'document' ? 'documents' : 'incidents';
    cloudRecordIds[key].add(result.record.id);
    return result.record;
  }

  async function updateSharedRequest(type, record) {
    const key = type === 'document' ? 'documents' : 'incidents';
    if (!cloudRecordIds[key].has(record.id)) return record;
    const result = await portalApiRequest('/api/portal-records', {
      method: 'PATCH',
      body: JSON.stringify({ type, id: record.id, record })
    });
    return result.record;
  }

  async function deleteSharedRequest(type, id) {
    const key = type === 'document' ? 'documents' : 'incidents';
    if (cloudRecordIds[key].has(id)) {
      try {
        await portalApiRequest('/api/portal-records', {
          method: 'DELETE',
          body: JSON.stringify({ type, id })
        });
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }
    deletedSharedRecordIds[key].add(id);
    cloudRecordIds[key].delete(id);
  }

  async function syncSharedAnnouncements() {
    if (sharedAnnouncementSyncInFlight) return sharedAnnouncementSyncInFlight;
    sharedAnnouncementSyncInFlight = (async () => {
      const result = await portalApiRequest('/api/announcements');
      const current = appState.data.announcements || [];
      const currentIds = new Set(current.map(announcement => announcement.id));
      const deletedIds = new Set(Array.isArray(result.deletedIds) ? result.deletedIds : []);
      const remoteAnnouncements = Array.isArray(result.announcements) ? result.announcements : [];
      const remoteIds = new Set(remoteAnnouncements.map(announcement => announcement.id));
      const localById = new Map(current
        .filter(announcement => !deletedIds.has(announcement.id))
        .map(announcement => [announcement.id, announcement]));
      remoteAnnouncements.forEach(announcement => {
        localById.set(announcement.id, {
          ...localById.get(announcement.id),
          ...announcement
        });
      });

      const mergedAnnouncements = [
        ...remoteAnnouncements.map(announcement => localById.get(announcement.id)),
        ...Array.from(localById.values()).filter(announcement => !remoteIds.has(announcement.id))
      ];
      const changed = JSON.stringify(mergedAnnouncements) !== JSON.stringify(current);
      appState.data.announcements = mergedAnnouncements;
      return {
        changed,
        newAnnouncementCount: remoteAnnouncements.filter(announcement => !currentIds.has(announcement.id)).length
      };
    })();

    try {
      return await sharedAnnouncementSyncInFlight;
    } finally {
      sharedAnnouncementSyncInFlight = null;
    }
  }

  async function saveSharedAnnouncement(announcement, isNew) {
    const result = await portalApiRequest('/api/announcements', {
      method: isNew ? 'POST' : 'PUT',
      body: JSON.stringify({ announcement })
    });
    return result.announcement;
  }

  async function deleteSharedAnnouncement(id) {
    await portalApiRequest('/api/announcements', {
      method: 'DELETE',
      body: JSON.stringify({ id })
    });
  }

  async function saveCloudRequest(type, record, previousRecord) {
    try {
      const savedRecord = await updateSharedRequest(type, record);
      Object.assign(record, savedRecord);
      return true;
    } catch (error) {
      Object.keys(record).forEach(key => delete record[key]);
      Object.assign(record, previousRecord);
      showAppAlert(error.message || 'The request update could not be saved for staff.', 'error');
      return false;
    }
  }

  async function sendRequestApprovalEmail(doc) {
    try {
      const result = await portalApiRequest('/api/send-request-approval-email', {
        method: 'POST',
        body: JSON.stringify({ requestId: doc.id })
      });
      if (result.sent) {
        return { status: result.alreadySent ? 'already-sent' : 'sent' };
      }
      return {
        status: result.pending ? 'pending' : 'failed',
        message: result.pending ? 'The email is already being processed.' : 'The email service did not confirm delivery.'
      };
    } catch (error) {
      return { status: 'failed', message: error.message || 'The email could not be sent.' };
    }
  }

  function reportApprovalEmailResult(result) {
    if (result.status === 'sent') {
      showToast('Approval email sent', 'The resident has been notified by email.');
    } else if (result.status === 'already-sent') {
      showToast('Approval email already sent', 'The resident was already notified for this request.', 'info');
    } else if (result.status === 'pending') {
      showToast('Approval email processing', result.message, 'info');
    } else {
      showAppAlert(`The request was approved, but its email notification could not be sent: ${result.message}`, 'warning');
    }
  }

  function summarizeApprovalEmails(results) {
    const sent = results.filter(result => result.status === 'sent').length;
    const alreadySent = results.filter(result => result.status === 'already-sent').length;
    const pending = results.filter(result => result.status === 'pending').length;
    const failed = results.filter(result => result.status === 'failed');
    const summary = [
      `${sent} approval email${sent === 1 ? '' : 's'} sent`,
      alreadySent ? `${alreadySent} already sent` : '',
      pending ? `${pending} still processing` : '',
      failed.length ? `${failed.length} could not be sent` : ''
    ].filter(Boolean).join('; ');
    if (failed.length) {
      showAppAlert(
        `${summary}. The request approvals were saved. First email error: ${failed[0].message}`,
        'warning'
      );
    } else {
      showToast('Approval emails updated', summary || 'No email notifications were needed.', pending ? 'info' : 'success');
    }
  }

  function startSharedDataPolling() {
    if (sharedDataPoll) clearInterval(sharedDataPoll);
    if (sharedAnnouncementPoll) clearInterval(sharedAnnouncementPoll);
    sharedDataPoll = null;
    sharedAnnouncementPoll = null;
    if (!appState.currentUser) return;

    sharedDataPoll = setInterval(async () => {
      try {
        const { changed, newRequestCount, newNotificationCount, newYouthCount, newAnnouncementCount } = await syncSharedPortalData();
        if (changed) renderAll();
        if (appState.currentUser?.role === 'admin' && newRequestCount > 0) {
          showToast('Resident request received', `${newRequestCount} new request${newRequestCount === 1 ? '' : 's'} arrived.`, 'info');
        }
        if (appState.currentUser?.role === 'admin' && newNotificationCount > 0) {
          showToast('Resident profile updated', `${newNotificationCount} resident profile update${newNotificationCount === 1 ? '' : 's'} received.`, 'info');
        }
        if (appState.currentUser?.role === 'resident' && newNotificationCount > 0) {
          showToast('Request update received', `${newNotificationCount} new request update${newNotificationCount === 1 ? '' : 's'} are available.`, 'info');
        }
        if (appState.currentUser?.role === 'admin' && newYouthCount > 0) {
          showToast('SK youth application received', `${newYouthCount} new youth application${newYouthCount === 1 ? '' : 's'} arrived.`, 'info');
        }
        if (appState.currentUser?.role === 'resident' && newAnnouncementCount > 0) {
          showToast('New barangay post', 'A new post is available in the Overview Dashboard or Public Ledger & Ordinances.', 'info');
        }
      } catch (error) {
        if (error.status === 401) {
          handleLogout();
          showAppAlert('Your session expired. Please sign in again.', 'warning');
        } else {
          console.error('Shared portal refresh failed:', error);
        }
      }
    }, 10000);

    sharedAnnouncementPoll = setInterval(async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const { changed, newAnnouncementCount } = await syncSharedAnnouncements();
        if (changed) {
          await saveData();
          renderAll();
        }
        if (appState.currentUser?.role === 'resident' && newAnnouncementCount > 0) {
          showToast('New barangay post', 'A new post is available in the Overview Dashboard or Public Ledger & Ordinances.', 'info');
        }
      } catch (error) {
        if (error.status === 401) {
          handleLogout();
          showAppAlert('Your session expired. Please sign in again.', 'warning');
        } else {
          console.error('Shared announcement refresh failed:', error);
        }
      }
    }, 5000);
  }

  function isVisibleNotification(notification) {
    const userId = appState.currentUser?.id;

    if (appState.role === "admin") {
      const isCertificateRequest = notification.targetTab === "requests" &&
        notification.title === "New Document Request";
      const isBlotterRequest = ["blotter", "incidents"].includes(notification.targetTab) &&
        notification.title === "New Blotter Request";
      const isResidentProfileUpdate = isSharedAdminNotification(notification) &&
        notification.title === "Resident Profile Updated" &&
        notification.targetTab === "residents";
      return isCertificateRequest || isBlotterRequest || isResidentProfileUpdate;
    }

    if (appState.role !== "resident") return false;
    const isAnnouncement = ["announcements", "public-ledger"].includes(notification.targetTab) &&
      (notification.recipientId === "all" || notification.recipientId === userId);
    const isRequestUpdate = isSharedResidentNotification(notification) &&
      notification.recipientId === userId &&
      ["request-documents", "blotter-reports"].includes(notification.targetTab);
    const isIncidentSubmissionConfirmation = !isSharedResidentNotification(notification) &&
      notification.recipientId === userId &&
      notification.targetTab === "blotter-reports" &&
      ["Successfully Reported an Incident", "Successfully Requested a Blotter"].includes(notification.title);
    const isCertificateSubmissionConfirmation = !isSharedResidentNotification(notification) &&
      notification.recipientId === userId &&
      notification.targetTab === "request-documents" &&
      notification.title === "Certificate Request Submitted";
    if (isRequestUpdate && notification.targetTab === "request-documents" &&
        appState.data.notificationPreferences?.[userId]?.documents === false) {
      return false;
    }
    return isAnnouncement || isRequestUpdate || isIncidentSubmissionConfirmation || isCertificateSubmissionConfirmation;
  }

  function isSharedResidentNotification(notification) {
    return typeof notification?.id === 'string' && notification.id.startsWith('RNTF-');
  }

  function isSharedAdminNotification(notification) {
    return typeof notification?.id === 'string' && notification.id.startsWith('ANTF-');
  }

  function isSharedPortalNotification(notification) {
    return isSharedResidentNotification(notification) || isSharedAdminNotification(notification);
  }

  function getNotificationTargetTab(notification) {
    switch (notification.targetTab) {
      case 'requests':
      case 'documents':
        return appState.role === 'admin' ? 'documents' : 'request-documents';
      case 'blotter':
      case 'incidents':
        return 'blotter-reports';
      case 'announcements':
        return 'overview';
      default:
        return notification.targetTab;
    }
  }

  function persistSharedNotificationAction(method, body) {
    if (!['resident', 'admin'].includes(appState.role)) return;
    portalApiRequest('/api/residents?resource=notifications', {
      method,
      body: JSON.stringify(body)
    }).catch(error => {
      showAppAlert(`This notification change could not be saved to your account: ${error.message}`, 'warning');
    });
  }

  // Remove authentication activity left by earlier versions of the app.
  const sessionNotificationTitles = new Set(["Welcome Back!", "Logged Out"]);
  const storedNotifications = appState.data.notifications || [];
  const cleanedNotifications = storedNotifications.filter(
    notification => !sessionNotificationTitles.has(notification.title)
  );
  if (cleanedNotifications.length !== storedNotifications.length) {
    appState.data.notifications = cleanedNotifications;
    saveData();
  }

  // --------------------------------------------------------------------------
  // 3. UI Render & Update Handlers
  // --------------------------------------------------------------------------
  function initApp() {
    requestPersistentStorage();
    setupPasswordVisibilityToggles();
    setupResidentDuplicateModal();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch((error) => {
        console.warn('Offline support could not be enabled:', error);
      });
    }

    // High performance instant mount: bind and render synchronously
    try {
      setupEventListeners();
    } catch (error) {
      console.error('Initial listener setup:', error);
      bindAuthenticationFallback();
    }
    setupRegistrationEmailVerification();
    setupResidentIdNumberAutofill();

    if (appState.currentUser) {
      appState.role = appState.currentUser.role === "admin" ? "admin" : "resident";
      syncRoleUI();
      renderAll();
      hideAuthLandingScreen();
    } else {
      renderAll();
      showAuthLandingScreen("front");
    }
    if (window.lucide) lucide.createIcons();

    // Background restore from IndexedDB without blocking the UI
    databaseRestorePromise = restoreDatabaseSnapshot().then(async () => {
      if (shouldResetLocalUserData) {
        try {
          await resetLegacyUserData();
        } catch (error) {
          console.error("Legacy resident data could not be cleared:", error);
          showToast(
            "Local data reset failed",
            "Previously cached resident information could not be cleared from this browser.",
            "error"
          );
          throw error;
        }
      }
      try {
        const session = await portalApiRequest('/api/session');
        const user = session.user;
        if (!user?.id || !['admin', 'resident'].includes(user.role)) {
          throw new Error('The saved session returned an invalid account.');
        }
        appState.currentUser = user;
        appState.role = user.role;
        localStorage.setItem('bms_remember_me', 'true');
        saveUserState(true);
        await syncSharedPortalData();
        syncRoleUI();
        renderAll();
        hideAuthLandingScreen();
        restoreLastActiveTab();
        startSharedDataPolling();
      } catch (error) {
        console.warn('Saved portal session could not be restored:', error);
        if (error.status === 401) {
          appState.currentUser = null;
          appState.role = 'resident';
          localStorage.removeItem('bms_current_user');
          localStorage.removeItem('bms_last_logged_in');
          localStorage.setItem('bms_remember_me', 'false');
          if (appState.activeTab !== 'overview') appState.activeTab = 'overview';
          showAuthLandingScreen('front');
        } else if (appState.currentUser) {
          syncRoleUI();
          renderAll();
          hideAuthLandingScreen();
          restoreLastActiveTab();
          showToast('Session check unavailable', 'Your saved page is still open, but the server could not refresh your account data.', 'warning');
        } else {
          showAuthLandingScreen('front');
        }
      }
      handleCertificateVerification();
      syncRoleUI();
      renderAll();
      if (window.lucide) lucide.createIcons();
    }).catch(error => {
      console.warn('Database background restore notice:', error);
    });
  }

  function bindAuthenticationFallback() {
    const bind = (element, eventName, handler) => {
      if (!element || element.dataset.authFallbackBound) return;
      element.dataset.authFallbackBound = 'true';
      element.addEventListener(eventName, handler);
    };

    bind(document.getElementById('btnFrontRegister'), 'click', () => switchLandingPage('register'));
    bind(document.getElementById('btnFrontLogin'), 'click', () => switchLandingPage('login'));
    bind(document.getElementById('fullResidentRegisterForm'), 'submit', async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const nameFields = readNameParts('fullRegRes');
      await runResidentRegistrationSubmission({
        ...nameFields,
        username: form.querySelector('#fullRegResUsername')?.value || '',
        purok: form.querySelector('#fullRegResPurok')?.value || '',
        dob: form.querySelector('#fullRegResDob')?.value || '',
        gender: form.querySelector('#fullRegResGender')?.value || '',
        civil: form.querySelector('#fullRegResCivil')?.value || '',
        contact: form.querySelector('#fullRegResContact')?.value || '',
        email: form.querySelector('#fullRegResEmail')?.value || '',
        occupation: form.querySelector('#fullRegResOccupation')?.value || '',
        voter: form.querySelector('#fullRegResVoter')?.value || '',
        sectors: Array.from(form.querySelectorAll('input[name="fullRegSector"]:checked')).map(input => input.value),
        password: form.querySelector('#fullRegResPass')?.value || '',
        confirmPassword: form.querySelector('#fullRegResPassConfirm')?.value || ''
      }, form);
    });
    bind(document.getElementById('fullResidentLoginForm'), 'submit', event => {
      event.preventDefault();
      handleResidentLogin(document.getElementById('fullResLoginId')?.value || '', document.getElementById('fullResLoginPass')?.value || '', Boolean(document.getElementById('fullResRememberMe')?.checked));
    });
    bind(document.getElementById('staffConsoleLoginForm'), 'submit', event => {
      event.preventDefault();
      handleStaffLogin(document.getElementById('scStaffEmail')?.value || '', document.getElementById('scStaffPosition')?.value || '', document.getElementById('scStaffPass')?.value || '', 'staffConsoleModal');
    });
  }

  async function handleCertificateVerification() {
    const params = new URLSearchParams(window.location.search);
    const controlNo = params.get('verify');
    const signature = params.get('sig');
    if (!controlNo || !signature) return;
    const doc = (appState.data.documents || []).find(item => item.controlNo === controlNo);
    const valid = doc && (
      signature === await createCertificateSignature(doc)
      || signature === await createCertificateSignature(doc, doc.applicantName)
    );
    const applicantName = resolveCertificateApplicantFields(doc).fullName || 'the requested resident';
    showAppAlert(valid ? `Certificate verified: ${doc.docType} for ${applicantName}.` : 'Certificate verification failed.', valid ? "success" : "error");
  }

  function renderAll() {
    renderKPIs();
    renderAuditLogs();
    renderResidentsTable();
    renderResidentsGrid();
    renderPendingAccounts();
    renderRegistrantReport();
    renderDocumentsTable();
    renderIncidentsGrid();
    renderBlotterReports();
    renderOverviewBulletins();
    renderBudgetProposals();
    renderBudgetMonitoring();
    renderYouthMonitoring();
    renderYouthRegistry();
    renderBusinessApplications();
    renderPublicLedger();
    renderNotifications();
    renderProfile();
    updateBadges();
    syncRoleUI();
    updateAssignedResidentIdUI();
    renderReliefDistribution();
  }

  function restoreLastActiveTab() {
    const savedTab = localStorage.getItem("bms_active_tab") || appState.activeTab || "overview";
    if (savedTab === "profile" && appState.role !== "resident") {
      document.querySelector('.nav-link[data-tab="overview"]')?.click();
      return;
    }
    if (savedTab === "profile" && appState.currentUser) {
      document.querySelectorAll(".nav-link").forEach(item => item.classList.remove("active"));
      document.querySelectorAll(".tab-pane").forEach(item => item.classList.remove("active"));
      document.getElementById("tab-profile")?.classList.add("active");
      appState.activeTab = "profile";
      return;
    }

    const link = Array.from(document.querySelectorAll(".nav-link"))
      .find(item => item.dataset.tab === savedTab
        && item.style.display !== "none"
        && window.getComputedStyle(item).display !== "none");
    const pane = document.getElementById(`tab-${savedTab}`);
    if (link && pane) {
      link.click();
      return;
    }

    document.querySelector('.nav-link[data-tab="overview"]')?.click();
  }

  function renderBudgetProposals() {
    const container = document.getElementById('budgetProposalList');
    if (!container) return;
    const residentId = appState.currentUser?.id;
    container.innerHTML = (appState.data.budgetProposals || []).map(proposal => {
      const hasVoted = residentId && (proposal.votedBy || []).includes(residentId);
      return `<article class="card budget-proposal-card">
        <div class="budget-proposal-meta"><span class="badge badge-primary">${escapeHTML(proposal.sector)}</span><span class="badge badge-secondary">${escapeHTML(proposal.budget)}</span></div>
        <h2>${escapeHTML(proposal.title)}</h2><p>${escapeHTML(proposal.summary)}</p>
        <button type="button" class="btn btn-secondary budget-details-btn" data-proposal-id="${escapeHTML(proposal.id)}"><i data-lucide="file-text"></i> View full details</button>
        <div class="budget-vote-row"><strong>${proposal.votes || 0} resident vote${proposal.votes === 1 ? '' : 's'}</strong><button type="button" class="btn ${hasVoted ? 'btn-secondary' : 'btn-primary'} budget-vote-btn" data-proposal-id="${escapeHTML(proposal.id)}" ${hasVoted ? 'disabled' : ''}><i data-lucide="thumbs-up"></i> ${hasVoted ? 'Vote recorded' : 'Support project'}</button></div>
        <form class="budget-feedback-form" data-proposal-id="${escapeHTML(proposal.id)}"><input class="form-input" name="feedback" placeholder="Optional feedback for planners"><button class="btn btn-secondary" type="submit"><i data-lucide="message-square"></i> Send feedback</button></form>
      </article>`;
    }).join('');
    if (window.lucide) lucide.createIcons();
  }

  function renderBudgetMonitoring() {
    const container = document.getElementById('budgetMonitoringBody');
    if (!container) return;

    const proposals = (appState.data.budgetProposals || [])
      .map(proposal => ({
        ...proposal,
        votes: Number(proposal.votes) || 0,
        feedbackCount: Array.isArray(proposal.feedback) ? proposal.feedback.length : 0,
        voterCount: Array.isArray(proposal.votedBy) ? proposal.votedBy.length : 0
      }))
      .sort((a, b) => b.votes - a.votes);

    const totalVotes = proposals.reduce((sum, proposal) => sum + proposal.votes, 0);
    const leadingProject = proposals[0] || null;
    const totalFeedback = proposals.reduce((sum, proposal) => sum + proposal.feedbackCount, 0);
    const highestVoteCount = leadingProject ? leadingProject.votes : 0;

    container.innerHTML = `
      <div class="budget-monitoring-overview">
        <div class="budget-monitoring-stat">
          <small>Total votes cast</small>
          <strong>${totalVotes}</strong>
          <span>Across all budget proposals</span>
        </div>
        <div class="budget-monitoring-stat">
          <small>Leading proposal</small>
          <strong>${leadingProject ? escapeHTML(leadingProject.title) : 'No votes yet'}</strong>
          <span>${leadingProject ? `${leadingProject.votes} votes` : 'Awaiting community votes'}</span>
        </div>
        <div class="budget-monitoring-stat">
          <small>Planning feedback</small>
          <strong>${totalFeedback}</strong>
          <span>Resident comments recorded</span>
        </div>
      </div>
      <div class="budget-monitoring-list">
        ${proposals.length === 0 ? '<div class="empty-state">No community budget proposals are available for monitoring yet.</div>' : proposals.map((proposal, index) => {
          const progress = highestVoteCount > 0 ? Math.max(10, Math.round((proposal.votes / highestVoteCount) * 100)) : 0;
          return `
            <article class="budget-monitoring-card">
              <div class="budget-monitoring-header">
                <div>
                  <span class="budget-monitoring-rank">#${index + 1}</span>
                  <h3>${escapeHTML(proposal.title)}</h3>
                </div>
                <span class="badge ${index === 0 ? 'badge-success' : 'badge-primary'}">${proposal.votes} vote${proposal.votes === 1 ? '' : 's'}</span>
              </div>
              <p>${escapeHTML(proposal.summary)}</p>
              <div class="budget-monitoring-meta">
                <span class="badge badge-secondary">${escapeHTML(proposal.sector)}</span>
                <span class="badge badge-secondary">${escapeHTML(proposal.budget)}</span>
                <span class="badge badge-secondary">${proposal.voterCount} resident${proposal.voterCount === 1 ? '' : 's'}</span>
                <span class="badge badge-secondary">${proposal.feedbackCount} feedback</span>
              </div>
              <div class="budget-monitoring-progress" aria-label="Vote progress for ${escapeHTML(proposal.title)}">
                <div class="budget-monitoring-progress-bar" style="width: ${progress}%"></div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;

    if (window.lucide) lucide.createIcons();
  }

  function openBudgetProposalDetails(proposalId) {
    if (appState.role !== "resident") return;
    const proposal = (appState.data.budgetProposals || []).find(item => item.id === proposalId);
    if (!proposal) return;

    const body = document.getElementById("budgetProposalDetailsBody");
    if (!body) return;

    const feedback = Array.isArray(proposal.feedback) ? proposal.feedback : [];
    const voteCount = Number(proposal.votes) || 0;
    body.innerHTML = `
      <div class="budget-detail-meta">
        <span class="badge badge-primary">${escapeHTML(proposal.sector || "Uncategorized")}</span>
        <span class="badge badge-secondary">${escapeHTML(proposal.budget || "Budget not specified")}</span>
        <span class="badge badge-success">${voteCount} resident vote${voteCount === 1 ? "" : "s"}</span>
      </div>
      <h2 class="budget-detail-title">${escapeHTML(proposal.title || "Untitled project")}</h2>
      <p class="budget-detail-summary">${escapeHTML(proposal.summary || "No project summary provided.")}</p>
      <dl class="budget-detail-facts">
        <div><dt>Proposal ID</dt><dd>${escapeHTML(proposal.id || "N/A")}</dd></div>
        <div><dt>Priority sector</dt><dd>${escapeHTML(proposal.sector || "Not specified")}</dd></div>
        <div><dt>Proposed budget</dt><dd>${escapeHTML(proposal.budget || "Not specified")}</dd></div>
        <div><dt>Resident votes</dt><dd>${voteCount}</dd></div>
        <div><dt>Feedback submissions</dt><dd>${feedback.length}</dd></div>
      </dl>
      <section class="budget-detail-feedback" aria-labelledby="budgetDetailFeedbackTitle">
        <h3 id="budgetDetailFeedbackTitle">Resident Feedback</h3>
        ${feedback.length
          ? `<ul>${feedback.map(item => {
            const text = typeof item === "string" ? item : item?.text;
            const date = typeof item === "object" && item ? item.date : "";
            return `<li><p>${escapeHTML(text || "Feedback text unavailable.")}</p>${date ? `<time>${escapeHTML(date)}</time>` : ""}</li>`;
          }).join("")}</ul>`
          : `<p class="budget-detail-empty">No resident feedback has been submitted for this proposal.</p>`}
      </section>
    `;
    openModal("budgetProposalDetailsModal");
  }

  function renderYouthRegistry() {
    const profile = appState.data.youthRegistry?.[appState.currentUser?.id];
    if (!profile) return;
    const education = document.getElementById('youthEducationInput');
    const employment = document.getElementById('youthEmploymentInput');
    const skills = document.getElementById('youthSkillsInput');
    const consent = document.getElementById('youthOpportunityConsent');
    if (education) education.value = profile.education || '';
    if (employment) employment.value = profile.employment || '';
    if (skills) skills.value = profile.skills || '';
    if (consent) consent.checked = Boolean(profile.consent);
    const status = document.getElementById('youthRegistryStatus');
    if (status) {
      status.textContent = profile.updatedAt
        ? `Application submitted ${new Date(profile.updatedAt).toLocaleDateString()}. You can update and resubmit it anytime.`
        : '';
    }
  }

  function renderYouthMonitoring() {
    const container = document.getElementById('youthMonitoringBody');
    if (!container) return;

    const entries = Object.entries(appState.data.youthRegistry || {});
    if (entries.length === 0) {
      container.innerHTML = '<div class="empty-state">No youth and skills registry records have been submitted yet.</div>';
      return;
    }

    const profiles = entries.map(([residentId, profile]) => {
      const resident = (appState.data.residents || []).find(item => item.id === residentId) || {};
      const age = resident.age ?? (resident.dob ? calculateAge(resident.dob) : 'N/A');
      return {
        residentId,
        profile,
        resident,
        age,
        education: profile.education || 'Not specified',
        employment: profile.employment || 'Not specified',
        skills: profile.skills || 'No skills recorded',
        consent: Boolean(profile.consent),
        updatedAt: profile.updatedAt || 'N/A'
      };
    }).sort((a, b) => (new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)));

    const statCounts = {
      total: profiles.length,
      employed: profiles.filter(item => item.employment && item.employment.toLowerCase().includes('employed')).length,
      student: profiles.filter(item => item.employment && item.employment.toLowerCase().includes('student')).length,
      consent: profiles.filter(item => item.consent).length
    };

    container.innerHTML = `
      <div class="youth-monitoring-overview">
        <div class="youth-monitoring-stat">
          <small>Total youth profiles</small>
          <strong>${statCounts.total}</strong>
          <span>Registered in the SK roster</span>
        </div>
        <div class="youth-monitoring-stat">
          <small>Currently employed</small>
          <strong>${statCounts.employed}</strong>
          <span>Working or self-employed</span>
        </div>
        <div class="youth-monitoring-stat">
          <small>Students</small>
          <strong>${statCounts.student}</strong>
          <span>Currently studying</span>
        </div>
        <div class="youth-monitoring-stat">
          <small>Opted in</small>
          <strong>${statCounts.consent}</strong>
          <span>For SK contact outreach</span>
        </div>
      </div>
      <div class="youth-monitoring-list">
        ${profiles.map(item => `
          <article class="youth-monitoring-card">
            <div class="youth-monitoring-header">
              <div>
                <span class="youth-monitoring-label">Submitted application</span>
                <h3>${escapeHTML(item.resident?.fullName || 'Unknown resident')}</h3>
              </div>
              <span class="badge ${item.consent ? 'badge-success' : 'badge-secondary'}">${item.consent ? 'Contact allowed' : 'No contact'}</span>
            </div>
            <div class="youth-monitoring-meta">
              <span class="badge badge-primary">${escapeHTML(item.resident?.id || item.residentId)}</span>
              <span class="badge badge-secondary">Age ${escapeHTML(String(item.age))}</span>
              <span class="badge badge-secondary">${escapeHTML(item.education)}</span>
            </div>
            <div class="youth-monitoring-detail-grid">
              <div><strong>Employment</strong><span>${escapeHTML(item.employment)}</span></div>
              <div><strong>Skills</strong><span>${escapeHTML(item.skills)}</span></div>
              <div><strong>Purok</strong><span>${escapeHTML(item.resident?.purok || 'N/A')}</span></div>
              <div><strong>Contact</strong><span>${escapeHTML(item.resident?.contact || 'N/A')}</span></div>
              <div><strong>Submitted</strong><span>${escapeHTML(item.updatedAt === 'N/A' ? 'N/A' : new Date(item.updatedAt).toLocaleDateString())}</span></div>
            </div>
          </article>
        `).join('')}
      </div>
    `;

    if (window.lucide) lucide.createIcons();
  }

  function renderBusinessApplications() {
    const container = document.getElementById('businessApplicationList');
    if (!container) return;
    const applications = (appState.data.documents || []).filter(doc => doc.businessApplication && (appState.role === 'admin' || doc.requesterId === appState.currentUser?.id));
    if (!applications.length) {
      container.innerHTML = '<p class="form-help-text">No business endorsement applications submitted yet.</p>';
      return;
    }
    container.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; flex-wrap: wrap; gap: 8px;">
        <h3 style="margin: 0;">${appState.role === 'admin' ? 'All Business Endorsement Applications' : 'My Applications'}</h3>
        ${appState.role === 'admin' ? `
          <button type="button" class="btn btn-secondary btn-sm" id="approveAllBusinessBtn">
            <i data-lucide="check-check"></i> Approve All Businesses
          </button>
        ` : ''}
      </div>` + applications.map(application => {
      const business = application.businessApplication;
      const isApproved = application.status === "Approved" || business.endorsementStatus === "Endorsed to City Hall";
      return `
        <div class="business-application-item" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem; padding: 0.85rem; background: var(--bg-card); border-radius: var(--radius-md); border: 1px solid var(--border-color); flex-wrap: wrap; gap: 0.5rem;">
          <div>
            <strong style="font-size: 0.95rem;">${escapeHTML(business.businessName)}</strong>
            <div style="font-size: 0.78rem; color: var(--text-muted);">${escapeHTML(business.businessType || 'Micro-Enterprise')} · ${escapeHTML(business.address || application.purok)}</div>
            <div style="font-size: 0.75rem; margin-top: 0.25rem;">Applicant: <strong>${escapeHTML(application.applicantName || 'Resident')}</strong> · Submitted: ${escapeHTML(application.dateRequested)}</div>
            <div style="margin-top: 0.25rem;"><span class="badge ${isApproved ? 'badge-success' : 'badge-warning'}">${isApproved ? 'Endorsed to City Hall' : 'For Barangay Review'}</span></div>
          </div>
          <div>
            ${appState.role === 'admin' && !isApproved ? `
              <button type="button" class="btn btn-primary btn-sm btn-approve-business" data-id="${application.id}">
                <i data-lucide="check-check"></i> Approve &amp; Endorse
              </button>
            ` : isApproved ? `<span class="badge badge-success" style="padding: 6px 12px;"><i data-lucide="check-circle-2"></i> Officially Endorsed</span>` : ''}
          </div>
        </div>
      `;
    }).join('');

    if (window.lucide) lucide.createIcons();

    container.querySelectorAll(".btn-approve-business").forEach(btn => {
      btn.addEventListener("click", () => approveBusinessApplication(btn.dataset.id));
    });
    document.getElementById("approveAllBusinessBtn")?.addEventListener("click", approveAllBusinessApplications);
  }

  async function approveBusinessApplication(docId) {
    const doc = (appState.data.documents || []).find(d => d.id === docId);
    if (!doc || !doc.businessApplication) return;
    const previousDoc = JSON.parse(JSON.stringify(doc));
    doc.status = "Approved";
    doc.businessApplication.endorsementStatus = "Endorsed to City Hall";
    if (!await saveCloudRequest('document', doc, previousDoc)) return;
    const emailResult = await sendRequestApprovalEmail(doc);
    appState.data.auditLogs.unshift({
      action: `Approved & endorsed business permit for "${doc.businessApplication.businessName}" (${doc.applicantName})`,
      time: "Just now"
    });
    saveData();
    renderAll();
    reportApprovalEmailResult(emailResult);
  }

  async function approveAllBusinessApplications() {
    let count = 0;
    const emailResults = [];
    for (const doc of (appState.data.documents || [])) {
      if (doc.businessApplication && (doc.status !== "Approved" || doc.businessApplication.endorsementStatus !== "Endorsed to City Hall")) {
        const previousDoc = JSON.parse(JSON.stringify(doc));
        doc.status = "Approved";
        doc.businessApplication.endorsementStatus = "Endorsed to City Hall";
        if (!await saveCloudRequest('document', doc, previousDoc)) continue;
        emailResults.push(await sendRequestApprovalEmail(doc));
        count++;
      }
    }
    if (count > 0) {
      appState.data.auditLogs.unshift({
        action: `Batch approved and endorsed ${count} business applications`,
        time: "Just now"
      });
      saveData();
      renderAll();
      showAppAlert(`Approved and endorsed all ${count} business permit applications!`, "success");
      summarizeApprovalEmails(emailResults);
    } else {
      showAppAlert("No pending business applications to approve.", "info");
    }
  }

  function renderPublicLedger() {
    const container = document.getElementById('publicLedgerList');
    if (!container) return;
    const announcementRecords = (appState.data.announcements || [])
      .filter(announcement => announcement.destination === 'public-ledger')
      .map(announcement => ({
        type: announcement.category || 'Community Announcement',
        reference: announcement.id,
        title: announcement.title,
        date: announcement.date,
        summary: announcement.content
      }));
    const records = [...(appState.data.ledgerRecords || []), ...announcementRecords];
    container.innerHTML = records.map(record => `<article class="public-ledger-item"><div><span class="badge badge-primary">${escapeHTML(record.type)}</span><span class="ledger-reference">${escapeHTML(record.reference)}</span></div><h2>${escapeHTML(record.title)}</h2><time>${escapeHTML(record.date)}</time><p>${escapeHTML(record.summary)}</p></article>`).join('');
  }

  function getDocumentHoldReason(doc) {
    const applicant = String(doc.applicantName || '').trim().toLowerCase();
    const activeCase = (appState.data.incidents || []).find(incident => {
      const respondent = String(incident.respondent || '').trim().toLowerCase();
      return respondent && respondent === applicant && !['Resolved', 'Dismissed'].includes(incident.status);
    });
    return activeCase ? `Hold Recommended: Applicant has an active Lupon dispute (${activeCase.caseNo}).` : '';
  }

  function renderBlotterReports() {
    const tbody = document.getElementById("blotterReportsTableBody");
    if (!tbody) return;
    if (appState.currentUser?.role !== "admin") {
      tbody.innerHTML = "";
      return;
    }

    const reports = (appState.data.incidents || []).filter(report =>
      report && report.caseNo && !report.docType && !report.requestType
    );

    if (reports.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" style="text-align:center; padding: 1.5rem; color: var(--text-muted);">
            No blotter or incident reports submitted yet.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = reports.map(report => `
      <tr>
        <td><strong>${escapeHTML(report.caseNo || 'N/A')}</strong></td>
        <td>${escapeHTML(report.confidential && appState.currentUser?.role !== 'admin' ? '[PROTECTED IDENTITY]' : report.complainant || 'Unknown')}</td>
        <td>${escapeHTML(report.category || 'Unspecified')}</td>
        <td>${escapeHTML(report.respondent || 'N/A')}</td>
        <td>${escapeHTML(report.purok || 'N/A')}</td>
        <td>${escapeHTML(report.dateFiled || 'N/A')}</td>
          <td><span class="badge ${report.status === 'Pending Review' ? 'badge-warning' : 'badge-primary'}">${escapeHTML(report.status || 'Pending Review')}</span></td>
          <td>${appState.currentUser?.role === 'admin' && appState.role === 'admin' ? `
            <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
              <button type="button" class="btn btn-secondary incident-edit-btn" data-incident-id="${escapeHTML(report.id)}" title="Edit this report"><i data-lucide="pencil"></i> Edit${appState.role === 'admin' ? ' Status' : ''}</button>
              ${appState.role === 'admin' && report.status !== 'Resolved' ? `
                <button type="button" class="btn btn-success incident-resolve-btn" data-incident-id="${escapeHTML(report.id)}" title="Mark as Resolved" style="padding: 4px 8px; font-size: 0.72rem; background: var(--color-emerald-600); color: #fff;">
                  <i data-lucide="check"></i> Resolve
                </button>
              ` : ''}
              ${appState.role === 'resident' ? '<button type="button" class="btn btn-danger incident-delete-btn" data-incident-id="' + escapeHTML(report.id) + '" title="Delete this report"><i data-lucide="trash-2"></i> Delete</button>' : ''}
            </div>` : '<span style="color:var(--text-muted);">-</span>'}</td>
      </tr>
    `).join("");
      tbody.querySelectorAll(".incident-resolve-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const inc = (appState.data.incidents || []).find(i => i.id === btn.dataset.incidentId);
          if (inc) {
            const previousIncident = JSON.parse(JSON.stringify(inc));
            inc.status = "Resolved";
            if (!await saveCloudRequest('incident', inc, previousIncident)) return;
            appState.data.auditLogs.unshift({
              action: `Marked blotter report ${inc.caseNo} as Resolved`,
              time: "Just now"
            });
            await saveData();
            renderAll();
          }
        });
      });
      if (window.lucide) lucide.createIcons();
  }

  // Notification Panel Render Handler
  function renderNotifications() {
    const notifs = (appState.data.notifications || []).filter(isVisibleNotification);
    const notifListEl = document.getElementById("notifList");
    const notifBadgeEl = document.getElementById("notifBadge");
    const notifHeaderCountEl = document.getElementById("notifHeaderCount");

    const unreadCount = notifs.filter(n => !n.read).length;

    // Update Bell Badge
    if (notifBadgeEl) {
      notifBadgeEl.textContent = unreadCount;
      notifBadgeEl.style.display = unreadCount > 0 ? "flex" : "none";
    }

    // Update Header Count Badge
    if (notifHeaderCountEl) {
      notifHeaderCountEl.textContent = `${unreadCount} New`;
    }

    if (!notifListEl) return;

    // Filter notifications
    let filtered = notifs;
    if (activeNotifFilter === 'unread') {
      filtered = notifs.filter(n => !n.read);
    } else if (activeNotifFilter === 'urgent') {
      filtered = notifs.filter(n => n.type === 'urgent');
    }

    if (filtered.length === 0) {
      notifListEl.innerHTML = `
        <div class="notif-empty">
          <i data-lucide="bell-off"></i>
          <p>${activeNotifFilter === 'all' ? 'No notifications right now' : 'No ' + activeNotifFilter + ' notifications'}</p>
        </div>
      `;
      if (window.lucide) lucide.createIcons();
      return;
    }

    notifListEl.innerHTML = filtered.map(item => {
      let iconName = item.icon;
      if (!iconName) {
        if (item.type === 'urgent') iconName = 'alert-triangle';
        else if (item.type === 'success') iconName = 'check-circle-2';
        else if (item.type === 'warning') iconName = 'alert-circle';
        else iconName = 'info';
      }

      return `
        <div class="notif-item ${item.read ? '' : 'unread'}" data-notif-id="${item.id}" data-target-tab="${item.targetTab || ''}">
          <div class="notif-icon ${item.type || 'info'}">
            <i data-lucide="${iconName}"></i>
          </div>
          <div class="notif-content">
            <p class="notif-title">${escapeHTML(item.title)}</p>
            <p class="notif-desc">${escapeHTML(item.message)}</p>
            <p class="notif-time">${escapeHTML(item.time)}</p>
          </div>
          <div class="notif-item-actions">
            <button class="notif-action-btn toggle-read" data-id="${item.id}" title="${item.read ? 'Mark unread' : 'Mark read'}">
              <i data-lucide="${item.read ? 'mail-unread' : 'check'}"></i>
            </button>
            <button class="notif-action-btn delete" data-id="${item.id}" title="Delete notification">
              <i data-lucide="x"></i>
            </button>
          </div>
        </div>
      `;
    }).join('');

    if (window.lucide) lucide.createIcons();
  }

  // Add Notification Helper
  function addNotification(title, message, type = "info", targetTab = "overview", icon = null, recipientId = null) {
    const recipientPreferences = recipientId && appState.data.notificationPreferences?.[recipientId];
    if (targetTab === "requests" && recipientPreferences && recipientPreferences.documents === false) return;
    if (!appState.data.notifications) appState.data.notifications = [];
    const newNotif = {
      id: "NTF-2026-" + String(Date.now()).slice(-5),
      title,
      message,
      type,
      icon,
      time: "Just now",
      read: false,
      targetTab,
      recipientId: recipientId || (targetTab === "announcements" ? "all" : appState.currentUser?.id || null)
    };
    appState.data.notifications.unshift(newNotif);
    saveData();
    renderNotifications();
  }

  function showToast(title, message, type = "success") {
    const container = document.getElementById("toastContainer");
    if (!container) throw new Error("Toast notification container was not found.");

    const toast = document.createElement("div");
    toast.className = `app-toast app-toast-${type}`;
    const isUrgent = type === "error" || type === "warning";
    toast.setAttribute("role", isUrgent ? "alert" : "status");
    toast.setAttribute("aria-live", isUrgent ? "assertive" : "polite");

    const icon = document.createElement("i");
    const iconName = {
      success: "circle-check",
      error: "circle-x",
      warning: "triangle-alert",
      info: "info"
    }[type];
    if (!iconName) throw new Error(`Unsupported toast notification type: ${type}`);
    icon.setAttribute("data-lucide", iconName);
    icon.className = "app-toast-icon";

    const content = document.createElement("div");
    content.className = "app-toast-content";

    const heading = document.createElement("strong");
    heading.textContent = title;
    const description = document.createElement("span");
    description.textContent = message;
    content.append(heading, description);

    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "app-toast-close";
    closeButton.setAttribute("aria-label", "Dismiss notification");
    closeButton.innerHTML = '<i data-lucide="x"></i>';

    toast.append(icon, content, closeButton);
    container.append(toast);
    if (window.lucide) lucide.createIcons();

    const dismiss = () => {
      if (toast.classList.contains("is-leaving")) return;
      toast.classList.add("is-leaving");
      window.setTimeout(() => toast.remove(), 180);
    };
    const timeoutId = window.setTimeout(dismiss, isUrgent ? 8000 : 5000);
    closeButton.addEventListener("click", () => {
      window.clearTimeout(timeoutId);
      dismiss();
    });
  }

  function showAppAlert(message, type = "info") {
    const title = {
      success: "Success",
      error: "Unable to complete",
      warning: "Please note",
      info: "Notice"
    }[type];
    if (!title) throw new Error(`Unsupported alert notification type: ${type}`);
    showToast(title, String(message), type);
  }

  let activeConfirmationResolve = null;
  let confirmationReturnFocus = null;

  function finishAppConfirmation(confirmed) {
    if (!activeConfirmationResolve) return;
    const resolve = activeConfirmationResolve;
    const returnFocus = confirmationReturnFocus;
    activeConfirmationResolve = null;
    confirmationReturnFocus = null;
    closeModal("appConfirmModal");
    resolve(confirmed);
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }

  function confirmAppAction({
    title,
    message,
    confirmLabel = "Continue",
    tone = "danger",
    icon = "triangle-alert"
  }) {
    const modal = document.getElementById("appConfirmModal");
    const titleElement = document.getElementById("appConfirmTitle");
    const messageElement = document.getElementById("appConfirmMessage");
    const iconElement = document.getElementById("appConfirmIcon");
    const confirmButton = document.getElementById("appConfirmSubmit");
    const cancelButton = document.getElementById("appConfirmCancel");
    const closeButton = document.getElementById("appConfirmClose");
    if (!modal || !titleElement || !messageElement || !iconElement || !confirmButton || !cancelButton || !closeButton) {
      throw new Error("The confirmation dialog is unavailable.");
    }

    if (activeConfirmationResolve) finishAppConfirmation(false);
    const dialog = modal.querySelector(".app-confirm-dialog");
    dialog.classList.toggle("is-warning", tone === "warning");
    titleElement.textContent = title;
    messageElement.textContent = message;
    confirmButton.textContent = confirmLabel;
    iconElement.replaceChildren();
    const iconNode = document.createElement("i");
    iconNode.setAttribute("data-lucide", icon);
    iconElement.appendChild(iconNode);

    return new Promise(resolve => {
      activeConfirmationResolve = resolve;
      confirmationReturnFocus = document.activeElement;
      const dismiss = () => finishAppConfirmation(false);
      confirmButton.onclick = () => finishAppConfirmation(true);
      cancelButton.onclick = dismiss;
      closeButton.onclick = dismiss;
      modal.onclick = event => {
        if (event.target === modal) dismiss();
      };
      modal.onkeydown = event => {
        if (event.key === "Escape") {
          event.preventDefault();
          dismiss();
          return;
        }
        if (event.key === "Tab") {
          const focusableButtons = [closeButton, cancelButton, confirmButton];
          const firstButton = focusableButtons[0];
          const lastButton = focusableButtons[focusableButtons.length - 1];
          if (event.shiftKey && document.activeElement === firstButton) {
            event.preventDefault();
            lastButton.focus();
          } else if (!event.shiftKey && document.activeElement === lastButton) {
            event.preventDefault();
            firstButton.focus();
          }
        }
      };
      openModal("appConfirmModal");
      if (window.lucide) lucide.createIcons();
      cancelButton.focus();
    });
  }

  function renderAvatar(element, user) {
    if (!element) return;
    element.replaceChildren();
    if (user?.profilePicture) {
      const image = document.createElement("img");
      image.src = user.profilePicture;
      image.alt = `${user.fullName || "User"} profile picture`;
      element.appendChild(image);
      return;
    }
    element.textContent = user?.initials || getInitials(user?.fullName || "User");
  }

  // Role Toggle Sync & User Account UI Update
  function getConsoleScrollContainer() {
    const mainContent = document.querySelector('.main-content');
    return mainContent && mainContent.clientHeight > 0
      ? mainContent
      : document.scrollingElement;
  }

  function updateConsoleScrollButton() {
    const btn = document.getElementById('adminConsoleScrollBtn');
    if (!btn) return;

    const staffConsoleOpen = document.getElementById('staffConsoleModal') && !document.getElementById('staffConsoleModal').classList.contains('hidden');
    const isAdmin = appState.role === 'admin';
    const showButton = isAdmin || staffConsoleOpen;
    btn.classList.toggle('hidden', !showButton);
    if (!showButton) return;

    const scrollContainer = getConsoleScrollContainer();
    if (!scrollContainer) return;
    const isNearBottom = scrollContainer.scrollTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 24;
    btn.innerHTML = isNearBottom ? '<i data-lucide="chevrons-up"></i>' : '<i data-lucide="chevrons-down"></i>';
    btn.title = isNearBottom ? 'Scroll to top' : 'Scroll to bottom';
    btn.setAttribute('aria-label', isNearBottom ? 'Scroll to top' : 'Scroll to bottom');
    if (window.lucide) lucide.createIcons();
  }

  function updateStaffConsoleScrollButton() {
    const btn = document.getElementById('staffConsoleScrollBtn');
    const body = document.querySelector('#staffConsoleModal .sc-simple-body');
    if (!btn || !body) return;

    const isOpen = !document.getElementById('staffConsoleModal').classList.contains('hidden');
    const canScroll = body.scrollHeight > body.clientHeight + 1;
    btn.classList.toggle('hidden', !isOpen || !canScroll);
    if (!isOpen || !canScroll) return;

    const isNearBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 24;
    btn.innerHTML = isNearBottom ? '<i data-lucide="chevrons-up"></i>' : '<i data-lucide="chevrons-down"></i>';
    btn.title = isNearBottom ? 'Scroll to top' : 'Scroll to bottom';
    btn.setAttribute('aria-label', isNearBottom ? 'Scroll to top' : 'Scroll to bottom');
    if (window.lucide) lucide.createIcons();
  }

  function updateResidentClearanceScrollButton() {
    const btn = document.getElementById('residentClearanceScrollBtn');
    const tab = document.getElementById('tab-request-documents');
    const mainContent = document.querySelector('.main-content');
    if (!btn || !tab || !mainContent) return;

    const isActive = tab.classList.contains('active');
    const scrollContainer = mainContent.scrollHeight > mainContent.clientHeight + 1
      ? mainContent
      : document.scrollingElement;
    const canScroll = scrollContainer && scrollContainer.scrollHeight > scrollContainer.clientHeight + 1;
    btn.classList.toggle('hidden', !isActive || !canScroll);
    if (!isActive || !canScroll) return;

    const isNearBottom = scrollContainer.scrollTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 24;
    btn.innerHTML = isNearBottom ? '<i data-lucide="chevrons-up"></i>' : '<i data-lucide="chevrons-down"></i>';
    btn.title = isNearBottom ? 'Scroll to top' : 'Scroll to bottom';
    btn.setAttribute('aria-label', isNearBottom ? 'Scroll to top' : 'Scroll to bottom');
    if (window.lucide) lucide.createIcons();
  }

  function updateBudgetMonitoringScrollButton() {
    const btn = document.getElementById('budgetMonitoringScrollBtn');
    const tab = document.getElementById('tab-budget-monitoring');
    if (!btn || !tab) return;

    const isActive = tab.classList.contains('active');
    const scrollContainer = tab;
    const canScroll = scrollContainer && scrollContainer.scrollHeight > scrollContainer.clientHeight + 1;
    btn.classList.toggle('hidden', !isActive || !canScroll);
    if (!isActive || !canScroll) return;

    const isNearBottom = scrollContainer.scrollTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 24;
    btn.innerHTML = isNearBottom ? '<i data-lucide="chevrons-up"></i>' : '<i data-lucide="chevrons-down"></i>';
    btn.title = isNearBottom ? 'Scroll to top' : 'Scroll to bottom';
    btn.setAttribute('aria-label', isNearBottom ? 'Scroll to top' : 'Scroll to bottom');
    if (window.lucide) lucide.createIcons();
  }

  function syncRoleUI() {
    const hasStaffAccess = appState.currentUser?.role === "admin";
    if (!hasStaffAccess) appState.role = "resident";

    const isRes = appState.role === "resident";

    const dashboardBrandLogo = document.getElementById("mainHeaderBrandLogo");
    dashboardBrandLogo?.classList.toggle("resident-logo-disabled", isRes);
    dashboardBrandLogo?.setAttribute("aria-disabled", String(isRes));
    dashboardBrandLogo?.setAttribute("tabindex", isRes ? "-1" : "0");

    const user = appState.currentUser || {
      id: "UNREGISTERED",
      fullName: "Guest / Unregistered Resident",
      position: "Please Register Account",
      role: "resident",
      initials: "GR"
    };

    const initials = user.initials || getInitials(user.fullName);
    
    // Top Navbar User Profile Pill
    const avatarEl = document.getElementById("userAvatar");
    const nameEl = document.getElementById("userName");
    const roleBadgeEl = document.getElementById("userRoleBadge");

    renderAvatar(avatarEl, user);
    if (nameEl) nameEl.textContent = user.fullName;
    if (roleBadgeEl) roleBadgeEl.textContent = user.position || (isRes ? "Resident • Purok 3" : "Punong Barangay (Admin)");

    // User Account Dropdown Meta
    const dropdownAvatar = document.getElementById("dropdownAvatar");
    const dropdownName = document.getElementById("dropdownName");
    const dropdownRoleBadge = document.getElementById("dropdownRoleBadge");
    const dropdownIdSub = document.getElementById("dropdownIdSub");

    renderAvatar(dropdownAvatar, user);
    if (dropdownName) dropdownName.textContent = user.fullName;
    if (dropdownRoleBadge) dropdownRoleBadge.textContent = user.position || (isRes ? "Resident" : "Barangay Official");
    if (dropdownIdSub) dropdownIdSub.textContent = `ID: ${user.id || 'N/A'}`;
    const profileAction = document.getElementById("userMenuProfileBtn");
    const profileDivider = document.getElementById("userMenuProfileDivider");
    if (profileAction) profileAction.style.display = isRes ? "" : "none";
    if (profileDivider) profileDivider.style.display = isRes ? "" : "none";

    const residentNavLink = document.querySelector('.nav-link[data-tab="residents"]');
    const residentTab = document.getElementById("tab-residents");
    document.querySelectorAll(".resident-only-nav").forEach(link => {
      link.style.display = isRes ? "flex" : "none";
    });
    const documentNavLink = document.querySelector('.nav-link[data-tab="documents"]');
    const documentTab = document.getElementById("tab-documents");
    const residentClearanceRequestNav = document.getElementById("residentClearanceRequestNav");
    const incidentNavLink = document.getElementById("requestIncidentNav");
    const incidentRecordsPanel = document.querySelector(".incident-records-panel");
    const incidentPageTitle = document.getElementById("incidentPageTitle");
    const incidentPageSubtitle = document.getElementById("incidentPageSubtitle");
    const incidentNavLabel = document.getElementById("requestIncidentNavLabel");
    const pinIncidentMapButton = document.getElementById("pinIncidentMapBtn");
    const incidentRequestPanel = document.getElementById("incidentRequestModal");
    if (hasStaffAccess && incidentRequestPanel?.classList.contains("incident-inline-form")) {
      incidentRequestPanel.classList.add("hidden", "modal-overlay");
      incidentRequestPanel.classList.remove("incident-inline-form");
      document.body.appendChild(incidentRequestPanel);
    }
    if (incidentRecordsPanel) incidentRecordsPanel.style.display = hasStaffAccess ? "" : "none";
    if (incidentPageTitle) incidentPageTitle.textContent = hasStaffAccess ? "Blotter and Incidents Report" : "Report an Incident or Blotter";
    if (incidentPageSubtitle) {
      incidentPageSubtitle.textContent = hasStaffAccess
        ? "Resident-submitted blotter and incident reports received by the barangay."
        : "Use this official tab to submit a blotter or incident report. Case records are available only to staff and administrators.";
    }
    if (incidentNavLabel) incidentNavLabel.textContent = hasStaffAccess
      ? "Blotter and Incidents Report"
      : "Report an Incident / Blotter";
    const incidentBadge = document.getElementById("activeIncidentBadge");
    if (incidentBadge) incidentBadge.style.display = hasStaffAccess ? "" : "none";
    document.querySelectorAll(".staff-admin-dashboard-content").forEach(content => {
      content.style.display = isRes ? "none" : "";
    });
    document.querySelectorAll(".resident-feature-pane").forEach(pane => {
      pane.style.display = isRes ? "" : "none";
    });
    if (residentNavLink) residentNavLink.style.display = isRes ? "none" : "flex";
    if (residentTab) residentTab.style.display = isRes ? "none" : "";
    if (documentNavLink) documentNavLink.style.display = isRes ? "none" : "flex";
    if (documentTab) documentTab.style.display = isRes ? "none" : "";
    if (residentClearanceRequestNav) residentClearanceRequestNav.style.display = isRes ? "flex" : "none";
    if (incidentNavLink) incidentNavLink.style.display = "flex";
    if (pinIncidentMapButton) pinIncidentMapButton.style.display = isRes ? "" : "none";
    if (isRes && residentTab?.classList.contains("active")) {
      document.querySelector('.nav-link[data-tab="overview"]')?.click();
    }
    if (isRes && documentTab?.classList.contains("active")) {
      document.querySelector('.nav-link[data-tab="overview"]')?.click();
    }
    if (!isRes && document.querySelector(".resident-feature-pane.active")) {
      document.querySelector('.nav-link[data-tab="overview"]')?.click();
    }
    if (isRes && incidentLayerGroup && mercedesMap?.hasLayer(incidentLayerGroup)) {
      mercedesMap.removeLayer(incidentLayerGroup);
    }
    if (isRes && riskDensityLayerGroup && mercedesMap?.hasLayer(riskDensityLayerGroup)) {
      mercedesMap.removeLayer(riskDensityLayerGroup);
    }
    if (isRes && evacuationLayerGroup && mercedesMap?.hasLayer(evacuationLayerGroup)) {
      mercedesMap.removeLayer(evacuationLayerGroup);
    }

    updateConsoleScrollButton();
  }

  // KPI Counter Render
  function renderKPIs() {
    const resList = appState.data.residents || [];
    const docsList = appState.data.documents || [];
    const incList = appState.data.incidents || [];
    const totalPop = resList.length;
    const totalHH = resList.length;

    const elPop = document.getElementById("kpiPopulation");
    const elHH = document.getElementById("kpiHouseholds");
    const elPending = document.getElementById("kpiPendingDocs");
    const elIssued = document.getElementById("kpiIssuedDocs");

    if (elPop) elPop.textContent = totalPop.toLocaleString();
    if (elHH) elHH.textContent = totalHH.toLocaleString();
    
    const pendingDocs = docsList.filter(d => d.status === "Pending").length;
    const issuedDocs = docsList.filter(d => d.status === "Issued" || d.status === "Approved").length;
    if (elPending) elPending.textContent = pendingDocs;
    if (elIssued) elIssued.textContent = issuedDocs;

    // Sector Count Render
    const seniors = resList.filter(r => r.tags && r.tags.includes("Senior Citizen")).length;
    const pwds = resList.filter(r => r.tags && r.tags.includes("PWD")).length;
    const youth = resList.filter(r => r.tags && r.tags.includes("Youth / SK")).length;
    const solo = resList.filter(r => r.tags && r.tags.includes("Solo Parent")).length;
    const voters = resList.filter(r => r.voterStatus === "Registered Voter").length;

    const calcPct = (count) => totalPop > 0 ? ` (${((count / totalPop) * 100).toFixed(1)}%)` : ' (0%)';

    const elSen = document.getElementById("sectorSeniorsCount");
    const elPwd = document.getElementById("sectorPwdCount");
    const elYouth = document.getElementById("sectorYouthCount");
    const elSolo = document.getElementById("sectorSoloParentCount");
    const elVoters = document.getElementById("sectorVotersCount");

    if (elSen) elSen.textContent = `${seniors}${calcPct(seniors)}`;
    if (elPwd) elPwd.textContent = `${pwds}${calcPct(pwds)}`;
    if (elYouth) elYouth.textContent = `${youth}${calcPct(youth)}`;
    if (elSolo) elSolo.textContent = `${solo}${calcPct(solo)}`;
    if (elVoters) elVoters.textContent = `${voters}${calcPct(voters)}`;
  }

  // Audit Log Render
  function renderAuditLogs() {
    const container = document.getElementById("dashboardAuditList");
    if (!container) return;
    const logs = appState.data.auditLogs
      .filter(log => !/blotter|incident/i.test(log.action))
      .slice(0, 5);
    container.innerHTML = logs.map(l => `
      <div class="audit-item">
        <span class="audit-action">${escapeHTML(l.action)}</span>
        <span class="audit-time">${escapeHTML(l.time)}</span>
      </div>
    `).join("");
  }

  // --------------------------------------------------------------------------
  // 4. Resident Management Module
  // --------------------------------------------------------------------------
  function renderResidentsTable() {
    const tbody = document.getElementById("residentTableBody");
    if (!tbody) return;

    const residents = appState.data.residents || [];
    const summary = document.getElementById("residentDirectorySummary");
    if (summary) summary.textContent = `${residents.length} resident record${residents.length === 1 ? '' : 's'}`;

    const searchTerm = (document.getElementById("residentSearchInput")?.value || "").toLowerCase();
    const purokFilter = document.getElementById("purokFilterSelect")?.value || "ALL";
    const sectorFilter = document.getElementById("sectorFilterSelect")?.value || "ALL";

    const filtered = residents.filter(r => {
      const fullName = r.fullName || '';
      const residentId = r.id || '';
      const householdNo = r.householdNo || '';
      const tags = Array.isArray(r.tags) ? r.tags : [];
      const matchSearch = fullName.toLowerCase().includes(searchTerm) ||
                          residentId.toLowerCase().includes(searchTerm) ||
                          householdNo.toLowerCase().includes(searchTerm);
      const matchPurok = purokFilter === "ALL" || r.purok === purokFilter;
      const matchSector = sectorFilter === "ALL" || tags.includes(sectorFilter);
      return matchSearch && matchPurok && matchSector;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 2rem; color: var(--text-muted);">No matching resident records found.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(r => `
      <tr>
        <td>
          <div style="font-weight: 700;">${escapeHTML(r.fullName || 'Unnamed resident')}</div>
          <div style="font-size: 0.75rem; color: var(--text-muted);">${escapeHTML(r.id || 'No ID')}</div>
        </td>
        <td>
          <div>${escapeHTML(r.contact || 'No phone')}</div>
          <div style="font-size: 0.75rem; color: var(--text-muted);">${escapeHTML(r.email || 'No email')}</div>
        </td>
        <td>
          <span class="badge badge-secondary">${escapeHTML(r.purok || 'No Purok')}</span>
          <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 4px;">Household ${escapeHTML(r.householdNo || 'N/A')}</div>
        </td>
        <td>${escapeHTML(r.dob || 'N/A')}<br><span style="font-size: 0.75rem; color: var(--text-muted);">${escapeHTML(String(r.age ?? 'N/A'))} yrs / ${escapeHTML(r.gender || 'N/A')} / ${escapeHTML(r.civilStatus || 'N/A')}</span></td>
        <td>
          <div>${escapeHTML(r.occupation || 'N/A')}</div>
          <div style="margin-top: 4px;">${(Array.isArray(r.tags) ? r.tags : []).map(t => `<span class="badge badge-primary" style="margin: 2px 2px 0 0;">${escapeHTML(t)}</span>`).join("") || '<span style="color: var(--text-muted);">No sector tag</span>'}</div>
        </td>
        <td>
          <span class="badge ${r.voterStatus === 'Registered Voter' ? 'badge-success' : 'badge-secondary'}">
            ${escapeHTML(r.voterStatus || 'N/A')}
          </span>
        </td>
        <td>
          <span class="badge ${
            (r.identityReviewStatus || 'approved') === 'approved'
              ? 'badge-success'
              : (r.identityReviewStatus || 'approved') === 'pending'
                ? 'badge-warning'
                : 'badge-danger'
          }">
            ${escapeHTML((r.identityReviewStatus || 'approved').replace(/^./, letter => letter.toUpperCase()))}
          </span>
        </td>
        <td>${escapeHTML(r.dateRegistered || 'N/A')}</td>
        <td>
          <div class="resident-row-actions">
            ${appState.role === "admin" ? `
              <button class="btn btn-primary btn-sm btn-edit-res" data-id="${escapeHTML(r.id || '')}" type="button" aria-label="Edit ${escapeHTML(r.fullName || 'resident')}">
                Edit
              </button>
            ` : ''}
            <button class="btn btn-secondary btn-sm btn-view-res" data-id="${escapeHTML(r.id || '')}" type="button">
              ${(r.identityReviewStatus || 'approved') === 'pending' ? 'Review Identity' : 'View Profile'}
            </button>
          </div>
        </td>
      </tr>
    `).join("");

    tbody.querySelectorAll(".btn-view-res").forEach(btn => {
      btn.addEventListener("click", () => showResidentProfile(btn.dataset.id));
    });
    tbody.querySelectorAll(".btn-edit-res").forEach(btn => {
      btn.addEventListener("click", () => openAdminResidentProfileEditor(btn.dataset.id));
    });
  }

  function renderResidentsGrid() {
    const grid = document.getElementById("residentGridView");
    if (!grid) return;
    if (!appState.data.residents || appState.data.residents.length === 0) {
      grid.innerHTML = `<div style="grid-column: 1/-1; text-align: center; padding: 2.5rem; color: var(--text-muted);">No registered residents found.</div>`;
      return;
    }
    grid.innerHTML = appState.data.residents.map(r => `
      <div class="res-card">
        <div>
          <div class="res-card-header">
            <div class="res-avatar">${getInitials(r.fullName)}</div>
            <div>
              <div class="res-name">${escapeHTML(r.fullName)}</div>
              <div class="res-sub">${escapeHTML(r.purok)} • ${r.householdNo}</div>
            </div>
          </div>
          <div class="res-tags">
            ${r.tags.map(t => `<span class="badge badge-primary">${t}</span>`).join("")}
          </div>
        </div>
        <div class="res-card-actions">
          ${appState.role === "admin" ? `
            <button class="btn btn-primary btn-sm btn-edit-res" data-id="${escapeHTML(r.id || '')}" type="button">
              Edit Information
            </button>
          ` : ''}
          <button class="btn btn-secondary btn-sm btn-view-res" data-id="${escapeHTML(r.id || '')}" type="button">
            View Detailed Profile
          </button>
        </div>
      </div>
    `).join("");

    grid.querySelectorAll(".btn-view-res").forEach(btn => {
      btn.addEventListener("click", () => showResidentProfile(btn.dataset.id));
    });
    grid.querySelectorAll(".btn-edit-res").forEach(btn => {
      btn.addEventListener("click", () => openAdminResidentProfileEditor(btn.dataset.id));
    });
  }

  function renderPendingAccounts() {
    const tbody = document.getElementById("pendingAccountsTableBody");
    if (!tbody) return;

    const pendingResidents = (appState.data.residents || [])
      .filter(resident => resident.identityReviewStatus === 'pending');
    const summary = document.getElementById("pendingAccountsSummary");
    if (summary) {
      summary.textContent = `${pendingResidents.length} pending account${pendingResidents.length === 1 ? '' : 's'}`;
    }

    if (pendingResidents.length === 0) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 2rem; color: var(--text-muted);">No resident accounts are waiting for review.</td></tr>`;
      return;
    }

    tbody.innerHTML = pendingResidents.map(resident => `
      <tr>
        <td>${escapeHTML(resident.fullName || 'Unnamed applicant')}</td>
        <td>${escapeHTML(resident.id || 'N/A')}</td>
        <td>${escapeHTML(resident.email || 'N/A')}</td>
        <td>${escapeHTML(resident.purok || 'N/A')}</td>
        <td>${escapeHTML(resident.dateRegistered || 'N/A')}</td>
        <td>
          <button type="button" class="btn btn-primary btn-review-pending-account" data-id="${escapeHTML(resident.id || '')}" style="padding: 4px 10px; font-size: 0.78rem;">
            Review
          </button>
        </td>
      </tr>
    `).join("");

    tbody.querySelectorAll(".btn-review-pending-account").forEach(button => {
      button.addEventListener("click", () => showResidentProfile(button.dataset.id));
    });
  }

  function renderRegistrantReport() {
    const charts = document.getElementById("registrantReportCharts");
    const totalBadge = document.getElementById("registrantReportTotal");
    if (!charts || !totalBadge) return;

    const residents = appState.data.residents || [];
    totalBadge.textContent = `${residents.length} registrant${residents.length === 1 ? "" : "s"}`;

    const ageGroups = [
      { label: "Under 18", matches: age => age < 18 },
      { label: "18–29", matches: age => age >= 18 && age <= 29 },
      { label: "30–44", matches: age => age >= 30 && age <= 44 },
      { label: "45–59", matches: age => age >= 45 && age <= 59 },
      { label: "60+", matches: age => age >= 60 },
      { label: "Unknown", matches: () => false }
    ];
    const ageBuckets = ageGroups.map(group => ({
      label: group.label,
      count: group.label === "Unknown"
        ? residents.filter(resident => getResidentAge(resident.dob) === null).length
        : residents.filter(resident => {
          const age = getResidentAge(resident.dob);
          return age !== null && group.matches(age);
        }).length
    }));

    const purokBuckets = Array.from({ length: 8 }, (_, index) => {
      const label = `Purok ${index + 1}`;
      return { label, count: residents.filter(resident => resident.purok === label).length };
    });
    purokBuckets.push({
      label: "Unknown",
      count: residents.filter(resident => !/^Purok [1-8]$/.test(resident.purok || "")).length
    });

    const genderLabels = ["Female", "Male", "Other", "Unknown"];
    const genderBuckets = genderLabels.map(label => ({
      label,
      count: residents.filter(resident => {
        const gender = (resident.gender || "").trim().toLowerCase();
        if (!gender) return label === "Unknown";
        if (gender === "female") return label === "Female";
        if (gender === "male") return label === "Male";
        return label === "Other";
      }).length
    }));

    const renderChart = (title, buckets) => {
      const maxCount = Math.max(1, ...buckets.map(bucket => bucket.count));
      return `
        <section class="registrant-chart" aria-label="${escapeHTML(title)} distribution">
          <h3>${escapeHTML(title)}</h3>
          <ul>
            ${buckets.map(bucket => {
              const percentage = residents.length ? Math.round(bucket.count / residents.length * 100) : 0;
              const barWidth = bucket.count ? Math.max(3, bucket.count / maxCount * 100) : 0;
              return `
                <li class="registrant-chart-row">
                  <span class="registrant-chart-label">${escapeHTML(bucket.label)}</span>
                  <span class="registrant-chart-track" aria-hidden="true">
                    <span class="registrant-chart-bar" style="width:${barWidth}%"></span>
                  </span>
                  <span class="registrant-chart-value">${bucket.count} <small>${percentage}%</small></span>
                </li>
              `;
            }).join("")}
          </ul>
        </section>
      `;
    };

    charts.innerHTML = [
      renderChart("Age Group", ageBuckets),
      renderChart("Purok", purokBuckets),
      renderChart("Gender", genderBuckets)
    ].join("");
  }

  function getResidentAge(dobString) {
    const dob = parseDateOnly(dobString);
    if (!dob) return null;
    if (Number.isNaN(dob.getTime()) || dob > new Date()) return null;

    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const birthdayHasNotOccurred =
      today.getMonth() < dob.getMonth() ||
      (today.getMonth() === dob.getMonth() && today.getDate() < dob.getDate());
    if (birthdayHasNotOccurred) age -= 1;
    return age;
  }

  function parseDateOnly(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
    if (!match) return null;

    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const date = new Date(year, month, day);
    if (date.getFullYear() !== year || date.getMonth() !== month || date.getDate() !== day) return null;
    return date;
  }

  function formatDateOnly(value) {
    const date = parseDateOnly(value);
    return date
      ? date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })
      : "N/A";
  }

  async function showResidentProfile(resId) {
    const resident = appState.data.residents.find(r => r.id === resId);
    if (!resident) return;
    const age = getResidentAge(resident.dob);
    const ageLabel = age === null ? "Age unavailable" : `${age} ${age === 1 ? "year" : "years"} old`;

    const modalBody = document.getElementById("viewResidentBody");
    const deleteButton = document.getElementById("deleteResidentBtn");
    if (deleteButton) {
      deleteButton.dataset.id = resident.id;
      deleteButton.classList.toggle("hidden", appState.role !== "admin");
    }
    modalBody.innerHTML = `
      <div style="display: flex; gap: 1.25rem; align-items: center; margin-bottom: 1.5rem; padding-bottom: 1rem; border-bottom: 1px solid var(--border-color);">
        <div class="avatar-circle" style="width: 60px; height: 60px; font-size: 1.5rem;">
          ${resident.fullName.split(' ').map(n=>n[0]).join('')}
        </div>
        <div>
          <h2 style="font-size: 1.3rem; font-weight: 800;">${escapeHTML(resident.fullName)}</h2>
          <div style="color: var(--text-muted); font-size: 0.85rem;">Resident ID: ${resident.id} • Registered ${resident.dateRegistered}</div>
        </div>
      </div>

      <div class="form-grid">
        <div><strong>Purok Location:</strong> ${resident.purok}</div>
        <div><strong>Household #:</strong> ${resident.householdNo}</div>
        <div><strong>Date of Birth:</strong> ${escapeHTML(formatDateOnly(resident.dob))} (${ageLabel})</div>
        <div><strong>Gender / Civil Status:</strong> ${resident.gender} / ${resident.civilStatus}</div>
        <div><strong>Contact Phone:</strong> ${resident.contact || 'N/A'}</div>
        <div><strong>Email Address:</strong> ${resident.email || 'N/A'}</div>
        <div><strong>Occupation:</strong> ${resident.occupation || 'N/A'}</div>
        <div><strong>Voter Status:</strong> ${resident.voterStatus}</div>
        <div class="full-width">
          <strong>Sector Tags:</strong><br>
          <div style="display: flex; gap: 0.5rem; margin-top: 4px;">
            ${resident.tags.map(t => `<span class="badge badge-primary">${t}</span>`).join("")}
          </div>
        </div>
      </div>
      ${appState.role === "admin" ? `
        <section id="residentIdentityReviewPanel" style="margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid var(--border-color);">
          <h3 style="margin-bottom: 0.5rem;">Identity review</h3>
          <p data-identity-review-status role="status" aria-live="polite">
            Status: ${escapeHTML((resident.identityReviewStatus || 'approved').replace(/^./, letter => letter.toUpperCase()))}
          </p>
          <p data-identity-email-status role="status" aria-live="polite"></p>
          <div data-identity-email-actions style="display:flex; gap:0.75rem; flex-wrap:wrap; margin-top:0.75rem;"></div>
        </section>
      ` : ''}

    `;

    document.getElementById("viewResidentModal").classList.remove("hidden");
    if (window.lucide) lucide.createIcons();
    if (appState.role !== "admin") return;

    const reviewPanel = document.getElementById("residentIdentityReviewPanel");
    const reviewStatus = reviewPanel?.querySelector('[data-identity-review-status]');
    const emailStatus = reviewPanel?.querySelector('[data-identity-email-status]');
    const emailActions = reviewPanel?.querySelector('[data-identity-email-actions]');
    if (!reviewPanel || !reviewStatus || !emailStatus || !emailActions) return;

    try {
      const review = await portalApiRequest(
        `/api/residents?resource=identity-review&residentId=${encodeURIComponent(resident.id)}`
      );
      const previousStatus = resident.identityReviewStatus;
      resident.identityReviewStatus = review.status;
      const protectedResident = protectedResidentRecords.find(item => item.id === resident.id);
      if (protectedResident) protectedResident.identityReviewStatus = review.status;
      const emailStatusLabel = status => ({
        sent: 'Sent',
        sending: 'Sending',
        failed: 'Failed',
        'not-sent': 'Not sent'
      })[status] || 'Not sent';
      emailStatus.textContent = `Registration email: ${emailStatusLabel(review.registrationEmailStatus)}. Approval email: ${emailStatusLabel(review.approvalEmailStatus)}.`;

      const addRetryButton = (action, label) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-secondary btn-sm';
        button.dataset.identityReviewAction = action;
        button.textContent = label;
        emailActions.append(button);
      };

      const bindReviewActions = () => {
        reviewPanel.querySelectorAll('[data-identity-review-action]').forEach(button => {
          button.addEventListener('click', async () => {
            if (appState.role !== 'admin') return;
            const action = button.dataset.identityReviewAction;
            const isApproval = action === 'approve';
            const isRejection = action === 'reject';
            if (isApproval || isRejection) {
              const confirmed = await confirmAppAction({
                title: isApproval ? "Approve resident registration?" : "Reject resident registration?",
                message: isApproval
                  ? `Approve ${resident.fullName}? This gives the applicant access to the resident portal and deletes the submitted review images.`
                  : `Reject ${resident.fullName}? The applicant will not be able to sign in, and the submitted review images will be deleted.`,
                confirmLabel: isApproval ? "Approve registration" : "Reject registration",
                icon: isApproval ? "user-check" : "user-round-x"
              });
              if (!confirmed) return;
            }

            button.disabled = true;
            try {
              const result = await portalApiRequest('/api/residents?resource=identity-review', {
                method: 'POST',
                body: JSON.stringify({ residentId: resident.id, action })
              });
              if (isApproval || isRejection) {
                resident.identityReviewStatus = result.status;
                resident.identityReviewedAt = result.reviewedAt;
                if (protectedResident) {
                  protectedResident.identityReviewStatus = result.status;
                  protectedResident.identityReviewedAt = result.reviewedAt;
                }
                await saveData();
                renderResidentsTable();
                renderPendingAccounts();
                updateBadges();
              }

              await showResidentProfile(resident.id);
              if (isApproval) {
                const notification = result.emailNotification || {};
                showToast(
                  notification.sent ? 'Registration approved' : 'Registration approved; email not sent',
                  notification.sent
                    ? `${resident.fullName}'s approval email was sent.`
                    : notification.pending
                      ? 'The approval email is being processed.'
                      : notification.error || 'Retry the approval email from this profile.',
                  notification.sent ? 'success' : notification.pending ? 'info' : 'warning'
                );
              } else if (isRejection) {
                showToast(
                  'Registration rejected',
                  `${resident.fullName}'s review images were deleted.`,
                  'success'
                );
              } else {
                const notification = result.emailNotification || {};
                showToast(
                  notification.sent ? 'Email sent' : notification.pending ? 'Email processing' : 'Email not sent',
                  notification.sent
                    ? 'The notification was delivered.'
                    : notification.pending
                      ? 'The notification is already being processed.'
                      : notification.error || 'Please try again later.',
                  notification.sent ? 'success' : notification.pending ? 'info' : 'warning'
                );
              }
            } catch (error) {
              button.disabled = false;
              showAppAlert(error.message || 'The identity review could not be completed.', 'error');
            }
          });
        });
      };

      if (review.status !== 'pending') {
        reviewStatus.textContent = `Status: ${review.status.replace(/^./, letter => letter.toUpperCase())}`;
        if (previousStatus !== review.status) {
          renderResidentsTable();
          renderPendingAccounts();
          updateBadges();
        }
        emailActions.replaceChildren();
        if (review.status !== 'rejected' && review.registrationEmailStatus !== 'sent') {
          addRetryButton('retry-registration-email', 'Retry registration email');
        }
        if (review.status === 'approved' && review.approvalEmailStatus !== 'sent') {
          addRetryButton('retry-approval-email', 'Retry approval email');
        }
        bindReviewActions();
        return;
      }

      reviewStatus.textContent = 'Status: Pending';
      emailActions.replaceChildren();
      if (review.registrationEmailStatus !== 'sent') {
        addRetryButton('retry-registration-email', 'Retry registration email');
      }

      const photos = Array.isArray(review.evidence?.photos) ? review.evidence.photos : [];
      const evidenceImages = [
        ...photos.map((src, index) => ({ src, label: index === 0 ? 'ID front' : 'ID back' })),
        { src: review.evidence?.selfie, label: 'Selfie holding ID' }
      ].filter(image => typeof image.src === 'string' && image.src.startsWith('data:image/jpeg;base64,'));
      if (!evidenceImages.length) {
        throw new Error('Review evidence is unavailable. Contact the system administrator.');
      }

      reviewPanel.insertAdjacentHTML('beforeend', `
        <p>Review the ID and selfie together. The system does not compare faces or determine whether the ID is authentic.</p>
        <div class="form-grid">
          ${evidenceImages.map(image => `
            <figure style="margin: 0;">
              <img src="${escapeHTML(image.src)}" alt="${escapeHTML(image.label)}" style="display:block; width:100%; max-height: 420px; object-fit: contain; background: var(--surface-color); border: 1px solid var(--border-color); border-radius: 8px;">
              <figcaption style="margin-top: 0.4rem;">${escapeHTML(image.label)}</figcaption>
            </figure>
          `).join('')}
        </div>
        <div style="display:flex; gap:0.75rem; flex-wrap:wrap; margin-top:1rem;">
          <button type="button" class="btn btn-primary" data-identity-review-action="approve">Approve registration</button>
          <button type="button" class="btn btn-danger" data-identity-review-action="reject">Reject registration</button>
        </div>
      `);
      bindReviewActions();
    } catch (error) {
      reviewStatus.textContent = error.message || 'Could not load identity review evidence.';
      showAppAlert(error.message || 'Could not load identity review evidence.', 'error');
    }
  }

  function renderProfile() {
    const profileBody = document.getElementById("profileBody");
    if (!profileBody) return;

    if (appState.role !== "resident") {
      profileBody.replaceChildren();
      return;
    }

    const user = appState.currentUser;
    if (!user) {
      profileBody.innerHTML = `
        <div class="profile-empty-state">
          <i data-lucide="user-round-x"></i>
          <h3>No active profile</h3>
          <p>Sign in or register as a resident to view your profile.</p>
        </div>
      `;
      if (window.lucide) lucide.createIcons();
      return;
    }

    const resident = appState.data.residents.find(item => item.id === user.id);
    const profile = resident || user;
    const profileName = normalizeNamePart(profile.fullName || [
      profile.firstName,
      profile.middleName,
      profile.lastName
    ].filter(Boolean).join(" ")) || normalizeNamePart(user.fullName) || "Resident";
    const fields = [
      ["Resident ID", profile.id],
      ["Full Name", profileName],
      ["Position", profile.position || "Resident"],
      ["Purok Location", profile.purok || user.purok],
      ["Date of Birth", formatDateOnly(profile.dob)],
      ["Gender", profile.gender],
      ["Civil Status", profile.civilStatus],
      ["Contact Phone", profile.contact],
      ["Email Address", resident ? profile.email : profile.email || user.email],
      ["Occupation", profile.occupation],
      ["Voter Status", profile.voterStatus]
    ];
    const requests = [
      ...(appState.data.documents || [])
        .filter(item => item.requesterId === user.id)
        .map(item => ({
          type: "Certificate Request",
          id: item.id,
          title: item.docType,
          details: `Purpose: ${item.purpose}`,
          date: item.dateRequested,
          status: item.status,
          feeStatus: item.feeStatus
        })),
      ...(appState.data.incidents || [])
        .filter(item => item.complainantId === user.id)
        .map(item => ({
          type: "Blotter / Incident Request",
          title: item.category,
          details: `Respondent: ${item.respondent} | ${item.description}`,
          date: item.dateFiled,
          status: item.status
        }))
    ];
    const formatRequestStatus = status => {
      if (["Approved", "Confirmed", "Resolved"].includes(status)) return "Accepted";
      if (["Pending Review", "Pending Payment"].includes(status)) return "Pending";
      return status;
    };

    const notificationPreferences = appState.data.notificationPreferences?.[profile.id] || {
      weather: true,
      power: true,
      documents: true
    };

    profileBody.innerHTML = `
      <div class="profile-summary">
        <div class="avatar-circle avatar-lg" id="profileAvatar">${escapeHTML(user.initials || getInitials(profileName))}</div>
        <div>
          <h2>${escapeHTML(profileName)}</h2>
          <p>${escapeHTML(profile.position || "Registered Resident")}</p>
        </div>
      </div>
      <div class="resident-id-card">
        <div class="resident-id-card-main">
          <div class="resident-id-card-label"><i data-lucide="badge-check"></i> DIGITAL RESIDENT ID</div>
          <h3>${escapeHTML(profileName)}</h3>
          <p>${escapeHTML(profile.purok || user.purok || "Barangay Mercedes")} | ${escapeHTML(profile.id || "N/A")}</p>
          <span class="badge badge-success">${Array.isArray(profile.tags) && (profile.tags.includes("Household Head") || profile.tags.includes("Head of Family")) ? "Household Head" : "Resident"}</span>
        </div>
        <div class="resident-qr" id="residentQrCode" aria-label="Digital resident QR code"></div>
        <button type="button" class="btn btn-light id-download-btn" id="downloadResidentQrBtn" title="Download your QR ID">
          <i data-lucide="download"></i> Download QR ID
        </button>
      </div>
      <div class="profile-details-grid">
        ${fields.map(([label, value]) => `
          <div class="profile-detail">
            <span>${escapeHTML(label)}</span>
            <strong>${escapeHTML(value ? String(value) : "Not provided")}</strong>
          </div>
        `).join("")}
      </div>
      <div class="profile-section-card profile-request-history">
        <div class="profile-request-header">
          <h3><i data-lucide="file-clock"></i> My Requests</h3>
          <span class="badge badge-secondary">${requests.length} Request${requests.length === 1 ? "" : "s"}</span>
        </div>
        ${requests.length === 0 ? `
          <p class="profile-request-empty">No requests submitted yet.</p>
        ` : requests.map(request => {
          if (request.type === "Certificate Request") return renderClearanceTracker(request);
          const status = formatRequestStatus(request.status);
          const statusClass = status === "Accepted" ? "badge-success" : status.includes("Rejected") || status === "Dismissed" ? "badge-danger" : "badge-warning";
          return `
            <div class="profile-request-item">
              <div>
                <span class="profile-request-type">${escapeHTML(request.type)}</span>
                <strong>${escapeHTML(request.title)}</strong>
                <span>${escapeHTML(request.details)} | Submitted: ${escapeHTML(request.date)}</span>
              </div>
              <span class="badge ${statusClass}">${escapeHTML(status)}</span>
            </div>
          `;
        }).join("")}
      </div>
      <div class="profile-section-card resident-notification-settings">
        <div class="profile-request-header">
          <h3><i data-lucide="bell-ring"></i> Notification Preferences</h3>
          <span class="badge badge-secondary">Offline ledger enabled</span>
        </div>
        <p class="resident-settings-note">Choose which official alerts should be recorded for you.</p>
        <form id="residentNotificationSettingsForm" class="notification-settings-form">
          <label class="checkbox-label"><input type="checkbox" name="weather" ${notificationPreferences.weather ? "checked" : ""}><span>Critical weather advisories</span></label>
          <label class="checkbox-label"><input type="checkbox" name="power" ${notificationPreferences.power ? "checked" : ""}><span>Scheduled power interruptions</span></label>
          <label class="checkbox-label"><input type="checkbox" name="documents" ${notificationPreferences.documents ? "checked" : ""}><span>Document status changes</span></label>
          <button type="submit" class="btn btn-primary"><i data-lucide="save"></i> Save Preferences</button>
        </form>
        <div class="notification-ledger">
          <strong>Recent official ledger</strong>
          ${(appState.data.notifications || []).filter(isVisibleNotification).slice(0, 4).map(item => `<span>${escapeHTML(item.time)} | ${escapeHTML(item.title)}</span>`).join("") || '<span>No official notifications recorded.</span>'}
        </div>
      </div>
    `;
    renderAvatar(document.getElementById("profileAvatar"), { ...profile, fullName: profileName });
    renderResidentQrCode(profile);
    profileBody.onclick = event => {
      const paymentButton = event.target.closest(".mark-fee-paid-btn");
      if (!paymentButton) return;
      const documentRecord = appState.data.documents.find(item => item.id === paymentButton.dataset.documentId);
      if (!documentRecord || documentRecord.requesterId !== user.id) return;
      documentRecord.feeStatus = "Paid";
      appState.data.auditLogs.unshift({ action: `Fee marked paid for clearance ${documentRecord.controlNo}`, time: "Just now" });
      addNotification("Fee Payment Recorded", `${documentRecord.docType} can now proceed to Captain Approval.`, "success", "requests", "credit-card", user.id);
      saveData();
      renderAll();
    };
    document.getElementById("downloadResidentQrBtn")?.addEventListener("click", () => {
      const qrImage = document.querySelector("#residentQrCode img, #residentQrCode canvas");
      if (!qrImage) return;
      const link = document.createElement("a");
      link.download = `${profile.id || "resident"}-qr-id.png`;
      link.href = qrImage.tagName === "CANVAS" ? qrImage.toDataURL("image/png") : qrImage.src;
      link.click();
    });
    document.getElementById("residentNotificationSettingsForm")?.addEventListener("submit", event => {
      event.preventDefault();
      if (!appState.data.notificationPreferences) appState.data.notificationPreferences = {};
      const form = event.currentTarget;
      appState.data.notificationPreferences[profile.id] = {
        weather: form.elements.weather.checked,
        power: form.elements.power.checked,
        documents: form.elements.documents.checked
      };
      saveData();
      addNotification("Notification Preferences Saved", "Your official alert preferences were updated.", "success", "overview", "bell-ring", profile.id);
      renderProfile();
    });
    if (window.lucide) lucide.createIcons();
  }

  function renderClearanceTracker(request) {
    const stages = ["Submitted", "Record/Blotter Verification", "Fee Payment", "Captain Approval", "Ready for Pickup"];
    const statusIndex = request.status === "Issued" ? 4 : request.status === "Approved" && request.feeStatus === "Paid" ? 3 : request.status === "Approved" ? 2 : request.status === "Rejected" ? -1 : 0;
    const paymentAction = request.status === "Approved" && request.feeStatus === "Pending Payment"
      ? `<button type="button" class="btn btn-primary mark-fee-paid-btn" data-document-id="${escapeHTML(request.id || "")}"><i data-lucide="credit-card"></i> Mark fee paid</button>`
      : "";
    return `<div class="clearance-tracker" tabindex="0">
      <div class="clearance-tracker-heading"><span class="profile-request-type">Certificate Request</span><strong>${escapeHTML(request.title)}</strong><span>${escapeHTML(request.details)} | Submitted: ${escapeHTML(request.date)}</span></div>
      <div class="tracker-steps" aria-label="Clearance progress">
        ${stages.map((stage, index) => `<div class="tracker-step ${index < statusIndex ? "complete" : ""} ${index === statusIndex ? "current" : ""} ${statusIndex === -1 ? "rejected" : ""}"><span class="tracker-dot">${index < statusIndex ? "✓" : index + 1}</span><span>${stage}</span></div>`).join("")}
      </div>
      <div class="tracker-footer"><span class="badge ${statusIndex === -1 ? "badge-danger" : statusIndex === 4 ? "badge-success" : "badge-warning"}">${escapeHTML(request.status === "Approved" && request.feeStatus === "Paid" ? "Captain Approved" : request.status)}</span>${paymentAction}</div>
    </div>`;
  }

  function renderResidentQrCode(profile) {
    const qrContainer = document.getElementById("residentQrCode");
    if (!qrContainer) return;
    qrContainer.replaceChildren();
    const qrPayload = String(profile.id || "").trim();
    if (!qrPayload) {
      qrContainer.textContent = "Resident ID unavailable";
      return;
    }
    if (window.QRCode) {
      new QRCode(qrContainer, {
        text: qrPayload,
        width: 200,
        height: 200,
        colorDark: "#0F172A",
        colorLight: "#FFFFFF",
        correctLevel: QRCode.CorrectLevel.M
      });
    } else {
      qrContainer.textContent = profile.id || "No ID";
    }
    localStorage.setItem(`bms_qr_payload_${profile.id}`, qrPayload);
    if ('caches' in window) {
      caches.open('bms-resident-qr-v1').then(cache => cache.put(`/resident-qr/${encodeURIComponent(profile.id)}`, new Response(qrPayload, { headers: { 'Content-Type': 'application/json' } }))).catch(() => {});
    }
  }

  // --------------------------------------------------------------------------
  // 5. Document Clearance Module & Live Print Generator
  // --------------------------------------------------------------------------
  let documentStatusFilter = "ALL";

  function renderDocumentsTable(filterStatus = documentStatusFilter) {
    const tbody = document.getElementById("docTableBody");
    if (!tbody) return;
    documentStatusFilter = filterStatus;

    const allDocs = Array.isArray(appState.data.documents) ? appState.data.documents : [];
    const isPending = doc => doc.status === "Pending" || doc.status === "Pending Review";
    const counts = {
      countDocAll: allDocs.length,
      countDocPending: allDocs.filter(isPending).length,
      countDocApproved: allDocs.filter(doc => doc.status === "Approved").length,
      countDocIssued: allDocs.filter(doc => doc.status === "Issued").length,
      countDocRejected: allDocs.filter(doc => doc.status === "Rejected").length
    };
    Object.entries(counts).forEach(([elementId, count]) => {
      const countElement = document.getElementById(elementId);
      if (countElement) countElement.textContent = String(count);
    });

    let docs = allDocs;
    if (filterStatus !== "ALL") {
      docs = docs.filter(doc => filterStatus === "Pending"
        ? isPending(doc)
        : doc.status === filterStatus);
    }

    if (docs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 2rem; color: var(--text-muted);">No document requests found under this filter.</td></tr>`;
      return;
    }

    tbody.innerHTML = docs.map(d => {
      let badgeClass = "badge-warning";
      if (d.status === "Approved") badgeClass = "badge-info";
      if (d.status === "Issued") badgeClass = "badge-success";
      if (d.status === "Rejected") badgeClass = "badge-danger";

      const holdReason = getDocumentHoldReason(d);
      const canEditApplicantProfile = appState.role === 'admin' && (d.status === 'Approved' || d.feeStatus === 'Paid');
      return `
        <tr>
          <td><strong>${d.controlNo}</strong></td>
          <td>
            <div style="font-weight: 700;">${escapeHTML(d.applicantName)}</div>
          </td>
          <td><span class="badge badge-primary">${escapeHTML(d.docType)}</span></td>
          <td>${escapeHTML(d.purpose)}</td>
          <td>${d.purok}</td>
          <td>${d.dateRequested}</td>
          <td><span class="badge badge-secondary">${d.feeStatus}</span></td>
          <td><span class="badge ${badgeClass}">${d.status}</span></td>
          <td>
            <div class="document-actions">
              ${holdReason ? `<div class="document-hold-warning"><i data-lucide="triangle-alert"></i> ${escapeHTML(holdReason)}</div>` : ''}
              ${appState.role === 'admin' && d.status === 'Pending' ? `
                <button class="btn btn-primary document-action-btn btn-approve-doc" data-id="${d.id}" title="Approve Request">
                  <i data-lucide="check"></i> Approve
                </button>
              ` : ''}
              ${appState.role === 'admin' && d.status === 'Approved' && d.feeStatus !== 'Paid' ? `
                <button class="btn btn-secondary document-action-btn btn-pay-doc" data-id="${d.id}" title="Mark Fee as Paid">
                  <i data-lucide="receipt"></i> Pay Fee
                </button>
              ` : ''}
              ${appState.role === 'admin' && d.status !== 'Issued' ? `
                <button class="btn btn-emerald document-action-btn btn-issue-doc" data-id="${d.id}" title="Issue Official Document">
                  <i data-lucide="award"></i> Issue
                </button>
              ` : ''}
              ${canEditApplicantProfile ? `
                <button class="btn btn-secondary document-action-btn btn-edit-applicant-profile" data-id="${d.id}">Edit Applicant</button>
              ` : ''}
              ${appState.role === 'admin' && ['Approved', 'Issued'].includes(d.status) ? `
                <button class="btn document-action-btn btn-delete-certificate-doc" data-id="${escapeHTML(d.id)}" title="Delete certificate request">
                  <i data-lucide="trash-2"></i> Delete
                </button>
              ` : ''}
              <button class="btn btn-secondary document-action-btn btn-print-doc" data-id="${d.id}">
                <i data-lucide="printer"></i> View & Print
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    // Re-initialize Lucide Icons for injected rows
    lucide.createIcons();

    // Attach Event Handlers
    document.querySelectorAll(".btn-approve-doc").forEach(btn => {
      btn.addEventListener("click", () => approveDocument(btn.dataset.id));
    });
    document.querySelectorAll(".btn-pay-doc").forEach(btn => {
      btn.addEventListener("click", () => markFeePaid(btn.dataset.id));
    });
    document.querySelectorAll(".btn-issue-doc").forEach(btn => {
      btn.addEventListener("click", () => issueDocument(btn.dataset.id));
    });

    document.querySelectorAll(".btn-edit-applicant-profile").forEach(btn => {
      btn.addEventListener("click", () => openApplicantProfileEditor(btn.dataset.id));
    });

    document.querySelectorAll(".btn-print-doc").forEach(btn => {
      btn.addEventListener("click", () => openPrintCertificateModal(btn.dataset.id));
    });
  }

  async function approveDocument(docId) {
    const doc = appState.data.documents.find(d => d.id === docId);
    if (!doc) return;
    const holdReason = getDocumentHoldReason(doc);
    if (holdReason) {
      const allowAnyway = await confirmAppAction({
        title: "Lupon advisory",
        message: `${holdReason}\n\nDo you want to override this hold and approve the clearance request?`,
        confirmLabel: "Approve anyway",
        tone: "warning",
        icon: "shield-alert"
      });
      if (!allowAnyway) {
        addNotification("Clearance Held for Lupon Review", holdReason, "warning", "requests", "triangle-alert", appState.currentUser?.id);
        return;
      }
    }
    const previousDoc = JSON.parse(JSON.stringify(doc));
    doc.status = "Approved";
    if (!doc.orNo) doc.orNo = "OR-" + Math.floor(100000 + Math.random() * 900000);
    if (!await saveCloudRequest('document', doc, previousDoc)) return;
    appState.data.auditLogs.unshift({
      action: `Approved clearance ${doc.controlNo} for ${doc.applicantName}`,
      time: "Just now"
    });
    await saveData();
    renderAll();
    reportApprovalEmailResult(await sendRequestApprovalEmail(doc));
  }

  async function markFeePaid(docId) {
    const doc = appState.data.documents.find(d => d.id === docId);
    if (!doc) return;
    const previousDoc = JSON.parse(JSON.stringify(doc));
    doc.feeStatus = "Paid";
    if (!doc.orNo) doc.orNo = "OR-" + Math.floor(100000 + Math.random() * 900000);
    appState.data.auditLogs.unshift({
      action: `Payment confirmed (${doc.orNo}) for ${doc.docType} (${doc.applicantName})`,
      time: "Just now"
    });
    if (!await saveCloudRequest('document', doc, previousDoc)) return;
    await saveData();
    renderAll();
  }

  async function issueDocument(docId) {
    const doc = appState.data.documents.find(d => d.id === docId);
    if (!doc) return;
    const previousDoc = JSON.parse(JSON.stringify(doc));
    doc.status = "Issued";
    doc.feeStatus = "Paid";
    if (!doc.orNo) doc.orNo = "OR-" + Math.floor(100000 + Math.random() * 900000);
    if (!await saveCloudRequest('document', doc, previousDoc)) return;
    appState.data.auditLogs.unshift({
      action: `Officially issued & released ${doc.docType} ${doc.controlNo} to ${doc.applicantName}`,
      time: "Just now"
    });
    await saveData();
    renderAll();
  }

  async function approveAllPendingDocuments() {
    let count = 0;
    const emailResults = [];
    for (const doc of (appState.data.documents || [])) {
      if (doc.status === "Pending") {
        const previousDoc = JSON.parse(JSON.stringify(doc));
        doc.status = "Approved";
        if (!doc.orNo) doc.orNo = "OR-" + Math.floor(100000 + Math.random() * 900000);
        if (!await saveCloudRequest('document', doc, previousDoc)) continue;
        emailResults.push(await sendRequestApprovalEmail(doc));
        count++;
      }
    }
    if (count > 0) {
      appState.data.auditLogs.unshift({
        action: `Batch approved ${count} pending clearance requests`,
        time: "Just now"
      });
      await saveData();
      renderAll();
      showAppAlert(`Successfully approved and allowed all ${count} pending clearance requests!`, "success");
      summarizeApprovalEmails(emailResults);
    } else {
      showAppAlert("All document clearance requests are already reviewed.", "info");
    }
  }

  function openApplicantProfileEditor(docId) {
    const doc = appState.data.documents.find(item => item.id === docId);
    if (!doc) return;

    const account = appState.data.residents.find(resident => resident.id === doc.requesterId)
      || appState.data.residents.find(resident => resident.fullName === doc.applicantName)
      || null;
    const form = document.getElementById("editProfileForm");
    if (!form) return;

    const applicantDetails = doc.applicantDetails || {};
    const applicant = account || {
      fullName: applicantDetails.fullName || doc.applicantName,
      firstName: applicantDetails.firstName,
      middleName: applicantDetails.middleName,
      lastName: applicantDetails.lastName,
      contact: applicantDetails.contact || "",
      email: applicantDetails.email || "",
      occupation: applicantDetails.occupation || ""
    };
    form.dataset.profileTargetId = account?.id || "";
    form.dataset.applicantDocumentId = doc.id;
    document.getElementById("editProfileTitle").innerHTML = '<i data-lucide="user-pen"></i> Edit Applicant';
    document.querySelector("#editProfileForm .profile-picture-picker")?.classList.add("hidden");
    selectedProfilePicture = account?.profilePicture || null;
    setNameParts("editProfile", applicant);
    document.getElementById("editProfileContact").value = applicant.contact || "";
    document.getElementById("editProfileEmail").value = applicant.email || "";
    document.getElementById("editProfileOccupation").value = applicant.occupation || "";
    renderAvatar(document.getElementById("profilePicturePreview"), applicant);
    openModal("editProfileModal");
  }

  function openResidentProfileEditor(account, title = "Edit Profile") {
    if (!account?.id) return;
    if (appState.role !== "admin" && account.id !== appState.currentUser?.id) {
      showAppAlert("You can only edit your own profile.", "warning");
      return;
    }

    const form = document.getElementById("editProfileForm");
    const titleElement = document.getElementById("editProfileTitle");
    if (!form || !titleElement) {
      showAppAlert("The resident profile editor is unavailable. Refresh the page and try again.", "error");
      return;
    }

    form.reset();
    form.dataset.profileTargetId = account.id;
    form.dataset.applicantDocumentId = "";
    titleElement.innerHTML = `<i data-lucide="user-pen"></i> ${escapeHTML(title)}`;
    document.querySelector("#editProfileForm .profile-picture-picker")?.classList.remove("hidden");
    selectedProfilePicture = account.profilePicture || null;
    setNameParts("editProfile", account);
    document.getElementById("editProfileContact").value = account.contact || "";
    document.getElementById("editProfileEmail").value = account.email || "";
    document.getElementById("editProfileOccupation").value = account.occupation || "";
    renderAvatar(document.getElementById("profilePicturePreview"), account);
    if (window.lucide) lucide.createIcons();
    openModal("editProfileModal");
  }

  function openAdminResidentProfileEditor(residentId) {
    if (appState.role !== "admin") return;
    const resident = appState.data.residents.find(item => item.id === residentId);
    if (!resident) {
      showAppAlert("This resident record is no longer available. Refresh the directory and try again.", "error");
      return;
    }
    openResidentProfileEditor(resident, "Edit Resident Profile");
  }

  function openPrintCertificateModal(docId) {
    const doc = appState.data.documents.find(d => d.id === docId);
    if (!doc) return;

    const resident = appState.data.residents.find(r => r.id === doc.requesterId) || null;
    const applicant = resolveCertificateApplicantFields(doc, resident);
    const age = applicant.age || (applicant.dateOfBirth ? String(calculateAge(applicant.dateOfBirth)) : '');

    // Update Certificate Template Fields
    document.getElementById("certDocTitle").textContent = doc.docType.toUpperCase();
    document.getElementById("certResidentName").textContent = (applicant.fullName || 'Not provided').toUpperCase();
    document.getElementById("certAge").textContent = age ? `${age} years old` : 'Not provided';
    document.getElementById("certDateOfBirth").textContent = formatDateOnly(applicant.dateOfBirth) || 'Not provided';
    document.getElementById("certNationality").textContent = applicant.nationality || 'Not provided';
    document.getElementById("certCivilStatus").textContent = applicant.civilStatus || 'Not provided';
    document.getElementById("certPurok").textContent = applicant.address || 'Not provided';
    document.getElementById("certPurposeText").textContent = `"${(applicant.purpose || 'Not provided').toUpperCase()}"`;
    document.getElementById("certControlNo").textContent = doc.controlNo;
    document.getElementById("certOrNo").textContent = doc.orNo || "Not assigned";
    document.getElementById("certFee").textContent = doc.feeStatus || "Not recorded";
    renderCertificateQrCode(doc);

    const today = new Date();
    document.getElementById("certDay").textContent = getOrdinal(today.getDate());
    document.getElementById("certMonthYear").textContent = today.toLocaleDateString("en-US", { month: "long", year: "numeric" });

    // Show Modal
    document.getElementById("printCertificateModal").classList.remove("hidden");
  }

  async function createCertificateSignature(doc, applicantNameOverride) {
    const applicantName = applicantNameOverride ?? resolveCertificateApplicantFields(doc).fullName;
    const payload = `${doc.controlNo}|${doc.docType}|${applicantName}|${doc.dateRequested}`;
    if (!window.crypto?.subtle) return btoa(payload).slice(0, 32);
    const bytes = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function renderCertificateQrCode(doc) {
    const container = document.getElementById('certificateQrCode');
    if (!container) return;
    container.replaceChildren();
    createCertificateSignature(doc).then(signature => {
      const verificationUrl = `${window.location.origin}${window.location.pathname}?verify=${encodeURIComponent(doc.controlNo)}&sig=${signature}`;
      if (window.QRCode) new QRCode(container, { text: verificationUrl, width: 92, height: 92, colorDark: '#0F172A', colorLight: '#FFFFFF' });
    });
  }

  function renderReliefDistribution() {
    const ledger = document.getElementById('reliefClaimLedger');
    const count = document.getElementById('reliefClaimCount');
    if (!ledger || appState.role !== 'admin') return;
    const claims = appState.data.distributionClaims || [];
    if (count) count.textContent = `${claims.length} claim${claims.length === 1 ? '' : 's'}`;
    ledger.innerHTML = claims.length
      ? claims.slice(0, 20).map(claim => `
        <div class="relief-ledger-item">
          <div class="relief-ledger-item-main">
            <strong>${escapeHTML(claim.residentName)}</strong>
            <span>${escapeHTML(claim.residentId || '')}${claim.purok ? ` · ${escapeHTML(claim.purok)}` : ''}</span>
            <span>${escapeHTML(claim.program)} · ${escapeHTML(claim.time)}</span>
          </div>
          <span class="badge badge-success relief-claimed-badge"><i data-lucide="check-circle-2"></i> Already Claimed</span>
        </div>
      `).join('')
      : '<p class="text-muted">No claims recorded yet.</p>';
    if (window.lucide) lucide.createIcons();
  }

  function getOrdinal(n) {
    const s = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }

  // --------------------------------------------------------------------------
  // 6. Incident & Blotter Module
  // --------------------------------------------------------------------------
  function renderIncidentsGrid() {
    const container = document.getElementById("incidentsGrid");
    if (!container) return;
    if (appState.currentUser?.role !== "admin") {
      container.innerHTML = "";
      return;
    }

    const filtered = appState.data.incidents;

    if (filtered.length === 0) {
      container.innerHTML = `<div style="grid-column: 1/-1; text-align:center; padding: 2rem; color: var(--text-muted);">No incident blotter reports matching your criteria.</div>`;
      return;
    }

    container.innerHTML = filtered.map(i => `
      <div class="incident-card">
        <div class="inc-header">
          <span class="badge badge-warning">${i.caseNo}</span>
          <span class="badge ${i.confidential ? 'badge-danger' : 'badge-info'}">
            ${i.confidential ? '🔒 Confidential' : i.purok}
          </span>
        </div>
        <div class="inc-title">${escapeHTML(i.category)}</div>
        <div style="font-size: 0.78rem; color: var(--text-muted); margin-bottom: 0.5rem;">
          Complainant: <strong>${i.confidential && appState.currentUser?.role !== 'admin' ? '[PROTECTED IDENTITY]' : escapeHTML(i.complainant)}</strong><br>
          Respondent: <strong>${escapeHTML(i.respondent)}</strong>
        </div>
        <div class="inc-desc">${escapeHTML(i.description)}</div>
        <div style="display: flex; align-items: center; justify-content: space-between; font-size: 0.75rem; border-top: 1px solid var(--border-color); padding-top: 0.75rem;">
          <span class="badge badge-primary">${i.status}</span>
          <span style="color: var(--text-muted);">Filed ${i.dateFiled}</span>
        </div>
      </div>
    `).join("");
  }

  // --------------------------------------------------------------------------
  // 7. Announcements Feed Module
  // --------------------------------------------------------------------------
  function renderOverviewBulletins() {
    const container = document.getElementById("overviewAnnouncementsFeed");
    if (!container) return;

    const canManageAnnouncements = appState.role === "admin" && appState.currentUser?.role === "admin";
    const announcements = appState.data.announcements || [];
    const list = canManageAnnouncements
      ? announcements
      : announcements.filter(announcement => announcement.destination !== 'public-ledger');
    container.innerHTML = list.length === 0
      ? `<p class="overview-bulletins-empty">No community bulletins available.</p>`
      : list.map(a => `
        <article class="announce-card ${a.pinned ? 'pinned' : ''}" data-announcement-id="${escapeHTML(a.id)}" tabindex="0" aria-label="View announcement: ${escapeHTML(a.title)}">
          <div class="ann-meta">
            <span class="badge badge-primary">${escapeHTML(a.category)}</span>
            <span style="font-size: 0.75rem; color: var(--text-muted);">${escapeHTML(a.date)}</span>
            ${canManageAnnouncements ? `<span class="badge badge-secondary">${a.destination === 'public-ledger' ? 'Public Ledger & Ordinances' : 'Overview Dashboard'}</span>` : ''}
            ${a.pinned ? `<span class="badge badge-warning">Pinned Bulletin</span>` : ''}
          </div>
          <h3 class="ann-title">${escapeHTML(a.title)}</h3>
          <p class="ann-content">${escapeHTML(a.content)}</p>
          <div style="margin-top: 1rem; font-size: 0.75rem; color: var(--text-muted); font-weight: 600;">
            Target Audience: ${escapeHTML(a.target || "All Residents of Brgy. Mercedes")}
          </div>
          ${canManageAnnouncements ? `
            <div class="announcement-admin-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-announcement-action="edit" aria-label="Edit announcement: ${escapeHTML(a.title)}">
                <i data-lucide="pencil"></i> Edit
              </button>
              <button type="button" class="btn btn-danger btn-sm" data-announcement-action="delete" aria-label="Delete announcement: ${escapeHTML(a.title)}">
                <i data-lucide="trash-2"></i> Delete
              </button>
            </div>
          ` : ''}
        </article>
      `).join("");
    if (window.lucide) lucide.createIcons();
  }

  function setAnnouncementEditorMode(isEditing) {
    const title = document.getElementById("announceModalTitle");
    const submitButton = document.getElementById("submitAnnouncementBtn");
    if (title) {
      title.innerHTML = `<i data-lucide="megaphone"></i> ${isEditing ? "Edit Community Bulletin" : "Post Community Bulletin"}`;
    }
    if (submitButton) {
      submitButton.innerHTML = `<i data-lucide="${isEditing ? "save" : "send"}"></i> ${isEditing ? "Save Changes" : "Broadcast Bulletin"}`;
    }
    if (window.lucide) lucide.createIcons();
  }

  function syncAnnouncementCategoryField() {
    const categorySelect = document.getElementById("annCategory");
    const otherCategoryGroup = document.getElementById("annOtherCategoryGroup");
    const otherCategoryInput = document.getElementById("annOtherCategory");
    if (!categorySelect || !otherCategoryGroup || !otherCategoryInput) return;

    const isOtherCategory = categorySelect.value === "Other";
    otherCategoryGroup.classList.toggle("hidden", !isOtherCategory);
    otherCategoryInput.required = isOtherCategory;
    if (!isOtherCategory) otherCategoryInput.value = "";
  }

  function syncAnnouncementDestinationField() {
    const destinationSelect = document.getElementById("annDestination");
    const targetGroup = document.getElementById("annTargetGroup");
    const targetSelect = document.getElementById("annTarget");
    if (!destinationSelect || !targetGroup || !targetSelect) return;

    const isPublicLedger = destinationSelect.value === "public-ledger";
    targetGroup.classList.toggle("hidden", isPublicLedger);
    targetSelect.required = !isPublicLedger;
    if (isPublicLedger) targetSelect.value = "";
  }

  function openNewAnnouncementModal() {
    if (appState.role !== "admin" || appState.currentUser?.role !== "admin") return;
    editingAnnouncementId = null;
    document.getElementById("announceForm")?.reset();
    syncAnnouncementCategoryField();
    syncAnnouncementDestinationField();
    setAnnouncementEditorMode(false);
    openModal("announceModal");
  }

  function openAnnouncementEditor(id) {
    if (appState.role !== "admin" || appState.currentUser?.role !== "admin") return;
    const announcement = appState.data.announcements.find(item => item.id === id);
    if (!announcement) return;

    editingAnnouncementId = id;
    document.getElementById("annTitle").value = announcement.title;
    document.getElementById("annDestination").value = announcement.destination || "overview";
    const categorySelect = document.getElementById("annCategory");
    const isExistingCategory = Array.from(categorySelect.options)
      .some(option => option.value === announcement.category && option.value !== "Other");
    categorySelect.value = isExistingCategory ? announcement.category : "Other";
    document.getElementById("annOtherCategory").value = isExistingCategory ? "" : announcement.category;
    syncAnnouncementCategoryField();
    document.getElementById("annTarget").value = announcement.target || "";
    syncAnnouncementDestinationField();
    document.getElementById("annContent").value = announcement.content;
    document.getElementById("annPinned").checked = Boolean(announcement.pinned);
    setAnnouncementEditorMode(true);
    openModal("announceModal");
  }

  function closeAnnouncementEditor() {
    closeModal("announceModal");
    editingAnnouncementId = null;
    document.getElementById("announceForm")?.reset();
    syncAnnouncementCategoryField();
    syncAnnouncementDestinationField();
    setAnnouncementEditorMode(false);
  }

  async function deleteAnnouncement(id) {
    if (appState.role !== "admin" || appState.currentUser?.role !== "admin") return;
    const announcement = appState.data.announcements.find(item => item.id === id);
    if (!announcement) return;

    const confirmed = await confirmAppAction({
      title: "Delete announcement?",
      message: `Delete "${announcement.title}"? This action cannot be undone.`,
      confirmLabel: "Delete announcement",
      icon: "trash-2"
    });
    if (!confirmed) return;

    try {
      await deleteSharedAnnouncement(id);
    } catch (error) {
      showAppAlert(error.message || 'The announcement could not be deleted. Please try again.', 'error');
      return;
    }

    appState.data.announcements = appState.data.announcements.filter(item => item.id !== id);
    appState.data.auditLogs.unshift({ action: `Deleted bulletin: ${announcement.title}`, time: "Just now" });
    saveData();
    renderAll();
    showAppAlert("Announcement deleted.", "success");
  }

  function openAnnouncementDetails(id) {
    const announcement = appState.data.announcements.find(item => item.id === id);
    if (!announcement) return;

    const details = document.getElementById("announcementDetailsBody");
    if (!details) return;

    details.innerHTML = `
      <div class="announcement-detail-meta">
        <span class="badge badge-primary">${escapeHTML(announcement.category)}</span>
        <span>${escapeHTML(announcement.date)}</span>
        ${announcement.pinned ? `<span class="badge badge-warning">Pinned Bulletin</span>` : ""}
      </div>
      <h2 class="announcement-detail-title">${escapeHTML(announcement.title)}</h2>
      <p class="announcement-detail-content">${escapeHTML(announcement.content)}</p>
      <div class="announcement-detail-audience">
        <strong>Target Audience / Location</strong>
        <span>${escapeHTML(announcement.target || "All Residents of Brgy. Mercedes")}</span>
      </div>
      <p class="announcement-detail-reference">Bulletin ID: ${escapeHTML(announcement.id)}</p>
    `;
    openModal("announcementDetailsModal");
  }

  function openAnnouncementsOverview() {
    document.querySelector('.nav-link[data-tab="overview"]')?.click();
    document.getElementById("overviewAnnouncementsFeed")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openResidentRequestHistory() {
    const profilePane = document.getElementById("tab-profile");
    if (!profilePane) return;

    appState.activeTab = "profile";
    localStorage.setItem("bms_active_tab", "profile");
    document.querySelectorAll(".nav-link").forEach(link => link.classList.remove("active"));
    document.querySelectorAll(".tab-pane").forEach(pane => pane.classList.remove("active"));
    profilePane.classList.add("active");
    updateResidentClearanceScrollButton();
    updateBudgetMonitoringScrollButton();
    closeMobileSidebar();
    requestAnimationFrame(() => {
      profilePane.querySelector(".profile-request-history")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  // --------------------------------------------------------------------------
  // --------------------------------------------------------------------------
  // 8. GIS Barangay Mercedes Map Engine
  // Reference Ratio Coordinate Bounds:
  // Point 1 (NW): 11.785282, 124.867872
  // Point 2 (NE): 11.786330, 124.875961
  // Point 3 (SE): 11.779142, 124.879718
  // Point 4 (SW): 11.780873, 124.871475
  // --------------------------------------------------------------------------
  let mercedesMap = null;
  let landmarkLayerGroup = null;
  let purokLayerGroup = null;
  let incidentLayerGroup = null;
  let riskDensityLayerGroup = null;
  let evacuationLayerGroup = null;
  let purokReferenceLayerGroup = null;
  let boundaryLayerGroup = null;
  let tileLayers = {};
  let currentTileMode = 'street';
  let leafletLoadPromise = null;

  const MERCEDES_COORDS = {
    center: [11.783474, 124.874531],
    mapExtent: [
      [11.785265, 124.867939],
      [11.788127, 124.872001],
      [11.786696, 124.874721],
      [11.786280, 124.876624],
      [11.782900, 124.879398],
      [11.782851, 124.881796],
      [11.780767, 124.879862],
      [11.778821, 124.879609],
      [11.779900, 124.874786],
      [11.780965, 124.871114],
      [11.783593, 124.867266]
    ],
    landmarks: [
      { id: 'hall', name: 'Brgy. Mercedes Hall & Plaza', lat: 11.7824625, lng: 124.877546875, type: 'hall', subtitle: 'QVJH+X2M', address: 'Catbalogan City Proper, City of Catbalogan, Samar', desc: 'Central governance office, resident document processing hall, and Punong Barangay chamber.' },
      { id: 'court', name: 'Mercedes Covered Court', lat: 11.783800, lng: 124.873200, type: 'court', subtitle: 'Public Sports & Event Gymnasium', desc: 'Venue for Barangay General Assemblies, evacuation center, and community sports leagues.' },
      { id: 'health', name: 'Barangay Health Center', lat: 11.782100, lng: 124.872000, type: 'health', subtitle: 'Primary Healthcare Facility', desc: 'Free medical consultations, maternal care, child immunizations, and medicine distribution.' },
      { id: 'ssu', name: 'SSU Capstone Field Station', lat: 11.784500, lng: 124.874800, type: 'ssu', subtitle: 'Samar State University IT Station', desc: 'R&D deployment station for the Barangay Governance Ecosystem Capstone Project.' },
      { id: 'port', name: 'Coastal Fisherfolk Dock', lat: 11.781200, lng: 124.870500, type: 'port', subtitle: 'Fisherfolk Landing & Fish Port', desc: 'Primary landing site for coastal fisheries, boats, and fuel subsidy distribution.' },
      { id: 'yolo-bayside', name: 'Yolo Bayside', lat: 11.7849375, lng: 124.8708125, type: 'landmark', subtitle: 'QVMC+X8', address: 'City of Catbalogan, Samar', desc: 'City of Catbalogan, Samar - Yolo Bayside.' },
      { id: 'ssu-campus', name: 'SSU Mercedes Campus', lat: 11.7836625, lng: 124.869765625, type: 'education', subtitle: 'QVM9+FW6', address: 'Barangay Mercedes, Catbalogan City, Samar, City of Catbalogan', desc: 'Samar State University Mercedes Campus.' },
      { id: 'kristine-stop-haus', name: "Kristine's Stop haus", lat: 11.7847375, lng: 124.873828125, type: 'food', subtitle: 'QVMF+VGW', address: '1, AH56, City of Catbalogan, 6700 Samar', desc: 'Kristine\'s Stop haus.' },
      { id: 'our-lady-ransom', name: 'Our Lady of Ransom Church', lat: 11.7834125, lng: 124.876609375, type: 'church', subtitle: 'QVMG+9J9', address: '1, City of Catbalogan, Samar', desc: 'Our Lady of Ransom Church of Mercedes.' },
      { id: 'mcgi-catbalogan', name: 'MCGI Catbalogan', lat: 11.7814375, lng: 124.877515625, type: 'church', subtitle: 'QVJH+H2C', address: 'Catbalogan City Proper, City of Catbalogan, Samar', desc: 'MCGI Catbalogan.' },
      { id: 'huraw-lodge', name: 'Mt. Huraw Lodge No.98 Masonic Temple', lat: 11.7813125, lng: 124.8783125, type: 'civic', subtitle: 'QVJH+G8', address: 'City of Catbalogan, Samar', desc: 'Mt. Huraw Lodge No.98 Masonic Temple.' },
      { id: 'andoks', name: 'Andoks', lat: 11.7802625, lng: 124.878859375, type: 'food', subtitle: 'QVJH+4G5', address: 'Catbalogan City Proper, City of Catbalogan, Samar', desc: 'Andoks.' },
      { id: 'barangay-hall', name: 'Mercedes Barangay Hall', lat: 11.7824625, lng: 124.877546875, type: 'civic', subtitle: 'QVJH+X2M', address: 'Catbalogan City Proper, City of Catbalogan, Samar', desc: 'Mercedes Barangay Hall.' },
      { id: 'central-school', name: 'Catbalogan V Central Elementary School', lat: 11.7838125, lng: 124.877484375, type: 'education', subtitle: 'QVMG+GXH', address: 'Brgy. Mercedes Catbalogan Samar, City of Catbalogan', desc: 'Catbalogan V Central Elementary School.' },
      { id: 'rusi-catbalogan', name: 'RUSI Catbalogan', lat: 11.7808125, lng: 124.8785625, type: 'commerce', subtitle: 'QVJH+8C', address: 'City of Catbalogan, Samar', desc: 'RUSI Catbalogan.' },
      { id: 'tanking-mega-steel', name: 'Tanking Mega Steel', lat: 11.7806875, lng: 124.8783125, type: 'commerce', subtitle: 'QVJH+78', address: 'City of Catbalogan, Samar', desc: 'Tanking Mega Steel.' },
      { id: 'san-miguel-dealer', name: 'Western Samar San Miguel Beer Authorized Dealer', lat: 11.7823125, lng: 124.8773125, type: 'commerce', subtitle: 'QVJG+WW', address: 'City of Catbalogan, Samar', desc: 'Western Samar San Miguel Beer Authorized Dealer.' },
      { id: 'antiao-bridge-iii', name: 'Antiao Bridge III', lat: 11.7793375, lng: 124.879890625, type: 'landmark', subtitle: 'QVHH+PXJ', address: '1, Catbalogan City Proper, City of Catbalogan, Samar', desc: 'Antiao Bridge III, Catbalogan City Proper, City of Catbalogan, Samar.' }
    ],
    puroks: [
      { id: 'purok1a', name: 'Purok 1-A', lat: 11.780631, lng: 124.879623, desc: 'GIS reference point provided for Purok 1-A.' },
      { id: 'purok1', name: 'Purok 1', lat: 11.780301, lng: 124.879080, count: 512, leader: 'Purok 1 Office', desc: 'GIS reference point provided for Purok 1.' },
      { id: 'purok2', name: 'Purok 2 Zone', lat: 11.785000, lng: 124.872500, count: 620, leader: 'Purok 2 Office', desc: 'Commercial highway sector & market stalls.' },
      { id: 'purok3', name: 'Purok 3 Zone', mapLabel: 'Purok 3', lat: 11.7824625, lng: 124.877546875, count: 740, leader: 'Purok 3 Office', plusCode: 'QVJH+X2M', address: 'Catbalogan City Proper, City of Catbalogan, Samar', desc: 'Purok 3 GIS location.' },
      { id: 'purok4', name: 'Purok 4 Zone', mapLabel: 'Purok 4', lat: 11.7838125, lng: 124.877484375, count: 480, leader: 'Purok 4 Office', plusCode: 'QVMG+GXH', address: 'Brgy. Mercedes Catbalogan Samar, City of Catbalogan', desc: 'Purok 4 GIS location.' },
      { id: 'purok5', name: 'Purok 5 Zone', mapLabel: 'Purok 5', lat: 11.7839375, lng: 124.8755625, count: 530, leader: 'Purok 5 Office', plusCode: 'QVMG+H6', address: 'City of Catbalogan, Samar', desc: 'Purok 5 GIS location.' },
      { id: 'purok6', name: 'Purok 6 Zone', mapLabel: 'Purok 6', lat: 11.7849375, lng: 124.8708125, count: 490, leader: 'Purok 6 Office', plusCode: 'QVMC+X8', address: 'City of Catbalogan, Samar', desc: 'Purok 6 GIS location.' },
      { id: 'purok7', name: 'Purok 7 Zone', mapLabel: 'Purok 7', lat: 11.7846875, lng: 124.868734375, count: 470, leader: 'Purok 7 Office', plusCode: 'QVM9+VFH', address: 'City of Catbalogan, Samar', desc: 'Purok 7 GIS location.' },
      { id: 'purok8', name: 'Purok 8 Zone', mapLabel: 'Purok 8', lat: 11.7852625, lng: 124.868109375, plusCode: 'QVP9+465', address: 'City of Catbalogan, Samar', desc: 'Purok 8 GIS location.' }
    ]
  };

  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletLoadPromise) return leafletLoadPromise;

    leafletLoadPromise = new Promise((resolve, reject) => {
      let stylesheetLoaded = false;
      let scriptLoaded = false;
      const resolveWhenReady = () => {
        if (stylesheetLoaded && scriptLoaded) resolve();
      };

      const stylesheet = document.createElement('link');
      stylesheet.rel = 'stylesheet';
      stylesheet.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      stylesheet.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
      stylesheet.crossOrigin = '';
      stylesheet.onerror = () => reject(new Error('Failed to load the map styles.'));
      stylesheet.onload = () => {
        stylesheetLoaded = true;
        resolveWhenReady();
      };
      document.head.appendChild(stylesheet);

      const script = document.createElement('script');
      script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      script.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
      script.crossOrigin = '';
      script.onload = () => {
        scriptLoaded = true;
        resolveWhenReady();
      };
      script.onerror = () => reject(new Error('Failed to load the interactive map.'));
      document.head.appendChild(script);
    }).catch(error => {
      leafletLoadPromise = null;
      throw error;
    });

    return leafletLoadPromise;
  }

  function initMercedesMap() {
    if (mercedesMap || typeof L === 'undefined') return;

    const mapContainer = document.getElementById("mercedesMap");
    if (!mapContainer) return;

    // Create Map instance centered over Brgy. Mercedes
    mercedesMap = L.map('mercedesMap', {
      center: MERCEDES_COORDS.center,
      zoom: 19,
      minZoom: 12,
      maxZoom: 22,
      zoomControl: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      touchZoom: true,
      maxBoundsViscosity: 0.35
    });
    mercedesMap.attributionControl.setPrefix(false);

    // Tile Layers
    tileLayers.street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> | Brgy. Mercedes GIS',
      maxNativeZoom: 19,
      maxZoom: 22
    });

    tileLayers.satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
      maxNativeZoom: 19,
      maxZoom: 22
    });

    let satelliteTileFailureCount = 0;
    tileLayers.satellite.on('tileerror', () => {
      satelliteTileFailureCount += 1;
      if (satelliteTileFailureCount < 4) return;

      if (currentTileMode === 'satellite' && mercedesMap.hasLayer(tileLayers.satellite)) {
        mercedesMap.removeLayer(tileLayers.satellite);
        tileLayers.street.addTo(mercedesMap);
        currentTileMode = 'street';
        document.querySelectorAll(".map-mode-btn").forEach(button => {
          button.classList.toggle('active', button.dataset.mapMode === 'street');
        });
      }
    });

    // Keep the original OpenStreetMap street basemap as the default view.
    tileLayers.street.addTo(mercedesMap);

    // Layer Groups (markers disabled by default per user request)
    landmarkLayerGroup = L.layerGroup();
    purokLayerGroup = L.layerGroup();
    incidentLayerGroup = L.layerGroup();
    riskDensityLayerGroup = L.layerGroup();
    evacuationLayerGroup = L.layerGroup();
    purokReferenceLayerGroup = L.layerGroup().addTo(mercedesMap);
    boundaryLayerGroup = L.layerGroup();

    // Start very close to the barangay center; the boundary toggle can reveal the full area.
    const bounds = L.latLngBounds(MERCEDES_COORDS.mapExtent);
    mercedesMap.setView(MERCEDES_COORDS.center, 19, { animate: false });
    mercedesMap.setMaxBounds(bounds.pad(0.35));

    // Render Markers
    renderMapLandmarks();
    renderMapPuroks();
    renderPurokReferencePoint();
    renderMapIncidents();
    renderRiskDensityLayer();
    renderEvacuationLayer();
    renderMapBoundary();

    mercedesMap.on('click', event => {
      if (!pickingIncidentLocation) return;
      pickingIncidentLocation = false;
      document.querySelector('[data-tab="blotter-reports"]')?.click();
      document.getElementById("incidentLatitudeInput").value = event.latlng.lat.toFixed(6);
      document.getElementById("incidentLongitudeInput").value = event.latlng.lng.toFixed(6);
      document.getElementById("incidentLocationStatus").textContent = `Map pin attached: ${event.latlng.lat.toFixed(5)}, ${event.latlng.lng.toFixed(5)}`;
      openIncidentRequestInline();
    });

    // Map Event Listeners
    setupMapControls();
  }

  function createMapCalloutIcon({ title, subtitle, emoji, type = 'landmark' }) {
    const safeTitle = escapeHTML(title || 'Location');
    const iconLabel = emoji || ({
      church: '✚',
      civic: '⌂',
      commerce: '▣',
      education: '▤',
      food: '✦',
      health: '✚',
      hall: '⌂',
      court: '▦',
      landmark: '★',
      port: '⚓',
      purok: 'P',
      incident: '!',
      ssu: '▤'
    }[type] || '★');

    const categoryMap = {
      church: 'map-callout-violet',
      education: 'map-callout-blue',
      food: 'map-callout-orange',
      civic: 'map-callout-slate',
      commerce: 'map-callout-pink',
      landmark: 'map-callout-yellow',
      purok: 'map-callout-blue',
      incident: 'map-callout-red',
      reference: 'map-callout-violet',
      hall: 'map-callout-slate',
      court: 'map-callout-slate',
      health: 'map-callout-green',
      port: 'map-callout-cyan',
      ssu: 'map-callout-slate'
    };

    return L.divIcon({
      className: 'custom-map-marker-wrap',
      html: `
        <div class="map-callout ${categoryMap[type] || 'map-callout-yellow'}" title="${safeTitle}" role="img" aria-label="${safeTitle}${subtitle ? `: ${escapeHTML(subtitle)}` : ''}">
          <div class="map-callout-pin" aria-hidden="true">${iconLabel}</div>
        </div>
      `,
      iconSize: [40, 40],
      iconAnchor: [20, 20],
      popupAnchor: [0, -18]
    });
  }

  function renderMapLandmarks() {
    if (!landmarkLayerGroup) return;
    landmarkLayerGroup.clearLayers();

    MERCEDES_COORDS.landmarks.forEach(lm => {
      const customIcon = createMapCalloutIcon({
        title: lm.name,
        subtitle: lm.subtitle,
        type: lm.type
      });

      const marker = L.marker([lm.lat, lm.lng], { icon: customIcon });
      marker.bindPopup(`
        <div class="popup-card-content">
          <div class="popup-title">${escapeHTML(lm.name)}</div>
          <div class="popup-sub">${escapeHTML(lm.subtitle)}</div>
          ${lm.address ? `<div class="popup-sub">${escapeHTML(lm.address)}</div>` : ''}
          <span class="popup-badge">Public Landmark</span>
        </div>
      `);

      landmarkLayerGroup.addLayer(marker);
    });
  }

  function renderMapPuroks() {
    if (!purokLayerGroup) return;
    purokLayerGroup.clearLayers();

    MERCEDES_COORDS.puroks.forEach(pk => {
      if (['purok1', 'purok1a', 'purok3', 'purok4', 'purok5', 'purok6', 'purok7', 'purok8'].includes(pk.id)) return;
      const location = `${pk.lat.toFixed(6)}, ${pk.lng.toFixed(6)}`;
      const customIcon = createMapCalloutIcon({
        title: pk.name,
        subtitle: pk.leader ? `Assigned: ${pk.leader}${pk.plusCode ? ` | ${pk.plusCode}` : ''}` : location,
        emoji: 'P',
        type: 'purok'
      });

      const marker = L.marker([pk.lat, pk.lng], { icon: customIcon });
      marker.bindPopup(`
        <div class="popup-card-content">
          <div class="popup-title">${escapeHTML(pk.name)}</div>
          ${Number.isFinite(pk.count) ? `<div class="popup-sub">Estimated Pop: ${pk.count} Residents</div>` : ''}
          ${pk.plusCode ? `<div class="popup-sub">Plus Code: ${escapeHTML(pk.plusCode)}</div>` : ''}
          ${pk.address ? `<div class="popup-sub">${escapeHTML(pk.address)}</div>` : ''}
          ${pk.leader ? `<span class="popup-badge">${escapeHTML(pk.leader)}</span>` : `<div class="popup-sub">Coordinates: ${location}</div>`}
        </div>
      `);

      purokLayerGroup.addLayer(marker);
    });
  }

  function renderPurokReferencePoint() {
    if (!purokReferenceLayerGroup) return;
    purokReferenceLayerGroup.clearLayers();

    MERCEDES_COORDS.puroks
    .filter(point => ['purok1', 'purok1a', 'purok3', 'purok4', 'purok5', 'purok6', 'purok7', 'purok8'].includes(point.id))
    .forEach(referencePoint => {
      const coordinates = `${referencePoint.lat.toFixed(6)}, ${referencePoint.lng.toFixed(6)}`;
      const marker = L.marker([referencePoint.lat, referencePoint.lng], {
        icon: createMapCalloutIcon({
          title: referencePoint.name,
          subtitle: coordinates,
          emoji: 'P',
          type: 'purok'
        }),
        title: referencePoint.mapLabel || referencePoint.name,
        keyboard: true
      });
      marker.bindTooltip(referencePoint.mapLabel || referencePoint.name, {
        permanent: true,
        direction: 'right',
        offset: [16, 0],
        className: 'gis-reference-point-label',
        opacity: 1
      });
      marker.bindPopup(`
        <div class="popup-card-content">
          <div class="popup-title">${escapeHTML(referencePoint.name)}</div>
          ${referencePoint.plusCode ? `<div class="popup-sub">Plus Code: ${escapeHTML(referencePoint.plusCode)}</div>` : ''}
          ${referencePoint.address ? `<div class="popup-sub">${escapeHTML(referencePoint.address)}</div>` : ''}
          <div class="popup-sub">Coordinates: ${coordinates}</div>
          ${Number.isFinite(referencePoint.count) ? `<div class="popup-sub">Estimated Pop: ${referencePoint.count} Residents</div>` : ''}
          ${referencePoint.leader ? `<span class="popup-badge">${escapeHTML(referencePoint.leader)}</span>` : ''}
        </div>
      `);
      marker.addTo(purokReferenceLayerGroup);
    });
  }

  function renderMapIncidents() {
    if (!incidentLayerGroup) return;
    incidentLayerGroup.clearLayers();

    if (appState.role === "resident") return;

    const incidents = appState.data.incidents || [];
    const standardPuroks = MERCEDES_COORDS.puroks.filter(p => p.id !== 'purok1a');
    incidents.forEach((inc, idx) => {
      const incidentPurok = (inc.purok || '').trim().toLowerCase();
      const purokMatch = MERCEDES_COORDS.puroks.find(p => p.name.replace(/ Zone$/, '').toLowerCase() === incidentPurok)
        || standardPuroks[idx % standardPuroks.length];
      const lat = Number.isFinite(Number(inc.latitude)) ? Number(inc.latitude) : purokMatch.lat + (idx * 0.0004 - 0.0002);
      const lng = Number.isFinite(Number(inc.longitude)) ? Number(inc.longitude) : purokMatch.lng + (idx * 0.0004 - 0.0002);

      const customIcon = createMapCalloutIcon({
        title: inc.caseNo,
        subtitle: inc.category,
        emoji: '!',
        type: 'incident'
      });

      const marker = L.marker([lat, lng], { icon: customIcon });
      marker.bindPopup(`
        <div class="popup-card-content">
          <div class="popup-title">${escapeHTML(inc.caseNo)}: ${escapeHTML(inc.category)}</div>
          <div class="popup-sub">Complainant: ${escapeHTML(inc.complainant)} (${escapeHTML(inc.purok)})</div>
          <span class="popup-badge" style="background: var(--status-danger-bg); color: var(--status-danger);">${escapeHTML(inc.status)}</span>
        </div>
      `);

      incidentLayerGroup.addLayer(marker);
    });
  }

  function renderRiskDensityLayer() {
    if (!riskDensityLayerGroup) return;
    riskDensityLayerGroup.clearLayers();
    const counts = {};
    (appState.data.incidents || []).filter(incident => incident.status !== 'Resolved').forEach(incident => {
      const key = incident.purok || 'Purok 1';
      counts[key] = (counts[key] || 0) + 1;
    });
    Object.entries(counts).forEach(([purok, count]) => {
      const normalizedPurok = purok.trim().toLowerCase();
      const zone = MERCEDES_COORDS.puroks.find(item => item.name.replace(/ Zone$/, '').toLowerCase() === normalizedPurok);
      if (!zone) return;
      L.circle([zone.lat, zone.lng], { radius: 90 + count * 65, color: '#B91C1C', fillColor: '#EF4444', fillOpacity: 0.2, weight: 2 })
        .bindTooltip(`${purok}: ${count} active incident${count === 1 ? '' : 's'}`)
        .addTo(riskDensityLayerGroup);
    });
  }

  function renderEvacuationLayer() {
    if (!evacuationLayerGroup) return;
    evacuationLayerGroup.clearLayers();
    const lowLyingPuroks = new Set(['Purok 1', 'Purok 7']);
    const residents = appState.data.residents || [];
    MERCEDES_COORDS.puroks.filter(zone => lowLyingPuroks.has(zone.name.replace(' Zone', ''))).forEach(zone => {
      const purokName = zone.name.replace(' Zone', '');
      const priority = residents.filter(resident => resident.purok === purokName && Array.isArray(resident.tags) && resident.tags.some(tag => ['Senior Citizen', 'PWD'].includes(tag))).length;
      L.circle([zone.lat, zone.lng], { radius: 145, color: '#D97706', fillColor: '#FBBF24', fillOpacity: 0.22, weight: 2 })
        .bindTooltip(`${purokName}: low-lying evacuation zone, ${priority} priority household record${priority === 1 ? '' : 's'}`)
        .addTo(evacuationLayerGroup);
    });
  }

  function renderMapBoundary() {
    if (!boundaryLayerGroup) return;
    boundaryLayerGroup.clearLayers();

    L.polygon(MERCEDES_COORDS.mapExtent, {
      color: '#064E3B',
      fillColor: '#FBBF24',
      fillOpacity: 0.06,
      weight: 3,
      dashArray: '8 6'
    })
      .bindTooltip('Barangay Mercedes Boundary')
      .addTo(boundaryLayerGroup);
  }

  function setupMapControls() {
    const layerControls = [
      { checkboxId: 'layerLandmarks', layerGroup: landmarkLayerGroup },
      { checkboxId: 'layerPuroks', layerGroup: purokLayerGroup },
      { checkboxId: 'layerBoundary', layerGroup: boundaryLayerGroup },
      { checkboxId: 'layerIncidents', layerGroup: incidentLayerGroup },
      { checkboxId: 'layerRiskDensity', layerGroup: riskDensityLayerGroup },
      { checkboxId: 'layerEvacuation', layerGroup: evacuationLayerGroup }
    ];

    layerControls.forEach(({ checkboxId, layerGroup }) => {
      const checkbox = document.getElementById(checkboxId);
      if (!checkbox || !layerGroup) return;

      checkbox.checked = mercedesMap.hasLayer(layerGroup);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          mercedesMap.addLayer(layerGroup);
        } else {
          mercedesMap.removeLayer(layerGroup);
        }
      });
    });

    // Mode Switcher Buttons
    document.querySelectorAll(".map-mode-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.mapMode;
        if (mode === currentTileMode || !mercedesMap) return;

        document.querySelectorAll(".map-mode-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");

        if (tileLayers[currentTileMode]) mercedesMap.removeLayer(tileLayers[currentTileMode]);
        if (tileLayers[mode]) tileLayers[mode].addTo(mercedesMap);
        currentTileMode = mode;
      });
    });

    // Recenter & Boundary Buttons
    document.getElementById("recenterMapBtn")?.addEventListener("click", () => {
      if (!mercedesMap) return;
      mercedesMap.setView(MERCEDES_COORDS.center, 19, { animate: true });
    });

    // Quick Focus Select
    document.getElementById("mapQuickFocusSelect")?.addEventListener("change", (e) => {
      const val = e.target.value;
      if (!mercedesMap) return;

      if (val === 'all') {
        mercedesMap.setView(MERCEDES_COORDS.center, 19, { animate: true });
        return;
      }

      const lm = MERCEDES_COORDS.landmarks.find(l => l.id === val);
      if (lm) {
        if (!mercedesMap.hasLayer(landmarkLayerGroup)) {
          mercedesMap.addLayer(landmarkLayerGroup);
          const checkbox = document.getElementById('layerLandmarks');
          if (checkbox) checkbox.checked = true;
        }
        mercedesMap.setView([lm.lat, lm.lng], 19, { animate: true });
        return;
      }

      const pk = MERCEDES_COORDS.puroks.find(p => p.id === val);
      if (pk) {
        if (!['purok1', 'purok1a', 'purok3', 'purok4', 'purok5', 'purok6', 'purok7', 'purok8'].includes(pk.id) && !mercedesMap.hasLayer(purokLayerGroup)) {
          mercedesMap.addLayer(purokLayerGroup);
        }
        mercedesMap.setView([pk.lat, pk.lng], 19, { animate: true });
      }
    });
  }

  // Update Nav Badge Counters
  function updateBadges() {
    const pendingDocs = appState.data.documents.filter(d => d.status === "Pending").length;
    const activeInc = appState.data.incidents.filter(i => i.status !== "Resolved").length;
    const residents = appState.data.residents || [];
    const residentCount = residents.length;
    const pendingAccounts = residents.filter(resident => resident.identityReviewStatus === 'pending').length;

    const docBadge = document.getElementById("pendingDocBadge");
    const incBadge = document.getElementById("activeIncidentBadge");
    const residentBadge = document.getElementById("residentCountBadge");
    const pendingAccountsBadge = document.getElementById("pendingAccountsNavBadge");

    if (docBadge) docBadge.textContent = pendingDocs;
    if (incBadge) incBadge.textContent = activeInc;
    if (residentBadge) residentBadge.textContent = residentCount;
    if (pendingAccountsBadge) {
      pendingAccountsBadge.textContent = pendingAccounts;
      pendingAccountsBadge.style.display = pendingAccounts ? "" : "none";
    }
  }

  // --------------------------------------------------------------------------
  // 9. Global Event Listeners & Modals
  // --------------------------------------------------------------------------
  function setupResidentDuplicateModal() {
    document.getElementById("residentDuplicateLoginBtn")?.addEventListener("click", () => {
      const loginIdField = document.getElementById("fullResLoginId");
      closeModal("residentDuplicateModal");
      switchLandingPage("login");
      loginIdField?.focus();
    });
  }

  function setupPasswordVisibilityToggles() {
    document.querySelectorAll("[data-password-target]").forEach(button => {
      if (button.dataset.passwordToggleBound === "true") return;
      button.dataset.passwordToggleBound = "true";
      button.addEventListener("click", () => {
        const input = document.getElementById(button.dataset.passwordTarget);
        if (!input) return;

        const isVisible = input.type === "text";
        input.type = isVisible ? "password" : "text";
        const icon = isVisible ? "eye" : "eye-off";
        const label = isVisible ? "Show password" : "Hide password";
        button.setAttribute("aria-label", label);
        button.setAttribute("title", label);
        button.innerHTML = `<i data-lucide="${icon}"></i>`;
        if (window.lucide) lucide.createIcons();
      });
    });
  }

  function setupEventListeners() {
    document.querySelectorAll(".menu-group-toggle").forEach(toggle => {
      toggle.addEventListener("click", () => {
        const group = toggle.closest(".menu-group");
        if (!group) return;

        const isCollapsed = group.classList.toggle("collapsed");
        toggle.setAttribute("aria-expanded", String(!isCollapsed));
      });
    });

    // Theme Toggle
    document.getElementById("themeToggleBtn")?.addEventListener("click", () => {
      appState.theme = appState.theme === "light" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", appState.theme);
      document.getElementById("themeIcon").setAttribute("data-lucide", appState.theme === "light" ? "moon" : "sun");
      lucide.createIcons();
    });

    // Tab Navigation
    document.querySelectorAll(".nav-link").forEach(link => {
      link.addEventListener("click", (e) => {
        const tab = link.dataset.tab;

        if (!tab) return;
        if (tab === "map" && appState.role !== "resident") {
          e.preventDefault();
          return;
        }

        appState.activeTab = tab;
        localStorage.setItem("bms_active_tab", tab);

        document.querySelectorAll(".nav-link").forEach(l => l.classList.remove("active"));
        document.querySelectorAll(".tab-pane").forEach(p => p.classList.remove("active"));

        link.classList.add("active");
        const pane = document.getElementById(`tab-${tab}`);
        if (pane) pane.classList.add("active");
        updateResidentClearanceScrollButton();
        updateBudgetMonitoringScrollButton();

        if (tab === 'map') {
          loadLeaflet().then(() => {
            initMercedesMap();
            [50, 150, 350].forEach(delay => {
              setTimeout(() => {
                if (!mercedesMap) return;
                mercedesMap.invalidateSize({ pan: false });
              }, delay);
            });
          }).catch(error => {
            console.error('Map loading failed:', error);
            showAppAlert('The interactive map could not be loaded. Please check your connection and try again.', "error");
          });
        }

        // Close Mobile Drawer if open
        closeMobileSidebar();
      });
    });

    // Mobile Navigation Drawer Toggle
    document.getElementById("mobileMenuBtn")?.addEventListener("click", openMobileSidebar);
    document.getElementById("sidebarBackdrop")?.addEventListener("click", closeMobileSidebar);

    // Document Status Filter Tabs
    document.querySelectorAll(".status-tab").forEach(tab => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".status-tab").forEach(t => t.classList.remove("active"));
        tab.classList.add("active");
        renderDocumentsTable(tab.dataset.docstatus);
      });
    });

    document.getElementById("docTableBody")?.addEventListener("click", async event => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest(".btn-delete-certificate-doc");
      if (!button || appState.role !== 'admin') return;
      const doc = appState.data.documents.find(item => item.id === button.dataset.id);
      if (!doc || !['Approved', 'Issued'].includes(doc.status)) return;

      const confirmed = await confirmAppAction({
        title: "Delete certificate request?",
        message: `Permanently delete ${doc.status.toLowerCase()} certificate request ${doc.controlNo} for ${doc.applicantName}? This cannot be undone.`,
        confirmLabel: "Delete request",
        icon: "trash-2"
      });
      if (!confirmed) return;

      button.disabled = true;
      try {
        await deleteSharedRequest('document', doc.id);
      } catch (error) {
        button.disabled = false;
        showAppAlert(error.message || 'The certificate request could not be deleted.', 'error');
        return;
      }
      appState.data.documents = appState.data.documents.filter(item => item.id !== doc.id);
      appState.data.auditLogs.unshift({
        action: `Deleted ${doc.status.toLowerCase()} certificate request ${doc.controlNo} for ${doc.applicantName}`,
        time: "Just now"
      });
      await saveData();
      renderAll();
    });

    document.getElementById("approveAllPendingDocsBtn")?.addEventListener("click", approveAllPendingDocuments);

    document.addEventListener("click", (event) => {
      if (!(event.target instanceof Element)) return;
      const actionButton = event.target.closest("[data-announcement-action]");
      if (actionButton) {
        const card = actionButton.closest(".announce-card[data-announcement-id]");
        if (!card) return;
        if (actionButton.dataset.announcementAction === "edit") {
          openAnnouncementEditor(card.dataset.announcementId);
        } else if (actionButton.dataset.announcementAction === "delete") {
          deleteAnnouncement(card.dataset.announcementId);
        }
        return;
      }

      const card = event.target.closest(".announce-card[data-announcement-id]");
      if (card) openAnnouncementDetails(card.dataset.announcementId);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const card = event.target instanceof Element
        ? event.target.closest(".announce-card[data-announcement-id]")
        : null;
      if (!card || event.target !== card) return;
      event.preventDefault();
      openAnnouncementDetails(card.dataset.announcementId);
    });

    // Table/Grid View Switcher
    document.getElementById("viewTableBtn")?.addEventListener("click", () => {
      document.getElementById("viewTableBtn").classList.add("active");
      document.getElementById("viewGridBtn").classList.remove("active");
      document.getElementById("residentTableView").classList.remove("hidden");
      document.getElementById("residentGridView").classList.add("hidden");
    });

    document.getElementById("viewGridBtn")?.addEventListener("click", () => {
      document.getElementById("viewGridBtn").classList.add("active");
      document.getElementById("viewTableBtn").classList.remove("active");
      document.getElementById("residentTableView").classList.add("hidden");
      document.getElementById("residentGridView").classList.remove("hidden");
    });

    document.getElementById("residentSearchInput")?.addEventListener("input", renderResidentsTable);
    document.getElementById("purokFilterSelect")?.addEventListener("change", renderResidentsTable);
    document.getElementById("sectorFilterSelect")?.addEventListener("change", renderResidentsTable);

    // Notification Dropdown Toggle & Event Listeners
    const notifDropdown = document.getElementById("notifDropdown");
    
    document.getElementById("notifBellBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      notifDropdown?.classList.toggle("hidden");
    });

    notifDropdown?.addEventListener("click", (e) => {
      e.stopPropagation();
    });

    document.addEventListener("click", () => {
      notifDropdown?.classList.add("hidden");
    });

    // Mark All Read
    document.getElementById("markAllReadBtn")?.addEventListener("click", () => {
      (appState.data.notifications || []).filter(isVisibleNotification).forEach(n => n.read = true);
      saveData();
      renderNotifications();
      persistSharedNotificationAction('PATCH', { all: true, read: true });
    });

    // Clear Read
    document.getElementById("clearReadNotifsBtn")?.addEventListener("click", () => {
      appState.data.notifications = (appState.data.notifications || []).filter(
        notification => !isVisibleNotification(notification) || !notification.read
      );
      saveData();
      renderNotifications();
      persistSharedNotificationAction('DELETE', { all: true, read: true });
    });

    // View Bulletins Action
    document.getElementById("viewAnnouncementsNotifBtn")?.addEventListener("click", () => {
      openAnnouncementsOverview();
      notifDropdown?.classList.add("hidden");
    });

    // Filter Buttons
    document.querySelectorAll(".notif-filter-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".notif-filter-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        activeNotifFilter = btn.dataset.notifFilter;
        renderNotifications();
      });
    });

    // Notification Items Event Delegation
    document.getElementById("notifList")?.addEventListener("click", (e) => {
      const toggleBtn = e.target.closest(".toggle-read");
      const deleteBtn = e.target.closest(".delete");
      const itemEl = e.target.closest(".notif-item");

      if (toggleBtn) {
        e.stopPropagation();
        const id = toggleBtn.dataset.id;
        const notif = (appState.data.notifications || []).find(n => n.id === id);
        if (notif) {
          notif.read = !notif.read;
          saveData();
          renderNotifications();
          if (isSharedPortalNotification(notif)) {
            persistSharedNotificationAction('PATCH', { id: notif.id, read: notif.read });
          }
        }
        return;
      }

      if (deleteBtn) {
        e.stopPropagation();
        const id = deleteBtn.dataset.id;
        const notification = (appState.data.notifications || []).find(n => n.id === id);
        appState.data.notifications = (appState.data.notifications || []).filter(n => n.id !== id);
        saveData();
        renderNotifications();
        if (notification && isSharedPortalNotification(notification)) {
          persistSharedNotificationAction('DELETE', { id });
        }
        return;
      }

      if (itemEl) {
        const id = itemEl.dataset.notifId;
        const notif = (appState.data.notifications || []).find(n => n.id === id);
        if (notif) {
          notif.read = true;
          saveData();
          renderNotifications();
          if (isSharedPortalNotification(notif)) {
            persistSharedNotificationAction('PATCH', { id: notif.id, read: true });
          }
        }
        const targetTab = getNotificationTargetTab(notif || { targetTab: itemEl.dataset.targetTab });
        if (targetTab) {
          const residentRequestTarget = appState.role === "resident" &&
            ["requests", "documents", "request-documents", "blotter", "incidents", "blotter-reports"].includes(notif?.targetTab);
          if (residentRequestTarget) {
            openResidentRequestHistory();
          } else if (notif?.targetTab === 'announcements') {
            openAnnouncementsOverview();
          } else {
            const tabBtn = Array.from(document.querySelectorAll(".nav-link")).find(link =>
              link.dataset.tab === targetTab && getComputedStyle(link).display !== "none"
            );
            tabBtn?.click();
          }
        }
        notifDropdown?.classList.add("hidden");
      }
    });

    document.getElementById("scrollToResidentDirectoryBtn")?.addEventListener("click", () => {
      document.getElementById("residentDirectoryTable")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    // Modal Trigger Buttons
    document.getElementById("openAddResidentModalBtn")?.addEventListener("click", () => openModal("residentModal"));
    document.getElementById("closeResidentModalBtn")?.addEventListener("click", () => closeModal("residentModal"));
    document.getElementById("cancelResidentModalBtn")?.addEventListener("click", () => closeModal("residentModal"));

    document.getElementById("editProfileBtn")?.addEventListener("click", () => {
      const user = appState.currentUser;
      if (!user) return;
      const account = appState.role === "admin"
        ? appState.staffList.find(staff => staff.id === user.id)
        : appState.data.residents.find(resident => resident.id === user.id);
      openResidentProfileEditor(account);
    });
    document.getElementById("profilePictureInput")?.addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        showAppAlert("Please choose an image file.", "error");
        e.target.value = "";
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        showAppAlert("Please choose an image smaller than 5 MB.", "error");
        e.target.value = "";
        return;
      }
      const reader = new FileReader();
      reader.addEventListener("load", () => {
        const image = new Image();
        image.addEventListener("load", () => {
          const scale = Math.min(1, 256 / Math.max(image.naturalWidth, image.naturalHeight));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
          const context = canvas.getContext("2d");
          if (!context) {
            showAppAlert("The profile picture could not be processed.", "error");
            e.target.value = "";
            return;
          }

          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          const profilePicture = canvas.toDataURL("image/webp", 0.8);
          if (profilePicture.length > 150000) {
            showAppAlert("The profile picture is too large after compression. Choose another image.", "error");
            e.target.value = "";
            return;
          }
          selectedProfilePicture = profilePicture;
          renderAvatar(document.getElementById("profilePicturePreview"), {
            fullName: readNameParts("editProfile").fullName,
            profilePicture
          });
        });
        image.addEventListener("error", () => {
          showAppAlert("The selected profile picture could not be loaded.", "error");
          e.target.value = "";
        });
        image.src = typeof reader.result === "string" ? reader.result : "";
      });
      reader.addEventListener("error", () => {
        showAppAlert("The selected profile picture could not be read.", "error");
        e.target.value = "";
      });
      reader.readAsDataURL(file);
    });
    document.getElementById("closeEditProfileBtn")?.addEventListener("click", () => closeModal("editProfileModal"));
    document.getElementById("cancelEditProfileBtn")?.addEventListener("click", () => closeModal("editProfileModal"));
    document.getElementById("editProfileForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const applicantDocumentId = form.dataset.applicantDocumentId || "";
      const applicantDocument = applicantDocumentId
        ? appState.data.documents.find(item => item.id === applicantDocumentId)
        : null;
      const targetId = form.dataset.profileTargetId || appState.currentUser?.id;
      const user = appState.currentUser;
      const residentAccount = appState.data.residents.find(resident => resident.id === targetId) || null;
      const account = residentAccount || (!applicantDocumentId
        ? (appState.role === "admin"
          ? appState.staffList.find(staff => staff.id === targetId)
            || (user && appState.staffList.find(staff => staff.id === user.id))
          : user && appState.data.residents.find(resident => resident.id === user.id))
        : null);
      if (applicantDocumentId && !applicantDocument) {
        showAppAlert("This certificate request is no longer available. Refresh the request list and try again.", "error");
        return;
      }
      if (!account && !applicantDocument) return;
      const isResidentAccount = Boolean(account && appState.data.residents.some(resident => resident.id === account.id));
      const canEditResident = (appState.role === "resident" && user?.id === account?.id)
        || (appState.role === "admin" && form.dataset.profileTargetId === account?.id);
      if (isResidentAccount && !canEditResident) {
        showAppAlert("Registered resident records are protected and cannot be modified in this portal.", "warning");
        return;
      }
      if (applicantDocumentId && appState.role !== "admin") {
        showAppAlert("Only staff can edit an applicant on a certificate request.", "warning");
        return;
      }

      const previousName = account?.fullName || applicantDocument?.applicantName || "";
      const nameFields = readNameParts("editProfile");
      const updates = {
        ...nameFields,
        contact: document.getElementById("editProfileContact").value.trim(),
        email: document.getElementById("editProfileEmail").value.trim().toLowerCase(),
        occupation: document.getElementById("editProfileOccupation").value.trim(),
        profilePicture: applicantDocumentId ? account?.profilePicture || null : selectedProfilePicture,
        initials: getInitials(nameFields.fullName)
      };

      let residentProfilePersisted = false;
      if (isResidentAccount && canEditResident) {
        try {
          const profileUpdate = {
            residentId: account.id,
            ...nameFields,
            contact: updates.contact,
            email: updates.email,
            occupation: updates.occupation
          };
          if (!applicantDocumentId) {
            profileUpdate.profilePicture = updates.profilePicture || "";
          }
          const result = await portalApiRequest("/api/residents", {
            method: "PATCH",
            body: JSON.stringify(profileUpdate)
          });
          Object.assign(account, result.resident);
          residentProfilePersisted = true;
        } catch (error) {
          showAppAlert(error.message || "The profile could not be saved.", "error");
          return;
        }
      } else if (applicantDocument) {
        const previousDocument = JSON.parse(JSON.stringify(applicantDocument));
        Object.assign(applicantDocument, {
          applicantName: updates.fullName,
          applicantDetails: {
            ...(applicantDocument.applicantDetails || {}),
            ...nameFields,
            contact: updates.contact,
            email: updates.email,
            occupation: updates.occupation
          }
        });
        if (!await saveCloudRequest("document", applicantDocument, previousDocument)) return;
      }

      if (isResidentAccount) {
        updateResidentAccount(account, updates, residentProfilePersisted);
      } else if (account) {
        Object.assign(account, updates);
      }

      if (account && (previousName !== updates.fullName || applicantDocumentId)) {
        appState.data.documents.forEach(item => {
          if (item.requesterId === account.id || item.applicantName === previousName) {
            item.applicantName = updates.fullName;
            item.applicantDetails = {
              ...(item.applicantDetails || {}),
              ...nameFields,
              contact: updates.contact,
              email: updates.email,
              occupation: updates.occupation
            };
          }
        });
      }
      if (account && previousName !== updates.fullName) {
        appState.data.incidents.forEach(item => {
          if (item.complainantId === account.id || item.complainant === previousName) item.complainant = updates.fullName;
        });
      }

      if (user && account && user.id === account.id) {
        Object.assign(user, {
          ...updates
        });
        saveUserState();
      }

      const isAdminEditingResident = appState.role === "admin" &&
        isResidentAccount && account.id !== user?.id;
      saveData();
      closeModal("editProfileModal");
      form.dataset.profileTargetId = "";
      form.dataset.applicantDocumentId = "";
      renderAll();
      showToast(
        applicantDocumentId ? "Applicant updated" : isAdminEditingResident ? "Resident profile updated" : "Profile updated",
        applicantDocumentId
          ? "Applicant details have been saved successfully."
          : isAdminEditingResident
            ? "Resident profile details have been saved successfully."
            : "Your profile details have been saved successfully."
      );
    });

    document.getElementById("changePasswordBtn")?.addEventListener("click", () => {
      document.getElementById("changePasswordForm")?.reset();
      openModal("changePasswordModal");
    });
    document.getElementById("closeChangePasswordBtn")?.addEventListener("click", () => closeModal("changePasswordModal"));
    document.getElementById("cancelChangePasswordBtn")?.addEventListener("click", () => closeModal("changePasswordModal"));
    document.getElementById("changePasswordForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();

      const currentPassword = document.getElementById("currentPasswordInput").value;
      const newPassword = document.getElementById("newPasswordInput").value;
      const confirmPassword = document.getElementById("confirmPasswordInput").value;
      const account = appState.role === "admin"
        ? appState.staffList.find(staff => staff.id === appState.currentUser?.id)
        : appState.data.residents.find(resident => resident.id === appState.currentUser?.id);

      if (!account) {
        showAppAlert("Your account could not be found.", "error");
        return;
      }
      if (newPassword.length < 6) {
        showAppAlert("Password must be at least 6 characters long.", "error");
        return;
      }
      if (newPassword !== confirmPassword) {
        showAppAlert("New passwords do not match.", "error");
        return;
      }

      if (appState.role === "admin") {
        try {
          await portalApiRequest('/api/staff-password', {
            method: 'POST',
            body: JSON.stringify({ currentPassword, newPassword })
          });
        } catch (error) {
          showAppAlert(error.message || 'Could not change your staff password. Please try again later.', 'error');
          return;
        }
      } else if (!account.password) {
        try {
          const response = await fetch('/api/resident-password', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              residentId: account.id,
              currentPassword,
              newPassword
            })
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok) {
            showAppAlert(result.error || 'Could not change your password. Please try again later.', 'error');
            return;
          }
        } catch (error) {
          console.error('Resident password update failed:', error);
          showAppAlert('Could not connect to the resident database. Please try again later.', 'error');
          return;
        }
      } else if (currentPassword !== account.password) {
        showAppAlert("Your current password is incorrect.", "error");
        return;
      } else {
        updateResidentAccount(account, { password: newPassword });
        saveData();
      }
      closeModal("changePasswordModal");
      document.getElementById("changePasswordForm").reset();
      showAppAlert("Your password has been changed successfully.", "success");
    });

    document.getElementById("closeDocModalBtn")?.addEventListener("click", () => closeModal("docRequestModal"));
    document.getElementById("cancelDocModalBtn")?.addEventListener("click", () => closeModal("docRequestModal"));

    document.getElementById("requestIncidentNav")?.addEventListener("click", () => {
      closeMobileSidebar();
      if (appState.role !== "resident") return;
      editingIncidentId = null;
      document.getElementById("incidentStatusGroup").style.display = "none";
      document.getElementById("incidentModalTitle").innerHTML = '<i data-lucide="siren"></i> Emergency SOS / Incident Report';
      document.getElementById("incidentSubmitBtn").innerHTML = '<i data-lucide="send"></i> Submit Blotter Request';
      document.getElementById("incidentLatitudeInput").value = "";
      document.getElementById("incidentLongitudeInput").value = "";
      document.getElementById("incidentLocationStatus").textContent = "Optional. Allow location access to attach your current GPS position.";
      openIncidentRequestInline();
      if (window.lucide) lucide.createIcons();
    });
    document.getElementById("useIncidentLocationBtn")?.addEventListener("click", event => {
      const status = document.getElementById("incidentLocationStatus");
      const button = event.currentTarget;
      if (!navigator.geolocation) {
        status.textContent = "GPS is unavailable in this browser. Select a Purok or pin the location on the map instead.";
        return;
      }

      button.disabled = true;
      status.textContent = "Requesting your current location...";
      try {
        navigator.geolocation.getCurrentPosition(position => {
          document.getElementById("incidentLatitudeInput").value = position.coords.latitude.toFixed(6);
          document.getElementById("incidentLongitudeInput").value = position.coords.longitude.toFixed(6);
          const accuracy = Number.isFinite(position.coords.accuracy)
            ? ` (accuracy ±${Math.round(position.coords.accuracy)} m)`
            : "";
          status.textContent = `GPS location attached: ${position.coords.latitude.toFixed(5)}, ${position.coords.longitude.toFixed(5)}${accuracy}. It will be sent with your report.`;
          button.disabled = false;
        }, error => {
          const message = error.code === error.PERMISSION_DENIED
            ? "Location permission was denied. Allow location access in your browser settings, or pin the location on the map."
            : error.code === error.POSITION_UNAVAILABLE
              ? "Your device could not determine its location. Try again or pin the location on the map."
              : error.code === error.TIMEOUT
                ? "The GPS request timed out. Try again outdoors or pin the location on the map."
                : "Could not read your GPS location. Try again or pin the location on the map.";
          status.textContent = message;
          button.disabled = false;
        }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
      } catch (error) {
        button.disabled = false;
        status.textContent = "Could not start GPS. Allow location access in your browser settings, or pin the location on the map.";
        console.error("Incident GPS request could not be started:", error);
      }
    });
    document.getElementById("pinIncidentMapBtn")?.addEventListener("click", () => {
      if (appState.role !== "resident") return;
      pickingIncidentLocation = true;
      closeModal("incidentRequestModal");
      document.querySelector('[data-tab="map"]')?.click();
      document.getElementById("incidentLocationStatus").textContent = "Select the issue location on the barangay map.";
    });
    document.getElementById("closeIncidentModalBtn")?.addEventListener("click", () => closeModal("incidentRequestModal"));
    document.getElementById("cancelIncidentModalBtn")?.addEventListener("click", () => closeModal("incidentRequestModal"));
    document.getElementById("blotterReportsTableBody")?.addEventListener("click", (event) => {
      if (appState.currentUser?.role !== "admin" || appState.role !== "admin") return;
      const editButton = event.target.closest(".incident-edit-btn");
      const deleteButton = event.target.closest(".incident-delete-btn");
      const incidentId = editButton?.dataset.incidentId || deleteButton?.dataset.incidentId;
      if (!incidentId) return;

      const incident = appState.data.incidents.find(item => item.id === incidentId);
      const canEdit = appState.currentUser?.role === "admin" && appState.role === "admin";
      if (!incident || !canEdit) return;

      if (editButton) {
        editingIncidentId = incident.id;
        document.getElementById("incidentCategoryInput").value = incident.category || "";
        document.getElementById("incidentPurokSelect").value = incident.purok || "Purok 1";
        document.getElementById("incidentRespondentFullName").value = incident.respondent
          || [incident.respondentFirstName, incident.respondentMiddleName, incident.respondentLastName].filter(Boolean).join(" ");
        document.getElementById("incidentDescriptionInput").value = incident.description || "";
        document.getElementById("incidentConfidentialInput").checked = Boolean(incident.confidential);
        document.getElementById("incidentLatitudeInput").value = incident.latitude || "";
        document.getElementById("incidentLongitudeInput").value = incident.longitude || "";
        document.getElementById("incidentLocationStatus").textContent = incident.latitude && incident.longitude
          ? `Location attached: ${incident.latitude}, ${incident.longitude}`
          : "Optional. Allow location access to attach your current GPS position.";
        document.getElementById("incidentStatusGroup").style.display = appState.role === "admin" ? "block" : "none";
        document.getElementById("incidentStatusSelect").value = incident.status || "Pending Review";
        document.getElementById("incidentModalTitle").innerHTML = '<i data-lucide="pencil"></i> Edit Blotter Report';
        document.getElementById("incidentSubmitBtn").innerHTML = '<i data-lucide="save"></i> Save Changes';
        openIncidentRequestModal();
        if (window.lucide) lucide.createIcons();
        return;
      }

      if (deleteButton) {
        pendingDeleteIncidentId = incident.id;
        document.getElementById("deleteIncidentDetails").textContent = `Report ${incident.caseNo} will be deleted. This action cannot be undone.`;
        openModal("deleteIncidentModal");
        if (window.lucide) lucide.createIcons();
      }
    });

    const closeDeleteWarning = () => {
      pendingDeleteIncidentId = null;
      closeModal("deleteIncidentModal");
    };
    document.getElementById("closeDeleteIncidentBtn")?.addEventListener("click", closeDeleteWarning);
    document.getElementById("cancelDeleteIncidentBtn")?.addEventListener("click", closeDeleteWarning);
    document.getElementById("confirmDeleteIncidentBtn")?.addEventListener("click", async () => {
      const incident = appState.data.incidents.find(item => item.id === pendingDeleteIncidentId);
      if (!incident || incident.complainantId !== appState.currentUser?.id) {
        closeDeleteWarning();
        return;
      }

      try {
        await deleteSharedRequest('incident', incident.id);
      } catch (error) {
        showAppAlert(error.message || 'The incident report could not be deleted.', 'error');
        return;
      }
      appState.data.incidents = appState.data.incidents.filter(item => item.id !== incident.id);
      appState.data.auditLogs.unshift({ action: `Deleted blotter request: ${incident.caseNo}`, time: "Just now" });
      await saveData();
      closeDeleteWarning();
      renderAll();
    });


    document.getElementById("openAddAnnounceModalBtn")?.addEventListener("click", openNewAnnouncementModal);
    document.getElementById("annCategory")?.addEventListener("change", syncAnnouncementCategoryField);
    document.getElementById("annDestination")?.addEventListener("change", syncAnnouncementDestinationField);
    document.getElementById("closeAnnounceModalBtn")?.addEventListener("click", closeAnnouncementEditor);
    document.getElementById("cancelAnnounceModalBtn")?.addEventListener("click", closeAnnouncementEditor);
    document.getElementById("closeAnnouncementDetailsBtn")?.addEventListener("click", () => closeModal("announcementDetailsModal"));
    document.getElementById("closeAnnouncementDetailsFooterBtn")?.addEventListener("click", () => closeModal("announcementDetailsModal"));
    document.getElementById("announcementDetailsModal")?.addEventListener("click", (event) => {
      if (event.target === document.getElementById("announcementDetailsModal")) {
        closeModal("announcementDetailsModal");
      }
    });

    document.getElementById("closeViewResidentBtn")?.addEventListener("click", () => closeModal("viewResidentModal"));
    document.getElementById("closeViewResidentFooterBtn")?.addEventListener("click", () => closeModal("viewResidentModal"));
    document.getElementById("deleteResidentBtn")?.addEventListener("click", async (e) => {
      if (appState.role !== "admin") return;
      const button = e.currentTarget;
      const residentId = button.dataset.id;
      const resident = appState.data.residents.find(r => r.id === residentId);
      if (!resident) return;
      const confirmed = await confirmAppAction({
        title: "Delete resident account?",
        message: `Permanently remove ${resident.fullName} (Resident ID: ${resident.id})? They will no longer be able to sign in. This action cannot be undone.`,
        confirmLabel: "Delete account",
        icon: "user-round-x"
      });
      if (!confirmed) return;

      if (resident.email) {
        button.disabled = true;
        try {
          await portalApiRequest('/api/residents?resource=resident-account', {
            method: 'DELETE',
            body: JSON.stringify({ residentId: resident.id })
          });
        } catch (error) {
          button.disabled = false;
          showAppAlert(error.message || 'The resident account could not be deleted.', 'error');
          return;
        }
      }

      deletedResidentIds.add(resident.id);
      appState.data.residents = appState.data.residents.filter(item => item.id !== resident.id);
      protectedResidentRecords = protectedResidentRecords.filter(item => item.id !== resident.id);
      residentAccountUpdates.delete(resident.id);
      appState.data.auditLogs.unshift({
        action: `Permanently removed resident account: ${resident.fullName} (${resident.id})`,
        time: "Just now"
      });
      await saveData();
      closeModal("viewResidentModal");
      renderAll();
    });

    document.getElementById("closePrintModalBtn")?.addEventListener("click", () => closeModal("printCertificateModal"));
    document.getElementById("triggerPrintBtn")?.addEventListener("click", () => window.print());

    document.getElementById("openCapstoneModalBtn")?.addEventListener("click", () => {
      document.querySelector('[data-tab="capstone"]')?.click();
    });

    // Form Submit Handlers
    setupFormSubmissions();
  }

  function setupFormSubmissions() {
    function extractResidentIdFromQr(rawValue) {
      const cleaned = String(rawValue || '').trim();
      if (!cleaned) return '';
      try {
        const payload = JSON.parse(cleaned);
        if (payload && typeof payload === 'object') {
          const parsedId = payload.residentId || payload.id || payload.resident_id;
          if (parsedId) return String(parsedId).trim();
        }
      } catch {}
      const idMatch = cleaned.match(/RES-\d{4}-\d+/i);
      if (idMatch) return idMatch[0].toUpperCase();
      return cleaned;
    }

    async function processReliefClaim(rawQrValue, sourceLabel = 'Manual') {
      const qrInputEl = document.getElementById('reliefQrInput');
      const programInputEl = document.getElementById('reliefProgramInput');
      const result = document.getElementById('reliefClaimResult');
      if (!result) return false;

      const input = String(rawQrValue ?? qrInputEl?.value ?? '').trim();
      const program = String(programInputEl?.value || 'Emergency Food Pack').trim() || 'Emergency Food Pack';
      const residentId = extractResidentIdFromQr(input);
      const resident = (appState.data.residents || []).find(
        item => String(item.id || '').trim().toLowerCase() === residentId.toLowerCase()
      );

      if (!resident) {
        result.className = 'relief-claim-result error';
        result.textContent = `Resident QR ID "${residentId || input}" could not be verified in the Barangay Mercedes registry.`;
        return false;
      }

      if (!appState.data.distributionClaims) appState.data.distributionClaims = [];
      const duplicate = appState.data.distributionClaims.find(
        claim => String(claim.residentId || '').toLowerCase() === String(resident.id || '').toLowerCase()
          && String(claim.program || '').toLowerCase() === program.toLowerCase()
      );
      if (duplicate) {
        result.className = 'relief-claim-result error';
        result.textContent = `Already Claimed: ${resident.fullName} (${resident.id}) already claimed "${program}" on ${duplicate.time}.`;
        return false;
      }

      let claim;
      try {
        const response = await portalApiRequest('/api/portal-records?operation=distribution-claim', {
          method: 'POST',
          body: JSON.stringify({ residentId: resident.id, program, method: sourceLabel })
        });
        claim = response.claim;
        if (!claim?.id) throw new Error('The saved claim response was incomplete. Refresh the ledger before continuing.');
      } catch (error) {
        result.className = 'relief-claim-result error';
        result.textContent = error.message || 'The distribution claim could not be saved to the shared database.';
        return false;
      }

      appState.data.distributionClaims = [
        claim,
        ...(appState.data.distributionClaims || []).filter(existing =>
          existing.id !== claim.id
          && !(String(existing.residentId || '').toLowerCase() === String(claim.residentId || '').toLowerCase()
            && String(existing.program || '').toLowerCase() === String(claim.program || '').toLowerCase())
        )
      ];
      addAuditLog(`Relief distribution recorded (${sourceLabel}): ${resident.fullName} (${resident.id}) — ${program} [Already Claimed]`);
      if (qrInputEl) qrInputEl.value = '';
      if (programInputEl) programInputEl.value = program;
      renderReliefDistribution();

      result.className = 'relief-claim-result success';
      result.textContent = `Recorded as Already Claimed: ${resident.fullName} (${resident.id}) for "${program}".`;
      return true;
    }

    document.getElementById('reliefClaimForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      await processReliefClaim(document.getElementById('reliefQrInput')?.value, 'Manual Entry');
    });

    document.getElementById('reliefQrScanBtn')?.addEventListener('click', () => {
      document.getElementById('reliefQrImageInput')?.click();
    });

    document.getElementById('reliefQrCameraBtn')?.addEventListener('click', async () => {
      const panel = document.getElementById('reliefQrCameraPanel');
      const video = document.getElementById('reliefQrVideo');
      const status = document.getElementById('reliefCameraStatus');
      const result = document.getElementById('reliefClaimResult');
      if (!panel || !video || !status || !result) return;

      stopReliefQrCamera();
      panel.classList.remove('hidden');
      panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
      status.textContent = 'Opening camera... Please allow camera permission if prompted.';

      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        status.textContent = 'Camera access requires HTTPS or localhost and a supported browser. Choose a QR image or enter the Resident ID manually.';
        result.className = 'relief-claim-result error';
        result.textContent = status.textContent;
        return;
      }

      const requestId = ++reliefQrCameraRequestId;
      let activeStream = null;
      let handled = false;

      const handleDecodedQr = async decodedText => {
        if (handled || requestId !== reliefQrCameraRequestId) return;
        const payload = String(decodedText || '').trim();
        if (!payload) return;
        handled = true;

        const qrInput = document.getElementById('reliefQrInput');
        if (qrInput) qrInput.value = payload;
        status.textContent = 'Resident QR ID detected! Recording claim...';
        stopReliefQrCamera();
        await processReliefClaim(payload, 'QR Camera Scan');
      };

      try {
        try {
          activeStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
          });
        } catch {
          activeStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (requestId !== reliefQrCameraRequestId) {
          activeStream.getTracks().forEach(track => track.stop());
          return;
        }

        video.srcObject = activeStream;
        video.setAttribute('playsinline', 'true');
        await video.play();
        status.textContent = "Camera active — point at the resident's Digital QR ID to automatically record their claim.";

        const { BrowserQRCodeReader } = await import('@zxing/browser');
        if (requestId !== reliefQrCameraRequestId) {
          activeStream.getTracks().forEach(track => track.stop());
          return;
        }

        const reader = new BrowserQRCodeReader();
        const controls = await reader.decodeFromStream(activeStream, video, code => {
          if (!code || handled || requestId !== reliefQrCameraRequestId) return;
          void handleDecodedQr(code.getText());
        });

        // Also run native BarcodeDetector in parallel when available for faster mobile/desktop detection
        let nativeLoopActive = true;
        if ('BarcodeDetector' in window) {
          try {
            const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
            const scanNativeFrame = async () => {
              if (!nativeLoopActive || handled || requestId !== reliefQrCameraRequestId) return;
              if (video.readyState >= 2) {
                try {
                  const barcodes = await detector.detect(video);
                  if (barcodes.length > 0 && barcodes[0].rawValue) {
                    handleDecodedQr(barcodes[0].rawValue);
                    return;
                  }
                } catch {}
              }
              requestAnimationFrame(scanNativeFrame);
            };
            requestAnimationFrame(scanNativeFrame);
          } catch {}
        }

        const stopAll = () => {
          nativeLoopActive = false;
          try { controls?.stop(); } catch {}
          activeStream?.getTracks().forEach(track => track.stop());
        };

        if (requestId !== reliefQrCameraRequestId) {
          stopAll();
        } else {
          reliefQrScannerControls = { stop: stopAll };
        }
      } catch (error) {
        if (activeStream) activeStream.getTracks().forEach(track => track.stop());
        if (requestId !== reliefQrCameraRequestId) return;
        stopReliefQrCamera();
        panel.classList.remove('hidden');
        status.textContent = error.name === 'NotAllowedError' || error.name === 'SecurityError'
          ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
          : error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError'
            ? 'No camera was found on this device.'
            : 'Could not start the camera. Choose a QR image or enter the Resident ID manually.';
        result.className = 'relief-claim-result error';
        result.textContent = status.textContent;
        console.error('Relief QR camera scan failed:', error);
      }
    });

    document.getElementById('stopReliefQrCameraBtn')?.addEventListener('click', stopReliefQrCamera);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopReliefQrCamera();
    });
    document.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const tabButton = event.target.closest('[data-tab]');
      if (tabButton && tabButton.dataset.tab !== 'relief-distribution') {
        stopReliefQrCamera();
      }
    });

    document.getElementById('reliefQrImageInput')?.addEventListener('change', async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      const result = document.getElementById('reliefClaimResult');
      const imageUrl = URL.createObjectURL(file);
      try {
        const { BrowserQRCodeReader } = await import('@zxing/browser');
        const reader = new BrowserQRCodeReader();
        const code = await reader.decodeFromImageUrl(imageUrl);
        const payload = code.getText().trim();
        document.getElementById('reliefQrInput').value = payload;
        await processReliefClaim(payload, 'QR Image Scan');
      } catch (error) {
        console.error('Relief QR image scan failed:', error);
        result.className = 'relief-claim-result error';
        result.textContent = 'Could not read a resident QR from the image.';
      } finally {
        URL.revokeObjectURL(imageUrl);
        event.target.value = '';
      }
    });

    document.getElementById('budgetProposalList')?.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const detailsButton = event.target.closest('.budget-details-btn');
      if (detailsButton) {
        if (appState.role === "resident") openBudgetProposalDetails(detailsButton.dataset.proposalId);
        return;
      }

      const voteButton = event.target.closest('.budget-vote-btn');
      if (!voteButton || !appState.currentUser?.id) return;
      const proposal = (appState.data.budgetProposals || []).find(item => item.id === voteButton.dataset.proposalId);
      if (!proposal) return;
      proposal.votedBy = proposal.votedBy || [];
      if (proposal.votedBy.includes(appState.currentUser.id)) return;
      proposal.votedBy.push(appState.currentUser.id);
      proposal.votes = (proposal.votes || 0) + 1;
      saveData();
      renderBudgetProposals();
    });

    document.getElementById('closeBudgetProposalDetailsBtn')?.addEventListener('click', () => closeModal('budgetProposalDetailsModal'));
    document.getElementById('closeBudgetProposalDetailsFooterBtn')?.addEventListener('click', () => closeModal('budgetProposalDetailsModal'));
    document.getElementById('budgetProposalDetailsModal')?.addEventListener('click', event => {
      if (event.target === document.getElementById('budgetProposalDetailsModal')) {
        closeModal('budgetProposalDetailsModal');
      }
    });

    document.getElementById('budgetProposalList')?.addEventListener('submit', event => {
      const form = event.target.closest('.budget-feedback-form');
      if (!form || !appState.currentUser?.id) return;
      event.preventDefault();
      const feedback = form.elements.feedback.value.trim();
      if (!feedback) return;
      const proposal = (appState.data.budgetProposals || []).find(item => item.id === form.dataset.proposalId);
      if (!proposal) return;
      proposal.feedback = proposal.feedback || [];
      proposal.feedback.push({ residentId: appState.currentUser.id, text: feedback, date: new Date().toISOString().split('T')[0] });
      saveData();
      form.reset();
      showAppAlert('Your planning feedback was submitted.', "success");
    });

    document.getElementById('youthRegistryForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      await databaseRestorePromise;
      const resident = appState.data.residents.find(item => item.id === appState.currentUser?.id);
      const age = resident ? (resident.age ?? calculateAge(resident.dob)) : 0;
      if (!resident || age < 15 || age > 30) {
        showAppAlert('The SK Youth & Skills Registry is available to residents ages 15 to 30.', "warning");
        return;
      }
      const status = document.getElementById('youthRegistryStatus');
      if (status) status.textContent = 'Submitting your application...';
      try {
        const result = await portalApiRequest('/api/youth-registry', {
          method: 'POST',
          body: JSON.stringify({
            education: document.getElementById('youthEducationInput').value,
            employment: document.getElementById('youthEmploymentInput').value,
            skills: document.getElementById('youthSkillsInput').value.trim(),
            consent: document.getElementById('youthOpportunityConsent').checked
          })
        });
        if (!appState.data.youthRegistry) appState.data.youthRegistry = {};
        appState.data.youthRegistry[resident.id] = result.profile;
        await saveData();
        renderYouthRegistry();
        if (status) status.textContent = 'Application submitted to the SK office. You can update and resubmit it anytime.';
        showAppAlert('Your SK Youth & Skills application was submitted successfully.', 'success');
      } catch (error) {
        if (status) status.textContent = '';
        showAppAlert(error.message || 'Could not submit your youth application. Please try again later.', 'error');
      }
    });

    document.getElementById('businessPermitForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const resident = appState.data.residents.find(item => item.id === appState.currentUser?.id);
      if (!resident) {
        showAppAlert('Please sign in with a registered resident account before applying.', "warning");
        return;
      }
      const sanitaryPhoto = document.getElementById('businessSanitaryPhotoInput').files?.[0]?.name || 'Not provided';
      const structuralPhoto = document.getElementById('businessStructuralPhotoInput').files?.[0]?.name || 'Not provided';
      const businessName = document.getElementById('businessNameInput').value.trim();
      const newDoc = {
        id: `DOC-2026-BIZ-${Date.now()}`,
        controlNo: `BIZ-2026-${String((appState.data.documents || []).length + 1).padStart(4, '0')}`,
        applicantName: resident.fullName,
        requesterId: resident.id,
        purok: resident.purok,
        docType: 'Barangay Business Clearance',
        purpose: 'Business permit endorsement',
        dateRequested: new Date().toISOString().split('T')[0],
        feeStatus: 'Pending Payment',
        status: 'Pending',
        orNo: 'N/A',
        businessApplication: {
          businessName,
          businessType: document.getElementById('businessTypeInput').value.trim(),
          address: document.getElementById('businessAddressInput').value.trim(),
          sanitaryPhoto,
          structuralPhoto,
          endorsementStatus: 'For barangay review'
        }
      };
      try {
        Object.assign(newDoc, await submitSharedRequest('document', newDoc));
      } catch (error) {
        showAppAlert(error.message || 'The business endorsement could not be sent to barangay staff.', 'error');
        return;
      }
      appState.data.documents.unshift(newDoc);
      await saveData();
      addNotification('Business Endorsement Submitted', `${businessName} is queued for barangay review.`, 'info', 'business-portal', 'store', resident.id);
      showAppAlert('Your business endorsement request was sent to barangay staff.', 'success');
      event.currentTarget.reset();
      renderAll();
    });

    // 1. Add Resident Form
    document.getElementById("residentForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await databaseRestorePromise;
      const nameFields = readNameParts("res");
      const name = nameFields.fullName;
      const purok = document.getElementById("resPurok").value;
      const hh = document.getElementById("resHouseholdNo").value;
      const dob = document.getElementById("resDob").value;
      const gender = document.getElementById("resGender").value;
      const civil = document.getElementById("resCivilStatus").value;
      const contact = document.getElementById("resContact").value;
      const occ = document.getElementById("resOccupation").value;
      const voter = document.getElementById("resVoterStatus").value;

      const tags = [];
      if (document.getElementById("tagSenior").checked) tags.push("Senior Citizen");
      if (document.getElementById("tagPwd").checked) tags.push("PWD");
      if (document.getElementById("tagSoloParent").checked) tags.push("Solo Parent");
      if (document.getElementById("tagHeadOfFamily").checked) tags.push("Head of Family");
      if (document.getElementById("tagYouth").checked) tags.push("Youth / SK");

      const newRes = {
        id: getNextResidentId(),
        fullName: name,
        firstName: nameFields.firstName,
        middleName: nameFields.middleName,
        lastName: nameFields.lastName,
        purok,
        householdNo: hh,
        dob,
        age: calculateAge(dob),
        gender,
        civilStatus: civil,
        contact,
        occupation: occ,
        voterStatus: voter,
        tags,
        dateRegistered: new Date().toISOString().split("T")[0]
      };

      appState.data.residents.unshift(newRes);
      appState.data.auditLogs.unshift({
        action: `Registered new resident: ${name} (${purok})`,
        time: "Just now"
      });

      const savedToDatabase = await saveData();
      if (!savedToDatabase) return;
      renderAll();
      closeModal("residentModal");
      document.getElementById("residentForm").reset();
    });

    // 2. Document Request Form
    const residentDocForm = document.getElementById("residentDocRequestForm");
    const legacyDocForm = document.getElementById("docRequestForm");
    const docForm = residentDocForm || legacyDocForm;
    if (docForm) {
      docForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const applicant = appState.currentUser?.fullName || "Guest / Unregistered Resident";
        const nameFields = readNameParts(residentDocForm ? "residentDoc" : "doc");
        const fullName = nameFields.fullName;
        const address = (document.getElementById("residentDocAddressInput") || document.getElementById("docAddressInput")).value;
        const age = (document.getElementById("residentDocAgeInput") || document.getElementById("docAgeInput")).value;
        const dateOfBirth = (document.getElementById("residentDocDobInput") || document.getElementById("docDobInput")).value;
        const civilStatus = (document.getElementById("residentDocCivilStatusSelect") || document.getElementById("docCivilStatusSelect")).value;
        const nationality = (document.getElementById("residentDocNationalityInput") || document.getElementById("docNationalityInput")).value;
        const docType = (document.getElementById("residentDocTypeSelect") || document.getElementById("docTypeSelect")).value;
        const purpose = (document.getElementById("residentDocPurposeInput") || document.getElementById("docPurposeInput")).value;
        const governmentIdDetails = (document.getElementById("residentDocGovernmentIdInput") || document.getElementById("docGovernmentIdInput")).value.trim();
        const governmentIdType = residentDocForm
          ? document.getElementById("residentDocGovernmentIdTypeSelect")?.value || ""
          : "";
        const governmentId = [governmentIdType, governmentIdDetails].filter(Boolean).join(" - ");
        const urgency = (document.getElementById("residentDocUrgencySelect") || document.getElementById("docUrgencySelect")).value;

        const newDoc = {
          id: "DOC-2026-00" + (appState.data.documents.length + 1),
          controlNo: "BMC-2026-00" + (45 + appState.data.documents.length),
          applicantName: applicant,
          requesterId: appState.currentUser?.id || null,
          applicantDetails: {
            fullName,
            firstName: nameFields.firstName,
            middleName: nameFields.middleName,
            lastName: nameFields.lastName,
            address,
            age,
            dateOfBirth,
            civilStatus,
            nationality,
            governmentId: governmentId || "N/A",
            governmentIdType: governmentIdType || "N/A"
          },
          purok: address,
          docType,
          purpose,
          dateRequested: new Date().toISOString().split("T")[0],
          urgency,
          feeStatus: docType.includes("Indigency") ? "Waived" : "Pending Payment",
          status: "Pending",
          orNo: "N/A",
        };

        try {
          Object.assign(newDoc, await submitSharedRequest('document', newDoc));
        } catch (error) {
          showAppAlert(error.message || 'Your document request could not be sent to barangay staff.', 'error');
          return;
        }
        appState.data.documents.unshift(newDoc);
        appState.data.auditLogs.unshift({
          action: `Requested ${docType} for ${applicant}`,
          time: "Just now"
        });
        addNotification("New Document Request", `Request for ${docType} submitted for ${applicant}.`, "info", "requests", "file-text", "admin");
        addNotification(
          "Certificate Request Submitted",
          `Your ${docType} request was submitted successfully and is awaiting review.`,
          "success",
          "request-documents",
          "file-check",
          appState.currentUser.id
        );

        await saveData();
        showAppAlert('Your document request was sent to barangay staff.', 'success');
        renderAll();
        if (legacyDocForm) closeModal("docRequestModal");
        docForm.reset();
        document.querySelector('[data-tab="overview"]')?.click();
      });
    }

    // 3. Blotter Request Form
    document.getElementById("incidentRequestForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const editingIncident = editingIncidentId
        ? appState.data.incidents.find(item => item.id === editingIncidentId)
        : null;

      if (editingIncident && (appState.currentUser?.role !== "admin" || appState.role !== "admin")) {
        editingIncidentId = null;
        showAppAlert("Only staff or administrators can edit blotter and incident reports.", "error");
        closeModal("incidentRequestModal");
        return;
      }

      if (!editingIncident && (appState.role !== "resident" || !appState.currentUser?.id)) {
        showAppAlert("Only registered residents can submit a blotter or incident report.", "error");
        closeModal("incidentRequestModal");
        return;
      }

      const complainant = appState.currentUser?.fullName || "Guest / Unregistered Resident";
      const respondentFullName = normalizeNamePart(document.getElementById("incidentRespondentFullName").value);

      if (editingIncident) {
        const previousIncident = JSON.parse(JSON.stringify(editingIncident));
        editingIncident.category = document.getElementById("incidentCategoryInput").value;
        editingIncident.purok = document.getElementById("incidentPurokSelect").value;
        editingIncident.respondent = respondentFullName;
        editingIncident.description = document.getElementById("incidentDescriptionInput").value;
        editingIncident.confidential = document.getElementById("incidentConfidentialInput").checked;
        editingIncident.latitude = document.getElementById("incidentLatitudeInput").value || null;
        editingIncident.longitude = document.getElementById("incidentLongitudeInput").value || null;
        if (appState.role === "admin") {
          editingIncident.status = document.getElementById("incidentStatusSelect").value;
        }
        if (!await saveCloudRequest('incident', editingIncident, previousIncident)) return;
        appState.data.auditLogs.unshift({ action: `Updated blotter request: ${editingIncident.caseNo}`, time: "Just now" });
        editingIncidentId = null;
        await saveData();
        renderAll();
        closeModal("incidentRequestModal");
        document.getElementById("incidentRequestForm").reset();
        return;
      }

      const incident = {
        id: "INC-2026-00" + (appState.data.incidents.length + 1),
        caseNo: "BLT-2026-00" + (appState.data.incidents.length + 1),
        complainant,
        complainantId: appState.currentUser?.id || null,
        respondent: respondentFullName,
        category: document.getElementById("incidentCategoryInput").value,
        purok: document.getElementById("incidentPurokSelect").value,
        description: document.getElementById("incidentDescriptionInput").value,
        confidential: document.getElementById("incidentConfidentialInput").checked,
        latitude: document.getElementById("incidentLatitudeInput").value || null,
        longitude: document.getElementById("incidentLongitudeInput").value || null,
        dateFiled: new Date().toISOString().split("T")[0],
        status: "Pending Review"
      };

      try {
        Object.assign(incident, await submitSharedRequest('incident', incident));
      } catch (error) {
        showAppAlert(error.message || 'Your incident report could not be sent to barangay staff.', 'error');
        return;
      }
      appState.data.incidents.unshift(incident);
      appState.data.auditLogs.unshift({
        action: `Submitted blotter request: ${incident.caseNo}`,
        time: "Just now"
      });
      addNotification("New Blotter Request", `${incident.caseNo} requires review.`, "warning", "incidents", "scale", "admin");
      const incidentCategory = incident.category.toLowerCase();
      const isIncidentReport = /incident|emergency|sos|outage|flood|disturbance/.test(incidentCategory);
      addNotification(
        isIncidentReport ? "Successfully Reported an Incident" : "Successfully Requested a Blotter",
        isIncidentReport
          ? `Your incident report ${incident.caseNo} was successfully reported and is awaiting review.`
          : `Your blotter request ${incident.caseNo} was successfully submitted and is awaiting review.`,
        "success",
        "blotter-reports",
        "check-circle-2",
        incident.complainantId
      );

      await saveData();
      renderAll();
      const incidentForm = document.getElementById("incidentRequestForm");
      incidentForm.reset();
      document.getElementById("incidentLocationStatus").textContent =
        "Optional. Allow location access to attach your current GPS position.";
      if (appState.role === "resident") {
        openIncidentRequestInline();
        showToast(
          isIncidentReport ? "Incident report submitted" : "Blotter request submitted",
          `${incident.caseNo} was submitted successfully. The form is ready for another report.`,
          "success"
        );
      } else {
        closeModal("incidentRequestModal");
      }
    });

    // 4. Announcement Form
    document.getElementById("announceForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (appState.role !== "admin" || appState.currentUser?.role !== "admin") {
        showAppAlert("Only administrators can manage announcements.", "error");
        return;
      }

      const title = document.getElementById("annTitle").value;
      const selectedCategory = document.getElementById("annCategory").value;
      const otherCategory = document.getElementById("annOtherCategory").value.trim();
      const category = selectedCategory === "Other" ? otherCategory : selectedCategory;
      if (!category) {
        showAppAlert("Please specify the announcement category.", "error");
        document.getElementById("annOtherCategory").focus();
        return;
      }
      const target = document.getElementById("annTarget").value;
      const destination = document.getElementById("annDestination").value;
      const content = document.getElementById("annContent").value;
      const pinned = document.getElementById("annPinned").checked;
      const targetAudience = destination === "public-ledger"
        ? "All Residents of Brgy. Mercedes"
        : target || "All Residents of Brgy. Mercedes";
      const existingAnnouncement = editingAnnouncementId
        ? appState.data.announcements.find(item => item.id === editingAnnouncementId)
        : null;

      if (editingAnnouncementId && !existingAnnouncement) {
        closeAnnouncementEditor();
        showAppAlert("This announcement could not be found. Refresh the page and try again.", "error");
        return;
      }

      if (existingAnnouncement) {
        const updatedAnnouncement = {
          ...existingAnnouncement,
          title,
          category,
          destination,
          target: targetAudience,
          pinned,
          content
        };
        try {
          Object.assign(existingAnnouncement, await saveSharedAnnouncement(updatedAnnouncement, false));
        } catch (error) {
          showAppAlert(error.message || 'The announcement could not be saved. Please try again.', 'error');
          return;
        }
        appState.data.auditLogs.unshift({ action: `Updated bulletin: ${title}`, time: "Just now" });
        addNotification(
          "Barangay Bulletin Updated",
          title,
          "info",
          destination === "public-ledger" ? "public-ledger" : "announcements",
          "megaphone",
          "all"
        );
      } else {
        const newAnnouncement = {
          title,
          category,
          destination,
          target: targetAudience,
          date: new Date().toISOString().split("T")[0],
          pinned,
          content
        };
        let savedAnnouncement;
        try {
          savedAnnouncement = await saveSharedAnnouncement(newAnnouncement, true);
        } catch (error) {
          showAppAlert(error.message || 'The announcement could not be published. Please try again.', 'error');
          return;
        }
        appState.data.announcements.unshift(savedAnnouncement);
        appState.data.auditLogs.unshift({ action: `Broadcasted bulletin: ${title}`, time: "Just now" });
        addNotification(
          "Barangay Bulletin Released",
          title,
          "urgent",
          destination === "public-ledger" ? "public-ledger" : "announcements",
          "megaphone",
          "all"
        );
      }

      saveData();
      renderAll();
      closeAnnouncementEditor();
    });

    // 5. Header Auth Action Buttons & User Account Dropdown
    const userAccountDropdown = document.getElementById("userAccountDropdown");

    document.getElementById("userProfileBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      userAccountDropdown?.classList.toggle("hidden");
    });

    userAccountDropdown?.addEventListener("click", (e) => {
      e.stopPropagation();
    });

    document.addEventListener("click", () => {
      userAccountDropdown?.classList.add("hidden");
    });

    document.getElementById("userMenuProfileBtn")?.addEventListener("click", () => {
      userAccountDropdown?.classList.add("hidden");
      if (appState.role !== "resident") return;
      const profilePane = document.getElementById("tab-profile");
      if (!profilePane) return;

      appState.activeTab = "profile";
      localStorage.setItem("bms_active_tab", "profile");
      document.querySelectorAll(".nav-link").forEach(link => link.classList.remove("active"));
      document.querySelectorAll(".tab-pane").forEach(pane => pane.classList.remove("active"));
      profilePane.classList.add("active");
      updateResidentClearanceScrollButton();
      updateBudgetMonitoringScrollButton();
      closeMobileSidebar();
    });

    document.getElementById("userLogoutBtn")?.addEventListener("click", () => {
      userAccountDropdown?.classList.add("hidden");
      handleLogout();
    });

    document.getElementById('adminConsoleScrollBtn')?.addEventListener('click', () => {
      const btn = document.getElementById('adminConsoleScrollBtn');
      if (!btn) return;
      const scrollContainer = getConsoleScrollContainer();
      if (!scrollContainer) return;
      const isNearBottom = scrollContainer.scrollTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 24;
      scrollContainer.scrollTo({
        top: isNearBottom ? 0 : scrollContainer.scrollHeight,
        behavior: 'smooth'
      });
      setTimeout(updateConsoleScrollButton, 250);
    });

    document.getElementById('staffConsoleScrollBtn')?.addEventListener('click', () => {
      const body = document.querySelector('#staffConsoleModal .sc-simple-body');
      if (!body) return;

      const isNearBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 24;
      body.scrollTo({
        top: isNearBottom ? 0 : body.scrollHeight,
        behavior: 'smooth'
      });
    });

    document.getElementById('residentClearanceScrollBtn')?.addEventListener('click', () => {
      const mainContent = document.querySelector('.main-content');
      if (!mainContent) return;

      const scrollContainer = mainContent.scrollHeight > mainContent.clientHeight + 1
        ? mainContent
        : document.scrollingElement;
      if (!scrollContainer) return;

      const isNearBottom = scrollContainer.scrollTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 24;
      scrollContainer.scrollTo({
        top: isNearBottom ? 0 : scrollContainer.scrollHeight,
        behavior: 'smooth'
      });
    });

    document.getElementById('budgetMonitoringScrollBtn')?.addEventListener('click', () => {
      const scrollContainer = document.getElementById('tab-budget-monitoring');
      if (!scrollContainer) return;

      const isNearBottom = scrollContainer.scrollTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 24;
      scrollContainer.scrollTo({
        top: isNearBottom ? 0 : scrollContainer.scrollHeight,
        behavior: 'smooth'
      });
      setTimeout(updateBudgetMonitoringScrollButton, 250);
    });

    document.querySelector('#staffConsoleModal .sc-simple-body')?.addEventListener(
      'scroll',
      updateStaffConsoleScrollButton,
      { passive: true }
    );
    document.querySelector('.main-content')?.addEventListener(
      'scroll',
      updateResidentClearanceScrollButton,
      { passive: true }
    );
    document.querySelector('.main-content')?.addEventListener(
      'scroll',
      updateConsoleScrollButton,
      { passive: true }
    );
    document.getElementById('tab-budget-monitoring')?.addEventListener(
      'scroll',
      updateBudgetMonitoringScrollButton,
      { passive: true }
    );
    window.addEventListener('scroll', updateConsoleScrollButton, { passive: true });
    window.addEventListener('resize', updateConsoleScrollButton);
    window.addEventListener('resize', updateStaffConsoleScrollButton);
    window.addEventListener('resize', updateResidentClearanceScrollButton);
    window.addEventListener('resize', updateBudgetMonitoringScrollButton);
    window.addEventListener('scroll', updateResidentClearanceScrollButton, { passive: true });
    window.addEventListener('scroll', updateBudgetMonitoringScrollButton, { passive: true });

    // 7. Auth Modal Navigation Controls
    document.getElementById("closeAuthModalBtn")?.addEventListener("click", closeAuthModal);

    document.querySelectorAll(".auth-tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        switchAuthTab(btn.dataset.authTab);
      });
    });

    document.querySelectorAll(".auth-role-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        switchAuthRole(btn.dataset.authRole);
      });
    });

    // Prompt Switcher Buttons
    document.getElementById("switchToResRegister")?.addEventListener("click", () => {
      switchAuthTab("register");
      switchAuthRole("resident");
    });

    document.getElementById("switchToResLogin")?.addEventListener("click", () => {
      switchAuthTab("login");
      switchAuthRole("resident");
    });

    // Removed: switchToStaffRegister and switchToStaffLogin (staff now uses dedicated modal)

    // Resident Login Form Submit
    document.getElementById("residentLoginForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const id = document.getElementById("resLoginId").value;
      const pass = document.getElementById("resLoginPass").value;
      const rememberMe = document.getElementById("resRememberMe")?.checked ?? false;
      handleResidentLogin(id, pass, rememberMe);
    });

    // Staff Login Form Submit (legacy modal panel - kept for compatibility)
    document.getElementById("staffLoginForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = document.getElementById("staffLoginEmail").value;
      const pos = document.getElementById("staffLoginPosition").value;
      const pass = document.getElementById("staffLoginPass").value;
      handleStaffLogin(email, pos, pass, 'authModal');
    });

    // Staff Console Modal Login Form Submit
    document.getElementById("staffConsoleLoginForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = document.getElementById("scStaffEmail").value;
      const pos = document.getElementById("scStaffPosition").value;
      const pass = document.getElementById("scStaffPass").value;
      handleStaffLogin(email, pos, pass, 'staffConsoleModal');
    });

    // Staff Console Modal Close Button
    document.getElementById("closeStaffConsoleBtn")?.addEventListener("click", () => {
      document.getElementById("staffConsoleModal")?.classList.add("hidden");
      updateConsoleScrollButton();
    });

    // Staff Console Modal Backdrop Click to Close
    document.getElementById("staffConsoleModal")?.addEventListener("click", (e) => {
      if (e.target === document.getElementById("staffConsoleModal")) {
        document.getElementById("staffConsoleModal")?.classList.add("hidden");
        updateConsoleScrollButton();
        updateStaffConsoleScrollButton();
      }
    });

    // Resident Registration Form Submit
    document.getElementById("residentRegisterForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const nameFields = readNameParts("regRes");
      const username = document.getElementById("regResUsername").value;
      const purok = document.getElementById("regResPurok").value;
      const dob = document.getElementById("regResDob").value;
      const gender = document.getElementById("regResGender").value;
      const civil = document.getElementById("regResCivil").value;
      const contact = document.getElementById("regResContact").value;
      const email = document.getElementById("regResEmail").value;
      const occupation = document.getElementById("regResOccupation").value;
      const voter = document.getElementById("regResVoter").value;
      const password = document.getElementById("regResPass").value;
      const confirmPassword = document.getElementById("regResPassConfirm").value;

      const sectors = Array.from(document.querySelectorAll('input[name="regSector"]:checked')).map(cb => cb.value);

      await runResidentRegistrationSubmission({
        ...nameFields, username, purok, dob, gender, civil, contact, email, occupation, voter, sectors, password, confirmPassword
      }, e.currentTarget);
    });

    // 8. Full-Page Auth Landing Screen Navigation & Event Handlers
    document.getElementById("navToFrontPage")?.addEventListener("click", () => {
      switchLandingPage("front");
    });

    document.getElementById("navToRegisterPage")?.addEventListener("click", () => {
      switchLandingPage("register");
    });

    document.getElementById("navToLoginPage")?.addEventListener("click", () => {
      switchLandingPage("login");
    });

    // Front Page Hero Action Buttons
    document.getElementById("btnFrontRegister")?.addEventListener("click", () => {
      switchLandingPage("register");
    });

    document.getElementById("btnFrontLogin")?.addEventListener("click", () => {
      switchLandingPage("login");
    });

    // Back to Front Page Buttons from Registration and Login
    document.getElementById("btnBackToFrontFromReg")?.addEventListener("click", () => {
      switchLandingPage("front");
    });

    document.getElementById("btnBackToFrontFromLogin")?.addEventListener("click", () => {
      switchLandingPage("front");
    });

    document.getElementById("linkToLoginPage")?.addEventListener("click", () => {
      switchLandingPage("login");
    });

    document.getElementById("linkToRegisterPage")?.addEventListener("click", () => {
      switchLandingPage("register");
    });

    document.getElementById("loginErrorRegisterBtn")?.addEventListener("click", () => {
      switchLandingPage("register");
    });

    document.getElementById("modalLoginErrorRegisterBtn")?.addEventListener("click", () => {
      switchAuthTab("register");
      switchAuthRole("resident");
    });

    // Clicking the system logo opens the Staff Console login modal
    function openStaffConsole(e) {
      if (e) e.preventDefault();
      const scModal = document.getElementById("staffConsoleModal");
      if (scModal) {
        openModal("staffConsoleModal");
        if (scModal.classList.contains("hidden")) return;
        if (window.lucide) lucide.createIcons();
        updateConsoleScrollButton();
        updateStaffConsoleScrollButton();
        document.getElementById("scStaffEmail")?.focus();
      }
    }

    window.openStaffConsoleModal = function() {
      openStaffConsole();
    };

    document.addEventListener("click", (e) => {
      const brandLogo = e.target instanceof Element
        ? e.target.closest("#brandLogoBtn, #mainHeaderBrandLogo")
        : null;
      if (!brandLogo || brandLogo.id === "mainHeaderBrandLogo" && appState.role === "resident") return;
      openStaffConsole(e);
    }, true);

    // Full-Page Resident Registration Form Submit
    document.getElementById("fullResidentRegisterForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const nameFields = readNameParts("fullRegRes");
      const username = document.getElementById("fullRegResUsername").value;
      const purok = document.getElementById("fullRegResPurok").value;
      const dob = document.getElementById("fullRegResDob").value;
      const gender = document.getElementById("fullRegResGender").value;
      const civil = document.getElementById("fullRegResCivil").value;
      const contact = document.getElementById("fullRegResContact").value;
      const email = document.getElementById("fullRegResEmail").value;
      const occupation = document.getElementById("fullRegResOccupation").value;
      const voter = document.getElementById("fullRegResVoter").value;
      const password = document.getElementById("fullRegResPass").value;
      const confirmPassword = document.getElementById("fullRegResPassConfirm").value;

      const sectors = Array.from(document.querySelectorAll('input[name="fullRegSector"]:checked')).map(cb => cb.value);

      await handleResidentRegistration({
        ...nameFields, username, purok, dob, gender, civil, contact, email, occupation, voter, sectors, password, confirmPassword
      }, e.currentTarget);
    });

    // Full-Page Resident Login Form Submit
    document.getElementById("fullResidentLoginForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const id = document.getElementById("fullResLoginId").value;
      const pass = document.getElementById("fullResLoginPass").value;
      const rememberMe = document.getElementById("fullResRememberMe")?.checked ?? false;
      handleResidentLogin(id, pass, rememberMe);
    });

    [document.getElementById("fullResRememberMe"), document.getElementById("resRememberMe")].forEach((checkbox) => {
      if (!checkbox) return;
      checkbox.checked = getRememberMePreference();
      checkbox.addEventListener("change", () => {
        localStorage.setItem("bms_remember_me", String(checkbox.checked));
        if (!checkbox.checked) {
          localStorage.removeItem("bms_current_user");
          localStorage.removeItem("bms_last_logged_in");
          if (appState.currentUser) {
            appState.currentUser = null;
          }
        }
      });
    });

    const openForgotPassword = (e) => {
      e.preventDefault();
      document.getElementById("forgotPasswordForm")?.reset();
      document.getElementById("verificationCodeGroup")?.classList.add("hidden");
      document.getElementById("newPasswordFields")?.classList.add("hidden");
      document.getElementById("forgotPasswordSubmitBtn").textContent = "Verify Phone Number";
      document.getElementById("forgotPasswordForm")?.removeAttribute("data-resident-id");
      document.getElementById("forgotPasswordForm")?.removeAttribute("data-verification-code");
      document.getElementById("forgotPasswordForm")?.removeAttribute("data-phone-verified");
      document.getElementById("forgotNewPassword")?.removeAttribute("required");
      document.getElementById("forgotConfirmPassword")?.removeAttribute("required");
      openModal("forgotPasswordModal");
    };
    document.getElementById("forgotResPassBtn")?.addEventListener("click", openForgotPassword);
    document.getElementById("fullForgotResPassBtn")?.addEventListener("click", openForgotPassword);
    document.getElementById("closeForgotPasswordBtn")?.addEventListener("click", () => closeModal("forgotPasswordModal"));
    document.getElementById("cancelForgotPasswordBtn")?.addEventListener("click", () => closeModal("forgotPasswordModal"));
    document.getElementById("forgotPasswordForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const newPasswordFields = document.getElementById("newPasswordFields");
      const submitButton = document.getElementById("forgotPasswordSubmitBtn");

      if (!form.dataset.residentId) {
        const identifier = document.getElementById("forgotPasswordIdentifier").value.trim().toLowerCase();
        const phone = document.getElementById("forgotPasswordPhone").value.replace(/\D/g, "");
        const resident = appState.data.residents.find(r =>
          (r.id || "").toLowerCase() === identifier ||
          (r.fullName || "").trim().toLowerCase() === identifier
        );
        if (!resident || !resident.contact || resident.contact.replace(/\D/g, "") !== phone) {
          showAppAlert("The resident ID or name and phone number do not match a registered account.", "error");
          return;
        }
        form.dataset.residentId = resident.id;
        form.dataset.verificationCode = String(Math.floor(100000 + Math.random() * 900000));
        document.getElementById("verificationCodeGroup")?.classList.remove("hidden");
        document.getElementById("verificationCodeMessage").textContent = `A 6-digit verification code was sent to ${resident.contact}. Demo code: ${form.dataset.verificationCode}`;
        document.getElementById("forgotPasswordCode").required = true;
   document.getElementById("forgotPasswordCode").value = form.dataset.verificationCode;
        submitButton.textContent = "Confirm Verification Code";
        return;
      }

      if (!form.dataset.phoneVerified) {
        const enteredCode = document.getElementById("forgotPasswordCode").value.trim();
        if (enteredCode !== form.dataset.verificationCode) {
          showAppAlert("The verification code is incorrect. Please try again.", "error");
          return;
        }
        form.dataset.phoneVerified = "true";
        document.getElementById("verificationCodeGroup")?.classList.add("hidden");
        document.getElementById("forgotPasswordCode")?.removeAttribute("required");
        newPasswordFields?.classList.remove("hidden");
        document.getElementById("forgotNewPassword").required = true;
        document.getElementById("forgotConfirmPassword").required = true;
        submitButton.textContent = "Save New Password";
        return;
      }

      const newPassword = document.getElementById("forgotNewPassword").value;
      const confirmPassword = document.getElementById("forgotConfirmPassword").value;
      if (newPassword.length < 6) {
        showAppAlert("Password must be at least 6 characters long.", "error");
        return;
      }
      if (newPassword !== confirmPassword) {
        showAppAlert("Passwords do not match.", "error");
        return;
      }
      const resident = appState.data.residents.find(r => r.id === form.dataset.residentId);
      if (!resident) return;
      resident.password = newPassword;
      saveData();
      showAppAlert(`Password successfully updated for ${resident.fullName}! You can now sign in with your new password.`, "success");
      closeModal("forgotPasswordModal");
      switchLandingPage("login");
    });
  }

  // Helpers
  function openIncidentRequestInline() {
    if (appState.role !== "resident" || !appState.currentUser?.id) return;
    const panel = document.getElementById("incidentRequestModal");
    const host = document.getElementById("incidentInlineFormHost");
    if (!panel || !host) return;

    panel.classList.remove("modal-overlay", "hidden");
    panel.classList.add("incident-inline-form");
    host.appendChild(panel);
    document.body.classList.remove("modal-open");
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function openIncidentRequestModal() {
    if (appState.role !== "admin" || appState.currentUser?.role !== "admin" || !editingIncidentId) return;
    const panel = document.getElementById("incidentRequestModal");
    if (!panel) return;

    panel.classList.remove("incident-inline-form");
    panel.classList.add("modal-overlay");
    document.body.appendChild(panel);
    openModal("incidentRequestModal");
  }

  function openModal(id) {
    if (id === "staffConsoleModal" && appState.role === "admin" && appState.currentUser?.role === "admin") {
      document.querySelector('.nav-link[data-tab="overview"]')?.click();
      return;
    }
    document.getElementById(id)?.classList.remove("hidden");
    document.body.classList.add("modal-open");
    if (id === "staffConsoleModal") {
      updateConsoleScrollButton();
      updateStaffConsoleScrollButton();
    }
  }

  function openDocumentRequestModal() {
    if (appState.currentUser?.fullName) setNameParts("doc", appState.currentUser);
    openModal("docRequestModal");
  }

  function closeModal(id) {
    document.getElementById(id)?.classList.add("hidden");
    if (!document.querySelector(".modal-overlay:not(.hidden)")) {
      document.body.classList.remove("modal-open");
    }
  }

  function showAuthLandingScreen(page = 'front') {
    const landing = document.getElementById("authLandingScreen");
    if (!landing) return;

    updateAssignedResidentIdUI();
    switchLandingPage(page);
    landing.classList.remove("hidden");
    document.getElementById("app")?.classList.add("hidden");
    if (window.lucide) lucide.createIcons();
  }

  function hideAuthLandingScreen() {
    document.getElementById("authLandingScreen")?.classList.add("hidden");
    document.getElementById("app")?.classList.remove("hidden");
    if (window.lucide) lucide.createIcons();
  }

  function switchLandingPage(page = 'front') {
    const navFront = document.getElementById("navToFrontPage");
    const navReg = document.getElementById("navToRegisterPage");
    const navLog = document.getElementById("navToLoginPage");
    const pageFront = document.getElementById("pageFrontWelcome");
    const pageReg = document.getElementById("pageResidentRegister");
    const pageLog = document.getElementById("pageResidentLogin");

    navFront?.classList.toggle("active", page === 'front');
    navReg?.classList.toggle("active", page === 'register');
    navLog?.classList.toggle("active", page === 'login');

    pageFront?.classList.toggle("hidden", page !== 'front');
    pageReg?.classList.toggle("hidden", page !== 'register');
    pageLog?.classList.toggle("hidden", page !== 'login');

    if (page !== 'login') {
      document.getElementById("loginErrorAlert")?.classList.add("hidden");
    }

    // Scroll container to top
    document.getElementById("authLandingScreen")?.scrollTo({ top: 0, behavior: 'smooth' });

    if (window.lucide) lucide.createIcons();
  }

  function openMobileSidebar() {
    document.getElementById("sidebar")?.classList.add("open");
    document.getElementById("sidebarBackdrop")?.classList.add("open");
  }

  function closeMobileSidebar() {
    document.getElementById("sidebar")?.classList.remove("open");
    document.getElementById("sidebarBackdrop")?.classList.remove("open");
  }

  // Authentication System Functions
  function openAuthModal(defaultTab = 'login', defaultRole = 'resident') {
    const modal = document.getElementById("authModal");
    if (!modal) return;

    updateAssignedResidentIdUI();
    switchAuthTab(defaultTab);
    switchAuthRole(defaultRole);

    modal.classList.remove("hidden");
  }

  function closeAuthModal() {
    document.getElementById("authModal")?.classList.add("hidden");
  }

  function switchAuthTab(tab) {
    document.querySelectorAll(".auth-tab-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.authTab === tab);
    });
    updateAuthPanelVisibility();
  }

  function switchAuthRole(role) {
    document.querySelectorAll(".auth-role-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.authRole === role);
    });
    updateAuthPanelVisibility();
  }

  function updateAuthPanelVisibility() {
    const activeTab = document.querySelector(".auth-tab-btn.active")?.dataset.authTab || 'login';
    const tabBar = document.querySelector(".auth-tab-bar");

    document.getElementById("authPanelResidentLogin")?.classList.add("hidden");
    document.getElementById("authPanelResidentRegister")?.classList.add("hidden");
    document.getElementById("modalLoginErrorAlert")?.classList.add("hidden");

    // Resident modal only shows resident login or register
    if (tabBar) tabBar.style.display = 'flex';
    if (activeTab === 'login') {
      document.getElementById("authPanelResidentLogin")?.classList.remove("hidden");
    } else {
      document.getElementById("authPanelResidentRegister")?.classList.remove("hidden");
    }
  }

  function showResidentLoginError(identifier) {
    const message = `No registered resident account matches "${identifier}". Please register first to access the portal.`;
    ['loginErrorAlert', 'modalLoginErrorAlert'].forEach((alertId) => {
      const alertEl = document.getElementById(alertId);
      if (!alertEl) return;
      alertEl.classList.remove('hidden');
      alertEl.classList.remove('password-error');
      const titleEl = alertEl.querySelector('strong');
      if (titleEl) titleEl.textContent = 'Account Not Found';
      const iconEl = alertEl.querySelector('i');
      if (iconEl) iconEl.setAttribute('data-lucide', 'user-round-x');
      const messageEl = alertEl.querySelector('span');
      if (messageEl) messageEl.textContent = message;
      const actionEl = alertEl.querySelector('.auth-error-action');
      if (actionEl) actionEl.style.display = '';
    });
    if (window.lucide) lucide.createIcons();
  }

  function showPasswordLoginError(alertIds, message) {
    alertIds.forEach((alertId) => {
      const alertEl = document.getElementById(alertId);
      if (!alertEl) return;
      alertEl.classList.remove('hidden');
      alertEl.classList.add('password-error');
      const titleEl = alertEl.querySelector('strong');
      if (titleEl) titleEl.textContent = 'Incorrect Password';
      const iconEl = alertEl.querySelector('i');
      if (iconEl) iconEl.setAttribute('data-lucide', 'lock-keyhole');
      const messageEl = alertEl.querySelector('span');
      if (messageEl) messageEl.textContent = message;
      const actionEl = alertEl.querySelector('.auth-error-action');
      if (actionEl) actionEl.style.display = 'none';
    });
    if (window.lucide) lucide.createIcons();
  }

  function showStaffLoginError(identifier) {
    const alertEl = document.getElementById('staffLoginErrorAlert');
    if (!alertEl) return;
    alertEl.classList.remove('hidden');
    alertEl.classList.remove('password-error');
    const titleEl = alertEl.querySelector('strong');
    if (titleEl) titleEl.textContent = 'Staff Account Not Found';
    const iconEl = alertEl.querySelector('i');
    if (iconEl) iconEl.setAttribute('data-lucide', 'shield-alert');
    const messageEl = document.getElementById('staffLoginErrorMsg');
    if (messageEl) messageEl.textContent = `No official staff account exists for "${identifier}". Please use a valid staff email or ID.`;
    if (window.lucide) lucide.createIcons();
  }

  async function handleResidentLogin(identifier, password, rememberMe = false) {
    await databaseRestorePromise;
    if (!identifier || !identifier.trim()) {
      showAppAlert("Please enter your username, Resident ID, registered Full Name, or Contact Number.", "warning");
      return;
    }

    const normalizedPassword = String(password || '').trim();
    if (!normalizedPassword) {
      showAppAlert("Please enter your account password.", "warning");
      return;
    }

    let result;
    try {
      result = await portalApiRequest('/api/resident-login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password: normalizedPassword })
      });
    } catch (error) {
      console.error('Resident database login failed:', error);
      if (error.status === 401) {
        showPasswordLoginError(
          ['loginErrorAlert', 'modalLoginErrorAlert'],
          error.message || 'The resident ID or password is incorrect.'
        );
      } else {
        showAppAlert(error.message || 'Could not connect to the resident database. Please try again later.', 'error');
      }
      return;
    }

    const found = { ...result.resident, age: calculateAge(result.resident.dob) };
    const localIndex = appState.data.residents.findIndex(resident => resident.id === found.id);
    if (localIndex >= 0) {
      appState.data.residents[localIndex] = { ...appState.data.residents[localIndex], ...found };
    } else {
      appState.data.residents.unshift(found);
    }

    const initials = getInitials(found.fullName);
    appState.currentUser = {
      id: found.id,
      fullName: found.fullName,
      purok: found.purok || "Purok 1",
      role: "resident",
      position: `Resident • ${found.purok || 'Purok 1'}`,
      email: found.email || "resident@mercedes.gov.ph",
      initials
    };

    appState.role = "resident";
    try {
      await syncSharedPortalData();
    } catch (error) {
      console.error('Resident shared records could not be loaded:', error);
      handleLogout();
      showAppAlert(error.message || 'Could not load your shared resident records.', 'error');
      return;
    }
    localStorage.setItem("bms_remember_me", rememberMe ? "true" : "false");
    saveUserState(rememberMe);
    syncRoleUI();
    renderAll();
    startSharedDataPolling();
    closeAuthModal();
    hideAuthLandingScreen();

    addAuditLog(`Resident ${found.fullName} (${found.id}) logged into digital portal`);
  }

  async function handleStaffLogin(identifier, position, passcode, sourceModal = 'staffConsoleModal') {
    await databaseRestorePromise;
    if (!identifier || !identifier.trim()) {
      showAppAlert("Please enter your official Staff Email / ID.", "warning");
      return;
    }

    let result;
    try {
      result = await portalApiRequest('/api/staff-login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password: String(passcode || '').trim() })
      });
    } catch (error) {
      if (error.status === 401) {
        showPasswordLoginError(
          ['staffLoginErrorAlert'],
          error.message || 'The staff email or password is incorrect.'
        );
      } else {
        showAppAlert(error.message || 'Could not connect to staff sign-in. Please try again later.', 'error');
      }
      return;
    }

    const found = result.staff;
    if (!found?.id) {
      showPasswordLoginError(
        ['staffLoginErrorAlert'],
        'The staff account could not be verified. Please contact the system administrator.'
      );
      return;
    }

    const initials = getInitials(found.fullName);
    appState.currentUser = {
      id: found.id,
      fullName: found.fullName,
      purok: "Barangay Hall",
      role: "admin",
      position: `${found.position || position || 'Official'} (Admin)`,
      email: found.email,
      initials
    };

    appState.role = "admin";
    try {
      await syncSharedPortalData();
    } catch (error) {
      console.error('Shared staff records could not be loaded:', error);
      handleLogout();
      showAppAlert(error.message || 'Could not load shared staff records.', 'error');
      return;
    }
    saveUserState();
    syncRoleUI();
    renderAll();
    startSharedDataPolling();

    // Close whichever modal triggered the login
    document.getElementById(sourceModal)?.classList.add("hidden");
    closeAuthModal();

    // NOW hide the landing screen and navigate to dashboard
    hideAuthLandingScreen();

    addAuditLog(`Staff ${found.fullName} (${found.position || position}) logged into administrative console`);
  }

  function setupRegistrationEmailVerification() {
    const forms = [
      document.getElementById('fullResidentRegisterForm'),
      document.getElementById('residentRegisterForm')
    ];

    forms.forEach(form => {
      if (!form || form.dataset.registrationVerificationBound) return;
      form.dataset.registrationVerificationBound = 'true';
      const emailInput = form.querySelector('[data-registration-email]');
      const sendButton = form.querySelector('[data-registration-send]');
      if (!emailInput) return;

      emailInput.addEventListener('input', () => {
        const verifiedEmail = form.dataset.registrationVerificationEmail || '';
        if (verifiedEmail && emailInput.value.trim().toLowerCase() !== verifiedEmail) {
          resetRegistrationVerificationState(form);
        }
      });

      const sendCode = async button => {
        if (!emailInput.reportValidity()) return;
        button.disabled = true;
        try {
          await requestRegistrationVerificationCode(form, emailInput.value.trim().toLowerCase());
        } finally {
          button.disabled = false;
        }
      };

      sendButton?.addEventListener('click', () => sendCode(sendButton));
    });
  }

  function setupResidentIdNumberAutofill() {
    document.querySelectorAll('[data-resident-id-front]').forEach(frontInput => {
      if (frontInput.dataset.residentIdOcrBound) return;
      const form = frontInput.closest('form');
      const idNumberInput = form?.querySelector('[data-resident-id-number]');
      const status = form?.querySelector('[data-resident-id-number-status]');
      const idTypeInput = form?.querySelector('[data-resident-id-type]');
      if (!form || !idNumberInput || !status) return;

      frontInput.dataset.residentIdOcrBound = 'true';
      idNumberInput.addEventListener('input', () => {
        if (idNumberInput.value.trim()) {
          idNumberInput.dataset.residentIdNumberManual = 'true';
        } else {
          delete idNumberInput.dataset.residentIdNumberManual;
          delete idNumberInput.dataset.residentIdNumberAutofilled;
        }
      });

      frontInput.addEventListener('change', async () => {
        const file = frontInput.files?.[0];
        if (!file) return;

        const requestId = String(Number(frontInput.dataset.residentIdOcrRequest || 0) + 1);
        frontInput.dataset.residentIdOcrRequest = requestId;

        const manualEntry = idNumberInput.dataset.residentIdNumberManual === 'true'
          || (idNumberInput.value.trim() && idNumberInput.dataset.residentIdNumberAutofilled !== 'true');
        if (!manualEntry) {
          idNumberInput.value = '';
          delete idNumberInput.dataset.residentIdNumberAutofilled;
        }
        status.textContent = 'Reading the ID number on this device...';

        const ocrJob = (async () => {
          try {
            const compressedImage = await compressResidentIdPhoto(file, 'front of the ID');
            const idType = form.querySelector('[data-resident-id-type]')?.value || '';
            const idNumber = await readResidentIdNumber(compressedImage, idType);
            if (frontInput.dataset.residentIdOcrRequest !== requestId) return;
            if (!idNumber) {
              status.textContent = 'Could not identify the ID number automatically. Enter it manually if shown.';
              return;
            }
            if (
              idNumberInput.dataset.residentIdNumberManual === 'true'
              || (idNumberInput.value.trim() && idNumberInput.dataset.residentIdNumberAutofilled !== 'true')
            ) {
              status.textContent = 'A number was detected. Your entry was kept; check that it matches your ID.';
              return;
            }

            idNumberInput.value = idNumber;
            idNumberInput.dataset.residentIdNumberAutofilled = 'true';
            status.textContent = 'ID number filled automatically. Please check that it is correct.';
          } catch (error) {
            if (frontInput.dataset.residentIdOcrRequest !== requestId) return;
            console.error('Resident ID number auto-read failed:', error?.name || 'UnknownError');
            status.textContent = 'Automatic reading failed. Enter the ID number manually if shown.';
          }
        })();
        await ocrJob;
      });

      idTypeInput?.addEventListener('change', () => {
        if (frontInput.files?.[0]) {
          frontInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    });
  }

  function resetRegistrationVerificationState(form) {
    if (!form) return;
    delete form.dataset.registrationVerificationEmail;
    delete form.dataset.registrationVerificationToken;
    const sendButton = form.querySelector('[data-registration-send]');
    const codeInput = form.querySelector('[data-registration-email-code]');
    const status = form.querySelector('[data-registration-code-status]');
    const submitLabel = form.querySelector('.resident-registration-submit-label');
    if (sendButton) {
      sendButton.textContent = 'Send code';
      sendButton.disabled = false;
    }
    if (codeInput) {
      codeInput.value = '';
      codeInput.disabled = true;
      codeInput.required = false;
      codeInput.placeholder = 'Send code first';
    }
    if (status) status.textContent = '';
    if (submitLabel) submitLabel.textContent = 'Register';
  }

  async function requestRegistrationVerificationCode(form, email) {
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAppAlert('Please enter a valid email address before requesting a verification code.', 'warning');
      return false;
    }

    try {
      await portalApiRequest('/api/residents?resource=registration-verification', {
        method: 'POST',
        body: JSON.stringify({ action: 'send-code', email })
      });
      delete form.dataset.registrationVerificationToken;
      form.dataset.registrationVerificationEmail = email;
      const sendButton = form.querySelector('[data-registration-send]');
      const codeInput = form.querySelector('[data-registration-email-code]');
      const status = form.querySelector('[data-registration-code-status]');
      const submitLabel = form.querySelector('.resident-registration-submit-label');
      if (sendButton) sendButton.textContent = 'Resend code';
      if (codeInput) {
        codeInput.value = '';
        codeInput.disabled = false;
        codeInput.required = true;
        codeInput.placeholder = 'Enter code';
        codeInput.focus();
      }
      if (status) {
        status.textContent = `A 6-digit code was sent to ${email}. It expires in 10 minutes.`;
      }
      if (submitLabel) submitLabel.textContent = 'Verify Code & Complete Registration';
      return true;
    } catch (error) {
      showAppAlert(error.message || 'Could not send the verification code. Please try again later.', error.status === 429 ? 'warning' : 'error');
      return false;
    }
  }

  async function compressResidentIdPhoto(file, photoName = 'ID photo') {
    const acceptedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (!acceptedTypes.has(file.type)) {
      throw new Error(`Choose a JPG, PNG, or WebP image for the ${photoName}.`);
    }
    if (file.size > 12 * 1024 * 1024) {
      throw new Error(`The ${photoName} must be smaller than 12 MB before upload.`);
    }
    if (typeof createImageBitmap !== 'function') {
      throw new Error('This browser cannot process registration photos. Please use an updated browser.');
    }

    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const maxDimension = 1800;
      const baseScale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');

      for (const scale of [baseScale, baseScale * 0.82, baseScale * 0.66]) {
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error(`Could not prepare the ${photoName}. Please try another image.`);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

        for (const quality of [0.84, 0.7, 0.56, 0.42]) {
          const blob = await new Promise((resolve, reject) => {
            canvas.toBlob(result => {
              if (result) resolve(result);
              else reject(new Error(`Could not compress the ${photoName}. Please try another image.`));
            }, 'image/jpeg', quality);
          });
          if (blob.size > 650 * 1024) continue;

          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error(`Could not read the ${photoName}. Please try another image.`));
            reader.readAsDataURL(blob);
          });
          if (typeof dataUrl === 'string' && dataUrl.length <= 900_000) return dataUrl;
        }
      }

      throw new Error(`The ${photoName} is too large to upload. Please take a closer, well-lit photo and try again.`);
    } catch (error) {
      if (error instanceof Error) throw error;
      throw new Error(`Could not process the ${photoName}. Please try another image.`);
    } finally {
      bitmap?.close();
    }
  }

  async function prepareResidentIdentityProof(form) {
    const idType = form.querySelector('[data-resident-id-type]')?.value || '';
    const frontInput = form.querySelector('[data-resident-id-front]');
    const front = form.querySelector('[data-resident-id-front]')?.files?.[0];
    const back = form.querySelector('[data-resident-id-back]')?.files?.[0];
    const selfie = form.querySelector('[data-resident-face-selfie]')?.files?.[0];
    const reviewConsent = form.querySelector('[data-resident-review-consent]')?.checked === true;
    if (!idType || !front) {
      showAppAlert('Select your ID type and upload a clear photo of the front of your ID.', 'warning');
      return null;
    }
    if (!selfie || !reviewConsent) {
      showAppAlert('Upload a selfie while holding your ID and consent to staff review to continue.', 'warning');
      return null;
    }

    try {
      const idNumber = form.querySelector('[data-resident-id-number]')?.value.trim() || '';
      const photos = await Promise.all([front, back].filter(Boolean).map(compressResidentIdPhoto));
      return {
        idType,
        idNumber,
        photos,
        selfie: await compressResidentIdPhoto(selfie, 'selfie holding your ID'),
        reviewConsent
      };
    } catch (error) {
      showAppAlert(error.message || 'Could not process the ID photo. Please try another image.', 'error');
      return null;
    }
  }

  async function runResidentRegistrationSubmission(formData, formElement) {
    const submitButton = formElement.querySelector('button[type="submit"]');
    if (submitButton?.disabled) return;

    const submitLabel = formElement.querySelector('.resident-registration-submit-label');
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.setAttribute('aria-busy', 'true');
    }
    if (submitLabel) submitLabel.textContent = 'Processing...';

    try {
      await handleResidentRegistration(formData, formElement);
    } finally {
      if (submitButton?.isConnected) {
        submitButton.disabled = false;
        submitButton.removeAttribute('aria-busy');
      }
      if (submitLabel?.isConnected) {
        const submittedEmail = String(formData.email || '').trim().toLowerCase();
        submitLabel.textContent = formElement.dataset.registrationVerificationEmail === submittedEmail
          ? 'Verify Code & Complete Registration'
          : 'Register';
      }
    }
  }

  async function handleResidentRegistration(formData, formElement) {
    await databaseRestorePromise;
    const email = (formData.email || '').trim();
    const nameParts = {
      firstName: normalizeNamePart(formData.firstName),
      middleName: normalizeNamePart(formData.middleName),
      lastName: normalizeNamePart(formData.lastName)
    };
    const fullName = [nameParts.firstName, nameParts.middleName, nameParts.lastName]
      .filter(Boolean)
      .join(" ") || normalizeNamePart(formData.fullName);
    const username = (formData.username || '').trim();
    if (!fullName) {
      showAppAlert("Full name is required.", "error");
      return;
    }
    if (!/^[\p{L}][\p{L}'’-]*(?:\s+[\p{L}][\p{L}'’-]*\.?){1,}$/u.test(fullName)) {
      showAppAlert("Please enter at least your first name and last name.", "error");
      return;
    }
    if (!username || username.length < 6) {
      showAppAlert("Username must be at least 6 characters long.", "error");
      return;
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(username)) {
      showAppAlert("Username can only contain letters, numbers, dots, underscores, and dashes.", "error");
      return;
    }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAppAlert("Please enter a valid email address.", "error");
      return;
    }

    if (formData.password.length < 6) {
      showAppAlert("Password must be at least 6 characters long.", "error");
      return;
    }
    if (!/^[A-Z][A-Za-z0-9]*$/.test(formData.password)) {
      showAppAlert("Password must start with a capital letter.", "error");
      return;
    }
    if (formData.password !== formData.confirmPassword) {
      showAppAlert("Passwords do not match! Please verify both password entries.", "error");
      return;
    }

    if (!formData.fullName || !formData.purok || !formData.dob) {
      showAppAlert("Please fill in all required fields.", "error");
      return;
    }

    const registrationForm = formElement ||
      document.getElementById('fullResidentRegisterForm') ||
      document.getElementById('residentRegisterForm');
    if (!registrationForm) {
      showAppAlert('The registration form could not be found. Please reload and try again.', 'error');
      return;
    }

    if (registrationForm.dataset.registrationVerificationEmail !== email.toLowerCase()) {
      await requestRegistrationVerificationCode(registrationForm, email.toLowerCase());
      return;
    }

    let emailVerificationToken = registrationForm.dataset.registrationVerificationToken || '';
    if (!emailVerificationToken) {
      const verificationCode = registrationForm.querySelector('[data-registration-email-code]')?.value.trim() || '';
      if (!/^\d{6}$/.test(verificationCode)) {
        showAppAlert('Enter the 6-digit code sent to your email address.', 'warning');
        return;
      }

      try {
        const verificationResult = await portalApiRequest('/api/residents?resource=registration-verification', {
          method: 'POST',
          body: JSON.stringify({
            action: 'verify-code',
            email: email.toLowerCase(),
            code: verificationCode
          })
        });
        emailVerificationToken = verificationResult.verificationToken;
        if (!/^[a-f0-9]{64}$/i.test(emailVerificationToken || '')) {
          throw new Error('The email verification response was invalid. Please request a new code.');
        }
        registrationForm.dataset.registrationVerificationToken = emailVerificationToken;
        const status = registrationForm.querySelector('[data-registration-code-status]');
        if (status) status.textContent = 'Email verified. Creating your resident account...';
      } catch (error) {
        showAppAlert(error.message || 'The email code could not be verified.', 'error');
        return;
      }
    }

    const registrationStatus = registrationForm.querySelector('[data-registration-code-status]');
    if (registrationStatus) registrationStatus.textContent = 'Preparing photos and submitting your registration...';
    const residencyProof = await prepareResidentIdentityProof(registrationForm);
    if (!residencyProof) return;

    const pNum = formData.purok ? formData.purok.replace(/\D/g, '').padStart(2, '0') : '01';
    const householdNo = formData.household || `HH-${pNum}-${String(appState.data.residents.length + 101).padStart(3, '0')}`;
    let response;
    let result;
    try {
      if (registrationStatus) registrationStatus.textContent = 'Submitting your registration for staff review...';
      response = await fetch('/api/residents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          fullName,
          ...nameParts,
          purok: formData.purok,
          householdNo,
          dob: formData.dob,
          gender: formData.gender,
          civilStatus: formData.civil,
          contact: formData.contact,
          email,
          occupation: formData.occupation || "Resident",
          voterStatus: formData.voter,
          tags: formData.sectors && formData.sectors.length > 0 ? formData.sectors : ["Resident"],
          password: formData.password,
          emailVerificationToken,
          residencyProof
        })
      });
      result = await response.json().catch(() => ({}));
    } catch (error) {
      console.error('Resident database registration failed:', error);
      showAppAlert('Could not connect to the resident database. Your registration was not saved. Please try again later.', 'error');
      return;
    }

    if (!response.ok || !result.resident?.id) {
      const errorMessage = typeof result.error === 'string' ? result.error.trim() : '';
      const fallbackMessage = response.ok
        ? 'The server did not confirm that the account was saved. Please contact the barangay office before trying again.'
        : `Registration failed (HTTP ${response.status}). Please try again later or contact the barangay office.`;
      showAppAlert(errorMessage || fallbackMessage, 'error');
      return;
    }

    const newResident = {
      ...result.resident,
      age: calculateAge(result.resident.dob)
    };
    appState.data.residents = appState.data.residents.filter(resident => resident.id !== newResident.id);
    appState.data.residents.unshift(newResident);
    updateAssignedResidentIdUI();

    addAuditLog(`New resident registered: ${newResident.fullName} (${newResident.purok}) — ID: ${newResident.id}`);
    const registrationEmail = result.registrationEmail || {};
    const registrationEmailSent = registrationEmail.sent === true;
    const registrationEmailPending = registrationEmail.pending === true;
    const registrationEmailMessage = registrationEmailSent
      ? `A confirmation email was sent to ${newResident.email}.`
      : registrationEmailPending
        ? `The confirmation email is being processed for ${newResident.email}.`
        : `Your registration is saved, but its confirmation email could not be sent. ${registrationEmail.error || 'Staff can retry it from the pending account.'}`;

    const loginIdField = document.getElementById("fullResLoginId");
    if (loginIdField) loginIdField.value = username;

    const loginAlert = document.getElementById("loginSuccessAlert");
    const loginAlertTitle = document.getElementById("loginAlertTitle");
    const loginAlertMsg = document.getElementById("loginAlertMsg");
    if (loginAlert) {
      if (loginAlertTitle) {
        loginAlertTitle.textContent = "Registration Received — Identity Review Pending";
      }
      if (loginAlertMsg) {
        loginAlertMsg.textContent = `Your registration is awaiting staff review. ${registrationEmailMessage} You can sign in after your identity review is approved. Your username is "${username}".`;
      }
      loginAlert.classList.remove("hidden");
    }

    registrationForm.reset();
    resetRegistrationVerificationState(registrationForm);
    switchLandingPage("login");
    if (!registrationEmailSent) {
      showToast(
        registrationEmailPending ? 'Registration saved' : 'Registration saved; email not sent',
        registrationEmailMessage,
        registrationEmailPending ? 'info' : 'warning'
      );
    }
  }

  function handleStaffRegistration(formData) {
    const inputCode = (formData.code || "").trim().toUpperCase();
    if (inputCode && inputCode !== "MERCEDES2026" && inputCode !== "ADMIN" && inputCode !== "ADMIN123") {
      showAppAlert("Access Denied: Invalid Barangay Security Verification Code. Please use official code MERCEDES2026.", "error");
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      showAppAlert("Passwords do not match! Please verify your password entries.", "error");
      return;
    }

    if (formData.password.length < 6) {
      showAppAlert("Password must be at least 6 characters long.", "error");
      return;
    }

    const newStaffId = `STF-2026-${String(appState.staffList.length + 1).padStart(3, '0')}`;
    const newStaff = {
      id: newStaffId,
      fullName: formData.fullName,
      position: formData.position,
      email: formData.email,
      contact: formData.contact,
      role: "admin",
      password: formData.password
    };

    appState.staffList.push(newStaff);
    saveUserState();

    // Auto Login as Staff
    const initials = getInitials(newStaff.fullName);
    appState.currentUser = {
      id: newStaff.id,
      fullName: newStaff.fullName,
      purok: "Barangay Hall",
      role: "admin",
      position: `${newStaff.position} (Admin)`,
      email: newStaff.email,
      initials
    };

    appState.role = "admin";
    saveUserState();
    syncRoleUI();
    renderAll();
    closeAuthModal();
    hideAuthLandingScreen();

    addAuditLog(`Official staff onboarded: ${newStaff.fullName} (${newStaff.position}) — ID: ${newStaffId}`);
  }

  function handleLogout() {
    stopReliefQrCamera();
    if (sharedDataPoll) clearInterval(sharedDataPoll);
    if (sharedAnnouncementPoll) clearInterval(sharedAnnouncementPoll);
    sharedDataPoll = null;
    sharedAnnouncementPoll = null;
    portalApiRequest('/api/session', { method: 'POST' }).catch(error => {
      console.warn('Remote portal session could not be cleared:', error);
    });
    localStorage.removeItem("bms_current_user");
    localStorage.removeItem("bms_last_logged_in");
    localStorage.setItem("bms_remember_me", "false");
    appState.currentUser = null;
    appState.role = "resident";
    syncRoleUI();
    renderAll();

    addAuditLog("User signed out of portal session");

    showAuthLandingScreen("front");
  }

  function addAuditLog(actionText) {
    if (!appState.data.auditLogs) appState.data.auditLogs = [];
    appState.data.auditLogs.unshift({
      action: actionText,
      time: "Just now"
    });
    saveData();
    renderAuditLogs();
  }

  function calculateAge(dobString) {
    return getResidentAge(dobString) ?? 0;
  }

  function escapeHTML(str) {
    if (!str) return '';
    return str.replace(/[&<>'"]/g, 
      tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
  }

  function getInitials(name) {
    if (!name) return "BM";
    const clean = name.replace(/Hon\.|Dr\.|Engr\./gi, '').trim();
    const parts = clean.split(" ");
    if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function normalizeNamePart(value) {
    return String(value || "").trim().replace(/\s+/g, " ");
  }

  function readNameParts(prefix) {
    const firstName = normalizeNamePart(document.getElementById(`${prefix}FirstName`)?.value);
    const middleName = normalizeNamePart(document.getElementById(`${prefix}MiddleName`)?.value);
    const lastName = normalizeNamePart(document.getElementById(`${prefix}LastName`)?.value);
    return {
      firstName,
      middleName,
      lastName,
      fullName: [firstName, middleName, lastName].filter(Boolean).join(" ")
    };
  }

  function setNameParts(prefix, person) {
    const hasStoredParts = person.firstName || person.middleName || person.lastName;
    const storedName = normalizeNamePart(person.fullName);
    const nameWords = storedName ? storedName.split(" ") : [];
    const parts = hasStoredParts
      ? {
          firstName: person.firstName || "",
          middleName: person.middleName || "",
          lastName: person.lastName || ""
        }
      : {
          firstName: nameWords[0] || "",
          middleName: nameWords.length > 2 ? nameWords.slice(1, -1).join(" ") : "",
          lastName: nameWords.length > 1 ? nameWords[nameWords.length - 1] : ""
        };

    document.getElementById(`${prefix}FirstName`).value = parts.firstName;
    document.getElementById(`${prefix}MiddleName`).value = parts.middleName;
    document.getElementById(`${prefix}LastName`).value = parts.lastName;
  }

  function getNextResidentId() {
    const residents = appState.data.residents || [];
    const highestResidentId = residents.reduce((highest, resident) => {
      const numericId = Number((resident.id || '').match(/(\d+)$/)?.[1] || 0);
      return Math.max(highest, numericId);
    }, 0);
    const highestDeletedId = Array.from(deletedResidentIds).reduce((highest, id) => {
      const numericId = Number(id.match(/(\d+)$/)?.[1] || 0);
      return Math.max(highest, numericId);
    }, 0);
    return `RES-2026-${String(Math.max(highestResidentId, highestDeletedId) + 1).padStart(3, '0')}`;
  }

  function updateAssignedResidentIdUI() {
    const assignedLabel = "Assigned after registration";
    const fullEl = document.getElementById("fullAssignedResidentId");
    const modalEl = document.getElementById("modalAssignedResidentId");
    if (fullEl) fullEl.textContent = assignedLabel;
    if (modalEl) modalEl.textContent = assignedLabel;
  }

  // Initialize Application on DOM Ready
  document.addEventListener("DOMContentLoaded", initApp);

})();
