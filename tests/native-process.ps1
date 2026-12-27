# Only child I/O, embedded probe and cleanup helpers are compiled. No launcher,
# installation logic, shortcuts, app activator or actual probe is included.
$ErrorActionPreference='Stop'
$work=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
if ([IO.Path]::GetFileName($work) -ne 'work') {throw 'Run in an isolated work/<source>/tests directory'}
for ($d=[IO.DirectoryInfo]::new($work);$null -ne $d;$d=$d.Parent) {
    if ($d.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Unexpected link'}
}
$lab=Join-Path $work ('ProbeLab-'+[guid]::NewGuid().ToString('N').Substring(0,12))
[void](New-Item -ItemType Directory -Path $lab)
$program=[IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\native\Program.cs'))
$methods=foreach ($name in 'Quote','ProcessInfo','Plain','ReadChild','EmbeddedProbe') {
    $method=[regex]::Match($program,"(?ms)^ (?:public |internal )?static \w+ $name\([^\n]+\{.*?^ \}")
    if (!$method.Success) {throw "Missing native method $name"}
    $method.Value
}
$install=[IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\native\Install.cs'))
$methods+=foreach ($name in 'StartCleanup','SignalCleanup') {
    $method=[regex]::Match($install,"(?ms)^ static \w+ $name\([^\n]+\{.*?^ \}")
    if (!$method.Success) {throw "Missing native method $name"}
    $method.Value.Replace('Process.Start(command)','StartCleanupFixture(command)')
}
# Instrument only the disposable copy. Simulate same-size damage before
# opening the pin, a writer immediately before launch and a cleanup failure.
$body=($methods -join [Environment]::NewLine).Replace('Plain(script);','BeforePin(script);Plain(script);').
    Replace('ReadChild(info,timeout,out exitCode)','ReadChild(info,timeout,out exitCode,arguments=="-Mode progress"||arguments=="-Mode cancel",OnProgress,stop.Token)').
    Replace('Process.Start(info)','StartFixture(info)').Replace('File.Delete(script);','RemoveFixture(script);')
if ($body -match 'Process\.Start\(|Registry|GetFolderPath|GetProcessById') {throw 'Unexpected process boundary'}
$probe=@'
param([string]$Mode)
if ($Mode -eq 'progress') {
    [Console]::Error.WriteLine('DG_PROGRESS 0 10')
    [Console]::Error.WriteLine('DG_PROGRESS 12 10')
    [Console]::Error.WriteLine('DG_PROGRESS private 10')
    for ($i=0;$i -lt 10;$i++){
        if ($i -lt 4){[Console]::Error.WriteLine('DG_PROGRESS')}
        else {[Console]::Error.WriteLine("DG_PROGRESS $($i+1) 10")}
        [Threading.Thread]::Sleep(300)
    }
}
if ($Mode -eq 'cancel') {
    [Console]::Error.WriteLine('DG_PROGRESS 512 188743680')
    # Validate the same bounded byte frames as bootstrap/controller.mjs.
    # ReadLine uses the child console code page, which may corrupt the UTF-8 BOM.
    $pipe=[Console]::OpenStandardInput()
    $frame=[Collections.Generic.List[byte]]::new()
    while($frame.Count -lt 10){
        $b=$pipe.ReadByte()
        if($b -lt 0){break}
        $frame.Add([byte]$b)
        if($b -eq 10){break}
    }
    if([BitConverter]::ToString($frame.ToArray()) -cnotin '43-41-4E-43-45-4C-0A','EF-BB-BF-43-41-4E-43-45-4C-0A'){
        '{"error":"INVALID_CANCEL_FRAME"}'
        exit 7
    }
    '{"error":"UPDATE_CANCELLED"}'
    exit 2
}
if ($Mode -eq 'slow') {[Threading.Thread]::Sleep(15000)}
if ($Mode -eq 'failed') {'{"error":"PROBE_FAILED"}';exit 1}
if ($Mode -eq 'large') {'x'*131073;exit 0}
if ($env:NODE_OPTIONS -or $env:PSModulePath -like '*LAB_USER_MODULES*') {exit 2}
'{"result":"__RESOURCE__"}'
'@
foreach ($resource in 'links','host') {
    [IO.File]::WriteAllText((Join-Path $lab "$resource.ps1"),$probe.Replace('__RESOURCE__',$resource))
}
$test=@'
using System;
using System.IO;
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using Data=System.Collections.Generic.Dictionary<string,object>;
static class App {
 __METHODS__
 static string Get(this Data d,string k){object v;return d!=null&&d.TryGetValue(k,out v)?v.ToString():"";}
 static string temp,Me;
 const string Nonce="__NONCE__";
 static bool corrupt,failDelete,simulated;
 static Process child;
 static int starts;
 static CancellationTokenSource stop=new CancellationTokenSource();
 static int events,latest;
 static void OnProgress(int received,int total){
   events++;
   latest=received;
   if(received==512&&total==188743680)stop.Cancel();
 }
 static void Check(bool ok,string why){if(!ok)throw new Exception(why);}
 static void Guard(string path){Check(Path.GetFullPath(path).TrimEnd('\\')==temp,"LAB_SCOPE");}
 static void BeforePin(string file){
   Guard(Path.GetDirectoryName(file));
   if(corrupt)using(var f=File.OpenWrite(file))f.WriteByte(0);
 }
 static Process StartFixture(ProcessStartInfo info){
   Guard(info.WorkingDirectory);
   string file=Directory.GetFiles(temp,"*.ps1")[0];
   Check(info.FileName==Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe")&&
     info.Arguments.Contains("-NoProfile -NonInteractive")&&info.Arguments.Contains("-File "+Quote(file))&&
     !info.UseShellExecute&&info.CreateNoWindow,"UNEXPECTED_CHILD");
   Check(info.EnvironmentVariables["NODE_OPTIONS"]==null&&
     info.EnvironmentVariables["PSModulePath"]==Path.Combine(Path.GetDirectoryName(info.FileName),"Modules"),"ENV");
   try{using(File.OpenWrite(file)){}throw new Exception("WRITABLE");}catch(IOException){}
   try{File.Move(file,file+".moved");throw new Exception("MOVABLE");}catch(IOException){}
   starts++;
   var p=Process.Start(info);
   // Hold an independent handle to this one fixture child before timeout.
   if(failDelete){child=Process.GetProcessById(p.Id);Check(child.Handle!=IntPtr.Zero,"CHILD_HANDLE");}
   return p;
 }
 static void RemoveFixture(string file){
   Guard(Path.GetDirectoryName(file));
   if(failDelete){simulated=true;throw new IOException("INJECTED_FILE_BUSY");}
   File.Delete(file);
 }
 static void Expect(string resource,string mode,int timeout,string code){
   try{EmbeddedProbe(resource,"-Mode "+mode,timeout);}
   catch(Exception e){if(e.Message==code)return;throw;}
   throw new Exception("MISSING_"+code);
 }
 static void Empty(){Check(Directory.GetFileSystemEntries(temp).Length==0,"TEMP_LEAK");}
 static Process StartCleanupFixture(ProcessStartInfo info){
   Guard(Path.GetDirectoryName(Me));Plain(temp);Plain(Me);
   Check(Me==Path.Combine(temp,"placeholder.txt")&&
     info.FileName==Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe")&&
     info.WorkingDirectory==Environment.SystemDirectory&&info.CreateNoWindow&&!info.UseShellExecute&&
     info.RedirectStandardInput&&info.RedirectStandardOutput&&info.EnvironmentVariables.Count==3&&
     info.EnvironmentVariables["DG_CLEAN_FILE"]==Me,"CLEANUP_SCOPE");
   return Process.Start(info);
 }
 static void CleanupCase(bool bom,string mode,int expected){
   // Only the dedicated no-window child changes its own console encoding.
   Console.InputEncoding=new UTF8Encoding(bom);
   Me=Path.Combine(temp,"placeholder.txt");
   var bytes=Encoding.ASCII.GetBytes("disposable cleanup fixture");
   using(var file=File.Open(Me,FileMode.CreateNew,FileAccess.Write))file.Write(bytes,0,bytes.Length);
   string hash;
   using(var sha=SHA256.Create())hash=BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
   using(var cleanup=StartCleanup(hash))
   using(var witness=Process.GetProcessById(cleanup.Id)){
     Check(witness.Handle!=IntPtr.Zero&&cleanup.StandardInput.Encoding.GetPreamble().Length==(bom?3:0),"CLEANUP_ENCODING");
     if(mode=="changed")File.AppendAllText(Me,"changed");
     if(mode=="eof")cleanup.StandardInput.Close(); // Keep the registered retry helper.
     else if(mode=="wrong"){cleanup.StandardInput.WriteLine("DONE");cleanup.StandardInput.Close();}
     else SignalCleanup(cleanup);
     Check(witness.WaitForExit(15000)&&witness.ExitCode==expected,"CLEANUP_EXIT_"+mode);
   }
   Check(File.Exists(Me)==(expected!=0),"CLEANUP_FILE_"+mode);
   if(expected!=0)File.Delete(Me);
   Empty();
 }
 static void CleanupLab(){
   var exe=System.Reflection.Assembly.GetExecutingAssembly().Location;
   var start=new ProcessStartInfo(exe,Nonce){WorkingDirectory=temp,CreateNoWindow=true,
     UseShellExecute=false,RedirectStandardError=true};
   using(var p=Process.Start(start)){
     Check(p.WaitForExit(60000),"CLEANUP_LAB_TIMEOUT");
     if(p.ExitCode!=0)throw new Exception(p.StandardError.ReadToEnd());
   }
   Empty();
   Console.WriteLine("PASS cancellation and cleanup handshake with and without UTF-8 BOM, retry EOF, wrong signal and changed file.");
 }
 public static int Main(string[] args){
   try{
     temp=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"Temp");
     Directory.CreateDirectory(temp);
     Environment.SetEnvironmentVariable("TEMP",temp);
     Environment.SetEnvironmentVariable("TMP",temp);
     Environment.SetEnvironmentVariable("NODE_OPTIONS","LAB_OPTION");
     Environment.SetEnvironmentVariable("PSModulePath",Path.Combine(temp,"LAB_USER_MODULES"));
     if(args.Length!=0){
       Check(args.Length==1&&args[0]==Nonce&&Environment.CurrentDirectory==temp,"CLEANUP_LAB");
       CleanupCase(false,"plain",0);
       CleanupCase(true,"bom",0);
       CleanupCase(true,"eof",1);
       CleanupCase(false,"wrong",1);
       CleanupCase(true,"changed",3);
       // This is the isolated, no-window child. Exercise both pipe encodings
       // here without changing the calling process's console.
       foreach(bool bom in new[]{false,true}){
         Console.InputEncoding=new UTF8Encoding(bom);
         int before=events;
         Expect("links","cancel",8000,"UPDATE_CANCELLED");Empty();
         Check(stop.IsCancellationRequested&&events==before+1&&latest==512,"ENCODED_CANCEL_PIPE");
         stop.Dispose();stop=new CancellationTokenSource();
       }
       return 0;
     }
     CleanupLab();
     Expect("unlisted","scan",5000,"BAD_ACTION");
     corrupt=true;
     Expect("links","legacy",5000,"INTEGRITY");
     Check(starts==0,"CORRUPT_EXECUTED");Empty();
     corrupt=false;
     foreach(var name in new[]{"links","host"}){
       Check(EmbeddedProbe(name,"-Mode "+(name=="links"?"legacy":"host"),8000).Get("result")==name,"RESULT");
       Empty();
     }
     Check(EmbeddedProbe("links","-Mode progress",2400).Get("result")=="links","ACTIVE_DOWNLOAD");Empty();
     Check(events==6&&latest==10,"VALIDATED_BYTES");
     Expect("links","cancel",8000,"UPDATE_CANCELLED");Empty();
     Check(stop.IsCancellationRequested&&events==7&&latest==512,"CANCEL_PIPE");
     stop.Dispose();stop=new CancellationTokenSource();
     Expect("host","failed",8000,"PROBE_FAILED");Empty();
     Expect("links","large",8000,"BAD_RESULT");Empty();
     Expect("links","slow",750,"MANAGER_TIMEOUT");Empty();
     failDelete=true;
     Expect("host","slow",750,"MANAGER_TIMEOUT");
     using(child)Check(child!=null&&child.WaitForExit(2000),"LEAKED_PROCESS");
     var files=Directory.GetFiles(temp,"*.ps1");
     Check(simulated&&files.Length==1&&starts==8,"CLEANUP_EXCEPTION");
     File.Delete(files[0]);Empty();
     Console.WriteLine("PASS native probes: pinned scripts, hash, environment, bounded output, timeout, child exit and cleanup.");
     return 0;
   }catch(Exception e){Console.Error.WriteLine(e);return 1;}
 }
}
'@
$cs=Join-Path $lab 'Test.cs'
[IO.File]::WriteAllText($cs,$test.Replace('__METHODS__',$body).Replace('__NONCE__',[guid]::NewGuid().ToString('N')))
$exe=Join-Path $lab 'ProbeLab.exe'
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /r:System.Web.Extensions.dll "/resource:$lab\links.ps1,links" "/resource:$lab\host.ps1,host" "/out:$exe" $cs
if ($LASTEXITCODE) {throw 'Native probe compilation failed'}
& $exe
if ($LASTEXITCODE) {throw "Native probes failed in $lab"}
