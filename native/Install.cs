using System;
using System.IO;
using System.IO.Compression;
using Microsoft.Win32;
using System.Threading;
using System.Diagnostics;
using System.Linq;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Windows.Forms;
namespace Powertools {
static partial class App {
 const string Key=@"Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexPowertools";
 static readonly string[] Prefs={"settings.json","model-cache.json","insights.json","tasks.json","appearance.json","pricing-options.json","quota-options.json","overview-options.json","agent-options.json","thinking-options.json","ux-options.json"};
 // FindFirstFileW returns the tag of the link itself in WIN32_FIND_DATAW.dwReserved0.
 [StructLayout(LayoutKind.Explicit,Size=592)]
 struct FindData {
   [FieldOffset(0)] public FileAttributes Attributes;
   [FieldOffset(36)] public uint ReparseTag;
 }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]
 static extern IntPtr FindFirstFile(string path,out FindData data);
 [DllImport("kernel32.dll")]
 static extern bool FindClose(IntPtr search);
 static bool CloudDirectory(FindData data){
   const FileAttributes required=FileAttributes.Directory|FileAttributes.ReparsePoint;
   // MS-FSCC IO_REPARSE_TAG_CLOUD through _F. No other 0x9000xxxx tag qualifies.
   return (data.Attributes&required)==required&&(data.ReparseTag&0xffff0fffu)==0x9000001au;
 }
 static void Guard(string path){
   var ancestors=new Stack<string>();
   for(var d=new DirectoryInfo(path);d!=null;d=d.Parent)ancestors.Push(d.FullName);
   foreach(string name in ancestors){
     FileAttributes attrs;
     try{attrs=File.GetAttributes(name);}
     catch(FileNotFoundException){continue;}
     catch(DirectoryNotFoundException){continue;}
     if((attrs&FileAttributes.ReparsePoint)==0)continue;
     FindData data;
     IntPtr search=FindFirstFile(name,out data);
     if(search==new IntPtr(-1))throw new Exception("UNSAFE_DIRECTORY");
     try{if(!CloudDirectory(data))throw new Exception("UNSAFE_DIRECTORY");}
     finally{FindClose(search);}
   }
 }
 // Legacy uninstallers reject these optional slots as unknown files.
 // Check metadata only, without opening the user's preferences.
 internal static bool HasThinkingOptions(string home){return HasOptionalSlot(home,"thinking-options.json");}
 internal static bool HasUxOptions(string home){return HasOptionalSlot(home,"ux-options.json",8192);}
 static bool HasOptionalSlot(string home,string name,long limit=Int64.MaxValue){
   Guard(home);Plain(home);
   string runtime=Path.Combine(home,".runtime");
   try{
     Plain(runtime);
     if(!Directory.Exists(runtime))throw new Exception("UNEXPECTED_FILES");
     string slot=Path.Combine(runtime,name);
     Plain(slot);
     if(Directory.Exists(slot))throw new Exception("UNEXPECTED_FILES");
     if(new FileInfo(slot).Length>limit)throw new Exception("IMPORT_INVALID");
     return true;
   }catch(FileNotFoundException){return false;}
   catch(DirectoryNotFoundException){return false;}
 }
 // Older preference readers reject the new field, even in the previous
 // generation. Setup checks the normalized output of the pinned writer.
 internal static bool HasLiveAgentOption(string home){
   Guard(home);Plain(home);
   string runtime=Path.Combine(home,".runtime");
   try{
     Plain(runtime);
     string slot=Path.Combine(runtime,"agent-options.json");
     Plain(slot);
     using(var file=File.OpenRead(slot)){
       if(file.Length>8192)throw new Exception("IMPORT_INVALID");
       using(var reader=new StreamReader(file))return reader.ReadToEnd().Contains("\"agentLive\"");
     }
   }catch(FileNotFoundException){return false;}
   catch(DirectoryNotFoundException){return false;}
 }
 internal static bool OnlinePending(string home){
   Guard(home);
   string online=Path.Combine(home,"online");
   try{
     Plain(online);
     Plain(Path.Combine(online,"switch.json"));
     return true;
   }catch(FileNotFoundException){return false;}
   catch(DirectoryNotFoundException){return false;}
 }
 static bool HasSwitchEvidence(){
   foreach(var suffix in new[]{"-switch-recovery-v1","-switch-v2.preparing","-switch-v2.pending","-switch-v2.committed","-switch-v2.reverting","-switch-v2.reverted"}){
     try{File.GetAttributes(Target+suffix);return true;}
     catch(FileNotFoundException){}catch(DirectoryNotFoundException){}
   }
   return false;
 }
 static void CheckTree(string p){
   Plain(p);foreach(string f in Directory.GetFiles(p))Plain(f);
   foreach(string d in Directory.GetDirectories(p))CheckTree(d);
 }
 static void DeleteOwnedTree(string p,string parent){
   if(!Same(Path.GetDirectoryName(p),parent))throw new Exception("UNSAFE_DIRECTORY");
   if(!Directory.Exists(p))return;
   Guard(p);CheckTree(p);Directory.Delete(p,true);
 }
 public static void Extract(string dir){
   if(Directory.Exists(dir)||File.Exists(dir))throw new Exception("INSTALL_CONFLICT");
   Guard(dir);Directory.CreateDirectory(dir);
   using(Stream stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("bundle")){
     if(stream==null)throw new Exception("NO_BUNDLE");
     ExtractContent(dir,stream,Build.BundleHash);
   }
 }
 static void ExtractContent(string dir,Stream stream,string fingerprint,Action<string> make=null,Action<string> record=null){
     using(var h=SHA256.Create()){
       if(BitConverter.ToString(h.ComputeHash(stream)).Replace("-","").ToLowerInvariant()!=fingerprint)throw new Exception("INTEGRITY");
     }
     stream.Position=0;
     using(var archive=new ZipArchive(stream,ZipArchiveMode.Read)){
       long bytes=0;
       foreach(var e in archive.Entries){
         var name=e.FullName.Replace('/','\\');
         if(name.Contains(":")||name.Split('\\').Any(x=>x==""||x=="."||x==".."))throw new Exception("UNSAFE_FILENAME");
         var p=Path.GetFullPath(Path.Combine(dir,name));
         if(!p.StartsWith(dir+"\\",StringComparison.OrdinalIgnoreCase)||(bytes+=e.Length)>180*1024*1024)throw new Exception("UNSAFE_FILENAME");
         string parent=Path.GetDirectoryName(p);
         if(make!=null)make(parent);else Directory.CreateDirectory(parent);
         Guard(parent);
         using(var output=new FileStream(p,FileMode.CreateNew,FileAccess.Write))
         using(var input=e.Open())input.CopyTo(output);
         if(record!=null)record(p);
       }
     }
 }

