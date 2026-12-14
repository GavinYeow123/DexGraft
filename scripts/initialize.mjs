import {resolve} from 'node:path';
import {initialize} from '../src/version-store.mjs';
import {readFile} from 'node:fs/promises';
import {nativeBase,installable} from '../src/update-package.mjs';
import {VERSION,PRODUCT_VERSION,NATIVE_BASE} from '../src/settings.mjs';
const pkg=JSON.parse(await readFile(new URL('../package.json',import.meta.url)));
if(process.argv.length!==3||!installable(VERSION)||!installable(PRODUCT_VERSION)||
    PRODUCT_VERSION!==pkg.version||NATIVE_BASE!==nativeBase)throw Error('BUILD_VERSION');
if(process.argv[2]==='--versions'){
  console.log(JSON.stringify({product:PRODUCT_VERSION,adapter:VERSION,native:NATIVE_BASE}));
}else{
  await initialize(resolve(process.argv[2]),VERSION,NATIVE_BASE);
}
