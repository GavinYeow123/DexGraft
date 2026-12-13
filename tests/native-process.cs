// Compiled only into the disposable native lab. No Registry APIs, package
// executables or process termination calls. The child exits on its own
// without unwinding switch finally blocks, then a fresh process recovers.
using System;
using System.IO;
using System.Linq;
using System.Diagnostics;
using System.Web.Script.Serialization;
using Data=System.Collections.Generic.Dictionary<string,object>;
namespace Powertools {
partial class MockStore {
 internal static void Persist(string file){
   File.WriteAllText(file,new JavaScriptSerializer().Serialize(Entry.values));
 }
 internal static void Restore(string file){
   Entry=new MockStore();
   Entry.values=new JavaScriptSerializer().Deserialize<Data>(File.ReadAllText(file));
 }
}
static partial class App {
 static string exitPoint;
 static string LabStore {get{return Path.Combine(Root,"synthetic-registration.json");}}
 static void ProcessBoundary(string point){
   if(point!=exitPoint)return;
   MockStore.Persist(LabStore);
   Console.WriteLine("EXIT "+point);
   Environment.Exit(73);
 }
 static void Child(string mode,int status){
   string program=System.Reflection.Assembly.GetExecutingAssembly().Location;
   Check(Same(Path.GetDirectoryName(program),Root)&&Path.GetFileName(program)=="Lab.exe","LAB_BINARY");
   MockStore.Persist(LabStore);
   var start=new ProcessStartInfo(program,Nonce+" "+mode){
     WorkingDirectory=Root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true};
   using(var p=Process.Start(start)){
     string result=p.StandardOutput.ReadToEnd().Trim();
     p.WaitForExit();
     Check(p.ExitCode==status&&result==(status==73?"EXIT "+mode.Split('_')[1]:"REENTRY "+mode),"CHILD_"+mode);
   }
   Plain(LabStore);
   MockStore.Restore(LabStore);
 }
 static void RunChild(string[] args){
   Check(args.Length==2&&args[0]==Nonce&&Same(Environment.CurrentDirectory,Root),"CHILD_CONTEXT");
   Plain(LabStore);
   MockStore.Restore(LabStore);
   string mode=args[1];
   if(mode=="prepared"||mode=="up"||mode=="down"){
     Check(ExistingSetup()=="recover"&&RecoverSwitch()==mode&&RecoverSwitch()=="none","REENTRY_"+mode);
     MockStore.Persist(LabStore);
     Console.WriteLine("REENTRY "+mode);
     return;
   }
   Check(new[]{"down_extracting","down_prepared-one","down_published","resume_registered",
     "up_journal-written","up_moved"}.Contains(mode),"CHILD_MODE");
   exitPoint=mode.Split('_')[1];
   if(mode.StartsWith("resume_"))RecoverSwitch();
   else SwitchInstall(mode.StartsWith("down_")?Path.Combine(Root,"R1.zip"):null);
   throw new Exception("MISSING_EXIT");
 }
 static void CheckCreationList(){
   var stage=new StageTree(Path.Combine(Root,"Partial"));
   string runtime=Path.Combine(stage.Root,".runtime"),pref=Path.Combine(runtime,"settings.json");
   stage.Ensure(runtime);
   File.WriteAllText(pref,"not written by setup");
   Expect(()=>stage.Discard(),"SWITCH_RECOVERY");
   Check(File.ReadAllText(pref)=="not written by setup","FOREIGN_ALLOWED_NAME");
   File.Delete(pref);
   File.WriteAllText(pref,"own");stage.Record(pref);
   string spare=Path.Combine(Root,"saved-file");
   File.Move(pref,spare);
   File.WriteAllText(pref,"own");
   Expect(()=>stage.Discard(),"SWITCH_RECOVERY");
   Check(File.ReadAllText(pref)=="own"&&File.ReadAllText(spare)=="own","STAGE_SAME_CONTENT");
   File.Delete(pref);File.Move(spare,pref);
   using(File.Open(pref,FileMode.Open,FileAccess.Read,FileShare.None))Expect(()=>stage.Discard(),"MANAGER_BUSY");
   Directory.Move(runtime,spare);
   Directory.CreateDirectory(runtime);File.Move(Path.Combine(spare,"settings.json"),pref);
   Expect(()=>stage.Discard(),"SWITCH_RECOVERY");
   Check(File.ReadAllText(pref)=="own","STAGE_REPLACED_DIR");
   File.Move(pref,Path.Combine(spare,"settings.json"));Directory.Delete(runtime,false);Directory.Move(spare,runtime);
   stage.Discard();
   Check(!Directory.Exists(stage.Root),"OWN_PREPARATION_CLEAN");
 }
 static void ProcessRecovery(string orig,string prefs,string privacy,string cache){
   CheckCreationList();
   string zip=Path.Combine(Root,"R1.zip"),icon=Hash(orig);
   File.WriteAllText(privacy,Grant);File.WriteAllText(cache,"synthetic cache");
   string[] original=Snapshot(Target,null);
   // Ordinary exception: the creating process still has its own proofs.
   stopAt="journal-written";
   try{Expect(()=>SwitchInstall(zip),"LAB_STOP");}
   finally{IsInterrupted=false;stopAt=null;}
   Check(!HasSwitchEvidence()&&Directory.GetFileSystemEntries(Root,"App-*").Length==0&&
     Snapshot(Target,null).SequenceEqual(original),"ORDINARY_ABORT_CLEAN");

   Child("down_extracting",73);
   Check(ExistingSetup()=="recover"&&!JournalPending()&&File.Exists(Preparing),"EARLY_RECEIPT");
   Expect(()=>Install(false,false,""),"SWITCH_RECOVERY");Expect(()=>Remove(true),"SWITCH_RECOVERY");
   SimulatedLive=true;Expect(()=>RecoverSwitch(),"MANAGER_BUSY");SimulatedLive=false;
   string marker=File.ReadAllText(Preparing);
   File.AppendAllText(Preparing,"invalid");Expect(()=>RecoverSwitch(),"SWITCH_PREPARATION");
   Check(File.ReadAllText(Preparing)==marker+"invalid","BAD_PREPARATION");
   File.WriteAllText(Preparing,marker);
   string record=Path.Combine(Root,"saved-receipt");
   File.Move(Preparing,record);File.WriteAllText(Preparing,marker);
   Expect(()=>RecoverSwitch(),"SWITCH_PREPARATION");
   Check(File.ReadAllText(Preparing)==marker&&File.Exists(record),"SAME_BYTES_RECEIPT");
   File.Delete(Preparing);File.Move(record,Preparing);
   var tx=SwitchRecord.ReadPreparation();
   string partial=Target+"-new-"+tx.Id;
   Check(Directory.GetFileSystemEntries(partial).Length>0,"PARTIAL_EXTRACT");
   string unknown=Path.Combine(partial,"unrecognized.txt");
   File.WriteAllText(unknown,"keep");
   string held=Path.Combine(Root,"Original");
   Directory.Move(Target,held);Directory.CreateDirectory(Target);
   Expect(()=>RecoverSwitch(),"SWITCH_PREPARATION");
   Check(Directory.Exists(Target)&&Directory.Exists(held),"FOREIGN_TARGET");
   Directory.Delete(Target,false);Directory.Move(held,Target);
   using(File.Open(prefs,FileMode.Open,FileAccess.Read,FileShare.None))Expect(()=>RecoverSwitch(),"MANAGER_BUSY");
   MockStore.Entry.SetValue("InstallLocation",Root);Expect(()=>RecoverSwitch(),"INSTALL_CONFLICT");
   MockStore.Entry.SetValue("InstallLocation",Target);
   running=true;Expect(()=>RecoverSwitch(),"DESKTOP_RUNNING");running=false;
   Child("prepared",0);
   Check(!HasSwitchEvidence()&&Snapshot(Target,null).SequenceEqual(original)&&File.ReadAllText(unknown)=="keep","INCOMPLETE_PRESERVED");

   Child("down_prepared-one",73);
   tx=SwitchRecord.ReadPreparation();
   string lease=Path.Combine(tx.Temp(true),tx.Holder),identity=Stamp(lease),tree=DirId(tx.Stage);
   Child("prepared",0);
   Check(identity==Stamp(lease)&&tree==DirId(tx.Stage)&&Snapshot(Target,null).SequenceEqual(original),"ORPHAN_RESERVATION");

   Child("down_published",73);
   Check(Present(Preparing)&&Present(Pending),"TWO_RECEIPTS");
   Child("resume_registered",73);
   Check(!Present(Preparing)&&Present(Pending)&&Registration(null)==PriorName,"REENTRY_REGISTRATION");
   Child("down",0);
   Check(ExistingSetup()=="upgrade"&&Hash(orig)==icon&&File.Exists(prefs)&&!File.Exists(privacy)&&!File.Exists(cache)&&
     File.Exists(Path.Combine(Target,@".runtime\SAFE")),"PROCESS_DOWN_SAFE");
   var old=Snapshot(Target,null);
   Child("up_journal-written",73);
   tx=SwitchRecord.ReadPreparation();
   string temp=Pending+"-"+tx.Id,unpublished=Stamp(temp);
   Child("prepared",0);
   Check(unpublished==Stamp(temp)&&Snapshot(Target,null).SequenceEqual(old),"UNPUBLISHED_UNTOUCHED");
   Child("up_moved",73);
   Check(!Present(Target)&&Present(Recovery)&&Present(Pending),"PROCESS_GAP");
   Child("up",0);
   Check(!HasSwitchEvidence()&&Registration(null)==CurrentName&&ExistingSetup()=="current"&&
     Hash(orig)==icon&&File.Exists(prefs)&&File.ReadAllText(unknown)=="keep","PROCESS_UP");
   Console.WriteLine("PASS 6 independent fixture exits and 5 clean child reentries. Synthetic registration persisted, unproved partial data retained, ordinary failure cleaned.");
 }
}
}
