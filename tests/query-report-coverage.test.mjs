import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const live=readFileSync(new URL('../anas-live-status.js',import.meta.url),'utf8');
const start=html.indexOf('<section id="view-reports"');
const end=html.indexOf('<!-- 11.',start);
assert.ok(start>=0&&end>start,'reports screen must exist');
const section=html.slice(start,end);
const titles=[...section.matchAll(/<span class="anas-query-row-label">([^<]+)<\/span>/g)].map(m=>m[1]);
const detailStart=html.indexOf('function showReportDetails(');
const detailEnd=html.indexOf('\n        function ',detailStart+30);
const detail=html.slice(detailStart,detailEnd);
const required=['المبيعات حسب الصنف','المبيعات حسب العميل','المبيعات حسب طريقة الدفع','المبيعات حسب الموظف','الفواتير غير المسددة','أعمار ديون العملاء','المشتريات حسب الصنف','المشتريات حسب المورد','أعمار ديون الموردين','حركة الصندوق حسب طريقة الدفع','المصروفات حسب التصنيف','الأصناف منخفضة المخزون','الأصناف نافدة المخزون','سجل التحويلات بين المخازن','الأصناف قريبة الانتهاء'];

test('inquiries catalog exposes 65 unique destinations across all eight business domains',()=>{
 assert.equal(titles.length,65,'expected 50 existing plus 15 additional inquiry destinations');
 assert.equal(new Set(titles).size,titles.length,'report titles must be unique');
 assert.equal((section.match(/<h3 class="anas-query-group-heading"/g)||[]).length,8);
 for(const title of required)assert.ok(titles.includes(title),'missing inquiry destination: '+title);
});

test('each new inquiry has a renderer and an auditable source mapping',()=>{
 const mapStart=detail.indexOf('auditSourceMap={');
 const mapEnd=detail.indexOf('const reportSources=',mapStart);
 const auditMap=detail.slice(mapStart,mapEnd);
 for(const title of required){
  assert.ok(detail.includes("case '"+title+"'"),'missing renderer case: '+title);
  assert.ok(auditMap.includes("'"+title+"'"),'missing audit source mapping: '+title);
 }
});

test('every visible inquiry has an explicit auditable data-source mapping',()=>{\n const mapStart=html.indexOf('auditSourceMap={');\n const mapEnd=html.indexOf('const reportSources=',mapStart);\n assert.ok(mapStart>=0&&mapEnd>mapStart,'audit source map must exist');\n const mapKeys=[...html.slice(mapStart,mapEnd).matchAll(/'([^']+)'\\s*:/g)].map(m=>m[1]);\n for(const title of titles)assert.ok(mapKeys.includes(title),'missing audit source mapping: '+title);\n});\n\ntest('supplier tab filter matches the actual supplier group heading',()=>{
 assert.match(live,/suppliers:'الموردون'/);
});
