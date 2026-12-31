import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';const require=createRequire(import.meta.url);const engine=require('../core/ai-hybrid-engine.js');
test('local customer debt is converted to centimes',()=>{const r=engine.answer('ما هو دين أحمد؟',{customers:[{name:'أحمد',debt:1250.5}]});assert.equal(r.handled,true);assert.match(r.text,/125\s?050 سنتيم/);});
test('product balances include main and secondary warehouses',()=>{const r=engine.answer('كم مخزون زيت؟',{products:[{name:'زيت',stock:4,warehouseStock:{'شاحنة Isuzu NPR':2}}],warehouses:['المخزن الرئيسي','شاحنة Isuzu NPR']});assert.match(r.text,/المخزن الرئيسي: 4/);assert.match(r.text,/شاحنة Isuzu NPR: 2/);});
test('unknown stock is never converted to zero or reported as low stock',()=>{
 const result=engine.insights({products:[{name:'صنف بلا رصيد مسجل',minStock:10}]});
 assert.equal(result.lowStock.length,0);
});
test('known warehouse balances are evaluated without inventing missing warehouse quantities',()=>{
 const result=engine.insights({warehouses:['المخزن الرئيسي','مخزن الشرق'],products:[
  {name:'صنف معروف',stock:3,minStock:5,warehouseStock:{'مخزن الشرق':2}},
  {name:'صنف ناقص البيانات',minStock:5,warehouseStock:{'مخزن الشرق':1}}
 ]});
 assert.equal(result.lowStock.length,1);
 assert.equal(result.lowStock[0].name,'صنف معروف');
 assert.equal(result.lowStock[0].total,5);
});
test('partial warehouse coverage never produces a product-wide low-stock alert',()=>{
 const result=engine.insights({warehouses:['المخزن الرئيسي','مخزن الشرق'],products:[
  {name:'بيانات ناقصة',stock:1,minStock:10,warehouseStock:{}},
  {name:'بيانات مكتملة',stock:2,minStock:10,warehouseStock:{'مخزن الشرق':3}}
 ]});
 assert.equal(result.lowStock.length,1);
 assert.equal(result.lowStock[0].name,'بيانات مكتملة');
 assert.equal(result.lowStock[0].total,5);
});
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

test('warehouse-specific questions return every product balance for the named Isuzu NPR truck',()=>{
  const data={warehouses:['المخزن الرئيسي','شاحنة Isuzu NPR','الشاحنة الثانية'],products:[
    {name:'زيت',stock:10,warehouseStock:{'شاحنة Isuzu NPR':4,'الشاحنة الثانية':2}},
    {name:'مرشح',stock:3,warehouseStock:{'شاحنة Isuzu NPR':0,'الشاحنة الثانية':7}}
  ]};
  const result=engine.answer('أعطني مخزون شاحنة Isuzu NPR',data);
  assert.equal(result.handled,true);
  assert.match(result.text,/زيت: شاحنة Isuzu NPR = 4 وحدة/);
  assert.match(result.text,/مرشح: شاحنة Isuzu NPR = 0 وحدة/);
  assert.doesNotMatch(result.text,/الشاحنة الثانية/);
});

test('second-truck query resolves the second mobile warehouse and does not mix stock locations',()=>{
  const data={warehouses:['المخزن الرئيسي','شاحنة Isuzu NPR','الشاحنة الثانية'],products:[
    {name:'زيت',stock:10,warehouseStock:{'شاحنة Isuzu NPR':4,'الشاحنة الثانية':2}}
  ]};
  const result=engine.answer('كم مخزون الشاحنة الثانية؟',data);
  assert.equal(result.handled,true);
  assert.match(result.text,/الشاحنة الثانية = 2 وحدة/);
  assert.doesNotMatch(result.text,/شاحنة Isuzu NPR/);
});

test('cancelled and reversed invoices are excluded from local daily sales and profit',()=>{
  const now=new Date(),key=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
  const result=engine.insights({invoices:[
    {date:key,total:100,profit:20},
    {date:key,total:50,profit:10,cancelled:true},
    {date:key,total:50,profit:10,isCancelled:true},
    {date:key,total:50,profit:10,reversed:true},
    {date:key,total:50,profit:10,status:'reversed'},
    {date:key,total:50,profit:10,status:'voided'}
  ]});
  assert.equal(result.todayRows.length,1);
  assert.equal(result.sales,10000);
  assert.equal(result.profit,2000);
  assert.equal(result.profitCount,1);
});

