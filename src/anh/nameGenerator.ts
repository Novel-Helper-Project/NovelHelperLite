import { env } from 'src/services/codeApi';
import { NameGeneratorService } from '@anh/compat-core/name-generator';
import {
  buildGeneratedRoleCard,
  normalizeRoleGenerationOptions,
} from '@anh/compat-core/generated-roles';
import { formatRoleNameHash } from '../../../andrea-novel-helper/src/compat-core/uuidIdentity';

/** Commands and role cards share one service; locale dictionaries load on first generation. */
export const nameGenerator = new NameGeneratorService(env.language, async (code) => {
  const { loadFakerLocale } = await import('../../../andrea-novel-helper/src/compat-core/nameGeneratorLocales');
  return loadFakerLocale(code);
});
export async function hashGeneratedName(name: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(name)));
  return formatRoleNameHash(Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(''));
}
export async function generateRoleCandidates(raw: unknown) {
  const options = normalizeRoleGenerationOptions(raw);
  const names = await nameGenerator.generateNames(options);
  return Promise.all(
    names.map(async (name) => {
      return buildGeneratedRoleCard(name, options, await hashGeneratedName(name.fullName));
    }),
  );
}
