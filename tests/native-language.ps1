# Isolated WinForms layout checks. The test harness has no controller, install
# or client implementation. No windows are shown or user directories opened.
param([switch]$Capture)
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
$center=$center.Replace('SystemInformation.HighContrast','App.TestContrast')
[xml]$manifest=[IO.File]::ReadAllText((Join-Path $source 'desktop.manifest'))
$ns=[Xml.XmlNamespaceManager]::new($manifest.NameTable)
$ns.AddNamespace('v3','urn:schemas-microsoft-com:asm.v3')
$ns.AddNamespace('legacy','http://schemas.microsoft.com/SMI/2005/WindowsSettings')
$ns.AddNamespace('modern','http://schemas.microsoft.com/SMI/2016/WindowsSettings')
if ($manifest.SelectSingleNode('//v3:windowsSettings/legacy:dpiAware',$ns).InnerText -ne 'true' -or
    $manifest.SelectSingleNode('//v3:windowsSettings/modern:dpiAwareness',$ns).InnerText -cne 'PerMonitorV2,PerMonitor,System') {
    throw 'Per-monitor DPI manifest or legacy system fallback missing'
}
# The form reads its display scale in production. Here the harness supplies
# each scale explicitly and excludes the entire shortcut detector.
$center=$center.Replace('AutoScaleMode=AutoScaleMode.None;', 'AutoScaleMode=AutoScaleMode.None; TopLevel=false;zoom=TestScale;')
$center=$center.Replace('[DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);','')
$center=$center.Replace('using(var g=CreateGraphics())return g.DpiX;', 'return 120;')
$center=$center.Replace('Screen.FromHandle(Handle).WorkingArea','TestArea')
$center=$center.Replace('Screen.FromRectangle(suggested).WorkingArea','TestArea')
$center=$center.Replace('m.Msg==WM_DPICHANGED&&TopLevel','m.Msg==WM_DPICHANGED&&SimulateMove')
$center=$center.Replace('if(TopLevel)FitWindow','if(SimulateMove)FitWindow')
$center=$center -replace '(?s) void Detect\(\)\{.+?\n \}\r?\n void StartInstall',' void Detect(){throw new Exception("NO_PROBE");} void StartInstall'
# Capture the requested scope instead of running the uninstall worker.
$center=$center -replace '(?s) void SubmitRemoval\(bool purge\)\{.+?\n \}\r?\n void Uninstall',' void SubmitRemoval(bool purge){removalRequest=purge;} void Uninstall'
if ($center.Contains('App.Remove(')) {throw 'Unexpected uninstall worker'}
if ($center -match 'Process\.Start|ProcessStartInfo|GetTempPath|Graphics.FromHwnd|CreateGraphics|DllImport|Screen\.From') {throw 'Live boundary detected'}
[IO.File]::WriteAllText((Join-Path $lab 'Center.cs'),$center,[Text.UTF8Encoding]::new($true))
# Exercise only pure argument and message formatting from the real launcher.
$program=[IO.File]::ReadAllText((Join-Path $source 'Program.cs'))
if (!$program.Contains('internal const string Version="0.15.0";')) {throw 'The install marker and registry identity must remain compatible with signed full updates'}
$revision=[regex]::Match($program,'(?m)^ internal static string Revision \{ get \{return T\("[^"]+","[^"]+"\);\} \}')
if (!$revision.Success) {throw 'Missing native release label'}
$product=(Get-Content -LiteralPath (Join-Path $source '..\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($product -cnotmatch '^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)(?:\.\d+)?)?$') {throw 'Invalid product version'}
$build=[regex]::Match($program,'(?m)^\[assembly: AssemblyInformationalVersion\("'+[regex]::Escape($product)+'\+base\.(\d+\.\d+\.\d+)"\)\]')
if (!$build.Success) {throw 'Missing product and adapter preview metadata'}
$switch=[IO.File]::ReadAllText((Join-Path $source 'Switch.cs'))
$pins=[regex]::Matches($switch,'(?m)^ (?:internal )?const string \w+(?:Files|Archive|Exe)="[a-f0-9]{64}";') | ForEach-Object {$_.Value}
$names=[regex]::Match($switch,'(?s) sealed class Predecessor \{.*?(?= internal static string ExistingSetup\()')
if (!$names.Success -or $names.Value -match 'File\.|Process\.|Registry|Environment\.|DllImport') {throw 'Invalid display metadata'}
$formatters=foreach ($name in 'Quote','Explain','ErrorMessage') {
    $method=[regex]::Match($program,"(?ms)^ (?:public|internal) static string $name\(string \w+\)\{.*?^ \}")
    if (!$method.Success -or $method.Value -match 'MessageBox\.|Process\.') {throw "Invalid formatter $name"}
    $method.Value
}
$test=@'
using System;
using System.IO;
using System.Linq;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Text.RegularExpressions;
using Data=System.Collections.Generic.Dictionary<string,object>;
__BUILD__
namespace Powertools {
static partial class App {
 public static string Me=System.Reflection.Assembly.GetExecutingAssembly().Location;
 public static string Here=Path.GetDirectoryName(Me),Target=Here;
 __REVISION__
 public static string Get(this Data d,string k){object v;return d.TryGetValue(k,out v)?v.ToString():"";}
 public static bool Yes(this Data d,string k){return Get(d,k)=="True";}
 static Exception Deny(){return new Exception("LIVE_BOUNDARY");}
 static void Plain(string s){throw Deny();}static void Guard(string s){throw Deny();}
 public static bool Same(string a,string b){throw Deny();}
 public static void Error(Exception e){throw Deny();}
 __FORMATTERS__
 public static bool PermitLaunch,Current=true;
 public static int Launches;
 public static void Open(string path,string arg){
   if(!PermitLaunch||path!=Path.Combine(Target,"Launcher.exe")||arg!="")throw Deny();
   Launches++;
 }
 public static Data Call(string path,string mode,params string[] args){throw Deny();}
 public static Data Download(string home,string version,Action<int,int> update,System.Threading.CancellationToken token){throw Deny();}
 public static Icon LoadMark(int size){
#if GALLERY
   // Match the launcher HICON path. Framework ToBitmap assumes a BMP for file-backed ICO frames.
   using(var frame=new Icon(Path.Combine(Here,"icons","DexGraft.ico"),size,size))
     return (Icon)Icon.FromHandle(frame.Handle).Clone();
#else
   return Icon.ExtractAssociatedIcon(Me);
#endif
 }
 public static string PickedFolder;
 public static string PickFolder(IntPtr owner,string title){
   if(owner==IntPtr.Zero||!title.Contains(".runtime"))throw Deny();
   return PickedFolder;
 }
 public static bool TestContrast;
 __VERSIONS__
 public static Data Install(bool a,bool b,string c){throw Deny();}
 public static bool TestDark;
 public static bool DarkTheme(){return TestDark;}
 public static void ThemeTitle(IntPtr hwnd,bool dark){if(hwnd==IntPtr.Zero||dark!=TestDark)throw Deny();}
 public static bool OnlinePending(string path){throw Deny();}
 public static bool TestThinking,TestAgents,TestUx;
 public static bool HasUxOptions(string home){if(home!=Here)throw Deny();return TestUx;}
 public static bool HasLiveAgentOption(string home){if(home!=Here)throw Deny();return TestAgents;}
 public static bool HasThinkingOptions(string home){if(home!=Here)throw Deny();return TestThinking;}
 public static Data RecoverOnline(){throw Deny();}
 public static string ExistingSetup(){if(!PermitLaunch)throw Deny();return Current?"current":"recover";}
 public static string RecoverSwitch(){throw Deny();}
 public static void SwitchInstall(string s){throw Deny();}
 public static void Remove(bool b){throw Deny();}
}
partial class Center {
 static float TestScale;
 static int checks;
 bool? removalRequest;
 static void Require(bool condition,string reason){
   checks++;if(!condition)throw new Exception("Scale "+TestScale+" "+reason);
 }
 static void TestFormatters(){
   Require(App.Quote(@"C:\")=="\"C:\\\\\"","preserve drive root");
   Require(App.Quote(@"C:\test folder\\")=="\"C:\\test folder\\\\\\\\\"","double trailing backslashes");
   Require(App.Quote(@"C:\test folder\entry")=="\"C:\\test folder\\entry\""&&App.Quote("")=="\"\"","quote paths");
   foreach(string invalid in new[]{"\"","\n","\r"}){
     try{App.Quote(invalid);throw new Exception("accepted invalid argument");}
     catch(Exception e){Require(e.Message=="INVALID_PARAMETER","invalid argument");}
   }
   foreach(bool en in new[]{true,false}){
     App.English=en;
     var removal=UninstallPrompt();
     Require(removal.Contains("Codex")&&removal.Contains(App.T("删除缓存和隐私选择","delete caches and privacy choices"))&&
       removal.Contains(App.T("默认隐私设置","privacy defaults"))&&removal.Contains(App.T("手动导出","manual exports")),"uninstall consequences");
     Require(App.Explain("PREVIEW_CONFLICT").Contains("beta.3")&&App.Explain("PREVIEW_CONFLICT").Contains("0.15.0.29")&&App.Explain("PREVIEW_CONFLICT").Contains("beta.5"),"supported native versions");
     Require(Regex.IsMatch(App.Explain("PREVIEW_CONFLICT"),@"v1\.0\.0(?!-)")&&Regex.IsMatch(App.Explain("INTEGRITY"),@"v1\.0\.0(?!-)"),"supported stable predecessor");
     Require(App.Explain("PREVIEW_CONFLICT").Contains("v1.1.0")&&App.Explain("INTEGRITY").Contains("v1.1.0"),"supported v1.1.0 predecessor");
     Require(App.Explain("PREVIEW_CONFLICT").Contains("v1.2.0")&&App.Explain("INTEGRITY").Contains("v1.2.0"),"supported v1.2.0 predecessor");
     Require(App.Explain("PREVIEW_CONFLICT").Contains("v1.3.0")&&App.Explain("INTEGRITY").Contains("v1.3.0"),"supported v1.3.0 predecessor");
     Require(App.Explain("PREVIEW_CONFLICT").Contains("v1.3.1")&&App.Explain("INTEGRITY").Contains("v1.3.1"),"supported v1.3.1 predecessor");
     Require(App.Explain("PREVIEW_CONFLICT").Contains("v1.4.0")&&App.Explain("INTEGRITY").Contains("v1.4.0"),"supported v1.4.0 predecessor");
     Require(App.Explain("PREVIEW_CONFLICT").Contains("v1.4.1")&&App.Explain("INTEGRITY").Contains("v1.4.1"),"supported v1.4.1 predecessor");
     Require(App.Explain("PREVIEW_CONFLICT").Contains("v1.5.0")&&App.Explain("INTEGRITY").Contains("v1.5.0"),"supported v1.5.0 predecessor");
     foreach(string v in new[]{"v1.6.2","v1.7.0","v1.7.5","v1.8.0","v1.8.1","v1.9.0","v1.10.0","v1.11.0","v1.12.0","v1.12.1"})Require(App.Explain("PREVIEW_CONFLICT").Contains(v)&&App.Explain("INTEGRITY").Contains(v),"supported previous version "+v);
     Require(App.Explain("INTEGRITY").Contains("beta.3")&&App.Explain("INTEGRITY").Contains("beta.5"),"supported downgrade archive");
     var notes=ReleasePreview("## 版本\n[安装](https://example.org/"+new string('a',500)+")\n- **已修复**\n## English\n- **Fixed** [details](https://example.org/)");
     Require(notes.Contains(App.T("已修复","Fixed"))&&!notes.Contains("https")&&!notes.Contains("**")&&!notes.Contains(App.T("Fixed","已修复")),"localized short release preview");
     Require(ReleasePreview(new string('a',600)).Length==441,"bounded release preview");
     Require(App.Explain("UPDATE_HTTP_403")!=App.Explain("UPDATE_HTTP_429")&&App.Explain("UPDATE_NETWORK")!=App.Explain("UNKNOWN"),"update errors");
     Require(App.Explain("UPDATE_PROXY").Contains("HTTPS_PROXY")&&App.Explain("UPDATE_CANCELLED").Contains(App.T("未安排安装","No installation scheduled")),"actionable cancellation and proxy errors");
     string warning=App.T("趣味思考","Playful thinking");
     App.TestThinking=false;
     Require(!RollbackPrompt("1.0.0").Contains(warning),"no extra prompt without optional slot");
     App.TestThinking=true;
     string personal=App.T("个性化","Personalization");
     string matches=App.T("恢复匹配","Reset matches");
     Require(App.Explain("KEKE_DOWNGRADE").Contains(personal),"Keke migration points to Personalization");
     Require(App.Explain("THINKING_DOWNGRADE").Contains(matches)&&RollbackPrompt("1.0.0").Contains(matches),"only restore matching thinking preferences");
     foreach(string previous in new[]{"1.0.0","1.0.0-beta.5","1.0.0-beta.3"})
       Require(RollbackPrompt(previous).Contains(warning),"previous build cannot manage thinking preferences");
     Require(!RollbackPrompt("1.1.0").Contains(warning),"no extra prompt for compatible rollback");
     string agentWarning=App.T("子智能体实时状态","live subagent status");
     Require(!RollbackPrompt("1.1.0").Contains(agentWarning),"no extra prompt without a live status option");
     App.TestAgents=true;
     foreach(string previous in new[]{"1.0.0","1.0.0-beta.5","1.1.0"})
       Require(RollbackPrompt(previous).Contains(agentWarning),"older build rejects the live status option");
     Require(RollbackPrompt("1.0.0").Contains(warning)&&!RollbackPrompt("1.2.0").Contains(agentWarning),"combined and compatible rollback prompts");
     Require(!RollbackPrompt("1.2.0").Contains(warning),"v1.2.0 supports thinking and live subagent options");
     Require(!RollbackPrompt("1.4.1").Contains("v1.5"),"default preferences need no extra warning");
     // Synthetic writer output in this run's dedicated LanguageLab only.
     string folder=Directory.CreateDirectory(Path.Combine(App.Here,".runtime")).FullName;
     string ux=Path.Combine(folder,"ux-options.json");
     File.WriteAllText(ux,"{\"hotkeys\":true}");
     App.TestUx=true;
     foreach(string phrase in new[]{App.T("导出普通偏好","Export preferences"),App.T("订阅费","subscription fee"),App.T("侧栏上下文","sidebar context")}){
       Require(RollbackPrompt("1.4.1").Contains(phrase)&&App.Explain("UX_DOWNGRADE").Contains(phrase),"UX downgrade instructions");
     }
     foreach(string previous in new[]{"1.0.0-beta.5","1.0.0","1.2.0","1.3.1","1.4.0","1.4.1"})
       Require(RollbackPrompt(previous).Contains("v1.5"),"older build cannot manage new preferences");
     Require(!RollbackPrompt("1.4.2").Contains("v1.5")&&!RollbackPrompt("1.5.0").Contains("v1.5"),"compatible build");
     string keke=App.T("可可","Keke");
     Require(!RollbackPrompt("1.6.1").Contains(keke),"other preferences do not trigger the Keke warning");
     string money=App.T("独立币种","separate currencies");
     File.WriteAllText(ux,"{\"budgetAmount\":\"12.50\",\"subFee\":\"15\"}");
     Require(!RollbackPrompt("1.8.1").Contains(money),"legacy amounts can use the report currency");
     foreach(string key in new[]{"budgetCurrency","subFeeCurrency"})foreach(bool previous in new[]{false,true}){
       string saved="{\""+key+"\":\"USD\",\"budgetAmount\":\"12984.72\"}";
       if(previous)saved="{\"previous\":"+saved+"}";
       File.WriteAllText(ux,saved);
       foreach(string old in new[]{"0.15.0","1.0.0-beta.5","1.4.1","1.5.0","1.7.5","1.8.0","1.8.1-rc.1","1.8.1"}){
         string text=RollbackPrompt(old);
         foreach(string phrase in new[]{money,"JSON",App.T("报表币种","report currency"),App.T("恢复本组默认","reset the group"),App.T("等待保存","Wait for the save")})
           Require(text.Contains(phrase)&&App.Explain("CURRENCY_DOWNGRADE").Contains(phrase),"currency rollback advice "+old);
         Require(!text.Contains("12984.72")&&!text.Contains("USD")&&!text.Contains(key),"currency warning omits saved values");
         Require(!text.Contains(keke),"separate currencies alone do not trigger the Keke warning");
       }
       foreach(string supported in new[]{"1.8.2","1.8.10","1.9.0-beta.1","1.9.0","1.10.0","2.0.0"})
         Require(!RollbackPrompt(supported).Contains(money),"newer versions support currency fields");
       Require(File.ReadAllText(ux)==saved,"rollback prompt is read-only");
     }
     foreach(string choice in new[]{"\"keke\":false","\"kekeReduced\":true","\"kekeSize\":\"large\"","\"previous\":{\"kekeSize\":\"small\"}"}){
       File.WriteAllText(ux,"{"+choice+"}");
       foreach(string previous in new[]{"0.15.0","1.0.0-beta.5","1.4.1","1.5.5","1.6.1","1.6.2"}){
         string text=RollbackPrompt(previous);
         Require(text.Contains(personal),"Keke rollback settings category");
         Require(text.Contains(keke)&&text.Contains(App.T("统计可能暂停","pause statistics"))&&text.Contains(App.T("关闭可可减少动画","turn off Reduce Keke motion")),"older adapter rejects Keke preferences");
         Require(text.Contains("v1.5")== (previous=="0.15.0"||previous=="1.0.0-beta.5"||previous=="1.4.1"),"preserve existing UX advice");
       }
       Require(RollbackPrompt("1.7.0").Contains(personal)==choice.Contains("kekeSize"),"Keke size settings category");
       Require(RollbackPrompt("1.7.0").Contains(keke)==choice.Contains("kekeSize"),"1.7.0 only needs the size warning");
       Require(!RollbackPrompt("1.7.0").Contains(App.T("减少动画","Reduce Keke motion"))&&!RollbackPrompt("1.7.1").Contains(keke),"later adapters already understand those choices");
       Require(!RollbackPrompt("1.8.0").Contains(keke),"v1.8.0 preserves all Keke preferences");
       Require(!RollbackPrompt("1.8.1").Contains(keke),"v1.8.1 preserves all Keke preferences");
     }
     File.WriteAllText(ux,new string('a',8193));
     try{RollbackPrompt("1.6.1");throw new Exception("oversize UX file accepted");}catch(Exception e){Require(e.Message=="IMPORT_INVALID","bounded preference file");}
     try{RollbackPrompt("1.8.1");throw new Exception("oversize UX currency file accepted");}catch(Exception e){Require(e.Message=="IMPORT_INVALID","bounded currency field check");}
     Require(!RollbackPrompt("1.8.2").Contains(money),"compatible target skips older currency checks");
     App.TestUx=false;
     App.TestAgents=App.TestThinking=false;
     foreach(string code in new[]{"LINK_REDIRECTED","LINK_BUSY","LINK_LOCATION_CHANGED","LINK_DOWNGRADE_LANGUAGE","THINKING_DOWNGRADE","KEKE_DOWNGRADE","UX_DOWNGRADE","CURRENCY_DOWNGRADE","AGENT_LIVE_DOWNGRADE","UPDATE_RECOVERY","SWITCH_RECOVERY"}){
       Require(App.Explain(code)!=App.Explain("UNKNOWN"),"missing error "+code);
       string[] parts=App.ErrorMessage(code).Split(new[]{"\n\n"},StringSplitOptions.None);
       Require(parts.Last()==code&&parts.Length==(code=="SWITCH_RECOVERY"?3:2),"error parts "+code);
       foreach(string text in parts.Take(parts.Length-1))
         Require(text.Length>10&&Regex.IsMatch(text,@"[\u3400-\u9fff]")!=en,"wrong language "+code);
     }
   }
 }
 void ValidateCards(){
   var cards=stats.Select(s=>s.Parent).ToArray();
   Require(cards.Distinct().Count()==6&&layoutSteps.Count==ViewControls().Count(),"six separately scaled cards");
   for(int i=0;i<cards.Length;i++){
     var card=cards[i];
     var title=card.Controls.OfType<Label>().Single(c=>c!=stats[i]);
     Require(card is Panel&&card.Parent==this&&card.AccessibleName==title.Text&&title.Text!=""&&
       card.BackColor==paper&&stats[i].ForeColor==ink&&title.ForeColor==soft&&
       stats[i].AccessibleName==title.Text+"  "+stats[i].Text,"status semantics and theme");
     Require(card.Bounds==new Rectangle(D(30+i%3*217),D(135+i/3*64),D(210),D(58))&&
       title.Bottom<=stats[i].Top&&title.Left>=D(i<2?24:9),"logical card layout");
     Require(Controls.Cast<Control>().All(c=>c==card||!c.Bounds.IntersectsWith(card.Bounds)),"overlapping card");
     using(var bmp=new Bitmap(card.Width,card.Height)){
       card.DrawToBitmap(bmp,card.ClientRectangle);
       Require(bmp.GetPixel(0,0).ToArgb()==surface.ToArgb()&&bmp.GetPixel(card.Width-1,0).ToArgb()==surface.ToArgb()&&
         bmp.GetPixel(0,card.Height/2).ToArgb()==line.ToArgb()&&bmp.GetPixel(card.Width-1,card.Height/2).ToArgb()==line.ToArgb()&&
         bmp.GetPixel(D(5),card.Height/2).ToArgb()==paper.ToArgb(),"rounded corners, scaled outline and fill");
       if(i<2)Require(bmp.GetPixel(D(14),D(15)).ToArgb()==StatusColor(i).ToArgb()&&
         bmp.GetPixel(D(8),D(15)).ToArgb()==paper.ToArgb()&&bmp.GetPixel(D(20),D(15)).ToArgb()==paper.ToArgb(),"painted status dot");
     }
   }
   var primary=Controls.OfType<Button>().Single(b=>b.BackColor==accent);
   Require(primary==(report.Yes("stale")||report.Yes("updateRestart")?fix:updates)&&primary.Font.Bold&&
     updates.Text==App.T("检查更新","Check for updates"),"one primary action for this status");
   Require(Controls.OfType<Button>().Count(b=>b.BackColor==paper)==4&&(primary==fix?updates:fix).BackColor==paper,"four soft actions");
 }
 static double Light(Color c){
   Func<byte,double> channel=value=>value<=10?value/3294.6:Math.Pow((value/255d+.055)/1.055,2.4);
   return .2126*channel(c.R)+.7152*channel(c.G)+.0722*channel(c.B)+.05;
 }
 static bool Legible(Color a,Color b){
   double ratio=Light(a)/Light(b);
   return Math.Max(ratio,1/ratio)>=4.5;
 }
 void ValidateView(){
   var labels=ViewControls().OfType<Label>().Select(c=>c.Text).ToArray();
   Require(labels.Any(s=>s.Contains("v__PRODUCT__ ")&&s.Contains(App.T("正式版","Stable"))),"stable revision");
   Require(labels.Any(s=>s.Contains(App.T("无 Windows 签名","No Windows signature"))&&s.Contains("GitHub")&&s.Contains(App.T("发布签名","signed updates")))==
     (setup&&!installed&&transition!="recover"&&transition!="online"),"installer notice before decisions only");
   Require(language.Left>D(540)&&language.Top<D(20)&&language.Visible,"top right language control");
   var warnings=Controls.OfType<Label>().Where(c=>c.AccessibleRole==AccessibleRole.Alert).ToArray();
   Require(warnings.Length>0&&warnings.All(c=>c.ForeColor==caution&&c.BackColor==amber),"warning contrast");
   Require(Legible(soft,paper)&&Legible(caution,amber)&&Legible(brand,surface),"legible hints, alerts and headings");
   Require(App.TestDark==dark&&surface==BackColor&&dark==(BackColor.GetBrightness()<.5f),"system theme");
   Require(Controls.OfType<Label>().Single(c=>c.Text=="DexGraft").ForeColor==brand&&
     (brand.ToArgb()&0xffffff)==(dark?0xa89eff:0x5146b8),"indigo brand");
   foreach(var b in Controls.OfType<Button>()){
     var flat=b.FlatAppearance;
     Require(Legible(b.ForeColor,b.BackColor)&&Legible(b.ForeColor,flat.MouseOverBackColor)&&
       Legible(b.ForeColor,flat.MouseDownBackColor),"button contrast at rest, hover and press "+b.Text);
     bool warning=b==undo||b==guard;
     bool dangerAction=b==del||b==purgeRemoval;
     if(b.BackColor==paper)Require(!setup&&transition==""&&b.ForeColor==ink&&
       (b==fix||b==updates||b.Text==App.T("重新检测","Refresh")||b.Text==App.T("复制诊断","Copy diagnostics")||b.Text==App.T("普通启动","Start normally")),"soft maintenance action");
     else Require(b.BackColor==accent?b.ForeColor==Color.White:b.BackColor==surface||b.BackColor==dangerFill,"buttons follow theme");
     Require(flat.MouseOverBackColor==(dangerAction?dangerHover:warning?amber:b.BackColor==accent?primaryHover:hover)&&
       flat.BorderColor==(dangerAction?dangerLine:warning?warningLine:b.BackColor==accent?accent:line),"hover and border follow theme");
   }
   if(transition=="online"){
     Require(warnings.Length==1&&warnings.Any(c=>c.Text.Contains(App.T("托盘","tray"))),"online warning");
     Require(Controls.OfType<Button>().Count()==3&&Controls.OfType<Button>().Any(c=>c.BackColor==accent&&
       c.Text==App.T("恢复中断的更新","Recover interrupted update")),"only recovery, cancel and language available");
   }
   Require(Controls.OfType<Label>().Where(c=>c.Text.StartsWith("Windows x64")).All(c=>c.Right<language.Left),"header collision");
   if(transition=="recover")
     Require(Controls.OfType<Label>().Count(c=>c.Text.Contains("\n")&&c.TextAlign==ContentAlignment.TopLeft)==2,"recovery alignment");
   if(removalOpen){
     Require(labels.Contains(App.T("清除全部插件设置","Remove all add-on settings"))&&
       progress.Text.Contains(App.T("不作更改","without changes"))&&progress.Text.Contains("Esc"),"explicit purge and cancel effects");
     Require(Controls.OfType<Button>().Count()==4&&keepRemoval.Text==App.T("保留普通偏好并卸载","Uninstall and keep preferences")&&
       purgeRemoval.Text==App.T("清除插件设置并卸载","Uninstall and delete settings")&&
       cancelRemoval.Text==App.T("取消并返回","Cancel and return"),"explicit removal controls");
     Require(purgeRemoval.ForeColor==danger&&keepRemoval.ForeColor==ink&&cancelRemoval.TabIndex<keepRemoval.TabIndex,"destructive action separate, cancel first");
   }else if(!setup&&transition==""){
     ValidateCards();
     Require(labels.Any(s=>s.Contains("GitHub")&&s.Contains(App.T("发布签名","signed updates")))&&
       warnings.Any(c=>c.Text.Contains(App.T("调试端口","CDP"))),"update and startup risks");
     Require(guard.Top==undo.Top&&del.Top==guard.Top&&guard.Top>fix.Bottom,"separate recovery group");
     Require(guard.ForeColor==caution&&undo.ForeColor==caution&&del.ForeColor==danger,"recovery emphasis");
   }
   if(import!=null){
     Require(setupOptions.All(c=>c.Visible==expanded)&&setupIntro.Visible!=expanded&&
       setupIntro.Controls.Cast<Control>().All(c=>c.Visible!=expanded),"show only the selected setup view");
     Require(((ActionButton)customize).Expanded==expanded,"install disclosure follows state");
     Require(old.ReadOnly&&old.Parent.Controls.OfType<Label>().Single().Text==(old.Text==""?
       App.T("未选择旧版目录","No folder chosen"):App.T("旧版目录","Source folder")),"folder hint never becomes a path");
     Require(install.Visible&&customize.Visible&&install.Enabled&&customize.Enabled,"install always available");
   }
   if(setup&&transition=="")Require(labels.Any(s=>s.Contains("DexGraft")&&s.Contains("Codex Powertools")),"installer names the product and its shortcut together");
   // Showing a Form creates a native HWND that can be clipped by the
   // desktop even when TopLevel is false. The parent panel is our virtual
   // display. Compare every actual control against its full design surface.
   var canvas=Parent.ClientSize;
   if(canvas!=new Size(D(704),D(562)))throw new Exception("Invalid virtual display: "+canvas);
   foreach(Control c in ViewControls()){
     Require(c.Left>=0&&c.Top>=0&&c.Right<=canvas.Width&&c.Bottom<=canvas.Height,"bounds: "+c.Text+" "+c.Bounds+" in "+canvas);
     if(c.Parent!=this)Require(c.Parent.ClientRectangle.Contains(c.Bounds),"clipped card child "+c.Text);
     if(c is Button||c is CheckBox||c is TextBox){
       Require(!String.IsNullOrWhiteSpace(c.AccessibilityObject.Name),"accessibility: "+c.Text);
       Require(c.TabStop,"keyboard: "+c.Text);
     }
     if(c is TextBox||c.Text=="")continue;
     if(App.English&&c!=language)Require(!Regex.IsMatch(c.Text,@"[\u3400-\u9fff]"),"untranslated: "+c.Text);
     bool disclosure=c==versionsToggle||c==manage||c==customize||c==diagnosticToggle;
     int width=c.Width-(c.AccessibleRole==AccessibleRole.Alert?D(46):c is CheckBox?D(24):disclosure?D(34):c is Button?D(10):0);
     var flags=TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix|TextFormatFlags.NoPadding;
     if(c is Button||c is CheckBox)flags=TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix|TextFormatFlags.NoPadding;
     Size used=TextRenderer.MeasureText(c.Text,c.Font,new Size(width,10000),flags);
     Require(used.Width<=width&&used.Height<=c.Height,"clipped: "+c.Text+" "+used+" in "+c.Size);
   }
 }
 static bool SimulateMove;
 void TestMaintenanceFlows(){
   var msg=new Message();
   foreach(bool en in new[]{false,true}){
     if(App.English!=en)SwitchLanguage();
     report["diagnostics"]="fixture";
     CopyDiagnostics(s=>{throw new ExternalException();});
     Require(progress.Text.Contains(App.T("剪贴板正忙","Clipboard busy")),"clipboard contention is recoverable");
     string copied="";
     CopyDiagnostics(s=>copied=s);
     Require(copied=="fixture"&&progress.Text.Contains(App.T("已复制","copied")),"retry copy after contention");
     Require(!transferBar.Visible&&!cancelDownload.Visible,"no stale download controls");
     BeginTransfer();
     var job=transfer;
     Require(transferBar.Visible&&cancelDownload.Visible&&cancelDownload.Enabled,"cancel while connecting");
     ReportTransfer(job,47185920,188743680);
     Require(transferBar.Value==250&&progress.Text.Contains("25%")&&progress.Text.Contains("MiB")&&
       !progress.Bounds.IntersectsWith(cancelDownload.Bounds),"real download bytes and percentage");
     ReportTransfer(job,188743680,188743680);
     Require(transferBar.Value==1000&&progress.Text.Contains(App.T("验证","Verifying")),"verification distinct from install");
     busy=true;
     Require(ProcessCmdKey(ref msg,Keys.Escape)&&job.IsCancellationRequested&&!cancelDownload.Enabled,"cancel via Escape while busy");
     var pendingText=progress.Text;
     ReportTransfer(job,1,2);
     Require(progress.Text==pendingText&&pendingText.Contains(App.T("正在取消","Canceling")),"late progress ignored");
     busy=false;EndTransfer();
     BeginTransfer();cancelDownload.PerformClick();
     Require(transfer.IsCancellationRequested,"download button cancels");
     EndTransfer();
     Require(!transferBar.Visible&&!cancelDownload.Visible&&progress.Width==D(644),"status region restored");
     progress.Text="";
     int questions=0;
     string queued=null;
     var same=new Data{{"downloaded","2.0.0"},{"latest","2.0.0"},{"available",true}};
     Func<string,bool> decline=s=>{questions++;Require(s.Contains("2.0.0"),"named downloaded release");return false;};
     Action<string> installVersion=v=>queued=v;
     Require(!OfferDownloaded(new Data(),decline,installVersion)&&questions==0,"no download means no offer");
     Require(OfferDownloaded(same,decline,installVersion)&&questions==1&&queued==null&&progress.Text.Contains("2.0.0"),"decline same release once");
     same["latest"]="2.0.1";
     Require(!OfferDownloaded(same,decline,installVersion)&&questions==2&&queued==null,"newer candidate remains available");
     Require(OfferDownloaded(same,s=>true,installVersion)&&queued=="2.0.0","accept only the named download");
     ShowState(new Data());
     Require(!undo.Enabled,"no rollback without a previous product");
     ShowState(new Data{{"previous","1.4.0"}});
     Require(undo.Enabled&&undo.Text==App.T("回退上一版","Roll back"),"previous product can be restored");
     ShowState(new Data{{"pending","1.4.0"},{"previous","1.4.0"},{"last","INSTALL_CANCELLED"}});
     Require(!undo.Enabled&&undo.Text==App.T("下次启动回退","Rollback queued")&&
       stats[5].Text=="1.4.0"&&!progress.Text.Contains(App.T("已取消","canceled")),"pending rollback takes priority");
     ValidateView();
     ShowState(new Data{{"pending","2.0.0"},{"previous","1.4.0"},{"downloaded","2.0.0"},{"cancellable",true},{"last","INSTALL_CANCELLED"}});
     Require(undo.Enabled&&undo.Text==App.T("取消本次安装","Cancel install")&&stats[5].Text=="2.0.0"&&
       !progress.Text.Contains(App.T("已取消","canceled")),"requeued installation can still be canceled");
     ShowState(new Data{{"downloaded","2.0.0"},{"held","2.0.0"},{"last","INSTALL_CANCELLED"}});
     Require(!undo.Enabled&&progress.Text.Contains(App.T("已取消","canceled")),"retained canceled download");
     ShowState(new Data{{"last","INSTALL_CANCELLED"}});
     Require(!undo.Enabled&&!progress.Text.Contains(App.T("已取消","canceled")),"no cancellation after clearing the download");
     ShowState(new Data{{"previous","1.4.0"},{"trial","__ADAPTER__"}});
     Require(!undo.Enabled,"unconfirmed boot must finish before rollback");
     ShowProduct(new Data{{"previous","1.4.0"}});
     Require(!undo.Enabled,"legacy product data cannot clear a diagnostic trial");
     ShowState(new Data{{"previous","1.4.0"},{"trial","__ADAPTER__"},{"last","VERIFYING_BOOT"}});
     ShowProduct(new Data{{"previous","1.4.0"},{"confirming",false},{"last","BOOT_OK"}});
     Require(undo.Enabled&&report.Get("trial")==""&&report.Get("last")=="BOOT_OK","a newly confirmed adapter unlocks rollback after Check");
     ShowState(new Data{{"previous","1.4.0"},{"trial","__ADAPTER__"},{"last","BOOT_FAILED"}});
     ShowProduct(new Data{{"previous","1.4.0"},{"confirming",false},{"last","BOOT_OK"}});
     Require(undo.Enabled&&report.Get("last")=="BOOT_FAILED","confirmation does not erase an independent diagnostic failure");
     ShowState(new Data{{"previous","1.4.0"},{"confirming",true}});
     Require(!undo.Enabled,"unconfirmed full installation cannot be rolled back");
     reuse.Checked=true;login.Checked=true;
     ShowProduct(new Data{{"previous","1.4.0"},{"current","1.5.0"}});
     Require(undo.Enabled&&reuse.Checked&&login.Checked,"manual checks keep edited shortcut choices");
     Require(!report.Yes("reuse")&&!report.Yes("login"),"draft shortcut choices never count as saved approval");
     ShowProduct(new Data{{"previous","1.4.0"},{"pending","1.4.0"},{"current","1.5.0"}});
     Require(!undo.Enabled&&stats[5].Text=="1.4.0","manual checks also lock queued rollback");
     ShowProduct(new Data{{"pending","1.6.0"},{"cancellable",true},{"current","1.5.0"}});
     Require(undo.Enabled&&undo.Text==App.T("取消本次安装","Cancel install"),"new queue from a check replaces the old action");
     ShowState(new Data{{"capable",true},{"connected",true},{"active","__ADAPTER__"},{"current","__PRODUCT__"},{"composer",true},{"sidebar",true},{"hostVersion","26.1209.4107.0"},{"managed",4},{"missing",0},{"node","24.19.0"},{"distribution","portable"},{"downloaded","2.0.0"}});
     Require(info.Text.Contains(App.T("已连接","Connected"))&&info.Text.Contains("2.0.0"),"connection status and downloaded release");
     Require(!detailsOpen&&progress.Text==""&&diagnosticSummary.Visible&&
       diagnosticSummary.Text.Contains(App.T("不含对话正文","Chat text is excluded"))&&
       copy.AccessibleDescription.Contains(diagnosticSummary.Text),"copy scope visible and accessible without duplicate success text");
     ShowDiagnostics(true);
     Require(diagnosticToggle.Visible&&diagnosticSummary.Visible&&diagnosticSummary.Text.Contains("__ADAPTER__"),"expanded diagnostic versions");
     ValidateView();
     ShowState(new Data{{"capable",true},{"connected",true},{"productUnavailable",true}});
     Require(info.ForeColor==caution&&info.Text.Contains(App.T("重新检测","Refresh"))&&stats[0].Text=="—","missing versions do not look healthy");
     ShowState(new Data{{"hostError","WINDOWS_CHECK"},{"failed","ATTACH_FAILED"}});
     Require(info.Text.Contains(App.T("重新检测","Refresh"))&&diagnosticSummary.Text.Contains("ATTACH_FAILED"),"failure guidance and code");
     Require(stats[3].Text=="—"&&stats[1].Text==App.T("挂载失败","Attach failed")&&!progress.Text.Contains("ATTACH_FAILED"),"missing counts and actionable failure state");
     ValidateView();
     preview=false;
     try{manage.PerformClick();}finally{preview=true;}
     Require(managing&&ActiveControl==reuse&&((ActionButton)manage).Expanded==true,"focus first shortcut option");
     Require(!diagnosticToggle.Visible&&!diagnosticSummary.Visible&&apply.Visible,"shortcut controls replace details");
     reuse.Checked=true;login.Checked=true;
     ShowRemoval(true);
     Require(removalOpen&&ActiveControl==cancelRemoval&&removalRequest==null,"cancel initially selected");
     ValidateView();
     SwitchLanguage();ValidateView();SwitchLanguage();
     Require(removalOpen&&removalRequest==null,"changing language never chooses removal");
     preview=false;
     try{
       busy=true;purgeRemoval.PerformClick();busy=false;
       Require(removalRequest==null,"busy view cannot purge preferences");
       keepRemoval.PerformClick();Require(removalRequest==false,"keep preferences");
       purgeRemoval.PerformClick();Require(removalRequest==true,"purge preferences");
       removalRequest=null;
       cancelRemoval.PerformClick();
       Require(!removalOpen&&removalRequest==null&&reuse.Checked&&login.Checked&&managing,"cancel restores the shortcut draft");
     }finally{preview=true;}
     ShowRemoval(true);
     Require(ProcessCmdKey(ref msg,Keys.Escape)&&!removalOpen&&removalRequest==null&&reuse.Checked&&login.Checked,"Escape returns without changes");
     Require(ProcessCmdKey(ref msg,Keys.Escape)&&!managing&&ActiveControl==manage&&reuse.Checked&&login.Checked,"Escape returns to shortcuts with draft intact");
     Require(diagnosticToggle.Visible&&diagnosticSummary.Visible,"restore diagnostic view");
     Require(ProcessCmdKey(ref msg,Keys.Escape)&&!detailsOpen&&ActiveControl==diagnosticToggle&&
       ((ActionButton)diagnosticToggle).Expanded==false,"second Escape collapses restored diagnostic details");
     Require(!diagnosticSummary.Text.Contains("ATTACH_FAILED"),"collapsed details do not repeat the error code");
   }
   if(App.English)SwitchLanguage();
   ShowState(new Data{{"capable",true},{"connected",true},{"composer",true},{"sidebar",true},{"active","__ADAPTER__"},{"current","__PRODUCT__"},{"node","24.19.0"},{"managed",4},{"missing",0}});
 }
 void TestCardChanges(){
   Require(stats[4].Text=="__PRODUCT__"&&copy.AccessibleDescription.Contains("__ADAPTER__"),"preview uses build versions");
   Require(!managing&&!apply.Visible&&shortcutHelp.Text.Contains("不加载增强"),"normal startup without enhancements");
   ShowShortcuts(true);
   Require(apply.Visible&&restore.Visible&&reuse.Visible&&login.Visible&&shortcutHelp.Text.Contains("Codex Powertools"),"shortcut management");
   ValidateView();
   ShowShortcuts(false);
   TestMaintenanceFlows();
   var first=ViewControls().ToArray();
   var bounds=first.Select(c=>c.Bounds).ToArray();
   bool original=dark;
   foreach(bool night in new[]{!original,original}){
     App.TestDark=night;
     var msg=Message.Create(Handle,0x031a,IntPtr.Zero,IntPtr.Zero);
     WndProc(ref msg);
     Require(StatusColor(0)==ok&&StatusColor(1)==ok,"confirmed app and connection");
     ValidateView();
   }
   foreach(float scale in new[]{2f,.8f,1.25f,1.5f,1.75f,1f,TestScale}){
     FitWindow(96*scale,new Rectangle(0,0,2000,1500),Point.Empty);
     ValidateView();
   }
   Require(first.SequenceEqual(ViewControls())&&bounds.SequenceEqual(first.Select(c=>c.Bounds)),"live card DPI round trip");
   SwitchLanguage();
   Require(first.All(c=>c.IsDisposed&&!c.IsHandleCreated),"release previous cards and child handles");
   SwitchLanguage();
 }
 static Rectangle TestArea;
 static int TestDpiValue;
 static uint GetDpiForWindow(IntPtr window){
   if(TestDpiValue<0)throw new EntryPointNotFoundException();
   return (uint)TestDpiValue;
 }
 static bool Released(Font font){
   try{font.GetHeight(96);return false;}catch(ArgumentException){return true;}
 }
 // A live HWND can be smaller than our simulated monitor. Capture the
 // size requested by the real FitWindow before WinForms applies host limits.
 // The second pass reproduces that limit even on a large developer display.
 static bool LimitDisplay;
 protected override void SetClientSizeCore(int x,int y){
   if(changingDpi&&Parent!=null){
     Parent.ClientSize=new Size(x,y);
     if(LimitDisplay){x=Math.Min(x,1024);y=Math.Min(y,768);}
   }
   base.SetClientSizeCore(x,y);
 }
 void CheckCanvas(float scale){
   var expected=new Size((int)Math.Round(704*scale),(int)Math.Round(562*scale));
   var canvas=Parent.ClientSize;
   string detail=" at "+scale+"x, requested "+canvas+", expected "+expected+", HWND "+ClientSize;
   Require(canvas==expected,"DPI canvas"+detail);
   Require(language.Height==(int)Math.Round(30*scale),"language height "+language.Height+detail);
   foreach(Control c in Controls)
     Require(new Rectangle(Point.Empty,canvas).Contains(c.Bounds),"DPI control "+c.GetType().Name+" "+c.Bounds+detail);
   if(LimitDisplay&&scale==2)Require(ClientSize.Width<=1024&&ClientSize.Height<=768,"small display fixture"+detail);
 }
 static void TestDpi(bool limited){
   LimitDisplay=limited;
   TestScale=1;
   App.English=false;
   Font last;
   using(var host=new Panel())
   using(var view=new Center(true,true)){
     view.FormBorderStyle=FormBorderStyle.None;host.Controls.Add(view);
     host.ClientSize=view.ClientSize;view.Visible=true;
     foreach(int value in new[]{-1,0,144}){
       TestDpiValue=value;
       Require(view.WindowDpi()==(value>0?value:120),"legacy DPI fallback");
     }
     Require(!String.IsNullOrEmpty(view.face)&&ReferenceEquals(view.F(10,false),view.F(10,false))&&
       !ReferenceEquals(view.F(10,false),view.F(10,true)),"cached typeface, distinct style");
     Require(FirstFace("__missing_DexGraft_family__",view.face)==view.face&&
       !String.IsNullOrEmpty(FirstFace("__missing_DexGraft_family__")),"missing system face fallback");
     var first=view.F(10,false);
     for(int i=0;i<8;i++)view.SwitchLanguage();
     Require(view.fonts.Count<16&&ReferenceEquals(first,view.F(10,false))&&view.layoutSteps.Count==view.ViewControls().Count(),"bounded resources after redraw");
     view.ShowOptions(true);view.reuse.Checked=true;view.old.Text="X:\\mock";
     view.ActiveControl=view.old;
     var controls=view.Controls.Cast<Control>().ToArray();
     var initial=controls.Select(c=>c.Bounds).ToArray();
     view.busy=true;view.progress.Text="checking";
     foreach(bool dark in new[]{true,false}){
       App.TestDark=dark;
       var change=Message.Create(view.Handle,0x001a,IntPtr.Zero,IntPtr.Zero);
       view.WndProc(ref change);
       Require(view.dark==dark&&view.old.BackColor==view.paper&&view.old.ForeColor==view.ink&&
         view.ActiveControl==view.old&&view.reuse.Checked&&view.progress.Text=="checking"&&
         view.Controls.Cast<Control>().SequenceEqual(controls),"theme preserves ongoing operation and inputs");
       view.ValidateView();
     }
     TestArea=new Rectangle(-2200,-100,2200,1600);
     var rect=Marshal.AllocHGlobal(16);
     try{
       SimulateMove=true;
       Marshal.Copy(new[]{-2040,10,-632,1134},0,rect,4);
       foreach(int dpi in new[]{192,120,168,96}){
         host.ClientSize=Size.Empty;
         var oldFont=view.F(10,false);
         var m=Message.Create(view.Handle,0x02E0,(IntPtr)((dpi<<16)|dpi),rect);
         view.WndProc(ref m);
         Require(m.Result==IntPtr.Zero&&view.zoom==dpi/96f&&view.Location==new Point(-2040,10),"monitor origin and scale");
         view.CheckCanvas(dpi/96f);
         Require(view.Controls.Cast<Control>().SequenceEqual(controls)&&view.ActiveControl==view.old&&
           view.reuse.Checked&&view.old.Text=="X:\\mock"&&view.busy&&view.progress.Text=="checking","DPI preserves focus, inputs and operation");
         Require(Released(oldFont)&&ReferenceEquals(view.headline.Font,view.F(19,true))&&
           Math.Abs(view.old.Font.Size-9.5f*dpi/72f)<.01f,"retire previous fonts and rescale from points");
       }
       Require(initial.SequenceEqual(controls.Select(c=>c.Bounds)),"DPI round trip without layout drift");
     }finally{SimulateMove=false;Marshal.FreeHGlobal(rect);}
     var small=new Rectangle(800,50,850,700);
     host.ClientSize=Size.Empty;
     view.FitWindow(192,small,new Point(1600,740));
     view.CheckCanvas(Math.Min((small.Width-30)/704f,(small.Height-85)/562f));
     Require(view.zoom<1.2f&&small.Contains(view.Bounds),"fit working area");
     var laptop=new Rectangle(0,0,1366,720);
     view.FitWindow(144,laptop,Point.Empty);
     Require(view.zoom==1.5f&&laptop.Contains(view.Bounds)&&view.AutoScroll&&view.AutoScrollMinSize.Height==view.D(562),
       "laptop preserves requested 150% scale and reserves a vertical scrollbar");
     var key=new Message();
     Require(view.ProcessCmdKey(ref key,Keys.PageDown)&&view.AutoScrollPosition.Y<0&&view.progress.Bottom<=view.ClientSize.Height,
       "status region reachable with keyboard on a short monitor");
     Require(view.ProcessCmdKey(ref key,Keys.PageUp)&&view.AutoScrollPosition==Point.Empty,"return to heading");
     try{
       SimulateMove=true;TestDpiValue=192;
       host.ClientSize=Size.Empty;
       view.OnResizeEnd(EventArgs.Empty);
       view.CheckCanvas(2);
       Require(view.zoom==2&&TestArea.Contains(view.Bounds),"same DPI drag into larger working area");
     }finally{SimulateMove=false;}
     last=view.Font;
   }
   Require(Released(last),"window releases fonts on disposal");
 }
 void TestSwitch(){
   var msg=new Message();
   if(transition=="current"){
     Require(versionsToggle.Visible&&!supportedVersions.Visible&&versionHint.Visible&&versionHint.Text.Contains("可可"),"version list initially collapsed");
     ShowVersions(true);
     Require(supportedVersions.Visible&&!versionHint.Visible&&supportedVersions.Text.Contains("v1.6.1"),"all supported ZIP targets available");
     Require(ProcessCmdKey(ref msg,Keys.Escape)&&!versionsOpen&&versionHint.Visible&&ActiveControl==versionsToggle,"Escape restores downgrade advice");
     ShowVersions(true);
   }
   if(import!=null){
     Require(!expanded&&!scanned&&!reuse.Checked&&!login.Checked&&!start.Checked&&!import.Checked,"one-click install");
     Require(install.Enabled&&install.Text=="立即安装"&&customize.Text=="自定义安装","install actions");
     if(!SystemInformation.HighContrast){
       using(var bmp=new Bitmap(install.Width,install.Height)){
         install.DrawToBitmap(bmp,install.ClientRectangle);
         Require(bmp.GetPixel(0,0).ToArgb()==surface.ToArgb()&&bmp.GetPixel(D(10),D(10)).ToArgb()==accent.ToArgb(),"painted install action");
       }
       using(var bmp=new Bitmap(setupIntro.Width,setupIntro.Height)){
         setupIntro.DrawToBitmap(bmp,setupIntro.ClientRectangle);
         Require(bmp.GetPixel(0,0).ToArgb()==surface.ToArgb()&&bmp.GetPixel(D(8),D(10)).ToArgb()==paper.ToArgb()&&
           bmp.GetPixel(D(534),D(27)).ToArgb()==surface.ToArgb(),"launch guide and desktop illustration");
       }
     }
     Require(setupOptions.OfType<CheckBox>().Count()==4&&setupOptions.Contains(old),"all optional choices grouped");
     Require(Controls.OfType<Label>().Any(c=>c.Text.Contains("7 天")&&c.Text.Contains("联网")),"defaults disclosed");
     ValidateView();
     preview=false;
     try{customize.PerformClick();}finally{preview=true;}
     Require(ActiveControl==reuse,"focus first install choice");
     Require(expanded&&!scanned&&customize.Text=="收起选项","customize without probing");
     import.Checked=true;
     Require(ProcessCmdKey(ref msg,Keys.Escape)&&!expanded&&import.Checked&&ActiveControl==customize,"Escape closes options and preserves import choice");
     StartInstall();
     Require(expanded&&!scanned&&progress.Text.Contains("选择旧版"),"missing source reopens options");
     Require(ActiveControl==browse,"missing source moves focus to Browse without opening a directory");
     preview=false;
     try{
       App.PickedFolder=null;browse.PerformClick();
       Require(old.Text=="","canceled picker keeps input unchanged");
       App.PickedFolder="X:\\Fixture";browse.PerformClick();
       Require(import.Checked&&old.Text==App.PickedFolder,"selected directory bound to visible import option");
     }finally{preview=true;App.PickedFolder=null;}
   }
   if(reuse!=null){reuse.Checked=true;login.Checked=true;}
   if(import!=null){import.Checked=true;start.Checked=true;old.Text="X:\\Lab folder\\"+new string('a',150);}
   busy=true;
   Require(ProcessCmdKey(ref msg,Keys.Control|Keys.L)&&!App.English,"busy language changed");
   busy=false;
   ValidateView();
   foreach(bool en in new[]{true,false}){
     Require(ProcessCmdKey(ref msg,Keys.Control|Keys.L)&&App.English==en,"Ctrl+L");
     Require(!language.IsDisposed&&language.AccessibleName.Contains("Ctrl+L"),"language button");
     if(transition=="current")Require(versionsOpen&&supportedVersions.Visible&&Controls.OfType<Label>().Any(c=>c.Visible&&c.Text.Contains(App.T("跨账号","across accounts"))),"retain expanded versions and R1 privacy note");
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
     if(transition=="beta3")Require(headline.Text.Contains("v1.0.0-beta.3"),"upgrade source");
     if(transition=="beta5")Require(headline.Text.Contains("v1.0.0-beta.5"),"upgrade source");
     if(transition=="stable100")Require(Regex.IsMatch(headline.Text,@"v1\.0\.0(?!-)"),"upgrade from stable");
     if(transition=="stable110")Require(headline.Text.Contains("v1.1.0"),"upgrade from v1.1.0");
     if(transition=="stable120")Require(headline.Text.Contains("v1.2.0"),"upgrade from v1.2.0");
     if(transition=="stable130")Require(headline.Text.Contains("v1.3.0"),"upgrade from v1.3.0");
     if(transition=="stable131")Require(headline.Text.Contains("v1.3.1"),"upgrade from v1.3.1");
     if(transition=="stable140")Require(headline.Text.Contains("v1.4.0"),"upgrade from v1.4.0");
     if(transition=="stable141")Require(headline.Text.Contains("v1.4.1"),"upgrade from v1.4.1");
     if(transition=="current")Require(Controls.OfType<Label>().Any(c=>c.Text.Contains("v1.4.1")&&c.Text.Contains("ZIP")),"v1.4.1 downgrade target");
     if(transition=="current")Require(Controls.OfType<Label>().Any(c=>c.Text.Contains("ZIP")&&c.Text.Contains("v1.5.3")&&c.Text.Contains("v1.5.4")&&c.Text.Contains("v1.6.1")&&c.Text.Contains("v1.6.0")&&c.Text.Contains("v1.5.5")&&c.Text.Contains("v1.5.2")&&c.Text.Contains("v1.5.1")&&c.Text.IndexOf('\n')>0&&c.Text.IndexOf('\n')<c.Text.LastIndexOf("v1.0.0",StringComparison.Ordinal)),"wrap downgrade versions before v1.0.0");
     if(transition=="stable153")Require(headline.Text.Contains("v1.5.3"),"upgrade from v1.5.3");
     if(transition=="stable154")Require(headline.Text.Contains("v1.5.4"),"upgrade from v1.5.4");
     if(transition=="stable155")Require(headline.Text.Contains("v1.5.5"),"upgrade from v1.5.5");
     if(transition=="stable160")Require(headline.Text.Contains("v1.6.0"),"upgrade from v1.6.0");
     foreach(string version in new[]{"1.6.2","1.7.0","1.7.1","1.7.2","1.7.3","1.7.4","1.7.5","1.8.0","1.8.1","1.9.0","1.10.0","1.11.0","1.12.0","1.12.1"}){
       if(transition=="current")Require(supportedVersions.Text.Contains("v"+version),"ZIP target "+version);
       if(transition=="stable"+version.Replace(".",""))Require(headline.Text.Contains("v"+version),"upgrade from "+version);
     }
     if(transition=="stable161")Require(headline.Text.Contains("v1.6.1"),"upgrade from v1.6.1");
     if(transition=="stable152")Require(headline.Text.Contains("v1.5.2"),"upgrade from v1.5.2");
     if(transition=="stable151")Require(headline.Text.Contains("v1.5.1"),"upgrade from v1.5.1");
     if(transition=="stable150")Require(headline.Text.Contains("v1.5.0"),"upgrade from v1.5.0");
     if(transition=="current")Require(Controls.OfType<Label>().Any(c=>c.Text.Contains("v1.5.0")&&c.Text.Contains("ZIP")),"v1.5.0 downgrade target");
     if(transition=="current")Require(Controls.OfType<Label>().Any(c=>c.Text.Contains("v1.4.0")&&c.Text.Contains("v1.3.1")&&c.Text.Contains("v1.3.0")&&c.Text.Contains("v1.2.0")&&c.Text.Contains("v1.1.0")&&c.Text.Contains("beta.3")&&c.Text.Contains("beta.5")&&Regex.IsMatch(c.Text,@"v1\.0\.0(?!-)")&&c.Text.Contains("ZIP")),"downgrade target");
     if(!setup&&transition==""){
       ShowState(new Data{{"active","__ADAPTER__"},{"distribution","portable"},{"current","__PRODUCT__"},{"pending","1.6.0"},{"adapter","__ADAPTER__"},{"node","24.19.0"},{"managed",64},{"missing",64},{"safe",true},{"reuse",true},{"login",true},{"changed",1}});
       Require(stats[4].Text=="__PRODUCT__"&&stats[5].Text=="1.6.0"&&!info.Text.Contains("__ADAPTER__")&&copy.AccessibleDescription.Contains("__ADAPTER__"),"product versions distinct from adapter diagnostics");
       Require(StatusColor(0)==soft&&StatusColor(1)==caution,"unverified and safe mode");
       ValidateView();
       ShowState(new Data{{"hostError","WINDOWS_CHECK"},{"failed","ATTACH_FAILED"}});
       Require(StatusColor(0)==danger&&StatusColor(1)==danger,"app and attach errors");
       ValidateView();
       ShowState(new Data{{"pending","1.6.0"},{"cancellable",true}});
       Require(StatusColor(0)==soft&&StatusColor(1)==soft,"stopped");
       Require(undo.Text==App.T("取消本次安装","Cancel install"),"cancel scheduled update");
       Require(undo.Enabled,"pending install is cancellable even without previous version");
       ValidateView();
       ShowState(new Data{{"lockError","INVALID_LOCK"},{"reuse",true},{"login",true}});
       Require(StatusColor(1)==danger,"lock error");
       ValidateView();
       Require(undo.Text==App.T("回退上一版","Roll back"),"cancel limited to a queued install");
       Require(!undo.Enabled,"no previous version remains disabled after refresh");
       ShowState(new Data{{"stale",true},{"reuse",true},{"login",true}});
       Require(StatusColor(1)==danger,"stale lock");
       ValidateView();
       ShowState(new Data{{"running",true},{"updateRestart",true},{"capable",true},{"hostVersion","26.1209.5187.0"},{"reuse",true},{"login",true}});
       Require(fix.Text==App.T("恢复增强","Reconnect")&&progress.Text.Contains(fix.Text),"update recovery");
       Require(StatusColor(0)==ok&&StatusColor(1)==caution,"compatible and disconnected");
       ValidateView();
       ShowState(new Data{{"connected",true},{"reuse",true},{"login",true}});
       Require(fix.Text==App.T("修复启动","Repair startup"),"restore repair");
     }
   }
 }
 void TestFinish(bool auto){
   Require(!App.English,"start finish check in Chinese");
   int before=App.Launches;
   App.PermitLaunch=true;
   try{
     CompleteInstall(auto?new Data{{"retained",true}}:new Data{{"imported",17},{"adapted",3}},auto);
     Require(App.Launches==before+(auto?1:0),"opt-in launch");
     foreach(bool en in new[]{false,true,false}){
       if(App.English!=en)SwitchLanguage();
       Require(installed&&import==null&&install==null&&language.Enabled,"only completion controls");
       Require(headline.Text==App.T("安装完成","Installation complete"),"completion title");
       Require(launchNow.Visible&&launchNow.Enabled!=auto&&launchNow.BackColor==accent,"launch emphasis");
       Require(progress.Text.Contains(auto?"CodexPowertools-retained-v1":"17"),"translated outcome");
       Require(launchNow.Text==(auto?App.T("已请求启动","Launch requested"):App.T("立即启动 DexGraft","Launch DexGraft now")),"translated launch");
       ValidateView();
     }
     if(!auto){
       App.Current=false;
       try{LaunchInstalled();throw new Exception("changed setup launched");}
       catch(Exception e){Require(e.Message=="PREVIEW_CONFLICT"&&App.Launches==before&&launchNow.Enabled,"reject changed installation");}
       App.Current=true;
     }
     // Button events only reach the strict stub above. No installation or real launch code is linked.
     preview=false;launchNow.PerformClick();launchNow.PerformClick();preview=true;
     Require(!launchNow.Enabled&&App.Launches==before+1,"one request across language switches and repeat clicks");
     SwitchLanguage();ValidateView();SwitchLanguage();
     Require(App.Launches==before+1&&!launchNow.Enabled,"completion redraw never launches");
   }finally{App.PermitLaunch=false;App.Current=true;preview=true;}
 }
 static void TestPrompts(){
   // Preserve the large working area and also reproduce a smaller actual HWND.
   foreach(bool clamp in new[]{false,true})
   foreach(int dpi in new[]{96,144,192})
   foreach(bool en in new[]{false,true})foreach(bool night in new[]{false,true}){
     App.English=en;App.TestDark=night;
     LimitDisplay=clamp;TestScale=1;
     foreach(var kind in new[]{MessageBoxButtons.OK,MessageBoxButtons.YesNo,MessageBoxButtons.RetryCancel}){
       var message=String.Concat(Enumerable.Repeat(App.ErrorMessage("INTEGRITY")+"\n",dpi==96?16:8));
       using(var host=new Panel())
       using(var view=new Center(message,kind)){
         host.Controls.Add(view);
         view.FitWindow(dpi,new Rectangle(0,0,1800,1100),null);
         view.Visible=true;
         view.PerformLayout();
         string dimensions=" dpi="+dpi+" clamp="+clamp+" client="+view.ClientSize+" body="+view.promptBody.Bounds+
           " text="+view.promptText.Height+" action="+view.affirmative.Bounds+" en="+en+" dark="+night;
         Require(view.dark==night&&view.promptText.Text==message&&view.promptText.Height>view.promptBody.Height&&
           view.promptBody.AutoScroll&&view.promptBody.Bottom<view.affirmative.Top&&
           view.ClientRectangle.Contains(view.affirmative.Bounds),"scrollable prompt with visible controls"+dimensions);
         Require(view.ClientRectangle.Contains(view.promptBody.Bounds)&&
           (kind==MessageBoxButtons.OK||view.ClientRectangle.Contains(view.negative.Bounds)),"prompt controls fit"+dimensions);
         if(clamp){
           Require(view.ClientSize.Height<=768,"limited HWND"+dimensions);
           // The desktop can apply another track-size limit when creating the handle.
           view.ClientSize=new Size(view.ClientSize.Width,560);
           view.PerformLayout();
           Require(view.promptBody.Bottom<view.affirmative.Top&&view.ClientRectangle.Contains(view.affirmative.Bounds)&&
             (kind==MessageBoxButtons.OK||view.ClientRectangle.Contains(view.negative.Bounds)),"late window limit"+dimensions);
           var messageKey=Message.Create(view.Handle,0x100,IntPtr.Zero,IntPtr.Zero);
           Require(view.ProcessCmdKey(ref messageKey,Keys.PageDown)&&view.promptBody.AutoScrollPosition.Y<0,"prompt scroll"+dimensions);
           Require(view.ProcessCmdKey(ref messageKey,Keys.PageUp)&&view.promptBody.AutoScrollPosition.Y==0,"prompt return"+dimensions);
         }
         Require(view.affirmative.DialogResult==(kind==MessageBoxButtons.OK?DialogResult.OK:
           kind==MessageBoxButtons.YesNo?DialogResult.Yes:DialogResult.Retry),"affirmative prompt action");
         if(kind!=MessageBoxButtons.OK)Require(view.CancelButton==view.negative&&view.AcceptButton==view.negative&&
           view.negative.DialogResult==(kind==MessageBoxButtons.YesNo?DialogResult.No:DialogResult.Cancel),"safe default on confirmation");
       }
     }
   }
   LimitDisplay=false;App.English=App.TestDark=false;
 }
 void TestContrast(){
   var saved=BackColor;
   App.TestContrast=true;
   var message=Message.Create(Handle,0x031a,IntPtr.Zero,IntPtr.Zero);WndProc(ref message);
   Require(contrast&&BackColor==SystemColors.Window&&ViewControls().OfType<Label>().All(l=>l.ForeColor==SystemColors.WindowText),"high contrast text");
   Require(Controls.OfType<Button>().All(b=>b.FlatStyle==FlatStyle.System),"system contrast buttons");
   Action<Panel> check=box=>{
     using(var bmp=new Bitmap(box.Width,box.Height)){
       box.DrawToBitmap(bmp,box.ClientRectangle);
       Require(bmp.GetPixel(2,2).ToArgb()==SystemColors.Window.ToArgb()&&bmp.GetPixel(0,0).ToArgb()!=SystemColors.Window.ToArgb(),"system group border");
     }
   };
   if(setup){
     check(setupIntro);ShowOptions(true);check((Panel)old.Parent);ShowOptions(false);
   }else foreach(var label in stats)check((Panel)label.Parent);
   App.TestContrast=false;WndProc(ref message);
   Require(!contrast&&BackColor==saved&&regularColors.Count==0,"restore appearance without rebuilding controls");
 }
#if GALLERY
 // Use only the real view with disposable sample state. Never show an
 // unparented window or invoke a native command to populate a screenshot.
 static void RenderGallery(){
   TestScale=1.5f;
   foreach(bool en in new[]{false,true})foreach(bool night in new[]{false,true}){
     App.TestDark=night;App.English=en;
     var output=Path.Combine(App.Here,"preview",en?"en-US":"zh-CN",night?"dark":"light");
     Directory.CreateDirectory(output);
     foreach(string name in new[]{"installer","maintenance","completion","switch-version","recovery","online-recovery"}){
       bool setup=name!="maintenance"&&name!="online-recovery";
       var mode=name=="switch-version"?"current":name=="recovery"?"recover":name=="online-recovery"?"online":"";
       using(var host=new Panel())
       using(var view=new Center(setup,true,false,mode)){
         host.Controls.Add(view);
         view.FormBorderStyle=FormBorderStyle.None;
         var canvas=new Size(view.D(704),view.D(562));
         host.ClientSize=view.ClientSize=canvas;
         view.Visible=true;
         if(name=="completion")view.CompleteInstall(new Data{{"imported",0},{"adapted",0}},false);
         view.PerformLayout();
         Require(view.ClientSize==canvas,"unclipped native preview");
         view.ValidateView();
         using(var image=new Bitmap(canvas.Width,canvas.Height)){
           view.DrawToBitmap(image,view.ClientRectangle);
           image.Save(Path.Combine(output,name+".png"),System.Drawing.Imaging.ImageFormat.Png);
         }
       }
     }
   }
 }
#endif
 [STAThread] public static int Main(){
   try{
     TestFormatters();
     Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
     TestDpi(false);TestDpi(true);LimitDisplay=false;
     TestPrompts();
     foreach(bool night in new[]{false,true})foreach(float scale in new[]{.8f,1f,1.25f,1.5f,1.75f,2f}){
       App.TestDark=night;
       TestScale=scale;
       foreach(string mode in new[]{"setup","maintenance","current","upgrade","beta","beta1","beta2","beta3","beta5","stable100","stable110","stable120","stable130","stable131","stable140","stable141","stable150","stable151","stable152","stable153","stable154","stable155","stable160","stable161","stable162","stable170","stable171","stable172","stable173","stable174","stable175","stable180","stable181","stable190","stable1100","stable1110","stable1120","stable1121","recover","online","maintenance-online","auto"}){
         bool setup=!mode.StartsWith("maintenance");
         using(var host=new Panel())
         using(var view=new Center(setup,true,false,mode=="setup"||mode=="auto"||mode=="maintenance"?"":mode=="maintenance-online"?"online":mode)){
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
           view.PerformLayout();
           Require(view.Stroke==(scale==2?2:1),"150% DPI keeps thin outlines");
           if(mode=="setup"||mode=="maintenance")view.TestContrast();
           if(mode=="maintenance")view.TestCardChanges();
           view.TestSwitch();
           if(mode=="setup"||mode=="auto")view.TestFinish(mode=="auto");
         }
       }
     }
     Console.WriteLine("PASS native bilingual layout, online recovery in both tools, light/dark, live theme, one-click setup, Ctrl+L, accessibility and drafts at 6 scales, "+checks+" assertions.");
#if GALLERY
     RenderGallery();
#endif
     return 0;
   }catch(Exception e){Console.Error.WriteLine(e);return 1;}
 }
}
}
'@
$test=$test.Replace('__REVISION__',$revision.Value).Replace('__PRODUCT__',$product).Replace('__BUILD__',$build.Value).Replace('__ADAPTER__',$build.Groups[1].Value)
$test=$test.Replace('__VERSIONS__',($pins -join [Environment]::NewLine)+[Environment]::NewLine+$names.Value)
[IO.File]::WriteAllText((Join-Path $lab 'Test.cs'),$test.Replace('__FORMATTERS__',($formatters -join [Environment]::NewLine)),[Text.UTF8Encoding]::new($true))
$exe=Join-Path $lab 'LanguageLab.exe'
$gallery=@()
if($Capture){
    & node (Join-Path $PSScriptRoot '..\scripts\build-icons.mjs') (Join-Path $lab 'icons')
    if($LASTEXITCODE){throw 'Cannot prepare the approved icon for the preview'}
    $gallery=@('/define:GALLERY')
}
& "$env:SystemRoot\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:exe /platform:x64 /define:SETUP /define:DEXGRAFT_REVIEW @gallery /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:Accessibility.dll "/out:$exe" (Join-Path $source 'Language.cs') (Join-Path $lab 'Center.cs') (Join-Path $lab 'Test.cs')
if ($LASTEXITCODE) {throw 'Compilation failed'}
& $exe
if ($LASTEXITCODE) {throw "Native language lab failed in $lab"}
if ($Capture){Write-Host "Rendered detached previews in $lab\preview"}
