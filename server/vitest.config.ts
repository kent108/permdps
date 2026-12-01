import { defineConfig } from 'vitest/config';

// Délais larges : le hachage des mots de passe (scrypt) est volontairement lent, surtout sur une machine chargée.
export default defineConfig({ test: { testTimeout: 120_000, hookTimeout: 240_000 } });
