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

 // An older reader rejects unknown keys even in an interrupted previous
 // slot. Inspect this bounded file only for an incompatible rollback.
 static string ReadUxOptions(string home){
   if(!HasUxOptions(home))return ""; // Checks ancestors, runtime and leaf.
   string path=Path.Combine(home,".runtime","ux-options.json");
   using(var file=File.OpenRead(path)){
     if(file.Length>8192)throw new Exception("IMPORT_INVALID");
     using(var reader=new StreamReader(file,new UTF8Encoding(false,true),false))return reader.ReadToEnd();
   }
 }
 internal static bool HasKekeOption(string home,bool sizeOnly){
   var raw=ReadUxOptions(home);
   return raw.Contains("\"kekeSize\"")||!sizeOnly&&(raw.Contains("\"keke\"")||raw.Contains("\"kekeReduced\""));
 }
 internal static bool HasCurrencyOption(string home){
   // The pinned writer omits these fields when a legacy reader can
   // reconstruct the same currencies, including for empty amounts.
   return Regex.IsMatch(ReadUxOptions(home),@"""(?:budgetCurrency|subFeeCurrency)""\s*:");
 }
 internal static string CurrencyAdvice(){
   return T("请先保存偏好 JSON。将已填预算和月费改用报表币种并核对数值，或清空金额并恢复本组默认。空金额的自选币种也需恢复默认。等待保存完成。",
     "Save preferences as JSON first. Use the report currency for each budget or monthly fee and verify the amounts, or clear them and reset the group. Reset custom currencies for blank amounts too. Wait for the save to finish.");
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
