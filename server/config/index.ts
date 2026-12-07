/**
 * Server Configuration Facade (`server/config/index.ts`)
 * Re-exports validated server configuration without circular dependencies.
 */
export {
  getConfigStatusSummary,
  getServerConfig,
  validateServerEnv,
  type EnvValidationResult,
} from '../../config/env';
