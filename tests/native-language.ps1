# Isolated WinForms layout checks. The test harness has no controller, install
# or client implementation. No windows are shown or user directories opened.
$ErrorActionPreference='Stop'
$source=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\native'))
$work=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\'))
if ([IO.Path]::GetFileName($work.TrimEnd('\')) -ne 'work') {throw 'Run from an isolated work/<source>/tests directory'}
for ($d=[IO.DirectoryInfo]::new($work);$null -ne $d;$d=$d.Parent) {
    if ($d.Attributes -band [IO.FileAttributes]::ReparsePoint) {throw 'Unexpected link'}
}
$lab=Join-Path $work ('LanguageLab-'+[guid]::NewGuid().ToString('N').Substring(0,12))
[void](New-Item -ItemType Directory -Path $lab)
$center=[IO.File]::ReadAllText((Join-Path $source 'Center.cs'))
$center=$center.Replace('class Center:Form','partial class Center:Form')
# The form reads its display scale in production. Here the harness supplies
# each scale explicitly and excludes the entire shortcut detector.
$center=$center -replace '(?s)   using\(var g=Graphics\.FromHwnd.+?\n   \}', '   TopLevel=false;zoom=TestScale;'
$center=$center -replace '(?s) void Detect\(\)\{.+?\n \}\r?\n void StartInstall',' void Detect(){throw new Exception("NO_PROBE");} void StartInstall'
if ($center -match 'Process\.Start|ProcessStartInfo|GetTempPath|Graphics.FromHwnd') {throw 'Live boundary detected'}
[IO.File]::WriteAllText((Join-Path $lab 'Center.cs'),$center,[Text.UTF8Encoding]::new($true))
$test=@'
using System;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Windows.Forms;
using System.Text.RegularExpressions;
using Data=System.Collections.Generic.Dictionary<string,object>;
namespace Powertools {
static partial class App {
 public static string Me=System.Reflection.Assembly.GetExecutingAssembly().Location;
 public static string Here=Path.GetDirectoryName(Me),Target=Here;
 public static string Revision {get{return T("v1.0.0-beta.3   ·   公开测试","v1.0.0-beta.3   ·   Public beta");}}
 public static string Get(this Data d,string k){object v;return d.TryGetValue(k,out v)?v.ToString():"";}
 public static bool Yes(this Data d,string k){return Get(d,k)=="True";}
 static Exception Deny(){return new Exception("LIVE_BOUNDARY");}
 static void Plain(string s){throw Deny();}static void Guard(string s){throw Deny();}
 public static bool Same(string a,string b){throw Deny();}
 public static void Error(Exception e){throw Deny();}
 public static string Explain(string code){throw Deny();}
 public static void Open(string path,string arg){throw Deny();}
 public static Data Call(string path,string mode,params string[] args){throw Deny();}
 public static string Install(bool a,bool b,string c){throw Deny();}
 public static string ExistingSetup(){throw Deny();}
 public static string RecoverSwitch(){throw Deny();}
 public static void SwitchInstall(string s){throw Deny();}
 public static void Remove(bool b){throw Deny();}
}
partial class Center {
 static float TestScale;
 static int checks;
 static void Require(bool condition,string reason){
   checks++;if(!condition)throw new Exception("Scale "+TestScale+" "+reason);
 }
 void ValidateView(){
   var labels=Controls.OfType<Label>().Select(c=>c.Text).ToArray();
   Require(labels.Any(s=>s.Contains("v1.0.0-beta.3")&&s.Contains(App.T("公开测试","Public beta"))),"public beta revision");
   Require(labels.Any(s=>s.Contains(App.T("无 Windows 签名","No Windows signature"))&&s.Contains("GitHub")&&s.Contains(App.T("发布签名","signed updates"))),"update scope");
   if(import!=null){
     Require(setupOptions.All(c=>c.Visible==expanded)&&setupIntro.All(c=>c.Visible!=expanded),"show only the selected setup view");
     Require(install.Visible&&customize.Visible&&install.Enabled&&customize.Enabled,"install always available");
   }
   // Showing a Form creates a native HWND that can be clipped by the
   // desktop even when TopLevel is false. The parent panel is our virtual
   // display. Compare every actual control against its full design surface.
   var canvas=Parent.ClientSize;
   if(canvas!=new Size(D(704),D(562)))throw new Exception("Invalid virtual display: "+canvas);
   foreach(Control c in Controls){
     Require(c.Left>=0&&c.Top>=0&&c.Right<=canvas.Width&&c.Bottom<=canvas.Height,"bounds: "+c.Text+" "+c.Bounds+" in "+canvas);
     if(c is Button||c is CheckBox||c is TextBox){
       Require(!String.IsNullOrWhiteSpace(c.AccessibilityObject.Name),"accessibility: "+c.Text);
       Require(c.TabStop,"keyboard: "+c.Text);
     }
     if(c is TextBox||c.Text=="")continue;
     if(App.English&&c!=language)Require(!Regex.IsMatch(c.Text,@"[\u3400-\u9fff]"),"untranslated: "+c.Text);
     int width=c.Width-(c is CheckBox?D(24):c is Button?D(10):0);
     var flags=TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix|TextFormatFlags.NoPadding;
     Size used=TextRenderer.MeasureText(c.Text,c.Font,new Size(width,10000),flags);
     Require(used.Width<=width&&used.Height<=c.Height,"clipped: "+c.Text+" "+used+" in "+c.Size);
   }
 }
 void TestSwitch(){
   if(import!=null){
     Require(!expanded&&!scanned&&!reuse.Checked&&!login.Checked&&!start.Checked&&!import.Checked,"one-click install");
     Require(install.Enabled&&install.Text=="立即安装"&&customize.Text=="自定义安装","install actions");
     Require(setupOptions.OfType<CheckBox>().Count()==4&&setupOptions.Contains(old),"all optional choices grouped");
     Require(Controls.OfType<Label>().Any(c=>c.Text.Contains("7 天")&&c.Text.Contains("联网")),"defaults disclosed");
     ValidateView();
     ShowOptions(true);
     Require(expanded&&!scanned&&customize.Text=="收起选项","customize without probing");
     import.Checked=true;
     ShowOptions(false);
     StartInstall();
     Require(expanded&&!scanned&&progress.Text.Contains("选择旧版"),"missing source reopens options");
   }
   if(reuse!=null){reuse.Checked=true;login.Checked=true;}
   if(import!=null){import.Checked=true;start.Checked=true;old.Text="X:\\Lab folder\\"+new string('a',150);}
   var msg=new Message();
   busy=true;
   Require(ProcessCmdKey(ref msg,Keys.Control|Keys.L)&&!App.English,"busy language changed");
   busy=false;
   ValidateView();
   foreach(bool en in new[]{true,false}){
     Require(ProcessCmdKey(ref msg,Keys.Control|Keys.L)&&App.English==en,"Ctrl+L");
     Require(!language.IsDisposed&&language.AccessibleName.Contains("Ctrl+L"),"language button");
     Require(reuse==null||(reuse.Checked&&login.Checked),"shortcut choices");
     Require(import==null||(import.Checked&&start.Checked&&old.Text.EndsWith(new string('a',150))),"import choices");
     ValidateView();
     if(import!=null){
       Require(expanded&&customize.Text==App.T("收起选项","Hide options"),"expanded after language change");
       ShowOptions(false);
       Require(!expanded&&customize.Text==App.T("自定义安装","Customize")&&install.Text==App.T("立即安装","Install now"),"collapse");
       Require(optionSummary.Text.Contains(App.T("沿用桌面图标","Reuse icons"))&&optionSummary.Text.Contains(App.T("导入普通偏好","Import preferences")),"chosen options shown");
       ValidateView();
       ShowOptions(true);
       Require(reuse.Checked&&login.Checked&&start.Checked&&import.Checked&&!scanned,"custom choices preserved");
     }
     if(transition=="beta1")Require(headline.Text.Contains("v1.0.0-beta.1"),"upgrade source");
     if(transition=="beta2")Require(headline.Text.Contains("v1.0.0-beta.2"),"upgrade source");
     if(!setup){
       ShowState(new Data{{"active","0.15.0"},{"distribution","portable"},{"current","1.0.0-beta.3"},{"pending","1.0.0-beta.4"},{"adapter","0.15.0"},{"node","24.19.0"},{"managed",64},{"missing",64},{"safe",true},{"reuse",true},{"login",true},{"changed",1}});
       Require(stats[4].Text=="1.0.0-beta.3"&&stats[5].Text=="1.0.0-beta.4"&&info.Text.Contains("0.15.0"),"product versions distinct from adapter");
       ValidateView();
       ShowState(new Data{{"lockError","INVALID_LOCK"},{"reuse",true},{"login",true}});
       ValidateView();
       ShowState(new Data{{"stale",true},{"reuse",true},{"login",true}});
       ValidateView();
       ShowState(new Data{{"running",true},{"updateRestart",true},{"capable",true},{"hostVersion","26.1209.5187.0"},{"reuse",true},{"login",true}});
       Require(fix.Text==App.T("恢复增强","Reconnect")&&progress.Text.Contains(fix.Text),"update recovery");
       ValidateView();
       ShowState(new Data{{"connected",true},{"reuse",true},{"login",true}});
       Require(fix.Text==App.T("修复启动","Repair startup"),"restore repair");
     }
   }
 }
 [STAThread] public static int Main(){
   try{
     Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
     foreach(float scale in new[]{.8f,1f,1.25f,1.75f,2f}){
       TestScale=scale;
       foreach(string mode in new[]{"setup","maintenance","current","upgrade","beta","beta1","beta2","recover"}){
         bool setup=mode!="maintenance";
         using(var host=new Panel())
         using(var view=new Center(setup,true,false,mode=="setup"||mode=="maintenance"?"":mode)){
           // Parent hermetically so Visible reflects child state without a top-level window.
           view.TopLevel=false;
           view.FormBorderStyle=FormBorderStyle.None;
           host.Controls.Add(view);
           // WinForms clamps a top-level form to the runner's physical
           // monitor. Reapply the full synthetic canvas only after parenting.
           var canvas=new Size(view.D(704),view.D(562));
           host.ClientSize=canvas;
           view.ClientSize=canvas;
           if(view.ClientSize!=canvas)throw new Exception("Unexpected fixture size: "+view.ClientSize);
           view.Visible=true;
           view.PerformLayout();view.TestSwitch();
         }
       }
     }
     Console.WriteLine("PASS native bilingual layout, one-click setup, Ctrl+L, accessibility names, draft preservation: 8 views x 5 scales, "+checks+" assertions.");
     return 0;
   }catch(Exception e){Console.Error.WriteLine(e);return 1;}
 }
}
}
'@
[IO.File]::WriteAllText((Join-Path $lab 'Test.cs'),$test,[Text.UTF8Encoding]::new($true))
$exe=Join-Path $lab 'LanguageLab.exe'
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /define:SETUP /define:DEXGRAFT_REVIEW /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:Accessibility.dll "/out:$exe" (Join-Path $source 'Language.cs') (Join-Path $lab 'Center.cs') (Join-Path $lab 'Test.cs')
if ($LASTEXITCODE) {throw 'Compilation failed'}
& $exe
if ($LASTEXITCODE) {throw "Native language lab failed in $lab"}
