using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Powertools {
static partial class App {
 // A language switch belongs to this window only. Read the saved language
 // when available, otherwise match the Windows UI for a new installation.
 internal static bool English;
 internal static string T(string zh,string en){return English?en:zh;}

 internal static bool ReadEnglish(string home){
   try{
     string folder=Path.Combine(home,".runtime"),file=Path.Combine(folder,"privacy.json");
     Guard(folder);
     if(!File.Exists(file))return System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName!="zh";
     Plain(file);
     using(var stream=File.OpenRead(file)){
       if(stream.Length>1024)return false;
       using(var input=new StreamReader(stream,new UTF8Encoding(false,true),false)){
         // See src/privacy.mjs#encode. This read controls labels only.
         var match=Regex.Match(input.ReadToEnd(),
           @"\A\{""version"":1,""language"":""en"",""history"":(true|false),"+
           @"""content"":(?:true|false),""pricing"":(?:true|false),"+
           @"""retention"":""(memory|1|7|30)""\}\n\z");
         return match.Success&&(match.Groups[1].Value=="true"||match.Groups[2].Value=="memory");
       }
     }
   }catch{return false;}
 }
}
}
