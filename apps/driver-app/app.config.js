/**
 * Resolves the EAS project ID from the build environment without committing account IDs.
 * EXPO_PUBLIC_EAS_PROJECT_ID is public metadata, not a secret.
 */
module.exports = ({ config }) => {
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || config.extra?.eas?.projectId;
  return {
    ...config,
    extra: {
      ...(config.extra || {}),
      ...(projectId ? { eas: { ...(config.extra?.eas || {}), projectId } } : {}),
    },
  };
};
