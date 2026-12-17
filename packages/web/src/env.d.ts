/// <reference types="vite/client" />
declare const __APP_VERSION__: string;
declare const __BUILD_NUMBER__: string;
declare const __COMMIT__: string;
declare const __BUILD_DATE__: string;

interface ImportMetaEnv {
  readonly VITE_SATELLITE_TILES?: string;
  readonly VITE_SATELLITE_ATTRIBUTION?: string;
}
