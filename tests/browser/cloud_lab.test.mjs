import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source = await readFile('src/oh_my_molik/api/admin_static/cloud_lab_client.js', 'utf8');
const {modelsFromPayload, requestJSON, completionText} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
test('OpenCode first, no invented free entitlement or local models', () => {
  const models = modelsFromPayload({data: [{id:'groq/a'}, {id:'ollama/local'}, {id:'opencode_zen/b'}, {id:'open_router/a:free'}, {id:'groq/a'}]});
  assert.deepEqual(models.map(m=>m.id), ['opencode_zen/b','groq/a','open_router/a:free']);
  assert.equal(models[0].freeHint, false);
  assert.equal(models[2].freeHint, true);
});
test('reject malformed and oversized inventory', () => {
  assert.throws(()=>modelsFromPayload({models: []}));
  assert.throws(()=>modelsFromPayload({data:Array.from({length:1001},(_,i)=>({id:`groq/${i}`}))}));
});
test('credentials in headers only; no browser auth, redirects or caching', async () => {
  let seen;
  const data = await requestJSON('/v1/models', {key:'test-secret', fetcher:async (url, options)=>{
    seen={url,options}; return new Response('{"data":[]}');
  }});
  assert.deepEqual(data,{data:[]});
  assert.equal(seen.url,'/v1/models');
  assert.equal(seen.options.headers.Authorization,'Bearer test-secret');
  assert.equal(seen.options.credentials,'omit');
  assert.equal(seen.options.redirect,'error');
  assert.equal(seen.options.cache,'no-store');
});
test('429 is surfaced once, never automatic retries or private errors', async () => {
  let count=0;
  await assert.rejects(requestJSON('/v1/models',{fetcher:async()=>{
    count++;return new Response('secret upstream body',{status:429});
  }}), /429/);
  assert.equal(count,1);
});
test('response cap and route allowlist', async () => {
  await assert.rejects(requestJSON('https://outside.test',{fetcher:()=>{throw Error('must not run')}}));
  await assert.rejects(requestJSON('/v1/models',{fetcher:async()=>new Response('x'.repeat(1048577))}), /limit/);
});
test('plain completion only, tool calls not executed',()=>{
  assert.equal(completionText({choices:[{message:{content:'<script>text</script>'}}]}),'<script>text</script>');
  assert.throws(()=>completionText({choices:[{message:{tool_calls:[{}]}}]}));
});
test('OMM wire IDs preserved while provider refs drive cloud filtering and order',()=>{
  const models = modelsFromPayload({data:[
    {id:'wire-local',provider_model_ref:'llamacpp/model'},
    {id:'wire-cloud',provider_model_ref:'opencode_zen/example'},
    {id:'wire-free',provider_model_ref:'open_router/example:free'},
  ]});
  assert.deepEqual(models.map(m=>m.id),['wire-cloud','wire-free']);
  assert.equal(models[1].freeHint,true);
});
test('Retry-After respects seconds and HTTP dates without shortening long waits', async()=>{
  const {parseRetryAfter} = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const now=Date.parse('2026-10-27T00:00:00Z');
  assert.equal(parseRetryAfter('120',now),now+120000);
  assert.equal(parseRetryAfter('Tue, 27 Oct 2026 01:00:00 GMT',now),now+3600000);
  assert.equal(parseRetryAfter('86400',now),now+86400000);
  for(const value of [null,'','-1','0.5','Infinity','1e10','garbage','9'.repeat(100)]) assert.equal(parseRetryAfter(value,now),null);
});
test('HTTP errors expose safe status/reset metadata, not the upstream body',async()=>{
  await assert.rejects(requestJSON('/v1/chat/completions',{body:{model:'test'},fetcher:async()=>new Response('sensitive body',{status:429,headers:{'Retry-After':'3600'}})}),error=>{
    assert.equal(error.status,429);
    assert.ok(error.retryAt > Date.now()+3590000);
    assert.ok(!error.message.includes('sensitive'));
    return true;
  });
});
test('preview inference explicitly requests strict server routing',async()=>{
  let headers;
  await requestJSON('/v1/chat/completions',{body:{model:'wire-id'},fetcher:async(url,options)=>{
    headers=options.headers; return new Response('{}');
  }});
  assert.equal(headers['X-OMM-Route-Mode'],'strict');
});
const streamModule = () => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
function sseResponse(parts) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({start(controller) {
    for (const part of parts) controller.enqueue(typeof part === 'string' ? encoder.encode(part) : part);
    controller.close();
  }}), {headers:{'Content-Type':'text/event-stream'}});
}
test('SSE handles split UTF-8/CRLF and requires explicit completion',async()=>{
  const {streamCompletion}=await streamModule();
  const bytes=new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Xin chào"},"finish_reason":null}]}\r\n\r\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\r\n\r\ndata: [DONE]\r\n\r\n');
  let body, headers;
  const output=[];
  const result=await streamCompletion({model:'wire-id',prompt:'test',onText:t=>output.push(t),fetcher:async(url,options)=>{
    body=JSON.parse(options.body);headers=options.headers;
    return sseResponse([...bytes].map(b=>new Uint8Array([b])));
  }});
  assert.equal(result,'Xin chào'); assert.equal(output.at(-1),'Xin chào');
  assert.equal(body.stream,true); assert.equal(headers['X-OMM-Route-Mode'],'strict');
});
test('SSE fails closed on tool calls, malformed frames and missing terminal',async()=>{
  const {streamCompletion}=await streamModule();
  for(const data of [
    'data: {"choices":[{"delta":{"tool_calls":[{}]}}]}\n\n',
    'data: {not json}\n\n',
    'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n',
    'data: {"error":{"message":"secret"}}\n\n',
    'data: [DONE]\n\n',
  ]) {
    await assert.rejects(streamCompletion({model:'id',prompt:'test',onText:()=>{},fetcher:async()=>sseResponse([data])}),error=>!error.message.includes('secret'));
  }
});
test('SSE caps visible output and abort prevents late text',async()=>{
  const {streamCompletion}=await streamModule();
  await assert.rejects(streamCompletion({model:'id',prompt:'test',onText:()=>{},fetcher:async()=>sseResponse(['data: '+JSON.stringify({choices:[{delta:{content:'x'.repeat(65537)}}]})+'\n\n'])}), /limit/);
  const controller=new AbortController();controller.abort();let emitted=false;
  await assert.rejects(streamCompletion({model:'id',prompt:'test',signal:controller.signal,onText:()=>{emitted=true},fetcher:async()=>sseResponse(['data: {"choices":[{"delta":{"content":"late"}}]}\n\n'])}));
  assert.equal(emitted,false);
});

