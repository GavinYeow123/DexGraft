import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectLine} from '../src/rollout.mjs';

const response='response_item';
const line=(payload,type=response)=>JSON.stringify({type,payload});
const project=payload=>projectLine(line(payload),response,false,true).payload;
const input=text=>({type:'input_text',text});
const message=(role,...blocks)=>({type:'message',content:blocks,role});

test('context weights are opt-in, classify individual blocks, and never count prior generated output',()=>{
  const payload=message('developer',input('abcd'),input('测试'),input('<skills_instructions>'),
    input('<skill>'),input('<permissions instructions>'),input('<user_instructions>'),
    input('# AGENTS.md instructions'),input('<recommended_plugins>'),input('<tools>'));
  assert.deepEqual({...projectLine(line(payload),response).payload},{type:'message'});
  assert.equal(projectLine(line(payload),response,true,true),null);
  assert.deepEqual(project(payload).weights,{developer:3,skills:8,rules:18,plugins:6,tools:2});
  assert.deepEqual(project(message('user',input('x<skill>'),input('<environment_context>'))).weights,
    {user:2,environment:6});
  assert.deepEqual(project(message('system',input('ab\n"'),input(''))).weights,{system:1});
  assert.deepEqual(project({...payload,type:'agent_message',content:[input('<tools>')]}).weights,{agents:2});
  assert.deepEqual(project({...payload,role:'assistant'}).weights,{});
  assert.deepEqual(project({...payload,role:'user_alias'}).weights,{});
  assert.deepEqual(project({...payload,type:'reasoning'}).weights,{});
  const escaped=line(message('user',input('中a文'))).replace('中','\\u4e2d');
  assert.deepEqual(projectLine(escaped,response,false,true).payload.weights,{user:3});
});

test('structural metrics skip images, opaque fields, tool arguments, nested imitations and unknown forms',()=>{
  const image={type:'input_image',image_url:'data:...',text:'xxx'};
  const opaque={type:'encrypted_content',text:'xxx',data:'xxx'};
  const fake={type:'other',content:[input('abc')]};
  assert.deepEqual(project(message('user',opaque,image,fake)).weights,{});
  assert.deepEqual(project({type:'custom_tool_call_output',output:[image,opaque,input('中文')]}).weights,{results:2});
  assert.deepEqual(project({type:'function_call_output',output:'abcd',name:'mcp__x'}).weights,{results:1});
  assert.deepEqual(project({type:'function_call',arguments:'xxx',output:'xxx'}).weights,{});
  assert.deepEqual(project({type:'tool_output',output:'xxx'}).weights,{});
  const tools=[{description:'a',name:'functions',tools:[{name:'mcp__nested'}]},
    {name:'mcp__local'},{name:'mcpOther'}];
  const amount=t=>Math.ceil(JSON.stringify(t).length/4);
  assert.deepEqual(project({type:'additional_tools',tools}).weights,
    {tools:amount(tools[0])+amount(tools[2]),mcp:amount(tools[1])});
  const duplicate=line(message('user',input('x'))).replace('"text":','"text":"SECRET","text":');
  assert.throws(()=>projectLine(duplicate,response,false,true),/INVALID_ROW/);
});

test('no JSON decoding or retention of raw content, dynamic tool names, arguments, or results',()=>{
  const secret='SECRET'.repeat(5000)+'\\"';
  const original=JSON.parse;
  try {
    JSON.parse=(s,...args)=>{
      assert(!s.includes('SECRET'));
      return original(s,...args);
    };
    for (const payload of [
      message('developer',input(secret),{type:'input_image',image_url:secret}),
      {type:'agent_message',content:[input(secret),{type:'encrypted_content',text:secret}]},
      {type:'additional_tools',tools:[{name:'mcp__'+secret,description:secret,[secret]:secret}]},
      {type:'function_call',call_id:'a',arguments:secret,name:secret},
      {type:'function_call_output',output:secret}
    ]) {
      const projected=project(payload);
      assert.doesNotMatch(JSON.stringify(projected),/SECRET|input_text|description|arguments|mcp__/);
      assert(Object.values(projected.weights).every(Number.isSafeInteger));
      assert.deepEqual(Object.keys(projected).sort(),['type','weights',...(payload.call_id?['call_id']:[])].sort());
    }
  } finally { JSON.parse=original; }
});

test('only detailed event projection selects child activity fields, metadata-only projection stays narrow',()=>{
  const activity={type:'SubAgentActivity',id:'item',model:'model',reasoning_effort:'high',
    kind:'started',agent_thread_id:'child',agent_path:'/root/example'};
  const event=line({type:'item_completed',item:{...activity,body:'SECRET',input:'SECRET'}},'event_msg');
  assert.deepEqual({...projectLine(event,'event_msg',false,true).payload.item},activity);
  assert.deepEqual({...projectLine(event,'event_msg').payload.item},{type:'SubAgentActivity',id:'item'});
  assert.equal(projectLine(event,'event_msg',true,true).payload.item,undefined);
  const header=s=>line({id:'child',parent_thread_id:'parent',source:{subagent:s}},'session_meta');
  const full=header({thread_spawn:{parent_thread_id:'parent',agent_path:'SECRET'}});
  const projected=projectLine(full,'session_meta').payload;
  assert.equal(projected.parent_thread_id,'parent');
  assert.equal(projected.source.subagent.thread_spawn.parent_thread_id,'parent');
  assert.doesNotMatch(JSON.stringify(projected),/SECRET/);
  const meta=projectLine(full,'session_meta',true,true).payload;
  assert.equal(meta.source.subagent,true);
  assert.equal(meta.parent_thread_id,undefined);
  for (const s of [{},'SECRET',[],{other:'SECRET'}]) {
    assert.equal(projectLine(header(s),'session_meta').payload.source.subagent,true);
  }
  assert.equal(projectLine(header(null),'session_meta').payload.source.subagent,null);
});

test('metadata projection selects numeric context only and never decodes private strings as counters',()=>{
  const project=info=>projectLine(line({type:'token_count',info,message:'PRIVATE',cwd:'PRIVATE',rate_limits:{plan_type:'PRIVATE'}},
    'event_msg'),'event_msg',true).payload;
  const clean={model_context_window:100,last_token_usage:{input_tokens:70,output_tokens:5,total_tokens:75}};
  const safe=project({...clean,last_token_usage:{...clean.last_token_usage,cached_input_tokens:30,extra:'PRIVATE'},
    total_token_usage:clean.last_token_usage,content:'PRIVATE'});
  assert.deepEqual(JSON.parse(JSON.stringify(safe)),{type:'token_count',info:clean});
  const invalid=project({model_context_window:'PRIVATE',last_token_usage:{total_tokens:'PRIVATE',input_tokens:true,output_tokens:{}}});
  assert.deepEqual(JSON.parse(JSON.stringify(invalid.info)),{last_token_usage:{}});
});
