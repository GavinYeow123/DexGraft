import {resolve} from 'node:path';
import {initialize} from '../src/version-store.mjs';
import {nativeBase} from '../src/update-package.mjs';
import {VERSION,NATIVE_BASE} from '../src/settings.mjs';
if(NATIVE_BASE!==nativeBase||process.argv.length!==3||VERSION!=='0.15.0') throw Error('BUILD_VERSION');
await initialize(resolve(process.argv[2]), VERSION, NATIVE_BASE);

