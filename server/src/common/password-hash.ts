export const ARGON2_OPTIONS = {
  algorithm: 2, // Argon2id (numeric literal for isolatedModules compatibility)
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;
