using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Data=System.Collections.Generic.Dictionary<string,object>;
namespace Powertools {
class Center:Form {
 Color ink,soft,accent,line,paper,surface,brand,caution,amber,danger,dangerFill,dangerLine,warningLine;
 Color ok,hover,primaryHover,dangerHover;
 enum ActionTone { Normal, Soft, Primary, Caution, Danger }
 // Bounds, stroke and corner radius are in device pixels. Callers clear
 // the outside before painting so the rectangular background cannot bleed.
 static void Tile(Graphics g,Rectangle box,int radius,int stroke,Color fill,Color edge){
   float inset=(stroke-1)/2f;
   float x=box.Left+inset,y=box.Top+inset,right=box.Right-1-inset,bottom=box.Bottom-1-inset;
   int diameter=2*radius;
   using(var path=new GraphicsPath())
   using(var brush=new SolidBrush(fill))
   using(var pen=new Pen(edge,stroke)){
     path.AddArc(x,y,diameter,diameter,180,90);
     path.AddArc(right-diameter,y,diameter,diameter,270,90);
     path.AddArc(right-diameter,bottom-diameter,diameter,diameter,0,90);
     path.AddArc(x,bottom-diameter,diameter,diameter,90,90);
     path.CloseFigure();
     g.SmoothingMode=SmoothingMode.AntiAlias;
     g.FillPath(brush,path);
     g.DrawPath(pen,path);
   }
 }
 // Keep the framework button's activation, accessibility and tab behavior.
 sealed class ActionButton:Button {
   readonly Center owner;
   bool over,space;
   internal bool? Expanded;
   internal ActionButton(Center view){owner=view;DoubleBuffered=true;}
   protected override void OnMouseEnter(EventArgs e){over=true;base.OnMouseEnter(e);Invalidate();}
   protected override void OnMouseLeave(EventArgs e){over=false;base.OnMouseLeave(e);Invalidate();}
   protected override void OnKeyDown(KeyEventArgs e){if(e.KeyCode==Keys.Space)space=true;base.OnKeyDown(e);Invalidate();}
   protected override void OnKeyUp(KeyEventArgs e){if(e.KeyCode==Keys.Space)space=false;base.OnKeyUp(e);Invalidate();}
   protected override void OnLostFocus(EventArgs e){space=false;base.OnLostFocus(e);Invalidate();}
   protected override void OnPaint(PaintEventArgs e){
     if(SystemInformation.HighContrast){base.OnPaint(e);return;}
     var g=e.Graphics;
     var stroke=owner.Stroke;
     bool primary=Tag is ActionTone&&(ActionTone)Tag==ActionTone.Primary;
     bool pressed=space||(over&&Capture&&(MouseButtons&MouseButtons.Left)!=0);
     Color fill=!Enabled?owner.paper:pressed?FlatAppearance.MouseDownBackColor:over?FlatAppearance.MouseOverBackColor:BackColor;
     Color text=Enabled?ForeColor:owner.soft;
     Color edge=!Enabled?owner.line:Focused&&!primary?owner.brand:FlatAppearance.BorderColor;
     g.Clear(Parent==null?owner.surface:Parent.BackColor);
     Tile(g,ClientRectangle,owner.D(7),stroke,fill,edge);
     if(Focused&&Enabled){
       int inset=owner.D(3);
       Tile(g,Rectangle.Inflate(ClientRectangle,-inset,-inset),owner.D(4),stroke,fill,primary?Color.White:owner.brand);
     }
     var area=ClientRectangle;
     if(Expanded.HasValue){
       int x=Width-owner.D(15),mid=Height/2,dy=owner.D(2)*(Expanded.Value?-1:1);
       using(var pen=new Pen(text,1.5f*owner.zoom)){
         pen.StartCap=pen.EndCap=LineCap.Round;pen.LineJoin=LineJoin.Round;
         g.DrawLines(pen,new[]{new Point(x-owner.D(4),mid-dy),new Point(x,mid+dy),new Point(x+owner.D(4),mid-dy)});
       }
       area.Width-=owner.D(17);
     }
     if(pressed&&Enabled)area.Y+=stroke;
     TextRenderer.DrawText(g,Text,Font,area,text,TextFormatFlags.NoPadding|TextFormatFlags.NoPrefix|
       TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine);
   }
 }
 sealed class OptionCheck:CheckBox {
   readonly Center owner;
   internal OptionCheck(Center view){owner=view;DoubleBuffered=true;}
   protected override void OnPaint(PaintEventArgs e){
     if(SystemInformation.HighContrast){base.OnPaint(e);return;}
     var g=e.Graphics;
     int size=owner.D(16),top=(Height-size)/2;
     var box=new Rectangle(owner.D(3),top,size,size);
     g.Clear(owner.surface);
     Color edge=!Enabled?owner.line:Checked?owner.accent:owner.soft;
     if(Focused){
       var ring=Rectangle.Inflate(box,owner.D(3),owner.D(3));
       Tile(g,ring,owner.D(6),owner.Stroke,owner.surface,owner.brand);
     }
     Tile(g,box,owner.D(4),owner.Stroke,Checked?edge:owner.surface,edge);
     if(Checked){
       using(var pen=new Pen(Enabled?Color.White:owner.soft,1.8f*owner.zoom)){
         pen.StartCap=pen.EndCap=LineCap.Round;pen.LineJoin=LineJoin.Round;
         g.DrawLines(pen,new[]{new Point(owner.D(7),top+owner.D(8)),new Point(owner.D(10),top+owner.D(11)),
           new Point(owner.D(15),top+owner.D(5))});
       }
     }
     var area=new Rectangle(owner.D(24),0,Width-owner.D(24),Height);
     TextRenderer.DrawText(g,Text,Font,area,Enabled?ForeColor:owner.soft,TextFormatFlags.NoPrefix|
       TextFormatFlags.NoPadding|TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine);
   }
 }
 void Disclosure(Button button,bool open,string name){
   ((ActionButton)button).Expanded=open;
   button.Text=name;
   button.AccessibleDescription=open?App.T("按 Esc 收起","Press Esc to collapse"):null;
   button.Invalidate();
 }
 void Style(Button b,ActionTone tone){
   b.Tag=tone;
   bool primary=tone==ActionTone.Primary,warn=tone==ActionTone.Caution,delete=tone==ActionTone.Danger;
   b.Font=F(9.6f,primary);
   if(contrast){
     b.FlatStyle=FlatStyle.System;b.BackColor=SystemColors.Control;b.ForeColor=SystemColors.ControlText;
     return;
   }
   b.FlatStyle=FlatStyle.Flat;
   b.ForeColor=primary?Color.White:warn?caution:delete?danger:ink;
   b.BackColor=primary?accent:delete?dangerFill:tone==ActionTone.Soft?paper:surface;
   b.FlatAppearance.BorderColor=primary?accent:warn?warningLine:delete?dangerLine:line;
   b.FlatAppearance.MouseOverBackColor=primary?primaryHover:warn?amber:delete?dangerHover:hover;
   Color over=b.FlatAppearance.MouseOverBackColor;
   b.FlatAppearance.MouseDownBackColor=Color.FromArgb(over.R*94/100,over.G*94/100,over.B*94/100);
   b.Invalidate();
 }
 bool dark,contrast;
 readonly Dictionary<Control,Tuple<Color,Color>> regularColors=new Dictionary<Control,Tuple<Color,Color>>();
 void Contrast(bool enabled){
   contrast=enabled;
   BackColor=enabled?SystemColors.Window:surface;
   foreach(var c in ViewControls()){
     if(c is Button){Style((Button)c,(ActionTone)c.Tag);continue;}
     if(enabled){
       regularColors[c]=Tuple.Create(c.ForeColor,c.BackColor);
       c.ForeColor=SystemColors.WindowText;
       c.BackColor=c.BackColor==line?SystemColors.WindowText:SystemColors.Window;
     }else{
       Tuple<Color,Color> original;
       if(regularColors.TryGetValue(c,out original)){c.ForeColor=original.Item1;c.BackColor=original.Item2;}
     }
     c.Invalidate();
   }
   if(!enabled)regularColors.Clear();
 }
 bool SystemFrame(Control c,Graphics g){
   if(!contrast)return false;
   g.Clear(SystemColors.Window);
   ControlPaint.DrawBorder(g,c.ClientRectangle,c.ContainsFocus?SystemColors.Highlight:SystemColors.WindowText,ButtonBorderStyle.Solid);
   return true;
 }
 IEnumerable<Control> ViewControls(){
   foreach(Control control in Controls){
     yield return control;
     foreach(Control child in control.Controls)yield return child;
   }
 }
 // Recolor in place on a Windows theme change. Keep edits, focus, disabled
 // controls and the progress timer intact throughout a running operation.
 void Palette(bool night){
   var colors=new Dictionary<Color,Color>();
   Func<Color,int,int,Color> tone=(old,light,deep)=>{
     int rgb=night?deep:light;
     Color next=Color.FromArgb(255,rgb>>16,(rgb>>8)&255,rgb&255);
     colors[old]=next;return next;
   };
   ink=tone(ink,0x191a1d,0xf2f2f3);
   soft=tone(soft,0x535660,0xbfc0c5);
   accent=tone(accent,0x4941b9,0x6055c8);
   brand=tone(brand,0x5146b8,0xa89eff);
   ok=tone(ok,0x187451,0x5cdda8);
   hover=tone(hover,0xeaeaf0,0x323338);
   primaryHover=tone(primaryHover,0x39319c,0x685cca);
   dangerHover=tone(dangerHover,0xfbe2e5,0x502333);
   surface=tone(surface,0xffffff,0x191a1d);
   paper=tone(paper,0xf4f5f7,0x242529);
   line=tone(line,0xd9dadd,0x44454c);
   caution=tone(caution,0x713f12,0xfbbf24);
   amber=tone(amber,0xfff8eb,0x31291f);
   danger=tone(danger,0x962630,0xffa9ad);
   dangerFill=tone(dangerFill,0xfff3f4,0x391d27);
   dangerLine=tone(dangerLine,0xe5b5b8,0xa85868);
   warningLine=tone(warningLine,0xe3cea3,0x8e6e36);
   dark=night;
   BackColor=surface;
   Color value;
   foreach(Control c in ViewControls()){
     var button=c as Button;
     if(button!=null){Style(button,(ActionTone)button.Tag);continue;}
     if(colors.TryGetValue(c.ForeColor,out value))c.ForeColor=value;
     if(colors.TryGetValue(c.BackColor,out value))c.BackColor=value;
   }
   if(IsHandleCreated)App.ThemeTitle(Handle,dark);
 }
 bool busy,setup,preview,remove;
 string transition;
 Button language;
 List<Control> inputs=new List<Control>();
 Label info,progress,headline;
 ProgressBar transferBar;
 Button cancelDownload;
 System.Threading.CancellationTokenSource transfer;
 CheckBox reuse,login,import,start;
 Button install,restore,fix,apply,undo,guard,del,updates,manage,copy;
 Label shortcutHelp,diagnosticSummary;
 string diagnosticText="";
 Button diagnosticToggle,cancelRemoval,keepRemoval,purgeRemoval;
 bool managing,detailsOpen,removalOpen,savedReuse,savedLogin;
#if SETUP && DEXGRAFT_REVIEW
 Label supportedVersions,versionHint;
 Button versionsToggle;
 bool versionsOpen;
#endif
 Button customize,browse;
 Control[] setupOptions;
 Panel setupIntro;
 Label optionSummary;
 bool expanded,scanned;
 TextBox old;
 Data report=new Data();
 Label[] stats=new Label[6];
 System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer();
 int dots;
 string status="";
 float zoom=1;
 readonly string face=ChooseFace();
 readonly List<Action> layoutSteps=new List<Action>();
 Dictionary<Tuple<float,bool>,Font> fonts=new Dictionary<Tuple<float,bool>,Font>();
 Icon appIcon;
 PictureBox mark;
 bool changingDpi;
 static string ChooseFace(){
   using(var system=SystemFonts.MessageBoxFont)return FirstFace(system.Name,"Segoe UI","Microsoft YaHei UI");
 }
 static string FirstFace(params string[] names){
   foreach(string name in names){
     try{
       using(var family=new FontFamily(name)){
         if(family.IsStyleAvailable(FontStyle.Regular)&&family.IsStyleAvailable(FontStyle.Bold))return family.Name;
       }
     }catch(ArgumentException){} // Missing family on this installation.
   }
   using(var fallback=FontFamily.GenericSansSerif)return fallback.Name;
 }
 int D(int v){return (int)Math.Round(v*zoom);}
 int Stroke {get{return Math.Max(1,(int)zoom);}}
 void ScaleMark(){
   var previous=appIcon;
   Icon=appIcon=App.LoadMark(D(32));
   if(previous!=null)previous.Dispose();
   if(mark!=null&&!mark.IsDisposed){
     var oldImage=mark.Image;
     mark.Image=appIcon.ToBitmap();
     if(oldImage!=null)oldImage.Dispose();
   }
 }
 Font F(float size,bool bold){
   var key=Tuple.Create(size,bold);
   Font value;
   if(!fonts.TryGetValue(key,out value))
     fonts[key]=value=new Font(face,size*zoom*96f/72f,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);
   return value;
 }
 T At<T>(T c,int x,int y,int w,int h,Control parent=null)where T:Control{
   // Retain logical units, never re-scale a rounded pixel rectangle. Keep
   // controls in place during an async operation or while editing options.
   var spec=fonts.FirstOrDefault(pair=>ReferenceEquals(pair.Value,c.Font)).Key;
   layoutSteps.Add(delegate{
     if(c is Button)c.Font=F(9.6f,(ActionTone)c.Tag==ActionTone.Primary);
     else if(spec!=null)c.Font=F(spec.Item1,spec.Item2);
     c.SetBounds(D(x),D(y),D(w),D(h));
   });
   c.SetBounds(D(x),D(y),D(w),D(h));(parent??this).Controls.Add(c);c.BringToFront();return c;
 }
 Label L(string text,int x,int y,int w,int h,float size=10,bool bold=false,Color? color=null,Control parent=null){
   return At(new Label{Text=text,Font=F(size,bold),ForeColor=color??ink,TextAlign=ContentAlignment.MiddleLeft,UseMnemonic=false,BackColor=Color.Transparent},x,y,w,h,parent);
 }
 Button B(string name,int x,int y,int w,Action run,bool primary=false,int height=36){
   var b=At(new ActionButton(this){Text=name,UseMnemonic=false,FlatStyle=FlatStyle.Flat,Cursor=Cursors.Hand,UseVisualStyleBackColor=false},x,y,w,height);
   b.TabIndex=inputs.Count;
   Style(b,primary?ActionTone.Primary:ActionTone.Normal);
   b.Click+=delegate{if(!busy&&!preview)try{run();}catch(Exception e){App.Error(e);}};
   inputs.Add(b);return b;
 }
 CheckBox C(string name,int x,int y,int w,bool value){
   var c=At(new OptionCheck(this){Text=name,Checked=value,ForeColor=ink,Font=F(10,false),Cursor=Cursors.Hand},x,y,w,30);
   c.TabIndex=inputs.Count;inputs.Add(c);return c;
 }
 void Rule(int y){At(new Panel{BackColor=line},30,y,644,1);}
 // Confirmation dialogs share the system theme, keyboard buttons and DPI
 // handling. Keep the negative answer selected on every consequential choice.
 Panel promptBody;
 Label promptText;
 Button affirmative,negative;
 internal static DialogResult Prompt(string message,MessageBoxButtons choices=MessageBoxButtons.OK){
   var owner=Form.ActiveForm;
   using(var dialog=new Center(message,choices)){
     if(owner==null)return dialog.ShowDialog();
     dialog.Text=owner.Text;
     dialog.StartPosition=FormStartPosition.CenterParent;
     dialog.ShowInTaskbar=false;
     return dialog.ShowDialog(owner);
   }
 }
 Center(string message,MessageBoxButtons choices){
   AutoScaleMode=AutoScaleMode.None;
   Palette(App.DarkTheme());ScaleMark();
   Text="DexGraft";FormBorderStyle=FormBorderStyle.FixedDialog;
   MaximizeBox=MinimizeBox=false;StartPosition=FormStartPosition.CenterScreen;
   promptBody=At(new Panel{AutoScroll=true},0,0,1,1);
   promptText=L(message,0,0,1,1,10,false,ink,promptBody);
   promptText.TextAlign=ContentAlignment.TopLeft;
   promptText.AccessibleRole=AccessibleRole.Alert;
   bool retry=choices==MessageBoxButtons.RetryCancel,okOnly=choices==MessageBoxButtons.OK;
   if(!okOnly){
     negative=B(retry?App.T("取消","Cancel"):App.T("否","No"),0,0,110,delegate{});
     negative.DialogResult=retry?DialogResult.Cancel:DialogResult.No;
   }
   affirmative=B(okOnly?App.T("确定","OK"):retry?App.T("重试","Retry"):App.T("是","Yes"),0,0,110,delegate{},true);
   affirmative.DialogResult=okOnly?DialogResult.OK:retry?DialogResult.Retry:DialogResult.Yes;
   ActiveControl=negative??affirmative;
   AcceptButton=CancelButton=negative??affirmative;
   if(SystemInformation.HighContrast)Contrast(true);
 }
 Rectangle promptWork;
 Size measuredClient;
 protected override void OnLayout(LayoutEventArgs e){
   base.OnLayout(e);
   // On a small desktop the HWND may be constrained after its handle is
   // created, even if the initial ClientSize setter returned the full size.
   if(changingDpi||promptWork.IsEmpty||promptBody==null||affirmative==null||Disposing||IsDisposed)return;
   var client=ClientSize;
   if(client==measuredClient||client.Width<D(100)||client.Height<D(110))return;
   measuredClient=client;
   FitPrompt(promptWork,client);
 }
 Size FitPrompt(Rectangle work,Size? client=null){
   int width=Math.Min(D(492),work.Width-D(40)),padding=D(22);
   if(client.HasValue)width=Math.Min(width,client.Value.Width);
   int bodyWidth=width-2*padding;
   int textWidth=bodyWidth-SystemInformation.VerticalScrollBarWidth-D(4);
   int textHeight=TextRenderer.MeasureText(promptText.Text,promptText.Font,new Size(textWidth,Int32.MaxValue),
     TextFormatFlags.NoPrefix|TextFormatFlags.WordBreak).Height+D(4);
   int bodyHeight=Math.Min(Math.Max(D(42),textHeight),Math.Max(D(52),work.Height-D(204)));
   if(client.HasValue){
     int available=client.Value.Height-2*padding-D(16)-affirmative.Height;
     bodyHeight=Math.Max(1,Math.Min(bodyHeight,available));
   }
   promptBody.SetBounds(padding,padding,bodyWidth,bodyHeight);
   promptText.SetBounds(0,0,textWidth,textHeight);
   promptBody.TabStop=textHeight>bodyHeight;
   int y=padding+bodyHeight+D(16);
   affirmative.Location=new Point(width-padding-affirmative.Width,y);
   if(negative!=null)negative.Location=new Point(affirmative.Left-D(10)-negative.Width,y);
   return new Size(width,affirmative.Bottom+padding);
 }
 public Center(bool installMode,bool mock,bool uninstall=false,string mode=""){
   setup=installMode;preview=mock;remove=uninstall;
   transition=mode;
   AutoScaleMode=AutoScaleMode.None;
   Font=F(10,false);
   Palette(App.DarkTheme());ClientSize=new Size(D(704),D(562));FormBorderStyle=FormBorderStyle.FixedSingle;
   StartPosition=FormStartPosition.CenterScreen;MaximizeBox=false;ScaleMark();
   DrawView();
   timer.Interval=420;timer.Tick+=delegate{if(transfer==null)progress.Text=status+new string('·',++dots%4);};
   FormClosing+=delegate(object sender,FormClosingEventArgs e){
     if(busy){e.Cancel=true;CancelTransfer();}else timer.Stop();
   };
   Shown+=delegate{
     if(preview||transition!="")return;
     if(setup)install.Focus();else RefreshState(remove);
   };
 }
 protected override void Dispose(bool disposing){
   if(disposing)timer.Dispose();
   base.Dispose(disposing);
   if(disposing){
     layoutSteps.Clear();
     foreach(var font in fonts.Values)font.Dispose();
     fonts.Clear();
     if(appIcon!=null){appIcon.Dispose();appIcon=null;}
   }
 }
 [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
 float WindowDpi(){
   try{
     uint dpi=GetDpiForWindow(Handle);
     if(dpi>0)return dpi;
   }catch(EntryPointNotFoundException){} // System-aware Windows before 10 1607.
   using(var g=CreateGraphics())return g.DpiX;
 }
 protected override void OnLoad(EventArgs e){
   App.ThemeTitle(Handle,dark);
   if(TopLevel)FitWindow(WindowDpi(),Screen.FromHandle(Handle).WorkingArea,null);
   base.OnLoad(e);
 }
 protected override void OnResizeEnd(EventArgs e){
   // A drag between equally scaled displays need not send WM_DPICHANGED.
   if(TopLevel)FitWindow(WindowDpi(),Screen.FromHandle(Handle).WorkingArea,Location);
   base.OnResizeEnd(e);
 }
 protected override void WndProc(ref Message m){
   if((m.Msg==0x001a||m.Msg==0x031a)&&IsHandleCreated){
     bool night=App.DarkTheme(),high=SystemInformation.HighContrast;
     if(contrast&&!high)Contrast(false);
     if(night!=dark)Palette(night);
     if(high&&!contrast)Contrast(true);
   }
   const int WM_DPICHANGED=0x02E0;
   if(m.Msg==WM_DPICHANGED&&TopLevel&&!changingDpi&&m.LParam!=IntPtr.Zero){
     var r=m.LParam;
     var suggested=Rectangle.FromLTRB(Marshal.ReadInt32(r),Marshal.ReadInt32(r,4),Marshal.ReadInt32(r,8),Marshal.ReadInt32(r,12));
     FitWindow(m.WParam.ToInt64()&0xffff,Screen.FromRectangle(suggested).WorkingArea,suggested.Location);
     m.Result=IntPtr.Zero;
     return;
   }
   base.WndProc(ref m);
 }
 void FitWindow(float dpi,Rectangle work,Point? suggested){
   if(changingDpi||dpi<=0)return;
   changingDpi=true;
   SuspendLayout();
   try{
     // Short laptop displays can fit the full-size text horizontally. Scroll
     // vertically there instead of shrinking a 150% UI down to nearly 100%.
     float requested=dpi/96f;
     int maxHeight=Math.Max(240,work.Height-85);
     bool scroll=promptBody==null&&requested*704+SystemInformation.VerticalScrollBarWidth<=work.Width-30&&requested*562>maxHeight;
     if(AutoScroll)AutoScrollPosition=Point.Empty;
     if(!scroll&&AutoScroll){AutoScrollMinSize=Size.Empty;AutoScroll=false;}
     var next=scroll?requested:Math.Max(.8f,Math.Min(requested,Math.Min((work.Width-30)/704f,maxHeight/562f)));
     if(next!=zoom){
       zoom=next;
       ScaleMark();
       var retired=fonts;
       fonts=new Dictionary<Tuple<float,bool>,Font>();
       Font=F(10,false);
       foreach(var apply in layoutSteps)apply();
       if(transfer!=null)PlaceTransfer();
       foreach(var font in retired.Values)font.Dispose();
     }
     if(scroll){AutoScroll=true;AutoScrollMinSize=new Size(0,D(562));}
     var canvas=promptBody!=null?FitPrompt(work):scroll?new Size(D(704)+SystemInformation.VerticalScrollBarWidth,maxHeight):
       new Size(D(704),D(562));
     ClientSize=canvas;
     // Windows can cap the HWND below the monitor's reported work area.
     // Reserve both buttons in the granted client area and scroll only the message.
     if(promptBody!=null){
       promptWork=work;
       measuredClient=ClientSize;
       if(measuredClient!=canvas)FitPrompt(work,measuredClient);
     }
     var origin=suggested??new Point(work.Left+(work.Width-Width)/2,work.Top+(work.Height-Height)/2);
     Location=new Point(Math.Max(work.Left,Math.Min(origin.X,work.Right-Width)),
                        Math.Max(work.Top,Math.Min(origin.Y,work.Bottom-Height)));
   }finally{changingDpi=false;ResumeLayout(true);}
 }
 void FocusControl(Control target){
   ActiveControl=target;target.Focus();
 }
 protected override bool ProcessCmdKey(ref Message msg,Keys keyData){
   ScrollableControl page=promptBody==null?(ScrollableControl)this:promptBody;
   if(page.AutoScroll&&(keyData==Keys.PageDown||keyData==Keys.PageUp)){
     int step=Math.Max(1,page.ClientSize.Height-D(24));
     page.AutoScrollPosition=new Point(0,Math.Max(0,-page.AutoScrollPosition.Y+(keyData==Keys.PageDown?step:-step)));
     return true;
   }
   if(promptBody!=null)return base.ProcessCmdKey(ref msg,keyData);
   if(keyData==Keys.Escape&&transfer!=null){CancelTransfer();return true;}
   if(keyData==Keys.Escape&&!busy){
     if(removalOpen)ShowRemoval(false);
     else if(setup&&!installed&&expanded){ShowOptions(false);FocusControl(customize);}
     else if(managing){ShowShortcuts(false);FocusControl(manage);}
     else if(detailsOpen){ShowDiagnostics(false);FocusControl(diagnosticToggle);}
#if SETUP && DEXGRAFT_REVIEW
     else if(versionsOpen){ShowVersions(false);FocusControl(versionsToggle);}
#endif
     else Close();
     return true;
   }
   if(keyData==(Keys.Control|Keys.L)){if(!busy&&language.Enabled)SwitchLanguage();return true;}
   return base.ProcessCmdKey(ref msg,keyData);
 }
 void ClearView(){
   if(AutoScroll)AutoScrollPosition=Point.Empty;
   regularColors.Clear();
   inputs.Clear();
   layoutSteps.Clear();
   while(Controls.Count>0)Controls[0].Dispose();
 }
 void SwitchLanguage(){
   bool used=reuse!=null&&!reuse.IsDisposed&&reuse.Checked,auto=login!=null&&!login.IsDisposed&&login.Checked;
   bool migrate=import!=null&&!import.IsDisposed&&import.Checked,launch=start!=null&&!start.IsDisposed&&start.Checked;
   string path=old==null||old.IsDisposed?"":old.Text;
   SuspendLayout();
   try{
     App.English=!App.English;
     ClearView();
     DrawView();
     if(!setup&&!removalOpen&&transition==""&&report.Count>0)ShowState(report);
     if(reuse!=null&&!reuse.IsDisposed){reuse.Checked=used;login.Checked=auto;}
     if(import!=null&&!import.IsDisposed){import.Checked=migrate;start.Checked=launch;old.Text=path;ShowOptions(expanded);}
     language.Focus();
   }finally{ResumeLayout(true);}
 }
 Data completed;
 bool installed { get {return completed!=null;} }
 bool launchRequested;
 Button launchNow;
 Label Warning(string text,int y,int h){
   var note=L(text,30,y,644,h,9,false,caution);
   note.BackColor=amber;
   note.Paint+=delegate(object sender,PaintEventArgs e){
     if(SystemInformation.HighContrast)return;
     var g=e.Graphics;
     g.Clear(surface);
     Tile(g,note.ClientRectangle,D(7),Stroke,amber,amber);
     var mid=note.Height/2;
     using(var pen=new Pen(caution,1.4f*zoom))
     using(var brush=new SolidBrush(caution)){
       g.DrawEllipse(pen,D(12),mid-D(7),D(14),D(14));
       pen.StartCap=pen.EndCap=LineCap.Round;
       g.DrawLine(pen,D(19),mid-D(4),D(19),mid);
       g.FillEllipse(brush,D(18),mid+D(2),D(2),D(2));
     }
     var box=new Rectangle(D(36),0,note.Width-D(46),note.Height);
     var flags=TextFormatFlags.NoPadding|TextFormatFlags.NoPrefix|TextFormatFlags.WordBreak;
     int height=TextRenderer.MeasureText(g,note.Text,note.Font,box.Size,flags).Height;
     box.Y=Math.Max(0,(box.Height-height)/2);
     TextRenderer.DrawText(g,note.Text,note.Font,box,caution,flags);
   };
   note.AccessibleRole=AccessibleRole.Alert;
   return note;
 }
 void SetupNotice(){
   L(App.T("安装程序无 Windows 签名。默认向 GitHub 检查更新，更新包另验发布签名。",
           "No Windows signature. Checks GitHub by default and verifies signed updates."),30,105,644,24,9,false,caution);
 }
 void DrawView(){
   try{BuildView();}finally{if(SystemInformation.HighContrast)Contrast(true);}
 }
 void BuildView(){
   Text=setup?App.T("安装 DexGraft","Install DexGraft"):App.T("DexGraft 维护中心","DexGraft Maintenance");
   mark=At(new PictureBox{Image=Icon.ToBitmap(),SizeMode=PictureBoxSizeMode.Zoom,TabStop=false},30,13,28,28);
   mark.Disposed+=delegate(object sender,EventArgs e){((PictureBox)sender).Image.Dispose();};
   L("DexGraft",63,11,98,31,12,true,brand);
   language=B(App.T("English","简体中文"),569,11,105,SwitchLanguage,false,30);
   language.AccessibleName=App.T("切换至 English (Ctrl+L)","Switch to 简体中文 (Ctrl+L)");
   L("Windows x64   ·   "+App.Revision,165,13,389,27,9,false,soft).TextAlign=ContentAlignment.MiddleRight;
   headline=L(setup?App.T("安装桌面增强工具","Install desktop enhancements"):App.T("维护与更新","Maintenance"),28,41,645,42,19,true);
   info=L("",30,83,646,22,9.5f,false,soft);info.AutoEllipsis=true;
   progress=L("",30,500,644,43,9.5f,false,soft);progress.AccessibleRole=AccessibleRole.StatusBar;progress.AutoEllipsis=true;
   if(transition=="online"){OnlineView();return;}
   if(removalOpen){RemovalView();return;}
#if SETUP && DEXGRAFT_REVIEW
   if(transition!=""){SwitchView();return;}
#endif
   if(installed)FinishView();else if(setup)SetupView();else ToolsView();
 }
 async void Run(string label,Func<Data> job,Action<Data> finish){
   if(busy||preview)return;busy=true;status=label+"  ";progress.Text=status;timer.Start();
   foreach(var c in inputs)c.Enabled=false;
   if(transfer!=null)FocusControl(cancelDownload);
   Data result=null;Exception failed=null;
   try{result=await Task.Run(job);}catch(Exception e){failed=e;}
   finally{
     timer.Stop();busy=false;
     foreach(var c in inputs)c.Enabled=true;
     if(transfer!=null){
       // A late click after verification must still prevent the separate install command.
       if(transfer.IsCancellationRequested&&failed==null)failed=new OperationCanceledException();
       EndTransfer();
     }
     if(undo!=null&&!undo.IsDisposed)UpdateUndo();
   }
   if(failed!=null){
     if(failed is OperationCanceledException||failed.Message=="UPDATE_CANCELLED"){
       progress.Text=App.Explain("UPDATE_CANCELLED");return;
     }
     progress.Text=App.Explain(failed.Message);
     if(transition=="recover")Prompt(App.Explain("SWITCH_RECOVERY")+"\n\n"+progress.Text);
     else App.Error(failed);
     return;
   }
   try{finish(result);}catch(Exception e){App.Error(e);}
 }
 bool Ask(string s){return Prompt(s,MessageBoxButtons.YesNo)==DialogResult.Yes;}
 void OnlineView(){
   headline.Text=App.T("在线更新中断","Online update interrupted");
   info.Text=App.T("安装尚未完成，启动和其他维护操作已暂停。","Installation paused. Startup and maintenance are unavailable.");
   L(App.T("1   结束任务并退出","1   Finish your work and quit"),30,117,644,30,11,true);
   Warning(App.T("请从托盘完全退出 Codex，并关闭其他维护窗口。",
     "Quit Codex from the tray and close other maintenance windows."),151,40);
   L(App.T("2   核验备份，恢复更新前的版本","2   Verify backups and restore the previous version"),30,207,644,30,11,true,brand);
   L(App.T("恢复更新前的版本，保留设置、历史、快捷方式和更新安排。",
     "Restore the previous version and keep settings, history, shortcuts and queued updates."),30,252,644,66,9.5f).TextAlign=ContentAlignment.TopLeft;
   Rule(328);
   L(App.T("如果核验失败，请保留恢复资料","If verification fails, keep the recovery files"),30,345,644,30,11,true,caution);
   L(App.T("请保留程序目录、备份、锁和更新记录。不要合并、删除或覆盖安装。\n已排期的更新可能在下次完全启动时重试。",
     "Keep all folders, backups, locks and update records. Do not merge or reinstall.\nA queued update may be retried at the next full start."),30,380,644,70,9.5f).TextAlign=ContentAlignment.TopLeft;
   B(App.T("取消","Cancel"),30,458,110,Close);
   B(App.T("恢复中断的更新","Recover interrupted update"),401,458,273,delegate{
     if(!Ask(App.T("恢复更新前的版本？","Restore the previous version?")))return;
     Run(App.T("正在核验并恢复程序，请勿关闭窗口","Checking and restoring files. Keep this window open."),App.RecoverOnline,d=>{
       Prompt(App.T("已恢复更新前的版本。","Previous version restored."));
       Close();
     });
   },true);
 }
#if SETUP && DEXGRAFT_REVIEW
 void RecoveryView(){
   headline.Text=App.T("继续中断的版本切换","Resume an interrupted switch");
   info.Text=App.T("1   结束任务，完全退出客户端、托盘和维护中心。","1   Finish tasks, then quit the app, its tray icon and Maintenance.");
   Warning(App.T("请使用发起本次切换的完整安装器。","Use the same full installer that started this switch."),110,30);
   L(App.T("2   核验记录，继续上次的切换","2   Verify records and resume the switch"),30,143,644,32,11,true,brand);
   L(App.T("核验通过后，继续上次切换或完成回退清理。\n客户端将保持关闭。",
     "After verification, setup resumes the switch or finishes rollback cleanup.\nThe app stays closed."),30,180,644,64,9.5f).TextAlign=ContentAlignment.TopLeft;
   Rule(250);
   L(App.T("保留项与安全模式","What stays and when safe mode applies"),30,267,644,32,11,true,caution);
   L(App.T("保留普通偏好和入口。从 DexGraft 升级还保留隐私设置、更新选项和有效缓存。\n回退会重置这三项并开启安全模式。\n核验失败请保留目录、记录和锁，勿合并、删除或重装。",
     "Preferences and shortcuts stay. DexGraft upgrades also keep privacy settings,\nupdate options and valid caches. Downgrades reset these three and enable safe mode.\nIf verification fails, keep folders, records and locks. Do not merge, delete or reinstall."),30,304,644,115,9.5f).TextAlign=ContentAlignment.TopLeft;
   B(App.T("取消","Cancel"),30,458,110,Close);
   B(App.T("核验并继续","Verify and resume"),456,458,218,delegate{
     if(!Ask(App.T("按原记录继续切换或清理？若涉及回退，请在解除安全模式前核对数据访问范围。",
                   "Resume the recorded switch or cleanup? After a downgrade, review data access before leaving safe mode.")))return;
     Run(App.T("正在核验安装和切换记录","Checking installation and switch record"),
       ()=>new Data{{"result",App.RecoverSwitch()}},d=>{
         string outcome=d.Get("result");
         Prompt(outcome=="down"?App.T("已回退，安全模式已开启。","Downgrade complete. Safe mode is on."):
           outcome=="up"?App.T("升级完成。","Upgrade complete."):
           outcome=="prepared"?App.T("原安装未变。准备阶段已中止，请保留未核实的临时文件。需要切换时可重新打开安装器。","Your installation is unchanged. Preparation stopped. Keep unverified temporary files. Reopen setup to start a new switch."):
           outcome=="reverted"?App.T("已完成回退清理，保留原安装。","Rollback cleanup complete. The original installation remains."):
           App.T("没有待恢复的切换。","No pending switch."));
         Close();
       });
   },true);
   progress.Text=App.T("回退至 R1 后，解除安全模式可能跨账号读取日志并联网更新价格。",
     "In R1, leaving safe mode may read logs across accounts and fetch prices online.");
 }
 void ShowVersions(bool show){
   versionsOpen=show;
   supportedVersions.Visible=show;
   versionHint.Visible=!show;
   Disclosure(versionsToggle,show,show?App.T("收起版本列表","Hide versions"):App.T("查看支持的版本","Supported versions"));
 }
 void SwitchView(){
   if(transition=="recover"){RecoveryView();return;}
   bool down=transition=="current";
   headline.Text=down?App.T("此版本已安装","This build is installed"):
     String.Format(App.T("从 {0} 升级","Upgrade from {0}"),App.UpgradeSource(transition));
   info.Text=App.T("1   结束任务，完全退出官方客户端、托盘及维护中心。",
                   "1   Finish tasks and quit the app, its tray icon and Maintenance.");
   SetupNotice();
   L(down?App.T("2   请选择受支持的原版便携 ZIP","2   Choose a supported original portable ZIP"):
          App.T("2   核对保留项并升级","2   Review what stays and upgrade"),30,142,down?439:640,30,11,true);
   L(App.T("保留普通偏好、快捷方式、备份和卸载入口。",
           "Keeps general preferences, shortcuts, backups and the uninstall entry."),30,176,644,28,9.5f);
   if(down)versionsToggle=B("",478,141,196,()=>ShowVersions(!versionsOpen),false,32);
   else L(App.T("目标版本    ","Target    ")+App.Revision,30,208,644,32,10,true,brand);
   Rule(down?297:250);
   L(App.T("隐私与数据","Privacy and data"),30,down?304:267,640,30,11,true,brand);
   Warning(down?App.T("回退会清除隐私设置，重置缓存和软件更新选项，并开启安全模式。",
                "Downgrades reset privacy, caches and update options, and start in safe mode."):
     transition=="upgrade"?App.T("R1 没有独立的隐私设置。升级会重置缓存和软件更新选项。",
                 "R1 has no separate privacy settings. Caches and update options will reset."):
           App.T("升级保留已有隐私设置、软件更新选项和有效概览缓存。",
                 "Upgrades keep privacy and update settings and eligible overview caches."),down?340:302,38);
   if(down){
     supportedVersions=L(App.ArchiveChoices(),30,204,644,88,9,false,soft);
     versionHint=L(App.T("回退前请导出普通偏好。v1.7.0 需将可可尺寸改为标准，v1.6.2 或更早版本需恢复可可默认设置。\n修复当前版本请打开维护中心。",
          "Export preferences first. Set Keke size to Standard for v1.7.0. Reset all Keke options for v1.6.2 or earlier.\nFor repairs, open Maintenance."),30,205,644,65,9.5f,false,soft);
     L(App.T("R1 没有独立的隐私设置。退出安全模式后可能读取跨账号日志并联网更新价格。",
             "R1 has no privacy controls. Leaving safe mode can read logs across accounts and fetch prices online."),30,388,644,60,9.5f,false,caution);
     ShowVersions(versionsOpen);
   }else L(App.T("未设置时，默认开启跨会话统计、7 天概览缓存和按需联网更新单价与汇率。\n增强启动会开放本机调试端口，其他本机程序可能读取或控制页面。",
                "Defaults include cross-session statistics, a 7-day cache and online price and currency updates.\nEnhanced mode opens a debug port that lets local apps read or control the page."),
     30,344,644,103,9.5f,false,ink);
   B(App.T("取消","Cancel"),30,458,110,Close);
   if(down)B(App.T("打开维护中心","Maintenance"),495,458,179,delegate{
     if(App.ExistingSetup()!="current")throw new Exception("PREVIEW_CONFLICT");
     App.Open(Path.Combine(App.Target,"Maintenance.exe"),"");Close();
   },true);
   B(down?App.T("选择 ZIP 并回退","Restore from ZIP"):App.T("升级至正式版","Upgrade to stable"),down?271:459,458,215,delegate{
     string zip=null;
     if(down){
       using(var dialog=new OpenFileDialog{Title=App.T("请选择受支持的原版便携 ZIP","Choose a supported original portable ZIP"),Filter="ZIP (*.zip)|*.zip",CheckFileExists=true,RestoreDirectory=true}){
         if(dialog.ShowDialog(this)!=DialogResult.OK)return;
         zip=dialog.FileName;
       }
     }
     // SwitchInstall checks preferences against the verified archive, not its filename.
     if(!Ask(down?App.T("确认回退到所选版本并开启安全模式？缓存、隐私选择及更新选项将清除。","Restore the selected version in safe mode and clear caches, privacy choices and update options?"):
                  App.T("确认升级至 ","Upgrade to ")+App.Revision+App.T("？下次启动时按原设置检查更新。","? Existing update choices will apply on next start.")))return;
     Run(App.T("正在校验并切换完整安装","Verifying and switching installations"),delegate{App.SwitchInstall(zip);return new Data();},d=>{
       Prompt(down?App.T("已回退，安全模式已开启。退出安全模式前请核对旧版数据访问范围。","Downgrade complete. Review data access before leaving safe mode."):
         App.T("升级完成。如需退出安全模式，请完全退出客户端后打开维护中心。","Upgrade complete. To leave safe mode, quit the app and open Maintenance."));
       Close();
     });
   },!down);
 }
#endif
 // The same launch instructions apply before and after installation.
 Panel LaunchGuide(bool done){
   int top=done?119:140;
   var guide=At(new Panel{BackColor=paper,TabStop=false,AccessibleRole=AccessibleRole.Grouping,
     AccessibleName=App.T("首次启动","First launch")},30,top,644,done?121:147);
   guide.Paint+=delegate(object sender,PaintEventArgs e){
     var g=e.Graphics;
     if(SystemFrame(guide,g))return;
     g.Clear(surface);
     int stroke=Stroke;
     Tile(g,guide.ClientRectangle,D(10),stroke,paper,line);
     // A small desktop preview pairs the shortcut name with the actual icon.
     var screen=new Rectangle(D(526),D(done?26:16),D(96),D(63));
     Tile(g,screen,D(5),stroke,surface,line);
     using(var pen=new Pen(line,stroke)){
       int n=screen.Bottom+D(7);
       g.DrawLine(pen,D(574),screen.Bottom,D(574),n);
       g.DrawLine(pen,D(558),n,D(590),n);
     }
     g.DrawIcon(appIcon,new Rectangle(D(558),screen.Top+D(15),D(32),D(32)));
   };
   L(App.T("启动 DexGraft（桌面入口 Codex Powertools）","Start DexGraft with the Codex Powertools shortcut"),
     15,12,500,30,11,true,ink,guide);
   var note=L(done?App.T("请先完成任务，并从托盘完全退出 Codex。\n点击下方启动按钮，或打开桌面或开始菜单中的 Codex Powertools。",
     "Finish your work and quit Codex from the tray first.\nLaunch below or open Codex Powertools from the desktop or Start."):
     App.T("首次启动前，请从托盘完全退出 Codex。","Before the first launch, quit Codex from the tray."),
     15,47,500,done?66:38,9.5f,false,ink,guide);
   note.TextAlign=ContentAlignment.TopLeft;
   if(!done){
     At(new Panel{BackColor=line},18,92,608,1,guide);
     optionSummary=L("",15,95,614,48,9.5f,false,soft,guide);
   }
   return guide;
 }
 void SetupView(){
   SetupNotice();
   info.Text=App.T("仅为当前 Windows 用户安装。","Installs for the current Windows user.");
   setupIntro=LaunchGuide(false);
   customize=B("",30,458,180,delegate{ShowOptions(!expanded);if(expanded)FocusControl(reuse);});
   reuse=C(App.T("备份并沿用 ChatGPT 或 Codex 桌面图标","Back up and reuse ChatGPT or Codex desktop shortcuts"),30,134,645,false);
   login=C(App.T("登录 Windows 后自动启动增强版","Start enhancements at Windows sign-in"),30,165,330,false);
   start=C(App.T("安装后启动增强版","Start after installation"),380,165,275,false);
   import=C(App.T("导入旧版普通偏好，不含缓存和隐私设置","Import general preferences without caches or privacy settings"),30,197,640,false);
   // Only look for the old shortcut when the user actually asks to import.
   import.Click+=delegate{
     if(import.Checked&&!scanned&&old.Text==""){scanned=true;Detect();}
     else SetupLocation();
   };
   var folder=At(new Panel{BackColor=paper,TabIndex=inputs.Count},30,239,527,36);
   var caption=L("",9,0,120,36,9,false,soft,folder);
   old=At(new TextBox{TabIndex=inputs.Count,AccessibleName=App.T("旧版程序目录","Previous installation folder"),
     ReadOnly=true,Font=F(9.5f,false),BorderStyle=BorderStyle.None,BackColor=paper,ForeColor=ink},132,9,384,20,folder);
   folder.Paint+=delegate(object sender,PaintEventArgs e){
     if(SystemFrame(folder,e.Graphics))return;
     e.Graphics.Clear(surface);
     Tile(e.Graphics,folder.ClientRectangle,D(7),Stroke,paper,old.Focused?brand:line);
   };
   old.GotFocus+=delegate{folder.Invalidate();};
   old.LostFocus+=delegate{folder.Invalidate();};
   string empty=App.T("未选择旧版目录","No folder chosen");
   caption.Text=empty;
   old.TextChanged+=delegate{caption.Text=old.Text==""?empty:App.T("旧版目录","Source folder");};
   inputs.Add(old);
   browse=B(App.T("选择旧目录","Browse"),566,239,108,delegate{
     var path=App.PickFolder(Handle,App.T("请选择包含 .runtime 的旧版 Codex Powertools 文件夹","Choose the old Codex Powertools folder containing .runtime"));
     if(!String.IsNullOrEmpty(path)){old.Text=path;import.Checked=true;SetupLocation();}
   });
   setupOptions=new Control[]{reuse,login,start,import,folder,old,browse};
   ShowOptions(expanded);
   L(App.T("数据与设备安全","Data and device security"),30,310,644,25,10,true,brand);
   L(App.T("默认读取本机日志，可能含正文和多个账号的记录。概览缓存保留 7 天。\n按需联网更新单价和汇率。可在「隐私与数据」关闭。",
           "By default, logs may include chat text and multiple accounts. Cache duration is 7 days.\nOnline prices and exchange rates are on. Manage access in Privacy & data."),30,338,644,49,9.5f);
   Warning(App.T("增强模式的调试端口允许本机程序读取或控制页面。\n完全退出客户端和托盘才能关闭端口。",
           "The local debug port lets other apps read or control the page.\nQuit Codex and its tray process to close the port."),390,55);
   B(App.T("取消","Cancel"),405,458,110,Close);
   install=B(App.T("立即安装","Install now"),525,458,149,StartInstall,true);
   SetupLocation();
 }
 void SetupLocation(){
   progress.Text=App.T("程序位置     %LOCALAPPDATA%\\CodexPowertools","Location     %LOCALAPPDATA%\\CodexPowertools");
 }
 void ShowOptions(bool show){
   expanded=show;
   Disclosure(customize,show,show?App.T("收起选项","Hide options"):App.T("自定义安装","Customize"));
   foreach(var c in setupOptions)c.Visible=show;
   setupIntro.Visible=!show;
   var chosen=new List<string>();
   if(reuse.Checked)chosen.Add(App.T("沿用桌面图标","Reuse icons"));
   if(login.Checked)chosen.Add(App.T("登录时启动","Start at sign-in"));
   if(start.Checked)chosen.Add(App.T("安装后启动","Launch after setup"));
   if(import.Checked)chosen.Add(App.T("导入普通偏好","Import preferences"));
   optionSummary.Text=chosen.Count==0?
     App.T("保留原桌面图标，不随 Windows 启动。",
           "Keeps existing shortcuts. Sign-in startup is off."):
     App.T("已选择    ","Selected    ")+String.Join("   ·   ",chosen);
 }
 void Detect(){
   // No production action during preview or the unattended package self-test.
   Run(App.T("正在识别旧版入口","Looking for earlier shortcuts"),delegate{
     try{return App.EmbeddedProbe("links","-Mode legacy",8000);}
     catch{return new Data();}
   },d=>{old.Text=d.Get("legacy");progress.Text=old.Text!=""?App.T("已找到旧版。","Previous version found."):App.T("未找到旧版，请选择旧版程序目录。","Previous version not found. Browse to the previous installation folder.");});
 }
 void StartInstall(){
   if(import.Checked&&old.Text==""){
     ShowOptions(true);
     progress.Text=App.T("请先选择旧版程序目录。","Choose the previous installation folder first.");
     FocusControl(browse);
     return;
   }
   bool use=reuse.Checked,auto=login.Checked,launch=start.Checked;string legacy=import.Checked?old.Text:"";
   Run(App.T("正在检查官方客户端、安装运行环境和配置入口","Checking the desktop app, installing the runtime and setting up shortcuts"),()=>App.Install(use,auto,legacy),d=>CompleteInstall(d,launch));
 }
 void CompleteInstall(Data summary,bool launch){
   if(installed)return;
   completed=summary;
   SuspendLayout();
   try{
     ClearView();
     reuse=login=import=start=null;
     install=customize=browse=null;old=null;setupIntro=null;setupOptions=null;optionSummary=null;
     DrawView();
   }finally{ResumeLayout(true);}
   launchNow.Focus();
   if(launch)LaunchInstalled();
 }
 void OpenInstalled(string file){
#if SETUP && DEXGRAFT_REVIEW
   if(App.ExistingSetup()!="current")throw new Exception("PREVIEW_CONFLICT");
#endif
   App.Open(Path.Combine(App.Target,file),"");
 }
 void LaunchInstalled(){
   if(!installed||launchRequested||busy)return;
   OpenInstalled("Launcher.exe");
   launchRequested=true;
   LaunchState();
 }
 void LaunchState(){
   launchNow.Enabled=!launchRequested;
   launchNow.Text=launchRequested?App.T("已请求启动","Launch requested"):App.T("立即启动 DexGraft","Launch DexGraft now");
 }
 void FinishView(){
   headline.Text=App.T("安装完成","Installation complete");
   info.Text=App.T("已为当前 Windows 用户安装 DexGraft。","DexGraft is installed for this Windows user.");
   LaunchGuide(true);
   L(App.T("管理增强功能","Manage enhancements"),30,262,644,28,11,true,brand);
   L(App.T("隐私与数据  ·  日志、缓存与联网\n维护中心  ·  更新、快捷方式与安全模式","Privacy & data  ·  Logs, cache and online access\nMaintenance  ·  Updates, shortcuts and safe mode"),30,296,644,62,9.5f).TextAlign=ContentAlignment.TopLeft;
   Warning(App.T("调试端口允许本机程序控制页面。完全退出客户端和托盘才能关闭端口。","Local apps can control the page via the debug port. Quit the app and tray process to close it."),369,60);
   B(App.T("维护与更新","Maintenance"),30,458,154,delegate{OpenInstalled("Maintenance.exe");});
   B(App.T("完成","Done"),351,458,108,Close);
   launchNow=B("",469,458,205,LaunchInstalled,true);
   LaunchState();
   progress.Text=completed.Yes("retained")?
     App.T("原偏好备份仍保存在 CodexPowertools-retained-v1。","The original backup remains in CodexPowertools-retained-v1."):
     String.Format(App.T("导入 {0} 项普通偏好    ·    沿用 {1} 个图标","Preferences imported: {0}    ·    Shortcuts reused: {1}"),completed.Get("imported"),completed.Get("adapted"));
 }
 Color StatusColor(int index){
   if(index==0){
     if(report.Get("hostError")!="")return danger;
     if(report.Yes("capable"))return ok;
     return report.Yes("running")?caution:soft;
   }
   if(report.Get("lockError")!=""||report.Yes("stale")||
      (report.Get("integrity")!=""&&report.Get("integrity")!="OK"))return danger;
   if(report.Yes("safe")||report.Yes("updateRestart"))return caution;
   if(report.Yes("connected"))return ok;
   if(report.Get("failed")!="")return danger;
   return report.Yes("running")?caution:soft;
 }
 void StatusCard(int index,string title){
   var card=At(new Panel{BackColor=paper,AccessibleName=title,AccessibleRole=AccessibleRole.Grouping},
     30+index%3*217,135+index/3*64,210,58);
   card.Paint+=(sender,e)=>{
     var g=e.Graphics;
     if(SystemFrame(card,g))return;
     var state=g.Save();
     try{
       g.Clear(surface);
       Tile(g,card.ClientRectangle,D(9),Stroke,paper,line);
       if(index<2)using(var brush=new SolidBrush(StatusColor(index)))g.FillEllipse(brush,D(10),D(11),D(8),D(8));
     }finally{g.Restore(state);}
   };
   int inset=index<2?24:9;
   L(title,inset,4,202-inset,22,9,false,soft,card);
   stats[index]=L(App.T("检测中","Checking"),9,27,193,27,index==3?10:11,true,ink,card);
   stats[index].AutoEllipsis=true;
   var value=stats[index];
   value.TextChanged+=delegate{value.AccessibleName=title+"  "+value.Text;};
   value.AccessibleName=title+"  "+value.Text;
 }
 void ShowShortcuts(bool show){
   managing=show;
   Disclosure(manage,show,show?App.T("收起入口","Hide shortcuts"):App.T("管理入口","Manage shortcuts"));
   foreach(var c in new Control[]{reuse,login,apply,restore})c.Visible=show;
   ShowDiagnostics(detailsOpen);
   shortcutHelp.Text=show?
     App.T("这些图标将启动 Codex Powertools。请核对任务栏固定图标。",
           "These shortcuts open Codex Powertools. Check your pinned taskbar icons."):
     App.T("普通启动不加载增强。请先退出客户端和托盘。",
           "Normal startup skips enhancements. Quit the app and tray process first.");
 }
 string Diagnostics(){
   string adapter=report.Get("active"),node=report.Get("node");
   return App.T("适配器  ","Adapter  ")+(adapter==""?"—":adapter)+"    ·    Node.js "+(node==""?"—":node);
 }
 string CopyScope(){
   return App.T("诊断含状态、数量、版本和错误码，不含对话正文。",
     "Diagnostics include status, counts, versions and error codes. Chat text is excluded.");
 }
 void CopyDiagnostics(Action<string> copyText){
   if(report.Get("diagnostics")==""){progress.Text=App.T("暂无诊断，请重新检测。","No diagnostics yet. Refresh first.");return;}
   try{copyText(report.Get("diagnostics"));}
   catch(ExternalException){
     progress.Text=App.T("剪贴板正忙，请稍后重试。","Clipboard busy. Try again in a moment.");return;
   }
   progress.Text=App.T("已复制诊断信息。\n","Diagnostics copied.\n")+Diagnostics();
 }
 void ShowDiagnostics(bool show){
   detailsOpen=show;
   diagnosticToggle.Visible=!managing;
   Disclosure(diagnosticToggle,show,show?App.T("收起诊断","Hide details"):App.T("诊断详情","View details"));
   diagnosticSummary.Visible=!managing;
   diagnosticSummary.Text=show?diagnosticText:CopyScope();
   diagnosticSummary.AccessibleName=diagnosticSummary.Text;
 }
 string StateHint(Data d,bool promote,bool changed){
   if(d.Get("lockError")!="")return App.T("运行锁异常，请保留现场并查看诊断","Lock error. Keep files and check diagnostics.");
   if(d.Get("hostError")!="")return App.T("客户端检测失败，请重新检测","App check failed. Try Refresh.");
   if(changed)return App.T("入口已修改，请核对备份","Shortcuts changed. Check backups.");
   if(promote)return d.Yes("updateRestart")?App.T("更新后已断开，请恢复增强","Disconnected after update. Reconnect."):
     App.T("启动异常，请先修复启动","Startup issue. Use Repair startup.");
   if(StatusColor(1)==danger||d.Get("linksError")!="")return App.T("检测到异常，请查看诊断详情","Check the diagnostic details.");
   if(d.Yes("productUnavailable"))return App.T("未能获取版本，请重新检测","Product status unavailable. Try Refresh.");
   if(d.Yes("safe"))return App.T("安全模式已开启，增强已暂停","Safe mode. Enhancements paused.");
   if(d.Yes("connected"))return App.T("已连接，可继续使用","Connected and ready");
   if(d.Yes("running"))return App.T("未确认连接，请重新检测","Unconfirmed. Try Refresh.");
   return App.T("尚未运行，从增强入口启动","Start with Codex Powertools.");
 }
 void ToolsView(){
   info.Text=App.T("正在检查…","Checking…");
   L(App.T("GitHub 更新包需验证发布签名。安装和回退在下次完整启动时生效。",
           "GitHub signed updates are verified. Installs and rollbacks apply at next full launch."),30,105,644,24,9,false,soft);
   string[] names={App.T("官方客户端","Desktop app"),App.T("后台连接","Connection"),App.T("挂载区域","Attached to"),App.T("启动入口","Shortcuts"),App.T("当前 DexGraft","Current DexGraft"),App.T("待启用版本","Queued version")};
   for(int i=0;i<names.Length;i++)StatusCard(i,names[i]);
   L(App.T("更新与诊断","Updates & info"),30,267,143,36,10,true);
   var refresh=B(App.T("重新检测","Refresh"),183,267,136,()=>RefreshState());
   copy=B(App.T("复制诊断","Copy diagnostics"),327,267,167,()=>CopyDiagnostics(Clipboard.SetText));
   var tip=new ToolTip();
   tip.SetToolTip(copy,CopyScope());
   copy.Disposed+=delegate{tip.Dispose();};
   updates=B(App.T("检查更新","Check for updates"),502,267,172,Check,true);
   L(App.T("启动与入口","Startup"),30,311,143,36,10,true);
   var plain=B(App.T("普通启动","Start normally"),183,311,136,delegate{App.Open(Path.Combine(App.Here,"Launcher.exe"),"--plain");});
   manage=B("",327,311,167,delegate{ShowShortcuts(!managing);if(managing)FocusControl(reuse);});
   fix=B(App.T("修复启动","Repair startup"),502,311,172,delegate{
     if(report.Yes("updateRestart"))Run(App.T("正在重新检测","Checking again"),()=>App.Call(App.Here,"retry"),d=>{if(d.Yes("handedOff"))Close();else RefreshState();});
     else Do("repair",App.T("检查启动文件与入口","Checking startup files and shortcuts"));
   });
   foreach(var button in new[]{refresh,fix,copy,plain})Style(button,ActionTone.Soft);
   shortcutHelp=L("",30,348,644,21,9,false,soft);
   reuse=C(App.T("沿用原桌面图标","Reuse desktop icons"),30,375,178,false);login=C(App.T("登录时启动","Start at sign-in"),216,375,160,false);
   apply=B(App.T("保存入口","Save shortcuts"),398,373,126,SaveLinks,false,32);restore=B(App.T("还原原图标","Restore icons"),534,373,140,RestoreLinks,false,32);
   diagnosticToggle=B("",30,374,143,()=>ShowDiagnostics(!detailsOpen),false,30);
   diagnosticSummary=L("",183,369,491,41,8.5f,false,soft);
   diagnosticSummary.AutoEllipsis=true;
   ShowShortcuts(managing);
   Rule(411);
   L(App.T("安全与恢复","Safety & recovery"),30,421,143,36,10,true,caution);
   guard=B(App.T("安全模式","Safe mode"),183,421,136,Safe);
   undo=B(App.T("回退上一版","Roll back"),327,421,167,Rollback);
   undo.Enabled=false;
   del=B(App.T("卸载与恢复","Uninstall"),502,421,172,Uninstall);
   Style(guard,ActionTone.Caution);Style(undo,ActionTone.Caution);Style(del,ActionTone.Danger);
   Warning(App.T("调试端口允许本机程序控制页面。完全退出客户端和托盘才能关闭端口。","Local apps can control the page via CDP. Quit the app and tray process to close it."),465,31);
   transferBar=At(new ProgressBar{Visible=false,Maximum=1000,AccessibleName=App.T("下载进度","Download progress")},30,535,491,8);
   cancelDownload=At(new ActionButton(this){Visible=false,Text=App.T("取消下载","Cancel download"),TabIndex=inputs.Count,
      FlatStyle=FlatStyle.Flat,Cursor=Cursors.Hand,UseVisualStyleBackColor=false},532,507,142,36);
   Style(cancelDownload,ActionTone.Normal);
   cancelDownload.Click+=delegate{CancelTransfer();};
   if(preview){
     var build=(System.Reflection.AssemblyInformationalVersionAttribute)Attribute.GetCustomAttribute(
       typeof(Center).Assembly,typeof(System.Reflection.AssemblyInformationalVersionAttribute));
     var versions=build==null?new[]{App.Revision}:build.InformationalVersion.Split(new[]{"+base."},StringSplitOptions.None);
     var adapter=versions.Length==2?versions[1]:"—";
     ShowState(new Data{{"current",versions[0]},{"active",adapter},{"adapter",adapter},{"node","24.19.0"},{"capable",true},{"connected",true},{"composer",true},{"sidebar",true},{"hostVersion","26.1209.4107.0"},{"integrity","OK"},{"managed",4},{"missing",0}});
   }
 }
 // Diagnostic fields may refer to adapter directories. Only use product
 // status for decisions and prompts, even when recovery is unavailable.
 static readonly string[] productFields={"current","previous","pending","downloaded","distribution","cancellable","held","confirming"};
 static void CopyProduct(Data d,Data product){
   foreach(var field in productFields)d[field]=product.Get(field);
   d.Remove("productUnavailable");
   // The adapter may have completed a trial since Diagnose. Older readers
   // omit confirming, so their diagnostic trial must remain authoritative.
   bool settled=product.Get("confirming")=="False";
   if(settled)d.Remove("trial");
   if(new[]{"","BOOT_OK","INSTALL_CANCELLED"}.Contains(d.Get("last"))||settled&&d.Get("last")=="VERIFYING_BOOT")
     d["last"]=product.Get("last");
 }
 void ShowProduct(Data product){
   // A concurrent maintenance action may have changed the queue since
   // Refresh. Keep local shortcut edits while updating the product cards.
   bool use=reuse.Checked,startup=login.Checked;
   CopyProduct(report,product);
   ShowState(report);
   reuse.Checked=use;login.Checked=startup;
 }
 void RefreshState(bool deleting=false){
   Run(App.T("正在检测","Checking status"),delegate{
     if(App.OnlinePending(App.Here))return new Data{{"onlineRecovery",true}};
     var d=App.Call(App.Here,"diagnose");
     foreach(var field in productFields)d.Remove(field);
     if(d.Get("integrity")=="OK"){
       try{CopyProduct(d,App.Call(App.Here,"status"));}
       catch{d["productUnavailable"]=true;}
     }
     return d;
   },d=>{ShowState(d);if(deleting&&!d.Yes("onlineRecovery"))Uninstall();});
 }
 void ShowState(Data d){
   if(d.Yes("onlineRecovery")){
#if !SETUP
     App.OpenOnlineCenter();Close();
#endif
     return;
   }
   report=d;reuse.Checked=d.Yes("reuse");login.Checked=d.Yes("login");
   stats[0].Text=d.Get("hostError")!=""?App.T("检测失败","Check failed"):d.Yes("capable")?
     (d.Get("hostVersion")==""?"—":d.Get("hostVersion")):App.T("未确认兼容","Unverified");
   stats[1].Text=d.Get("lockError")!=""?App.T("运行锁异常","Check locks"):d.Yes("stale")?App.T("有残留运行锁","Stale lock"):
     d.Yes("safe")?App.T("安全模式","Safe mode"):d.Yes("updateRestart")?App.T("更新后未连接","Update disconnected"):
     d.Yes("connected")?App.T("已验证连接","Verified"):d.Get("failed")!=""?App.T("挂载失败","Attach failed"):
     d.Yes("running")?App.T("未确认挂载","Unconfirmed"):App.T("未运行","Stopped");
   stats[0].Parent.Invalidate();stats[1].Parent.Invalidate();
   fix.Text=d.Yes("updateRestart")?App.T("恢复增强","Reconnect"):App.T("修复启动","Repair startup");
   bool changed=d.Get("changed")!=""&&d.Get("changed")!="0";
   bool canRepair=d.Get("lockError")==""&&d.Get("hostError")==""&&!changed&&
     (d.Get("linksError")==""||d.Get("linksError")=="LINK_INTERRUPTED");
   bool repair=canRepair&&(d.Yes("stale")||d.Get("linksError")=="LINK_INTERRUPTED"||
     (d.Yes("hasRecord")&&d.Get("missing")!=""&&d.Get("missing")!="0")||
     (d.Get("integrity")!=""&&d.Get("integrity")!="OK"));
   bool promote=d.Yes("updateRestart")?!d.Yes("safe")&&d.Yes("capable")&&d.Get("lockError")=="":repair;
   Style(fix,promote?ActionTone.Primary:ActionTone.Soft);
   Style(updates,promote?ActionTone.Soft:ActionTone.Primary);
   stats[2].Text=d.Yes("composer")?(d.Yes("sidebar")?App.T("输入框和侧栏","Composer + sidebar"):App.T("仅输入框","Composer only")):d.Yes("sidebar")?App.T("仅侧栏","Sidebar only"):App.T("未挂载","Detached");
   stats[3].Text=d.Get("linksError")!=""?App.T("检测失败","Check failed"):
     d.Get("managed")==""||d.Get("missing")==""?"—":d.Get("managed")+App.T(" 个已管理 / "," managed / ")+d.Get("missing")+App.T(" 个缺失"," missing");
   stats[4].Text=d.Get("current")==""?"—":d.Get("current");stats[5].Text=d.Get("pending")!=""?d.Get("pending"):App.T("无","None");
   UpdateUndo();
   guard.Text=d.Yes("safe")?App.T("退出安全模式","Exit safe mode"):App.T("安全模式","Safe mode");
   bool canceled=d.Get("last")=="INSTALL_CANCELLED"&&d.Get("pending")==""&&d.Get("downloaded")!=""&&
     d.Get("held")==d.Get("downloaded");
   var codes=new[]{"hostError","linksError","lockError","failed","last","integrity"}.Select(k=>d.Get(k))
     .Where(x=>x!=""&&x!="OK"&&x!="BOOT_OK"&&(x!="INSTALL_CANCELLED"||canceled)).Distinct().ToArray();
   copy.AccessibleDescription=CopyScope()+" "+Diagnostics();
   diagnosticText=Diagnostics()+(codes.Any()?"\n"+String.Join("  ·  ",codes):"");
   ShowDiagnostics(detailsOpen);
   progress.Text=codes.Any()?App.T("请先重新检测。如果问题仍然存在，可复制诊断信息。","Try Refresh. If the issue persists, copy diagnostics."):"";
   if(canceled&&codes.Count()==1)
     progress.Text=App.T("安装已取消，下载包已保留。此版本不会自动安装。","Installation canceled. The download is kept for manual installation.");
   if(new[]{"BOOT_REVERTED","UNCONFIRMED_BOOT","BOOT_FAILED"}.Contains(d.Get("last"))&&codes.Count()==1)
     progress.Text=App.Explain(d.Get("last"));
   if(d.Yes("updateRestart")&&!codes.Any())progress.Text=App.T("Codex 更新后已断开。任务结束后从托盘退出 Codex，再点「恢复增强」。","Disconnected after a Codex update. Finish tasks, quit from the tray, then choose Reconnect.");
   if(changed)progress.Text=App.T("有被用户修改的快捷方式，未覆盖。请核对备份。","Some shortcuts were edited and left intact. Check the backup.");
   if(d.Yes("stale")&&canRepair)progress.Text=App.T("完全退出客户端和托盘后，选择「修复启动」。不要手动删除锁。","Quit the app and tray, then use Repair startup. Keep the lock files.");
   if(d.Get("lockError")!="")progress.Text=App.T("保留锁和目录。若切换中断，请关闭此窗口，重开同批完整安装器。","Keep locks and folders. For interrupted switches close this window and reopen the same installer.");
   info.ForeColor=StatusColor(1)==danger||d.Get("hostError")!=""||d.Get("linksError")!=""?danger:
     promote||changed||d.Yes("safe")||d.Yes("productUnavailable")?caution:d.Yes("connected")?ok:soft;
   if(contrast){regularColors[info]=Tuple.Create(info.ForeColor,Color.Transparent);info.ForeColor=SystemColors.WindowText;}
   string distribution=d.Get("distribution")=="portable"?App.T("便携版","Portable"):d.Get("distribution")=="setup"?App.T("安装版","Installed"):"";
   info.Text=StateHint(d,promote,changed)+(distribution==""?"":"    ·    "+distribution)+
     (d.Get("downloaded")==""?"":App.T("    ·    已下载  ","    ·    Downloaded  ")+d.Get("downloaded"));
 }
 void Do(string cmd,string note,params string[] args){
   Run(note,()=>App.Call(App.Here,cmd,args),d=>{
     if(cmd=="install"||cmd=="rollback"||cmd=="cancelInstall")ShowProduct(d);
     RefreshState();
   });
 }
 void SaveLinks(){
   if(reuse.Checked&&!report.Yes("reuse")&&!Ask(App.T("将备份并调整可识别的桌面链接，以后点击这些图标会启动增强版。继续吗？","Back up and redirect supported desktop shortcuts to start the enhanced app?")))return;
   Do("apply",App.T("正在保存快捷方式","Saving shortcuts"),reuse.Checked?"1":"0",login.Checked?"1":"0");
 }
 void RestoreLinks(){if(Ask(App.T("恢复原图标，同时移除增强版桌面、开始菜单和登录启动入口？","Restore original icons and remove the enhanced desktop, Start menu and sign-in shortcuts?")))Do("restore",App.T("正在恢复快捷方式","Restoring shortcuts"));}
 void Safe(){if(report.Yes("safe"))Do("enable",App.T("正在解除安全模式","Leaving safe mode"));else if(Ask(App.T("停止增强并切换到普通启动？已打开的调试端口需完全退出官方客户端才关闭。","Stop enhancements and use normal startup? Fully quit the app to close any open debugging port.")))Do("safe",App.T("正在请求移除增强组件","Requesting removal of enhancements"));}
 static string KekeWarning(string home,bool sizeOnly){
   if(!App.HasKekeOption(home,sizeOnly))return "";
   return sizeOnly?App.T("旧版不支持可可尺寸设置，统计可能暂停。请在「个性化」将可可尺寸恢复标准，等待保存后再回退。\n\n",
     "This version cannot read Keke size and may pause statistics. In Personalization, set Keke size to Standard and wait for the save before rolling back.\n\n"):
     App.T("旧版不支持可可偏好，统计可能暂停。请在「个性化」开启可可、关闭可可减少动画并将尺寸恢复标准，等待保存后再回退。\n\n",
     "This version cannot read Keke preferences and may pause statistics. In Personalization, enable Keke, turn off Reduce Keke motion, set size to Standard and wait for the save before rolling back.\n\n");
 }
 static string RollbackPrompt(string v){
   string warning="";
   if(System.Text.RegularExpressions.Regex.IsMatch(v,@"\A1\.0\.0(?:-beta(?:\.[1235])?)?\z")&&App.HasThinkingOptions(App.Here))
     warning=App.T("旧版无法管理趣味思考设置。请先导出普通偏好，在设置中搜索「趣味思考」并恢复匹配项，等待保存后再回退。\n\n",
       "The older build cannot manage Playful thinking. Export preferences. In Settings, search for Playful thinking and choose Reset matches. Wait for the save before rolling back.\n\n");
   if(System.Text.RegularExpressions.Regex.IsMatch(v,@"\A1\.(?:0\.\d+|1\.0)(?:-|\z)")&&App.HasLiveAgentOption(App.Here))
     warning+=App.T("旧版不识别右栏状态设置。请先重新开启「子智能体实时状态」并等候保存完成。\n\n",
       "The older build cannot read the live subagent status preference. Turn live subagent status back on and wait for it to save before rolling back.\n\n");
   if(System.Text.RegularExpressions.Regex.IsMatch(v,@"\A(?:0\.\d+\.\d+|1\.(?:[0-3]\.\d+|4\.[01]))(?:-|\z)")&&App.HasUxOptions(App.Here))
     warning+=App.T("旧版维护工具不识别新版偏好文件。建议先导出普通偏好，再将 v1.5 新增的外观、快捷键、预算、订阅费、提醒和侧栏上下文偏好恢复默认，等待保存完成后再回退。\n\n",
       "The older maintenance tool cannot manage the new preferences file. Export preferences, then reset v1.5 appearance, shortcuts, budgets, subscription fee, alerts and sidebar context to their defaults and wait for them to save before rolling back.\n\n");
   if(System.Text.RegularExpressions.Regex.IsMatch(v,@"\A(?:0\.\d+\.\d+|1\.[0-6]\.\d+)(?:-|\z)"))warning+=KekeWarning(App.Here,false);
   else if(System.Text.RegularExpressions.Regex.IsMatch(v,@"\A1\.7\.0(?:-|\z)"))warning+=KekeWarning(App.Here,true);
   if(System.Text.RegularExpressions.Regex.IsMatch(v,@"\A(?:0\.\d+\.\d+|1\.(?:[0-7]\.\d+|8\.[01]))(?:-|\z)")&&App.HasCurrencyOption(App.Here))
     warning+=App.T("旧版不支持预算和月费的独立币种，统计可能暂停。","The older version cannot read separate currencies for budgets and monthly fees. Statistics may pause. ")+App.CurrencyAdvice()+"\n\n";
   return warning+App.T("已写入 Codex 的对话设置将保留。\n\n","Chat settings saved to Codex will be kept.\n\n")+App.T("将于下一次完全启动时恢复 ","On the next full restart, restore ")+v+App.T("。继续吗？",". Continue?");
 }
 void UpdateUndo(){
   string pending=report.Get("pending"),previous=report.Get("previous");
   bool cancel=pending!=""&&report.Yes("cancellable");
   undo.Text=cancel?App.T("取消本次安装","Cancel install"):
     pending!=""&&pending==previous?App.T("下次启动回退","Rollback queued"):App.T("回退上一版","Roll back");
   undo.Enabled=!busy&&(cancel||(pending==""&&previous!=""&&report.Get("trial")==""&&!report.Yes("confirming")));
 }
 void Rollback(){
   if(!undo.Enabled)return;
   if(report.Yes("cancellable")){
     var pending=report.Get("pending");
     if(pending!=""&&Ask(App.T("取消安装 ","Cancel installation of ")+pending+
         App.T("？已下载的包会保留，此版本不会自动安装。","? The download will be kept for manual installation.")))
       Do("cancelInstall",App.T("正在取消安装安排","Canceling scheduled installation"),pending);
     return;
   }
   string v=report.Get("previous");if(v==""){progress.Text=App.T("暂无可恢复的 DexGraft 版本，请先重新检测。","No previous DexGraft version is available. Try Refresh first.");return;}
   if(Ask(RollbackPrompt(v)))Do("rollback",App.T("正在校验上一版本","Verifying previous version"),v);
 }
 static string ReleasePreview(string raw){
   var split=System.Text.RegularExpressions.Regex.Split(raw,@"(?im)^#{1,3}[ \t]+English[ \t]*\r?$");
   if(split.Length>1&&!String.IsNullOrWhiteSpace(split[App.English?1:0]))raw=split[App.English?1:0];
   string text=System.Text.RegularExpressions.Regex.Replace(raw,@"(?m)!?\[([^\]\r\n]{1,256})\]\([^\r\n)]*(?:\)|$)","$1");
   text=System.Text.RegularExpressions.Regex.Replace(text,@"(?im)^#{1,3}[ \t]+|https?://[^\s<>]+|\*\*|[\x00-\x09\x0b-\x1f\x7f\u202A-\u202E\u2066-\u2069]","").Trim();
   return text.Length>440?text.Substring(0,Char.IsHighSurrogate(text[439])?439:440)+"…":text;
 }
 // A decision about a verified package also settles any download offer
 // for the same release. A newer candidate still has its own decision.
 bool OfferDownloaded(Data d,Func<string,bool> ask,Action<string> installVersion){
   string ready=d.Get("downloaded");
   if(ready=="")return false;
   if(ask(App.T("启用已下载的 ","Enable downloaded version ")+ready+App.T("？下次完全启动时生效。"," on the next full restart?"))){
     installVersion(ready);
     return true;
   }
   if(d.Get("latest")!=ready)return false;
   progress.Text=App.T("已保留下载包，未安排安装。","Download kept. No installation scheduled.")+"  "+ready;
   return true;
 }
 void PlaceTransfer(){
   progress.SetBounds(D(30),D(500)+AutoScrollPosition.Y,D(491),D(30));
 }
 void BeginTransfer(){
   transfer=new System.Threading.CancellationTokenSource();
   PlaceTransfer();
   transferBar.Value=0;transferBar.Style=ProgressBarStyle.Marquee;
   transferBar.Visible=cancelDownload.Visible=cancelDownload.Enabled=true;
 }
 void ReportTransfer(System.Threading.CancellationTokenSource job,int received,int total){
   if(job!=transfer||job.IsCancellationRequested)return;
   transferBar.Style=ProgressBarStyle.Continuous;
   transferBar.Value=(int)((long)received*transferBar.Maximum/total);
   var label=received==total?App.T("正在验证","Verifying"):App.T("正在下载","Downloading");
   progress.Text=String.Format("{0}    {1:0.#}%    {2:0.0} / {3:0.0} MiB",label,transferBar.Value/10d,received/1048576d,total/1048576d);
 }
 void CancelTransfer(){
   if(transfer==null||transfer.IsCancellationRequested)return;
   cancelDownload.Enabled=false;
   progress.Text=App.T("正在取消下载…","Canceling download…");
   transfer.Cancel();
 }
 void EndTransfer(){
   transfer.Dispose();transfer=null;
   transferBar.Visible=cancelDownload.Visible=false;
   transferBar.Style=ProgressBarStyle.Continuous;
   progress.SetBounds(D(30),D(500)+AutoScrollPosition.Y,D(644),D(43));
   FocusControl(updates);
 }
 void Download(string latest){
   if(busy||preview)return;
   BeginTransfer();
   var job=transfer;
   IProgress<Tuple<int,int>> updatesForJob=new Progress<Tuple<int,int>>(p=>ReportTransfer(job,p.Item1,p.Item2));
   Run(App.T("正在连接下载服务…","Connecting to the download service…"),delegate{
     var result=App.Download(App.Here,latest,(n,total)=>updatesForJob.Report(Tuple.Create(n,total)),job.Token);
     if(result.Get("downloaded")!=latest)throw new Exception("UPDATE_CHANGED");
     return result;
   },d=>Do("install",App.T("正在安排安装","Scheduling installation"),latest));
 }
 void Check(){
   Run(App.T("正在检查版本","Checking version"),()=>App.Call(App.Here,"check"),d=>{
     ShowProduct(d);
     if(d.Get("pending")!=""){progress.Text=App.T("已排入下次启动  ","Queued for the next start  ")+d.Get("pending");return;}
     if(OfferDownloaded(d,Ask,v=>Do("install",App.T("正在校验更新","Verifying update"),v)))return;
     if(d.Get("status")=="unconfigured"){progress.Text=App.T("尚未配置正式发布仓库和公钥，本次未联网。","No release repository or public key is configured. No network request was made.");return;}
     if(!d.Yes("available")){progress.Text=d.Get("status")=="no-release"?App.T("此渠道尚未发布版本。","No releases on this channel yet."):App.T("当前已是最新版本。","You are up to date.");return;}
     if(d.Yes("manualOnly")){progress.Text=App.T("此版本缺少签名清单，请在官方 GitHub 发布页手动获取。","This version lacks a signed manifest. Use the official GitHub Releases page.");return;}
     var latest=d.Get("latest");string log=ReleasePreview(d.Get("notes"));
     string package=d.Get("kind")=="adapter"?App.T("适配器增量","Adapter update"):
       d.Get("distribution")=="portable"?App.T("完整便携包","Full portable ZIP"):App.T("完整安装包","Full installer");
     if(Ask(App.T("下载并验证 DexGraft ","Download and verify DexGraft ")+latest+" · "+package+App.T("，于下次完全启动时生效？\n\n"," for the next full restart?\n\n")+log))
       Download(latest);
   });
 }
 static string UninstallPrompt(){
   return App.T("两种卸载方式都会还原入口、删除缓存和隐私选择。重装后将重新应用默认隐私设置。\n已写入 Codex 的对话设置、原始会话与手动导出文件均会保留。",
     "Both choices restore shortcuts and delete caches and privacy choices. Reinstalling restores privacy defaults.\nYour Codex chat settings, original sessions and manual exports stay in place.");
 }
 void ShowRemoval(bool open){
   if(busy||setup||transition!=""||removalOpen==open)return;
   if(open){savedReuse=reuse.Checked;savedLogin=login.Checked;reuse=login=null;}
   removalOpen=open;
   SuspendLayout();
   try{
     ClearView();
     DrawView();
     if(!open){
       if(report.Count>0)ShowState(report);
       reuse.Checked=savedReuse;login.Checked=savedLogin;
     }
   }finally{ResumeLayout(true);}
   FocusControl(open?cancelRemoval:del);
 }
 void RemovalView(){
   headline.Text=App.T("卸载 DexGraft","Uninstall DexGraft");
   info.Text=App.T("请先完全退出客户端和托盘，再选择要保留的设置。","Quit the app and tray process first, then choose what to keep.");
   Warning(UninstallPrompt(),116,86);
   cancelRemoval=B(App.T("取消并返回","Cancel and return"),30,458,196,()=>ShowRemoval(false));
   L(App.T("保留普通偏好","Keep general preferences"),30,223,365,32,11,true);
   L(App.T("重装时可以继续使用现有偏好。","Keep your preferences for a later reinstall."),30,256,365,47,9.5f,false,soft).TextAlign=ContentAlignment.TopLeft;
   keepRemoval=B(App.T("保留普通偏好并卸载","Uninstall and keep preferences"),402,238,272,()=>SubmitRemoval(false),false,44);
   Rule(311);
   L(App.T("清除全部插件设置","Remove all add-on settings"),30,323,365,32,11,true,danger);
   L(App.T("同时删除普通偏好，包括自定义词和预算。","Also delete preferences, custom phrases and budgets."),30,356,365,58,9.5f,false,soft).TextAlign=ContentAlignment.TopLeft;
   purgeRemoval=B(App.T("清除插件设置并卸载","Uninstall and delete settings"),402,338,272,()=>SubmitRemoval(true),false,44);
   Style(purgeRemoval,ActionTone.Danger);
   Rule(436);
   progress.Text=App.T("按 Esc 返回维护中心，不作更改。","Press Esc to return to Maintenance without changes.");
 }
 void SubmitRemoval(bool purge){
   if(!removalOpen||busy||preview)return;
   Run(App.T("检查退出状态并恢复入口","Checking for active tasks and restoring shortcuts"),delegate{App.Remove(purge);return new Data();},d=>Close());
 }
 void Uninstall(){
   if(!App.Same(App.Here,App.Target)||!File.Exists(Path.Combine(App.Here,"installed.flag"))){
     if(Ask(App.T("这是便携副本。还原由此副本创建的入口吗？完全退出后可自行移除解压目录。","This is a portable copy. Restore its shortcuts? Once fully closed, its folder can be removed.")))Do("restore",App.T("正在还原入口","Restoring shortcuts"));return;
   }
   ShowRemoval(true);
 }
}
}
