#if SETUP && DEXGRAFT_REVIEW
using System;
using System.IO;
using System.Diagnostics;
using System.Linq;
using System.Collections.Generic;
using System.Text;
using System.Threading;
using System.Security.Cryptography;
using Microsoft.Win32;

namespace Powertools {
static partial class App {
 // Full setup is deliberately separate from the adapter update and R1 patch.
 // Pin each supported predecessor's complete ZIP, immutable file tree and
 // launcher pair. Setup never runs code from the old tree or selected ZIP.
 internal const string R1Archive="99c4c319ec9497848eb4b8b218878f838219da9503f8e48a876b20da608c7dd7";
 const string R1Files="e463fd6fb3d0fbb2eea12f7e5ceddf41e82f67ae6aa7726ce09b0a738c1150c8";
 const string R1Exe="3e633adfa7344269e6230478663919ce671fdfb276bb9cb57028ab2cdf61eb99";
 const string BetaArchive="232ffbf37c679034d57bbb710401ee719d82e6123f2d141a76c0437e5a9dec8a";
 const string BetaFiles="44e6cd04d001b4b72d9afb904e7cebd058f88837cedede9aba41ff67c45a8b24";
 const string BetaExe="59907215df97dc5e8453a0565489e944d73833663adebaf022049057911adc2c";
 const string Beta1Archive="22b502b155aa05bd466950596a76cdc8fd5b93d4dc4627df6c77ca3c3bf25a2d";
 const string Beta1Files="72402deca4176ad86de6017ad136907535196f7de599472c65b3068831cfe6d2";
 const string Beta1Exe="75770fe0773f7ebabf3c40e287cb00f9ddc865090f9788c18647ac33414453c6";
 const string Beta2Archive="6e31fd7ab942050ea6fed7acbe84b7d47c66005d3215829a0268b27dc73ad8aa";
 const string Beta2Files="7bc1bde1b06494fbee3989c1c7da371e7f7bbfc99f394a1cd54cf8e2bf9ba8c3";
 const string Beta2Exe="ee4c6c004daa1d654a985bd55551491a676e0cebf641b5de678cf224dca19ec8";
 const string Beta3Archive="f3f755a6c6c7fe9f479fcf0c3682d6a9a040120d87f83f3d9166ac92971b3cff";
 const string Beta3Files="659506057f4cbecdedc1780f6be7ae24919267983a859424d41400dccfaa4f49";
 const string Beta3Exe="af7df63b982bfb28ed81e9795674ca6e92854e8c268f134680417d1e8893294e";
 const string Beta5Archive="9ea5a0dac0cab97add21121ed76103228acefc1832f5936757e4f347c98a429b";
 const string Beta5Files="c58fbc5bbe55dac9266848079b091f115dcd62d50ecc2ab718737ee89ecc7ece";
 const string Beta5Exe="108e29e5e7de9c07dea49335f7c9037110d47092b87b2cc00f388136bcd8a8b0";
 const string Stable100Archive="ec518c3a0ba5d7b3e5c0a096ec40bdf1cacb3826bb7566f845a8a44be083d9a6";
 const string Stable100Files="601d58dfda8fd6ad84a57fad2cd4d752736dbce12f2659013e8ea54a837f0e94";
 const string Stable100Exe="143254b8748faab63d4026fee816378be38439b373e19f0f279311851def34fc";
 const string Stable110Archive="34f8d13a0f71b0f369ad72fe677468973313257c111a5c6fd78ece3613ad5879";
 const string Stable110Files="17564413c44c57d0d9fc9560cc78998cb0358f07e0ce91c1e8b259af321551e2";
 const string Stable110Exe="233a866b41d955009e373f567734624aedb1b0372a0bc599724786c156434bbf";
 const string Stable153Archive="c922b9a49faeb1e63ac52670164ec41d42e11746c9e0fdcc47c7efad9aa56acf";
 const string Stable153Files="6da76b73bfa7638e2b520b0009813a9cfe5d27e68233594f08159639ef971bb0";
 const string Stable153Exe="18aa10e104e658be526af8b4ea6a7d82dd1d27b095573e1e9961857672b16e77";
 const string Stable154Archive="4a995782baef81030e7a3130a10c1b7ac6f348d606bbfb26372806679074ed94";
 const string Stable154Files="6996a6bcda03d0b38483c4121d7bb6d301eb80bb28dac7b623e3e163ade7cbd3";
 const string Stable154Exe="3c3ff6e0cf36d5084c4de895a260de60eb98b9e1ca5f571ce163520ed5dcfa3b";
 const string Stable155Archive="6e200a087e3bd04fb812853f893a4a3d79f3a0220edf002f53775dc7eeb35984";
 const string Stable155Files="033be4faf4aaf71437f8c9490486655575d44e548b054db3d22ee93504bb6ebc";
 const string Stable155Exe="a9fc26cffaee64a0956b7bda2a3435c1ca681d99586bde5c01e287e85907e2af";
 const string Stable160Archive="a1a3ec2fbd698c8a140af31cf114d69c2f9fc7ab711d433e20ef5f0170c829cf";
 const string Stable160Files="9307a7e073590d33175ff4eac1d82492c90ce1df3958034080954926e2e422cc";
 const string Stable160Exe="d1f2d87f1dba22f4800781d0ba9b6a5caf1f44df0a4b3a081b4b9eee6c262e1d";
 const string Stable161Archive="1b235d4cfa9200b20cd04d00c3c8229392c47edb63e306ba7205d3412cd80ac5";
 const string Stable161Files="06a6c79917b9f2a6c6d7fbe6c68ecec2c513a7f5ab811765995b2daadcdf5d0c";
 const string Stable161Exe="697d4ccbfe5d9fa5fd575c383c79e4d8e89387a9cea6baaeea00eca06c5699ee";
 const string Stable152Archive="f88a65de61e67302ac54716cace070e5a28836085d8e50021e3202c3d1634c0d";
 const string Stable152Files="36691c9464c28ec8191bc27be56d998a5c1a8be1a35781bf77ae2b77a57f0338";
 const string Stable152Exe="e41cde6f97d14559830a2ca1d639cd329a07312250fca3a9514e44e540a9369f";
 const string Stable151Archive="c95ef18bb07c2a7ed3ea5cbec5ef550d5fdf9e3888f9e569c2124410ccc39c56";
 const string Stable151Files="8e02a9329c96c2b9162e4bc2711352ab4620e2d1c3f6fb7e56f79115939f6560";
 const string Stable151Exe="090314565955a728cbc4a73209bf127dcda3d0fb13b9c0afee20c327f6422626";
 const string Stable150Archive="1a2c06272df8db0c01a8ad14de542a32786ff4a336288be9a6decf4d6ba081ce";
 const string Stable150Files="80c903e5cf0bf83ac0abab83cfc114038c3a8bcd6d75f82ff897e3f01f093c30";
 const string Stable150Exe="5345aa1d67aa4ab6c5d5881ab4eececc60942cdcd1d72e06f1f7aa87ecc9a3c9";
 const string Stable141Archive="2b50daa9a038b554a329a818f234975b7ff6233f57b64aab8ec72ffe521955b1";
 const string Stable141Files="078a6408d662fa12cce0dd85c10307862e739229fe828e52cd116e1c6dee73d2";
 const string Stable141Exe="840fe2cd37d1f568db936967ac9a3228c3b8d74924133d6b927c1e12598b6c24";
 const string Stable140Archive="9f6eef7f11ffabebf7741d2a46f7f12cca4fefb732e96a9ba37cfa525377fd1c";
 const string Stable140Files="5672c68cf132d4657a679053b1111465ca29d4c81090dc96a9a98cd111faf919";
 const string Stable140Exe="3d1de03a9fae867c0c323b108c19726190b773e23ccea1ec179fa5dd5c767103";
 const string Stable131Archive="dd33454af80e7f9368dbde6a1891031ee6cce7d721ef9ce41834ff453338c2ad";
 const string Stable131Files="d1406f09d4fde271f84b3c67932d411af136511dfca825d01c53b645a0ef0fef";
 const string Stable131Exe="865b74908047b0ae9cc336ffd6548b404dacf071e20cd151ea77229e93c5ab4c";
 const string Stable130Archive="421aa05a2ebc7fc7ce7bcd153bcb74979e17927e9f4393bee477931fe4005de0";
 const string Stable130Files="d29c71edb445e722e5278a2134b9e61bfc1582887658e50d493778f0c9c540af";
 const string Stable130Exe="4a7f542f5290c596765d46dd41af0fce242831dbcf8aebeb5f80538a7d912d0a";
 const string Stable120Archive="c000210b28ac1b844ca8dadaf0351000af0b0bba3fcf56c4fc39e769bd2a2d64";
 const string Stable120Files="cc05d8ccfc92602f368d2cdd7e800e827442c1575e0c967398cdecf8147ef671";
 const string Stable120Exe="b4f77f4181569a13d564e3d3ee4021c5b765d5f9c7d265f66d2fe5814bf46cba";
 const string PriorName="Codex Powertools",CurrentName="DexGraft";
 static string Recovery {get{return Target+"-switch-recovery-v1";}}

