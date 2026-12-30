const fs = require('node:fs');
const path = require('node:path');
const appJson = require('./app.json');

module.exports = ({ config } = {}) => {
  const expo = config || appJson.expo;
  const androidMapsKey = process.env.GOOGLE_MAPS_API_KEY || expo.android?.config?.googleMaps?.apiKey || '';
  const easProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || expo.extra?.eas?.projectId || '';
  const googleServicesFile = path.join(__dirname, 'google-services.json');
  const plugins = (expo.plugins || []).map((plugin) => {
    if (plugin === 'react-native-maps') {
      return androidMapsKey
        ? ['react-native-maps', { androidGoogleMapsApiKey: androidMapsKey }]
        : 'react-native-maps';
    }
    return plugin;
  });

  return {
    ...expo,
    plugins,
    extra: {
      ...expo.extra,
      eas: { ...expo.extra?.eas, projectId: easProjectId },
    },
    android: {
      ...expo.android,
      ...(fs.existsSync(googleServicesFile) ? { googleServicesFile } : {}),
      config: {
        ...expo.android?.config,
        googleMaps: {
          ...expo.android?.config?.googleMaps,
          apiKey: androidMapsKey,
        },
      },
    },
  };
};
