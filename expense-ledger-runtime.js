(function(root) {
async function submitExpenseOperation() {
            const amountInput = document.getElementById('expAmountInput');
            const rawAmount = amountInput ? String(amountInput.value).trim() : '';
            const parsedAmount = Number(rawAmount.replace(',', '.'));
            const amountCents = anasToCents(parsedAmount);
            const amt = anasCentsToCurrency(amountCents);
            const descInput = document.getElementById('expDescInput');
            const desc = (descInput ? String(descInput.value || '').trim() : '') || 'مصروف عام';
            const accountInput = document.getElementById('expAccountInput');
            const acc = (accountInput ? String(accountInput.value || '').trim() : '') || 'مصاريف عامة';
            const paymentInput = document.getElementById('expPaymentMethod');
            let paymentMethod = paymentInput ? String(paymentInput.value || 'cash') : 'cash';
            if (!['cash', 'card', 'cheque', 'driver_advance'].includes(paymentMethod)) {
                alert('طريقة الدفع غير صالحة؛ لم يتم تسجيل المصروف.');
                return;
            }
            if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || !Number.isFinite(amt)) {
                if (amountInput && typeof amountInput.focus === 'function') amountInput.focus();
                alert('أدخل مبلغاً صالحاً أكبر من صفر، باستخدام أرقام فقط.');
                return;
            }
            if (Object.prototype.hasOwnProperty.call(AppData, 'caisseBalance') &&
                ((typeof AppData.caisseBalance !== 'number' && typeof AppData.caisseBalance !== 'string') ||
                 AppData.caisseBalance === null || AppData.caisseBalance === '' ||
                 (typeof AppData.caisseBalance === 'string' && AppData.caisseBalance.trim() === '') ||
                 !Number.isFinite(Number(AppData.caisseBalance)))) {
                alert('رصيد الصندوق المخزن غير صالح؛ أُوقف تسجيل المصروف لحماية الحسابات.');
                return;
            }
            if (Object.prototype.hasOwnProperty.call(AppData, 'expenses') &&
                (!Array.isArray(AppData.expenses) || AppData.expenses.some(x => !x || typeof x !== 'object' || Array.isArray(x)))) {
                alert('سجل المصروفات تالف؛ أُوقف التسجيل دون استبدال السجل.');
                return;
            }
            if (Object.prototype.hasOwnProperty.call(AppData, 'cashMovements') &&
                (!Array.isArray(AppData.cashMovements) || AppData.cashMovements.some(x => !x || typeof x !== 'object' || Array.isArray(x)))) {
                alert('سجل حركات الصندوق تالف؛ أُوقف التسجيل دون استبدال السجل.');
                return;
            }
            const expenseIds = new Set();
            for (const expense of (Array.isArray(AppData.expenses) ? AppData.expenses : [])) {
                if (expense.id === undefined || expense.id === null || String(expense.id).trim() === '') continue;
                const expenseId = String(expense.id);
                if (expenseIds.has(expenseId)) {
                    alert('سجل المصروفات يحتوي على معرّفات مكررة؛ أُوقف التسجيل لحماية التدقيق المالي. أصلح السجل قبل المتابعة.');
                    return;
                }
                expenseIds.add(expenseId);
            }
            const hadCashBalance = Object.prototype.hasOwnProperty.call(AppData, 'caisseBalance');
            const previousCashBalance = AppData.caisseBalance;
            const previousBalanceCents = anasToCents(hadCashBalance ? previousCashBalance : 0);
            if (!Number.isSafeInteger(previousBalanceCents) || previousBalanceCents < 0) {
                alert('رصيد الصندوق غير صالح؛ لم يتم تسجيل المصروف.');
                return;
            }
            let registerAsDriverAdvance = paymentMethod === 'driver_advance';
            let openingBalanceCents = 0;
            if (paymentMethod === 'cash' && previousBalanceCents < amountCents) {
                const chooseAdvance = confirm(
                    'رصيد الصندوق لا يكفي. اختر طريقة المتابعة:\nموافق: تسجيل المصروف كعهدة / على الحساب دون خصم من الصندوق.\nإلغاء: إدخال رصيد افتتاحي سريع ثم إتمام الصرف.'
                );
                if (chooseAdvance) {
                    paymentMethod = 'driver_advance';
                    registerAsDriverAdvance = true;
                } else {
                    const deficit = amountCents - previousBalanceCents;
                    const openingInput = prompt(
                        'أدخل مبلغ الرصيد الافتتاحي النقدي (د.ج) — الحد الأدنى لإتمام هذا المصروف: ' +
                        anasCentsToCurrency(deficit).toFixed(2),
                        anasCentsToCurrency(deficit).toFixed(2)
                    );
                    if (openingInput === null) return;
                    openingBalanceCents = anasToCents(String(openingInput).trim().replace(',', '.'));
                    if (!Number.isSafeInteger(openingBalanceCents) || openingBalanceCents < deficit) {
                        alert('الرصيد الافتتاحي يجب أن يغطي العجز على الأقل؛ لم يتم تسجيل أي حركة.');
                        return;
                    }
                }
            }
            const cashDeductionCents = paymentMethod === 'cash' ? amountCents : 0;
            const nextBalanceCents = previousBalanceCents + openingBalanceCents - cashDeductionCents;
            if (!Number.isSafeInteger(nextBalanceCents) || nextBalanceCents < 0 ||
                nextBalanceCents > Number.MAX_SAFE_INTEGER) {
                alert('رصيد الصندوق أو نتيجة المصروف خارج المجال المالي الآمن؛ لم يتم تسجيل المصروف.');
                return;
            }
            const hadExpenses = Array.isArray(AppData.expenses);
            const previousExpenses = hadExpenses ? AppData.expenses.slice() : null;
            const hadCashMovements = Array.isArray(AppData.cashMovements);
            const previousCashMovements = hadCashMovements ? AppData.cashMovements.slice() : null;
            const hadAuditTrail = Object.prototype.hasOwnProperty.call(AppData, 'auditTrail');
            const previousAuditTrail = hadAuditTrail ? (Array.isArray(AppData.auditTrail) ? AppData.auditTrail.slice() : AppData.auditTrail) : null;
            const baseExpenseId = 'EXP-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 7).toUpperCase();
            let expenseId = baseExpenseId;
            let expenseSuffix = 1;
            while (expenseIds.has(expenseId)) expenseId = baseExpenseId + '-' + (expenseSuffix++);
            try {
            if (openingBalanceCents > 0) {
                if (!hadCashMovements) AppData.cashMovements = [];
                const movementId = 'CASH-OPEN-' + expenseId;
                if (AppData.cashMovements.some(row => String(row.id ?? '') === movementId)) {
                    alert('تعذر إنشاء حركة الرصيد الافتتاحي بسبب تعارض معرّف الحركة.');
                    if (!hadCashMovements) delete AppData.cashMovements;
                    return;
                }
                AppData.cashMovements.push({
                    id: movementId, type: 'add', amount: anasCentsToCurrency(openingBalanceCents),
                    description: 'رصيد افتتاحي سريع قبل المصروف ' + expenseId,
                    referenceType: 'opening_balance', referenceId: expenseId,
                    date: new Date().toISOString(),
                    userId: AppData.currentUser && AppData.currentUser.id != null ? String(AppData.currentUser.id) : null,
                    userName: AppData.currentUser && AppData.currentUser.name ? String(AppData.currentUser.name) : 'غير محدد'
                });
            }
            if (paymentMethod === 'cash' || openingBalanceCents > 0) {
                AppData.caisseBalance = anasCentsToCurrency(nextBalanceCents);
            }
            if (!hadExpenses) AppData.expenses = [];
            AppData.expenses.push({
                id: expenseId,
                account: acc, desc: desc, amt: amt, date: new Date().toISOString(),
                paymentMethod: registerAsDriverAdvance ? 'driver_advance' : paymentMethod,
                settlementStatus: registerAsDriverAdvance ? 'pending' : 'settled',
                userId: AppData.currentUser && AppData.currentUser.id != null ? String(AppData.currentUser.id) : null,
                userName: AppData.currentUser && AppData.currentUser.name ? String(AppData.currentUser.name) : 'غير محدد'
            });
            if (paymentMethod === 'cash') {
                if (!Array.isArray(AppData.cashMovements)) AppData.cashMovements = [];
                const movementId = 'CASH-EXP-' + expenseId;
                if (AppData.cashMovements.some(row => String(row.id ?? '') === movementId)) throw new Error('تعارض معرّف حركة المصروف في سجل الصندوق.');
                AppData.cashMovements.push({
                    id: movementId, idempotencyKey: 'EXPENSE:' + expenseId,
                    balanceBeforeCentimes: previousBalanceCents + openingBalanceCents,
                    balanceAfterCentimes: nextBalanceCents, referenceType: 'expense', referenceId: expenseId,
                    type: 'subtract', paymentChannel: 'cash', cashImpact: true,
                    amount: amt, description: 'مصروف نقدي: ' + desc, date: new Date().toISOString(),
                    userId: AppData.currentUser && AppData.currentUser.id != null ? String(AppData.currentUser.id) : null,
                    userName: AppData.currentUser && AppData.currentUser.name ? String(AppData.currentUser.name) : 'غير محدد'
                });
            }
            if (typeof anasAppendAuditTrailEvent !== 'function') throw new Error('سجل التدقيق غير متاح؛ أُوقف تسجيل المصروف دون اعتماد غير مكتمل.');
            anasAppendAuditTrailEvent({id:'AUD-EXPENSE-'+expenseId,eventType:'EXPENSE_COMMITTED',entityType:'expense',entityId:String(expenseId),referenceType:'expense',referenceId:String(expenseId),amountCentimes:amountCents,paymentMethod:registerAsDriverAdvance?'driver_advance':paymentMethod,cashImpact:paymentMethod==='cash'});
            if (openingBalanceCents > 0) anasAppendAuditTrailEvent({id:'AUD-EXPENSE-OPEN-'+expenseId,eventType:'CASH_OPENING_BALANCE_COMMITTED',entityType:'cash_movement',entityId:'CASH-OPEN-'+expenseId,referenceType:'opening_balance',referenceId:expenseId,amountCentimes:openingBalanceCents,direction:'in'});
            } catch (mutationError) {
                if (hadCashBalance) AppData.caisseBalance=previousCashBalance; else delete AppData.caisseBalance;
                if (hadExpenses) AppData.expenses=previousExpenses; else delete AppData.expenses;
                if (hadCashMovements) AppData.cashMovements=previousCashMovements; else delete AppData.cashMovements;
                if (hadAuditTrail) AppData.auditTrail=previousAuditTrail; else delete AppData.auditTrail;
                updateCashUI(); console.error('ANAS expense transaction preparation failed',mutationError);
                alert('تعذر تجهيز قيد المصروف أو سجل التدقيق؛ أُعيدت جميع البيانات المالية إلى حالتها السابقة ولم يُعتمد المصروف.'); return;
            }
            let expenseSaved = false;
            try {
                // Keep the exact legacy save acknowledgement, then await the durable IndexedDB commit.
                expenseSaved = saveDB() === true;
                if (!expenseSaved) throw new Error('فشل تأكيد الحفظ المحلي الأولي.');
                if (await saveDBDurably() !== true)
                    throw new Error('لم يؤكد التخزين الدائم حفظ المصروف.');
            } catch (err) {
                expenseSaved = false;
                console.error('ANAS durable expense save failed', err);
            }
            if (!expenseSaved) {
                if (hadCashBalance) AppData.caisseBalance = previousCashBalance; else delete AppData.caisseBalance;
                if (hadExpenses) AppData.expenses = previousExpenses; else delete AppData.expenses;
                if (hadCashMovements) AppData.cashMovements = previousCashMovements; else delete AppData.cashMovements;
                if (hadAuditTrail) AppData.auditTrail = previousAuditTrail; else delete AppData.auditTrail;
                try {
                    const rollbackSaved = saveDB() === true;
                    if (!rollbackSaved) throw new Error('فشل حفظ الاسترجاع المحلي الأولي.');
                    if (await saveDBDurably() !== true)
                        throw new Error('لم يؤكد التخزين الدائم حفظ استرجاع المصروف.');
                } catch (rollbackError) { console.error('ANAS expense rollback persistence failed', rollbackError); }
                updateCashUI();
                alert('تعذر حفظ المصروف في التخزين الدائم؛ أُعيد رصيد الصندوق وسجلا المصروفات والحركات إلى الحالة السابقة.');
                return;
            }
            updateCashUI();
            renderExpenseLedger();
            alert('تم تسجيل المصروف بنجاح ✅');
        }

function renderExpenseLedger() {
            const host=document.getElementById('expenseLedgerRows'), summary=document.getElementById('expenseLedgerSummary'); if(!host||!summary)return;
            const el=id=>document.getElementById(id), rows=Array.isArray(AppData.expenses)?AppData.expenses:[];
            const q=String(el('expenseLedgerSearch')?.value||'').trim().toLocaleLowerCase(), method=String(el('expenseLedgerMethod')?.value||'all'), status=String(el('expenseLedgerStatus')?.value||'all'), from=String(el('expenseLedgerFrom')?.value||''), to=String(el('expenseLedgerTo')?.value||'');
            if(from&&to&&from>to){summary.innerHTML='<div style="grid-column:1/-1;color:#b91c1c;">تاريخ البداية يجب ألا يتجاوز تاريخ النهاية.</div>';host.replaceChildren();return;}
            const dateKey=r=>{const raw=r.date??r.createdAt??r.created_at??r.timestamp??'';if(raw==='')return '';const d=typeof reportParseDate==='function'?reportParseDate(raw):new Date(raw);if(!d||Number.isNaN(d.getTime()))return '';return typeof reportLocalDateValue==='function'?reportLocalDateValue(d):d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
            const state=r=>String(r.settlementStatus||(r.paymentMethod==='driver_advance'?'pending':'settled')).toLowerCase(), labels={cash:'نقداً',card:'بطاقة',cheque:'شيك',driver_advance:'عهدة / على الحساب'};
            const filtered=rows.filter(r=>{if(!r||typeof r!=='object'||Array.isArray(r))return false;const m=String(r.paymentMethod||'cash').toLowerCase(),s=state(r),d=dateKey(r);if(method!=='all'&&m!==method)return false;if(status!=='all'&&s!==status)return false;if((from||to)&&!d)return false;if(from&&d<from)return false;if(to&&d>to)return false;return !q||[r.desc,r.account,r.userName,r.userId,r.id].some(v=>String(v??'').toLocaleLowerCase().includes(q));});
            let total=0n,cash=0n,noncash=0n,pending=0n,invalid=0;
            const prepared=filtered.map(r=>{const cents=anasToCents(r.amt??r.amount),ok=Number.isSafeInteger(cents)&&cents>0;if(!ok)invalid++;else{const v=BigInt(cents);total+=v;if(state(r)==='pending')pending+=v;else if(String(r.paymentMethod||'cash')==='cash')cash+=v;else noncash+=v;}const d=dateKey(r),dt=d?new Date(d+'T12:00:00'):null;return {r,cents:ok?cents:null,date:dt&&!Number.isNaN(dt.getTime())?dt.toLocaleDateString('fr-DZ'):'بدون تاريخ'};});
            const money=c=>{const x=c<0n?-c:c;return(c<0n?'-':'')+(x/100n).toLocaleString('fr-DZ')+','+String(x%100n).padStart(2,'0')+' د.ج';};
            summary.innerHTML=[['إجمالي المصروفات',money(total)],['مصروفات نقدية مسددة',money(cash)],['بطاقة وشيك مسدد',money(noncash)],['عهد قيد التسوية',money(pending)]].map(([l,v])=>'<div style="border:1px solid var(--mp-border);border-radius:9px;padding:10px;background:var(--mp-card-bg,var(--mp-card));min-width:0;"><div style="font-size:11px;color:var(--mp-text-muted);">'+l+'</div><strong style="display:block;margin-top:5px;overflow-wrap:anywhere;">'+v+'</strong></div>').join('')+(invalid?'<div style="grid-column:1/-1;color:#b91c1c;font-size:12px;">تنبيه: '+invalid+' سجل بمبلغ غير صالح لم يدخل في الإجمالي.</div>':'');
            prepared.sort((a,b)=>(b.r.date?Date.parse(b.r.date):0)-(a.r.date?Date.parse(a.r.date):0));
            if(!prepared.length){host.innerHTML='<p style="text-align:center;color:var(--mp-text-muted);padding:14px;">لا توجد مصروفات مطابقة لخيارات البحث والتصفية.</p>';return;}
            host.innerHTML=prepared.map(({r,cents,date})=>'<article role="listitem" style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;padding:11px 9px;border-bottom:1px solid var(--mp-border);"><div style="min-width:0;flex:1;"><strong style="display:block;overflow-wrap:anywhere;">'+anasEscapeHTML(String(r.desc||'مصروف عام'))+'</strong><div style="font-size:12px;color:var(--mp-text-muted);margin-top:4px;overflow-wrap:anywhere;">'+anasEscapeHTML(String(r.account||'مصاريف عامة'))+' · '+date+' · '+anasEscapeHTML(String(r.userName||'غير محدد'))+'</div><div style="font-size:11px;color:var(--mp-text-muted);margin-top:3px;">رقم القيد: '+anasEscapeHTML(String(r.id||'—'))+'</div></div><div style="text-align:left;min-width:120px;"><strong>'+(cents===null?'مبلغ غير صالح':money(BigInt(cents)))+'</strong><div style="font-size:11px;color:var(--mp-text-muted);">'+(labels[String(r.paymentMethod||'cash')]||'طريقة غير معروفة')+' · '+(state(r)==='pending'?'قيد التسوية':state(r)==='settled'?'مسدد':'غير محدد')+'</div></div></article>').join('');
        }

  root.submitExpenseOperation = submitExpenseOperation;
  root.renderExpenseLedger = renderExpenseLedger;
})(window);
