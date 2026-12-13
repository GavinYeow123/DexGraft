using System;
using System.IO;
using System.Drawing;
using System.Linq;
using System.Collections.Generic;
using System.Threading.Tasks;
using System.Windows.Forms;
using Data=System.Collections.Generic.Dictionary<string,object>;
namespace Powertools {
class Center:Form {
 static Color ink=Color.FromArgb(18,23,34),soft=Color.FromArgb(77,88,110),accent=Color.FromArgb(81,70,184),line=Color.FromArgb(213,218,233),paper=Color.FromArgb(245,247,251);
 bool busy,setup,preview,remove;
 string transition;
 Button language;
 List<Control> inputs=new List<Control>();
 Label info,progress,headline;
 CheckBox reuse,login,import,start;
 Button install,restore,fix,apply,undo,guard,del;
 TextBox old;
 Data report=new Data();
 Label[] stats=new Label[6];
 System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
 int dots;
 string status="";
 float zoom=1;
 int D(int v){return (int)Math.Round(v*zoom);}
 Font F(float size,bool bold){return new Font("Microsoft YaHei UI",size*zoom*96f/72f,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);}
 T At<T>(T c,int x,int y,int w,int h)where T:Control{
   c.SetBounds(D(x),D(y),D(w),D(h));Controls.Add(c);c.BringToFront();return c;
 }
 Label L(string text,int x,int y,int w,int h,float size=10,bool bold=false,Color? color=null){
   return At(new Label{Text=text,Font=F(size,bold),ForeColor=color??ink,TextAlign=ContentAlignment.MiddleLeft,UseMnemonic=false,BackColor=Color.Transparent},x,y,w,h);
 }
 Button B(string name,int x,int y,int w,Action run,bool primary=false){
   var b=At(new Button{Text=name,UseMnemonic=false,FlatStyle=FlatStyle.Flat,Cursor=Cursors.Hand,Font=F(9.6f,primary),BackColor=primary?accent:Color.White,
     ForeColor=primary?Color.White:ink,UseVisualStyleBackColor=false},x,y,w,36);
   b.TabIndex=inputs.Count;
   b.FlatAppearance.BorderSize=1;b.FlatAppearance.BorderColor=primary?accent:line;b.Click+=delegate{if(!busy&&!preview)try{run();}catch(Exception e){App.Error(e);}};
   inputs.Add(b);return b;
 }
 CheckBox C(string name,int x,int y,int w,bool value){
   var c=At(new CheckBox{Text=name,Checked=value,ForeColor=ink,Font=F(10,false),Cursor=Cursors.Hand},x,y,w,30);
   c.TabIndex=inputs.Count;inputs.Add(c);return c;
 }
 void Rule(int y){At(new Panel{BackColor=line},30,y,644,1);}
 public Center(bool installMode,bool mock,bool uninstall=false,string mode=""){
   setup=installMode;preview=mock;remove=uninstall;
   transition=mode;
   AutoScaleMode=AutoScaleMode.None;
   using(var g=Graphics.FromHwnd(IntPtr.Zero)){
     var bounds=Screen.PrimaryScreen.WorkingArea;
     zoom=Math.Max(.8f,Math.Min(g.DpiX/96f,Math.Min((bounds.Width-30)/704f,(bounds.Height-85)/562f)));
   }
   Font=F(10,false);
   BackColor=Color.White;ClientSize=new Size(D(704),D(562));FormBorderStyle=FormBorderStyle.FixedSingle;
   StartPosition=FormStartPosition.CenterScreen;MaximizeBox=false;Icon=Icon.ExtractAssociatedIcon(App.Me);
   DrawView();
   timer.Interval=420;timer.Tick+=delegate{progress.Text=status+new string('·',++dots%4);};
   FormClosing+=delegate(object sender,FormClosingEventArgs e){if(busy)e.Cancel=true;else timer.Stop();};
   FormClosed+=delegate{timer.Dispose();};
   Shown+=delegate{
     if(preview||transition!="")return;
     if(setup)Detect();else RefreshState(remove);
   };
 }
 protected override bool ProcessCmdKey(ref Message msg,Keys keyData){
   if(keyData==Keys.Escape&&!busy){Close();return true;}
   if(keyData==(Keys.Control|Keys.L)){if(!busy&&language.Enabled)SwitchLanguage();return true;}
   return base.ProcessCmdKey(ref msg,keyData);
 }
 void SwitchLanguage(){
   bool used=reuse!=null&&reuse.Checked,auto=login!=null&&login.Checked;
   bool migrate=import!=null&&import.Checked,launch=start!=null&&start.Checked;
   string path=old==null?"":old.Text;
   SuspendLayout();
   try{
     App.English=!App.English;
     inputs.Clear();
     while(Controls.Count>0)Controls[0].Dispose();
     DrawView();
     if(!setup&&report.Count>0)ShowState(report);
     if(reuse!=null){reuse.Checked=used;login.Checked=auto;}
     if(import!=null){import.Checked=migrate;start.Checked=launch;old.Text=path;}
     language.Focus();
   }finally{ResumeLayout(true);}
 }
 void DrawView(){
   Text=setup?App.T("安装 DexGraft","Install DexGraft"):App.T("DexGraft 维护中心","DexGraft Maintenance");
   var brandImage=Icon.ToBitmap();
   var mark=At(new PictureBox{Image=brandImage,SizeMode=PictureBoxSizeMode.Zoom,TabStop=false},30,13,28,28);
   mark.Disposed+=delegate{brandImage.Dispose();};
   L("DexGraft",63,11,98,31,12,true,accent);
   language=B(App.T("English","简体中文"),166,9,105,SwitchLanguage);
   language.Height=D(30);
   language.AccessibleName=App.T("切换至 English (Ctrl+L)","Switch to 简体中文 (Ctrl+L)");
   L("Windows x64   ·   "+App.Revision,285,14,389,27,9,false,soft).TextAlign=ContentAlignment.MiddleRight;
   headline=L(setup?App.T("安装桌面增强工具","Install desktop enhancements"):App.T("维护与更新","Maintenance"),28,41,645,42,19,true);
   info=L("",30,83,646,22,9.5f,false,soft);info.AutoEllipsis=true;
   L(App.T("此版本未签名，未启用生产更新，尚未完成真机验收。",
           "Unsigned build. Production updates are off. Desktop acceptance testing is incomplete."),30,105,646,22,9,false,accent);
   Rule(128);
   progress=L("",30,500,644,43,9.5f,false,soft);progress.AccessibleRole=AccessibleRole.StatusBar;progress.AutoEllipsis=true;
#if SETUP && DEXGRAFT_REVIEW
   if(transition!=""){SwitchView();return;}
#endif
   if(setup)SetupView();else ToolsView();
 }
 async void Run(string label,Func<Data> job,Action<Data> finish){
   if(busy||preview)return;busy=true;status=label+"  ";progress.Text=status;timer.Start();
   foreach(var c in inputs)c.Enabled=false;
   Data result=null;Exception failed=null;
   try{result=await Task.Run(job);}catch(Exception e){failed=e;}
   finally{timer.Stop();busy=false;foreach(var c in inputs)c.Enabled=true;}
   if(failed!=null){
     progress.Text=App.Explain(failed.Message);
     if(transition=="recover")MessageBox.Show(this,App.Explain("SWITCH_RECOVERY")+"\n\n"+progress.Text,Text,MessageBoxButtons.OK,MessageBoxIcon.Warning);
     else App.Error(failed);
     return;
   }
   try{finish(result);}catch(Exception e){App.Error(e);}
 }
 bool Ask(string s){return MessageBox.Show(this,s,Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes;}
#if SETUP && DEXGRAFT_REVIEW
 void RecoveryView(){
   headline.Text=App.T("继续中断的版本切换","Resume an interrupted switch");
   info.Text=App.T("等任务完成，完全退出客户端、托盘和维护中心。","Finish tasks, then quit the app, its tray icon and Maintenance.");
   L(App.T("先核对，再继续","Verify before continuing"),30,143,644,32,11,true);
   L(App.T("安装器会核对本批记录、两个目录、登记、运行锁和快捷方式。\n一致时继续上次选择的切换，或完成已回退操作的清理。不会启动客户端。",
     "Setup checks the record, both folders, registration, locks and shortcuts.\nIt resumes the chosen switch or finishes rollback cleanup. The app stays closed."),30,180,644,64,9.5f);
   Rule(250);
   L(App.T("数据和安全模式","Data and safe mode"),30,267,644,32,11,true,accent);
   L(App.T("切换保留普通偏好和入口，重置缓存、更新选项和隐私选择。回退时使用安全模式。\n无法核实时，保留所有目录、切换记录和锁。不要合并、手动删除或重装。",
     "Switching keeps preferences and shortcuts. Caches, update settings and privacy\nchoices reset. Downgrades start in safe mode. If verification fails, keep folders,\nrecords and locks. Do not merge folders, delete files or reinstall."),30,304,644,115,9.5f);
   B(App.T("取消","Cancel"),30,458,110,Close);
   B(App.T("核验并继续","Verify and resume"),456,458,218,delegate{
     if(!Ask(App.T("按原记录继续切换或清理？R1 没有新版隐私控制，解除安全模式前请核对读取和联网范围。",
                   "Resume the recorded switch or cleanup? R1 lacks the new privacy controls. Review access and network use before leaving safe mode.")))return;
     Run(App.T("正在核验安装和切换记录","Checking installation and switch record"),
       ()=>new Data{{"result",App.RecoverSwitch()}},d=>{
         string outcome=d.Get("result");
         MessageBox.Show(this,outcome=="down"?App.T("已回退，安全模式已开启。","Downgrade complete. Safe mode is on."):
           outcome=="up"?App.T("升级已完成。首次进入时请确认隐私选项。","Upgrade complete. Choose privacy settings on first use."):
           outcome=="prepared"?App.T("原安装未变。准备阶段已中止，请保留未核实的临时文件。需要切换时可重新打开安装器。","Your installation is unchanged. Preparation stopped. Keep unverified temporary files. Reopen setup to start a new switch."):
           outcome=="reverted"?App.T("已完成回退清理，保留原安装。","Rollback cleanup complete. The original installation remains."):
           App.T("没有待恢复的切换。","No pending switch."),Text);
         Close();
       });
   },true);
   progress.Text=App.T("只使用发起本次切换的完整安装器。","Use the same full installer that started this switch.");
 }
 void SwitchView(){
   if(transition=="recover"){RecoveryView();return;}
   bool down=transition=="current";
   headline.Text=down?App.T("此版本已安装","This build is installed"):transition=="beta"?
     App.T("从 v1.0.0-beta 升级","Upgrade from v1.0.0-beta"):App.T("从 0.15.0 R1 升级","Upgrade from 0.15.0 R1");
   info.Text=App.T("将完整切换程序版本。请先结束任务，完全退出官方客户端、托盘及维护中心。",
                   "Finish tasks and quit the app, its tray icon and Maintenance before switching.");
   L(App.T("切换后保留的内容","What stays"),30,142,640,30,11,true);
   L(App.T("校验并重建普通偏好，保留原有快捷方式和备份。不会自动启动客户端。\n安装目录、快捷方式所有权和卸载入口保持不变。",
           "General preferences are validated and rebuilt. Shortcuts and backups stay in place.\nThe app stays closed. The installation and uninstall paths stay the same."),30,178,644,54,9.5f,false,ink);
   Rule(250);
   L(App.T("隐私与数据","Privacy and data"),30,267,640,30,11,true,accent);
   L(App.T("不会保留概览、价格、汇率缓存或隐私选择。软件更新选项将重置。",
           "Overview, price and exchange caches, privacy choices and update options are reset."),30,302,644,38,9.5f,false,ink);
   L(down?App.T("请选择原版 R1 或 v1.0.0-beta 便携 ZIP。回退后进入安全模式。R1 不提供首次授权控制，\n退出安全模式后可能读取跨账号日志并联网更新价格。",
                "Choose the original R1 or v1.0.0-beta portable ZIP. Both start in safe mode.\nR1 has no privacy controls. Leaving safe mode in R1 may read logs across\naccounts and fetch prices online."):
          App.T("本次使用完整安装包，不能用于修复 R1。首次使用时需要重新选择隐私选项。\n增强启动会开放本机调试端口，其他本机程序可能读取或控制页面。",
                "This is a full installation. Use the R1 installer to repair R1. Review privacy on first use.\nEnhanced startup opens a local debugging port. Local apps may control the page."),
     30,347,644,78,9.5f,false,ink);
   B(App.T("取消","Cancel"),30,458,110,Close);
   if(down)B(App.T("打开维护中心","Maintenance"),495,458,179,delegate{
     if(App.ExistingSetup()!="current")throw new Exception("PREVIEW_CONFLICT");
     App.Open(Path.Combine(App.Target,"Maintenance.exe"),"");Close();
   },true);
   B(down?App.T("选择 ZIP 并回退","Restore from ZIP"):App.T("升级至公开测试版","Upgrade to public beta"),down?271:459,458,215,delegate{
     string zip=null;
     if(down){
       using(var dialog=new OpenFileDialog{Title=App.T("选择原版 R1 或 v1.0.0-beta 便携包","Choose the original R1 or v1.0.0-beta portable ZIP"),Filter="ZIP (*.zip)|*.zip",CheckFileExists=true,RestoreDirectory=true}){
         if(dialog.ShowDialog(this)!=DialogResult.OK)return;
         zip=dialog.FileName;
       }
     }
     if(!Ask(down?App.T("确认回退到所选版本并开启安全模式？缓存、隐私选择及更新选项将清除。","Restore the selected version in safe mode and clear caches, privacy choices and update options?"):
                  App.T("确认升级到公开测试版并清除缓存、隐私选择及更新选项？","Upgrade to the public beta and clear caches, privacy choices and update options?")))return;
     Run(App.T("正在校验并切换完整安装","Verifying and switching installations"),delegate{App.SwitchInstall(zip);return new Data();},d=>{
       MessageBox.Show(this,down?App.T("已回退，安全模式已开启。退出安全模式前请核对旧版数据访问范围。","Downgrade complete. Review data access before leaving safe mode."):
         App.T("升级完成。若已开启安全模式，请在客户端完全退出后从维护中心解除。首次进入 DexGraft 时请确认隐私选项。","Upgrade complete. If safe mode was on, fully quit the client and leave safe mode in Maintenance. Review privacy options when you first open DexGraft."),Text);
       Close();
     });
   },!down);
   progress.Text=App.T("仅限匹配的原版文件。无法通过校验时保留现有安装。","Only exact builds are supported. Verification failures leave the existing installation intact.");
 }
#endif
 void SetupView(){
   info.Text=App.T("仅为当前用户安装。兼容入口仍名为 Codex Powertools。","For this Windows user only. Shortcuts keep the name Codex Powertools.");
   L(App.T("启动选项","Startup options"),30,141,600,25,10,true);
   reuse=C(App.T("沿用已有的 ChatGPT 或 Codex 桌面图标，先备份原链接","Reuse existing ChatGPT or Codex desktop shortcuts after backing them up"),30,173,645,false);
   login=C(App.T("登录 Windows 后自动启动增强版","Start enhancements at Windows sign-in"),30,204,330,false);
   start=C(App.T("安装后启动增强版","Start after installation"),380,204,275,false);
   import=C(App.T("仅导入旧版偏好，不迁移缓存或隐私选择，保留原文件","Import general preferences only. Keep originals and skip caches and privacy choices."),30,236,640,false);
   old=At(new TextBox{TabIndex=inputs.Count,AccessibleName=App.T("旧版程序目录","Previous installation folder"),ReadOnly=true,Font=F(9.5f,false),BorderStyle=BorderStyle.FixedSingle,BackColor=paper},30,277,527,30);
   inputs.Add(old);
   B(App.T("选择旧目录","Browse"),566,271,108,delegate{
     using(var box=new FolderBrowserDialog{Description=App.T("请选择包含 .runtime 的旧版 Codex Powertools 文件夹","Choose the old Codex Powertools folder containing .runtime"),ShowNewFolderButton=false}){
       if(box.ShowDialog(this)==DialogResult.OK){old.Text=box.SelectedPath;import.Checked=true;}
     }
   });
   Rule(324);
   L(App.T("增强启动会开放本机调试端口（CDP）","Enhanced startup opens a local debugging port (CDP)"),30,337,640,25,10,true,accent);
   L(App.T("同机程序可能读取或控制页面，请仅在可信设备上使用。\n停止统计不会关闭端口，需完全退出官方客户端及托盘。","Local apps can read or control the page. Use only on a trusted device.\nTo close the port, fully quit the app and tray icon. Pausing statistics leaves it open."),30,365,644,46,9.5f,false,ink);
   L(App.T("本地日志可能含对话正文，统计可能跨账号。请先阅读 PRIVACY.md。","Logs may include chats. Totals can span accounts. Read PRIVACY.md first."),30,412,640,30,9.5f,false,soft);
   B(App.T("取消","Cancel"),405,458,110,Close);
   install=B(App.T("安装到当前用户","Install for me"),525,458,149,StartInstall,true);
   progress.Text=App.T("程序位置     %LOCALAPPDATA%\\CodexPowertools","Location     %LOCALAPPDATA%\\CodexPowertools");
 }
 void Detect(){
   // No production action during preview or the unattended package self-test.
   var script=Path.Combine(Path.GetTempPath(),"pt-scan-"+Guid.NewGuid().ToString("N")+".ps1");
   Run(App.T("正在识别旧版入口","Looking for earlier shortcuts"),delegate{
     try{
       using(var s=System.Reflection.Assembly.GetExecutingAssembly().GetManifestResourceStream("links")){
         if(s==null)return new Data();
         using(var f=new FileStream(script,FileMode.CreateNew))s.CopyTo(f);
       }
       var bin=Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe");
       var p=new System.Diagnostics.ProcessStartInfo(bin,"-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "+App.Quote(script)+" -Mode legacy"){
         CreateNoWindow=true,UseShellExecute=false,RedirectStandardOutput=true,StandardOutputEncoding=System.Text.Encoding.UTF8};
       using(var job=System.Diagnostics.Process.Start(p)){
         var result=job.StandardOutput.ReadToEndAsync();if(!job.WaitForExit(8000))return new Data();
         return new System.Web.Script.Serialization.JavaScriptSerializer().Deserialize<Data>(result.Result)??new Data();
       }
     }catch{return new Data();}finally{try{File.Delete(script);}catch{}}
   },d=>{old.Text=d.Get("legacy");progress.Text=old.Text!=""?App.T("已识别旧版。可选择导入普通偏好，首次使用时请重新选择隐私选项。","Previous version found. Import preferences if desired. Review privacy options on first use."):App.T("程序位置     %LOCALAPPDATA%\\CodexPowertools","Location     %LOCALAPPDATA%\\CodexPowertools");});
 }
 void StartInstall(){
   if(import.Checked&&old.Text==""){progress.Text=App.T("请先选择旧版程序目录。","Choose the previous installation folder first.");return;}
   bool use=reuse.Checked,auto=login.Checked,launch=start.Checked;string legacy=import.Checked?old.Text:"";
   Run(App.T("正在检查官方客户端、安装运行环境和配置入口","Checking the desktop app, installing the runtime and setting up shortcuts"),()=>new Data{{"summary",App.Install(use,auto,legacy)}},d=>{
     progress.Text=d.Get("summary");headline.Text=App.T("安装完成","Installation complete");
     foreach(var c in inputs)c.Enabled=false;
     info.Text=App.T("请等任务完成并完全退出客户端和托盘，再从兼容入口 Codex Powertools 启动。","Quit the app and tray icon after tasks finish. Then start Codex Powertools.");
     install.Text=App.T("完成","Done");install.Visible=false;
     B(App.T("完成","Done"),525,458,149,Close,true);
     B(App.T("维护与更新","Maintenance"),405,458,110,delegate{App.Open(Path.Combine(App.Target,"Maintenance.exe"),"");});
     if(launch)App.Open(Path.Combine(App.Target,"Launcher.exe"),"");
   });
 }
 void ToolsView(){
   info.Text=App.T("检查 Windows 客户端、增强组件和本地入口。更新与回退均在下次完全启动时生效。","Check the app and shortcuts. Updates and rollbacks apply after a full restart.");
   string[] names={App.T("官方客户端","Desktop app"),App.T("后台连接","Connection"),App.T("挂载区域","Attached to"),App.T("启动入口","Shortcuts"),App.T("生效适配器","Active adapter"),App.T("待启用适配器","Queued adapter")};
   for(int i=0;i<6;i++){
     int x=30+i%3*217,y=143+i/3*70;
     L(names[i],x,y,207,22,9,false,soft);stats[i]=L(App.T("检测中","Checking"),x,y+21,211,33,i==3?10:11,true);
     stats[i].AutoEllipsis=true;
   }
   Rule(282);
   reuse=C(App.T("沿用原桌面图标","Reuse desktop icons"),30,291,178,false);login=C(App.T("登录时启动","Start at sign-in"),216,291,160,false);
   apply=B(App.T("保存入口","Save shortcuts"),398,288,126,SaveLinks);restore=B(App.T("还原原图标","Restore icons"),534,288,140,RestoreLinks);
   B(App.T("重新检测","Refresh"),30,340,144,()=>RefreshState());fix=B(App.T("修复启动","Repair startup"),184,340,145,delegate{
     if(report.Yes("updateRestart"))Run(App.T("正在重新检测","Checking again"),()=>App.Call(App.Here,"retry"),d=>RefreshState());
     else Do("repair",App.T("检查启动文件与入口","Checking startup files and shortcuts"));
   });
   B(App.T("复制诊断","Copy diagnostics"),339,340,156,delegate{if(report.Get("diagnostics")!=""){Clipboard.SetText(report.Get("diagnostics"));progress.Text=App.T("已复制脱敏诊断，只包含状态、数量、版本与错误代码。","Copied safe diagnostics. Only status, counts, versions and error codes are included.");}});
   B(App.T("检查更新","Check for updates"),505,340,169,Check,true);
   guard=B(App.T("安全模式","Safe mode"),30,388,144,Safe);B(App.T("普通启动","Start normally"),184,388,145,delegate{App.Open(Path.Combine(App.Here,"Launcher.exe"),"--plain");});
   undo=B(App.T("回退上一版","Roll back"),339,388,156,Rollback);del=B(App.T("卸载与恢复","Uninstall"),505,388,169,Uninstall);
   Rule(444);
   L(App.T("旧版兼容入口仍名为 Codex Powertools，任务栏固定需手动确认。","Shortcuts keep the name Codex Powertools. Check taskbar pins manually."),30,448,646,24,9.5f,false,soft);
   L(App.T("增强启动会开放本机调试端口。其他本机程序可能控制页面，完全退出客户端和托盘后才关闭。","Local apps may control the page via CDP. Fully quit the app and tray icon to close the port."),30,472,646,25,9,false,accent);
   if(preview)ShowState(new Data{{"active","0.15.0"},{"adapter","0.15.0"},{"node","24.19.0"},{"capable",true},{"connected",true},{"composer",true},{"sidebar",true},{"hostVersion","26.1209.4107.0"},{"integrity","OK"},{"managed",4},{"missing",0}});
 }
 void RefreshState(bool deleting=false){
   Run(App.T("正在检测","Checking status"),()=>App.Call(App.Here,"diagnose"),d=>{ShowState(d);if(deleting)Uninstall();});
 }
 void ShowState(Data d){
   report=d;reuse.Checked=d.Yes("reuse");login.Checked=d.Yes("login");
   stats[0].Text=d.Yes("capable")?d.Get("hostVersion"):App.T("未确认兼容","Unverified");
   stats[1].Text=d.Get("lockError")!=""?App.T("运行锁异常","Check locks"):d.Yes("connected")?App.T("已验证连接","Verified"):d.Yes("safe")?App.T("安全模式","Safe mode"):d.Yes("stale")?App.T("有残留运行锁","Stale lock"):d.Yes("running")?App.T("未确认挂载","Unconfirmed"):App.T("未运行","Stopped");
   if(d.Yes("updateRestart"))stats[1].Text=App.T("更新后未连接","Update disconnected");
   fix.Text=d.Yes("updateRestart")?App.T("恢复增强","Reconnect"):App.T("修复启动","Repair startup");
   stats[2].Text=d.Yes("composer")?(d.Yes("sidebar")?App.T("输入框和侧栏","Composer + sidebar"):App.T("仅输入框","Composer only")):d.Yes("sidebar")?App.T("仅侧栏","Sidebar only"):App.T("未挂载","Detached");
   stats[3].Text=d.Get("linksError")!=""?App.T("检测失败","Check failed"):d.Get("managed")+App.T(" 个已管理 / "," managed / ")+d.Get("missing")+App.T(" 个缺失"," missing");
   stats[4].Text=d.Get("active");stats[5].Text=d.Get("pending")!=""?d.Get("pending"):App.T("无","None");
   guard.Text=d.Yes("safe")?App.T("退出安全模式","Exit safe mode"):App.T("安全模式","Safe mode");
   var codes=new[]{"hostError","linksError","failed","last","integrity"}.Select(k=>d.Get(k)).Where(x=>x!=""&&x!="OK"&&x!="BOOT_OK");
   progress.Text=codes.Any()?String.Join("  ·  ",codes):App.T("检查完成    ·    Node.js ","Checked    ·    Node.js ")+d.Get("node")+App.T("    ·    本次诊断不含对话正文","    ·    Diagnostics exclude chat content");
   if(d.Yes("updateRestart")&&!codes.Any())progress.Text=App.T("Codex 更新后以普通模式重启。等任务完成，从托盘完全退出 Codex，再点「恢复增强」。","Codex reopened after an update. Finish tasks, quit Codex from the tray, then choose Reconnect.");
   if(d.Get("changed")!=""&&d.Get("changed")!="0")progress.Text=App.T("有被用户修改的快捷方式，未覆盖。请核对备份。","Some shortcuts were edited and left intact. Check the backup.");
   if(d.Yes("stale"))progress.Text=App.T("完全退出客户端和托盘后，选择「修复启动」。不要手动删除锁。","Quit the app and tray, then use Repair startup. Keep the lock files.");
   if(d.Get("lockError")!="")progress.Text=App.T("保留锁和目录。若切换中断，请关闭此窗口，重开同批完整安装器。","Keep locks and folders. For interrupted switches close this window and reopen the same installer.");
   info.Text=App.T("正在运行  ","Running  ")+(d.Get("adapter")==""?App.T("无","None"):d.Get("adapter"))+App.T("      已安装  ","      Installed  ")+(d.Get("pending")!=""?d.Get("pending"):d.Get("active"))+App.T("      已下载  ","      Downloaded  ")+(d.Get("downloaded")==""?App.T("无","None"):d.Get("downloaded"));
 }
 void Do(string cmd,string note,params string[] args){
   Run(note,()=>App.Call(App.Here,cmd,args),d=>RefreshState());
 }
 void SaveLinks(){
   if(reuse.Checked&&!report.Yes("reuse")&&!Ask(App.T("将备份并调整可识别的桌面链接，以后点击这些图标会启动增强版。继续吗？","Back up and redirect supported desktop shortcuts to start the enhanced app?")))return;
   Do("apply",App.T("正在保存快捷方式","Saving shortcuts"),reuse.Checked?"1":"0",login.Checked?"1":"0");
 }
 void RestoreLinks(){if(Ask(App.T("恢复原图标，同时移除增强版桌面、开始菜单和登录启动入口？","Restore original icons and remove the enhanced desktop, Start menu and sign-in shortcuts?")))Do("restore",App.T("正在恢复快捷方式","Restoring shortcuts"));}
 void Safe(){if(report.Yes("safe"))Do("enable",App.T("正在解除安全模式","Leaving safe mode"));else if(Ask(App.T("停止增强并切换到普通启动？已打开的调试端口需完全退出官方客户端才关闭。","Stop enhancements and use normal startup? Fully quit the app to close any open debugging port.")))Do("safe",App.T("正在请求移除增强组件","Requesting removal of enhancements"));}
 void Rollback(){
   string v=report.Get("previous");if(v==""){progress.Text=App.T("尚无已保留的上一版适配器。","No previous adapter is available for rollback.");return;}
   if(Ask(App.T("将于下一次完全启动时恢复 ","On the next full restart, restore ")+v+App.T("。继续吗？",". Continue?")))Do("rollback",App.T("正在校验上一版本","Verifying previous version"),v);
 }
 void Check(){
   Run(App.T("正在检查版本","Checking version"),()=>App.Call(App.Here,"check"),d=>{
     if(d.Get("pending")!=""){progress.Text=App.T("已排入下次启动  ","Queued for the next start  ")+d.Get("pending");return;}
     if(d.Get("downloaded")!=""&&Ask(App.T("启用已下载的 ","Enable downloaded version ")+d.Get("downloaded")+App.T("？下次完全启动时生效。"," on the next full restart?"))){Do("install",App.T("正在校验更新","Verifying update"),d.Get("downloaded"));return;}
     if(d.Get("status")=="unconfigured"){progress.Text=App.T("尚未配置正式发布仓库和公钥，本次未联网。","No release repository or public key is configured. No network request was made.");return;}
     if(!d.Yes("available")){progress.Text=d.Get("status")=="no-release"?App.T("此渠道尚未发布版本。","No releases on this channel yet."):App.T("当前已是最新版本。","You are up to date.");return;}
     var latest=d.Get("latest");string log=d.Get("notes");if(log.Length>440)log=log.Substring(0,440)+"…";
     if(Ask(App.T("下载并验证 ","Download and verify ")+latest+App.T("，于下次完全启动时生效？\n\n"," for the next full restart?\n\n")+log))
       Run(App.T("正在下载和验证","Downloading and verifying"),delegate{var a=App.Call(App.Here,"download",latest);if(a.Get("downloaded")!=latest)throw new Exception("UPDATE_CHANGED");return App.Call(App.Here,"install",latest);},a=>RefreshState());
   });
 }
 void Uninstall(){
   if(!App.Same(App.Here,App.Target)||!File.Exists(Path.Combine(App.Here,"installed.flag"))){
     if(Ask(App.T("这是便携副本。还原由此副本创建的入口吗？完全退出后可自行移除解压目录。","This is a portable copy. Restore its shortcuts? Once fully closed, its folder can be removed.")))Do("restore",App.T("正在还原入口","Restoring shortcuts"));return;
   }
   var answer=MessageBox.Show(this,App.T("卸载会恢复图标并移除程序。是否保留普通偏好？\n\n是    保留普通偏好，删除缓存和隐私选择\n否    同时清除全部插件设置\n取消    返回维护中心","Uninstall and restore original shortcuts. Keep general preferences?\n\nYes    Keep general preferences and remove caches and privacy choices\nNo    Remove all add-on settings as well\nCancel    Return to Maintenance"),Text,MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button3);
   if(answer==DialogResult.Cancel)return;
   Run(App.T("检查退出状态并恢复入口","Checking for active tasks and restoring shortcuts"),delegate{App.Remove(answer==DialogResult.No);return new Data();},d=>Close());
 }
}
}
