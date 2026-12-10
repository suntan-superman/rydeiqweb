import base from '../syncfusion/vite.config.js';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../package.json',import.meta.url));
export default {...base,css:{postcss:{plugins:[require('tailwindcss')(fileURLToPath(new URL('../../tailwind.config.js',import.meta.url))),require('autoprefixer')()]}}};
