const appJson = require('./app.json');

module.exports = ({ config } = {}) => {
  const expo = config || appJson.expo;
  const androidMapsKey = process.env.GOOGLE_MAPS_API_KEY || expo.android?.config?.googleMaps?.apiKey || '';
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
    android: {
      ...expo.android,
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