 internal static string ExistingSetup(){
   Guard(Target);
   if(SwitchPending())return "recover";
   if(Present(Recovery))throw new Exception("SWITCH_RECOVERY");
   if(OnlinePending(Target)){
     CheckIdentity(Target,null);
     Registration(CurrentName);
     return "online";
   }
   if(!File.Exists(Path.Combine(Target,"powertools.json")))return "";
   CheckIdentity(Target,null);
   if(File.Exists(Path.Combine(Target,"uninstall.pending")))throw new Exception("REPAIR_REQUIRED");
   string exe=Path.Combine(Target,"Maintenance.exe"),launch=Path.Combine(Target,"Launcher.exe");
   if(!File.Exists(exe)||!File.Exists(launch))throw new Exception("PREVIEW_CONFLICT");
   Plain(exe);Plain(launch);
   var hash=Hash(exe);
   if(hash!=Hash(launch))throw new Exception("PREVIEW_CONFLICT");
   if(hash==R1Exe)return "upgrade";
   if(hash==BetaExe)return "beta";
   if(hash==Beta1Exe)return "beta1";
   if(hash==Beta2Exe)return "beta2";
   if(hash==Beta3Exe)return "beta3";
   if(hash==Beta5Exe)return "beta5";
   if(hash==Stable100Exe)return "stable100";
   if(hash==Stable110Exe)return "stable110";
   if(hash==Stable153Exe)return "stable153";
   if(hash==Stable154Exe)return "stable154";
   if(hash==Stable155Exe)return "stable155";
   if(hash==Stable160Exe)return "stable160";
   if(hash==Stable161Exe)return "stable161";
   if(hash==Stable152Exe)return "stable152";
   if(hash==Stable151Exe)return "stable151";
   if(hash==Stable150Exe)return "stable150";
   if(hash==Stable141Exe)return "stable141";
   if(hash==Stable140Exe)return "stable140";
   if(hash==Stable131Exe)return "stable131";
   if(hash==Stable130Exe)return "stable130";
   if(hash==Stable120Exe)return "stable120";
   if(hash==Build.MaintenanceHash)return "current";
   throw new Exception("PREVIEW_CONFLICT");
 }
 static string Registration(string expected,string replace=null){
   using(var key=Registry.CurrentUser.OpenSubKey(Key,replace!=null)){
     string tool=Quote(Path.Combine(Target,"Maintenance.exe"));
     if(key==null||key.ValueCount!=7||key.SubKeyCount!=0||!Object.Equals(key.GetValue("NoRepair",null),1)||
        !Object.Equals(key.GetValue("InstallLocation",null),Target)||
        !Object.Equals(key.GetValue("DisplayIcon",null),Path.Combine(Target,"Launcher.exe"))||
        !Object.Equals(key.GetValue("UninstallString",null),tool+" --uninstall")||
        !Object.Equals(key.GetValue("ModifyPath",null),tool)||
        !Object.Equals(key.GetValue("DisplayVersion",null),Version)||
        (expected!=null&&!Object.Equals(key.GetValue("DisplayName",null),expected)))throw new Exception("INSTALL_CONFLICT");
     foreach(string field in new[]{"InstallLocation","DisplayIcon","UninstallString","ModifyPath","DisplayVersion","DisplayName","NoRepair"})
       if(key.GetValueKind(field)!=(field=="NoRepair"?RegistryValueKind.DWord:RegistryValueKind.String))throw new Exception("INSTALL_CONFLICT");
     if(replace!=null){
       try{
         key.SetValue("DisplayName",replace);key.Flush();
         if(!Object.Equals(key.GetValue("DisplayName",null),replace))throw new Exception("INSTALL_CONFLICT");
       }catch{
         // Do not overwrite a third-party registry change during rollback.
         if(Object.Equals(key.GetValue("DisplayName",null),replace))key.SetValue("DisplayName",expected);
         throw;
       }
     }
     return key.GetValue("DisplayName",null) as string;
   }
 }
 // SHA-256 of ordinal-sorted "slash/path lowercase-sha256\n" rows.
 // Pin current.json as well. A pending update, a trial, extra code or an
 // earlier preview must be resolved using its own installer first.
 static void Rows(string root,string prefix,List<string> rows){
   Plain(root);
   foreach(var path in Directory.GetFileSystemEntries(root)){
     Plain(path);
     string rel=prefix+Path.GetFileName(path);
     if(rel==".runtime"||rel=="backups"||rel=="lifecycle.lock"||
        rel=="installed.flag"||rel=="updates.json")continue;
     if(Directory.Exists(path))Rows(path,rel+"/",rows);
     else rows.Add(rel+" "+Hash(path));
   }
 }
 internal static string PackageFingerprint(string root){
   var rows=new List<string>();Rows(root,"",rows);rows.Sort(StringComparer.Ordinal);
   using(var h=SHA256.Create()){
     byte[] bytes=Encoding.UTF8.GetBytes(String.Join("\n",rows)+"\n");
     return BitConverter.ToString(h.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
   }
 }
 static void CheckSwitchTree(string dir,string holder,string expected,bool installed){
   Guard(dir);
   foreach(string file in new[]{"boot.pid","updates.lock","uninstall.pending",@".runtime\active.lock",@"backups\links\commit.lock",@"backups\links\pending.json"}){
     string path=Path.Combine(dir,file);
     if(File.Exists(path)||Directory.Exists(path))throw new Exception("MANAGER_BUSY");
   }
   if(holder==null&&Present(Path.Combine(dir,"lifecycle.lock")))throw new Exception("MANAGER_BUSY");
   Inventory(dir,"",true,holder);
   if(installed)CheckIdentity(dir,null);
   if(PackageFingerprint(dir)!=expected)throw new Exception("PREVIEW_CONFLICT");
 }
 static void CarryLinks(string source,StageTree dest){
   string from=Path.Combine(source,@"backups\links"),to=Path.Combine(dest.Root,@"backups\links");
   Guard(from);Guard(to);
   if(!Directory.Exists(from))return;
   dest.Ensure(to);
   foreach(string file in Directory.GetFiles(from)){
     string name=Path.GetFileName(file),path=Path.Combine(to,name);
     Plain(file);
     if(!Owned("backups/links/"+name,false)||new FileInfo(file).Length>262144)throw new Exception("LINK_BACKUP_INVALID");
     string hash=Hash(file);
     if(name!="state.json"&&!name.Equals(hash+".bin",StringComparison.OrdinalIgnoreCase))throw new Exception("LINK_BACKUP_INVALID");
     File.Copy(file,path,false);
     if(Hash(path)!=hash)throw new Exception("LINK_BACKUP_INVALID");
     dest.Record(path);
   }
 }
 static void CheckEnvironment(string receipts,bool downgrade=false){
   var links=SwitchProbe("links",receipts);
   if(!links.Yes("ok")||links.Get("changed")!="0"||links.Get("missing")!="0"||links.Get("error")!="")throw new Exception("LINK_CHANGED");
   // Some earlier builds cannot restore or uninstall a non-empty
   // fixed-slot name. Never start a downgrade with an unreadable receipt.
   if(downgrade){
     if(!links.ContainsKey("englishMenu")||!(links["englishMenu"] is bool))throw new Exception("LINK_RECORD_INVALID");
     if(links.Yes("englishMenu"))throw new Exception("LINK_DOWNGRADE_LANGUAGE");
   }
   var probe=SwitchProbe("host",receipts);
   if(!probe.Yes("trusted")||!probe.Yes("capable")||!probe.ContainsKey("running")||!(probe["running"] is bool))throw new Exception("UNSUPPORTED_HOST");
   if(probe.Yes("running"))throw new Exception("DESKTOP_RUNNING");
 }
 // A name from Owned() alone never confers ownership. Record only the
 // files this preparation wrote, with their file identities and digests.
 // Compare the exact set before publication and before ordinary cleanup.
 sealed class StageTree {
   internal readonly string Root,Id;
   readonly List<string> files=new List<string>();
   readonly Dictionary<string,string> dirs=new Dictionary<string,string>(StringComparer.Ordinal);
   internal StageTree(string root){
     Root=root;
     Id=NewFolder(root);
     dirs.Add(root,Id);
   }
   string Relative(string path){
     RequireSwitch(path.StartsWith(Root+"\\",StringComparison.Ordinal));
     return path.Substring(Root.Length+1).Replace('\\','/');
   }
   internal void Ensure(string dir){
     string id;
     if(dirs.TryGetValue(dir,out id)){RequireSwitch(DirId(dir)==id);return;}
     string rel=Relative(dir);
     RequireSwitch(Owned(rel,true));
     Ensure(Path.GetDirectoryName(dir));
     dirs.Add(dir,NewFolder(dir));files.Add(rel+"/");
   }
#if SWITCH_LAB
   bool recordedFirst;
#endif
   internal void Record(string path){
     string rel=Relative(path);
     RequireSwitch(Owned(rel,false)&&dirs[Path.GetDirectoryName(path)]==DirId(Path.GetDirectoryName(path)));
     files.Add(rel+" "+Stamp(path));
#if SWITCH_LAB
     if(!recordedFirst){recordedFirst=true;Boundary("extracting");}
#endif
   }
   internal void ExtractPackage(Stream stream,string hash){
     ExtractContent(Root,stream,hash,Ensure,Record);
   }
   internal void Preferences(bool migrated,bool thinking,bool ux){
     string rt=Path.Combine(Root,".runtime");
     if(migrated){
       // The pinned controller atomically renames the rebuilt preference set.
       // It alone creates this folder. Never adopt extra files alongside it.
       dirs.Add(rt,DirId(rt));files.Add(".runtime/");
     }
     // The pinned writer rebuilds eight standard files plus optional
     // thinking and UX slots. Trust only the writer's receipt, never a staged file
     // that appears on its own. Retired task files are still forbidden.
     foreach(string name in Prefs){
       string file=Path.Combine(rt,name);
       if(name=="tasks.json"||name=="thinking-options.json"&&!thinking||name=="ux-options.json"&&!ux)RequireSwitch(!Present(file));
       else Record(file);
     }
   }
   internal string[] Verify(){
     foreach(var d in dirs)RequireSwitch(DirId(d.Key)==d.Value);
     var actual=Snapshot(Root,null);
     RequireSwitch(actual.SequenceEqual(files.OrderBy(s=>s,StringComparer.Ordinal)));
     return actual;
   }
   internal void Discard(){
     var rows=Verify();
     TrimVerified(Root,rows,null,dirs);
     DropFolder(Root,Id);
   }
 }
 // Keep policy and opt-outs in the same verified installation only. The
 // zero-byte marker matters even if privacy.json has already been cleared.
 static void CarryFile(StageTree next,string relative,long limit){
   string file=Path.Combine(Target,relative),copy=Path.Combine(next.Root,relative);
   if(!Present(file))return;
   Plain(file);
   if(new FileInfo(file).Length>limit)throw new Exception("IMPORT_INVALID");
   File.Copy(file,copy,false);
   next.Record(copy);
 }
 // Only carry the existing v2 snapshot if the persisted policy permits
 // disk history. Its reader still validates every row and the whole-file
 // digest. Preserve original timestamps so an upgrade never extends the TTL.
 static bool KeepOverview(string runtime){
   string path=Path.Combine(runtime,"overview-cache.json"),policy=Path.Combine(runtime,"privacy.json");
   if(!Present(path)||!Present(policy))return false;
   Plain(path);Plain(policy);
   if(new FileInfo(policy).Length>1024||new FileInfo(path).Length>64*1024*1024)return false;
   var consent=System.Text.RegularExpressions.Regex.Match(Encoding.UTF8.GetString(File.ReadAllBytes(policy)),
     @"\A\{""version"":1,""language"":""(?:zh-CN|en)"",""history"":true,""content"":(?:true|false),""pricing"":(?:true|false),""retention"":""(1|7|30)""\}\n\z");
   if(!consent.Success)return false;
   DateTime start=File.GetLastWriteTimeUtc(path),now=DateTime.UtcNow;
   using(var file=File.OpenRead(path)){
     var header=new byte[160];
     string text=Encoding.ASCII.GetString(header,0,file.Read(header,0,header.Length));
     if(!text.StartsWith("{\"v\":2,\"entries\":[",StringComparison.Ordinal)){
       var dated=System.Text.RegularExpressions.Regex.Match(text,
         @"\A(\{""v"":2,""firstWrite"":""([^""]{24}))"",""firstWriteHash"":""([a-f0-9]{64})"",""entries"":\[");
       DateTime first;
       if(!dated.Success||Digest(dated.Groups[1].Value)!=dated.Groups[3].Value||
           !DateTime.TryParseExact(dated.Groups[2].Value,"yyyy-MM-dd'T'HH:mm:ss.fff'Z'",System.Globalization.CultureInfo.InvariantCulture,
             System.Globalization.DateTimeStyles.AssumeUniversal|System.Globalization.DateTimeStyles.AdjustToUniversal,out first))return false;
       if(first<start)start=first;
     }
   }
   return start<=now.AddSeconds(5)&&start>now.AddDays(-Int32.Parse(consent.Groups[1].Value));
 }
 // Verify the old installation before creating a single staging path.
 // The preparation receipt is durable before any sibling tree is created.
 internal static void SwitchInstall(string priorZip){
   using(var mutex=new Mutex(false,@"Local\CodexPowertools-Setup-v1")){
     Acquire(mutex);
     try{
       string mode=ExistingSetup();
       bool down=priorZip!=null;
       if(down?mode!="current":mode!="upgrade"&&mode!="beta"&&mode!="beta1"&&mode!="beta2"&&mode!="beta3"&&mode!="beta5"&&mode!="stable100"&&mode!="stable110"&&mode!="stable120"&&mode!="stable130"&&mode!="stable131"&&mode!="stable140"&&mode!="stable141"&&mode!="stable150"&&mode!="stable151"&&mode!="stable152"&&mode!="stable153"&&mode!="stable154"&&mode!="stable155"&&mode!="stable160"&&mode!="stable161")throw new Exception("PREVIEW_CONFLICT");
       string archive=null;
       if(down){
         priorZip=Path.GetFullPath(priorZip);
         Guard(Path.GetDirectoryName(priorZip));Plain(priorZip);
         if(new FileInfo(priorZip).Length>180*1024*1024)throw new Exception("INTEGRITY");
         archive=Hash(priorZip);
         if(archive!=R1Archive&&archive!=BetaArchive&&archive!=Beta1Archive&&archive!=Beta2Archive&&archive!=Beta3Archive&&archive!=Beta5Archive&&archive!=Stable100Archive&&archive!=Stable110Archive&&archive!=Stable120Archive&&archive!=Stable130Archive&&archive!=Stable131Archive&&archive!=Stable140Archive&&archive!=Stable141Archive&&archive!=Stable150Archive&&archive!=Stable151Archive&&archive!=Stable152Archive&&archive!=Stable153Archive&&archive!=Stable154Archive&&archive!=Stable155Archive&&archive!=Stable160Archive&&archive!=Stable161Archive)throw new Exception("INTEGRITY");
         mode=archive==Stable153Archive?"stable153":archive==Stable154Archive?"stable154":archive==Stable155Archive?"stable155":archive==Stable160Archive?"stable160":archive==Stable161Archive?"stable161":archive==Stable152Archive?"stable152":archive==Stable151Archive?"stable151":archive==Stable150Archive?"stable150":archive==Stable141Archive?"stable141":archive==Stable140Archive?"stable140":archive==Stable131Archive?"stable131":archive==Stable130Archive?"stable130":archive==Stable120Archive?"stable120":archive==Stable110Archive?"stable110":archive==Stable100Archive?"stable100":archive==Beta5Archive?"beta5":archive==Beta3Archive?"beta3":archive==Beta2Archive?"beta2":archive==Beta1Archive?"beta1":archive==BetaArchive?"beta":"upgrade";
       }
       var tx=new SwitchRecord(down,mode);
       tx.PinSource();
       Registration(tx.Before);
       string work=Target+"-new-"+tx.Id;
       if(Present(work)||Present(tx.Stage)||Present(tx.Temp(true))||Present(tx.Temp(false)))throw new Exception("INSTALL_CONFLICT");
       CheckSwitchTree(Target,null,tx.OldPackage,true);
       bool supportsThinking=mode=="stable110"||mode=="stable120"||mode=="stable130"||mode=="stable131"||mode=="stable140"||mode=="stable141"||mode=="stable150"||mode=="stable151"||mode=="stable152"||mode=="stable153"||mode=="stable154"||mode=="stable155"||mode=="stable160"||mode=="stable161";
       if(HasUxOptions(Target)&&down&&!tx.SupportsUx)throw new Exception("UX_DOWNGRADE");
       if(down&&!supportsThinking&&HasThinkingOptions(Target))throw new Exception("THINKING_DOWNGRADE");
       CheckEnvironment(Target,tx.Down);
       tx.Begin();
       StageTree fresh=null,legacy=null;
       try{
         Boundary("preparing");
         fresh=new StageTree(work);
         Boundary("creating");
         using(var stream=typeof(App).Assembly.GetManifestResourceStream("bundle")){
           if(stream==null)throw new Exception("NO_BUNDLE");
           fresh.ExtractPackage(stream,Build.BundleHash);
         }
         if(tx.Down){
           Guard(Path.GetDirectoryName(priorZip));Plain(priorZip);
           using(var stream=File.OpenRead(priorZip)){
             if(stream.Length>180*1024*1024)throw new Exception("INTEGRITY");
             legacy=new StageTree(tx.Stage);
             legacy.ExtractPackage(stream,archive);
           }
         }
         StageTree next=legacy??fresh;
         Boundary("extracted");
         string runtime=Path.Combine(Target,".runtime"),dest=Path.Combine(next.Root,".runtime");
         if(Prefs.Any(name=>File.Exists(Path.Combine(runtime,name)))){
           RequireSwitch(!Present(Path.Combine(work,".runtime")));
           RequireSwitch(ProgramHash(fresh.Verify())==CurrentPackage.Value);
           var receipt=Call(work,"migrate",Target);
           bool thinking=receipt.Yes("thinking"),ux=receipt.Yes("ux");
           fresh.Preferences(true,thinking,ux);
           if(tx.Down){
             if(ux&&!tx.SupportsUx)throw new Exception("UX_DOWNGRADE");
             if(thinking&&!supportsThinking)throw new Exception("THINKING_DOWNGRADE");
             if(mode!="stable120"&&mode!="stable130"&&mode!="stable131"&&mode!="stable140"&&mode!="stable141"&&mode!="stable150"&&mode!="stable151"&&mode!="stable152"&&mode!="stable153"&&mode!="stable154"&&mode!="stable155"&&mode!="stable160"&&mode!="stable161"&&HasLiveAgentOption(work))throw new Exception("AGENT_LIVE_DOWNGRADE");
             next.Ensure(dest);
             CopyPrefs(work,next.Root);
             next.Preferences(false,thinking,ux);
           }
         }
         next.Ensure(dest);
         // Same installation only. Preserve even a damaged policy so the
         // adapter can pause instead of silently reopening disabled features.
         if(tx.KeepPrivacy){
           CarryFile(next,@".runtime\privacy.json",1024);
           CarryFile(next,@".runtime\privacy.initialized",0);
           CarryFile(next,"updates.json",32768);
           if(KeepOverview(runtime)){
             CarryFile(next,@".runtime\overview-cache.json",64*1024*1024);
             RequireSwitch(File.GetLastWriteTimeUtc(Path.Combine(runtime,"overview-cache.json"))==
               File.GetLastWriteTimeUtc(Path.Combine(dest,"overview-cache.json")));
           }
         }
         if(tx.Down||File.Exists(Path.Combine(runtime,"SAFE"))){
           string safe=Path.Combine(dest,"SAFE");
           using(File.Open(safe,FileMode.CreateNew)){}
           next.Record(safe);
         }
         CarryLinks(Target,next);
         string flag=Path.Combine(next.Root,"installed.flag");
         using(var writer=new StreamWriter(File.Open(flag,FileMode.CreateNew)))writer.Write(Version);
         next.Record(flag);
         if(tx.Down){fresh.Discard();fresh=null;}
         Boundary("staged");
         CheckSwitchTree(next.Root,null,tx.NewPackage,true);
         tx.New=next.Verify();tx.NewId=next.Id;
         ValidatePair(tx);
         tx.ValidateSource();
         tx.Publish();
         Advance(tx,false);
       }finally{
         // ExitProcess and a power loss skip this block. A later process
         // has no in-memory creation list and must preserve partial output.
         if(!JournalPending()&&tx.PreparationStamp!=null){
           tx.ValidateSource();
           tx.DiscardReservations();
           if(fresh!=null)fresh.Discard();
           if(legacy!=null)legacy.Discard();
           tx.EndPreparation();
         }
       }
     }finally{mutex.ReleaseMutex();}
   }
 }
}
}
#endif
