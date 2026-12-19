import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.weravens.nightcorestudio',
  appName: 'NIGHTCORE STUDIO',
  webDir: 'dist',
  android: {
    backgroundColor: '#050811',
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
