using System;
using System.IO;
using System.Drawing;
using System.Diagnostics;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Data = System.Collections.Generic.Dictionary<string,object>;

[assembly: AssemblyVersion("0.15.0.0")]
#if DEXGRAFT_REVIEW
[assembly: AssemblyFileVersion("0.15.0.29")]
[assembly: AssemblyInformationalVersion("1.15.1+base.0.30.1")]
#else
[assembly: AssemblyFileVersion("0.15.0.1")]
#endif
[assembly: AssemblyCopyright("Copyright (c) 2026 GavinYeow123")]
[assembly: AssemblyDescription("DexGraft - MIT License. See LICENSE and THIRD_PARTY_NOTICES.md.")]
[assembly: AssemblyTitle("DexGraft")]
[assembly: AssemblyProduct("DexGraft")]
namespace Powertools {
static partial class App {
 // Permanent installer registration and installed.flag identity. Signed
 // full updates replace the program tree without changing either marker.
 internal const string Version="0.15.0";
#if DEXGRAFT_REVIEW
 internal static string Revision { get {return T("v1.15.1   ·   正式版","v1.15.1   ·   Stable");} }
#else
 internal const string Revision="R1";
#endif
 internal static string Me=Assembly.GetExecutingAssembly().Location;
 internal static string Here=Path.GetDirectoryName(Me);
 internal static string Target=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"CodexPowertools");
 internal static bool DarkTheme(){
   try{
     if(SystemInformation.HighContrast)return false;
     using(var key=Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"))
       return key!=null&&Object.Equals(key.GetValue("AppsUseLightTheme"),0);
   }catch{return false;}
 }
 [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
 static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref int value,int bytes);
 internal static void ThemeTitle(IntPtr hwnd,bool dark){
   int on=dark?1:0;
   try{if(DwmSetWindowAttribute(hwnd,20,ref on,4)!=0)DwmSetWindowAttribute(hwnd,19,ref on,4);}
   catch(DllNotFoundException){}catch(EntryPointNotFoundException){}
 }
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]
 static extern uint PrivateExtractIcons(string file,int index,int width,int height,out IntPtr icon,out uint id,uint count,uint flags);
 [DllImport("user32.dll")]static extern bool DestroyIcon(IntPtr icon);
 internal static Icon LoadMark(int size){
   IntPtr handle;uint id;
   if(PrivateExtractIcons(Me,0,size,size,out handle,out id,1,0)==1&&handle!=IntPtr.Zero){
     try{return (Icon)Icon.FromHandle(handle).Clone();}finally{DestroyIcon(handle);}
   }
   return Icon.ExtractAssociatedIcon(Me);
 }
 // IFileOpenDialog in folder mode. The selection is data only and still
 // goes through the same bounded preference import as a detected folder.
 [ComImport,Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
 class FilePicker {}
 [ComImport,Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface FileDialog {
   [PreserveSig]int Show(IntPtr owner);
   void SetFileTypes();void SetFileTypeIndex();void GetFileTypeIndex();void Advise();void Unadvise();
   void SetOptions(uint flags);
   void GetOptions(out uint flags);
   void SetDefaultFolder();void SetFolder();void GetFolder();void GetCurrentSelection();void SetFileName();void GetFileName();
   void SetTitle([MarshalAs(UnmanagedType.LPWStr)]string text);
   void SetOkButtonLabel();void SetFileNameLabel();
   void GetResult([MarshalAs(UnmanagedType.Interface)]out ShellItem item);
 }
 [ComImport,Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface ShellItem {
   void BindToHandler();void GetParent();
   void GetDisplayName(uint kind,[MarshalAs(UnmanagedType.LPWStr)]out string name);
 }
 internal static string PickFolder(IntPtr owner,string title){
   const uint PickFolders=0x20,FileSystem=0x40,NoDirectoryChange=8,PathMustExist=0x800,NoRecent=0x02000000;
   var picker=(FileDialog)new FilePicker();
   try{
     uint flags;
     picker.GetOptions(out flags);
     picker.SetOptions(flags|PickFolders|FileSystem|NoDirectoryChange|PathMustExist|NoRecent);
     picker.SetTitle(title);
     int result=picker.Show(owner);
     if(result==unchecked((int)0x800704C7))return null;
     Marshal.ThrowExceptionForHR(result);
     ShellItem item;
     picker.GetResult(out item);
     try{
       string path;
       item.GetDisplayName(0x80058000,out path); // SIGDN_FILESYSPATH
       return path;
     }finally{Marshal.ReleaseComObject(item);}
   }finally{Marshal.ReleaseComObject(picker);}
 }
 internal static bool Same(string a,string b){return String.Equals(Path.GetFullPath(a).TrimEnd('\\'),Path.GetFullPath(b).TrimEnd('\\'),StringComparison.OrdinalIgnoreCase);}
 public static string Get(this Data d,string key){object v;return d!=null&&d.TryGetValue(key,out v)&&v!=null?v.ToString():"";}
 public static bool Yes(this Data d,string key){return d.Get(key)=="True";}
 public static string Quote(string s){
   if(s.Contains("\"")||s.Contains("\n")||s.Contains("\r"))throw new Exception("INVALID_PARAMETER");
   // A run of backslashes before the closing quote must be doubled.
   int end=s.Length;
   while(end>0&&s[end-1]=='\\')end--;
   return "\""+s+new string('\\',s.Length-end)+"\"";
 }
 static ProcessStartInfo ProcessInfo(string bin,string wd,string args){
   var p=new ProcessStartInfo(bin,args){WorkingDirectory=wd,UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden};
   foreach(var key in new[]{"NODE_PATH","NODE_OPTIONS","NODE_EXTRA_CA_CERTS","NODE_TLS_REJECT_UNAUTHORIZED","NODE_V8_COVERAGE","NODE_COMPILE_CACHE","NODE_REPL_HISTORY","ELECTRON_RUN_AS_NODE"})p.EnvironmentVariables.Remove(key);
   p.EnvironmentVariables["NODE_USE_ENV_PROXY"]="0";
   return p;
 }
 public static string Hash(string path){
   using(var s=File.OpenRead(path))using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(s)).Replace("-","").ToLowerInvariant();
 }
 internal static void Plain(string p){
   if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)throw new Exception("UNSAFE_DIRECTORY");
 }
 internal static Data Call(string home,string mode,params string[] args){
   return Controller(home,mode,args,null,CancellationToken.None);
 }
 internal static Data Download(string home,string version,Action<int,int> update,CancellationToken token){
   return Controller(home,"download",new[]{version},update,token);
 }
 static Data Controller(string home,string mode,string[] args,Action<int,int> update,CancellationToken token){
   Plain(home);Plain(Path.Combine(home,"runtime"));Plain(Path.Combine(home,"bootstrap"));
   var bin=Path.Combine(home,"runtime","node.exe");
   var script=Path.Combine(home,"bootstrap","controller.mjs");
   if(Hash(bin)!=Build.NodeHash || Hash(script)!=Build.ControllerHash || Hash(Path.Combine(home,"bootstrap","version-store.mjs"))!=Build.StoreHash)throw new Exception("DAMAGED_RUNTIME");
   string line=Quote(script)+" "+mode;
   foreach(string a in args)line+=" "+Quote(a);
   int exitCode;
   token.ThrowIfCancellationRequested();
   var text=ReadChild(ProcessInfo(bin,home,line),185000,out exitCode,mode=="download",update,token);
   Data d;
   try{d=new JavaScriptSerializer().Deserialize<Data>(text);}catch{throw new Exception("MANAGER_FAILED");}
   if(exitCode!=0||!d.Yes("ok"))throw new Exception(d.Get("error")==""?"MANAGER_FAILED":d.Get("error"));
   return d;
 }
 // Only the process we started is ours. Never look up a PID to terminate it,
 // and do not walk the tree: a controller can start a long-lived adapter.
 static string ReadChild(ProcessStartInfo info,int timeout,out int exitCode,bool download=false,Action<int,int> update=null,CancellationToken token=default(CancellationToken)){
   info.RedirectStandardOutput=true;info.StandardOutputEncoding=Encoding.UTF8;
   info.RedirectStandardError=download;info.RedirectStandardInput=download;
   using(var p=Process.Start(info))
   using(var cancel=download?token.Register(delegate{
     // Write ASCII to the dedicated child pipe without the console encoding's BOM.
     // Allow the controller to unwind its leases and staging files before returning.
     try{
       var bytes=Encoding.ASCII.GetBytes("CANCEL\n");
       p.StandardInput.BaseStream.Write(bytes,0,bytes.Length);
       p.StandardInput.BaseStream.Flush();
     }catch(IOException){}catch(InvalidOperationException){}
   }):default(CancellationTokenRegistration)){
     var timer=Stopwatch.StartNew();
     long progress=0;
     if(download){
       p.ErrorDataReceived+=delegate(object sender,DataReceivedEventArgs e){
         var line=e.Data;
         if(line==null||line.Length>36)return;
         if(line!="DG_PROGRESS"){
           int bytes,total;
           var fields=line.Split(' ');
           if(fields.Length!=3||fields[0]!="DG_PROGRESS"||
             !Int32.TryParse(fields[1],out bytes)||!Int32.TryParse(fields[2],out total)||bytes<=0||bytes>total)return;
           if(update!=null&&!token.IsCancellationRequested)update(bytes,total);
         }
         Interlocked.Exchange(ref progress,timer.ElapsedMilliseconds);
       };
       p.BeginErrorReadLine();
     }
     var pending=p.StandardOutput.ReadToEndAsync();
     Func<int> remaining=()=> (int)Math.Max(0,timeout-timer.ElapsedMilliseconds+System.Threading.Interlocked.Read(ref progress));
     while(!p.WaitForExit(remaining())){
       if(download&&remaining()>0)continue;
       try{if(!p.HasExited)p.Kill();p.WaitForExit(2000);}catch{}
       throw new Exception("MANAGER_TIMEOUT");
     }
     // A descendant might still own the output pipe.
     if(!pending.Wait(remaining()))throw new Exception("MANAGER_TIMEOUT");
     exitCode=p.ExitCode;
     if(pending.Result.Length>131072)throw new Exception("BAD_RESULT");
     return pending.Result;
   }
 }
 // Both Setup scans use only the embedded script, never a file from the
 // installation being inspected. Keep a read-only handle through child exit.
 internal static Data EmbeddedProbe(string resource,string arguments,int timeout){
   if(resource!="host"&&resource!="links")throw new Exception("BAD_ACTION");
   var dir=Path.GetTempPath();
   Guard(dir);
   var script=Path.Combine(dir,"dexgraft-"+Guid.NewGuid().ToString("N")+".ps1");
   bool created=false;
   try{
     using(var source=typeof(App).Assembly.GetManifestResourceStream(resource)){
       if(source==null)throw new Exception("INTEGRITY");
       using(var output=new FileStream(script,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
         created=true;source.CopyTo(output);output.Flush(true);
       }
       Plain(script);
       using(var pin=File.OpenRead(script))
       using(var sha=SHA256.Create()){
         source.Position=0;
         if(pin.Length!=source.Length||!String.Equals(Convert.ToBase64String(sha.ComputeHash(pin)),
             Convert.ToBase64String(sha.ComputeHash(source)),StringComparison.Ordinal))throw new Exception("INTEGRITY");
         var ps=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0");
         var info=ProcessInfo(Path.Combine(ps,"powershell.exe"),dir,
           "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "+Quote(script)+" "+arguments);
         var env=info.EnvironmentVariables;
         env.Clear();
         foreach(string key in new[]{"SystemRoot","WINDIR","USERPROFILE","LOCALAPPDATA","APPDATA","TEMP","TMP",
           "HOMEDRIVE","HOMEPATH","USERNAME","USERDOMAIN","ProgramData","ProgramFiles","ProgramFiles(x86)","ProgramW6432","ALLUSERSPROFILE","PATHEXT"}){
           var value=Environment.GetEnvironmentVariable(key);if(value!=null)env[key]=value;
         }
         env["PATH"]=Environment.SystemDirectory+";"+ps;
         env["PSModulePath"]=Path.Combine(ps,"Modules");
         int exitCode;
         var text=ReadChild(info,timeout,out exitCode);
         var result=new JavaScriptSerializer().Deserialize<Data>(text);
         if(result==null||exitCode!=0||result.Get("error")!="")
           throw new Exception(result.Get("error")==""?"MANAGER_FAILED":result.Get("error"));
         return result;
       }
     }
   }finally{if(created)try{File.Delete(script);}catch{}}
 }
#if SETUP && DEXGRAFT_REVIEW
 static Data SwitchProbe(string resource,string receipts){
   return EmbeddedProbe(resource,resource=="host"?"-Mode host":
     "-Mode scan -HomeDir "+Quote(Target)+" -SwitchReceiptRoot "+Quote(receipts),30000);
 }
#endif
 public static string Explain(string key){
   switch(key){
    case "SAFE_MODE":return T("安全模式已开启。完全退出客户端和托盘后，可在维护中心解除。","Safe mode is on. Fully quit the desktop app and tray, then exit safe mode in Maintenance.");
    case "DESKTOP_RUNNING":return T("请等任务完成，并从托盘完全退出官方客户端后再试。","Wait for tasks to finish. Quit the desktop app and its tray icon, then try again.");
    case "ADAPTER_RUNNING":case "MANAGER_BUSY":case "LAUNCH_BUSY":return T("等待任务结束，完全退出客户端、托盘和维护窗口后重试。切换中断时只用同批完整安装器。其他情况可用原维护中心的「修复启动」。切勿删除锁。","Finish tasks and quit the app, tray and Maintenance. For an interrupted switch use only the same full installer. Otherwise try Repair startup in the matching Maintenance. Keep all locks.");
    case "BOOT_FAILED":case "UNCONFIRMED_BOOT":case "BOOT_REVERTED":return T("更新后的首次挂载未成功，已恢复旧版本。请在完全退出后重试。","The update did not attach on first launch. The previous version was restored. Quit completely before retrying.");
    case "MOUNT_TIMEOUT":case "MOUNT_FAILED":return T("未确认组件挂载。已保留当前窗口，请打开维护中心检查。","The component did not confirm attachment. Your window was left open. Check Maintenance.");
    case "PACKAGE_COUNT":case "PACKAGE_UNTRUSTED":case "UNSUPPORTED_HOST":return T("没有找到兼容的官方客户端。请检查 Microsoft Store 应用和 Windows x64 架构。","No compatible desktop app was found. Check the Microsoft Store package and Windows x64 support.");
    case "USE_STANDARD_USER":return T("请用普通用户权限运行，勿以管理员身份启动。","Run as a standard user without administrator privileges.");
    case "LINK_DOWNGRADE_LANGUAGE":return T("旧版不支持英文快捷方式。请先在当前维护中心选择「还原原图标」，关闭维护中心后再回退。","Older versions cannot manage English shortcuts. Choose Restore icons in the current Maintenance window, close it, then retry the downgrade.");
    case "LINK_CHANGED":case "LINK_CONFLICT":return T("快捷方式重名或已修改，未覆盖。请核对原链接和备份。","Shortcut already exists or was edited. Check the original and backup.");
    case "LINK_REDIRECTED":return T("快捷方式目录含不支持的重定向，或无法确认云同步标记。请检查桌面和开始菜单的实际位置。","The shortcut folder has an unsupported redirect or an unverified cloud tag. Check your Desktop and Start menu locations.");
    case "LINK_BUSY":return T("快捷方式正在使用或锁文件异常。请等待其他操作完成，再用维护中心「修复启动」。请保留锁文件。","The shortcuts are busy or the lock is invalid. Wait for other operations to finish, then use Repair startup in Maintenance. Keep the lock file.");
    case "LINK_LOCATION_CHANGED":return T("快捷方式的保存位置已改变。请核对原桌面、开始菜单和启动文件夹的位置，并保留备份。","Shortcut locations have changed. Check the original Desktop, Start menu and Startup folders. Keep the backups.");
    case "UPDATE_RECOVERY":return T("在线更新中断，已暂停启动。完全退出客户端和托盘后，从维护中心或完整安装器选择「恢复中断的更新」。请保留所有文件和备份。","Startup paused after an interrupted update. Quit the app and tray, then choose Recover interrupted update in Maintenance or the full installer. Keep all files and backups.");
    case "UPDATE_PATH":case "UPDATE_DIGEST":case "UNSAFE_FILE":case "UPDATE_INTEGRITY":case "NO_JOURNAL":
      return T("无法核实更新记录或程序文件。请保留现有目录和备份，勿合并、重装或删除。","Could not verify the update record or files. Keep the folders and backups intact. Do not merge, reinstall or delete files.");
    case "IMPORT_INVALID":case "NO_SETTINGS":return T("旧版设置不完整或无法通过校验。请选择含有 .runtime 的旧版程序目录。","Previous settings are incomplete or invalid. Choose the old program folder containing .runtime.");
    case "EXISTING_DATA":return T("检测到已有配置，未覆盖。","Existing settings were found and left intact.");
    case "AGENT_LIVE_DOWNGRADE":return T("旧版不支持子智能体实时状态设置。安装和偏好已保留。请在设置中重新开启「子智能体实时状态」，等候保存完成，完全退出客户端后重试。","The older build cannot read the live subagent status preference. Your installation and preferences are unchanged. Turn live subagent status back on, wait for it to save, then fully quit the app and retry.");
    case "KEKE_DOWNGRADE":return T("旧版不支持当前可可偏好，原安装已保留。请在「个性化」将尺寸改为标准。回退至 v1.6.2 或更早版本还需开启可可、关闭减少动画。保存后完全退出再重试。","The older version cannot read these Keke preferences. Your installation is unchanged. In Personalization, set Keke size to Standard. For v1.6.2 or earlier, also enable Keke and turn off Reduce Keke motion. Wait for the save, then quit fully and retry.");
    case "CURRENCY_DOWNGRADE":return T("旧版不支持预算和月费的独立币种，原安装和偏好已保留。","The older version cannot read separate currencies for budgets and monthly fees. Your installation and preferences are unchanged. ")+CurrencyAdvice()+T("完全退出客户端后重试。"," Quit the app fully, then retry.");
    case "UX_DOWNGRADE":return T("旧版无法管理 v1.5 新偏好，当前安装和偏好已保留。请先导出普通偏好，再将新版外观、快捷键、预算、订阅费、提醒和侧栏上下文偏好恢复默认，等待保存完成并完全退出客户端后重试。","The older tool cannot manage v1.5 preferences. Your installation and preferences are unchanged. Export preferences, reset the new appearance, shortcuts, budgets, subscription fee, alerts and sidebar context to their defaults, wait for the save to finish and fully quit before retrying.");
    case "THINKING_DOWNGRADE":return T("旧版无法管理趣味思考设置，当前安装和偏好已保留。请导出普通偏好，在设置中搜索「趣味思考」并恢复匹配项。等待保存，完全退出客户端后重试。","The older build cannot manage Playful thinking settings. Your installation and preferences are unchanged. Export preferences. In Settings, search for Playful thinking and choose Reset matches. Wait for the save, then quit fully and retry.");
    case "INTEGRITY":case "INCOMPLETE_VERSION":case "DAMAGED_RUNTIME":return T("程序文件缺失或校验不一致。请从可信安装包修复，或选择原版 R1、v1.0.0-beta、beta.1、beta.2、beta.3、beta.5、v1.0.0、v1.1.0、v1.2.0、v1.3.0、v1.3.1、v1.4.0、v1.4.1、v1.5.0、v1.5.1、v1.5.2、v1.5.3、v1.5.4、v1.5.5、v1.6.0、v1.6.1、v1.6.2 或 v1.7.0 至 v1.7.5、v1.8.0、v1.8.1、v1.9.0、v1.10.0、v1.11.0、v1.12.0、v1.12.1 便携 ZIP。","Files are missing or failed verification. Repair with a trusted, matching installer or select the original R1, v1.0.0-beta, beta.1, beta.2, beta.3, beta.5, v1.0.0, v1.1.0, v1.2.0, v1.3.0, v1.3.1, v1.4.0, v1.4.1, v1.5.0, v1.5.1, v1.5.2, v1.5.3, v1.5.4, v1.5.5, v1.6.0, v1.6.1, v1.6.2 or v1.7.0 through v1.7.5, v1.8.0, v1.8.1, v1.9.0, v1.10.0, v1.11.0, v1.12.0, v1.12.1 portable ZIP.");
    case "INSTALL_CONFLICT":return T("安装位置有其他文件。请先检查 %LOCALAPPDATA%\\CodexPowertools。","Check the existing files and registration for %LOCALAPPDATA%\\CodexPowertools.");
    case "PREVIEW_CONFLICT":return T("仅支持原版 R1、v1.0.0-beta、beta.1、beta.2、beta.3、beta.5、v1.0.0、v1.1.0、v1.2.0、v1.3.0、v1.3.1、v1.4.0、v1.4.1、v1.5.0、v1.5.1、v1.5.2、v1.5.3、v1.5.4、v1.5.5、v1.6.0、v1.6.1、v1.6.2、v1.7.0 至 v1.7.5、v1.8.0、v1.8.1、v1.9.0、v1.10.0、v1.11.0、v1.12.0、v1.12.1 和本次构建（原生 0.15.0.29）。请保留原安装，先处理待更新。对于 0.15.0.3、0.15.0.4 或 0.15.0.5，请用原维护中心还原入口，完全退出并按原版流程卸载后再安装。","Only original R1, v1.0.0-beta, beta.1, beta.2, beta.3, beta.5, v1.0.0, v1.1.0, v1.2.0, v1.3.0, v1.3.1, v1.4.0, v1.4.1, v1.5.0, v1.5.1, v1.5.2, v1.5.3, v1.5.4, v1.5.5, v1.6.0, v1.6.1, v1.6.2, v1.7.0 through v1.7.5, v1.8.0, v1.8.1, v1.9.0, v1.10.0, v1.11.0, v1.12.0, v1.12.1 and this exact build (0.15.0.29) are supported. Keep the installation intact and resolve pending updates first. For 0.15.0.3, 0.15.0.4 or 0.15.0.5, restore shortcuts in the matching Maintenance tool, quit fully and use its own uninstaller before installing.");
    case "SWITCH_PREPARATION":return T("切换准备中断，无法核实原安装或暂存文件。保留所有目录、锁和准备记录。关闭客户端及维护中心，再用同一安装器核验。","Setup could not verify the original or staged files. Keep all folders, locks and preparation records. Quit the app and Maintenance, then verify with the same installer.");
    case "SWITCH_RECOVERY":return T("版本切换未完成。完全退出客户端、托盘和维护中心，再打开同一批完整安装器，选择「核验并继续」。若仍无法核实，请保留原目录、同级临时目录、切换记录和锁，勿合并或删除。","Switch interrupted. Fully quit the app, tray and Maintenance. Reopen the same full installer and choose Verify and resume. If blocked, keep the original and adjacent folders, records and locks intact.");
    case "INVALID_LOCK":case "INVALID_PID":case "LOCK_CHANGED":return T("运行锁格式异常或已被替换。保留锁和目录，不要强制结束进程。未中断切换时，完全退出客户端和托盘后用原维护中心检查。切换中断请重开同批完整安装器。","A lock is invalid or was replaced. Keep the files and locks. Do not force quit. For an interrupted switch reopen the same full installer. Otherwise quit the app and tray, then check Maintenance.");
    case "LINK_BACKUP_INVALID":case "LINK_INTERRUPTED":case "LINK_RECORD_MISSING":case "LINK_RECORD_INVALID":return T("快捷方式备份缺失或未完成。请使用匹配的维护中心检查原入口。","Shortcut backups are missing or incomplete. Check shortcuts in the matching maintenance tool.");
    case "MANAGER_TIMEOUT":return T("操作超时。请先在维护中心检查当前状态，避免重复执行。","The operation timed out. Check the current state in Maintenance before retrying.");
    case "UPDATE_HTTP_403":return T("GitHub 拒绝了访问。请稍后重试或检查网络代理。","GitHub denied access. Try again later or check your proxy.");
    case "UPDATE_HTTP_429":case "UPDATE_RATE_LIMIT":return T("请求过于频繁，请稍后再检查更新。","Too many requests. Check again later.");
    case "UPDATE_PROXY":return T("代理连接失败。需要认证时，请配置 HTTPS_PROXY 后重试。","Proxy connection failed. For authenticated proxies, configure HTTPS_PROXY and try again.");
    case "UPDATE_CANCELLED":return T("下载已取消，未安排安装。","Download canceled. No installation scheduled.");
    case "UPDATE_NETWORK":case "UPDATE_TLS":case "UPDATE_DNS":case "UPDATE_CONNECT":case "UPDATE_TIMEOUT":return T("无法连接更新服务。请检查网络和系统代理。","Unable to reach the update service. Check the network and system proxy.");
    case "STATE_CHANGED":case "RESTART_REQUIRED":return T("更新状态已变化，请重新检测后再试。","Update status changed. Refresh and try again.");
    case "UPDATE_NATIVE_REQUIRED":return T("此版本需要新的原生组件。请使用匹配的完整安装包，保留现有安装。","Updated native components are required. Keep your installation and use a matching full installer.");
    case "UPDATE_CHANGED":case "UPDATE_FAILED":return T("更新已变化或校验未通过。请重新检查更新。","The update changed or failed verification. Check again.");
    case "UNSAFE_DIRECTORY":case "UNKNOWN_INSTALL":return T("无法确认目录归属。请使用未重定向的原安装目录。","Cannot verify ownership. Use the original installation folder without redirects.");
    case "UNEXPECTED_FILES":return T("目录含无法确认归属的文件，已停止操作。请保留全部文件并核实来源。","Unrecognized files stopped the operation. Keep all files intact and verify their origin.");
    case "CLEANUP_RETRY":return T("部分文件仍被占用。请保留清理目录，关闭相关窗口或重启后，从 Windows「已安装的应用」重试卸载。","Some files are still in use. Keep the cleanup folder. Close related windows or restart Windows, then retry from Installed apps.");
    case "REPAIR_REQUIRED":case "UNINSTALL_PENDING":return T("卸载上次未能完成。请先通过维护中心修复启动或重新卸载。","The last uninstall did not finish. Repair startup in Maintenance or run uninstall again.");
    default:return T("操作未完成，请检查安装目录，或用维护中心诊断。","The operation did not finish. Check the installation folder or run diagnostics in Maintenance.");
   }
 }
 internal static string ErrorMessage(string code){
   string message=Explain(code);
   if(code=="SWITCH_RECOVERY")message+="\n\n"+T("保留所有文件，使用同一安装器的「核验并继续」。没有记录时，停止操作并人工核实目录。","Keep all files. Use Verify and resume in the same installer. If there is no record, stop and check the folders manually.");
   return message+"\n\n"+code;
 }
 public static void Error(Exception e){
   string code=Regex.IsMatch(e.Message,@"^[A-Z0-9_]{2,64}$")?e.Message:"LOCAL_ERROR";
   Center.Prompt(ErrorMessage(code));
 }
 internal static void Open(string file,string args){
   Process.Start(new ProcessStartInfo(file,args){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(file)});
 }
#if SETUP && !DEXGRAFT_REVIEW
 // 0.15.0's updater can replace the adapter but not the native launcher.
 // Accept only the original published local build, or a partly applied R1.
 static readonly string[] PatchNames={@"bootstrap\controller.mjs","Maintenance.exe","Launcher.exe"};
 static readonly string[] Before={
   "6d7df2ee6275bc6bea3fbe3c2050f0a88c773a64cc9e7f847504efd9e4798093",
   "c3c2459f129bbe2ae4e9c97efbe69a73dfc588726b9cc92572913c1801e889d4",
   "c3c2459f129bbe2ae4e9c97efbe69a73dfc588726b9cc92572913c1801e889d4"};
 static string Wanted(int i){return i==0?Build.ControllerHash:Build.MaintenanceHash;}
 static bool NeedsR1(){
   Guard(Target);CheckIdentity(Target,null);Plain(Path.Combine(Target,"bootstrap"));
   if(File.Exists(Path.Combine(Target,"uninstall.pending")))throw new Exception("REPAIR_REQUIRED");
   bool update=false;
   for(int i=0;i<PatchNames.Length;i++){
     var p=Path.Combine(Target,PatchNames[i]);Plain(p);var hash=Hash(p);
     if(hash==Wanted(i))continue;
     if(hash!=Before[i])throw new Exception("INSTALL_CONFLICT");
     update=true;
   }
   return update;
 }
 static void RepairR1(){
   using(var mutex=new Mutex(false,@"Local\CodexPowertools-Setup-v1")){
     Acquire(mutex);
     try{
       if(!NeedsR1())return;
       string stage=Target+"-r1-"+Guid.NewGuid().ToString("N");
       var done=new Stack<int>();bool clean=true;
       Extract(stage);
       try{
         for(int i=0;i<PatchNames.Length;i++){
           var path=Path.Combine(Target,PatchNames[i]);
           var next=Path.Combine(stage,PatchNames[i]);
           var backup=next+".old";
           if(Hash(path)==Wanted(i))continue;
           if(Hash(path)!=Before[i]||Hash(next)!=Wanted(i))throw new Exception("INSTALL_CONFLICT");
           File.Replace(next,path,backup);done.Push(i);
           if(Hash(path)!=Wanted(i)||Hash(backup)!=Before[i])throw new Exception("INTEGRITY");
         }
         if(NeedsR1())throw new Exception("INTEGRITY");
       }catch{
         clean=false;
         while(done.Count>0){
           int i=done.Pop();var path=Path.Combine(Target,PatchNames[i]);
           if(Hash(path)!=Wanted(i))throw new Exception("REPAIR_REQUIRED");
           File.Replace(Path.Combine(stage,PatchNames[i])+".old",path,null);
         }
         clean=true;throw;
       }finally{if(clean)DeleteOwnedTree(stage,Path.GetDirectoryName(Target));}
     }finally{mutex.ReleaseMutex();}
   }
 }
#endif
 [STAThread] public static int Main(string[] argv){
   AppContext.SetSwitch("Switch.System.IO.UseLegacyPathHandling",false);
   AppContext.SetSwitch("Switch.System.IO.BlockLongPaths",false);
   var arg=argv.Length>0?argv[0]:"";
#if !SETUP
   if(arg=="--activate-host")return Activation.Dispatch(argv);
#endif
#if DEXGRAFT_REVIEW
   // The stable release retains the 0.15.0 protocol. Its new EXEs
   // and controller must never be treated as the historical R1 repair.
   if(arg=="--repair-r1")return 95;
#endif
     bool preview=Regex.IsMatch(arg,@"\A--preview(?:-upgrade|-current|-recover)?(?:-en)?\z");
     bool test=arg=="--self-test"||preview||arg=="--test-clean";
   try{
     Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
     if(test){
       if(argv.Length!=2)return 81;
       var path=Path.GetFullPath(argv[1]);
       if(!path.StartsWith(Path.GetFullPath(Environment.CurrentDirectory).TrimEnd('\\')+"\\",StringComparison.OrdinalIgnoreCase))return 82;
       if(preview) {
         English=arg.EndsWith("-en");
         if(File.Exists(path))return 83;
         using(var view=new Center(
#if SETUP
            true
#else
            false
#endif
         ,true,false,arg.Contains("-recover")?"recover":arg.Contains("-upgrade")?"upgrade":arg.Contains("-current")?"current":"")){
           view.ShowInTaskbar=false;view.Opacity=0;view.Show();view.PerformLayout();Application.DoEvents();
           using(var img=new Bitmap(view.Width,view.Height)){
             view.DrawToBitmap(img,new Rectangle(0,0,view.Width,view.Height));img.Save(path,System.Drawing.Imaging.ImageFormat.Png);
           }
         }
         return 0;
       }
#if SETUP
       if(Directory.Exists(path)||File.Exists(path))return 84;
       Extract(path);
       var d=Call(path,"status");if(d.Get("adapterInstalled")==""||d.Get("status")!="idle")return 85;
       if(arg=="--test-clean")DryRun(path);
       return 0;
#else
       var data=Call(Here,"status");
       if(File.Exists(path))return 87;
       File.WriteAllText(path,new JavaScriptSerializer().Serialize(data));
       return 0;
#endif
     }
#if SETUP
     English=ReadEnglish(Target);
#else
     if(arg!="--online-maintenance")English=ReadEnglish(arg=="--finish"?Target:Here);
#endif
     if(new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator))throw new Exception("USE_STANDARD_USER");
     if(!Environment.Is64BitOperatingSystem)throw new Exception("UNSUPPORTED_HOST");
#if SETUP
#if DEXGRAFT_REVIEW
     string mode=ExistingSetup();
     if(mode!=""){Application.Run(new Center(true,false,false,mode));return 0;}
#else
     if(arg=="--repair-r1"){RepairR1();return 0;}
     if(File.Exists(Path.Combine(Target,"powertools.json"))){
       if(NeedsR1()){
         if(Center.Prompt(T("检测到旧的 0.15.0 启动器。安装 R1 修复后台提前退出的问题？不会关闭当前客户端或修改用户设置。","An older 0.15.0 launcher was detected. Apply the R1 startup fix? Existing tasks and preferences are kept."),MessageBoxButtons.YesNo)==DialogResult.Yes){
           RepairR1();
           Center.Prompt(T("启动器已修复。请在任务完成后从托盘完全退出，再从原增强入口启动。","Launcher repaired. When tasks finish, quit completely including the tray icon. Then start from your existing shortcut."));
         }
         return 0;
       }
       var maint=Path.Combine(Target,"Maintenance.exe");
       if(!File.Exists(Path.Combine(Target,"installed.flag"))||!File.Exists(maint)||Hash(maint)!=Build.MaintenanceHash)throw new Exception("INSTALL_CONFLICT");
       if(Center.Prompt(T("已经安装。要打开维护中心检查更新或修复启动入口吗？","Already installed. Open Maintenance to check updates or repair shortcuts?"),MessageBoxButtons.YesNo)==DialogResult.Yes)
         Open(Path.Combine(Target,"Maintenance.exe"),"");
       return 0;
     }
#endif
     Application.Run(new Center(true,false));
#else
     if(arg=="--finish"&&(argv.Length==4||argv.Length==5)){
       if(argv.Length==5){
         if(argv[4]!="en"&&argv[4]!="zh-CN")return 2;
         English=argv[4]=="en";
       }
       if(argv[2]!="purge"&&argv[2]!="keep")return 2;
       Finish(argv[1],argv[2]=="purge",argv[3]);return 0;
     }
#if DEXGRAFT_REVIEW
     if(Same(Here,Target)&&HasSwitchEvidence())throw new Exception("SWITCH_RECOVERY");
#endif
     if(arg=="--online-maintenance")return RunOnlineCenter(argv);
     if(OnlinePending(Here)){
       OpenOnlineCenter();
       return 0;
     }
     if(Path.GetFileName(Me).Equals("Maintenance.exe",StringComparison.OrdinalIgnoreCase)||arg=="--maintenance"||arg=="--uninstall"){
       Application.Run(new Center(false,false,arg=="--uninstall"));return 0;
     }
     if(arg!=""&&arg!="--plain")return 2;
     var r=Call(Here,arg=="--plain"?"normal":"start");
     while(r.Yes("ordinaryRunning")){
       string reason=r.Yes("updateRestart")
         ?T("Codex 更新后未保留调试端口，DexGraft 无法自动重连。","Codex restarted without its debugging port after updating. DexGraft cannot reconnect automatically.")
         :T("Codex 正在运行，DexGraft 尚未连接。","Codex is running without a DexGraft connection.");
       string steps=T("任务完成后，从系统托盘完全退出 Codex，再点「重试」启动增强版。",
         "Finish your tasks, quit Codex from the system tray, then choose Retry to start with enhancements.");
       if(Center.Prompt(reason+"\n\n"+steps,MessageBoxButtons.RetryCancel)!=DialogResult.Retry)return 0;
       r=Call(Here,"retry");
     }
     if(r.Yes("ordinary")&&!r.Yes("already")&&File.Exists(Path.Combine(Here,".runtime","SAFE")))return 0;
#endif
     return 0;
   }catch(Exception e){
     if(arg=="--repair-r1")return e.Message=="MANAGER_BUSY"?94:e.Message=="INSTALL_CONFLICT"?93:e.Message=="USE_STANDARD_USER"?92:91;
     if(test){File.WriteAllText(Path.Combine(Environment.CurrentDirectory,"native-test-error.log"),e.ToString());return 90;}
     Error(e);return 2;
   }
 }
}
}