// A body may stall even when headers have arrived. Cancellation must not rely
// on a fetch implementation waking reader.read() on our behalf.
test('abort settles stalled JSON and SSE reads and cancels their bodies', async()=>{
  const {streamCompletion}=await streamModule();
  for (const streaming of [false,true]) {
    const controller=new AbortController();
    let cancelled=false, ready;
    const opened=new Promise(resolve=>{ready=resolve});
    const fetcher=async()=>{
      const body=new ReadableStream({start(){ready()}, cancel(){cancelled=true}});
      return new Response(body,{headers:{'Content-Type':streaming?'text/event-stream':'application/json'}});
    };
    const pending=streaming
      ? streamCompletion({model:'id',prompt:'test',onText:()=>assert.fail('late text'),signal:controller.signal,fetcher})
      : requestJSON('/v1/models',{signal:controller.signal,fetcher});
    await opened;
    controller.abort();
    let timer;
    try {
      const outcome=await Promise.race([
        pending.then(()=> 'resolved',error=>error.name),
        new Promise(resolve=>{timer=setTimeout(()=>resolve('stalled'),100)}),
      ]);
      assert.equal(outcome,'AbortError');
      assert.equal(cancelled,true);
    } finally {clearTimeout(timer)}
  }
});

test('SSE accepts CR-only delimiters and reports token-limit completion metadata',async()=>{
  const {streamCompletion}=await streamModule();
  let finished;
  const data=': heartbeat\revent: message\rdata: {"choices":[{"delta":{"content":"cut"},"finish_reason":"length"}]}\r\rdata: [DONE]\r\r';
  const result=await streamCompletion({model:'id',prompt:'test',onText:()=>{},onFinish:info=>{finished=info},fetcher:async()=>sseResponse([...data])});
  assert.equal(result,'cut');
  assert.equal(finished.finishReason,'length');
  assert.equal(finished.characters,3);
});
test('SSE rejects oversized frames, error event types and invalid UTF-8',async()=>{
  const {streamCompletion}=await streamModule();
  for (const data of [
    [':'+ 'x'.repeat(131073)],
    ['data: '+ ' '.repeat(60000)+'\n'.repeat(1)+'data: '+ ' '.repeat(60000)+'\n'+'data: '+ ' '.repeat(60000)+'\n'+'data: '+ ' '.repeat(60000)+'\n'+'data: '+ ' '.repeat(60000)+'\n\n'],
    ['event: error\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'],
    [new Uint8Array([0xc3,0x28])],
  ]) {
    await assert.rejects(streamCompletion({model:'id',prompt:'test',onText:()=>{},fetcher:async()=>sseResponse(data)}));
  }
});

test('real HTTP stalled bodies abort without replay or late text', {timeout:5000}, async()=>{
  const {createServer}=await import('node:http');
  const {once}=await import('node:events');
  const {streamCompletion}=await streamModule();
  let calls=0;
  const server=createServer((request,response)=>{
    calls++;
    response.writeHead(200,{'Content-Type':request.url==='/v1/models'?'application/json':'text/event-stream'});
    response.write(request.url==='/v1/models'?'{':'data: {"choices":[{"delta":{"content":"partial"}}]}\n\n');
    // Intentionally leave the body open. The client must release the request.
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  const fetcher=(path,options)=>fetch(`http://127.0.0.1:${address.port}${path}`,options);
  try {
    const controller=new AbortController();
    let firstText;
    const received=new Promise(resolve=>{firstText=resolve});
    const output=[];
    const pending=streamCompletion({model:'id',prompt:'test',signal:controller.signal,fetcher,onText:text=>{output.push(text);firstText()}});
    await received;
    controller.abort();
    await assert.rejects(pending,{name:'AbortError'});
    assert.deepEqual(output,['partial']);
    await assert.rejects(requestJSON('/v1/models',{signal:AbortSignal.timeout(100),fetcher}),{name:'TimeoutError'});
    assert.equal(calls,2);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});

test('JSON completion rejects mixed tool calls, hidden truncation and ambiguous choices',()=>{
  for (const payload of [
    {choices:[{message:{content:'text',tool_calls:[{}]}}]},
    {choices:[{message:{content:'text',function_call:{name:'tool'}}}]},
    {choices:[{message:{content:'x'.repeat(65537)}}]},
    {choices:[{message:{content:'a'}},{message:{content:'b'}}]},
    {choices:[{message:{content:'blocked'},finish_reason:'content_filter'}]},
  ]) assert.throws(()=>completionText(payload));
});
