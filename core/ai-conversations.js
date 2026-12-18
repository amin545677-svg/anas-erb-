(function(root){
'use strict';
const DB_NAME='anas_erp_ai_conversations_v1',STORE='conversations',MAX_CONVERSATIONS=20;
let dbPromise=null,uid='',items=[],currentId='',loadGeneration=0,appendChain=Promise.resolve(),pendingTurns=[];
function randomId(){try{if(root.crypto&&typeof root.crypto.randomUUID==='function')return root.crypto.randomUUID();}catch(_){}return Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);}
function uidFromToken(token){
 try{
  const part=String(token||'').split('.')[1];if(!part)return '';
  const normalized=part.replace(/-/g,'+').replace(/_/g,'/');
  const binary=root.atob(normalized.padEnd(Math.ceil(normalized.length/4)*4,'='));
  const json=decodeURIComponent(Array.from(binary,ch=>'%'+ch.charCodeAt(0).toString(16).padStart(2,'0')).join(''));
  const sub=JSON.parse(json).sub;
  return typeof sub==='string'&&sub.length>0&&sub.length<=128?sub:'';
 }catch(_){return '';}
}
function openDb(){
 if(dbPromise)return dbPromise;
 dbPromise=new Promise((resolve,reject)=>{
  if(!root.indexedDB){reject(new Error('التخزين المحلي للمحادثات غير مدعوم.'));return;}
  const request=root.indexedDB.open(DB_NAME,1);
  request.onupgradeneeded=()=>{
   const db=request.result;
   if(!db.objectStoreNames.contains(STORE)){
    const store=db.createObjectStore(STORE,{keyPath:'key'});
    store.createIndex('uid','uid',{unique:false});
   }
  };
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error||new Error('تعذر فتح مخزن محادثات AI.'));
  request.onblocked=()=>reject(new Error('تحديث مخزن المحادثات محجوب بعلامة تبويب أخرى.'));
 }).catch(error=>{dbPromise=null;throw error;});
 return dbPromise;
}
async function list(uidValue){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readonly'),request=tx.objectStore(STORE).index('uid').getAll(uidValue);
  request.onsuccess=()=>resolve(Array.isArray(request.result)?request.result:[]);
  request.onerror=()=>reject(request.error||new Error('تعذر قراءة المحادثات.'));
  tx.onabort=()=>reject(tx.error||new Error('أُلغيت قراءة المحادثات.'));
 });
}
async function put(conversation){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(conversation);
  tx.oncomplete=()=>resolve(true);
  tx.onerror=()=>reject(tx.error||new Error('تعذر حفظ المحادثة.'));
  tx.onabort=()=>reject(tx.error||new Error('أُلغيت كتابة المحادثة.'));
 });
}
async function remove(uidValue,id){
 const db=await openDb();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(uidValue+':'+id);
  tx.oncomplete=()=>resolve(true);
  tx.onerror=()=>reject(tx.error||new Error('تعذر حذف المحادثة.'));
  tx.onabort=()=>reject(tx.error||new Error('أُلغي حذف المحادثة.'));
 });
}
function current(){return items.find(item=>item.id===currentId)||null;}
function isCurrentAccountTurn(turn){return !!(turn&&turn.uid===uid&&turn.generation===loadGeneration&&items.some(item=>item&&item.uid===turn.uid&&item.id===turn.conversationId));}
function isCurrentTurn(turn){return isCurrentAccountTurn(turn)&&currentId===turn.conversationId;}
function status(message){
 const node=root.document?.getElementById('anasAiOfflineFallback');
 if(node){node.hidden=false;node.textContent=String(message||'');}
}
function renderControls(){
 const select=root.document?.getElementById('anasAiConversationSelect');
 const del=root.document?.getElementById('anasAiDeleteConversationBtn');
 if(!select)return;
 select.replaceChildren();
 if(!items.length){const option=root.document.createElement('option');option.value='';option.textContent='لا توجد محادثات محفوظة';select.appendChild(option);}
 else for(const item of items){const option=root.document.createElement('option');option.value=item.id;option.textContent=String(item.title||'محادثة جديدة').slice(0,72);select.appendChild(option);}
 select.value=currentId||'';select.disabled=!uid||!items.length;
 if(del)del.disabled=!uid||!currentId;
}
function renderMessages(){
 const log=root.document?.getElementById('anasAiChatLog');if(!log)return;
 log.replaceChildren();
 const conversation=current();
 if(!conversation||!conversation.messages.length){
  const empty=root.document.createElement('div');empty.className='anas-ai-empty-state';
  empty.textContent='ابدأ بسؤال عن المبيعات أو المخزون أو المشتريات أو الحسابات.';log.appendChild(empty);return;
 }
 root.__anasAiRenderingConversation=true;
 try{
  for(const message of conversation.messages){
   if(message&&['user','assistant'].includes(message.role)&&typeof message.content==='string')
    root.anasAiAppendMessage(message.role==='user'?'user':'ai',message.content);
  }
 }finally{root.__anasAiRenderingConversation=false;}
}
async function createInternal(){
 if(items.length>=MAX_CONVERSATIONS){
  status('بلغت الحد الأقصى لعدد المحادثات ('+MAX_CONVERSATIONS+'). لم تُحذف أي محادثة تلقائياً؛ احذف محادثة يدوياً إذا أردت إنشاء واحدة جديدة.');
  return null;
 }
 const ownerUid=uid,generation=loadGeneration;
 const id=randomId(),now=new Date().toISOString();
 const conversation={key:ownerUid+':'+id,uid:ownerUid,id,title:'محادثة جديدة',createdAt:now,updatedAt:now,messages:[]};
 await put(conversation);
 // An account switch or clear may occur while IndexedDB is committing.
 // Never publish the previous account's result into the new in-memory session.
 if(uid!==ownerUid||generation!==loadGeneration)return null;
 items.unshift(conversation);currentId=id;
 renderControls();renderMessages();return conversation;
}
async function ensure(uidValue){
 if(typeof uidValue!=='string'||!uidValue||uidValue.length>128)throw new Error('هوية حساب Firebase غير صالحة.');
 if(uid!==uidValue){
  // Drop the previous account context before any asynchronous read. If IndexedDB
  // fails, no subsequent response may be written into the previous UID's store.
  uid='';items=[];currentId='';
  const generation=++loadGeneration;
  const stored=await list(uidValue);
  // Concurrent account restores may resolve out of order. A stale result must
  // not replace the currently requested account's conversation collection.
  if(generation!==loadGeneration)throw new Error('تغير حساب Firebase أثناء استعادة المحادثات؛ أعد المحاولة.');
  const nextItems=stored.filter(item=>item&&item.uid===uidValue&&typeof item.id==='string'&&Array.isArray(item.messages))
   .map(item=>({...item,messages:item.messages.filter(message=>message&&['user','assistant'].includes(message.role)&&typeof message.content==='string')}))
   .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
  uid=uidValue;items=nextItems;currentId=items[0]?.id||'';
 }
 if(!current())await createInternal();
 renderControls();return current();
}
function history(){
 const messages=current()?.messages||[],selected=messages.slice(-12);let remaining=16000;const out=[];
 for(let i=selected.length-1;i>=0;i--){
  const message=selected[i];if(!message||!['user','assistant'].includes(message.role))continue;
  let content=String(message.content||'').slice(-4000);
  if(content.length>remaining)content=content.slice(-remaining);
  if(!content)break;
  out.unshift({role:message.role,content});remaining-=content.length;if(remaining<=0)break;
 }
 return out;
}
async function begin(question){
 const conversation=current();if(!conversation||!uid)return null;
 const turn={uid,conversationId:conversation.id,turnId:randomId(),generation:loadGeneration};
 conversation.messages.push({role:'user',content:String(question||'')});
 
 if(conversation.title==='محادثة جديدة')conversation.title=String(question||'محادثة جديدة').replace(/\s+/g,' ').trim().slice(0,64)||'محادثة جديدة';
 conversation.updatedAt=new Date().toISOString();
 try{await put(conversation);renderControls();return turn;}catch(error){status('تعذر حفظ السؤال على هذا الجهاز: '+String(error?.message||error));return null;}
}
async function complete(answer,turn){
 const conversation=turn&&turn.uid===uid&&turn.generation===loadGeneration
  ?items.find(item=>item.id===turn.conversationId&&item.uid===turn.uid)
  :null;
 if(!conversation){status('تعذر ربط الإجابة بالمحادثة الأصلية؛ لم تُحفظ في محادثة أخرى.');return false;}
 conversation.messages.push({role:'assistant',content:String(answer||'')});
 
 conversation.updatedAt=new Date().toISOString();items.sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
 try{await put(conversation);renderControls();return true;}catch(error){status('وصلت الإجابة، لكن تعذر حفظها على هذا الجهاز: '+String(error?.message||error));return false;}
}
async function record(question,answer){
 const turn=await begin(question);if(!turn)return false;return complete(answer,turn);
}
async function append(role,content){
 appendChain=appendChain.then(async()=>{
  if(!uid)await restore();
  if(!uid)return false;
  if(role==='user'){
   const turn=await begin(content);
   if(turn)pendingTurns.push(turn);
   return !!turn;
  }
  if(role==='assistant'){
   const turn=pendingTurns.shift();
   return turn?complete(content,turn):false;
  }
  return false;
 }).catch(error=>{status('تعذر حفظ رسالة المحادثة: '+String(error?.message||error));return false;});
 return appendChain;
}
async function restore(){
 try{
  if(typeof root.anasGetAuthenticatedAiIdToken!=='function')throw new Error('سجّل الدخول إلى Firebase أولاً لاستعادة محادثات الحساب.');
  const token=await root.anasGetAuthenticatedAiIdToken(12000),userId=uidFromToken(token);
  if(!userId)throw new Error('تعذر التحقق من هوية حساب Firebase.');
  await ensure(userId);renderMessages();status('تم تحميل محادثات هذا الحساب من التخزين المحلي على هذا الجهاز. لا تُرفع المحادثات إلى الخادم.');
 }catch(error){status(String(error?.message||error));}
}
async function create(){
 if(!uid){await restore();if(!uid)return;}
 try{await createInternal();}catch(error){status('تعذر إنشاء محادثة محفوظة: '+String(error?.message||error));}
}
function select(id){if(!items.some(item=>item.id===id))return;currentId=id;renderControls();renderMessages();}
async function rename(id,title){
 const conversation=items.find(item=>item.id===id);if(!conversation||!uid)return false;
 const next=String(title||'').replace(/\s+/g,' ').trim().slice(0,72);
 if(!next)throw new Error('اكتب اسماً صالحاً للمحادثة.');
 conversation.title=next;conversation.updatedAt=new Date().toISOString();
 try{await put(conversation);items.sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));renderControls();return true;}
 catch(error){status('تعذر إعادة تسمية المحادثة: '+String(error?.message||error));return false;}
}
function clear(){
 ++loadGeneration;uid='';items=[];currentId='';pendingTurns=[];appendChain=Promise.resolve();renderControls();renderMessages();
}
async function renameCurrent(){
 const conversation=current();if(!conversation||!uid)return;
 const next=root.prompt('اسم المحادثة:',conversation.title||'');
 if(next===null)return;
 try{await rename(conversation.id,next);}catch(error){status(String(error?.message||error));}
}
async function removeCurrent(){
 const conversation=current(),ownerUid=uid,generation=loadGeneration;
 if(!conversation||!ownerUid)return;
 if(!root.confirm('هل تريد حذف هذه المحادثة المحفوظة من هذا الجهاز؟'))return;
 try{
  await remove(ownerUid,conversation.id);
  // A delayed delete must not mutate another account's in-memory list.
  if(uid!==ownerUid||generation!==loadGeneration)return;
  items=items.filter(item=>item.uid!==ownerUid||item.id!==conversation.id);currentId=items[0]?.id||'';
  if(!current())await createInternal();renderControls();renderMessages();
 }catch(error){status('تعذر حذف المحادثة: '+String(error?.message||error));}
}
const api=Object.freeze({uidFromToken,ensure,history,record,begin,complete,restore,create,select,removeCurrent,rename,renameCurrent,clear,renderMessages,append,isCurrentAccountTurn,isCurrentTurn,get uid(){return uid;},get currentId(){return currentId;}});
root.ANASAIConversations=api;
function bind(){
 const doc=root.document;
 if(doc&&!doc.documentElement.dataset.anasAiConversationDelegated){
  doc.documentElement.dataset.anasAiConversationDelegated='1';
  doc.addEventListener('change',event=>{
   const target=event.target;
   if(target&&target.id==='anasAiConversationSelect')select(target.value);
  });
 }
 renderControls();
}
if(root.document){if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',bind,{once:true});else bind();}
})(window);
