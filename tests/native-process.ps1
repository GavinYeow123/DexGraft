# Only the child I/O and embedded probe helpers are compiled. No launcher,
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
# Instrument only the disposable copy. Simulate same-size damage before
# opening the pin, a writer immediately before launch and a cleanup failure.
$body=($methods -join [Environment]::NewLine).Replace('Plain(script);','BeforePin(script);Plain(script);').
    Replace('ReadChild(info,timeout,out exitCode)','ReadChild(info,timeout,out exitCode,arguments=="-Mode progress")').
    Replace('Process.Start(info)','StartFixture(info)').Replace('File.Delete(script);','RemoveFixture(script);')
if ($body -match 'Process\.Start\(|Registry|GetFolderPath|GetProcessById') {throw 'Unexpected process boundary'}
$probe=@'
param([string]$Mode)
if ($Mode -eq 'progress') {
    for ($i=0;$i -lt 10;$i++){[Console]::Error.WriteLine('DG_PROGRESS');[Threading.Thread]::Sleep(300)}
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
using System.Web.Script.Serialization;
using Data=System.Collections.Generic.Dictionary<string,object>;
static class App {
 __METHODS__
 static string Get(this Data d,string k){object v;return d!=null&&d.TryGetValue(k,out v)?v.ToString():"";}
 static string temp;
 static bool corrupt,failDelete,simulated;
 static Process child;
 static int starts;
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
 public static int Main(){
   try{
     temp=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"Temp");
     Directory.CreateDirectory(temp);
     Environment.SetEnvironmentVariable("TEMP",temp);
     Environment.SetEnvironmentVariable("TMP",temp);
     Environment.SetEnvironmentVariable("NODE_OPTIONS","LAB_OPTION");
     Environment.SetEnvironmentVariable("PSModulePath",Path.Combine(temp,"LAB_USER_MODULES"));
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
     Expect("host","failed",8000,"PROBE_FAILED");Empty();
     Expect("links","large",8000,"BAD_RESULT");Empty();
     Expect("links","slow",750,"MANAGER_TIMEOUT");Empty();
     failDelete=true;
     Expect("host","slow",750,"MANAGER_TIMEOUT");
     using(child)Check(child!=null&&child.WaitForExit(2000),"LEAKED_PROCESS");
     var files=Directory.GetFiles(temp,"*.ps1");
     Check(simulated&&files.Length==1&&starts==7,"CLEANUP_EXCEPTION");
     File.Delete(files[0]);Empty();
     Console.WriteLine("PASS native probes: pinned scripts, hash, environment, bounded output, timeout, child exit and cleanup.");
     return 0;
   }catch(Exception e){Console.Error.WriteLine(e);return 1;}
 }
}
'@
$cs=Join-Path $lab 'Test.cs'
[IO.File]::WriteAllText($cs,$test.Replace('__METHODS__',$body))
$exe=Join-Path $lab 'ProbeLab.exe'
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /r:System.Web.Extensions.dll "/resource:$lab\links.ps1,links" "/resource:$lab\host.ps1,host" "/out:$exe" $cs
if ($LASTEXITCODE) {throw 'Native probe compilation failed'}
& $exe
if ($LASTEXITCODE) {throw "Native probes failed in $lab"}
