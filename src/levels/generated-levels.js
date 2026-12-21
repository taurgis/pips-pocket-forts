import { generateExtraLevels, DEFAULT_SEED } from './extra-generator.js';

export {
  EXTRA_FAMILIES,
  EXTRA_AI_STYLES,
  DEFAULT_SEED,
  generateExtraLevels,
  buildExtraLevel,
} from './extra-generator.js';

export const EXTRA_LEVELS = generateExtraLevels(DEFAULT_SEED);
