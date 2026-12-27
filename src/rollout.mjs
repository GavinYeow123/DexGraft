// Projection for mixed rollout records. Skip unselected strings in place, including
// summaries, replacement history, messages, tool output and instruction fields.
// A JSON reviver would materialize them all before it could discard them.
const fields=(...keys)=>Object.fromEntries(keys.map(key=>[key,true]));
const usage=fields('input_tokens','output_tokens','cached_input_tokens','reasoning_output_tokens',
  'total_tokens','cache_write_input_tokens');
const ids=fields('thread_id','turn_id','response_id','model');
const windowId=fields('salt','ordinal','value');
const marker={...fields('compaction_response_id','trigger'),window_id:windowId};
const windows=fields('used_percent','window_minutes','resets_at');
const subagent={thread_spawn:fields('parent_thread_id')};
const common={
  session_meta:{...fields('id','cli_version','forked_from_id'),source:{subagent:'present'}},
  turn_context:fields('model','effort','turn_id','thread_id'),
  event_msg:{...fields('type','thread_id','turn_id','started_at','status','success'),
    error:'present',thread_settings:fields('model','reasoning_effort','effort')}
};
const schemas={
  ...common,
  // Tool identifiers are hashed immediately for replay protection. No names,
  // arguments, input, tool results or message fields are selected.
  response_item:fields('type','thread_id','turn_id','call_id','id'),
  session_meta:{...common.session_meta,cwd:true,parent_thread_id:true,source:{subagent}},
  turn_context:{...common.turn_context,cwd:true},
  token_usage_record:{...ids,...fields('kind','role'),usage,turn_token_usage:usage,thread_token_usage:usage},
  compacted:{...marker,thread_id:true,turn_id:true},
  event_msg:{...common.event_msg,...marker,call_id:true,duration_ms:true,time_to_first_token_ms:true,
    ...fields('started_at_ms','completed_at_ms','startedAtMs','completedAtMs'),
    content_token_count:'number',item:{...fields('type','id'),phase:'replyPhase'},
    info:{model_context_window:true,last_token_usage:usage,total_token_usage:usage,last_usage_includes_reasoning:true},
    rate_limits:{limit_id:true,plan_type:true}}
};
const metadata={...common,token_usage_record:ids,
  event_msg:{...common.event_msg,info:{model_context_window:true,
    last_token_usage:fields('input_tokens','output_tokens','total_tokens')}}};
// Optional provider extensions, never inferred from the selected model.
// Bound strings before decoding. ModelCache validates each value before use.
const requestRecord={...schemas.token_usage_record,server_model:'requestField',
  response_model:'requestField',system_fingerprint:'requestField'};
// A visible agent list needs a verified parent, turn boundaries and paired
// item types. Do not project usage, paths, names of tools or their arguments.
const liveChild={
  session_meta:{...fields('id','forked_from_id','parent_thread_id'),source:{subagent}},
  token_usage_record:fields('thread_id','turn_id','response_id','kind','role'),
  event_msg:{...fields('type','thread_id','turn_id','started_at','status','success','duration_ms'),
    error:'present',item:fields('type','id')}
};

// These projections are opt-in. Untrusted strings become only lengths or a
// fixed enum. Never return a block, a tool definition, or a plaintext prefix.
const block={type:'blockType',text:'measure'};
const definition={name:'mcp'};
const detailed={
  ...schemas,
  event_msg:{...schemas.event_msg,item:{...schemas.event_msg.item,...fields('agent_thread_id','agent_path','model','reasoning_effort','kind')}},
  response_item:{...schemas.response_item,role:'role',content:'blocks',tools:'definitions',output:'output'}
};
// Classify only the declared tool identifier. Never inspect arguments, commands or results.
function toolMotion(name) {
  const tool=name.split('__').at(-1);
  if (/^(?:(?:update|create|write|record|save)_(?:plan|notes?)|take_notes?|plan)$/i.test(tool)) return 'notes';
  if (/^(?:check|verify|validate|review|test|lint|run_tests?)(?:_|$)/i.test(tool)) return 'check';
  if (/^(?:read|get|list|open|fetch|describe|view|inspect|lookup|query|show|load|batch_read)(?:_|$)/i.test(tool)) return 'read';
  if (/^(?:edit|write|update|append|patch|apply_patch|create|insert|replace|save|set|delete|remove|move|rename)(?:_|$)/i.test(tool)) return 'edit';
  if (/^(?:run|execute|exec|test|build|compile|exec_command)(?:_|$)/i.test(tool)) return 'run';
  if (/^(?:wait|poll|sleep)(?:_|$)/i.test(tool)) return 'wait';
  if (/^(?:search|find|grep|graph_search|web_search)(?:_|$)/i.test(tool)) return 'search';
}
const motionSchemas=[schemas,detailed].map(s=>({
  response_item:{...s.response_item,name:'motion'},
  event_msg:{...s.event_msg,tool:'motion',invocation:{tool:'motion'},item:{...s.event_msg.item,tool:'motion'}}
}));
const prefixes=[
  ['<environment_context>','environment'],['<skills_instructions>','skills'],['<skill>','skills'],
  ['<permissions instructions>','rules'],['<user_instructions>','rules'],['# AGENTS.md instructions','rules'],
  ['<tools>','tools'],['<recommended_plugins>','plugins']
];
function add(map,key,n) {
  if (n>0) map[key]=(map[key]||0)+n;
}
function weights({type,role,content,tools,output}) {
  if (type==='additional_tools') return tools||{};
  if (type==='custom_tool_call_output' || type==='function_call_output') return output||{};
  const result={};
  if (type==='agent_message') role='agents';
  else if (type!=='message' || !role) return result;
  for (const [key,n] of Object.entries(content||{}))
    add(result,role==='agents'||key==='plain'?role:key,n);
  return result;
}

