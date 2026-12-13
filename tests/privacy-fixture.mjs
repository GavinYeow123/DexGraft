import {savePrivacy,undecided} from '../src/privacy.mjs';

// Synthetic regression suites intentionally exercise the previously enabled features.
// No production code imports or persists this grant.
export const optedIn=Object.freeze({reviewed:true,language:'zh-CN',history:true,content:true,pricing:true,retention:'7'});

// Create a real grant in the test's disposable .runtime only. The adapter
// independently verifies it while running, just as on an installation.
export const grantFixture=dir=>savePrivacy(dir,optedIn,undecided);
