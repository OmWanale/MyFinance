export {
  DATABASE_PREFIX,
  DATABASE_VERSION,
  OPERATION_STATUSES,
  OPERATION_TYPES,
  SYNC_STATUSES,
  TABLE_NAMES,
  applySchemaVersions,
  assertNoSecrets,
  closeActiveDatabase,
  createLocalId,
  createMyFinanceDb,
  deleteUserDatabase,
  getActiveDatabase,
  getActiveDatabaseUserId,
  getDatabaseNameForUser,
  openUserDatabase,
  switchUserDatabase
} from "./schema.js";

export {
  createEntityRepository,
  createIdMappingRepository,
  createLocalRepositories,
  createPendingOperationsRepository,
  createSyncConflictsRepository,
  createSyncMetadataRepository
} from "./repositories.js";

export {
  emitSyncStateChange,
  subscribeSyncStateChange
} from "./sync-events.js";

export {
  DEFAULT_PBKDF2_ITERATIONS,
  ENCRYPTION_ENVELOPE_VERSION,
  decryptLocalPayload,
  deriveKeyFromPassphrase,
  encryptLocalPayload,
  generateAesGcmKey,
  generateSalt,
  isEncryptedEnvelope
} from "./local-crypto.js";

export {
  MAX_SYNC_RETRIES,
  abortUserSync,
  computeBackoffMs,
  getUserSyncEpoch,
  pullServerChanges,
  pushPendingOperations,
  recoverInterruptedOperations,
  resolveSyncConflict,
  runBidirectionalSync,
  tryRegisterBackgroundSync
} from "./sync-engine.js";

export {
  computeLocalAccountBalance,
  computeLocalAnalyticsReport,
  computeLocalBudgetMetrics,
  computeLocalDashboardOverview,
  computeLocalInvestmentsOverview,
  computeLocalLiabilitiesOverview,
  computeLocalNetWorth
} from "./calculators.js";

export {
  cacheServerPreferences,
  cacheServerSnapshot,
  createOfflineRecord,
  deleteOfflineRecord,
  getActiveLocalRepos,
  hasPendingEntityOps,
  isBrowserOffline,
  isNetworkError,
  mergeLocalPendingIntoServerList,
  readOfflineAccounts,
  readOfflineAnalytics,
  readOfflineBudgets,
  readOfflineDashboard,
  readOfflineInvestments,
  readOfflineLiabilities,
  readOfflineNetWorth,
  readOfflinePreferences,
  readOfflineTransactions,
  recordOfflineLiabilityPayment,
  saveOfflinePreferences,
  updateOfflineRecord
} from "./offline-first-service.js";
