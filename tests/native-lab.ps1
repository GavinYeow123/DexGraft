# Usage: pwsh -NoProfile -File tests/native-lab.ps1 <path-to-portable.zip>
# Add -R1Zip <original-R1-portable.zip> for the pinned full switch and recovery scenarios.
# Exercise both directions with the original public beta, beta.1 and beta.2.
param([Parameter(Mandatory=$true)][string]$Zip,[string]$R1Zip,[string]$PreviousZip,[string]$Previous4Zip,[string]$Previous5Zip,[string]$Previous6Zip,[string]$Previous7Zip,[string]$Previous8Zip)
$ErrorActionPreference='Stop'
$source=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\native\Install.cs'))
$work=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\'))
if ([IO.Path]::GetFileName($work.TrimEnd('\')) -ne 'work') {throw 'Run from an isolated work/<source>/tests directory'}
# Keep room for the removal nonce and full backup hashes in the Win32 fixture.
$lab=Join-Path $work ('NativeLab-'+[guid]::NewGuid().ToString('N').Substring(0,12))
for ($d=[IO.DirectoryInfo]::new($work);$null -ne $d;$d=$d.Parent) {
    if ($d.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Unexpected link'}
}
$bundle=(Resolve-Path -LiteralPath $Zip).Path
if ([IO.Path]::GetExtension($bundle) -ne '.zip') {throw 'Portable ZIP required'}
$hash=(Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash.ToLowerInvariant()
$labdir=New-Item -ItemType Directory -Path $lab
$target=Join-Path $lab 'App'
foreach ($folder in @('Desktop','Programs','TaskBar','Startup','Temp')) {
    [void](New-Item -ItemType Directory -Path (Join-Path $lab $folder))
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead($bundle)
try {
    $stream=$archive.GetEntry('Maintenance.exe').Open()
    try { $maintenanceHash=(Get-FileHash -InputStream $stream -Algorithm SHA256).Hash.ToLowerInvariant() }
    finally { $stream.Dispose() }
} finally { $archive.Dispose() }
if ($R1Zip) {
    $original=(Resolve-Path -LiteralPath $R1Zip).Path
    if ((Get-FileHash -LiteralPath $original).Hash.ToLowerInvariant() -ne '99c4c319ec9497848eb4b8b218878f838219da9503f8e48a876b20da608c7dd7') {throw 'Use the original Windows x64 R1 portable archive.'}
    Copy-Item -LiteralPath $original -Destination (Join-Path $lab 'R1.zip')
}
if ($Previous6Zip) {
    $betaHash='232ffbf37c679034d57bbb710401ee719d82e6123f2d141a76c0437e5a9dec8a'
    if ((Get-FileHash -LiteralPath $Previous6Zip).Hash -ne $betaHash -or $hash -eq $betaHash) {throw 'Expected distinct v1.0.0-beta and current archives.'}
    Copy-Item -LiteralPath $Previous6Zip -Destination (Join-Path $lab 'Beta.zip')
}
if ($Previous7Zip) {
    $beta1Hash='22b502b155aa05bd466950596a76cdc8fd5b93d4dc4627df6c77ca3c3bf25a2d'
    if ((Get-FileHash -LiteralPath $Previous7Zip).Hash -ne $beta1Hash -or $hash -eq $beta1Hash) {throw 'Expected distinct v1.0.0-beta.1 and current archives.'}
    Copy-Item -LiteralPath $Previous7Zip -Destination (Join-Path $lab 'Beta1.zip')
}
if ($Previous8Zip) {
    $beta2Hash='6e31fd7ab942050ea6fed7acbe84b7d47c66005d3215829a0268b27dc73ad8aa'
    if ((Get-FileHash -LiteralPath $Previous8Zip).Hash -ne $beta2Hash -or $hash -eq $beta2Hash) {throw 'Expected distinct v1.0.0-beta.2 and current archives.'}
    Copy-Item -LiteralPath $Previous8Zip -Destination (Join-Path $lab 'Beta2.zip')
}
if ($R1Zip -or $Previous6Zip -or $Previous7Zip -or $Previous8Zip) {
    # Use only the trusted source tree for the migration helper. Code from
    # neither archive is run, even when a negative case modifies the fixture.
    $helper=Join-Path $lab 'helper'
    [void](New-Item -ItemType Directory -Path $helper)
    foreach ($relative in '..\bootstrap\controller.mjs','..\src\version-store.mjs','..\src\settings.mjs'){
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $relative) -Destination $helper
    }
    $code=@'
import {migrate} from './controller.mjs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const src=dirname(fileURLToPath(import.meta.url)),root=dirname(src);
const [home,legacy]=process.argv.slice(2).map(p=>resolve(p));
if(dirname(home)!==root||legacy!==resolve(root,'App'))throw Error('LAB_SCOPE');
try{console.log(JSON.stringify({imported:await migrate(home,src,legacy)}))}
catch(e){console.log(JSON.stringify({error:e.message}));process.exitCode=1}
'@
    [IO.File]::WriteAllText((Join-Path $helper 'migrate.mjs'),$code)
}
if ($PreviousZip) {
    if ((Get-FileHash -LiteralPath $PreviousZip).Hash -ne '0a93462f85ab16be1a2e9f6e1b1faefc1ebb239bc88d63007faa49f97ef01aa0') {throw 'Expected the previous 0.15.0.3 archive.'}
    Copy-Item -LiteralPath $PreviousZip -Destination (Join-Path $lab 'Previous.zip')
}
$previous4Hash='1b4a371be5ca7bff6494abfaef8a3bd50b8066a464e1c8572a5ba0466fa6b197'
if ($Previous4Zip) {
    if ((Get-FileHash -LiteralPath $Previous4Zip).Hash -ne $previous4Hash -or $hash -eq $previous4Hash) {throw 'Expected distinct previous 0.15.0.4 and current archives.'}
    Copy-Item -LiteralPath $Previous4Zip -Destination (Join-Path $lab 'Previous4.zip')
}
$previous5Hash='41d54ae250e934780a2867ab30042f41801447b95b5bc1950e8c0eefc1c37345'
if ($Previous5Zip) {
    if ((Get-FileHash -LiteralPath $Previous5Zip).Hash -ne $previous5Hash -or $hash -eq $previous5Hash) {throw 'Expected distinct previous 0.15.0.5 and current archives.'}
    Copy-Item -LiteralPath $Previous5Zip -Destination (Join-Path $lab 'Previous5.zip')
}
$desktop=Join-Path $lab 'Desktop\ChatGPT.lnk'
$ws=New-Object -ComObject WScript.Shell
$link=$ws.CreateShortcut($desktop)
$link.TargetPath=Join-Path $env:SystemRoot 'explorer.exe'
$link.Arguments='shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App'
$link.Save()
[void](New-Item -ItemType Junction -Path (Join-Path $lab 'Redirect') -Target (Join-Path $lab 'Temp'))
$mutexName='Local\CodexPowertools-Lab-'+[guid]::NewGuid().ToString('N')
$subjects=foreach ($part in 'Install.cs','Language.cs','Switch.cs','Recovery.cs') {
$body=[IO.File]::ReadAllText((Join-Path (Split-Path $source -Parent) $part))
$body=$body.Replace('using Microsoft.Win32.SafeHandles;','').Replace('using Microsoft.Win32;','').Replace('using System.Windows.Forms;','')
$body=$body.Replace('Registry.CurrentUser','MockStore.CurrentUser').Replace('MessageBox.Show','LabMessage')
$body=$body.Replace('Path.GetTempPath()','LabTemp').Replace('Process.GetCurrentProcess().Id','1')
$body=$body.Replace('try{using(var p=Process.GetProcessById(pid))return !p.HasExited;}','try{return SimulatedLive;}')
$body=$body.Replace('Local\CodexPowertools-Setup-v1',$mutexName)
$body=$body -replace '(?m)^\s*try\{using\(var p=Process.GetProcessById\(id\)\).+$','   if(id!=1)throw new Exception("LAB_PID");'
if ($body -match 'Microsoft\.Win32|\bRegistry\.|\bProcess\.|MessageBox\.|GetTempPath|GetFolderPath|Environment\.') {throw 'A live OS boundary is still present'}
if ($part -eq 'Recovery.cs') { $body="using Microsoft.Win32.SafeHandles;`n"+$body }
[IO.File]::WriteAllText((Join-Path $lab $part),$body,[Text.UTF8Encoding]::new($true))
Join-Path $lab $part
}
$test=@'
using System;
using System.IO;
using System.Diagnostics;
using System.Text;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using Data=System.Collections.Generic.Dictionary<string,object>;
namespace Powertools {
static class Build { public const string BundleHash="__HASH__",MaintenanceHash="__MAINT__"; }
enum RegistryValueKind { DWord, String }
partial class MockStore : IDisposable {
 public static MockStore CurrentUser=new MockStore(),Entry;
 public static bool Fail,FailSwitch,FailAfter;
 Data values=new Data();
 public int ValueCount {get{return values.Count;}}
 public int SubKeyCount {get{return 0;}}
 public MockStore OpenSubKey(string key,bool writable=false){return Entry;}
 public MockStore CreateSubKey(string key){return Entry=new MockStore();}
 public void DeleteSubKey(string key,bool unused){Entry=null;}
 public object GetValue(string k,object def){return values.ContainsKey(k)?values[k]:def;}
 public void SetValue(string k,object v,RegistryValueKind kind=RegistryValueKind.DWord){
  if((Fail&&k=="DisplayVersion")||(FailSwitch&&k=="DisplayName"))throw new Exception("REGISTRATION_FAILED");
  values[k]=v;
  if(FailAfter&&k=="DisplayName"){FailAfter=false;throw new Exception("POST_WRITE_FAILURE");}
 }
 public RegistryValueKind GetValueKind(string name){return values[name] is int?RegistryValueKind.DWord:RegistryValueKind.String;}
 public void Flush(){}
 public void Dispose(){}
}
static partial class App {
 const string Version="0.15.0",Nonce="__LAB_NONCE__";
 static string Root,Target,Me,Here,LabTemp;
 static bool capable=true,running=false;
 static int checks=0;
 static bool SimulatedLive,IsInterrupted;
 static string stopAt;
 static void InterruptAt(string point){
   ProcessBoundary(point);
   if(point==stopAt){stopAt=null;IsInterrupted=true;throw new Exception("LAB_STOP");}
 }
 static Data SwitchProbe(string resource,string receipts){
   Check(Same(receipts,Target)||Same(receipts,Recovery),"PROBE_SCOPE");
   if(resource=="host")return Call(Target,"probe");
   Check(resource=="links","LINK_PROBE");
   return Call(Target,"scan",receipts);
 }
 static void Check(bool b,string test){if(!b)throw new Exception("LAB_"+test);checks++;}
 static void LabMessage(string s,string caption){Check(s.Length>0,"MESSAGE");}
 static string Quote(string s){if(s.Contains("\""))throw new Exception("INVALID");return "\""+s+"\"";}
 static bool Same(string a,string b){return String.Equals(Path.GetFullPath(a).TrimEnd('\\'),Path.GetFullPath(b).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);}
 static void Plain(string path){if((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0)throw new Exception("REPARSE");}
 static string Hash(string file){using(var h=SHA256.Create())using(var f=File.OpenRead(file))return BitConverter.ToString(h.ComputeHash(f)).Replace("-","").ToLowerInvariant();}
 static bool Yes(this Data d,string k){return d.ContainsKey(k)&&(bool)d[k];}
 static string Get(this Data d,string k){return d[k].ToString();}
 static void Open(string file,string args){
  Check(args.StartsWith("--finish 1 "),"BLOCK_EXECUTE");
  var words=args.Split(' ');
  Check(words.Length==5&&words[4]==(English?"en":"zh-CN"),"CLEANUP_LANGUAGE");
  Here=Path.GetDirectoryName(file);Me=file;
  Finish(words[1],words[2]=="purge",words[3]);Here=Target;Me=Path.Combine(Here,"Maintenance.exe");
 }
 static Data Call(string home,string mode,params string[] args){
  Check(Same(Path.GetDirectoryName(home),Root),"ROOT");
  if(mode=="probe")return new Data{{"trusted",true},{"capable",capable},{"running",running}};
  if(mode=="migrate"){
   Check(Same(args[0],Target)&&Path.GetFileName(home).StartsWith("App-new-"),"MIGRATE_SCOPE");
   string node=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),@"nodejs\node.exe");
   Check(Hash(node)=="3602f2bb1a10f2cbab4c36886218a33c1ab3db87290e73b033c46c77147d0237","NODE");
   var migration=new ProcessStartInfo(node,Quote(Path.Combine(Root,@"helper\migrate.mjs"))+" "+Quote(home)+" "+Quote(Target)){
     WorkingDirectory=Root,CreateNoWindow=true,UseShellExecute=false,RedirectStandardOutput=true,StandardOutputEncoding=Encoding.UTF8};
   foreach(var key in new[]{"NODE_PATH","NODE_OPTIONS","NODE_V8_COVERAGE","NODE_COMPILE_CACHE","NODE_REPL_HISTORY"})migration.EnvironmentVariables.Remove(key);
   using(var proc=Process.Start(migration)){
     string output=proc.StandardOutput.ReadToEnd();proc.WaitForExit();
     var result=new JavaScriptSerializer().Deserialize<Data>(output);
     if(proc.ExitCode!=0)throw new Exception(result.Get("error"));
     return result;
   }
  }
  Check(Same(home,Target),"HOME");
  bool uninstall=mode=="uninstall";
  if(uninstall)mode="restore";
  if(mode!="restore"&&mode!="apply"&&mode!="scan")throw new Exception("NO_EXTERNAL_CALLS");
  string script=Path.Combine(Root,"shortcuts.ps1");
  var line="-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "+Quote(script)+" -Mode "+mode+" -SandboxDir "+Quote(Root)+" -HomeDir "+Quote(home);
  if(mode=="scan"&&args.Length==1)line+=" -SwitchReceiptRoot "+Quote(args[0]);
  if(mode=="apply"){if(args[0]=="1")line+=" -Reuse";if(args[1]=="1")line+=" -Login";}
  var psi=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe"),line);
  psi.WorkingDirectory=Root;psi.CreateNoWindow=true;psi.UseShellExecute=false;psi.RedirectStandardOutput=true;psi.StandardOutputEncoding=Encoding.UTF8;
  using(var p=Process.Start(psi)){
   string output=p.StandardOutput.ReadToEnd();p.WaitForExit();
   var d=new JavaScriptSerializer().Deserialize<Data>(output);
   if(p.ExitCode!=0||!d.Yes("ok"))throw new Exception(d.Get("error"));
   if(uninstall)File.WriteAllText(Path.Combine(Target,"uninstall.pending"),args[0]);
   return d;
  }
 }
 static void Expect(Action a,string code){
  try{a();throw new Exception("EXPECTED_"+code);}catch(Exception e){if(e.Message!=code)throw;checks++;}
 }
 public static int Main(string[] args){try{InitLabRoot();if(args.Length>0)RunChild(args);else RunLab();return 0;}catch(Exception e){Console.Error.WriteLine(e.ToString());return 9;}}
 static string Grant="{\"version\":1,\"language\":\"en\",\"history\":false,\"content\":false,\"pricing\":false,\"retention\":\"memory\"}\n";
 static void NativeLanguage(string privacy){
  Check(ReadEnglish(Target)==(System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName!="zh")&&!File.Exists(privacy),"LANG_NO_WRITE");
  File.WriteAllText(privacy,Grant);
  Check(ReadEnglish(Target),"LANG_EN");
  English=true;
  Check(T("中","English")=="English"&&File.ReadAllText(privacy)==Grant,"LANG_WINDOW");
  English=false;
  Check(T("中文","EN")=="中文"&&File.ReadAllText(privacy)==Grant,"LANG_TOGGLE");
  foreach(var bad in new[]{Grant.Replace("en\"","zh-CN\""),Grant+" ",Grant.Replace("memory","7"),Grant.Replace("\"history\":","\"history\":true,\"history\":"),new string('A',1025)}){
   File.WriteAllText(privacy,bad);
   Check(!ReadEnglish(Target)&&File.ReadAllText(privacy)==bad,"LANG_FALLBACK");
  }
  File.WriteAllText(privacy,Grant.Replace("\"history\":false","\"history\":true").Replace("memory","30"));
  Check(ReadEnglish(Target),"LANG_RETAINED");
  File.Delete(privacy);
 }
 static void Interrupted(string point,Action operation){
   stopAt=point;
   try{Expect(operation,"LAB_STOP");Check(IsInterrupted&&ExistingSetup()=="recover","RESUME_"+point);}
   finally{IsInterrupted=false;stopAt=null;}
 }
 static void NegativeRecovery(string orig){
   var tx=SwitchRecord.Read(Pending);
   string foreign=Path.Combine(tx.Stage,"foreign.txt"),locked=Path.Combine(Recovery,"installed.flag");
   string lease=Path.Combine(Recovery,"lifecycle.lock",tx.Holder),swap=Path.Combine(Root,"held");
   string config=Path.Combine(tx.Stage,"current.json"),receipt=Path.Combine(tx.Stage,@"backups\links\state.json");
   var before=Snapshot(Recovery,tx.Holder);var after=Snapshot(tx.Stage,tx.Holder);
   SimulatedLive=true;Expect(()=>RecoverSwitch(),"MANAGER_BUSY");SimulatedLive=false;
   File.WriteAllText(foreign,"leave");Expect(()=>RecoverSwitch(),"UNEXPECTED_FILES");
   Check(File.ReadAllText(foreign)=="leave","FOREIGN");File.Delete(foreign);
   using(File.Open(locked,FileMode.Open,FileAccess.Read,FileShare.None))Expect(()=>RecoverSwitch(),"MANAGER_BUSY");
   string active=Path.Combine(Recovery,@".runtime\active.lock");
   File.WriteAllText(active,"1");Expect(()=>RecoverSwitch(),"MANAGER_BUSY");File.Delete(active);
   foreach(var file in new[]{Pending,config,receipt,Path.Combine(Recovery,"current.json")}){
     var valid=File.ReadAllBytes(file);
     File.AppendAllText(file,"!");
     Expect(()=>RecoverSwitch(),"SWITCH_RECOVERY");Check(new FileInfo(file).Length>valid.Length,"KEEP_TAMPERED");
     File.WriteAllBytes(file,valid);
   }
   File.Move(lease,swap);
   File.WriteAllText(lease,"bad");Expect(()=>RecoverSwitch(),"LOCK_CHANGED");
   File.WriteAllText(lease,tx.Pid.ToString());Expect(()=>RecoverSwitch(),"LOCK_CHANGED");
   Check(File.Exists(lease)&&File.Exists(swap),"REPLACED_LEASE");File.Delete(lease);File.Move(swap,lease);
   string lockdir=Path.GetDirectoryName(lease);
   Directory.Move(lockdir,swap);Directory.CreateDirectory(lockdir);
   Expect(()=>RecoverSwitch(),"LOCK_CHANGED");Check(Directory.Exists(lockdir),"EMPTY_REPLACEMENT");
   Directory.Delete(lockdir,false);Directory.Move(swap,lockdir);
   var junction=Path.Combine(Root,"Redirect");
   Directory.Move(junction,foreign);
   Expect(()=>RecoverSwitch(),"REPARSE");
   Directory.Move(foreign,junction);
   MockStore.Entry.SetValue("DisplayName",tx.After);Expect(()=>RecoverSwitch(),"SWITCH_RECOVERY");
   MockStore.Entry.SetValue("DisplayName",tx.Before);
   MockStore.Entry.SetValue("InstallLocation",Root);Expect(()=>RecoverSwitch(),"INSTALL_CONFLICT");
   MockStore.Entry.SetValue("InstallLocation",Target);
   MockStore.Entry.SetValue("NoRepair","1");Expect(()=>RecoverSwitch(),"INSTALL_CONFLICT");MockStore.Entry.SetValue("NoRepair",1);
   byte[] link=File.ReadAllBytes(orig);
   File.AppendAllText(orig,"changed");Expect(()=>RecoverSwitch(),"LINK_CHANGED");
   Check(File.ReadAllBytes(orig).Length>link.Length,"CHANGED_LINK");File.WriteAllBytes(orig,link);
   running=true;Expect(()=>RecoverSwitch(),"DESKTOP_RUNNING");running=false;
   Check(!Directory.Exists(Target)&&System.Linq.Enumerable.SequenceEqual(before,Snapshot(Recovery,tx.Holder))&&
      System.Linq.Enumerable.SequenceEqual(after,Snapshot(tx.Stage,tx.Holder)),"BOTH_PRESERVED");
 }
 static void CrashChain(string zip,string orig,string prefs,string privacy,string cache){
   bool down=zip!=null;
   string before=down?CurrentName:PriorName,after=down?PriorName:CurrentName;
   string links=Path.Combine(Target,@"backups\links\state.json");
   string icons=Hash(orig),receipt=Hash(links),fingerprint=PackageFingerprint(Target);
   File.WriteAllText(privacy,Grant);File.WriteAllText(cache,"not portable");
   Interrupted("reserved-one",()=>SwitchInstall(zip));
   Expect(()=>Install(false,false,""),"SWITCH_RECOVERY");Expect(()=>Remove(true),"SWITCH_RECOVERY");
   Interrupted("reserved",()=>RecoverSwitch());
   Interrupted("moved",()=>RecoverSwitch());
   Check(!Directory.Exists(Target)&&PackageFingerprint(Recovery)==fingerprint&&Registration(null)==before,"GAP");
   NegativeRecovery(orig);
   Interrupted("placed",()=>RecoverSwitch());
   Check(Registration(null)==before&&PackageFingerprint(Recovery)==fingerprint,"PLACED");
   Check(!File.Exists(privacy)&&!File.Exists(cache)&&File.Exists(prefs),"RESET");
   Check(File.Exists(Path.Combine(Target,@".runtime\SAFE")),"SAFE_MODE");
   Check(File.ReadAllText(Path.Combine(Recovery,@".runtime\privacy.json"))==Grant,"OLD_GRANT_STAYS");
   Interrupted("registered",()=>RecoverSwitch());
   Check(Registration(null)==after&&Directory.Exists(Recovery),"REGISTERED");
   Interrupted("committed",()=>RecoverSwitch());
   MockStore.Entry.SetValue("DisplayName",before);Expect(()=>RecoverSwitch(),"INSTALL_CONFLICT");
   MockStore.Entry.SetValue("DisplayName",after);
   Interrupted("trimming",()=>RecoverSwitch());
   string conflict=Path.Combine(Recovery,"keep.txt");
   File.WriteAllText(conflict,"keep");Expect(()=>RecoverSwitch(),"UNEXPECTED_FILES");
   Check(File.ReadAllText(conflict)=="keep","PRESERVE_DURING_CLEANUP");File.Delete(conflict);
   Interrupted("retired",()=>RecoverSwitch());
   Check(!Directory.Exists(Recovery)&&File.Exists(Committed),"LAST_LEASE");
   Interrupted("released",()=>RecoverSwitch());
   Check(RecoverSwitch()==(down?"down":"up")&&RecoverSwitch()=="none"&&RecoverSwitch()=="none","REPEAT");
   Check(ExistingSetup()==(down?"upgrade":"current")&&PackageFingerprint(Target)==(down?R1Files:CurrentPackage.Value),"DESTINATION");
   Check(Hash(links)==receipt&&Hash(orig)==icons&&!File.Exists(privacy)&&!File.Exists(cache)&&Registration(null)==after,"RESUMED");
   foreach(string name in Prefs)Check(File.Exists(Path.Combine(Target,".runtime",name)),"RESUMED_PREFS");
   Check(Directory.GetFileSystemEntries(Root,"App-*").Length==0,"NO_LEFTOVER");
   Console.WriteLine("PASS "+(down?"downgrade":"upgrade")+" interrupted at both reservations, both moves, registration, commit, partial cleanup, retirement and release. Conflicts preserved; repeated resume safe.");
 }
 static void PreviousPreview(string name,string pin,string version){
   string original=Target,zip=Path.Combine(Root,name+".zip");
   if(!File.Exists(zip))return;
   try{
     Target=Path.Combine(Root,name);Directory.CreateDirectory(Target);
     using(var s=File.OpenRead(zip))ExtractContent(Target,s,pin);
     File.WriteAllText(Path.Combine(Target,"installed.flag"),Version);
     var prior=Snapshot(Target,null);
     Expect(()=>ExistingSetup(),"PREVIEW_CONFLICT");
     Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
     Expect(()=>SwitchInstall(Path.Combine(Root,"R1.zip")),"PREVIEW_CONFLICT");
     Check(System.Linq.Enumerable.SequenceEqual(prior,Snapshot(Target,null)),"PREVIEW_UNCHANGED");
     Console.WriteLine("PASS previous "+version+" preserved (neither direction accepted).");
   }finally{Target=original;}
 }
 static void BetaSwitch(string orig,string prefs,string privacy,int n){
  string tail=n==0?"":n.ToString(),zip=Path.Combine(Root,"Beta"+tail+".zip");
  string prior="beta"+tail,files=n==2?Beta2Files:n==1?Beta1Files:BetaFiles;
  if(!File.Exists(zip))return;
  string runtime=Path.GetDirectoryName(prefs),safe=Path.Combine(runtime,"SAFE"),cache=Path.Combine(runtime,"overview-cache.json");
  string links=Path.Combine(Target,@"backups\links\state.json"),state=Path.Combine(Target,"current.json");
  string fresh=PackageFingerprint(Target),icons=Hash(orig),receipt=Hash(links);
  Check(Hash(zip)==(n==2?Beta2Archive:n==1?Beta1Archive:BetaArchive),"BETA_PIN");
  string initialized=Path.Combine(runtime,"privacy.initialized");
  File.WriteAllText(initialized,"");
  File.WriteAllText(prefs,"{\"version\":1,\"settings\":{\"enabled\":false,\"position\":\"left\"}}");
  string updates=Path.Combine(Target,"updates.json");
  File.WriteAllText(privacy,Grant);File.WriteAllText(cache,"not portable");File.WriteAllText(updates,"legacy");
  // Both builds register as DexGraft. A switch must not rewrite a valid key.
  MockStore.FailSwitch=true;
  Interrupted("published",()=>SwitchInstall(zip));
  Check(SwitchRecord.ReadPreparation().Prior==prior&&SwitchRecord.Read(Pending).Prior==prior,"BETA_RECEIPTS");
  Interrupted("moved",()=>RecoverSwitch());
  Check(!Directory.Exists(Target)&&PackageFingerprint(Recovery)==fresh,"BETA_GAP");
  Check(RecoverSwitch()=="down"&&RecoverSwitch()=="none"&&ExistingSetup()==prior&&
        PackageFingerprint(Target)==files&&Registration(null)==CurrentName&&!File.Exists(initialized),"BETA_DOWN");
  Check(File.Exists(safe)&&!File.Exists(privacy)&&!File.Exists(cache)&&!File.Exists(updates)&&File.ReadAllText(prefs).Contains("\"enabled\": false"),"BETA_DATA");
  Check(Hash(orig)==icons&&Hash(links)==receipt,"BETA_LINKS");
  Expect(()=>SwitchInstall(zip),"PREVIEW_CONFLICT");
  MockStore.FailSwitch=false;
  MockStore.Entry.SetValue("DisplayName",PriorName);Expect(()=>SwitchInstall(null),"INSTALL_CONFLICT");
  MockStore.Entry.SetValue("DisplayName",CurrentName);
  foreach(string file in new[]{state,Path.Combine(Target,@"versions\0.15.0\src\runner.mjs"),Path.Combine(Target,"Launcher.exe")}){
    byte[] valid=File.ReadAllBytes(file);
    File.AppendAllText(file,"!");
    Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
    Check(!HasSwitchEvidence()&&new FileInfo(file).Length==valid.Length+1,"BETA_MODIFIED_UNTOUCHED");
    File.WriteAllBytes(file,valid);
  }
  running=true;Expect(()=>SwitchInstall(null),"DESKTOP_RUNNING");running=false;
  string policy=n==2?Grant.Replace("\"history\":false","\"history\":true").Replace("memory","7"):Grant;
  string raw="{\"v\":2,\"entries\":[]",snapshot=raw+",\"sha256\":\""+Digest(raw+"}")+"\"}";
  File.WriteAllText(privacy,policy);File.WriteAllText(initialized,"");
  File.WriteAllText(cache,snapshot);File.WriteAllText(updates,"{\"autoCheck\":false}");
  if(n==2){
    foreach(int age in new[]{1,8}){
      var date=DateTime.UtcNow.AddDays(-age).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'",System.Globalization.CultureInfo.InvariantCulture);
      string prefix="{\"v\":2,\"firstWrite\":\""+date;
      string data=prefix+"\",\"firstWriteHash\":\""+Digest(prefix)+"\",\"entries\":[]";
      File.WriteAllText(cache,data+",\"sha256\":\""+Digest(data+"}")+"\"}");
      Check(KeepOverview(runtime)==(age<7),"DATED_CACHE_EXPIRY");
    }
    File.WriteAllText(cache,snapshot);
  }
  File.SetLastWriteTimeUtc(cache,DateTime.UtcNow.AddDays(-8));
  Check(!KeepOverview(runtime),"EXPIRED_CACHE");
  File.SetLastWriteTimeUtc(cache,DateTime.UtcNow.AddDays(-1));
  DateTime stamp=File.GetLastWriteTimeUtc(cache);
  Check(KeepOverview(runtime)==(n==2),"DISK_HISTORY_POLICY");
  MockStore.FailSwitch=true;
  Interrupted("published",()=>SwitchInstall(null));
  Check(SwitchRecord.ReadPreparation().Prior==prior&&SwitchRecord.Read(Pending).Prior==prior,"BETA_UP_RECEIPTS");
  string staged=Path.Combine(SwitchRecord.Read(Pending).Stage,@".runtime\privacy.json");
  Check(File.ReadAllText(staged)==policy,"BETA_STAGED_POLICY");
  File.AppendAllText(staged,"!");
  Expect(()=>RecoverSwitch(),"SWITCH_RECOVERY");
  Check(File.ReadAllText(privacy)==policy,"BETA_KEEP_ORIGINAL_POLICY");
  File.WriteAllText(staged,policy);
  Interrupted("placed",()=>RecoverSwitch());
  Check(PackageFingerprint(Recovery)==files&&PackageFingerprint(Target)==fresh,"BETA_PLACED");
  Check(RecoverSwitch()=="up"&&RecoverSwitch()=="none"&&ExistingSetup()=="current"&&Registration(null)==CurrentName,"BETA_UP");
  MockStore.FailSwitch=false;
  Check(File.Exists(safe)&&File.ReadAllText(privacy)==policy&&File.Exists(initialized)&&File.ReadAllText(prefs).Contains("\"position\": \"left\""),"BETA_UP_DATA");
  Check(File.ReadAllText(updates)=="{\"autoCheck\":false}","UPDATE_PREFERENCES");
  Check(n==2?File.ReadAllText(cache)==snapshot&&File.GetLastWriteTimeUtc(cache)==stamp:!File.Exists(cache),"RETAIN_ELIGIBLE_CACHE_ONLY");
  Check(Hash(orig)==icons&&Hash(links)==receipt&&!HasSwitchEvidence()&&!Directory.Exists(Recovery),"BETA_UP_LINKS");
  Console.WriteLine("PASS "+prior+" full upgrade and downgrade, pinned files, interrupted resume, preferences, preserved opt-outs and unchanged registration.");
 }
 static void NativeSwitch(string orig,string prefs,string privacy){
  string zip=Path.Combine(Root,"R1.zip");
  Check(ExistingSetup()=="current","PIN_CURRENT");
  Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
  string bad=Path.Combine(Root,"wrong.zip");File.WriteAllText(bad,"do not execute");
  Expect(()=>SwitchInstall(bad),"INTEGRITY");
  Directory.CreateDirectory(Recovery);
  Expect(()=>ExistingSetup(),"SWITCH_RECOVERY");
  Directory.Delete(Recovery,false);
  for(int n=0;n<=2;n++)BetaSwitch(orig,prefs,privacy,n);
  if(!File.Exists(zip)){Console.WriteLine("Native switch skipped: supply -R1Zip to run the historical archive checks.");return;}
  string runtime=Path.GetDirectoryName(prefs),safe=Path.Combine(runtime,"SAFE"),active=Path.Combine(runtime,"active.lock");
  string cache=Path.Combine(runtime,"overview-cache.json"),state=Path.Combine(Target,"current.json");
  string links=Path.Combine(Target,@"backups\links\state.json");
  string fresh=PackageFingerprint(Target),icons=Hash(orig),receipt=Hash(links);
  string seed="{\"version\":1,\"settings\":{\"enabled\":false,\"position\":\"left\"}}";
  File.WriteAllText(privacy,Grant);
  File.WriteAllText(cache,"do not import");
  File.WriteAllText(prefs,seed);
  Check(Hash(zip)==R1Archive,"PIN_R1");
  File.WriteAllText(active,"1");Expect(()=>SwitchInstall(zip),"MANAGER_BUSY");File.Delete(active);
  using(File.Open(prefs,FileMode.Open,FileAccess.Read,FileShare.None))Expect(()=>SwitchInstall(zip),"MANAGER_BUSY");
  running=true;Expect(()=>SwitchInstall(zip),"DESKTOP_RUNNING");running=false;
  File.WriteAllText(prefs,"{}");Expect(()=>SwitchInstall(zip),"IMPORT_INVALID");
  File.WriteAllText(prefs,seed);
  MockStore.FailSwitch=true;Expect(()=>SwitchInstall(zip),"REGISTRATION_FAILED");MockStore.FailSwitch=false;
  Check(File.ReadAllText(privacy)==Grant&&File.ReadAllText(cache)=="do not import"&&File.ReadAllText(prefs)==seed,"DOWN_ROLLBACK_DATA");
  Check(PackageFingerprint(Target)==fresh&&Hash(orig)==icons&&Hash(links)==receipt&&!Directory.Exists(Recovery),"DOWN_ROLLBACK_PROGRAM");
  SwitchInstall(zip);
  Check(ExistingSetup()=="upgrade"&&PackageFingerprint(Target)==R1Files,"DOWN_R1_EXACT");
  Check((string)MockStore.Entry.GetValue("DisplayName","")==PriorName,"DOWN_KEY");
  Check(File.Exists(safe)&&!File.Exists(privacy)&&!File.Exists(cache),"DOWN_SAFE");
  Check(Hash(links)==receipt&&Hash(orig)==icons,"DOWN_IDENTITY");
  foreach(string name in Prefs)Check(File.Exists(Path.Combine(runtime,name)),"DOWN_PREF");
  Check(File.ReadAllText(prefs)!=seed&&File.ReadAllText(prefs).Contains("\"enabled\": false"),"DOWN_REBUILT");
  Expect(()=>SwitchInstall(zip),"PREVIEW_CONFLICT");
  string valid=File.ReadAllText(state);File.AppendAllText(state," ");
  Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
  File.WriteAllText(state,valid);
  string originalScript=Path.Combine(Target,@"versions\0.15.0\src\runner.mjs");
  byte[] adapter=File.ReadAllBytes(originalScript);File.AppendAllText(originalScript,"\n");
  Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
  File.WriteAllBytes(originalScript,adapter);
  string foreign=Path.Combine(Target,"keep.txt");File.WriteAllText(foreign,"keep");
  Expect(()=>SwitchInstall(null),"UNEXPECTED_FILES");Check(File.ReadAllText(foreign)=="keep","NO_FOREIGN_DELETE");File.Delete(foreign);
  byte[] managed=File.ReadAllBytes(orig);File.AppendAllText(orig,"edited");
  Expect(()=>SwitchInstall(null),"LINK_CHANGED");
  Check(Hash(orig)!=icons&&Hash(links)==receipt&&PackageFingerprint(Target)==R1Files,"NO_CHANGED_LINK_OVERWRITE");
  File.WriteAllBytes(orig,managed);
  File.WriteAllText(cache,"do not migrate");
  MockStore.FailSwitch=true;Expect(()=>SwitchInstall(null),"REGISTRATION_FAILED");MockStore.FailSwitch=false;
  MockStore.FailAfter=true;Expect(()=>SwitchInstall(null),"POST_WRITE_FAILURE");
  Check(PackageFingerprint(Target)==R1Files&&File.Exists(cache)&&File.Exists(safe)&&Hash(orig)==icons&&Hash(links)==receipt,"UP_ROLLBACK");
  Check((string)MockStore.Entry.GetValue("DisplayName","")==PriorName&&!Directory.Exists(Recovery),"UP_ROLLBACK_KEY");
  SwitchInstall(null);
  Check(ExistingSetup()=="current"&&PackageFingerprint(Target)==fresh,"UP_EXACT");
  Check((string)MockStore.Entry.GetValue("DisplayName","")==CurrentName,"UP_KEY");
  Check(File.Exists(safe)&&!File.Exists(privacy)&&!File.Exists(cache),"UP_NO_CONSENT");
  Check(Hash(links)==receipt&&Hash(orig)==icons,"UP_LINKS");
  foreach(string name in Prefs)Check(File.Exists(Path.Combine(runtime,name)),"UP_PREF");
  Check(File.ReadAllText(prefs).Contains("\"position\": \"left\""),"UP_REBUILT");
  Check(!Directory.Exists(Recovery)&&Directory.GetDirectories(Root,"App-*").Length==0,"NO_RETIRED");
  Expect(()=>SwitchInstall(null),"PREVIEW_CONFLICT");
  PreviousPreview("Previous","0a93462f85ab16be1a2e9f6e1b1faefc1ebb239bc88d63007faa49f97ef01aa0","0.15.0.3");
  PreviousPreview("Previous4","__PREVIOUS4__","0.15.0.4");
  PreviousPreview("Previous5","__PREVIOUS5__","0.15.0.5");
  MockStore.FailSwitch=true;
  Interrupted("reverse-gap",()=>SwitchInstall(zip));
  MockStore.FailSwitch=false;
  Check(!Directory.Exists(Target)&&File.Exists(Reverting),"REVERSE_GAP");
  Interrupted("reverse-back",()=>RecoverSwitch());
  Interrupted("trimming",()=>RecoverSwitch());
  Check(RecoverSwitch()=="reverted"&&ExistingSetup()=="current"&&Hash(orig)==icons&&Hash(links)==receipt,"REVERSED");
  CrashChain(zip,orig,prefs,privacy,cache);
  CrashChain(null,orig,prefs,privacy,cache);
  ProcessRecovery(orig,prefs,privacy,cache);
  Console.WriteLine("PASS R1 full switch in both directions, integrity, busy host, import, backup and rollback.");
 }
 static void InitLabRoot(){
  Root=Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location);
  Check(Path.GetFileName(Root).StartsWith("NativeLab-"),"ROOT_NAME");
  Target=Here=Path.Combine(Root,"App");Me=Path.Combine(Here,"Maintenance.exe");LabTemp=Path.Combine(Root,"Temp");
  Guard(Root);
  Check(Path.GetFileName(Path.GetDirectoryName(Root)).Equals("work",StringComparison.OrdinalIgnoreCase),"WORK_SCOPE");
 }
 static void RunLab(){
  var orig=Path.Combine(Root,@"Desktop\ChatGPT.lnk");string initial=Hash(orig);
  var prefs=Path.Combine(Target,@".runtime\settings.json");
  capable=false;
  Expect(()=>Install(true,true,""),"UNSUPPORTED_HOST");
  Check(!Directory.Exists(Target)&&MockStore.Entry==null,"NO_PACKAGE");
  capable=true;
  MockStore.Fail=true;
  Expect(()=>Install(true,true,""),"REGISTRATION_FAILED");
  Check(!Directory.Exists(Target)&&Hash(orig)==initial&&MockStore.Entry==null,"UNDO_INSTALL");
  MockStore.Fail=false;
  Install(true,true,"");
  Check(Hash(orig)!=initial&&MockStore.Entry!=null,"INSTALLED");
  Check((string)MockStore.Entry.GetValue("InstallLocation","")==Target,"REGISTERED");
  Check((string)MockStore.Entry.GetValue("DisplayName","")=="DexGraft","DISPLAY_NAME");
  Check((string)MockStore.Entry.GetValue("DisplayVersion","")==Version,"BASE_VERSION");
  Expect(()=>Install(false,false,""),"INSTALL_CONFLICT");
  Check(File.Exists(Path.Combine(Target,"installed.flag"))&&MockStore.Entry!=null,"NO_OVERLAY");
  foreach(var doc in new[]{"LICENSE","PRIVACY.md","THIRD_PARTY_NOTICES.md",@"licenses\Node-LICENSE.txt",@"licenses\Node-extra.txt",@"licenses\agy-powertools-LICENSE.txt"}){
    Check(new FileInfo(Path.Combine(Target,doc)).Length>0,"DOCUMENT");
  }
  var custom=Path.Combine(Target,@"licenses\personal-license.txt");File.WriteAllText(custom,"keep");
  Expect(()=>Remove(false),"UNEXPECTED_FILES");Check(File.Exists(custom),"KEEP_UNKNOWN_NOTICE");File.Delete(custom);
  Check(Directory.GetFiles(Path.Combine(Root,"Startup"),"*.lnk").Length==1,"LOGIN");
  Directory.CreateDirectory(Path.GetDirectoryName(prefs));
  File.WriteAllText(prefs,"{}");
  var privacy=Path.Combine(Target,@".runtime\privacy.json");
  NativeLanguage(privacy);
  NativeSwitch(orig,prefs,privacy);
  // Signed online payloads and retained program backups may be present on
  // uninstall. Never classify unrelated files or user state as a backup.
  string online=Path.Combine(Target,"online");
  string backup=Path.Combine(online,"backup-"+Guid.NewGuid().ToString());
  Directory.CreateDirectory(Path.Combine(backup,@"versions\0.15.0\src"));
  File.WriteAllText(Path.Combine(backup,@"versions\0.15.0\src\runner.mjs"),"fixture");
  File.WriteAllText(Path.Combine(online,Guid.NewGuid().ToString()+".pkg"),"fixture");
  File.WriteAllText(Path.Combine(online,"worker-"+new string('a',64)+".exe"),"fixture");
  foreach(string file in new[]{Path.Combine(online,"switch.json"),Path.Combine(backup,"updates.json"),Path.Combine(backup,"my-file.txt")}){
    File.WriteAllText(file,"keep");
    Expect(()=>Remove(false),"UNEXPECTED_FILES");
    Check(File.ReadAllText(file)=="keep","KEEP_UNKNOWN_ONLINE_FILE");
    File.Delete(file);
  }
  Inventory(Target,"",true);
  File.WriteAllText(prefs,"{}");
  File.WriteAllText(privacy,"{}");
  File.WriteAllText(Path.Combine(Target,@".runtime\privacy.initialized"),"");
  var foreign=privacy+".backup";
  File.WriteAllText(foreign,"keep");
  Expect(()=>Remove(false),"UNEXPECTED_FILES");Check(File.Exists(foreign),"KEEP_UNKNOWN_PRIVACY");File.Delete(foreign);
  var blocked=Path.Combine(Target,"must-not-delete.txt");File.WriteAllText(blocked,"keep");
  Expect(()=>Remove(false),"UNEXPECTED_FILES");Check(File.Exists(blocked),"NO_DELETE");File.Delete(blocked);
  English=true;
  Remove(false);
  English=false;
  Check(File.ReadAllText(prefs)=="{}"&&Hash(orig)==initial&&MockStore.Entry==null,"KEEP");
  Check(!File.Exists(privacy)&&!File.Exists(Path.Combine(Target,@".runtime\privacy.initialized")),"NO_RETAINED_CONSENT");
  Check(Directory.GetFiles(Path.Combine(Root,"Startup")).Length==0,"UNLINK");
  MockStore.Fail=true;
  Expect(()=>Install(true,true,""),"REGISTRATION_FAILED");
  Check(File.ReadAllText(prefs)=="{}"&&Hash(orig)==initial&&MockStore.Entry==null,"RETAINED_ROLLBACK");
  MockStore.Fail=false;
  Install(false,false,"");
  Check(File.ReadAllText(prefs)=="{}"&&Hash(orig)==initial,"REINSTALL");
  Check(!File.Exists(privacy),"NO_IMPLICIT_CONSENT");
  File.WriteAllText(privacy,"{}");
  Remove(true);
  Check(!Directory.Exists(Target)&&MockStore.Entry==null&&Hash(orig)==initial,"PURGE");
  Console.WriteLine("PASS native install, registration rollback, opt-in links, keep, reinstall and purge: "+checks+" checks.");
 }
}
}
'@
[IO.File]::WriteAllText((Join-Path $lab 'Test.cs'),$test.Replace('__LAB_NONCE__',[guid]::NewGuid().ToString('N')).Replace('__PREVIOUS4__',$previous4Hash).Replace('__PREVIOUS5__',$previous5Hash).Replace('__HASH__',$hash).Replace('__MAINT__',$maintenanceHash),[Text.UTF8Encoding]::new($true))
$links=Join-Path $PSScriptRoot '..\src\shortcuts.ps1'
if ([IO.File]::ReadAllText($links) -notmatch 'if \(\$SandboxDir\) \{ return \}') {throw 'Missing sandbox'}
Copy-Item -LiteralPath $links -Destination (Join-Path $lab 'shortcuts.ps1')
$exe=Join-Path $lab 'Lab.exe'
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /r:System.IO.Compression.dll /r:System.Web.Extensions.dll "/resource:$bundle,bundle" "/out:$exe" /define:SETUP /define:DEXGRAFT_REVIEW /define:SWITCH_LAB @subjects (Join-Path $lab 'Test.cs') (Join-Path $PSScriptRoot 'native-process.cs')
if ($LASTEXITCODE) {throw 'Compilation failed'}
& $exe
if ($LASTEXITCODE) {throw "Native lab failed in $lab"}
Write-Output $lab