 static readonly string[] RootFiles={"Launcher.exe","Maintenance.exe","current.json","powertools.json","updates.json","START-HERE.txt","installed.flag","uninstall.pending",
   "LICENSE","THIRD_PARTY_NOTICES.md","PRIVACY.md"};
 // Only an in-place upgrade between compatible builds carries privacy choices.
 // A general preference import must never import these two files.
 static readonly string[] Cache={"overview-cache.json","price-book.json","price-fx.json","privacy.json","privacy.initialized","status.json","switch-error.json","SAFE","RELOAD","active.lock"};
 static bool Match(string text,string rule){return System.Text.RegularExpressions.Regex.IsMatch(text,@"\A(?:"+rule+@")\z");}
 static void Acquire(Mutex mutex){
   try{if(!mutex.WaitOne(0))throw new Exception("MANAGER_BUSY");}
   catch(AbandonedMutexException){} // WaitOne granted ownership.
 }
 static bool Owned(string name,bool directory){
   if(name=="online")return directory;
   if(name.StartsWith("online/")){
     if(!directory&&Match(name,@"online/(?:[0-9a-f-]{36}\.pkg|worker-[a-f0-9]{64}\.exe)"))return true;
     if(!directory&&Match(name,@"online/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.pkg\.tmp"))return true;
     var path=name.Split('/');
     if(path.Length<2||!Match(path[1],@"(?:backup|next)-[0-9a-f-]{36}"))return false;
     if(path.Length==2)return directory;
     var rel=String.Join("/",path.Skip(2));
     if(!Match(rel,@"(?:runtime|licenses|versions|bootstrap)(?:/.+)?|Launcher\.exe|Maintenance\.exe|current\.json|powertools\.json|START-HERE\.txt|LICENSE|PRIVACY\.md|THIRD_PARTY_NOTICES\.md"))return false;
     return Owned(rel,directory);
   }
   if(directory)return Match(name,@"runtime|bootstrap|licenses|\.runtime|backups(?:/links)?|(?:versions|staging)|(?:versions/\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)(?:\.\d+)?)?|staging/update-[a-zA-Z0-9_-]{6})(?:/src)?");
   if(RootFiles.Contains(name)||name=="licenses/agy-powertools-LICENSE.txt"||name=="licenses/Node-extra.txt")return true;
   if(Match(name,@"(?:updates|current)\.json\.[a-f0-9-]{36}\.tmp|\.runtime/status\.json\.[0-9]{1,10}\.new"))return true;
   if(name.StartsWith(".runtime/")){
     var file=name.Substring(9);
     if(file.EndsWith(".tmp")&&Match(file,@".+\.[a-f0-9-]{36}\.tmp"))file=file.Substring(0,file.Length-41);
     return Prefs.Contains(file)||Cache.Contains(file);
   }
   return Match(name,@"runtime/node\.exe|bootstrap/(?:controller|version-store)\.mjs|licenses/Node-LICENSE\.txt|backups/links/(?:state\.json|[A-Fa-f0-9]{64}\.bin)|(?:versions/\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)(?:\.\d+)?)?|staging/update-[a-zA-Z0-9_-]{6})/src/[A-Za-z0-9_-]+\.(?:mjs|js|cmd|ps1|css)");
 }
 static void Inventory(string dir,string prefix,bool exclusive,string holder=null,bool beforeRestore=false){
   Plain(dir);
   foreach(string path in Directory.GetFileSystemEntries(dir)){
     Plain(path);
     bool folder=Directory.Exists(path);
     string name=prefix+Path.GetFileName(path);
     // Only the preflight may defer a regular commit marker to the exclusive
     // shortcut restore. All subsequent checks still require its absence.
     if(beforeRestore&&!folder&&name=="backups/links/commit.lock")continue;
     if(!Owned(name,folder)&&!(holder!=null&&(folder?name=="lifecycle.lock":name=="lifecycle.lock/"+holder)))throw new Exception("UNEXPECTED_FILES");
     if(folder)Inventory(path,name+"/",exclusive,holder,beforeRestore);
     else if(exclusive){
       if((File.GetAttributes(path)&FileAttributes.ReadOnly)!=0)throw new Exception("MANAGER_BUSY");
       try{using(File.Open(path,FileMode.Open,FileAccess.Read,FileShare.None)){}}
       catch(IOException){throw new Exception("MANAGER_BUSY");}
     }
   }
 }
 static void CheckRetained(string root){
   Guard(root);
   HasUxOptions(root);
   foreach(var p in Directory.GetFileSystemEntries(root)){
     if(Path.GetFileName(p)!=".runtime"||!Directory.Exists(p))throw new Exception("INSTALL_CONFLICT");
     Plain(p);
     foreach(var file in Directory.GetFileSystemEntries(p)){
       Plain(file);
       if(!File.Exists(file)||!Prefs.Contains(Path.GetFileName(file))||new FileInfo(file).Length>524288)throw new Exception("UNEXPECTED_FILES");
     }
   }
 }
 static void CopyPrefs(string root,string to){
   HasUxOptions(root);
   string src=Path.Combine(root,".runtime"),dest=Path.Combine(to,".runtime");
   if(!Directory.Exists(src))return;
   foreach(var name in Prefs){
     string from=Path.Combine(src,name),file=Path.Combine(dest,name);
     if(!File.Exists(from))continue;
     Plain(from);
     Directory.CreateDirectory(dest);Plain(dest);
     File.Copy(from,file,false);
     if(Hash(file)!=Hash(from))throw new Exception("INTEGRITY");
   }
 }
 static void Register(){
   // Respect foreign/stale keys even on machines with no existing application directory.
   using(var existing=Registry.CurrentUser.OpenSubKey(Key)){
     if(existing!=null)throw new Exception("INSTALL_CONFLICT");
   }
   bool created=false;
   try{
     using(var key=Registry.CurrentUser.CreateSubKey(Key)){
       if(key.ValueCount!=0||key.SubKeyCount!=0)throw new Exception("INSTALL_CONFLICT");
       created=true;
       string tool=Path.Combine(Target,"Maintenance.exe");
       key.SetValue("InstallLocation",Target);
       key.SetValue("DisplayName","DexGraft");key.SetValue("DisplayVersion",Version);
       key.SetValue("DisplayIcon",Path.Combine(Target,"Launcher.exe"));
       key.SetValue("UninstallString",Quote(tool)+" --uninstall");key.SetValue("ModifyPath",Quote(tool));
       key.SetValue("NoRepair",1,RegistryValueKind.DWord);
     }
   }catch{
     if(created)Registry.CurrentUser.DeleteSubKey(Key,false);
     throw;
   }
 }
 public static Dictionary<string,object> Install(bool reuse,bool login,string legacy){
   var parent=Path.GetDirectoryName(Target);Guard(Target);
   string stage=Path.Combine(parent,"CodexPowertools-setup-"+Guid.NewGuid().ToString("N"));
   string preserved=Target+"-retained-v1";
   bool moved=false,prior=false,links=false;int imported=0;
   using(var mutex=new Mutex(false,@"Local\CodexPowertools-Setup-v1")){
     Acquire(mutex);
     try{
       if(HasSwitchEvidence())throw new Exception("SWITCH_RECOVERY");
       if(Directory.Exists(preserved)){
         CheckRetained(preserved);
         if(Directory.Exists(Target))throw new Exception("REPAIR_REQUIRED");
         Directory.Move(preserved,Target);
       }
       if(Directory.Exists(Target)){
         CheckRetained(Target);
         if(Directory.Exists(Path.Combine(Target,".runtime"))&&legacy!="")throw new Exception("EXISTING_DATA");
       }
       using(var key=Registry.CurrentUser.OpenSubKey(Key)){
         if(key!=null)throw new Exception("INSTALL_CONFLICT");
       }
       Extract(stage);
       var pre=Call(stage,"probe");
       if(!pre.Yes("trusted")||!pre.Yes("capable"))throw new Exception("UNSUPPORTED_HOST");
       if(legacy!="")imported=int.Parse(Call(stage,"migrate",legacy).Get("imported"));
       if(Directory.Exists(Target)){
         CheckRetained(Target);
         CopyPrefs(Target,stage);
         Directory.Move(Target,preserved);prior=true;
       }
       File.WriteAllText(Path.Combine(stage,"installed.flag"),Version);
       Directory.Move(stage,Target);moved=true;
       var result=Call(Target,"apply",reuse?"1":"0",login?"1":"0");links=true;
       Register();
       if(prior){
         try{CheckRetained(preserved);DeleteOwnedTree(preserved,parent);}
         catch{return new Dictionary<string,object>{{"retained",true}};}
       }
       return new Dictionary<string,object>{{"imported",imported},{"adapted",result.Get("adapted")}};
     }catch{
       if(moved){
         if(links||Directory.Exists(Path.Combine(Target,"backups","links")))Call(Target,"restore");
         Inventory(Target,"",true);
         Directory.Move(Target,stage);
       }
       if(prior)Directory.Move(preserved,Target);
       if(Directory.Exists(stage)){Inventory(stage,"",true);DeleteOwnedTree(stage,parent);}
       throw;
     }finally{mutex.ReleaseMutex();}
   }
 }
 static void CheckIdentity(string home,string token){
   Guard(home);
   string flag=Path.Combine(home,"installed.flag");
   Plain(flag);
   if(new FileInfo(flag).Length>32||File.ReadAllText(flag)!=Version)throw new Exception("UNKNOWN_INSTALL");
   if(token!=null){
     string pending=Path.Combine(home,"uninstall.pending");
     Plain(pending);
     if(!Match(token,"[a-f0-9]{32}")||File.ReadAllText(pending)!=token)throw new Exception("UNKNOWN_INSTALL");
   }
 }
 static string CleanupPath(string token){return Target+"-uninstall-"+token+".exe";}
 static string FinishArgs(string owner,bool purge,string token){
   return "--finish "+owner+(purge?" purge ":" keep ")+token+(English?" en":" zh-CN");
 }
 public static void Remove(bool purge){
   if(!Same(Here,Target))throw new Exception("UNKNOWN_INSTALL");
   if(HasSwitchEvidence())throw new Exception("SWITCH_RECOVERY");
   CheckIdentity(Target,null);
   if(!purge)HasUxOptions(Target);
   if(!File.Exists(Path.Combine(Target,"backups","links","pending.json"))&&!File.Exists(Path.Combine(Target,"boot.pid"))&&!Directory.Exists(Path.Combine(Target,"lifecycle.lock")))Inventory(Target,"",false,beforeRestore:true);
   var token=Guid.NewGuid().ToString("N");
   // A retry can outlive TEMP. Never put an uninstall command in a shared
   // temporary directory or leave it pointing at a detached Maintenance.exe.
   string copy=CleanupPath(token);bool requested=false,created=false;
   try{
     File.Copy(Me,copy,false);created=true;
     Plain(copy);
     using(File.OpenRead(copy)){
       if(Hash(copy)!=Hash(Me))throw new Exception("INTEGRITY");
       Call(Target,"uninstall",token);requested=true;
       CheckIdentity(Target,token);
       Inventory(Target,"",false);
       Open(copy,FinishArgs(Process.GetCurrentProcess().Id.ToString(),purge,token));
     }
   }catch{
     try{
       if(requested){
         CheckIdentity(Target,token);
         File.Delete(Path.Combine(Target,"uninstall.pending"));
       }
     }finally{if(created)File.Delete(copy);}
     throw;
   }
 }
 static void Clean(string dir,bool purge,string token,Action registerRetry=null){
   CheckIdentity(dir,token);
   string parent=Path.GetDirectoryName(dir),retired=dir+"-removing-"+token;
   if(Directory.Exists(retired))throw new Exception("INSTALL_CONFLICT");
   foreach(var name in new[]{"boot.pid","updates.lock","lifecycle.lock","backups\\links\\commit.lock"})
     if(File.Exists(Path.Combine(dir,name))||Directory.Exists(Path.Combine(dir,name)))throw new Exception("MANAGER_BUSY");
   Inventory(dir,"",true);
   // Detach the whole installation before deleting any executable. The original
   // tree remains usable if the rename fails, including another running copy.
   Directory.Move(dir,retired);
   try{
     Inventory(retired,"",true);
     if(!purge)CopyPrefs(retired,dir);
     if(registerRetry!=null)registerRetry();
   }catch{
     if(Directory.Exists(dir)){CheckRetained(dir);DeleteOwnedTree(dir,parent);}
     Directory.Move(retired,dir);throw;
   }
   DeleteRetired(dir,token);
 }
 // The token is removed last. A retry may find a partially deleted tree,
 // an empty directory or no directory at all after a registry failure.
 static void DeleteRetired(string dir,string token){
   string retired=dir+"-removing-"+token,marker=Path.Combine(retired,"uninstall.pending");
   Guard(retired);
   try{Plain(retired);}catch(DirectoryNotFoundException){return;}catch(FileNotFoundException){return;}
   Inventory(retired,"",true);
   if(Directory.GetFileSystemEntries(retired).Length!=0){
     Plain(marker);
     if(new FileInfo(marker).Length!=32||File.ReadAllText(marker)!=token)throw new Exception("UNKNOWN_INSTALL");
     foreach(var path in Directory.GetFileSystemEntries(retired)){
       if(Same(path,marker))continue;
       Plain(path);
       if(Directory.Exists(path))DeleteOwnedTree(path,retired);
       else File.Delete(path);
     }
     File.Delete(marker);
   }
   Directory.Delete(retired,false);
 }
 static void CleanupRegistration(string expected,string next=null){
   using(var k=Registry.CurrentUser.OpenSubKey(Key,next!=null)){
     if(k==null||k.SubKeyCount!=0||k.ValueCount!=7||
        !Object.Equals(k.GetValue("InstallLocation",null),Target)||
        !Object.Equals(k.GetValue("ModifyPath",null),Quote(Path.Combine(Target,"Maintenance.exe")))||
        !Object.Equals(k.GetValue("DisplayName",null),"DexGraft")||
        !Object.Equals(k.GetValue("DisplayVersion",null),Version)||
        !Object.Equals(k.GetValue("DisplayIcon",null),Path.Combine(Target,"Launcher.exe"))||
        !Object.Equals(k.GetValue("NoRepair",null),1)||
        k.GetValueKind("UninstallString")!=RegistryValueKind.String||
        !Object.Equals(k.GetValue("UninstallString",null),expected))throw new Exception("INSTALL_CONFLICT");
     if(next!=null){
       try{
         k.SetValue("UninstallString",next);k.Flush();
         if(!Object.Equals(k.GetValue("UninstallString",null),next))throw new Exception("INSTALL_CONFLICT");
       }catch{
         if(Object.Equals(k.GetValue("UninstallString",null),next))k.SetValue("UninstallString",expected);
         throw;
       }
     }
   }
 }
 // Remove only the verified helper image after it exits. No generated
 // script, interpolated command text, recursive deletion or reboot task.
 static Process StartCleanup(string digest){
   // .NET Framework's redirected StandardInput can start with a UTF-8
   // preamble even when the hidden shell uses a different console code page.
   const string script="$ErrorActionPreference='Stop';[Console]::WriteLine('ready');"+
     "$reader=[IO.StreamReader]::new([Console]::OpenStandardInput());if($reader.ReadLine() -cne 'done'){exit 1};"+
     "$p=$env:DG_CLEAN_FILE;for($i=0;$i -lt 80;$i++){try{"+
     "if([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint){exit 2};"+
     "$f=[IO.File]::Open($p,'Open','Read','Read,Delete');try{"+
     "$h=[Security.Cryptography.SHA256]::Create();try{"+
     "if([BitConverter]::ToString($h.ComputeHash($f)).Replace('-','') -ne $env:DG_CLEAN_HASH){exit 3}"+
     "}finally{$h.Dispose()};[IO.File]::Delete($p)}finally{$f.Dispose()};exit 0"+
     "}catch [IO.IOException]{}catch [UnauthorizedAccessException]{};[Threading.Thread]::Sleep(125)};exit 4";
   var system=Environment.SystemDirectory;
   var command=new ProcessStartInfo(Path.Combine(system,@"WindowsPowerShell\v1.0\powershell.exe"),
     "-NoProfile -NonInteractive -NoLogo -Command "+Quote(script)){
       WorkingDirectory=system,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardOutput=true};
   command.EnvironmentVariables.Clear();
   command.EnvironmentVariables["SystemRoot"]=Path.GetDirectoryName(system);
   command.EnvironmentVariables["DG_CLEAN_FILE"]=Me;
   command.EnvironmentVariables["DG_CLEAN_HASH"]=digest;
   var child=Process.Start(command);
   try{
     var ready=child.StandardOutput.ReadLineAsync();
     if(!ready.Wait(8000)||ready.Result!="ready")throw new Exception("CLEANUP_RETRY");
     return child;
   }catch{
     try{if(!child.HasExited)child.Kill();}catch{}
     child.Dispose();throw;
   }
 }
 static void SignalCleanup(Process child){
   try{using(child)using(var input=child.StandardInput)input.WriteLine("done");}
   catch{} // A failed handoff must not mask the original result.
 }
 static void Finish(string parent,bool purge,string token){
   if(!Match(token,"[a-f0-9]{32}")||!Same(Me,CleanupPath(token)))throw new Exception("UNKNOWN_INSTALL");
   Guard(Here);Plain(Me);
   string hash=Hash(Me),retry="retry-"+hash;
   string original=Quote(Path.Combine(Target,"Maintenance.exe"))+" --uninstall";
   string resume=Quote(Me)+" "+FinishArgs(retry,purge,token);
   bool continuing=parent==retry,registered=continuing,done=false,owned=false;
   Process release=null;
   try{
     if(!continuing){
       int id;if(!int.TryParse(parent,out id)||id<=0)throw new Exception("UNKNOWN_INSTALL");
       CheckIdentity(Target,token);
       if(hash!=Hash(Path.Combine(Target,"Maintenance.exe")))throw new Exception("UNKNOWN_INSTALL");
       owned=true;
       try{using(var p=Process.GetProcessById(id)){if(!p.WaitForExit(20000))throw new Exception("MANAGER_BUSY");}}catch(ArgumentException){}
     }
     using(var mutex=new Mutex(false,@"Local\CodexPowertools-Setup-v1")){
       Acquire(mutex);
       try{
         if(HasSwitchEvidence())throw new Exception("SWITCH_RECOVERY");
         if(continuing){
           CleanupRegistration(resume);
           if(Directory.Exists(Target))CheckRetained(Target);
           DeleteRetired(Target,token);
         }else{
           CheckIdentity(Target,token);
           if(hash!=Hash(Path.Combine(Target,"Maintenance.exe")))throw new Exception("UNKNOWN_INSTALL");
           CleanupRegistration(original);
           Clean(Target,purge,token,delegate{CleanupRegistration(original,resume);registered=true;});
         }
         CleanupRegistration(resume);
         release=StartCleanup(hash);
         CleanupRegistration(resume);
         Registry.CurrentUser.DeleteSubKey(Key,false);
         done=true;
       }finally{mutex.ReleaseMutex();}
     }
     MessageBox.Show(purge?T("已卸载并清除插件数据。","Uninstalled. Local add-on data was removed."):T("已卸载。已保留普通偏好，重装时隐私选项恢复默认。","Uninstalled. General preferences were kept. Privacy settings return to their defaults on reinstall."),"DexGraft");
   }catch{
     if(registered&&!done)throw new Exception("CLEANUP_RETRY");
     throw;
   }finally{
     // An early timeout or a failed detach leaves Maintenance in place. Never
     // discard a registered retry helper, even if a registry write threw.
     try{
       if(owned&&!registered){
         CleanupRegistration(original);
         release=StartCleanup(hash);
       }
       if(release!=null){
         // The caller can still display an error dialog after Finish throws.
         // Start bounded delete retries only when that dialog is closed.
         if(done||!registered)AppDomain.CurrentDomain.ProcessExit+=delegate{SignalCleanup(release);};
         else using(release)release.StandardInput.Close();
       }
     }catch{} // Preserve the original outcome if the helper is unavailable.
   }
 }
 // Use only disposable fixtures underneath a freshly extracted test installation.
 internal static void DryRun(string path){
   Guard(path);
   if(Same(path,Target)||!File.Exists(Path.Combine(path,"powertools.json")))throw new Exception("UNKNOWN_INSTALL");
   Inventory(path,"",true);
   string token=Guid.NewGuid().ToString("N");
   // Extraction already requires a fresh private parent. Keep the cleanup
   // fixture short even on machines with the legacy Win32 path limit.
   var child=Path.Combine(path,"lab");
   if(Directory.Exists(child)||File.Exists(child))throw new Exception("INSTALL_CONFLICT");
   foreach(bool purge in new[]{false,true}){
     var data=Path.Combine(child,".runtime");
     Directory.CreateDirectory(data);
     var backups=Path.Combine(child,"backups","links");
     Directory.CreateDirectory(backups);
     File.WriteAllText(Path.Combine(backups,new string('F',64)+".bin"),"backup");
     File.WriteAllText(Path.Combine(child,"installed.flag"),Version);
     File.WriteAllText(Path.Combine(child,"uninstall.pending"),token);
     File.WriteAllText(Path.Combine(data,"settings.json"),"{\"test\":true}");
     string ux=Path.Combine(data,"ux-options.json");
     if(HasUxOptions(child))throw new Exception("GUARD_FAILED");
     const string sample="{\"version\":1,\"accentTheme\":\"violet\"}";
     File.WriteAllText(ux,sample);
     if(!HasUxOptions(child))throw new Exception("GUARD_FAILED");
     File.WriteAllText(Path.Combine(data,"status.json"),"{}");
     File.WriteAllText(Path.Combine(data,"privacy.json"),"{}");
     string unknown=Path.Combine(data,"owned-by-user.txt");
     File.WriteAllText(unknown,"leave alone");
     try{Clean(child,purge,token);throw new Exception("GUARD_FAILED");}
     catch(Exception e){if(e.Message!="UNEXPECTED_FILES")throw;}
     if(!File.Exists(unknown))throw new Exception("GUARD_FAILED");
     File.Delete(unknown);
     try{Clean(child,purge,new string('0',32));throw new Exception("GUARD_FAILED");}
     catch(Exception e){if(e.Message!="UNKNOWN_INSTALL")throw;}
     using(File.Open(Path.Combine(data,"settings.json"),FileMode.Open,FileAccess.Read,FileShare.None)){
       try{Clean(child,purge,token);throw new Exception("GUARD_FAILED");}
       catch(Exception e){if(e.Message!="MANAGER_BUSY")throw;}
     }
     Clean(child,purge,token);
     if(purge?File.Exists(ux):!HasUxOptions(child)||File.ReadAllText(ux)!=sample)throw new Exception("GUARD_FAILED");
     if(purge?Directory.Exists(child):!File.Exists(Path.Combine(data,"settings.json"))||File.Exists(Path.Combine(data,"status.json"))||File.Exists(Path.Combine(data,"privacy.json")))throw new Exception("GUARD_FAILED");
     if(!purge){CheckRetained(child);DeleteOwnedTree(child,path);}
   }
 }
}
}
