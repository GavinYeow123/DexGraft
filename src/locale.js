// One static source|translation per line. Spaces are meaningful; encode a
// final space as \x20. Template literals normalize CRLF in the source.
function messageTable(source) {
  const result=Object.create(null);
  for(const line of source.split('\n')){
    if(!line || line.startsWith('// '))continue;
    const [key,text,...extra]=line.split('|');
    if(!key || !text || extra.length || Object.hasOwn(result,key))throw Error('WIDGET_MESSAGES');
    result[key]=text;
  }
  return result;
}

// The source language doubles as a lossless fallback. Only static message
// keys enter the dictionary. Interpolated values are data, never search keys.
function translator(locale) {
  const english=locale==='en'?Object.assign(Object.create(null),
    detailMessages(),detailMessages2(),coreMessages()):null;
  return function message(parts,...values) {
    if(typeof parts==='string') return english?.[parts]??parts;
    if(!english) return String.raw({raw:parts},...values);
    let key=parts[0];
    for(let i=0;i<values.length;i++) key+='{'+i+'}'+parts[i+1];
    // Count-first labels can opt in to a literal singular form.
    if(!parts[0] && values.length===1 && (values[0]===1 || values[0]==='1')){
      const one=english['1'+parts[1]];
      if(one)return one;
    }
    const translated=english[key];
    if(!translated) return String.raw({raw:parts},...values);
    return translated.replace(/\{(\d+)\}/g,(_,i)=>String(values[i]));
  };
}

function compactEnglish(n) {
  if(!Number.isFinite(n))return '—';
  if(Math.abs(n)<1000)return fmt(n);
  const unit=Math.abs(n)>=1e9?3:Math.abs(n)>=1e6?2:1;
  return Number((n/1000**unit).toFixed(unit===1?1:2))+['','K','M','B'][unit];
}
