using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Threading;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Data=System.Collections.Generic.Dictionary<string,object>;

namespace Powertools {
static partial class App {
#if !SETUP
 // Neither executable may be mapped when the worker exchanges the two
 // launchers. Move the UI out of that set, even in the portable edition.
 internal static void OpenOnlineCenter(){
   string token=Guid.NewGuid().ToString("N");
   string dir=Path.GetTempPath(),name=Path.GetFileName(Me);
   string copy=Path.Combine(dir,"dg-recovery-"+token+".exe");
   if(!OnlinePending(Here)||!(name.Equals("Maintenance.exe",StringComparison.OrdinalIgnoreCase)||
      name.Equals("Launcher.exe",StringComparison.OrdinalIgnoreCase)))throw new Exception("UPDATE_RECOVERY");
   Guard(dir);Plain(Me);
   File.Copy(Me,copy,false);
   Plain(copy);
   using(var pin=File.OpenRead(copy)){
     if(Hash(copy)!=Hash(Me))throw new Exception("INTEGRITY");
     var args="--online-maintenance "+token+" "+Process.GetCurrentProcess().Id+" "+name+" "+(English?"en":"zh")+" "+Quote(Here);
     Open(copy,args);
   }
 }
 internal static int RunOnlineCenter(string[] args){
   int parent;
   if(args.Length!=6||!Match(args[1],"[0-9a-f]{32}")||!Int32.TryParse(args[2],out parent)||parent<=0||
      !(args[3].Equals("Maintenance.exe",StringComparison.OrdinalIgnoreCase)||args[3].Equals("Launcher.exe",StringComparison.OrdinalIgnoreCase))||
      !Same(Me,Path.Combine(Path.GetTempPath(),"dg-recovery-"+args[1]+".exe"))||
      !Match(args[5],@"[A-Za-z]:\\[^:]+")||Path.GetFullPath(args[5])!=args[5])throw new Exception("BAD_ACTION");
   Guard(Here);
   Here=args[5];
   Guard(Here);Plain(Path.Combine(Here,"online"));Plain(Me);
   var hash=Hash(Me);
   string original=Path.Combine(Here,args[3]);
   Plain(original);
   if(hash!=Hash(original))throw new Exception("INTEGRITY");
   var cleanup=StartCleanup(hash);
   AppDomain.CurrentDomain.ProcessExit+=delegate{SignalCleanup(cleanup);};
   try{using(var p=Process.GetProcessById(parent))if(!p.WaitForExit(20000))throw new Exception("MANAGER_BUSY");}
   catch(ArgumentException){} // Parent already exited.
   if(!OnlinePending(Here))throw new Exception("NO_JOURNAL");
   English=args[4]=="en";
   Application.Run(new Center(false,false,false,"online"));
   return 0;
 }
#endif
 // Keep read-only handles to the independent runtime and every embedded
 // dependency up to worker exit. No executable path comes from switch.json.
 static string Sha(Stream stream){
   using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
 }
 static void Pin(string file,Stream source,string expected,List<FileStream> pins){
   using(var output=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None))source.CopyTo(output);
   Plain(file);
   var pin=File.OpenRead(file);
   pins.Add(pin);
   if(Sha(pin)!=expected)throw new Exception("INTEGRITY");
 }
 static void PinRuntime(string home,string bin,List<FileStream> pins){
#if SETUP
   using(var bundle=typeof(App).Assembly.GetManifestResourceStream("bundle")){
     if(bundle==null||Sha(bundle)!=Build.BundleHash)throw new Exception("INTEGRITY");
     bundle.Position=0;
     using(var zip=new ZipArchive(bundle,ZipArchiveMode.Read))
     using(var node=zip.GetEntry("runtime/node.exe").Open())Pin(bin,node,Build.NodeHash,pins);
   }
#else
   // At least one of the running switch worker and runtime copies must
   // match the exact Node digest compiled into this executable.
   var worker=Path.Combine(home,"online","worker-"+Build.NodeHash+".exe");
   var source=File.Exists(worker)?worker:Path.Combine(home,"runtime","node.exe");
   Guard(Path.GetDirectoryName(source));Plain(Path.GetDirectoryName(source));Plain(source);
   using(var input=File.OpenRead(source)){
     if(input.Length>150L*1024*1024)throw new Exception("INTEGRITY");
     Pin(bin,input,Build.NodeHash,pins);
   }
#endif
 }
 static Data RunOnlineWorker(string home){
   string temp=Path.GetTempPath(),dir=Path.Combine(temp,"dg-recover-"+Guid.NewGuid().ToString("N"));
   Guard(temp);
   if(Directory.Exists(dir))throw new Exception("INSTALL_CONFLICT");
   Directory.CreateDirectory(dir);Plain(dir);
   var pins=new List<FileStream>();
   try{
     string bin=Path.Combine(dir,"node.exe");
     PinRuntime(home,bin,pins);
     var app=typeof(App).Assembly;
     foreach(string resource in app.GetManifestResourceNames()){
       if(!resource.StartsWith("recovery.",StringComparison.Ordinal))continue;
       string name=resource.Substring("recovery.".Length);
       if(!Match(name,@"[a-z0-9-]+\.(?:ps1|mjs)"))throw new Exception("INTEGRITY");
       using(var data=app.GetManifestResourceStream(resource)){
         var hash=Sha(data);data.Position=0;
         Pin(Path.Combine(dir,name),data,hash,pins);
       }
     }
     string script=Path.Combine(dir,"recover-online.mjs");
     var info=ProcessInfo(bin,dir,Quote(script)+" recover-online");
     var env=info.EnvironmentVariables;
     env.Clear();
     foreach(string key in new[]{"USERPROFILE","LOCALAPPDATA","APPDATA","TEMP","TMP","HOMEDRIVE","HOMEPATH",
       "USERNAME","USERDOMAIN","ProgramData","ProgramFiles","ProgramFiles(x86)","ProgramW6432","ALLUSERSPROFILE","PATHEXT"}){
       var value=Environment.GetEnvironmentVariable(key);if(value!=null)env[key]=value;
     }
     string system=Environment.SystemDirectory,ps=Path.Combine(system,@"WindowsPowerShell\v1.0");
     env["SystemRoot"]=env["WINDIR"]=Path.GetDirectoryName(system);
     env["PATH"]=system+";"+ps;
     env["PSModulePath"]=Path.Combine(ps,"Modules");
     env["DG_RECOVERY_DIRECTORY"]=home;
     int exit;
     Data result;
     string text=ReadChild(info,240000,out exit);
     try{result=new JavaScriptSerializer().Deserialize<Data>(text);}catch{throw new Exception("MANAGER_FAILED");}
     if(exit!=0||!result.Yes("ok")||!result.Yes("recovered"))
       throw new Exception(result.Get("error")==""?"MANAGER_FAILED":result.Get("error"));
     if(OnlinePending(home))throw new Exception("UPDATE_RECOVERY");
     return result;
   }finally{
     foreach(var pin in pins){
       string file=pin.Name;pin.Dispose();
       try{Guard(dir);Plain(dir);Plain(file);File.Delete(file);}catch{}
     }
     try{Guard(dir);Plain(dir);Directory.Delete(dir,false);}catch{}
   }
 }
 internal static Data RecoverOnline(){
   using(var mutex=new Mutex(false,@"Local\CodexPowertools-Setup-v1")){
     Acquire(mutex);
     try{
#if SETUP
       string home=Target;
       if(ExistingSetup()!="online")throw new Exception("UPDATE_RECOVERY");
#else
       string home=Here;
       if(!Same(Path.GetDirectoryName(Me),Path.GetTempPath())||!Match(Path.GetFileName(Me),@"dg-recovery-[0-9a-f]{32}\.exe"))
         throw new Exception("BAD_ACTION");
       if(Same(home,Target)&&HasSwitchEvidence())throw new Exception("SWITCH_RECOVERY");
#endif
       if(!OnlinePending(home))throw new Exception("NO_JOURNAL");
       return RunOnlineWorker(home);
     }finally{mutex.ReleaseMutex();}
   }
 }
}
}