test('incomplete customer balances are explicitly marked partial in local debt answers',()=>{
 const data={customers:[{name:'أحمد',debt:10},{name:'صالح',debt:'غير معروف'}]};
 const result=engine.insights(data);
 assert.equal(result.totalDebt,1000);
 assert.equal(result.debtCoverage.complete,false);
 assert.equal(result.debtCoverage.validRecords,1);
 assert.equal(result.debtCoverage.invalidRecords,1);
 const answer=engine.answer('أعطني إجمالي ديون العملاء',data);
 assert.match(answer.text,/جزئي/);
 assert.match(answer.text,/تعذر قراءة رصيد 1 من أصل 2 عميل/);
});
test('incomplete daily invoice totals are explicitly marked partial',()=>{
 const now=new Date(),key=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
 const data={invoices:[{date:key,total:100,profit:20},{date:key,total:'غير معروف',profit:10}]};
 const result=engine.insights(data);
 assert.equal(result.sales,10000);
 assert.equal(result.salesCoverage.complete,false);
 assert.equal(result.salesCoverage.invalidRecords,1);
 const answer=engine.answer('أعطني مبيعات اليوم',data);
 assert.match(answer.text,/المؤكدة \(جزئية\)/);
 assert.match(answer.text,/تعذر قراءة إجمالي 1 فاتورة/);
});

test('AI center metrics disclose partial daily profit when invoice profit fields are missing',()=>{
 const now=new Date(),key=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
 const target={children:[],style:{},replaceChildren(){this.children=[];},append(child){this.children.push(child);}};
 const previousDocument=global.document;
 global.document={getElementById:id=>id==='metrics-test'?target:null,createElement:tag=>({tag,children:[],style:{},append(...items){this.children.push(...items);}})};
 try {
  assert.equal(engine.renderMetrics('metrics-test',{invoices:[{date:key,total:100,profit:20},{date:key,total:50}]}),true);
  const profitCard=target.children.find(card=>card.children[0]?.textContent==='صافي ربح اليوم (جزئي)');
  assert.ok(profitCard,'partial profit must not be labelled as a complete daily total');
  assert.match(profitCard.children[1].textContent,/فاتورة غير مكتملة/);
 } finally { if(previousDocument===undefined) delete global.document; else global.document=previousDocument; }
});

test('invalid calendar dates that overflow into today are excluded from daily reports',()=>{
 const now=new Date(),year=now.getFullYear(),month=now.getMonth();
 const previousMonthDays=new Date(year,month,0).getDate();
 const overflowDay=previousMonthDays+now.getDate();
 const invalidDate=year+'-'+String(month).padStart(2,'0')+'-'+String(overflowDay).padStart(2,'0');
 const result=engine.insights({invoices:[{date:invalidDate,total:500,profit:100}]});
 assert.equal(result.todayRows.length,0);
 assert.equal(result.sales,0);
});

test('Arabic local invoice timestamps and invalid-date fallback fields feed Anas AI daily totals',()=>{
 const now=new Date(),date=now.getFullYear()+'/'+(now.getMonth()+1)+'/'+now.getDate()+', 9:59:16 ص';
 const result=engine.insights({invoices:[
  {date,total:125580,profit:0},
  {date:'invalid-date',createdAt:now.toISOString(),total:10,profit:0},
  {date:'invalid-date',timestamp:now.getTime(),total:5,profit:0}
 ]});
 assert.equal(result.todayRows.length,3);
 assert.equal(result.sales,12559500);
});
test('local customer-count questions are answered from valid ERP records',()=>{
 const result=engine.answer('كم عميل؟',{customers:[{id:'1',name:'عميل فعلي'},{id:'2',name:''},{id:'3',name:'محذوف',deleted:true},null]});
 assert.equal(result.handled,true);
 assert.equal(result.text,'العملاء المسجلون: 1');
});