// Fast path for the ordinary envelope. A nested "type" must never select a
// schema. For reordered fields, walk the JSON once with only the outer type
// selected, skipping all payload strings in place.
const scopedHeader={...common.session_meta,...fields('account_scoped','creator_account_id','creator_user_id','model_provider','parent_thread_id')};
const typeOnly=Symbol('type');
export const prefixType=head=>/^\s*\{\s*(?:"timestamp"\s*:\s*"[-+0-9:.TZ]+"\s*,\s*)?"type"\s*:\s*"(\w+)"/.exec(head)?.[1];
export function envelopeType(line) {
  const type=prefixType(line.slice(0,640));
  if (type) return type;
  if (!/"(?:session_meta|turn_context|token_usage_record|event_msg|response_item|compacted)"/.test(line)) return null;
  try {return projectLine(line,typeOnly);} catch {return null;}
}
export function projectLine(line,type,metadataOnly=false,details=false,childRefs=details,liveOnly=false,requests=false,companion=false) {
  // Child discovery needs only the activity event. Never enable message or
  // tool-output measurement when the context breakdown is disabled.
  const expanded=type==='event_msg'?childRefs:details;
  const motion=companion&&!metadataOnly&&!liveOnly?motionSchemas[expanded?1:0][type]:null;
  const payload=motion|| (metadataOnly==='weekly' && type==='session_meta'?scopedHeader:
    requests===true && type==='token_usage_record' && !liveOnly && !metadataOnly
    ?requestRecord:(liveOnly?liveChild:metadataOnly?metadata:expanded?detailed:schemas)[type]);
  if (!payload && type!==typeOnly) return null;
  let pos=0;
  const invalid=()=>{throw Error('INVALID_ROW');};
  const space=/[\n\r\t ]*/y;
  const atom=/(?:null|true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/y;
  const quote=/["\\\x00-\x1f]/g;
  function next() {
    space.lastIndex=pos;
    space.test(line);
    pos=space.lastIndex;
    return line[pos];
  }
  function string(limit) {
    const start=pos++;
    for (;;) {
      quote.lastIndex=pos;
      if (!quote.test(line)) invalid();
      pos=quote.lastIndex;
      if (line[pos-1]==='"') break;
      if (line[pos-1]!=='\\') invalid();
      const escape=line[pos++];
      if (escape==='u') {
        if (!/^[a-f0-9]{4}$/i.test(line.slice(pos,pos+4))) invalid();
        pos+=4;
      } else if (!'"\\/bfnrt'.includes(escape)) invalid();
    }
    if (!limit) return;
    if (pos-start>limit) invalid();
    return JSON.parse(line.slice(start,pos));
  }
  // A coarse weight, not a tokenizer. Work on the validated span in place.
  // Four ASCII characters or one CJK character contribute roughly one token.
  // Count a JSON escape once instead of charging for its serialized spelling.
  function measure(start,end) {
    let units=0;
    for (let i=start;i<end;i++) {
      let c=line.charCodeAt(i);
      if (c===92) {
        if (line[++i]==='u') {
          c=parseInt(line.slice(i+1,i+5),16);
          i+=4;
        } else c=32;
      }
      units+=c<128?1:c<0x2e80?2:4;
    }
    return Math.ceil(units/4);
  }
  function metric(spec,start,end) {
    if (spec==='replyPhase')
      return end-start==='final_answer'.length && line.startsWith('final_answer',start)?'final_answer':undefined;
    if (spec==='requestField') {
      if (end-start<=48) return JSON.parse(line.slice(start-1,end+1));
      return;
    }
    if (spec==='motion') return end-start<=192?toolMotion(line.slice(start,end)):undefined;
    if (spec==='mcp') return line.startsWith('mcp__',start);
    if (spec==='role' || spec==='blockType') {
      const allowed=spec==='role'?['user','developer','system']:['text','input_text'];
      return allowed.find(s=>s.length===end-start && line.startsWith(s,start));
    }
    if (spec==='measure') {
      const key=prefixes.find(([s])=>line.startsWith(s,start))?.[1]||'plain';
      return {key,n:measure(start,end)};
    }
    if (spec==='output') {
      const n=measure(start,end);
      return n?{results:n}:{};
    }
  }
  function value(spec,depth) {
    if (depth>96) invalid();
    const c=next();
    const start=pos;
    const present=spec==='present' || spec===subagent;
    if (c==='"') {
      if (spec===true || spec===windowId) return string(8192);
      string(0);
      if (present) return true;
      if (spec) return metric(spec,start+1,pos-1);
      return;
    }
    if (c!=='{' && c!=='[') {
      atom.lastIndex=pos;
      if (!atom.test(line)) invalid();
      pos=atom.lastIndex;
      if (present) return c==='n'?null:true;
      return spec===true || spec==='number' && /[0-9]/.test(c)?JSON.parse(line.slice(start,pos)):undefined;
    }
    if (spec===true) invalid();
    const obj=c==='{', end=obj?'}':']';
    const out=obj && spec && typeof spec==='object'?Object.create(null):undefined;
    const totals=!obj && (spec==='blocks' || spec==='output' || spec==='definitions')?{}:null;
    pos++;
    if (next()!==end) {
      for (;;) {
        let selected,key;
        if (obj) {
          if (next()!=='"') invalid();
          if (spec===definition || spec===block) {
            // Even arbitrary keys within a tool definition or a content
            // block must not be materialized for this projection.
            const offset=pos+1;
            string(0);
            for (const k in spec) if (k.length===pos-offset-1 && line.startsWith(k,offset)) key=k;
          } else key=string(out?256:0);
          if (next()!==':') invalid();
          pos++;
          if (out && key!=null) {
            if (Object.hasOwn(out,key)) {
              // A duplicated extension cannot invalidate the usage counters.
              if (spec!==requestRecord || spec[key]!=='requestField') invalid();
              out[key]=undefined;
            } else if (Object.hasOwn(spec,key)) {
              selected=spec[key];
              // Skip non-numeric impostors without ever decoding their strings.
              if ((spec===metadata.event_msg.info || spec===metadata.event_msg.info.last_token_usage) &&
                  selected===true && !/[0-9]/.test(next())) selected=undefined;
            }
            else if (spec===schemas.event_msg.rate_limits && /^[a-z][\w.-]{0,47}$/i.test(key)) selected=windows;
          }
        } else if (totals) {
          selected=spec==='definitions'?definition:block;
          next();
        }
        const from=pos;
        const item=value(selected,depth+1);
        if (totals) {
          if (selected===definition && item) add(totals,item.name?'mcp':'tools',measure(from,pos));
          if (selected===block && item?.type && item.text)
            add(totals,spec==='output'?'results':item.text.key,item.text.n);
        } else if (selected) out[selected==='motion'?'motion':key]=item;
        if (next()!==',') break;
        pos++;
      }
    }
    if (line[pos++]!==end) invalid();
    if (spec===subagent && out?.thread_spawn?.parent_thread_id) return out;
    return present?true:totals||out;
  }
  if (type===typeOnly) {
    const row=value({type:true},0);
    return next()===undefined?row?.type:null;
  }
  const row=value(type==='response_item' || type==='event_msg' && (!metadataOnly || liveOnly)
    ? {type:true,timestamp:true,thread_id:true,turn_id:true,payload}
    : {type:true,timestamp:true,payload},0);
  if (next()!==undefined || row?.type!==type || !row.payload) invalid();
  if (payload===detailed.response_item || payload===motionSchemas[1].response_item) {
    const {role,content,tools,output,...ids}=row.payload;
    row.payload=Object.assign(Object.create(null),ids,{weights:weights({type:ids.type,role,content,tools,output})});
  }
  return row;
}
