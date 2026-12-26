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

 // The settings writer emits companion keys only for non-default choices.
 // An old reader rejects unknown keys even in an interrupted previous slot.
 // Only inspect this bounded file after the user requests an older version.
 internal static bool HasKekeOption(string home,bool sizeOnly){
   if(!HasUxOptions(home))return false; // Checks ancestors, runtime and leaf.
   string path=Path.Combine(home,".runtime","ux-options.json");
   using(var file=File.OpenRead(path)){
     if(file.Length>8192)throw new Exception("IMPORT_INVALID");
     using(var reader=new StreamReader(file,new UTF8Encoding(false,true),false)){
       var raw=reader.ReadToEnd();
       return raw.Contains("\"kekeSize\"")||!sizeOnly&&(raw.Contains("\"keke\"")||raw.Contains("\"kekeReduced\""));
     }
   }
 }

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
