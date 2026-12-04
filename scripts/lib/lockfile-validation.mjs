export const REQUIRED_WORKSPACE_IMPORTERS = Object.freeze([
  '.',
  'apps/admin-web',
  'apps/customer-web',
  'apps/driver-app',
  'apps/restaurant-web',
  'packages/shared',
  'packages/ui',
  'services/api',
  'workers/delivery-api',
]);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Validate the structural contract expected from pnpm 9 workspace lockfiles. */
export function validatePnpmLockfile(content, requiredImporters = REQUIRED_WORKSPACE_IMPORTERS) {
  const errors = [];

  if (typeof content !== 'string' || content.trim().length === 0) {
    return ['pnpm-lock.yaml is missing or empty.'];
  }

  if (!/^lockfileVersion:\s*['\"]?9\.0['\"]?\s*$/m.test(content)) {
    errors.push("Expected lockfileVersion '9.0' for the pinned pnpm 9.15.0 toolchain.");
  }

  if (!/^importers:\s*$/m.test(content)) {
    errors.push('The lockfile has no importers section.');
  }

  for (const importer of requiredImporters) {
    const escaped = escapeRegExp(importer);
    const importerHeader = new RegExp(`^  ${escaped}:\\s*$`, 'm');
    if (!importerHeader.test(content)) {
      errors.push(`Missing workspace importer: ${importer}`);
    }
  }

  if (!/^packages:\s*$/m.test(content)) {
    errors.push('The lockfile has no packages section.');
  }

  if (!/^snapshots:\s*$/m.test(content)) {
    errors.push('The lockfile has no snapshots section.');
  }

  return errors;
}
