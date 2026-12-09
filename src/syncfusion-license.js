// Syncfusion license registration. The key is supplied at build time via
// REACT_APP_SYNCFUSION_LICENSE_KEY (Netlify env var / local .env.local).
import { registerLicense } from '@syncfusion/ej2-base';

const licenseKey = process.env.REACT_APP_SYNCFUSION_LICENSE_KEY;

if (licenseKey) {
  registerLicense(licenseKey);
} else {
  console.warn(
    'REACT_APP_SYNCFUSION_LICENSE_KEY is not set; Syncfusion components will show a trial banner.'
  );
}

const licenseStatus = licenseKey ? 'Syncfusion license registered' : 'Syncfusion license missing';
export default licenseStatus;
