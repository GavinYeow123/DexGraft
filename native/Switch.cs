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
 const string Stable162Archive="29eb2a8ce500c52bfd08b2d859ed36bf18d7ed25640ccaf420301a3f4100e5fd";
 const string Stable162Files="d58dd95d928fc5ed79c5dfdfb299956589ed983a45fe7d616f9eef0f89944bfe";
 const string Stable162Exe="9e83f8c70cc4bff8cbdcbdb038de63e9ef993b9df212b9951882a706744df20a";
 const string Stable170Archive="e7f5593db18a3d784cdd064b050ac39458f73cc3d627874e3e2f3e2621d994ad";
 const string Stable170Files="368393e28bf3eebfaba2cf871c76ceca9b3613365f741da58a6ac403acff761b";
 const string Stable170Exe="7db8d67078af64bd461309f4291d78c2648c0f1a4f816bc9373acf2aa30fa87c";
 const string Stable171Archive="75aaf45658c52af12bf1e6760c81dfd9214316526204f136392fcfddfad5e8c7";
 const string Stable171Files="3e575dee3ec98bbad43426b074f28c18214ed7ea4583c2f8c917babbabcffa5e";
 const string Stable171Exe="0bc05047ca07e006cd3f3f7b330d824615bd3c1e9c212ece63b5b278a6ec318a";
 const string Stable172Archive="aa24ef038b69def295d115b5f3fd33ee73d567a74481a992a96f3dd0572a0c3a";
 const string Stable172Files="34f41864fb25ff7ae1956858c89076b036472abe2264a87e43b4c07e3fcc9738";
 const string Stable172Exe="27a244fda54ae11e15dfb454fb69e9097dfc73c2c4ceff446b860618386c6465";
 const string Stable173Archive="77e7739d1a35cd89170d89570036685b9c11ab6da61aea6a09974b267024f681";
 const string Stable173Files="163bacd109174c21e45a87e109e59e96de2033145cf135b70455f67e364588f5";
 const string Stable173Exe="074c658ec3b7a64eb709bf54e4617baeff906106717a922f2f8a1af6a25cdcf7";
 const string Stable174Archive="dfffded588dfcb9cad1e3c6285815abac72f17323ab8f1589d9c0283601ffbba";
 const string Stable174Files="5fa60fce30292bff808ce52f223661db75f9ff0cca0800caf708de4f9166bf78";
 const string Stable174Exe="bc704f4d97eb00ca0e5a033391b3bcaeb62dc0156024b899b401a9aafc75d8e5";
 const string Stable175Archive="989704389a2f2b45b820f9048afc66090d4579292a55fc39680703d61f1a290c";
 const string Stable175Files="3fbae52ac06721c6cf60af05e2739a98296cc339d568c81623cf4c9b6418eef5";
 const string Stable175Exe="00a621385cece868e85409249829c858a8cef5164a5225f3f2f3c2195c1b4f21";
 const string Stable180Archive="c51a68b9f003dec8f2b57de2ff922c83bf70b4083b6cff25fc30c022a4cfefb6";
 const string Stable180Files="7762de7613853916e10e0545ce36d1e0d2f1d5bede22b294f4c1dcc6d1a3bce8";
 const string Stable180Exe="3330cfddfbe7edca909c0795d572228d5712df61e25e0a6fa9d54fd59d7b18e4";
 const string Stable181Archive="5d13c7da12fb039445c8521c6dec8ca2e8e57b5a03afcd508134c2234199f9cb";
 const string Stable181Files="60bbdf7438902503a30032a4e3c42e49f498dd30600457b75b28f7ff6cf3fae8";
 const string Stable181Exe="a01d6bb7c649920a18df6cd271bb698901c7b74513ff8a48d40194a4728aac98";
 const string Stable190Archive="85cab871826df37a29a2bd1f0edaff39d1de1764da50030246d138094263e238";
 const string Stable190Files="62f9129b1d24ec064f1fd01bf630a1e423f3939d14a1bddaed6e22741267d4e4";
 const string Stable190Exe="e02b98d07aa08baa16faad446699a6698659c93e2d6e213efa05b65ac1c49410";
 // Four releases share native compatibility 0.15.0.28. Each has its own
 // signed archive, complete tree and launcher pair. Never match by ABI alone.
 const string Stable1100Archive="2ebc92258ffabf84a8d645e6c16a5a874cc204f1008aae32a95cc16a20f8d17c";
 const string Stable1100Files="d3c49a041f54c3197c652e10be295827137a7078a178a702c9083e5b80972469";
 const string Stable1100Exe="9369f6452c3b648ab9fd6b43f3f201b1296e41c6b5d2d7a57f57b449b062308a";
 const string Stable1110Archive="fe94d1369b401cb526b127a1e4ad9004b141f8dfef7f9f1fc8d0dfbbe728231b";
 const string Stable1110Files="ec4f30901a5ed6b971c4f5235d3832d0ae0b80733180f05fad7fad04f9e023bd";
 const string Stable1110Exe="95b92bab29e60127a78d9583d2ba8dbdc440aedfeb9e6a83547fb80b96b7962a";
 const string Stable1120Archive="709c4daeec4b24285aee00a9a8a091191e1f1d99933f863a9f6b152201e75325";
 const string Stable1120Files="06eb0efb692f1fd37fc8e7bc8ca8cd2c3266f10ab3f3d435f48bbe8beba6ca9a";
 const string Stable1120Exe="962b8f40ebc5bc7b9290ae325856312d4e2911910ea1dd3bb33a53b70d8f2b43";
 const string Stable1121Archive="9b020185678ed7514e5171facf5639e1b3b63131bf5f2b7a5d79fd6701626b33";
 const string Stable1121Files="ff07162a9673ae4c954e0c97c4255cefbc664393fdc9260bf750126a716a1cd4";
 const string Stable1121Exe="79d6d43fa6acf9040a2e22a2df5b7344947ad4e7b5e6cd3ef6bea2f41b854203";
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

 // Installation, downgrade and recovery must use the same allowlist.
 // Stable is a capability level on a pinned record, never parsed from input.
 sealed class Predecessor {
   internal readonly string Mode,Archive,Files,Exe,Label;
   internal readonly int Stable;
   internal Predecessor(string mode,int stable,string archive,string files,string exe,string label=null){
     Mode=mode;Stable=stable;Archive=archive;Files=files;Exe=exe;
     // Legacy capability codes used one digit per version component.
     // Multi-digit versions specify an explicit display label.
     Label=label??(stable>0?"v"+(stable/100)+"."+(stable/10%10)+"."+(stable%10):
       mode=="upgrade"?"0.15.0 R1":"v1.0.0-beta"+(mode=="beta"?"":"."+mode.Substring(4)));
   }
 }
 static readonly Predecessor[] Predecessors={
   new Predecessor("upgrade",0,R1Archive,R1Files,R1Exe),
   new Predecessor("beta",0,BetaArchive,BetaFiles,BetaExe),
   new Predecessor("beta1",0,Beta1Archive,Beta1Files,Beta1Exe),
   new Predecessor("beta2",0,Beta2Archive,Beta2Files,Beta2Exe),
   new Predecessor("beta3",0,Beta3Archive,Beta3Files,Beta3Exe),
   new Predecessor("beta5",0,Beta5Archive,Beta5Files,Beta5Exe),
   new Predecessor("stable100",100,Stable100Archive,Stable100Files,Stable100Exe),
   new Predecessor("stable110",110,Stable110Archive,Stable110Files,Stable110Exe),
   new Predecessor("stable120",120,Stable120Archive,Stable120Files,Stable120Exe),
   new Predecessor("stable130",130,Stable130Archive,Stable130Files,Stable130Exe),
   new Predecessor("stable131",131,Stable131Archive,Stable131Files,Stable131Exe),
   new Predecessor("stable140",140,Stable140Archive,Stable140Files,Stable140Exe),
   new Predecessor("stable141",141,Stable141Archive,Stable141Files,Stable141Exe),
   new Predecessor("stable150",150,Stable150Archive,Stable150Files,Stable150Exe),
   new Predecessor("stable151",151,Stable151Archive,Stable151Files,Stable151Exe),
   new Predecessor("stable152",152,Stable152Archive,Stable152Files,Stable152Exe),
   new Predecessor("stable153",153,Stable153Archive,Stable153Files,Stable153Exe),
   new Predecessor("stable154",154,Stable154Archive,Stable154Files,Stable154Exe),
   new Predecessor("stable155",155,Stable155Archive,Stable155Files,Stable155Exe),
   new Predecessor("stable160",160,Stable160Archive,Stable160Files,Stable160Exe),
   new Predecessor("stable161",161,Stable161Archive,Stable161Files,Stable161Exe),
   new Predecessor("stable162",162,Stable162Archive,Stable162Files,Stable162Exe),
   new Predecessor("stable170",170,Stable170Archive,Stable170Files,Stable170Exe),
   new Predecessor("stable171",171,Stable171Archive,Stable171Files,Stable171Exe),
   new Predecessor("stable172",172,Stable172Archive,Stable172Files,Stable172Exe),
   new Predecessor("stable173",173,Stable173Archive,Stable173Files,Stable173Exe),
   new Predecessor("stable174",174,Stable174Archive,Stable174Files,Stable174Exe),
   new Predecessor("stable175",175,Stable175Archive,Stable175Files,Stable175Exe),
   new Predecessor("stable180",180,Stable180Archive,Stable180Files,Stable180Exe),
   new Predecessor("stable181",181,Stable181Archive,Stable181Files,Stable181Exe),
   new Predecessor("stable190",190,Stable190Archive,Stable190Files,Stable190Exe),
   new Predecessor("stable1100",1100,Stable1100Archive,Stable1100Files,Stable1100Exe,"v1.10.0"),
   new Predecessor("stable1110",1110,Stable1110Archive,Stable1110Files,Stable1110Exe,"v1.11.0"),
   new Predecessor("stable1120",1120,Stable1120Archive,Stable1120Files,Stable1120Exe,"v1.12.0"),
   new Predecessor("stable1121",1121,Stable1121Archive,Stable1121Files,Stable1121Exe,"v1.12.1"),
 };
 internal static string UpgradeSource(string mode){
   return Predecessors.Single(p=>p.Mode==mode).Label;
 }
 internal static string ArchiveChoices(){
   var labels=Predecessors.OrderByDescending(p=>p.Stable).Where(p=>p.Mode!="upgrade")
     .Select(p=>p.Mode.StartsWith("beta")&&p.Mode!="beta"?p.Label.Substring(7):p.Label).Concat(new[]{"R1"});
   // The expanded version list has four lines at the smallest supported DPI.
   int perLine=(Predecessors.Length+3)/4;
   var lines=labels.Select((s,i)=>new {s,i}).GroupBy(x=>x.i/perLine)
     .Select(group=>String.Join(T("、",", "),group.Select(x=>x.s)));
   return T("原版便携 ZIP   ","Original ZIP   ")+String.Join("\n",lines);
 }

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
   var prior=Predecessors.SingleOrDefault(p=>p.Exe==hash);
   if(prior!=null)return prior.Mode;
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
 // Check the pinned writer's normalized output, not the original slots.
 // The same capability limits apply when a new process resumes a switch.
 static void CheckUxDowngrade(string home,int stable,bool resuming){
   if(stable<=170&&HasKekeOption(home,stable==170))
     throw new Exception(resuming?"SWITCH_RECOVERY":"KEKE_DOWNGRADE");
   if(stable<=181&&HasCurrencyOption(home))
     throw new Exception(resuming?"SWITCH_RECOVERY":"CURRENCY_DOWNGRADE");
 }
 // Verify the old installation before creating a single staging path.
 // The preparation receipt is durable before any sibling tree is created.
 internal static void SwitchInstall(string priorZip){
   using(var mutex=new Mutex(false,@"Local\CodexPowertools-Setup-v1")){
     Acquire(mutex);
     try{
       string mode=ExistingSetup();
       bool down=priorZip!=null;
       if(down?mode!="current":!Predecessors.Any(p=>p.Mode==mode))throw new Exception("PREVIEW_CONFLICT");
       string archive=null;
       if(down){
         priorZip=Path.GetFullPath(priorZip);
         Guard(Path.GetDirectoryName(priorZip));Plain(priorZip);
         if(new FileInfo(priorZip).Length>180*1024*1024)throw new Exception("INTEGRITY");
         archive=Hash(priorZip);
         var prior=Predecessors.SingleOrDefault(p=>p.Archive==archive);
         if(prior==null)throw new Exception("INTEGRITY");
         mode=prior.Mode;
       }
       var tx=new SwitchRecord(down,mode);
       tx.PinSource();
       Registration(tx.Before);
       string work=Target+"-new-"+tx.Id;
       if(Present(work)||Present(tx.Stage)||Present(tx.Temp(true))||Present(tx.Temp(false)))throw new Exception("INSTALL_CONFLICT");
       CheckSwitchTree(Target,null,tx.OldPackage,true);
       bool supportsThinking=tx.Stable>=110;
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
             if(tx.Stable<120&&HasLiveAgentOption(work))throw new Exception("AGENT_LIVE_DOWNGRADE");
             if(ux)CheckUxDowngrade(work,tx.Stable,false);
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
