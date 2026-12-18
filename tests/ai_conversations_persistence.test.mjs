import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../core/ai-conversations.js", import.meta.url), "utf8");
const start = source.indexOf("async function createInternal(){");
const end = source.indexOf("\nasync function ensure", start);
assert.notEqual(start, -1, "createInternal must exist");
assert.ok(end > start, "createInternal must have a stable function boundary");
const createInternal = source.slice(start, end);
const ensureStart = source.indexOf("async function ensure");
const ensureEnd = source.indexOf("\nfunction history", ensureStart);
const ensure = source.slice(ensureStart, ensureEnd);

test("conversation cap refuses new creation without deleting previously saved conversations", () => {
  assert.match(createInternal, /if\(items\.length>=MAX_CONVERSATIONS\)/);
  assert.match(createInternal, /لم تُحذف أي محادثة تلقائياً/);
  assert.match(createInternal, /return null/);
  assert.doesNotMatch(createInternal, /await remove\(/);
  assert.doesNotMatch(createInternal, /const evicted=/);
});

test("restoring an account does not hide older persisted conversations beyond the creation cap", () => {
  assert.match(ensure, /\.sort\(\(a,b\)=>String\(b\.updatedAt\|\|''\)\.localeCompare\(String\(a\.updatedAt\|\|''\)\)\);/);
  assert.doesNotMatch(ensure, /slice\(0,MAX_CONVERSATIONS\)/);
});

test("an AI answer is committed to the conversation that started its request, not whichever conversation is selected later", () => {
  const beginStart = source.indexOf("async function begin(question){");
  const beginEnd = source.indexOf("\nasync function complete", beginStart);
  const begin = source.slice(beginStart, beginEnd);
  const completeStart = source.indexOf("async function complete(answer,turn){");
  const completeEnd = source.indexOf("\nasync function record", completeStart);
  const complete = source.slice(completeStart, completeEnd);
  assert.match(begin, /const turn=\{uid,conversationId:conversation\.id,turnId:randomId\(\),generation:loadGeneration\}/);
  assert.match(begin, /return turn/);
  assert.match(complete, /turn&&turn\.uid===uid&&turn\.generation===loadGeneration/);
  assert.match(complete, /items\.find\(item=>item\.id===turn\.conversationId&&item\.uid===turn\.uid\)/);
  assert.match(complete, /لم تُحفظ في محادثة أخرى/);
  assert.doesNotMatch(complete, /const conversation=current\(\)/);
});

test("record uses the same conversation-scoped turn token for both question and answer", () => {
  const start = source.indexOf("async function record(question,answer){");
  const end = source.indexOf("\nfunction restore", start);
  const record = source.slice(start, end);
  assert.match(record, /const turn=await begin\(question\)/);
  assert.match(record, /return complete\(answer,turn\)/);
});

test("overlapping account restores cannot publish stale conversations after an account switch", () => {
  assert.match(source, /loadGeneration=0/);
  assert.match(ensure, /const generation=\+\+loadGeneration/);
  assert.match(ensure, /if\(generation!==loadGeneration\)throw new Error/);
  assert.match(source, /function clear\(\)\{\s*\+\+loadGeneration;uid='';items=\[\];currentId='';/);
  assert.match(createInternal, /const ownerUid=uid,generation=loadGeneration/);
  assert.match(createInternal, /if\(uid!==ownerUid\|\|generation!==loadGeneration\)return null/);
});

test("a delayed delete cannot mutate the next Firebase account's in-memory conversations", () => {
  const start = source.indexOf("async function removeCurrent(){");
  const end = source.indexOf("\nconst api=", start);
  const removeCurrent = source.slice(start, end);
  assert.match(removeCurrent, /const conversation=current\(\),ownerUid=uid,generation=loadGeneration/);
  assert.match(removeCurrent, /await remove\(ownerUid,conversation\.id\)/);
  assert.match(removeCurrent, /if\(uid!==ownerUid\|\|generation!==loadGeneration\)return/);
  assert.match(removeCurrent, /item\.uid!==ownerUid\|\|item\.id!==conversation\.id/);
  assert.doesNotMatch(removeCurrent, /await remove\(uid,/);
});

test("an answer from an earlier login generation is rejected even if the same UID signs back in", () => {
  const beginStart = source.indexOf("async function begin(question){");
  const beginEnd = source.indexOf("\nasync function complete", beginStart);
  const completeStart = source.indexOf("async function complete(answer,turn){");
  const completeEnd = source.indexOf("\nasync function record", completeStart);
  const begin = source.slice(beginStart, beginEnd);
  const complete = source.slice(completeStart, completeEnd);
  assert.match(begin, /generation:loadGeneration/);
  assert.match(complete, /turn&&turn\.uid===uid&&turn\.generation===loadGeneration/);
});


test("a pending AI turn is current only for the same UID, login generation and selected conversation", () => {
  assert.ok(source.includes("function isCurrentAccountTurn(turn){return !!(turn&&turn.uid===uid&&turn.generation===loadGeneration&&items.some(item=>item&&item.uid===turn.uid&&item.id===turn.conversationId));}"));
  assert.ok(source.includes("function isCurrentTurn(turn){return isCurrentAccountTurn(turn)&&currentId===turn.conversationId;}"));
  assert.ok(source.includes("renderMessages,append,isCurrentAccountTurn,isCurrentTurn,get uid"),
    "conversation API must expose the serialized UI append method and request guards");
});


test("persisted conversation history is never silently truncated by the display or prompt-context limits", () => {
  assert.doesNotMatch(source, /MAX_MESSAGES/);
  assert.doesNotMatch(source, /conversation\.messages\s*=\s*conversation\.messages\.slice/);
  assert.doesNotMatch(source, /content:String\((?:question|answer)\|\|'\'\)\.slice\(0,4000\)/);
  assert.match(source, /selected=messages\.slice\(-12\)/);
  assert.match(source, /let content=String\(message\.content\|\|''\)\.slice\(-4000\)/);
  assert.match(source, /remaining=16000/);
});


test("AI conversation UI is wired to saved conversation controls and the account-scoped persistence module", async () => {
 const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
 assert.ok(html.includes("if(!window.__anasAiRenderingConversation&&window.ANASAIConversations"));
 assert.ok(html.includes("if(!window.__anasAiRenderingConversation&&window.ANASAIConversations"));
 assert.match(html, /ANASAIConversations\?\.create\(\)/);
 assert.match(html, /ANASAIConversations\?\.renameCurrent\(\)/);
 assert.match(html, /ANASAIConversations\?\.removeCurrent\(\)/);
 assert.match(html, /ANASAIConversations\.append\(role==='user'\?'user':'assistant',content\)/);
});

test("restoring a saved conversation does not recursively append duplicate persisted messages", async () => {
 assert.match(source, /root\\.__anasAiRenderingConversation=true/);
 assert.match(source, /finally\\{root\\.__anasAiRenderingConversation=false;\\}/);
 const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
 assert.match(html, /if\\(!window\\.__anasAiRenderingConversation&&window\\.ANASAIConversations/);
});

test("UI message writes are serialized and assistant answers complete the original pending turn", () => {
 assert.match(source, /appendChain=appendChain\.then\(async\(\)=>/);
 assert.match(source, /if\(role==='user'\)[\s\S]*pendingTurns\.push\(turn\)/);
 assert.match(source, /if\(role==='assistant'\)[\s\S]*const turn=pendingTurns\.shift\(\)/);
 assert.match(source, /return turn\?complete\(content,turn\):false/);
});


test("streamed assistant answers are persisted after the stream completes without duplicating the visible stream bubble", async () => {
 const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
 const stream = html.slice(html.indexOf("answer=await anasAiReadEventStream"), html.indexOf("}else{", html.indexOf("answer=await anasAiReadEventStream")));
 assert.match(stream, /ANASAIConversations\)window\.ANASAIConversations\.append\('assistant',answer\)/);
});