#if !SETUP
namespace Powertools {
 using System;
 using System.Globalization;
 using System.Net;
 using System.Net.Sockets;
 using System.Runtime.InteropServices;
 using System.Security.Principal;

 [ComImport, Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D"),
  InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
 interface IApplicationActivationManager {
   [PreserveSig] int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string id,
      [MarshalAs(UnmanagedType.LPWStr)] string arguments,uint options,out uint processId);
 }
 static class Activation {
   const string AppId="OpenAI.Codex_2p2nqsd0c76g0!App";
   internal static int Dispatch(string[] args) {
     try {
       if(args.Length!=1||!Console.IsInputRedirected||!Console.IsOutputRedirected)return 2;
       string mode=Console.ReadLine();
       if(mode!="com"&&mode!="normal"&&mode!="plain"&&mode!="activate")return 2;
       if(mode!="com"&&new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(
           WindowsBuiltInRole.Administrator))return 2;
       int port=0;
       string flags="";
       if(mode=="activate") {
         var socket=new TcpListener(IPAddress.Loopback,0);
         try {socket.Start();port=((IPEndPoint)socket.LocalEndpoint).Port;}
         finally {socket.Stop();}
         if(port<1024||port>65535)return 2;
         flags="--remote-debugging-address=127.0.0.1 --remote-debugging-port="+port.ToString(CultureInfo.InvariantCulture);
       }
       uint pid=Run(flags,mode=="com");
       if(mode!="com"&&(pid==0||pid>Int32.MaxValue))return 2;
       Console.WriteLine(String.Format(CultureInfo.InvariantCulture,"activated:{0}:{1}",pid,port));
       return 0;
     } catch {return 2;}
   }
   static uint Run(string flags,bool probe) {
     var cls=Type.GetTypeFromCLSID(new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C"),true);
     var manager=(IApplicationActivationManager)Activator.CreateInstance(cls);
     try {
       if(probe)return 0;
       uint pid;
       Marshal.ThrowExceptionForHR(manager.ActivateApplication(AppId,flags,0,out pid));
       return pid;
     } finally {Marshal.FinalReleaseComObject(manager);}
   }
 }
}
#endif
