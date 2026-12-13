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
