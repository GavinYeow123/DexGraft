// Exercise the same ZIP writer as the release workflow, including its handling
// of dotfiles. The input is an isolated export even when tests run in Git.
import {execFile} from 'node:child_process';
import {mkdtemp,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {promisify} from 'node:util';
import {prepareSource} from '../scripts/publish.mjs';

export async function createSourceArchive(sourceZip) {
  const dir=await mkdtemp(join(await realpath(tmpdir()),'dg-src-'));
  try {
    const cwd=join(dir,'source');
    const {files}=await prepareSource(cwd);
    await promisify(execFile)('pwsh',['-NoProfile','-NonInteractive','-Command',
      "$ErrorActionPreference='Stop'; . ./scripts/native-build.ps1; "+
      'New-DexGraftArchive -Directory (Get-Location).Path -Destination $env:SOURCE_ZIP'],{
      cwd,windowsHide:true,timeout:60000,env:{
        SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,TEMP:dir,TMP:dir,
        USERPROFILE:dir,LOCALAPPDATA:dir,APPDATA:dir,SOURCE_ZIP:resolve(sourceZip)
      }
    });
    return files;
  } finally {
    await rm(dir,{recursive:true,maxRetries:5});
  }
}
