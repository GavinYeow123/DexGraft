// A short-lived, worktree-local receipt for an explicit Dev.cmd test.
// Never consulted by CI, release verification or publishing.
import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {lstatSync,readFileSync,writeFileSync,renameSync,unlinkSync,existsSync} from 'node:fs';
import {release} from 'node:os';

const hash=value=>createHash('sha256').update(value).digest('hex');
function transform(value,operation){
  const script="$ErrorActionPreference='Stop'; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); "+
    "[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::"+operation+
    "($b,[Text.Encoding]::UTF8.GetBytes('DexGraft/daily/v1'),[Security.Cryptography.DataProtectionScope]::CurrentUser))";
  return Buffer.from(execFileSync('pwsh',['-NonInteractive','-NoProfile','-Command',script],{
    input:value.toString('base64'),windowsHide:true,timeout:10000,stdio:['pipe','pipe','ignore']
  }).toString().trim(),'base64');
}
function environment(){
  const browser=['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  const shell=execFileSync('pwsh',['-NonInteractive','-NoProfile','-Command',
    '[Environment]::ProcessPath'],{windowsHide:true,timeout:10000,encoding:'utf8'}).trim();
  return [release(),process.arch,process.version,process.env.DEXGRAFT_SERIAL,process.env.DEXGRAFT_BASELINE,
    ...[process.execPath,shell,browser].filter(Boolean).map(p=>[p,hash(readFileSync(p))])];
}
export function dailyReceipt(file,context,now=Date.now,host=environment){
  const key=plan=>hash(JSON.stringify([context,plan,host()]));
  return {
    save(plan){
      try{
        const data=transform(Buffer.from(JSON.stringify({key:key(plan),at:now()})),'Protect');
        const temp=file+'.'+randomUUID();
        writeFileSync(temp,data,{flag:'wx'});
        try{renameSync(temp,file)}catch(error){unlinkSync(temp);throw error}
        console.log('PASS local daily receipt valid for 30 minutes on this clean commit');
      }catch{console.warn('Local receipt unavailable. Merge will run checks.')}
    },
    consume(plan){
      if(!existsSync(file))return false;
      try{
        const s=lstatSync(file);
        if(!s.isFile()||s.nlink!==1||s.size>4096)return false;
        const proof=JSON.parse(transform(readFileSync(file),'Unprotect'));
        const age=now()-proof.at;
        if(!Number.isSafeInteger(proof.at)||age<0||age>=1800000||proof.key!==key(plan))return false;
        unlinkSync(file);
        return true;
      }catch{return false}
    }
  };
}
