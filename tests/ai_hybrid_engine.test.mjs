import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';const require=createRequire(import.meta.url);const engine=require('../core/ai-hybrid-engine.js');
test('local customer debt is converted to centimes',()=>{const r=engine.answer('ما هو دين أحمد؟',{customers:[{name:'أحمد',debt:1250.5}]});assert.equal(r.handled,true);assert.match(r.text,/125\s?050 سنتيم/);});
test('product balances include main and secondary warehouses',()=>{const r=engine.answer('كم مخزون زيت؟',{products:[{name:'زيت',stock:4,warehouseStock:{'شاحنة Isuzu NPR':2}}],warehouses:['المخزن الرئيسي','شاحنة Isuzu NPR']});assert.match(r.text,/المخزن الرئيسي: 4/);assert.match(r.text,/شاحنة Isuzu NPR: 2/);});
test('daily totals are local-date scoped and preserve centime values',()=>{const d=new Date(),key=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');const r=engine.answer('أعطني مبيعات وأرباح اليوم ورصيد الصندوق',{invoices:[{date:key,total:100,profit:20}],caisseBalance:50});assert.match(r.text,/10\s?000 سنتيم/);assert.match(r.text,/2\s?000 سنتيم/);});
test('mutations and imports require explicit manual confirmation',()=>{for(const q of ['احذف العميل أحمد','عدل سعر المنتج','استيراد ملف Excel'])assert.equal(engine.answer(q,{}).requiresConfirmation,true);});
test('complex requests are escalated to cloud AI',()=>assert.equal(engine.answer('اشرح تحليل التدفقات النقدية').handled,false));

test('normalized Arabic write verbs always stop before cloud escalation',()=>{
  for(const prompt of ['غيّر سعر المنتج','تغيير سعر البيع','حدّث رصيد العميل','امسح فاتورة','أضف منتجاً','اعتمد العملية','سدد دين العميل','حمّل ملف Excel','استيراد CSV'])
    assert.equal(engine.answer(prompt,{}).requiresConfirmation,true,prompt);
});
test('read-only questions are not mistaken for mutations',()=>{
  for(const prompt of ['ما هو رصيد العميل أحمد؟','كم مخزون زيت في الشاحنة؟','أعطني إجمالي ديون العملاء','ما مبيعات اليوم؟'])
    assert.equal(engine.answer(prompt,{customers:[{name:'أحمد',debt:10}],products:[{name:'زيت',stock:2}]}).requiresConfirmation,undefined,prompt);
});
test('invalid monetary values are excluded rather than silently treated as zero',()=>{
  const result=engine.insights({customers:[{name:'صالح',debt:'غير معروف'},{name:'أحمد',debt:10}],invoices:[{date:new Date().toISOString().slice(0,10),total:'bad',profit:'bad'}],caisseBalance:'bad'});
  assert.equal(result.totalDebt,1000);
  assert.equal(result.sales,0);
  assert.equal(result.profitCount,0);
  assert.equal(result.cash,null);
});
test('warehouse discovery combines configured warehouses and product warehouse maps',()=>{
  const result=engine.answer('كم مخزون زيت في الشاحنة؟',{products:[{name:'زيت',stock:2,warehouseStock:{'شاحنة Isuzu NPR':4}}]});
  assert.match(result.text,/المخزن الرئيسي: 2/);
  assert.match(result.text,/شاحنة Isuzu NPR: 4/);
});
test('read-only words containing mutation-like substrings are not blocked',()=>{
  for(const prompt of ['ما معدل المبيعات؟','هل رصيد العميل غير متاح؟','ما آخر تحديث للتطبيق؟'])
    assert.equal(engine.answer(prompt,{}).requiresConfirmation,undefined,prompt);
  assert.equal(engine.answer('غير سعر المنتج إلى 250',{}).requiresConfirmation,true);
});
test('common Arabic conjugated write requests are blocked before cloud escalation',()=>{
  for(const prompt of ['أريد أن أضيف منتجاً','أريد أن أعدل السعر','أريد أن أغير السعر','أريد أن أسدد الدين','أريد أن ألغي فاتورة','أريد أن أدخل ملف Excel'])
    assert.equal(engine.answer(prompt,{}).requiresConfirmation,true,prompt);
});
test('missing cash and profit values stay unavailable rather than being invented',()=>{
  const result=engine.insights({customers:[],products:[],invoices:[]});
  assert.equal(result.totalDebt,0);
  assert.equal(result.lowStock.length,0);
  assert.equal(result.profitCount,0);
  assert.equal(result.cash,null);
});
