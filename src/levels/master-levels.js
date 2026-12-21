import { generateMasterLevels, MASTER_DEFAULT_SEED } from './master-generator.js';

export {
  MASTER_DEFAULT_SEED,
  MASTER_START_ID,
  MASTER_COUNT,
  generateMasterLevels,
} from './master-generator.js';

export const MASTER_LEVELS = generateMasterLevels(MASTER_DEFAULT_SEED);
