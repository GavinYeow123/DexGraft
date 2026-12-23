#if SETUP && DEXGRAFT_REVIEW
using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Powertools {
static partial class App {
 // The setup mutex serializes full installers. A distinct child name
 // makes even R1's stale-lease collector leave this transaction alone.
 static string Preparing {get{return Target+"-switch-v2.preparing";}}
 static string Pending {get{return Target+"-switch-v2.pending";}}
 static string Committed {get{return Target+"-switch-v2.committed";}}
 static string Reverting {get{return Target+"-switch-v2.reverting";}}
 static string Reverted {get{return Target+"-switch-v2.reverted";}}
 static bool Present(string path){
   try{File.GetAttributes(path);return true;}
   catch(FileNotFoundException){return false;}
   catch(DirectoryNotFoundException){return false;}
 }
 static bool SwitchPending(){return Present(Preparing)||JournalPending();}
 static bool JournalPending(){return Present(Pending)||Present(Committed)||Present(Reverting)||Present(Reverted);}
 static void RequireSwitch(bool ok){if(!ok)throw new Exception("SWITCH_RECOVERY");}
 static void Boundary(string point){
#if SWITCH_LAB
   InterruptAt(point);
#endif
 }
 static bool OwnerAlive(int pid){
   try{using(var p=Process.GetProcessById(pid))return !p.HasExited;}
   catch(ArgumentException){return false;}
   catch{return true;}
 }
 static string Digest(Stream s){
   using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(s)).Replace("-","").ToLowerInvariant();
 }
 static string Digest(string text){using(var s=new MemoryStream(Encoding.UTF8.GetBytes(text)))return Digest(s);}
 // Derive the executable file list independently of the journal. Includes
 // both launchers, the immutable bootstrap, native marker and current.json.
 static readonly Lazy<string> CurrentPackage=new Lazy<string>(delegate{
   var rows=new List<string>();
   using(var s=typeof(App).Assembly.GetManifestResourceStream("bundle")){
     RequireSwitch(s!=null&&Digest(s)==Build.BundleHash);
     s.Position=0;
     using(var zip=new ZipArchive(s,ZipArchiveMode.Read)){
       foreach(var e in zip.Entries)using(var input=e.Open())rows.Add(e.FullName+" "+Digest(input));
     }
   }
   rows.Sort(StringComparer.Ordinal);
   return Digest(String.Join("\n",rows)+"\n");
 });

 // Compare content, volume and file identity. Delete only via the verified
 // handle, never by reopening a path after a successful hash comparison.
 [StructLayout(LayoutKind.Sequential)]
 struct FileFacts{
   public uint Attr,CreatedLow,CreatedHigh,AccessLow,AccessHigh,WriteLow,WriteHigh,Volume,SizeHigh,SizeLow,Links,IndexHigh,IndexLow;
 }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]
 static extern SafeFileHandle CreateFile(string path,uint access,uint share,IntPtr security,uint disposition,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true)]
 static extern bool GetFileInformationByHandle(SafeFileHandle handle,out FileFacts info);
 [DllImport("kernel32.dll",SetLastError=true)]
 static extern bool SetFileInformationByHandle(SafeFileHandle handle,int type,ref int info,uint size);
 // NTFS may inherit the creation time of a previous namesake on
 // rename. Volume + file index (including the sequence) survive moves.
 static string Identity(FileFacts info){
   return info.Volume.ToString("x8")+info.IndexHigh.ToString("x8")+info.IndexLow.ToString("x8");
 }
 static string DirId(string dir){
   Guard(dir);
   using(var h=CreateFile(dir,0,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)){
     FileFacts info;
     if(h.IsInvalid||!GetFileInformationByHandle(h,out info)||(info.Attr&0x410)!=0x10)throw new Exception("SWITCH_RECOVERY");
     return Identity(info);
   }
 }
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true,EntryPoint="CreateDirectoryW",ExactSpelling=true)]
 static extern bool MakeNewDirectory(string path,IntPtr security);
 static string NewFolder(string dir){
   Guard(Path.GetDirectoryName(dir));
   if(!MakeNewDirectory(dir,IntPtr.Zero))throw new Exception("INSTALL_CONFLICT");
   return DirId(dir);
 }
 // Delete only the already verified, empty directory, using its handle.
 static void DropFolder(string path,string id){
   Guard(path);
   using(var h=CreateFile(path,0x10000u,7,IntPtr.Zero,3,0x02200000,IntPtr.Zero)){
     FileFacts info;
     if(h.IsInvalid)throw new Exception("MANAGER_BUSY");
     RequireSwitch(GetFileInformationByHandle(h,out info)&&(info.Attr&0x410)==0x10&&Identity(info)==id);
     int yes=1;
     if(!SetFileInformationByHandle(h,4,ref yes,4))throw new Exception("MANAGER_BUSY");
   }
 }
 static string Stamp(string path,string remove=null){
   Guard(Path.GetDirectoryName(path));Plain(path);
   using(var handle=CreateFile(path,remove==null?0x80000000u:0x80010000u,0,IntPtr.Zero,3,0x00200000,IntPtr.Zero)){
     if(handle.IsInvalid)throw new Exception("MANAGER_BUSY");
     FileFacts info;
     RequireSwitch(GetFileInformationByHandle(handle,out info)&&info.Links==1&&(info.Attr&0x411)==0);
     using(var stream=new FileStream(handle,FileAccess.Read)){
       string value=Digest(stream)+" "+Identity(info);
       if(remove!=null){
         RequireSwitch(value==remove);
         int yes=1;
         if(!SetFileInformationByHandle(handle,4,ref yes,4))throw new Exception("MANAGER_BUSY");
       }
       return value;
     }
   }
 }
 static void Collect(string dir,string prefix,List<string> rows,string lease){
   Plain(dir);
   foreach(var path in Directory.GetFileSystemEntries(dir)){
     Plain(path);
     string name=prefix+Path.GetFileName(path);
     if(name=="lifecycle.lock"&&lease!=null)continue;
     if(name==".runtime/active.lock"||name=="boot.pid"||name=="updates.lock"||name=="uninstall.pending"||
       name=="backups/links/commit.lock"||name=="backups/links/pending.json")throw new Exception("MANAGER_BUSY");
     bool folder=Directory.Exists(path);
     if(!Owned(name,folder))throw new Exception("UNEXPECTED_FILES");
     if(folder){rows.Add(name+"/");Collect(path,name+"/",rows,lease);}
     else rows.Add(name+" "+Stamp(path));
   }
 }
 static string[] Snapshot(string dir,string lease){
   Guard(dir);
   var rows=new List<string>();Collect(dir,"",rows,lease);
   rows.Sort(StringComparer.Ordinal);
   return rows.ToArray();
 }
 static string ProgramHash(string[] rows){
   var files=new List<string>();
   foreach(var row in rows){
     if(row.EndsWith("/"))continue;
     int space=row.IndexOf(' ');
     RequireSwitch(space>0&&Match(row.Substring(space+1),"[a-f0-9]{64} [a-f0-9]{24}"));
     string name=row.Substring(0,space);
     RequireSwitch(Owned(name,false));
     if(name.StartsWith(".runtime/")||name.StartsWith("backups/")||name=="installed.flag"||name=="updates.json")continue;
     files.Add(row.Substring(0,space+65));
   }
   return Digest(String.Join("\n",files)+"\n");
 }
 static IEnumerable<string> LinkRows(string[] rows){
   return rows.Where(s=>s.StartsWith("backups/links/")&&!s.EndsWith("/")).Select(s=>s.Substring(0,s.LastIndexOf(' ')));
 }
 static void ValidatePair(SwitchRecord tx){
   RequireSwitch(ProgramHash(tx.Old)==tx.OldPackage&&ProgramHash(tx.New)==tx.NewPackage);
   // v1.5.0 through v1.5.5 support the optional UX slot among these predecessors.
   // A resumed downgrade must obey the same precondition as a fresh one.
   if(tx.Down&&!tx.SupportsUx)RequireSwitch(!tx.Old.Concat(tx.New).Any(row=>row.StartsWith(".runtime/ux-options.json ",StringComparison.Ordinal)));
   RequireSwitch(LinkRows(tx.Old).SequenceEqual(LinkRows(tx.New))&&tx.New.Any(s=>s.StartsWith("backups/links/state.json ")));
   // A copied policy gets a new file identity. Match the path and digest
   // against the pinned source, including the case where both are absent.
   foreach(string path in new[]{".runtime/privacy.json",".runtime/privacy.initialized","updates.json",".runtime/overview-cache.json"}){
     Func<string[],IEnumerable<string>> copy=rows=>rows.Where(s=>s.StartsWith(path+" ",StringComparison.Ordinal))
       .Select(s=>s.Substring(0,s.LastIndexOf(' ')));
     if(!tx.KeepPrivacy)RequireSwitch(!copy(tx.New).Any());
     else if(path!=".runtime/overview-cache.json"||copy(tx.New).Any())
       RequireSwitch(copy(tx.Old).SequenceEqual(copy(tx.New)));
   }
   foreach(var row in tx.New){
     if(row==".runtime/"||!row.StartsWith(".runtime/"))continue;
     string name=row.Split(' ')[0].Substring(9);
     RequireSwitch(name=="SAFE"||Prefs.Contains(name)||(tx.KeepPrivacy&&
       (name=="privacy.json"||name=="privacy.initialized"||name=="overview-cache.json")));
   }
   bool safe=tx.Down||tx.Old.Any(s=>s.StartsWith(".runtime/SAFE "));
   RequireSwitch(safe==tx.New.Any(s=>s.StartsWith(".runtime/SAFE "+Digest("")+" ")));
 }
 // Read paths only from the current enumeration. Journal strings are
 // evidence for comparisons, never paths used for deletion or execution.
 static void TrimVerified(string dir,string[] expected,string lease,Dictionary<string,string> folders=null){
   var rows=Snapshot(dir,lease);
   RequireSwitch(rows.SequenceEqual(expected));
   foreach(var row in rows.Reverse()){
     if(row.EndsWith("/")){
       string path=Path.GetFullPath(Path.Combine(dir,row.TrimEnd('/')));
       DropFolder(path,folders==null?DirId(path):folders[path]);
     }else{
       int cut=row.IndexOf(' ');
       Stamp(Path.Combine(dir,row.Substring(0,cut)),row.Substring(cut+1));
       if(lease!=null)Boundary("trimming");
     }
   }
 }

 sealed class SwitchRecord {
   internal readonly bool Down;
   internal readonly string Prior;
   bool IsDexGraft {get{return Prior!="upgrade";}}
   internal bool SupportsUx {get{return Prior=="stable150"||Prior=="stable151"||Prior=="stable152"||Prior=="stable153"||Prior=="stable154"||Prior=="stable155"||Prior=="stable160"||Prior=="stable161";}}
   internal bool KeepPrivacy {get{return !Down&&IsDexGraft;}}
   internal string Id,OriginalLease,ReplacementLease,JournalStamp;
   internal int Pid;
   internal string[] Old,New;
   internal string NewId;
   // All DexGraft releases share registration details with the public betas.
   // Keep the predecessor explicit in both records even after either move.
   string Direction {get{return (Down?"down":"up")+(IsDexGraft?"-"+Prior:"");}}
   string PriorPackage {get{return Prior=="stable153"?Stable153Files:Prior=="stable154"?Stable154Files:Prior=="stable155"?Stable155Files:Prior=="stable160"?Stable160Files:Prior=="stable161"?Stable161Files:Prior=="stable152"?Stable152Files:Prior=="stable151"?Stable151Files:Prior=="stable150"?Stable150Files:Prior=="stable141"?Stable141Files:Prior=="stable140"?Stable140Files:Prior=="stable131"?Stable131Files:Prior=="stable130"?Stable130Files:Prior=="stable120"?Stable120Files:Prior=="stable110"?Stable110Files:Prior=="stable100"?Stable100Files:Prior=="beta5"?Beta5Files:Prior=="beta3"?Beta3Files:Prior=="beta2"?Beta2Files:Prior=="beta1"?Beta1Files:IsDexGraft?BetaFiles:R1Files;}}
   internal string Before {get{return Down||IsDexGraft?CurrentName:PriorName;}}
   internal string After {get{return Down&&!IsDexGraft?PriorName:CurrentName;}}
   internal string OldPackage {get{return Down?CurrentPackage.Value:PriorPackage;}}
   internal string NewPackage {get{return Down?PriorPackage:CurrentPackage.Value;}}
   internal string Holder {get{return "switch-"+Id;}}
   internal string Stage {get{return Target+(!Down?"-new-":(Prior=="stable100"||Prior=="stable110"||Prior=="stable120"||Prior=="stable130"||Prior=="stable131"||Prior=="stable140"||Prior=="stable141"||Prior=="stable150"||Prior=="stable151"||Prior=="stable152"||Prior=="stable153"||Prior=="stable154"||Prior=="stable155"||Prior=="stable160"||Prior=="stable161")?"-stable-":IsDexGraft?"-beta-":"-r1-")+Id;}}
   internal SwitchRecord(bool down,string prior){
     RequireSwitch(prior=="upgrade"||prior=="beta"||prior=="beta1"||prior=="beta2"||prior=="beta3"||prior=="beta5"||prior=="stable100"||prior=="stable110"||prior=="stable120"||prior=="stable130"||prior=="stable131"||prior=="stable140"||prior=="stable141"||prior=="stable150"||prior=="stable151"||prior=="stable152"||prior=="stable153"||prior=="stable154"||prior=="stable155"||prior=="stable160"||prior=="stable161");
     Id=Guid.NewGuid().ToString();Down=down;Prior=prior;Pid=Process.GetCurrentProcess().Id;
   }
   SwitchRecord(string direction):this(direction.StartsWith("down",StringComparison.Ordinal),
     direction.EndsWith("-stable153",StringComparison.Ordinal)?"stable153":
     direction.EndsWith("-stable154",StringComparison.Ordinal)?"stable154":
     direction.EndsWith("-stable155",StringComparison.Ordinal)?"stable155":
     direction.EndsWith("-stable160",StringComparison.Ordinal)?"stable160":
     direction.EndsWith("-stable161",StringComparison.Ordinal)?"stable161":
     direction.EndsWith("-stable152",StringComparison.Ordinal)?"stable152":
     direction.EndsWith("-stable151",StringComparison.Ordinal)?"stable151":
     direction.EndsWith("-stable150",StringComparison.Ordinal)?"stable150":
     direction.EndsWith("-stable141",StringComparison.Ordinal)?"stable141":
     direction.EndsWith("-stable140",StringComparison.Ordinal)?"stable140":
     direction.EndsWith("-stable131",StringComparison.Ordinal)?"stable131":
     direction.EndsWith("-stable130",StringComparison.Ordinal)?"stable130":
     direction.EndsWith("-stable120",StringComparison.Ordinal)?"stable120":
     direction.EndsWith("-stable110",StringComparison.Ordinal)?"stable110":
     direction.EndsWith("-stable100",StringComparison.Ordinal)?"stable100":
     direction.EndsWith("-beta5",StringComparison.Ordinal)?"beta5":
     direction.EndsWith("-beta3",StringComparison.Ordinal)?"beta3":
     direction.EndsWith("-beta2",StringComparison.Ordinal)?"beta2":
     direction.EndsWith("-beta1",StringComparison.Ordinal)?"beta1":direction.EndsWith("-beta",StringComparison.Ordinal)?"beta":"upgrade"){
     RequireSwitch(direction==Direction);
   }
   internal string Temp(bool original){return Target+(original?"-a-":"-b-")+Id;}
   // A receipt records the unchanged installation, not ownership of
   // whatever a later process might find at a temporary pathname.
   internal string PreparationStamp;
   string sourceId,receiptId;
   internal void PinSource(){sourceId=DirId(Target);}
   string PreparationBody(){
     var body=String.Join("\n",new[]{"DexGraft-prepare-1",Build.BundleHash,Digest(Target),Id,
       Direction,Pid.ToString(),sourceId,receiptId,Digest(String.Join("\n",Old)+"\n")})+"\n";
     return Digest(body)+"\n"+body;
   }
   internal void Begin(){
     Old=Snapshot(Target,null);
     RequireSwitch(DirId(Target)==sourceId&&ProgramHash(Old)==OldPackage);
     Registration(Before);
     using(var file=new FileStream(Preparing,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
       FileFacts info;
       RequireSwitch(GetFileInformationByHandle(file.SafeFileHandle,out info));
       receiptId=Identity(info);
       string text=PreparationBody();
       var bytes=Encoding.UTF8.GetBytes(text);
       file.Write(bytes,0,bytes.Length);file.Flush(true);
       PreparationStamp=Digest(text)+" "+receiptId;
     }
     RequireSwitch(Stamp(Preparing)==PreparationStamp);
   }
   internal void ValidateSource(){
     RequireSwitch(Stamp(Preparing)==PreparationStamp&&!Present(Recovery)&&DirId(Target)==sourceId);
     Registration(Before);
     RequireSwitch(Old.SequenceEqual(Snapshot(Target,null)));
   }
   internal void EndPreparation(){
     Stamp(Preparing,PreparationStamp);
     PreparationStamp=null;
   }
   internal static SwitchRecord ReadPreparation(){
     Plain(Preparing);
     if(new FileInfo(Preparing).Length>1024)throw new Exception("SWITCH_PREPARATION");
     string stamp=Stamp(Preparing),text=File.ReadAllText(Preparing);
     string[] parts=text.Split('\n');
     Guid guid;int pid;
     if(parts.Length!=11||!Guid.TryParseExact(parts[4],"D",out guid)||
       !Int32.TryParse(parts[6],out pid)||pid<=0)throw new Exception("SWITCH_PREPARATION");
     var tx=new SwitchRecord(parts[5]){Id=guid.ToString(),Pid=pid,PreparationStamp=stamp,
       sourceId=DirId(Target),receiptId=stamp.Split(' ')[1],Old=Snapshot(Target,null)};
     if(text!=tx.PreparationBody()||!stamp.StartsWith(Digest(text)+" "))throw new Exception("SWITCH_PREPARATION");
     if(OwnerAlive(pid))throw new Exception("MANAGER_BUSY");
     RequireSwitch(ProgramHash(tx.Old)==tx.OldPackage);
     CheckIdentity(Target,null);
     tx.ValidateSource();
     return tx;
   }
   internal void DiscardReservations(){
     if(JournalStamp!=null)Stamp(Pending+"-"+Id,JournalStamp);
     foreach(bool original in new[]{true,false}){
       string proof=original?OriginalLease:ReplacementLease;
       if(proof==null)continue;
       string dir=original?Target:Stage;
       string owned=CheckLease(dir,original,true,false);
       RequireSwitch(owned==Temp(original));
       var parts=proof.Split(' ');
       Stamp(Path.Combine(owned,Holder),parts[0]+" "+parts[1]);
       DropFolder(owned,parts[2]);
     }
   }
   string Prepare(bool original){
     string dir=Temp(original);
     string identity=NewFolder(dir);
     string p=Path.Combine(dir,Holder);
     WriteNew(p,Pid.ToString());
     RequireSwitch(identity==DirId(dir)&&DirId(original?Target:Stage)==(original?sourceId:NewId));
     return Stamp(p)+" "+identity+" "+DirId(original?Target:Stage);
   }
   static void WriteNew(string path,string text){
     using(var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
       byte[] data=Encoding.UTF8.GetBytes(text);file.Write(data,0,data.Length);file.Flush(true);
     }
   }
   string Encode(){
     string body=String.Join("\n",new[]{"DexGraft-2",Build.BundleHash,Digest(Target),Id,Direction,Pid.ToString(),
       OriginalLease,ReplacementLease,String.Join("\n",Old),"=",String.Join("\n",New)})+"\n";
     return Digest(body)+"\n"+body;
   }
   internal void Publish(){
     OriginalLease=Prepare(true);Boundary("prepared-one");
     ReplacementLease=Prepare(false);Boundary("prepared-two");
     string temp=Pending+"-"+Id;
     string body=Encode();
     RequireSwitch(body.Length<=524288);
     WriteNew(temp,body);
     JournalStamp=Stamp(temp);
     RequireSwitch(JournalStamp.StartsWith(Digest(body)+" "));
     Boundary("journal-written");
     RequireSwitch(Stamp(temp)==JournalStamp&&Stamp(Preparing)==PreparationStamp);
     File.Move(temp,Pending);
     Boundary("published");
     EndPreparation();
   }
   internal static SwitchRecord Read(string path){
     Plain(path);
     RequireSwitch(new FileInfo(path).Length<=524288);
     string stamp=Stamp(path);
     string body=File.ReadAllText(path);
     var fields=body.Split('\n');
     int split=Array.IndexOf(fields,"=");
     Guid id;int pid;
     RequireSwitch(split>9&&fields.Length>split+2&&Guid.TryParseExact(fields[4],"D",out id));
     if(!Int32.TryParse(fields[6],out pid)||pid<=0)throw new Exception("INVALID_LOCK");
     var tx=new SwitchRecord(fields[5]){Id=fields[4],Pid=pid,OriginalLease=fields[7],ReplacementLease=fields[8],
        Old=fields.Skip(9).Take(split-9).ToArray(),New=fields.Skip(split+1).Take(fields.Length-split-2).ToArray(),JournalStamp=stamp};
     RequireSwitch(tx.Encode()==body&&stamp.StartsWith(Digest(body)+" ")&&Stamp(path)==stamp);
     ValidatePair(tx);
     if(OwnerAlive(pid))throw new Exception("MANAGER_BUSY");
     return tx;
   }
   internal void Check(string path){
     RequireSwitch(Stamp(path)==JournalStamp&&new[]{Pending,Committed,Reverting,Reverted}.Count(Present)==1);
   }
   internal string CheckLease(string dir,bool original,bool allowTemp,bool releasing){
     string temp=Temp(original),issued=Path.Combine(dir,"lifecycle.lock");
     string expected=original?OriginalLease:ReplacementLease;
     string[] proof=expected.Split(' ');
     RequireSwitch(proof.Length==4&&proof[3]==DirId(dir));
     bool staged=Present(temp);
     RequireSwitch(!staged||(allowTemp&&!Present(issued)));
     string owner=staged?temp:issued,file=Path.Combine(owner,Holder);
     if(!Present(owner)){RequireSwitch(releasing);return null;}
     if(DirId(owner)!=proof[2])throw new Exception("LOCK_CHANGED");
     var entries=Directory.GetFileSystemEntries(owner);
     if(entries.Length==0&&releasing)return owner;
     if(entries.Length!=1||entries[0]!=file||!expected.StartsWith(Digest(Pid.ToString())+" ")||
        new FileInfo(file).Length>12||Stamp(file)!=proof[0]+" "+proof[1])throw new Exception("LOCK_CHANGED");
     return owner;
   }
   internal void Reserve(string dir,bool original){
     string owned=CheckLease(dir,original,true,false);
     if(owned==Temp(original))Directory.Move(owned,Path.Combine(dir,"lifecycle.lock"));
   }
   internal void Release(string dir,bool original){
     string owned=CheckLease(dir,original,false,true);
     if(owned==null)return;
     string file=Path.Combine(owned,Holder);
     if(Present(file)){
       string[] proof=(original?OriginalLease:ReplacementLease).Split(' ');
       Stamp(file,proof[0]+" "+proof[1]);
     }
     DropFolder(owned,(original?OriginalLease:ReplacementLease).Split(' ')[2]);
   }
 }

 static void VerifySide(SwitchRecord tx,string dir,bool original,bool allowTemp,bool releasing){
   Guard(dir);
   tx.CheckLease(dir,original,allowTemp,releasing);
   RequireSwitch(Snapshot(dir,tx.Holder).SequenceEqual(original?tx.Old:tx.New));
   CheckIdentity(dir,null);
 }
 // Valid layouts before commit, in order:
 // Target + stage, recovery + stage, recovery + Target. No name alone
 // proves ownership. Check both exact snapshots even on a repeated resume.
 static void Advance(SwitchRecord tx,bool resuming){
   tx.Check(Pending);
   bool moved=Present(Recovery),staged=Present(tx.Stage);
   RequireSwitch((moved||staged)&&Present(Target)==(!moved||!staged));
   string original=moved?Recovery:Target,next=staged?tx.Stage:Target;
   string name=Registration(null);
   RequireSwitch(name==tx.Before||(!staged&&name==tx.After));
   VerifySide(tx,original,true,!moved,false);
   VerifySide(tx,next,false,!moved,false);
   if(resuming)CheckEnvironment(original);
   tx.Check(Pending);
   tx.Reserve(original,true);Boundary("reserved-one");
   tx.Reserve(next,false);Boundary("reserved");
   VerifySide(tx,original,true,false,false);
   VerifySide(tx,next,false,false,false);
   Registration(name);
   if(!moved){
     Directory.Move(Target,Recovery);original=Recovery;
     Boundary("moved");
   }
   try{
     if(staged){
       tx.Check(Pending);Registration(tx.Before);
       Directory.Move(tx.Stage,Target);next=Target;
       Boundary("placed");
     }
     CheckEnvironment(Target);
     VerifySide(tx,Target,false,false,false);
     VerifySide(tx,Recovery,true,false,false);
     tx.Check(Pending);
     if(name!=tx.After)Registration(tx.Before,tx.After);
     Registration(tx.After);
   }catch{
#if SWITCH_LAB
     if(IsInterrupted)throw;
#endif
     // Do not reverse a previous interrupted attempt on ambiguous evidence.
     // A synchronous failure with intact receipts can restore the source.
     if(resuming)throw;
     tx.Check(Pending);Registration(tx.Before);
     VerifySide(tx,Recovery,true,false,false);
     VerifySide(tx,next,false,false,false);
     File.Move(Pending,Reverting);
     Reverse(tx,false);
     throw;
   }
   Boundary("registered");
   tx.Check(Pending);
   File.Move(Pending,Committed);
   Boundary("committed");
   Complete(tx,false,false);
 }
 // A failed switch gets a durable rollback decision before either reverse
 // move. Even an interruption in the gap must never resume forward.
 static void Reverse(SwitchRecord tx,bool resuming){
   tx.Check(Reverting);Registration(tx.Before);
   bool moved=Present(Recovery),staged=Present(tx.Stage);
   RequireSwitch((moved||staged)&&Present(Target)==(!moved||!staged));
   string original=moved?Recovery:Target,replacement=staged?tx.Stage:Target;
   if(resuming)CheckEnvironment(original);
   VerifySide(tx,original,true,false,false);
   VerifySide(tx,replacement,false,false,false);
   tx.Check(Reverting);Registration(tx.Before);
   if(!staged)Directory.Move(Target,tx.Stage);
   Boundary("reverse-gap");
   if(moved)Directory.Move(Recovery,Target);
   Boundary("reverse-back");
   tx.Check(Reverting);Registration(tx.Before);
   File.Move(Reverting,Reverted);
   Complete(tx,true,false);
 }
 static void Complete(SwitchRecord tx,bool rollback,bool resuming){
   string journal=rollback?Reverted:Committed,retired=rollback?tx.Stage:Recovery;
   string registration=rollback?tx.Before:tx.After;
   string[] unused=rollback?tx.New:tx.Old;
   tx.Check(journal);Registration(registration);
   RequireSwitch(!Present(rollback?Recovery:tx.Stage));
   bool remains=Present(retired);
   VerifySide(tx,Target,rollback,false,!remains);
   if(resuming)CheckEnvironment(Target);
   tx.Check(journal);Registration(registration);
   if(remains){
     var left=Snapshot(retired,tx.Holder);
     // Removal is in reverse ordinal order. Only an intact prefix can
     // remain after a crash. Never adopt an extra, edited or replaced file.
     RequireSwitch(left.SequenceEqual(unused.Take(left.Length)));
     tx.CheckLease(retired,!rollback,false,left.Length==0);
     VerifySide(tx,Target,rollback,false,false);
     tx.Check(journal);Registration(registration);
     TrimVerified(retired,left,tx.Holder);
     tx.Release(retired,!rollback);
     DropFolder(retired,(rollback?tx.ReplacementLease:tx.OriginalLease).Split(' ')[3]);
     Boundary("retired");
   }
   tx.Check(journal);Registration(registration);
   VerifySide(tx,Target,rollback,false,true);
   tx.Release(Target,rollback);
   Boundary("released");
   Stamp(journal,tx.JournalStamp);
 }
 internal static string RecoverSwitch(){
   using(var mutex=new Mutex(false,@"Local\CodexPowertools-Setup-v1")){
     Acquire(mutex);
     try{
       Guard(Target);
       var markers=new[]{Pending,Committed,Reverting,Reverted}.Where(Present).ToArray();
       if(Present(Preparing)){
         var start=SwitchRecord.ReadPreparation();
         CheckEnvironment(Target);
         start.ValidateSource();
         if(markers.Length==0){
           // No installation path could have moved. Preserve every partial
           // output, including any orphan lease or unpublished journal.
           RequireSwitch(!JournalPending());
           start.EndPreparation();
           return "prepared";
         }
         RequireSwitch(markers.Length==1&&markers[0]==Pending);
         var published=SwitchRecord.Read(Pending);
         RequireSwitch(start.Id==published.Id&&start.Pid==published.Pid&&start.Down==published.Down&&start.Prior==published.Prior&&
           start.Old.SequenceEqual(published.Old));
         VerifySide(published,Target,true,true,false);
         VerifySide(published,published.Stage,false,true,false);
         published.Check(Pending);
         start.EndPreparation();
       }
       if(markers.Length==0){
         RequireSwitch(!Present(Recovery));
         return "none";
       }
       RequireSwitch(markers.Length==1);
       string marker=markers[0];
       var tx=SwitchRecord.Read(marker);
       if(marker==Pending)Advance(tx,true);
       else if(marker==Reverting)Reverse(tx,true);
       else Complete(tx,marker==Reverted,true);
       return marker==Reverted||marker==Reverting?"reverted":tx.Down?"down":"up";
     }finally{mutex.ReleaseMutex();}
   }
 }
}
}
#endif
