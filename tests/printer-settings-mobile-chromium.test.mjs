import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
const section=(id)=>{const start=html.indexOf('<section id="'+id+'"');assert.ok(start>=0);const re=/<section\b[^>]*>|<\/section>/gi;re.lastIndex=start;let depth=0,m;while((m=re.exec(html))){if(/^<section\b/i.test(m[0]))depth++;else depth--;if(depth===0)return html.slice(start,re.lastIndex);}throw Error("unclosed "+id);};
const settings=section("view-settings"),more=section("view-more"),printer=section("view-printer-settings");
test("MicroPOS printer screen is isolated and responsive at 360px and 412px",async()=>{
 const browser=await chromium.launch({headless:true});
 try{for(const width of [360,412]){
  const page=await browser.newPage({viewport:{width,height:860}});
  await page.setContent('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>body{margin:0;font-family:Tahoma}.page-view{display:none}.page-view.active{display:block}.sub-header-bar{display:flex;justify-content:space-between;padding:12px}</style></head><body>'+settings+more+printer+'<script>window.openView=function(n){document.querySelectorAll(".page-view").forEach(x=>x.classList.remove("active"));document.getElementById("view-"+n).classList.add("active")};</script></body></html>');
  await page.evaluate(()=>window.openView("settings"));
  assert.equal(await page.locator("#view-settings #anasPrinterSettings").count(),0);
  assert.equal(await page.locator("#view-printer-settings").isVisible(),false);
  await page.locator("#view-settings").getByText("🖨️ إعدادات الطابعة").click();
  assert.equal(await page.locator("#view-printer-settings").isVisible(),true);
  assert.equal(await page.locator("#view-settings #anasPrinterSettings").count(),0);
  assert.equal(await page.locator("#view-printer-settings #anasPrinterSettings").count(),1);
  for(const sel of ["#cfgPrinterFontSizePx","#cfgPrinterRightMarginPx","#cfgPrinterCopies",".mp-pr-sticky button[onclick='savePrinterSettings()']","#anasPrinterTestButton[onclick="window.anasPrinterTestClick(event)"]"])assert.equal(await page.locator("#view-printer-settings "+sel).count(),1,sel);
  assert.equal(await page.locator("#view-printer-settings .mp-pr-sticky button").count(),2);
  const m=await page.locator("#anasPrinterSettings").evaluate(e=>({w:e.getBoundingClientRect().width,sw:e.scrollWidth,pos:getComputedStyle(e.querySelector(".mp-pr-sticky")).position,l:e.querySelector(".mp-pr-sticky").getBoundingClientRect().left,r:e.querySelector(".mp-pr-sticky").getBoundingClientRect().right}));
  assert.ok(m.w<=width&&m.sw<=m.w,JSON.stringify(m));assert.equal(m.pos,"fixed");assert.ok(m.l>=0&&m.r<=width,JSON.stringify(m));
  await page.locator("#view-printer-settings .btn-arrow-back").click();
  assert.equal(await page.locator("#view-settings").isVisible(),true);
  await page.evaluate(()=>window.openView("more"));
  await page.locator('#view-more [data-secondary-module="printer-settings"]').click();
  assert.equal(await page.locator("#view-printer-settings").isVisible(),true);
  await page.close();
 }}finally{await browser.close();}
});
