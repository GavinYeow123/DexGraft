using System;
using System.IO;
using System.IO.Compression;
using Microsoft.Win32;
using System.Threading;
using System.Diagnostics;
using System.Linq;
using System.Collections.Generic;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;
namespace Powertools {
static partial class App {
 const string Key=@"Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexPowertools";
 static readonly string[] Prefs={"settings.json","model-cache.json","insights.json","tasks.json","appearance.json","pricing-options.json","quota-options.json","overview-options.json","agent-options.json"};
 static void Guard(string path){
   for(var d=new DirectoryInfo(path);d!=null;d=d.Parent)if(d.Exists)Plain(d.FullName);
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
 static readonly string[] Cache={"overview-cache.json","price-book.json","price-fx.json","privacy.json","privacy.initialized","status.json","SAFE","RELOAD","active.lock"};
 static bool Match(string text,string rule){return System.Text.RegularExpressions.Regex.IsMatch(text,@"\A(?:"+rule+@")\z");}
 static void Acquire(Mutex mutex){
   try{if(!mutex.WaitOne(0))throw new Exception("MANAGER_BUSY");}
   catch(AbandonedMutexException){} // WaitOne granted ownership.
 }
 static bool Owned(string name,bool directory){
   if(name=="online")return directory;
   if(name.StartsWith("online/")){
     if(!directory&&Match(name,@"online/(?:[0-9a-f-]{36}\.pkg|worker-[a-f0-9]{64}\.exe)"))return true;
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
 static void Inventory(string dir,string prefix,bool exclusive,string holder=null){
   Plain(dir);
   foreach(string path in Directory.GetFileSystemEntries(dir)){
     Plain(path);
     bool folder=Directory.Exists(path);
     string name=prefix+Path.GetFileName(path);
     if(!Owned(name,folder)&&!(holder!=null&&(folder?name=="lifecycle.lock":name=="lifecycle.lock/"+holder)))throw new Exception("UNEXPECTED_FILES");
     if(folder)Inventory(path,name+"/",exclusive,holder);
     else if(exclusive){
       if((File.GetAttributes(path)&FileAttributes.ReadOnly)!=0)throw new Exception("MANAGER_BUSY");
       try{using(File.Open(path,FileMode.Open,FileAccess.Read,FileShare.None)){}}
       catch(IOException){throw new Exception("MANAGER_BUSY");}
     }
   }
 }
 static void CheckRetained(string root){
   Guard(root);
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
 public static string Install(bool reuse,bool login,string legacy){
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
         catch{return T("安装完成。原偏好备份仍保存在 CodexPowertools-retained-v1。","Installed. The original backup remains in CodexPowertools-retained-v1.");}
       }
       return String.Format(T("安装完成    ·    导入 {0} 项    ·    沿用 {1} 个图标","Installed    ·    Preferences imported: {0}    ·    Shortcuts reused: {1}"),imported,result.Get("adapted"));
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
 public static void Remove(bool purge){
   if(!Same(Here,Target))throw new Exception("UNKNOWN_INSTALL");
   if(HasSwitchEvidence())throw new Exception("SWITCH_RECOVERY");
   CheckIdentity(Target,null);
   if(!File.Exists(Path.Combine(Target,"backups","links","pending.json"))&&!File.Exists(Path.Combine(Target,"boot.pid"))&&!Directory.Exists(Path.Combine(Target,"lifecycle.lock")))Inventory(Target,"",false);
   var token=Guid.NewGuid().ToString("N");
   string tmp=Path.Combine(Path.GetTempPath(),"CodexPowertools-uninstall-"+token);
   Guard(tmp);Directory.CreateDirectory(tmp);Guard(tmp);
   string copy=Path.Combine(tmp,"Cleanup.exe");bool requested=false;
   try{
     File.Copy(Me,copy,false);
     if(Hash(copy)!=Hash(Me))throw new Exception("INTEGRITY");
     Call(Target,"uninstall",token);requested=true;
     CheckIdentity(Target,token);
     Inventory(Target,"",false);
     Open(copy,"--finish "+Process.GetCurrentProcess().Id+(purge?" purge ":" keep ")+token+(English?" en":" zh-CN"));
   }catch{
     if(requested){
       CheckIdentity(Target,token);
       File.Delete(Path.Combine(Target,"uninstall.pending"));
     }
     File.Delete(copy);Directory.Delete(tmp,false);
     throw;
   }
 }
 static void Clean(string dir,bool purge,string token){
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
   }catch{
     if(Directory.Exists(dir)){CheckRetained(dir);DeleteOwnedTree(dir,parent);}
     Directory.Move(retired,dir);throw;
   }
   try{DeleteOwnedTree(retired,parent);}
   catch{throw new Exception("CLEANUP_RETRY");}
 }
 static void Finish(string parent,bool purge,string token){
   int id;if(!int.TryParse(parent,out id)||id<=0||Same(Here,Target))throw new Exception("UNKNOWN_INSTALL");
   if(!Match(token,"[a-f0-9]{32}")||!Same(Path.GetDirectoryName(Here),Path.GetTempPath())||
     Path.GetFileName(Here)!="CodexPowertools-uninstall-"+token||Path.GetFileName(Me)!="Cleanup.exe")throw new Exception("UNKNOWN_INSTALL");
   Guard(Here);
   try{using(var p=Process.GetProcessById(id)){if(!p.WaitForExit(20000))throw new Exception("MANAGER_BUSY");}}catch(ArgumentException){}
   using(var mutex=new Mutex(false,@"Local\CodexPowertools-Setup-v1")){
     Acquire(mutex);
     try{
       if(HasSwitchEvidence())throw new Exception("SWITCH_RECOVERY");
       CheckIdentity(Target,token);
       if(Hash(Me)!=Hash(Path.Combine(Target,"Maintenance.exe")))throw new Exception("UNKNOWN_INSTALL");
       using(var k=Registry.CurrentUser.OpenSubKey(Key)){
         if(k!=null&&!Same((string)k.GetValue("InstallLocation",""),Target))throw new Exception("INSTALL_CONFLICT");
       }
       try{Clean(Target,purge,token);}
       catch(Exception e){
         if(e.Message=="CLEANUP_RETRY")Registry.CurrentUser.DeleteSubKey(Key,false);
         throw;
       }
       Registry.CurrentUser.DeleteSubKey(Key,false);
     }finally{mutex.ReleaseMutex();}
   }
   MessageBox.Show(purge?T("已卸载并清除插件数据。","Uninstalled. Local add-on data was removed."):T("已卸载。已保留普通偏好，重装时隐私选项恢复默认。","Uninstalled. General preferences were kept. Privacy settings return to their defaults on reinstall."),"DexGraft");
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
     if(purge?Directory.Exists(child):!File.Exists(Path.Combine(data,"settings.json"))||File.Exists(Path.Combine(data,"status.json"))||File.Exists(Path.Combine(data,"privacy.json")))throw new Exception("GUARD_FAILED");
     if(!purge){CheckRetained(child);DeleteOwnedTree(child,path);}
   }
 }
}
}
