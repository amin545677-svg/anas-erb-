(function (root) {
  'use strict';
  if (!root || root.ANASI18n) return;

  const STORAGE_KEY = 'anas.erp.ui.language.v1';
  const SUPPORTED = Object.freeze(['ar', 'en', 'fr']);
  const DIRECTIONS = Object.freeze({ ar: 'rtl', en: 'ltr', fr: 'ltr' });

  // Keys are the Arabic source labels already present in the ERP. Business records,
  // product names, customer names, identifiers and financial values are never translated.
  const CATALOG = Object.freeze({
    en: Object.freeze({
      'الرئيسية':'Home','المبيعات':'Sales','المشتريات':'Purchases','المخزون':'Inventory',
      'الزبائن':'Customers','العملاء':'Customers','الموردون':'Suppliers','الموردين':'Suppliers',
      'نقطة البيع':'Point of Sale','المزيد':'More','الإعدادات':'Settings','الإعدادات العامة والجبائية':'General & Tax Settings',
      'التقارير':'Reports','الصندوق':'Cashbox','الشاحنات':'Trucks','المخازن':'Warehouses',
      'المستخدمون':'Users','المستخدمين':'Users','الصلاحيات':'Permissions','مركز الذكاء الاصطناعي':'AI Center',
      'الذكاء الاصطناعي':'Artificial Intelligence','إدارة المبيعات':'Sales Management',
      'إدارة المشتريات':'Purchase Management','إدارة المخزون':'Inventory Management',
      'إدارة العملاء':'Customer Management','إدارة الموردين':'Supplier Management',
      'حفظ':'Save','إلغاء':'Cancel','تعديل':'Edit','حذف':'Delete','إضافة':'Add','إضافة جديد':'Add New',
      'بحث':'Search','بحث...':'Search...','تحديث':'Refresh','إغلاق':'Close','رجوع':'Back',
      'تأكيد':'Confirm','متابعة':'Continue','طباعة':'Print','تصدير':'Export','استيراد':'Import',
      'تحميل':'Download','رفع':'Upload','موافق':'OK','نعم':'Yes','لا':'No',
      'التاريخ':'Date','من التاريخ':'From date','إلى التاريخ':'To date','الاسم':'Name',
      'رقم الهاتف':'Phone number','العنوان':'Address','ملاحظات':'Notes','الحالة':'Status',
      'الإجمالي':'Total','المجموع':'Total','المدفوع':'Paid','المتبقي':'Remaining',
      'السعر':'Price','الكمية':'Quantity','المنتج':'Product','المنتجات':'Products',
      'اسم المنتج':'Product name','الزبون':'Customer','العميل':'Customer','المورد':'Supplier',
      'رقم الفاتورة':'Invoice number','الفاتورة':'Invoice','الفواتير':'Invoices',
      'فاتورة بيع':'Sales invoice','فاتورة شراء':'Purchase invoice','الربح':'Profit',
      'الأرباح':'Profits','التكلفة':'Cost','الرصيد':'Balance','الدين':'Debt','الديون':'Debts',
      'رصيد المخزون':'Stock balance','المخزون الحالي':'Current stock','الوحدة':'Unit',
      'التصنيف':'Category','المستودع':'Warehouse','المخزن':'Store','المستخدم':'User',
      'اسم المستخدم':'Username','كلمة المرور':'Password','تسجيل الدخول':'Sign in',
      'تسجيل الخروج':'Sign out','مظهر التطبيق':'Application appearance',
      'اختر تلقائي حسب الجهاز أو الوضع النهاري أو الليلي.':'Choose system, light, or dark appearance.',
      'نمط المظهر':'Appearance mode','تلقائي حسب الجهاز':'System default','نهاري':'Light','ليلي':'Dark',
      'الوضع الليلي':'Dark mode','الوضع النهاري':'Light mode','تغيير مظهر التطبيق':'Change application appearance',
      'اسم التطبيق:':'Application name:','اسم المؤسسة / المتجر:':'Business / store name:',
      'رقم السجل التجاري (RC / CR):':'Commercial registration number (RC / CR):',
      'المعرف الجبائي (NIF):':'Tax identification number (NIF):',
      'رقم التعريف الإحصائي (NIS / NIC):':'Statistical identification number (NIS / NIC):',
      'رقم الهاتف الأساسي:':'Primary phone number:','هاتف إضافي:':'Additional phone:',
      'العنوان والمنطقة التفصيلي:':'Full address:','مقاس الطابعة الحرارية:':'Thermal printer width:',
      'حفظ البيانات':'Save data','تم الحفظ بنجاح':'Saved successfully',
      'لا توجد بيانات':'No data available','لا توجد نتائج':'No results found',
      'يرجى الانتظار':'Please wait','جارٍ التحميل...':'Loading...',
      'حدث خطأ':'An error occurred','تعذر إتمام العملية':'The operation could not be completed',
      'اللغة':'Language','لغة التطبيق':'Application language','اختر لغة الواجهة':'Choose the interface language',
      'العربية':'Arabic','الإنجليزية':'English','الفرنسية':'French'
      ,'الاستعلامات':'Queries','المصاريف':'Expenses','المزامنة والسحابة':'Cloud Sync','⭐ المميزة':'⭐ Featured',
      '🟢 متوفر':'🟢 Available','🟠 منخفض':'🟠 Low stock','🔴 نافد':'🔴 Out of stock',
      'عرض المنتجات':'View products','إجمالي الفاتورة':'Invoice total','نقداً':'Cash','شيك':'Cheque',
      'البيان':'Description','طريقة الدفع':'Payment method','إغلاق ✕':'Close ✕','↩ رجوع':'↩ Back',
      'التنقل':'Navigation','✕ إغلاق':'✕ Close','الأقسام الرئيسية':'Main sections',
      'المبيعات (POS)':'Sales (POS)','المخزن (Mstore)':'Store (Mstore)','تنبيهات المخزون والديون':'Stock and debt alerts',
      'مفعل':'Enabled','المزيد من الأدوات':'More tools','الشاحنات والنقل':'Trucks and transport',
      'تحويلات المخزون':'Stock transfers','أرصدة المستودعات':'Warehouse balances',
      'المستخدمون والصلاحيات':'Users and permissions','مركز الملفات الذكي':'Smart file center',
      'إعادة طباعة الفاتورة':'Reprint invoice','اعاده طباعه الفاتوره':'Reprint invoice',
      'تثبيت سعر البيع 1 (جملة)':'Set selling price 1 (wholesale)',
      'تثبيت سعر البيع 2 (نصف جملة)':'Set selling price 2 (semi-wholesale)',
      'تثبيت سعر البيع 3 (تجزئة)':'Set selling price 3 (retail)',
      'الاستعلام عن الباقي عند العميل':'Check customer balance',
      'إضافة منتج جديد':'Add new product','اضافه منتج جديد':'Add new product',
      'عرض الفواتير السابقة':'View previous invoices','مسح المنتجات من القائمه':'Clear product list',
      'حاسب':'Calculator','☷ قائمة':'☷ List','▦ شبكة':'▦ Grid','سلة البيع':'Sales cart',
      'بند حر':'Custom line item','إتمام البيع':'Complete sale','🗑️ مسح الكل':'🗑️ Clear all',
      '📷 ماسح فاتورة الشراء AI':'📷 AI purchase invoice scanner','💾 حفظ':'💾 Save',
      'تاريخ الفاتورة':'Invoice date','معاينة الفاتورة الحالية':'Preview current invoice',
      'المتبقي بعد الدفع':'Remaining after payment','سجل فواتير المشتريات':'Purchase invoice history',
      'فاتورة مشتريات':'Purchase invoice','اضافة عميل جديد (مع NIF / RC / GPS)':'Add customer (NIF / RC / GPS)',
      'الأرصدة الافتتاحية والمبالغ النقدية للعملاء':'Customer opening balances and cash amounts',
      'ذمم العملاء - المبالغ المتبقية عند العملاء من الفواتير الآجل':'Customer receivables from credit invoices',
      'ذمم العملاء - تقرير':'Customer receivables report','العملاء المتبقي لهم أرصدة - تقرير':'Customers with outstanding balances report',
      'فحص ارصدة العملاء':'Audit customer balances','عرض وإدارة العملاء':'View and manage customers',
      '👥 دليل العملاء الاحترافي':'👥 Customer directory',
      'ابحث بالاسم أو الهاتف أو العنوان، ثم عدّل بيانات العميل عند الحاجة.':'Search by name, phone or address, then edit customer details when needed.',
      'كل العملاء':'All customers','عليهم ديون':'With debts','بدون ديون':'No debts',
      'اضافة مورد جديد (مع NIF / RC / Art)':'Add supplier (NIF / RC / Art)',
      'الأرصدة الافتتاحية والمبالغ النقدية للموردين':'Supplier opening balances and cash amounts',
      'المبالغ المتبقية للموردين من الفواتير الآجل':'Supplier balances from credit invoices',
      'المبالغ المتبقية للموردين - تقرير':'Supplier outstanding balances report',
      'الموردين المتبقي عندهم أرصدة - تقرير':'Suppliers with outstanding balances report',
      'فحص ارصدة الموردين':'Audit supplier balances','عرض الموردين':'View suppliers',
      'اضافه للصندوق':'Add to cashbox','خصم من الصندوق':'Withdraw from cashbox',
      'ادخل المبلغ (د.ج)':'Enter amount (DZD)','بطاقه':'Card',
      'اضافة مبالغ المبيعات والعملاء للصندوق':'Add sales and customer receipts to cashbox',
      'خصم مبالغ المشتريات والموردين من الصندوق':'Deduct purchases and supplier payments from cashbox',
      'خصم مبالغ المصروفات من الصندوق':'Deduct expenses from cashbox',
      'أضافة المبلغ للصندوق':'Add amount to cashbox','الرصيد:':'Balance:',
      'عهدة / على الحساب (دون خصم من الصندوق)':'On account (not deducted from cashbox)',
      'اضافة تصنيف جديد':'Add new category','تعديل اسعار المنتجات':'Edit product prices',
      'استيراد بيانات المنتجات من ملف اكسل':'Import products from Excel',
      '📋 الجرد الفعلي وتسوية الفروقات':'📋 Physical stocktake and variance adjustment',
      'اسم الجرد':'Stocktake name','النطاق':'Scope','كل المنتجات':'All products',
      'الناقص أو النافد':'Low or out of stock','حسب التصنيف':'By category',
      'التصنيف (اختياري)':'Category (optional)','بحث منتج':'Search product',
      '➕ إنشاء جلسة جرد':'➕ Create stocktake session','↻ تحديث الجدول':'↻ Refresh table',
      '⬇ تصدير محضر Excel / CSV':'⬇ Export Excel / CSV report',
      'لا توجد جلسة جرد مفتوحة.':'No open stocktake session.',
      '💾 حفظ المسودة':'💾 Save draft','🔒 اعتماد التسوية':'🔒 Approve adjustment',
      'قائمة السلع والكميات المتوفرة بالمخزن:':'Products and quantities available in the store:',
      'كل الفئات':'All categories','كل الحالات':'All statuses','⭐ مميز':'⭐ Featured',
      'متوفر':'Available','منخفض':'Low stock','نافد':'Out of stock',
      '🔁 التحويل بين المخازن':'🔁 Transfer between stores','🏬 أرصدة المخازن':'🏬 Store balances',
      '🧾 إنشاء سند تحويل جديد':'🧾 Create transfer voucher','من المخزن (المصدر)':'From store (source)',
      'إلى المخزن (الوجهة)':'To store (destination)',
      'سعر الشراء / الوحدة (د.ج) — اختياري':'Purchase price / unit (DZD) — optional',
      'سعر البيع / الوحدة (د.ج) — اختياري':'Selling price / unit (DZD) — optional',
      'إجمالي القيم سيظهر بعد تحديد الكمية.':'Totals will appear after entering the quantity.',
      'اختر المخزن والمنتج لعرض الرصيد':'Select a store and product to view the balance',
      'الكمية المراد تحويلها':'Quantity to transfer','ملاحظة (اختياري)':'Note (optional)',
      '✔️ اعتماد سند التحويل وتحديث الأرصدة':'✔️ Approve transfer and update balances',
      '📚 سجل سندات التحويل':'📚 Transfer voucher history','اختر المخزن':'Select store',
      '🧾 تدقيق سجل التحويلات':'🧾 Audit transfer ledger','بدء التدقيق الآن':'Start audit',
      'للفترة من':'From','إلى':'To','المتجر':'Store','عرض حركة المتجر':'View store activity',
      'عرض حركة المتجر - رسم بياني':'View store activity chart','تقرير بالمبيعات':'Sales report',
      'تقارير الأرباح':'Profit reports','عرض فواتير المبيعات':'View sales invoices',
      'سجل فواتير المبيعات':'Sales invoice history','تقرير بالخصومات':'Discount report',
      'تقرير بالفواتير الآجل':'Credit invoice report','تقرير بالفواتير المرتجع-مبيعات':'Sales returns report',
      'تقرير بفواتير المبيعات التي تم إلغاؤها':'Cancelled sales invoices report',
      'تقرير بعروض الأسعار':'Quotations report','إجمالي الضرائب حسب الصنف':'Total tax by product',
      'إجمالي الضرائب حسب العميل':'Total tax by customer','ذمم العملاء':'Customer receivables',
      'كشف حساب عميل':'Customer statement','كشف تفصيلي':'Detailed statement',
      'إخفاء عمود الرصيد':'Hide balance column','إخفاء رصيد ما قبل الفترة':'Hide opening balance',
      'إظهار الفواتير النقد':'Show cash invoices','تقرير مصادقة حساب العميل':'Customer account confirmation report',
      'تقرير بحركة الرصيد الافتتاحي والقيد للعميل':'Customer opening balance and entries report',
      'تقرير بالفواتير للعميل':'Customer invoices report','تقرير بالفواتير للعميل - إجمالي':'Customer invoices summary',
      'تقرير بالفواتير المرتجع لعميل':'Customer returns report','تقرير بسندات القبض لعميل':'Customer receipts report',
      'تقرير بسندات الصرف لعميل':'Customer payments report','تقرير بحركة التسديد لعميل':'Customer settlement activity',
      'تقرير إجمالي حسب الصنف لعميل':'Customer totals by product',
      'تقرير بحركة سداد العملاء':'Customer payment activity',
      'تقرير بحركة سداد العملاء حسب طريقة الدفع':'Customer payments by method',
      'تقرير بالمشتريات':'Purchase report','تقرير بحركة الرصيد الافتتاحي والقيد للمورد':'Supplier opening balance and entries report',
      'تقرير بفواتير المورد':'Supplier invoices report','تقرير بفواتير المورد - إجمالي':'Supplier invoices summary',
      'تقرير بسندات الصرف لمورد':'Supplier payments report','تقرير بسندات القبض لمورد':'Supplier receipts report',
      'تقرير بحركة التسديد لمورد':'Supplier settlement activity',
      'تقرير إجمالي حسب الصنف لمورد':'Supplier totals by product',
      'تقرير بحركة سداد الموردين':'Supplier payment activity',
      'تقرير بحركة سداد الموردين حسب طريقة الدفع':'Supplier payments by method',
      'تقرير بحركة الصندوق':'Cashbox activity report','إظهار حركات الإضافة':'Show cash additions',
      'إظهار حركات الخصم':'Show cash deductions','إظهار حركات شاشة الصندوق':'Show cashbox screen movements',
      'تقرير رأس المال':'Capital report','حساب الزكاة':'Zakat calculation',
      'تقرير بالإقرار الضريبي':'Tax declaration report',
      'تقرير بالإقرار الضريبي مع المرتجع':'Tax declaration including returns',
      'المصروفات':'Expenses','تقرير بالمصروفات':'Expense report',
      'تقرير بالمصروفات حسب الحساب':'Expenses by account report','تقرير بالمصروفات لحساب':'Expenses for account report',
      'جرد مخزني':'Stocktake','إظهار الكميات المتوفرة':'Show available quantities',
      'جرد مخزني حسب التصنيف':'Stocktake by category','جرد مخزني لصنف':'Stocktake by product',
      'تقرير بالمنتجات حسب تاريخ الانتهاء':'Products by expiry date report',
      'تقرير بحركة منتج':'Product movement report','تقرير بالمنتجات التالفة':'Damaged products report',
      '📊 الإحصائيات الشاملة':'📊 Comprehensive statistics','الإحصائيات الشاملة':'Comprehensive statistics',
      'الموقع الجغرافي / إحداثيات GPS:':'Location / GPS coordinates:',
      '📍 التقاط الموقع الجغرافي الحالي تلقائياً':'📍 Capture current location automatically',
      '58 ملم (طابعة بلوتوث محمولة)':'58 mm (portable Bluetooth printer)',
      '80 ملم (طابعة فواتير مكتبية)':'80 mm (desktop receipt printer)','تذييل الفاتورة:':'Invoice footer:',
      '☁️ ربط خادم الذكاء الاصطناعي':'☁️ Connect AI server',
      'الصق هنا رابط Cloudflare Worker الذي ينتهي بـ workers.dev. لا تضع مفتاح Gemini هنا.':'Paste the Cloudflare Worker URL ending in workers.dev. Do not put a Gemini key here.',
      'رابط خادم الذكاء الاصطناعي':'AI server URL','💾 حفظ رابط الخادم':'💾 Save server URL',
      '🔌 اختبار الاتصال':'🔌 Test connection','ℹ️ حول التطبيق':'ℹ️ About the app',
      'اسم التطبيق':'Application name','الإصدار':'Version','نسخة تطويرية':'Development build',
      '🔄 تحديث الواجهة مع حفظ البيانات':'🔄 Refresh interface while preserving data',
      'يحدّث ملفات التطبيق دون مسح بياناتك المحلية.':'Updates application files without clearing local data.',
      '💾 حفظ الإعدادات':'💾 Save settings','المستخدم النشط حالياً:':'Currently active user:',
      '➕ إضافة مستخدم جديد':'➕ Add new user','السحابة والمزامنة والنسخ الاحتياطي':'Cloud, sync and backup',
      'حالة حفظ البيانات:':'Data save status:','محفوظة محلياً ✅':'Saved locally ✅',
      '💾 تحميل وحفظ نسخة احتياطية كاملة (JSON)':'💾 Download full backup (JSON)',
      'استرجاع البيانات من نسخة سابقة:':'Restore data from a previous backup:',
      '📂 اختيار ملف النسخة واسترجاعها':'📂 Select and restore backup file',
      '☁️ ربط Firebase — Anas ERP':'☁️ Connect Firebase — Anas ERP',
      'رابط Cloudflare Worker بعد النشر':'Cloudflare Worker URL after deployment',
      'البريد الإلكتروني لحساب Firebase Authentication':'Firebase Authentication email',
      '🧪 اختبار اتصال الخادم':'🧪 Test server connection','🔎 فحص شامل للربط':'🔎 Run full connection check',
      '🔐 تسجيل الدخول بالبريد':'🔐 Sign in with email',
      '🔵 المتابعة باستخدام Google':'🔵 Continue with Google','سبب المشكلة والحل:':'Problem and solution:',
      '☁️ رفع نسخة البيانات':'☁️ Upload data backup','⬇️ استرجاع من السحابة':'⬇️ Restore from cloud',
      '🔄 مزامنة العمليات':'🔄 Synchronize operations',
      'المزامنة التشغيلية غير مفعّلة بعد. النسخ الاحتياطي والاسترجاع اليدوي يعملان بشكل مستقل.':'Operational sync is not enabled yet. Manual backup and restore work independently.',
      'تم إيقاف واجهة Webhook القديمة لحماية بيانات ANAS ERP.':'The legacy Webhook interface is disabled to protect ANAS ERP data.',
      'مركز الذكاء الاصطناعي | ANAS AI':'AI Center | ANAS AI','مساعد أعمالك الذكي':'Your smart business assistant',
      'حلّل بياناتك، افهم ملفاتك، واكتشف مؤشرات العمل — مع بقاء قرار الاستيراد والمحاسبة بيدك.':'Analyze data, understand files and discover business insights — while you retain control of imports and accounting.',
      'تحليل Excel/CSV':'Analyze Excel/CSV','استخراج PDF':'Extract PDF','مراجعة قبل التغيير':'Review before changes',
      '⚡ ابدأ بسؤال جاهز':'⚡ Start with a suggested question','📦 مراجعة المخزون':'📦 Review inventory',
      '👥 ديون العملاء':'👥 Customer debts','📈 مؤشرات النشاط':'📈 Business metrics','🧾 تدقيق ملف':'🧾 Audit a file',
      '⚙️ إعداد / اختبار اتصال الذكاء الاصطناعي':'⚙️ Configure / test AI connection',
      'الكل (شامل)':'All (comprehensive)','الفواتير':'Invoices','ذمم العملاء (الكريدي)':'Customer receivables (credit)',
      'مستحقات الموردين':'Supplier payables','الاستعلامات وسجل فواتير المبيعات':'Queries and sales invoice history',
      '📊 فتح التقارير والإحصائيات':'📊 Open reports and statistics',
      '🧾 فاتورة زبون قانونية — بضغطة واحدة':'🧾 Legal customer invoice — one click',
      'يطبع آخر فاتورة محفوظة بتنسيق A4 مع بيانات المؤسسة والزبون والأصناف والمبالغ.':'Prints the latest saved invoice in A4 format with business, customer, item and amount details.',
      '📄 إصدار / طباعة الفاتورة القانونية':'📄 Generate / print legal invoice',
      'آخر 7 أيام':'Last 7 days','آخر 30 يوماً':'Last 30 days','كل الفواتير':'All invoices',
      'الأحدث':'Newest','الأقدم':'Oldest','الأعلى مبلغاً':'Highest amount',
      '➕ تسجيل رحلة جديدة':'➕ Register a new trip','رقم الشاحنة / لوحة الترقيم *':'Truck number / license plate *',
      'اسم السائق *':'Driver name *','نقطة الانطلاق *':'Departure point *','الوجهة *':'Destination *',
      'نوع الحمولة / البضاعة':'Cargo / goods type','📦 أصناف التسليم المرتبطة بالمخزون (اختياري)':'📦 Inventory-linked delivery items (optional)',
      'الوزن بالكيلوغرام':'Weight in kilograms','تكلفة الرحلة (د.ج)':'Trip cost (DZD)',
      'مخططة':'Planned','ملغاة':'Cancelled','تاريخ ووقت الانطلاق':'Departure date and time',
      'حفظ الرحلة':'Save trip','📋 سجل الرحلات':'📋 Trip history',
      'معالجات متقدمة':'Advanced operations','تخصيص دفعات العملاء والموردين':'Allocate customer and supplier payments',
      'تعديل فاتورة مبيعات':'Edit sales invoice','تعديل فاتورة مشتريات':'Edit purchase invoice',
      'الغاء فاتورة مبيعات / مشتريات':'Cancel sales / purchase invoice',
      'الغاء مبلغ - صندوق / مصروفات':'Reverse amount — cashbox / expenses',
      'الغاء سند - قبض / صرف':'Cancel voucher — receipt / payment',
      'ارجاع فاتورة مبيعات':'Return sales invoice','ارجاع فاتورة مشتريات':'Return purchase invoice',
      'شاشة عرض الاسعار':'Price display screen','المشتريات والموردون':'Purchases and suppliers',
      'فواتير الشراء وإدخال البضاعة':'Purchase invoices and goods receiving',
      'دليل الموردين ومستحقاتهم':'Supplier directory and payables','اللوجستيات والنقل':'Logistics and transport',
      'اعدادات النظام':'System settings','الاعدادات':'Settings','الضرائب':'Taxes',
      'مركز الملفات الذكي | Excel · PDF':'Smart File Center | Excel · PDF',
      'النسخ الاحتياطي والمساعدة':'Backup and help','النسخ الاحتياطي للبيانات':'Data backup',
      'تقرير اليومية (Z-Report)':'Daily report (Z-Report)','معاينة الفاتورة قبل الطباعة':'Preview invoice before printing',
      '🖨️ طباعة':'🖨️ Print','هل تريد العوده للقائمه الرئيسية':'Return to the main menu?',
      'التنبيهات!':'Alerts!','حسناً':'OK','عرض سعر':'Quotation',
      'تصفيه جميع الشاشات':'Clear all screens','🧾 إتمام البيع':'🧾 Complete sale',
      'إجمالي الفاتورة:':'Invoice total:','🧾 منتجات الفاتورة — اضغط لعرضها وتعديلها':'🧾 Invoice items — tap to view and edit',
      '＋ إضافة منتجات':'＋ Add products',
      'اضغط على السعر لتعديله، واكتب الكمية مباشرة أو استعمل − و＋. يتحدث الإجمالي تلقائياً.':'Tap the price to edit it, enter the quantity or use − and ＋. The total updates automatically.',
      'الزبون':'Customer','البيع النقدي لا يحتاج إلى تسجيل زبون. عند وجود دين، اختر زبوناً مسجلاً.':'Cash sales do not require a customer. For credit sales, select a registered customer.',
      'قناة التحصيل':'Payment channel','💵 نقدي — يدخل الصندوق':'💵 Cash — added to cashbox',
      '🧾 شيك — تحصيل بنكي/آجل':'🧾 Cheque — bank / deferred collection',
      '🏦 تحويل — تحصيل بنكي':'🏦 Transfer — bank collection','💳 بطاقة — تحصيل إلكتروني':'💳 Card — electronic collection',
      '📌 أخرى — تحصيل غير نقدي':'📌 Other — non-cash collection',
      'دفع كامل':'Full payment','دفع جزئي':'Partial payment','دين كامل':'Full credit',
      'المبلغ المقبوض الآن (د.ج)':'Amount received now (DZD)',
      'أدخل ما استلمته فعلياً فقط. سيُحسب الدين تلقائياً.':'Enter only the amount actually received. The debt is calculated automatically.',
      'الدين السابق':'Previous debt','قيمة الفاتورة':'Invoice amount','المقبوض الآن':'Received now',
      'الرصيد الجديد':'New balance','✅ تأكيد البيع وحفظ الفاتورة':'✅ Confirm sale and save invoice',
      'العودة إلى السلة دون تأكيد':'Return to cart without confirming',
      '💰 تقرير الأرباح والفوائد':'💰 Profit report','📦 اختيار منتج للفاتورة':'📦 Select product for invoice',
      '➕ بطاقة المنتج المتكاملة':'➕ Complete product card','صورة المنتج (من الكاميرا أو الاستديو)':'Product image (camera or gallery)',
      'رقم المنتج (Barcode):':'Product number (barcode):','اسم المنتج *:':'Product name *:',
      'الوصف:':'Description:','سعر 1 (جملة):':'Price 1 (wholesale):','سعر 2 (نصف جملة):':'Price 2 (semi-wholesale):',
      'سعر 3 (تجزئة):':'Price 3 (retail):','سعر الشراء (التكلفة):':'Purchase price (cost):',
      'الكمية بالمخزن:':'Quantity in stock:','حد الطلب (التنبيه عند النقص):':'Reorder level (low-stock alert):',
      'تاريخ الانتهاء:':'Expiry date:','التصنيف:':'Category:','المورد المعتمد / الأساسي:':'Approved / primary supplier:',
      'الوحدة *:':'Unit *:','+ إضافة وحدة':'+ Add unit',
      'كغ (كيلوغرام)':'kg (kilogram)','علبة':'Box','كرتون':'Carton','قطعة / حبة':'Piece / unit',
      'كيس':'Bag','باقة':'Pack','عبوة الوحدة (عدد القطع في العلبة/الكرتون):':'Units per pack (pieces per box/carton):',
      '💾 حفظ المنتج':'💾 Save product','➕ إضافة عميل جديد':'➕ Add new customer',
      'اسم العميل / المحل التجاري *:':'Customer / business name *:',
      'التعريف الإحصائي (NIS / NIC):':'Statistical identification (NIS / NIC):',
      'العنوان التفصيلي والمنطقة:':'Full address and area:','الموقع الجغرافي (GPS):':'GPS location:',
      '📍 التقاط موقع المحل الحالي (GPS) فوراً':'📍 Capture current business location (GPS)',
      'رصيد دين سابق عند إنشاء العميل (د.ج):':'Opening customer debt (DZD):',
      'حد الائتمان المسموح للعميل (د.ج، اتركه فارغاً دون حد):':'Customer credit limit (DZD; leave blank for no limit):',
      'يُوقف البيع الآجل إذا تجاوز الدين المتوقع هذا السقف.':'Credit sales are blocked if the expected debt exceeds this limit.',
      '💾 حفظ العميل':'💾 Save customer'
      ,'الكل':'All','المبلغ المدفوع الآن من الصندوق (د.ج) — المتبقي يُسجل ديناً على المورد':'Amount paid now from cashbox (DZD) — the remainder is recorded as supplier debt',
      'إذا لم تختر مورداً، يجب دفع كامل الفاتورة نقداً. لا يُسمح بتسجيل دين بلا مورد محدد.':'If no supplier is selected, the full invoice must be paid in cash. Debt cannot be recorded without a specified supplier.',
      'الحساب':'Account','ادخل المبلغ':'Enter amount','بطاقة':'Card','اضافة منتج جديد':'Add new product',
      'سند تحويل بين المخازن':'Inter-store transfer voucher',
      'تُعرض أسعار المنتج المسجلة تلقائياً هنا، ويمكن تعديلها قبل اعتماد السند.':'The product’s registered prices appear here automatically and can be edited before approving the voucher.',
      'أرصدة المخازن':'Store balances','🎨 مظهر التطبيق':'🎨 Application appearance',
      'رقم المادة الضريبية (Art):':'Tax article number (Art):','المستخدمين والصلاحيات':'Users and permissions',
      'احفظ نسخة من بياناتك لاسترجاعها بالكامل فوراً عند تغيير الهاتف أو فقدان جهاز العمل:':'Save a complete backup so you can restore your data if you change phones or lose your work device:',
      'استخدم قسم':'Use the section','ربط Firebase — Anas ERP':'Connect Firebase — Anas ERP',
      'ℹ️ حالة الاتصال: جارٍ التحقق من الإعدادات المحلية…':'ℹ️ Connection status: checking local settings…',
      'اليوم':'Today','حركة الشاحنات والحمولات':'Truck and cargo activity',
      'اختر منتجاً من المخزون':'Select a product from inventory','في الطريق':'In transit','تم التسليم':'Delivered',
      'تصدير CSV':'Export CSV','لا يوجد تنبيهات حالياً':'No alerts at the moment',
      'رقم الهاتف *:':'Phone number *:','➕ إضافة مورد جديد':'➕ Add new supplier',
      'اسم المورد / الشركة *:':'Supplier / company name *:','السجل التجاري (RC):':'Commercial register (RC):',
      'رقم المادة (Art):':'Tax article number (Art):','العنوان والمدينة:':'Address and city:',
      'مستحقات سابقة له (د.ج):':'Previous amount payable (DZD):','💾 حفظ المورد':'💾 Save supplier',
      '👤 إضافة مستخدم جديد':'👤 Add new user','الاسم الكامل *:':'Full name *:',
      'الدور:':'Role:','بائع':'Salesperson','مدير':'Manager','مدير عام':'General manager',
      'صلاحيات مخصصة':'Custom permissions','المخزن أو الشاحنة المسندة:':'Assigned store or truck:',
      'المخزن الثانوي الخاص بالمستخدم:':'User’s secondary store:',
      'يُحفظ مع حساب المستخدم ويمكن تخصيص اسم مستقل له.':'Saved with the user account; a separate name can be assigned.',
      'المهام المسموح بها:':'Allowed tasks:','المبيعات والبيع السريع':'Sales and quick sale',
      'تعديل الفواتير والأسعار':'Edit invoices and prices','العملاء والديون':'Customers and debts',
      'المنتجات والمخزون':'Products and inventory','المرتجعات':'Returns',
      'الصندوق والمصاريف':'Cashbox and expenses','الاستعلامات والإحصائيات':'Queries and statistics',
      'إدارة المستخدمين':'User management','النسخ الاحتياطي':'Backup',
      'تحديد المهام يحفظ إعدادات المستخدم. تطبيق المنع الفعلي على كل شاشة يحتاج ربط الصلاحيات بكل الأزرار والعمليات.':'Task selection saves the user settings. Enforcing restrictions on every screen requires permissions to be connected to all buttons and operations.',
      '💾 حفظ المستخدم':'💾 Save user','جميع حسابات الزبائن خالصة بنجاح ✅':'All customer accounts are fully settled ✅',
      'لا توجد منتجات مطابقة':'No matching products','＋ إضافة صنف جديد':'＋ Add new item',
      'ابدأ عملية البيع':'Start a sale','ابحث عن المنتج أو امسح الباركود لإضافته إلى الفاتورة.':'Search for a product or scan its barcode to add it to the invoice.',
      'تفاصيل السلعة':'Item details','الدين السابق:':'Previous debt:','قيمة الفاتورة:':'Invoice amount:',
      'المقبوض الآن:':'Received now:','الرصيد الجديد:':'New balance:',
      'فاتورة بيع رسمية (FACTURE)':'Official sales invoice (FACTURE)',
      'رقم الفاتورة:':'Invoice number:','التاريخ:':'Date:','طريقة السداد:':'Payment method:',
      'بيانات الزبون (Client)':'Customer details (Client)','السيد / المحل:':'Name / business:',
      'الهاتف:':'Phone:','الرقم':'Number','تعيين البضاعة (Désignation)':'Item designation (Désignation)',
      'السعر الفردي':'Unit price','المجموع د.ج':'Total (DZD)','المبلغ الإجمالي بالحروف:':'Total amount in words:',
      'أوقفت هذه الفاتورة عند المبلغ الإجمالي الصافي:':'This invoice is closed at the net total amount:',
      'لا غير.':'Only.','المجموع الإجمالي:':'Grand total:','الصافي للدفع (TTC):':'Net amount due (TTC):',
      'استلام وتوقيع الزبون':'Customer receipt and signature','ختم وتوقيع المؤسسة':'Company stamp and signature',
      'تفاصيل المشتريات':'Purchase details','الصنف':'Item','سعر الشراء':'Purchase price',
      'المدفوع الآن':'Paid now','المتبقي للمورد':'Remaining supplier balance',
      'توقيع وختم المؤسسة: ................................':'Company signature and stamp: ................................',
      'لا يوجد صنف مطابق للاسم أو الباركود':'No item matches the name or barcode',
      'لا يوجد عملاء مسجلون بعد. استخدم «إضافة عميل جديد» أولاً.':'No customers are registered yet. Use “Add new customer” first.',
      'لا توجد حسابات عملاء مطابقة. غيّر كلمات البحث أو امسحها.':'No matching customer accounts. Change or clear the search terms.',
      'عدد العملاء':'Customer count','إجمالي الديون الظاهرة':'Total displayed debts',
      '📞 اتصال':'📞 Call','واتساب · كشف الرصيد':'WhatsApp · Balance statement',
      '✏️ تعديل البيانات':'✏️ Edit details','عرض البيانات الإدارية':'View business details',
      'مسح البحث':'Clear search','➕ إضافة أول عميل':'➕ Add first customer',
      'لا توجد فواتير مبيعات محفوظة حتى الآن':'No sales invoices have been saved yet',
      'بعد تسجيل فاتورة وحفظها، ستظهر هنا تلقائيًا.':'After an invoice is recorded and saved, it will appear here automatically.',
      'لا توجد فواتير مطابقة':'No matching invoices','غيّر كلمات البحث أو امسحها لعرض جميع الفواتير.':'Change or clear the search terms to show all invoices.',
      'سعر الشراء المسجل:':'Recorded purchase price:','· سعر البيع المسجل:':'· Recorded selling price:',
      'الأسعار من بطاقة المنتج تلقائياً، ويمكن تعديلها لهذا السند فقط. اترك الحقل فارغاً إذا لم ترغب بتسجيل السعر.':'Prices are loaded automatically from the product card and can be changed for this voucher only. Leave the field blank if you do not want to record a price.',
      'لا توجد سندات تحويل بعد.':'No transfer vouchers yet.','🖨️ طباعة السند':'🖨️ Print voucher',
      'المخزن المصدر':'Source store','المخزن الوجهة':'Destination store','سعر الشراء للوحدة':'Purchase price per unit',
      'إجمالي الشراء':'Total purchase value','سعر البيع للوحدة':'Selling price per unit',
      'إجمالي البيع':'Total selling value','المسؤول':'Responsible user','ملاحظة':'Note',
      'توقيع المسلم: __________':'Sender signature: __________','توقيع المستلم: __________':'Receiver signature: __________',
      'لا توجد منتجات.':'No products.','✏️ تعديل':'✏️ Edit','عدد الفواتير':'Invoice count',
      'الصلاحية':'Permission','هامش الربح':'Profit margin','💰 إجمالي الأرباح المحسوبة':'💰 Total calculated profit',
      '🛒 إجمالي المبيعات':'🛒 Total sales','📦 تكلفة الأصناف المباعة':'📦 Cost of goods sold',
      '🚚 مصاريف الشاحنات والتوزيع':'🚚 Truck and distribution expenses','🧾 عدد الفواتير':'🧾 Invoice count',
      '🔢 الكمية المباعة':'🔢 Quantity sold','إجمالي الأرباح':'Total profit','حسب الصنف':'By item',
      'حسب العميل':'By customer','حسب المنتج':'By product','حسب المستخدم':'By user',
      '💰 إجمالي الأرباح':'💰 Total profit','إجمالي التكلفة':'Total cost',
      'ربح البنود مكتملة التكلفة فقط':'Profit from items with complete cost data only',
      'بنود غير مكتملة التكلفة':'Items with incomplete cost data',
      '📊 تقارير الأرباح حسب الصنف / التصنيف':'📊 Profit reports by item / category',
      '👥 تقارير الأرباح حسب العميل':'👥 Profit reports by customer',
      '🏷️ تقارير الأرباح حسب المنتج':'🏷️ Profit reports by product',
      '👤 تقارير المبيعات والأرباح حسب المستخدم':'👤 Sales and profit reports by user',
      '↻ تحديث التقرير':'↻ Refresh report',
      'تنبيه: هذا تقدير حسابي أولي ولا يثبت النصاب أو مرور الحول أو حكم الديون.':'Notice: this is a preliminary calculation and does not establish the nisab, passage of a lunar year, or the ruling on debts.',
      'صافي الحركة:':'Net movement:','لا توجد فواتير آجل مسجلة.':'No credit invoices recorded.',
      'لا توجد خصومات مسجلة ضمن الفترة المحددة.':'No discounts recorded in the selected period.',
      'المخزون كافٍ لجميع المنتجات.':'Stock is sufficient for all products.',
      'رقم':'Number','المبلغ':'Amount','لا توجد مبيعات مسجلة بعد.':'No sales recorded yet.',
      'عدد الأصناف':'Item count','مجموع الكميات':'Total quantity','قيمة المخزون بالتكلفة':'Inventory value at cost',
      'القيمة بسعر البيع':'Value at selling price','أصناف منخفضة/نافدة':'Low / out-of-stock items',
      'أرصدة سالبة':'Negative balances','الكود':'Code','الباركود':'Barcode',
      'الرصيد الفعلي':'Actual balance','حد التنبيه':'Alert threshold','سعر البيع':'Selling price',
      'قيمة التكلفة':'Cost value','قيمة البيع':'Sales value','لا توجد منتجات مسجلة.':'No products registered.',
      'عدد فواتير الشراء:':'Purchase invoice count:','لا توجد مشتريات ضمن الفترة المحددة.':'No purchases in the selected period.',
      'لا توجد فواتير ضمن الفترة المحددة.':'No invoices in the selected period.',
      'هذا التقرير غير مربوط حالياً بمصدر بيانات موثوق؛ لم يتم إنشاء نتائج تقديرية أو تسجيل أي عملية.':'This report is not currently connected to a trusted data source; no estimated results or transactions were created.',
      'الفترة:':'Period:','المصدر:':'Source:','المطابقة:':'Reconciliation:',
      'المستبعدة لغياب/فساد التاريخ:':'Excluded due to missing / invalid date:',
      'نقص مخزون:':'Stock shortage:','دين متأخر:':'Overdue debt:',
      '✏️ تعديل البيانات والمهام':'✏️ Edit details and tasks','تفعيل المستخدم':'Enable user','🗑️ حذف':'🗑️ Delete',
      'مساعد موحّد لفهم بيانات المؤسسة وتحليلها، مع بقاء القرار والتنفيذ تحت سيطرتك.':'A unified assistant for understanding and analyzing business data, while decisions and execution remain under your control.',
      'نظرة عامة':'Overview','المساعد الذكي':'Smart assistant','الملفات والمستندات':'Files and documents',
      'التحليلات والتنبيهات':'Analytics and alerts','ماذا تريد أن تنجز اليوم؟':'What would you like to accomplish today?',
      'تحليل محلي آمن':'Safe local analysis','تحليل مبيعات اليوم':'Analyze today’s sales',
      'الأداء والإيرادات والفترات':'Performance, revenue and periods','تلخيص الديون':'Summarize debts',
      'الذمم والأولويات':'Receivables and priorities','تنبيهات المخزون':'Inventory alerts',
      'النواقص والمواد الراكدة':'Shortages and slow-moving items','تدقيق البيانات':'Data audit',
      'التناقضات وجودة السجلات':'Inconsistencies and record quality',
      'الفحص الذكي للمؤسسة':'Smart business health check',
      'افحص المؤشرات المحلية واكتشف نقاط الانتباه دون إرسال بيانات إلى أي خدمة خارجية.':'Check local indicators and identify issues without sending data to any external service.',
      'تشغيل الفحص الشامل':'Run full audit','الخصوصية والتحكم':'Privacy and control',
      'السؤال وحده يُرسل افتراضياً. مشاركة ملخص النشاط تتطلب موافقة صريحة قبل الإرسال.':'Only the question is sent by default. Sharing a business summary requires explicit consent.',
      'عرض حالة حماية البيانات':'View data protection status','Anas AI — المساعد التجاري':'Anas AI — Business assistant',
      'إعداد الاتصال':'Connection settings','المحرك المحلي يعمل دون تسجيل دخول. سجّل الدخول لتفعيل التحليل السحابي المتقدم.':'The local engine works without sign-in. Sign in to enable advanced cloud analysis.',
      'البريد الإلكتروني':'Email','تحميل المحادثات بعد تسجيل الدخول':'Load conversations after sign-in',
      'جديدة':'New','تسمية':'Label','ابدأ بسؤال عن المبيعات أو المخزون أو المشتريات أو الحسابات.':'Ask a question about sales, inventory, purchases or accounts.',
      'نمط الإجابة':'Response style','مختصرة':'Concise','مفصلة':'Detailed','نقاط واضحة':'Clear bullet points',
      'جدول عند ملاءمته':'Table when appropriate','صيغة النتيجة':'Output format','إجابة نصية':'Text response',
      'إنشاء ملف Excel قابل للتحميل':'Create a downloadable Excel file',
      'البحث المباشر في الإنترنت':'Live web search',
      'بحث بمصادر عامة وروابط يمكن فتحها، مع بيان المصادر المستخدمة.':'Search public sources and openable links, listing the sources used.',
      'أوافق على مشاركة ملخص بيانات النشاط':'I agree to share a business data summary',
      'أعداد ومجاميع تشغيلية فقط، دون أسماء العملاء أو المنتجات أو أرصدة الأفراد.':'Operational counts and totals only, without customer or product names or individual balances.',
      'إرسال السؤال إلى Anas AI':'Send question to Anas AI',
      'الإجابات تحليلية. لا ينفّذ المساعد تعديلات مالية أو تشغيلية تلقائياً؛ راجع النتائج قبل اتخاذ القرار.':'Responses are analytical. The assistant does not automatically make financial or operational changes; review results before acting.',
      'تحويل الأمر إلى مسودة':'Convert request to draft',
      'استخرج تفاصيل الأمر التجاري إلى مسودة قابلة للمراجعة فقط. لن تُنشأ فاتورة ولن يتغير المخزون.':'Extract the business request into a reviewable draft only. No invoice will be created and inventory will not change.',
      'استخراج المسودة':'Extract draft','قراءة الملفات ومراجعتها':'Read and review files',
      'المعالجة محلياً أولاً':'Process locally first',
      'اختر ملفاً، افحص محتواه، راجع النتائج، ثم قرر بنفسك إن كنت تريد استيراده. لا يتم تعديل سجلات ERP تلقائياً.':'Choose a file, inspect its contents, review the results, then decide whether to import it. ERP records are never changed automatically.',
      'قراءة ومعاينة وتدقيق الأعمدة':'Read, preview and validate columns',
      'استخراج النص ومراجعته':'Extract and review text','توليد قوالب':'Generate templates',
      'قوالب المنتجات والعملاء والموردين':'Product, customer and supplier templates',
      'استيراد آمن':'Safe import','معاينة ومطابقة قبل الاعتماد':'Preview and match before approval',
      '📷 مسح الفواتير وقراءة الصفحات المصوّرة':'📷 Scan invoices and read image pages',
      'حالة حماية البيانات على هذا الجهاز':'Data protection status on this device',
      'إعادة فحص الحالة':'Recheck status','تنزيل النص المستخرج':'Download extracted text',
      'OCR للصفحات المصوّرة':'OCR for scanned pages',
      'تحليل النص بالذكاء الاصطناعي':'Analyze text with AI',
      'يُستخرج النص محلياً. لا يُرسل إلى الخادم إلا عند طلب التحليل.':'Text is extracted locally. It is sent to the server only when analysis is requested.',
      'تنزيل ملف CSV للقسم الحالي':'Download CSV for current section',
      'لوحة التحليلات والتنبيهات':'Analytics and alerts dashboard','تحديث الكل':'Refresh all',
      'المؤشرات التنفيذية':'Executive indicators',
      'المنتجات والمخزون والديون وفواتير آخر 30 يوماً.':'Products, inventory, debts and invoices from the last 30 days.',
      'جارٍ حساب المؤشرات…':'Calculating indicators…','تحديث المؤشرات':'Refresh indicators',
      '🌅 الملخص الصباحي':'🌅 Morning summary','جارٍ تجهيز الملخص…':'Preparing summary…',
      '💡 التنبيهات الاستباقية':'💡 Proactive alerts','جارٍ فحص المؤشرات المحلية…':'Checking local indicators…',
      '📦 توقع النفاد وأعمار الديون — تحليل محلي':'📦 Stock-out forecast and debt aging — local analysis'
      ,'النظام التجاري الذكي Anas ERP (يعمل دون إنترنت على هذا الجهاز)':'Anas ERP smart business system (works offline on this device)',
      'أنشئ جلسة جرد، أدخل الكميات الفعلية، راجع الفروقات ثم اعتمدها. لا يتغير المخزون إلا بعد الاعتماد.':'Create a stocktake session, enter actual quantities, review variances, then approve. Inventory changes only after approval.',
      'الاعتماد ينشئ حركات تسوية موثقة ويمنع اعتماد الجلسة مرتين. خذ نسخة احتياطية قبل الاستخدام على بيانات فعلية.':'Approval creates audited adjustment movements and prevents duplicate approval. Back up your data before using this with live records.',
      'مطابقة سندات التحويل مع حركتي الخروج والدخول، وكشف التكرار والحركات اليتيمة دون تعديل الأرصدة.':'Reconcile transfer vouchers with outbound and inbound movements, and detect duplicates or orphan movements without changing balances.',
      'تُحفظ البيانات والإعدادات وفق آلية التخزين المفعّلة في التطبيق. احتفظ بنسخة احتياطية منتظمة من بياناتك.':'Data and settings are saved using the storage method enabled in the app. Keep regular backups.',
      'تسجيل Google والربط السحابي يحتاجان إلى فتح التطبيق عبر رابط HTTPS منشور، وليس من الملف المحلي في التنزيلات.':'Google sign-in and cloud connection require opening the app through a published HTTPS URL, not a local file in Downloads.',
      'أعلاه للرفع والاسترجاع. لا تُدخل رابط AI Worker أو رابط Google Sheets أو Supabase في إعدادات Firebase.':'Use the above for upload and restore. Do not enter an AI Worker, Google Sheets or Supabase URL in Firebase settings.',
      'Webhook العام متوقف. النسخ السحابي المعتمد يستخدم Firebase Authentication وFirebase Snapshot Worker.':'The public Webhook is disabled. Approved cloud backups use Firebase Authentication and the Firebase Snapshot Worker.',
      'أضف المنتجات والكميات التي تحملها الشاحنة. لن يُخصم المخزون إلا عند تغيير حالة الرحلة إلى «تم التسليم».':'Add the products and quantities carried by the truck. Inventory is deducted only when the trip status changes to “Delivered”.',
      'تنبيه: أصناف التسليم المضافة هنا تُخصم من المخزون عند اعتماد حالة «تم التسليم». تكلفة النقل لا تخصم من الصندوق تلقائياً.':'Notice: delivery items added here are deducted from inventory when “Delivered” is approved. Transport costs are not automatically deducted from the cashbox.',
      'رقم الهاتف:':'Phone number:','العنوان:':'Address:','عميل نقدي عابر (Passager)':'Walk-in cash customer (Passager)',
      'المورد:':'Supplier:','فتح شاشه بيع رقم':'Open sales screen number',
      'شاشه بيع رقم 1':'Sales screen 1','شاشه بيع رقم 2':'Sales screen 2',
      'شاشه بيع رقم 3':'Sales screen 3','شاشه بيع رقم 4':'Sales screen 4',
      'تعذر عرض العملاء. أعد فتح الشاشة، وإذا استمرت المشكلة احتفظ بنسخة احتياطية من بياناتك.':'Unable to display customers. Reopen the screen; if the issue persists, keep a backup of your data.',
      'إجمالي المبيعات':'Total sales','تُحتسب القيم من حقول الضريبة الصريحة في سطور الفواتير فقط؛ لا يتم استنتاج ضريبة من سعر أو نسبة غير مؤكدة.':'Values are calculated only from explicit tax fields in invoice lines; tax is never inferred from an uncertain price or rate.',
      'أعمار الديون:':'Debt aging:','الأولوية':'Priority','الفحص':'Check','العدد':'Count','أمثلة':'Examples',
      'لم تُكتشف المشكلات المحددة في هذا الفحص المحلي. هذا لا يثبت خلو كل بيانات التطبيق من الأخطاء.':'No issues covered by this local check were detected. This does not prove that all application data is error-free.',
      'نتائج فحص البيانات':'Data audit results','⬇ تصدير تقرير الفحص CSV':'⬇ Export audit report CSV',
      '⬇ تصدير تقرير الفحص Excel (.xlsx)':'⬇ Export audit report Excel (.xlsx)',
      'تلقائي':'Automatic','تجاهل الورقة':'Ignore sheet',
      '📑 مراجعة جميع أوراق Excel قبل الاعتماد':'📑 Review all Excel sheets before approval',
      'ورقة العمل':'Worksheet','القسم المستهدف':'Target section','تنبيه محاسبي:':'Accounting notice:',
      '✓ تطبيق الكل — معاملة ذرية واحدة':'✓ Apply all — one atomic transaction',
      'إلغاء دون تغيير':'Cancel without changes','📑 فحص ملف Excel متعدد الأوراق':'📑 Inspect multi-sheet Excel file',
      'متابعة إلى مراجعة الورقة المختارة':'Continue to review selected sheet',
      '📊 معاينة الملف قبل الاستيراد':'📊 Preview file before import',
      'تسجيل الدخول بالبريد':'Sign in with email','المتابعة باستخدام Google':'Continue with Google',
      'مراجعة البيانات المستخرجة':'Review extracted data'
    }),
    fr: Object.freeze({
      'الرئيسية':'Accueil','المبيعات':'Ventes','المشتريات':'Achats','المخزون':'Stock',
      'الزبائن':'Clients','العملاء':'Clients','الموردون':'Fournisseurs','الموردين':'Fournisseurs',
      'نقطة البيع':'Point de vente','المزيد':'Plus','الإعدادات':'Paramètres','الإعدادات العامة والجبائية':'Paramètres généraux et fiscaux',
      'التقارير':'Rapports','الصندوق':'Caisse','الشاحنات':'Camions','المخازن':'Entrepôts',
      'المستخدمون':'Utilisateurs','المستخدمين':'Utilisateurs','الصلاحيات':'Autorisations','مركز الذكاء الاصطناعي':'Centre IA',
      'الذكاء الاصطناعي':'Intelligence artificielle','إدارة المبيعات':'Gestion des ventes',
      'إدارة المشتريات':'Gestion des achats','إدارة المخزون':'Gestion du stock',
      'إدارة العملاء':'Gestion des clients','إدارة الموردين':'Gestion des fournisseurs',
      'حفظ':'Enregistrer','إلغاء':'Annuler','تعديل':'Modifier','حذف':'Supprimer','إضافة':'Ajouter','إضافة جديد':'Ajouter',
      'بحث':'Rechercher','بحث...':'Rechercher...','تحديث':'Actualiser','إغلاق':'Fermer','رجوع':'Retour',
      'تأكيد':'Confirmer','متابعة':'Continuer','طباعة':'Imprimer','تصدير':'Exporter','استيراد':'Importer',
      'تحميل':'Télécharger','رفع':'Importer un fichier','موافق':'OK','نعم':'Oui','لا':'Non',
      'التاريخ':'Date','من التاريخ':'Date de début','إلى التاريخ':'Date de fin','الاسم':'Nom',
      'رقم الهاتف':'Téléphone','العنوان':'Adresse','ملاحظات':'Notes','الحالة':'Statut',
      'الإجمالي':'Total','المجموع':'Total','المدفوع':'Payé','المتبقي':'Restant',
      'السعر':'Prix','الكمية':'Quantité','المنتج':'Produit','المنتجات':'Produits',
      'اسم المنتج':'Nom du produit','الزبون':'Client','العميل':'Client','المورد':'Fournisseur',
      'رقم الفاتورة':'N° de facture','الفاتورة':'Facture','الفواتير':'Factures',
      'فاتورة بيع':'Facture de vente','فاتورة شراء':'Facture d’achat','الربح':'Bénéfice',
      'الأرباح':'Bénéfices','التكلفة':'Coût','الرصيد':'Solde','الدين':'Dette','الديون':'Dettes',
      'رصيد المخزون':'Solde du stock','المخزون الحالي':'Stock actuel','الوحدة':'Unité',
      'التصنيف':'Catégorie','المستودع':'Entrepôt','المخزن':'Magasin','المستخدم':'Utilisateur',
      'اسم المستخدم':'Nom d’utilisateur','كلمة المرور':'Mot de passe','تسجيل الدخول':'Connexion',
      'تسجيل الخروج':'Déconnexion','مظهر التطبيق':'Apparence de l’application',
      'اختر تلقائي حسب الجهاز أو الوضع النهاري أو الليلي.':'Choisissez le thème système, clair ou sombre.',
      'نمط المظهر':'Mode d’apparence','تلقائي حسب الجهاز':'Selon le système','نهاري':'Clair','ليلي':'Sombre',
      'الوضع الليلي':'Mode sombre','الوضع النهاري':'Mode clair','تغيير مظهر التطبيق':'Changer l’apparence',
      'اسم التطبيق:':'Nom de l’application :','اسم المؤسسة / المتجر:':'Nom de l’entreprise / magasin :',
      'رقم السجل التجاري (RC / CR):':'Numéro du registre du commerce (RC / CR) :',
      'المعرف الجبائي (NIF):':'Identifiant fiscal (NIF) :',
      'رقم التعريف الإحصائي (NIS / NIC):':'Numéro d’identification statistique (NIS / NIC) :',
      'رقم الهاتف الأساسي:':'Téléphone principal :','هاتف إضافي:':'Téléphone secondaire :',
      'العنوان والمنطقة التفصيلي:':'Adresse complète :','مقاس الطابعة الحرارية:':'Largeur de l’imprimante thermique :',
      'حفظ البيانات':'Enregistrer les données','تم الحفظ بنجاح':'Enregistré avec succès',
      'لا توجد بيانات':'Aucune donnée disponible','لا توجد نتائج':'Aucun résultat',
      'يرجى الانتظار':'Veuillez patienter','جارٍ التحميل...':'Chargement...',
      'حدث خطأ':'Une erreur est survenue','تعذر إتمام العملية':'Impossible de terminer l’opération',
      'اللغة':'Langue','لغة التطبيق':'Langue de l’application','اختر لغة الواجهة':'Choisissez la langue de l’interface',
      'العربية':'Arabe','الإنجليزية':'Anglais','الفرنسية':'Français'
      ,'الاستعلامات':'Requêtes','المصاريف':'Dépenses','المزامنة والسحابة':'Synchronisation cloud','⭐ المميزة':'⭐ En vedette',
      '🟢 متوفر':'🟢 Disponible','🟠 منخفض':'🟠 Stock faible','🔴 نافد':'🔴 Épuisé',
      'عرض المنتجات':'Afficher les produits','إجمالي الفاتورة':'Total de la facture','نقداً':'Espèces','شيك':'Chèque',
      'البيان':'Description','طريقة الدفع':'Mode de paiement','إغلاق ✕':'Fermer ✕','↩ رجوع':'↩ Retour',
      'التنقل':'Navigation','✕ إغلاق':'✕ Fermer','الأقسام الرئيسية':'Sections principales',
      'المبيعات (POS)':'Ventes (POS)','المخزن (Mstore)':'Magasin (Mstore)','تنبيهات المخزون والديون':'Alertes de stock et de dettes',
      'مفعل':'Activé','المزيد من الأدوات':'Plus d’outils','الشاحنات والنقل':'Camions et transport',
      'تحويلات المخزون':'Transferts de stock','أرصدة المستودعات':'Soldes des entrepôts',
      'المستخدمون والصلاحيات':'Utilisateurs et autorisations','مركز الملفات الذكي':'Centre de fichiers intelligent',
      'إعادة طباعة الفاتورة':'Réimprimer la facture','اعاده طباعه الفاتوره':'Réimprimer la facture',
      'تثبيت سعر البيع 1 (جملة)':'Définir le prix de vente 1 (gros)',
      'تثبيت سعر البيع 2 (نصف جملة)':'Définir le prix de vente 2 (demi-gros)',
      'تثبيت سعر البيع 3 (تجزئة)':'Définir le prix de vente 3 (détail)',
      'الاستعلام عن الباقي عند العميل':'Consulter le solde client',
      'إضافة منتج جديد':'Ajouter un produit','اضافه منتج جديد':'Ajouter un produit',
      'عرض الفواتير السابقة':'Afficher les factures précédentes','مسح المنتجات من القائمه':'Vider la liste des produits',
      'حاسب':'Calculatrice','☷ قائمة':'☷ Liste','▦ شبكة':'▦ Grille','سلة البيع':'Panier de vente',
      'بند حر':'Ligne libre','إتمام البيع':'Finaliser la vente','🗑️ مسح الكل':'🗑️ Tout effacer',
      '📷 ماسح فاتورة الشراء AI':'📷 Scanner IA de facture d’achat','💾 حفظ':'💾 Enregistrer',
      'تاريخ الفاتورة':'Date de facture','معاينة الفاتورة الحالية':'Aperçu de la facture actuelle',
      'المتبقي بعد الدفع':'Reste après paiement','سجل فواتير المشتريات':'Historique des factures d’achat',
      'فاتورة مشتريات':'Facture d’achat','اضافة عميل جديد (مع NIF / RC / GPS)':'Ajouter un client (NIF / RC / GPS)',
      'الأرصدة الافتتاحية والمبالغ النقدية للعملاء':'Soldes d’ouverture et espèces des clients',
      'ذمم العملاء - المبالغ المتبقية عند العملاء من الفواتير الآجل':'Créances clients des factures à crédit',
      'ذمم العملاء - تقرير':'Rapport des créances clients','العملاء المتبقي لهم أرصدة - تقرير':'Rapport des clients avec soldes dus',
      'فحص ارصدة العملاء':'Contrôler les soldes clients','عرض وإدارة العملاء':'Afficher et gérer les clients',
      '👥 دليل العملاء الاحترافي':'👥 Répertoire clients',
      'ابحث بالاسم أو الهاتف أو العنوان، ثم عدّل بيانات العميل عند الحاجة.':'Recherchez par nom, téléphone ou adresse, puis modifiez les informations si nécessaire.',
      'كل العملاء':'Tous les clients','عليهم ديون':'Avec dettes','بدون ديون':'Sans dettes',
      'اضافة مورد جديد (مع NIF / RC / Art)':'Ajouter un fournisseur (NIF / RC / Art)',
      'الأرصدة الافتتاحية والمبالغ النقدية للموردين':'Soldes d’ouverture et espèces des fournisseurs',
      'المبالغ المتبقية للموردين من الفواتير الآجل':'Soldes fournisseurs des factures à crédit',
      'المبالغ المتبقية للموردين - تقرير':'Rapport des soldes fournisseurs dus',
      'الموردين المتبقي عندهم أرصدة - تقرير':'Rapport des fournisseurs avec soldes dus',
      'فحص ارصدة الموردين':'Contrôler les soldes fournisseurs','عرض الموردين':'Afficher les fournisseurs',
      'اضافه للصندوق':'Ajouter à la caisse','خصم من الصندوق':'Retirer de la caisse',
      'ادخل المبلغ (د.ج)':'Saisir le montant (DZD)','بطاقه':'Carte',
      'اضافة مبالغ المبيعات والعملاء للصندوق':'Ajouter les ventes et règlements clients à la caisse',
      'خصم مبالغ المشتريات والموردين من الصندوق':'Déduire les achats et paiements fournisseurs de la caisse',
      'خصم مبالغ المصروفات من الصندوق':'Déduire les dépenses de la caisse',
      'أضافة المبلغ للصندوق':'Ajouter le montant à la caisse','الرصيد:':'Solde :',
      'عهدة / على الحساب (دون خصم من الصندوق)':'Avance / à crédit (sans déduction de la caisse)',
      'اضافة تصنيف جديد':'Ajouter une catégorie','تعديل اسعار المنتجات':'Modifier les prix des produits',
      'استيراد بيانات المنتجات من ملف اكسل':'Importer les produits depuis Excel',
      '📋 الجرد الفعلي وتسوية الفروقات':'📋 Inventaire physique et ajustement des écarts',
      'اسم الجرد':'Nom de l’inventaire','النطاق':'Périmètre','كل المنتجات':'Tous les produits',
      'الناقص أو النافد':'Stock faible ou épuisé','حسب التصنيف':'Par catégorie',
      'التصنيف (اختياري)':'Catégorie (facultatif)','بحث منتج':'Rechercher un produit',
      '➕ إنشاء جلسة جرد':'➕ Créer une session d’inventaire','↻ تحديث الجدول':'↻ Actualiser le tableau',
      '⬇ تصدير محضر Excel / CSV':'⬇ Exporter le rapport Excel / CSV',
      'لا توجد جلسة جرد مفتوحة.':'Aucune session d’inventaire ouverte.',
      '💾 حفظ المسودة':'💾 Enregistrer le brouillon','🔒 اعتماد التسوية':'🔒 Valider l’ajustement',
      'قائمة السلع والكميات المتوفرة بالمخزن:':'Produits et quantités disponibles en magasin :',
      'كل الفئات':'Toutes les catégories','كل الحالات':'Tous les statuts','⭐ مميز':'⭐ En vedette',
      'متوفر':'Disponible','منخفض':'Stock faible','نافد':'Épuisé',
      '🔁 التحويل بين المخازن':'🔁 Transfert entre magasins','🏬 أرصدة المخازن':'🏬 Soldes des magasins',
      '🧾 إنشاء سند تحويل جديد':'🧾 Créer un bon de transfert','من المخزن (المصدر)':'Du magasin (source)',
      'إلى المخزن (الوجهة)':'Vers le magasin (destination)',
      'سعر الشراء / الوحدة (د.ج) — اختياري':'Prix d’achat / unité (DZD) — facultatif',
      'سعر البيع / الوحدة (د.ج) — اختياري':'Prix de vente / unité (DZD) — facultatif',
      'إجمالي القيم سيظهر بعد تحديد الكمية.':'Les totaux apparaîtront après la saisie de la quantité.',
      'اختر المخزن والمنتج لعرض الرصيد':'Choisissez un magasin et un produit pour afficher le solde',
      'الكمية المراد تحويلها':'Quantité à transférer','ملاحظة (اختياري)':'Note (facultatif)',
      '✔️ اعتماد سند التحويل وتحديث الأرصدة':'✔️ Valider le transfert et mettre à jour les soldes',
      '📚 سجل سندات التحويل':'📚 Historique des bons de transfert','اختر المخزن':'Choisir un magasin',
      '🧾 تدقيق سجل التحويلات':'🧾 Auditer le registre des transferts','بدء التدقيق الآن':'Démarrer l’audit',
      'للفترة من':'Du','إلى':'Au','المتجر':'Magasin','عرض حركة المتجر':'Afficher l’activité du magasin',
      'عرض حركة المتجر - رسم بياني':'Graphique d’activité du magasin','تقرير بالمبيعات':'Rapport des ventes',
      'تقارير الأرباح':'Rapports des bénéfices','عرض فواتير المبيعات':'Afficher les factures de vente',
      'سجل فواتير المبيعات':'Historique des factures de vente','تقرير بالخصومات':'Rapport des remises',
      'تقرير بالفواتير الآجل':'Rapport des factures à crédit','تقرير بالفواتير المرتجع-مبيعات':'Rapport des retours de vente',
      'تقرير بفواتير المبيعات التي تم إلغاؤها':'Rapport des factures de vente annulées',
      'تقرير بعروض الأسعار':'Rapport des devis','إجمالي الضرائب حسب الصنف':'Total des taxes par produit',
      'إجمالي الضرائب حسب العميل':'Total des taxes par client','ذمم العملاء':'Créances clients',
      'كشف حساب عميل':'Relevé client','كشف تفصيلي':'Relevé détaillé',
      'إخفاء عمود الرصيد':'Masquer la colonne du solde','إخفاء رصيد ما قبل الفترة':'Masquer le solde initial',
      'إظهار الفواتير النقد':'Afficher les factures au comptant','تقرير مصادقة حساب العميل':'Rapport de confirmation du compte client',
      'تقرير بحركة الرصيد الافتتاحي والقيد للعميل':'Rapport du solde initial et des écritures client',
      'تقرير بالفواتير للعميل':'Rapport des factures client','تقرير بالفواتير للعميل - إجمالي':'Synthèse des factures client',
      'تقرير بالفواتير المرتجع لعميل':'Rapport des retours client','تقرير بسندات القبض لعميل':'Rapport des reçus client',
      'تقرير بسندات الصرف لعميل':'Rapport des paiements client','تقرير بحركة التسديد لعميل':'Mouvements de règlement client',
      'تقرير إجمالي حسب الصنف لعميل':'Totaux client par produit',
      'تقرير بحركة سداد العملاء':'Mouvements de paiement des clients',
      'تقرير بحركة سداد العملاء حسب طريقة الدفع':'Paiements clients par mode',
      'تقرير بالمشتريات':'Rapport des achats','تقرير بحركة الرصيد الافتتاحي والقيد للمورد':'Rapport du solde initial et des écritures fournisseur',
      'تقرير بفواتير المورد':'Rapport des factures fournisseur','تقرير بفواتير المورد - إجمالي':'Synthèse des factures fournisseur',
      'تقرير بسندات الصرف لمورد':'Rapport des paiements fournisseur','تقرير بسندات القبض لمورد':'Rapport des reçus fournisseur',
      'تقرير بحركة التسديد لمورد':'Mouvements de règlement fournisseur',
      'تقرير إجمالي حسب الصنف لمورد':'Totaux fournisseur par produit',
      'تقرير بحركة سداد الموردين':'Mouvements de paiement des fournisseurs',
      'تقرير بحركة سداد الموردين حسب طريقة الدفع':'Paiements fournisseurs par mode',
      'تقرير بحركة الصندوق':'Rapport des mouvements de caisse','إظهار حركات الإضافة':'Afficher les entrées de caisse',
      'إظهار حركات الخصم':'Afficher les sorties de caisse','إظهار حركات شاشة الصندوق':'Afficher les mouvements de la caisse',
      'تقرير رأس المال':'Rapport du capital','حساب الزكاة':'Calcul de la zakat',
      'تقرير بالإقرار الضريبي':'Rapport de déclaration fiscale',
      'تقرير بالإقرار الضريبي مع المرتجع':'Déclaration fiscale avec retours',
      'المصروفات':'Dépenses','تقرير بالمصروفات':'Rapport des dépenses',
      'تقرير بالمصروفات حسب الحساب':'Dépenses par compte','تقرير بالمصروفات لحساب':'Dépenses du compte',
      'جرد مخزني':'Inventaire','إظهار الكميات المتوفرة':'Afficher les quantités disponibles',
      'جرد مخزني حسب التصنيف':'Inventaire par catégorie','جرد مخزني لصنف':'Inventaire par produit',
      'تقرير بالمنتجات حسب تاريخ الانتهاء':'Rapport des produits par date d’expiration',
      'تقرير بحركة منتج':'Rapport des mouvements du produit','تقرير بالمنتجات التالفة':'Rapport des produits endommagés',
      '📊 الإحصائيات الشاملة':'📊 Statistiques complètes','الإحصائيات الشاملة':'Statistiques complètes',
      'الموقع الجغرافي / إحداثيات GPS:':'Emplacement / coordonnées GPS :',
      '📍 التقاط الموقع الجغرافي الحالي تلقائياً':'📍 Capturer automatiquement la position actuelle',
      '58 ملم (طابعة بلوتوث محمولة)':'58 mm (imprimante Bluetooth portable)',
      '80 ملم (طابعة فواتير مكتبية)':'80 mm (imprimante de reçus de bureau)','تذييل الفاتورة:':'Pied de facture :',
      '☁️ ربط خادم الذكاء الاصطناعي':'☁️ Connecter le serveur IA',
      'الصق هنا رابط Cloudflare Worker الذي ينتهي بـ workers.dev. لا تضع مفتاح Gemini هنا.':'Collez ici l’URL du Cloudflare Worker se terminant par workers.dev. Ne placez pas de clé Gemini ici.',
      'رابط خادم الذكاء الاصطناعي':'URL du serveur IA','💾 حفظ رابط الخادم':'💾 Enregistrer l’URL du serveur',
      '🔌 اختبار الاتصال':'🔌 Tester la connexion','ℹ️ حول التطبيق':'ℹ️ À propos',
      'اسم التطبيق':'Nom de l’application','الإصدار':'Version','نسخة تطويرية':'Version de développement',
      '🔄 تحديث الواجهة مع حفظ البيانات':'🔄 Actualiser l’interface sans effacer les données',
      'يحدّث ملفات التطبيق دون مسح بياناتك المحلية.':'Met à jour les fichiers de l’application sans effacer les données locales.',
      '💾 حفظ الإعدادات':'💾 Enregistrer les paramètres','المستخدم النشط حالياً:':'Utilisateur actuellement connecté :',
      '➕ إضافة مستخدم جديد':'➕ Ajouter un utilisateur','السحابة والمزامنة والنسخ الاحتياطي':'Cloud, synchronisation et sauvegarde',
      'حالة حفظ البيانات:':'État de l’enregistrement des données :','محفوظة محلياً ✅':'Enregistrées localement ✅',
      '💾 تحميل وحفظ نسخة احتياطية كاملة (JSON)':'💾 Télécharger une sauvegarde complète (JSON)',
      'استرجاع البيانات من نسخة سابقة:':'Restaurer les données depuis une sauvegarde précédente :',
      '📂 اختيار ملف النسخة واسترجاعها':'📂 Choisir et restaurer un fichier de sauvegarde',
      '☁️ ربط Firebase — Anas ERP':'☁️ Connecter Firebase — Anas ERP',
      'رابط Cloudflare Worker بعد النشر':'URL du Cloudflare Worker après déploiement',
      'البريد الإلكتروني لحساب Firebase Authentication':'E-mail du compte Firebase Authentication',
      '🧪 اختبار اتصال الخادم':'🧪 Tester la connexion au serveur','🔎 فحص شامل للربط':'🔎 Vérifier complètement la connexion',
      '🔐 تسجيل الدخول بالبريد':'🔐 Connexion par e-mail',
      '🔵 المتابعة باستخدام Google':'🔵 Continuer avec Google','سبب المشكلة والحل:':'Cause du problème et solution :',
      '☁️ رفع نسخة البيانات':'☁️ Envoyer une sauvegarde','⬇️ استرجاع من السحابة':'⬇️ Restaurer depuis le cloud',
      '🔄 مزامنة العمليات':'🔄 Synchroniser les opérations',
      'المزامنة التشغيلية غير مفعّلة بعد. النسخ الاحتياطي والاسترجاع اليدوي يعملان بشكل مستقل.':'La synchronisation opérationnelle n’est pas encore activée. La sauvegarde et la restauration manuelles fonctionnent séparément.',
      'تم إيقاف واجهة Webhook القديمة لحماية بيانات ANAS ERP.':'L’ancienne interface Webhook est désactivée pour protéger les données ANAS ERP.',
      'مركز الذكاء الاصطناعي | ANAS AI':'Centre IA | ANAS AI','مساعد أعمالك الذكي':'Votre assistant professionnel intelligent',
      'حلّل بياناتك، افهم ملفاتك، واكتشف مؤشرات العمل — مع بقاء قرار الاستيراد والمحاسبة بيدك.':'Analysez vos données, comprenez vos fichiers et découvrez les indicateurs — tout en gardant le contrôle des imports et de la comptabilité.',
      'تحليل Excel/CSV':'Analyser Excel/CSV','استخراج PDF':'Extraire PDF','مراجعة قبل التغيير':'Vérifier avant modification',
      '⚡ ابدأ بسؤال جاهز':'⚡ Commencer par une question suggérée','📦 مراجعة المخزون':'📦 Vérifier le stock',
      '👥 ديون العملاء':'👥 Dettes clients','📈 مؤشرات النشاط':'📈 Indicateurs d’activité','🧾 تدقيق ملف':'🧾 Auditer un fichier',
      '⚙️ إعداد / اختبار اتصال الذكاء الاصطناعي':'⚙️ Configurer / tester la connexion IA',
      'الكل (شامل)':'Tout (complet)','الفواتير':'Factures','ذمم العملاء (الكريدي)':'Créances clients (crédit)',
      'مستحقات الموردين':'Dettes fournisseurs','الاستعلامات وسجل فواتير المبيعات':'Requêtes et historique des ventes',
      '📊 فتح التقارير والإحصائيات':'📊 Ouvrir les rapports et statistiques',
      '🧾 فاتورة زبون قانونية — بضغطة واحدة':'🧾 Facture client légale — en un clic',
      'يطبع آخر فاتورة محفوظة بتنسيق A4 مع بيانات المؤسسة والزبون والأصناف والمبالغ.':'Imprime la dernière facture enregistrée au format A4 avec les informations de l’entreprise, du client, des articles et des montants.',
      '📄 إصدار / طباعة الفاتورة القانونية':'📄 Générer / imprimer la facture légale',
      'آخر 7 أيام':'7 derniers jours','آخر 30 يوماً':'30 derniers jours','كل الفواتير':'Toutes les factures',
      'الأحدث':'Plus récentes','الأقدم':'Plus anciennes','الأعلى مبلغاً':'Montant le plus élevé',
      '➕ تسجيل رحلة جديدة':'➕ Enregistrer un trajet','رقم الشاحنة / لوحة الترقيم *':'Numéro du camion / immatriculation *',
      'اسم السائق *':'Nom du conducteur *','نقطة الانطلاق *':'Point de départ *','الوجهة *':'Destination *',
      'نوع الحمولة / البضاعة':'Type de chargement / marchandise','📦 أصناف التسليم المرتبطة بالمخزون (اختياري)':'📦 Articles livrés liés au stock (facultatif)',
      'الوزن بالكيلوغرام':'Poids en kilogrammes','تكلفة الرحلة (د.ج)':'Coût du trajet (DZD)',
      'مخططة':'Planifiée','ملغاة':'Annulée','تاريخ ووقت الانطلاق':'Date et heure de départ',
      'حفظ الرحلة':'Enregistrer le trajet','📋 سجل الرحلات':'📋 Historique des trajets',
      'معالجات متقدمة':'Opérations avancées','تخصيص دفعات العملاء والموردين':'Affecter les paiements clients et fournisseurs',
      'تعديل فاتورة مبيعات':'Modifier une facture de vente','تعديل فاتورة مشتريات':'Modifier une facture d’achat',
      'الغاء فاتورة مبيعات / مشتريات':'Annuler une facture de vente / achat',
      'الغاء مبلغ - صندوق / مصروفات':'Annuler un montant — caisse / dépenses',
      'الغاء سند - قبض / صرف':'Annuler un bon — reçu / paiement',
      'ارجاع فاتورة مبيعات':'Retourner une facture de vente','ارجاع فاتورة مشتريات':'Retourner une facture d’achat',
      'شاشة عرض الاسعار':'Écran d’affichage des prix','المشتريات والموردون':'Achats et fournisseurs',
      'فواتير الشراء وإدخال البضاعة':'Factures d’achat et réception des marchandises',
      'دليل الموردين ومستحقاتهم':'Répertoire fournisseurs et dettes','اللوجستيات والنقل':'Logistique et transport',
      'اعدادات النظام':'Paramètres système','الاعدادات':'Paramètres','الضرائب':'Taxes',
      'مركز الملفات الذكي | Excel · PDF':'Centre de fichiers intelligent | Excel · PDF',
      'النسخ الاحتياطي والمساعدة':'Sauvegarde et aide','النسخ الاحتياطي للبيانات':'Sauvegarde des données',
      'تقرير اليومية (Z-Report)':'Rapport journalier (Z-Report)','معاينة الفاتورة قبل الطباعة':'Aperçu avant impression',
      '🖨️ طباعة':'🖨️ Imprimer','هل تريد العوده للقائمه الرئيسية':'Retourner au menu principal ?',
      'التنبيهات!':'Alertes !','حسناً':'D’accord','عرض سعر':'Devis',
      'تصفيه جميع الشاشات':'Fermer tous les écrans','🧾 إتمام البيع':'🧾 Finaliser la vente',
      'إجمالي الفاتورة:':'Total de la facture :','🧾 منتجات الفاتورة — اضغط لعرضها وتعديلها':'🧾 Articles de la facture — appuyez pour afficher et modifier',
      '＋ إضافة منتجات':'＋ Ajouter des produits',
      'اضغط على السعر لتعديله، واكتب الكمية مباشرة أو استعمل − و＋. يتحدث الإجمالي تلقائياً.':'Appuyez sur le prix pour le modifier, saisissez la quantité ou utilisez − et ＋. Le total est actualisé automatiquement.',
      'الزبون':'Client','البيع النقدي لا يحتاج إلى تسجيل زبون. عند وجود دين، اختر زبوناً مسجلاً.':'Une vente au comptant ne nécessite pas de client. Pour une vente à crédit, choisissez un client enregistré.',
      'قناة التحصيل':'Canal d’encaissement','💵 نقدي — يدخل الصندوق':'💵 Espèces — ajoutées à la caisse',
      '🧾 شيك — تحصيل بنكي/آجل':'🧾 Chèque — encaissement bancaire / différé',
      '🏦 تحويل — تحصيل بنكي':'🏦 Virement — encaissement bancaire','💳 بطاقة — تحصيل إلكتروني':'💳 Carte — paiement électronique',
      '📌 أخرى — تحصيل غير نقدي':'📌 Autre — paiement sans espèces',
      'دفع كامل':'Paiement complet','دفع جزئي':'Paiement partiel','دين كامل':'Crédit total',
      'المبلغ المقبوض الآن (د.ج)':'Montant encaissé maintenant (DZD)',
      'أدخل ما استلمته فعلياً فقط. سيُحسب الدين تلقائياً.':'Saisissez uniquement le montant réellement reçu. La dette sera calculée automatiquement.',
      'الدين السابق':'Dette précédente','قيمة الفاتورة':'Montant de la facture','المقبوض الآن':'Encaissé maintenant',
      'الرصيد الجديد':'Nouveau solde','✅ تأكيد البيع وحفظ الفاتورة':'✅ Confirmer la vente et enregistrer la facture',
      'العودة إلى السلة دون تأكيد':'Retour au panier sans confirmer',
      '💰 تقرير الأرباح والفوائد':'💰 Rapport des bénéfices','📦 اختيار منتج للفاتورة':'📦 Choisir un produit pour la facture',
      '➕ بطاقة المنتج المتكاملة':'➕ Fiche produit complète','صورة المنتج (من الكاميرا أو الاستديو)':'Image du produit (caméra ou galerie)',
      'رقم المنتج (Barcode):':'Code produit (code-barres) :','اسم المنتج *:':'Nom du produit * :',
      'الوصف:':'Description :','سعر 1 (جملة):':'Prix 1 (gros) :','سعر 2 (نصف جملة):':'Prix 2 (demi-gros) :',
      'سعر 3 (تجزئة):':'Prix 3 (détail) :','سعر الشراء (التكلفة):':'Prix d’achat (coût) :',
      'الكمية بالمخزن:':'Quantité en stock :','حد الطلب (التنبيه عند النقص):':'Seuil de réapprovisionnement (alerte de stock faible) :',
      'تاريخ الانتهاء:':'Date d’expiration :','التصنيف:':'Catégorie :','المورد المعتمد / الأساسي:':'Fournisseur agréé / principal :',
      'الوحدة *:':'Unité * :','+ إضافة وحدة':'+ Ajouter une unité',
      'كغ (كيلوغرام)':'kg (kilogramme)','علبة':'Boîte','كرتون':'Carton','قطعة / حبة':'Pièce / unité',
      'كيس':'Sac','باقة':'Lot','عبوة الوحدة (عدد القطع في العلبة/الكرتون):':'Unités par emballage (pièces par boîte/carton) :',
      '💾 حفظ المنتج':'💾 Enregistrer le produit','➕ إضافة عميل جديد':'➕ Ajouter un client',
      'اسم العميل / المحل التجاري *:':'Nom du client / commerce * :',
      'التعريف الإحصائي (NIS / NIC):':'Identifiant statistique (NIS / NIC) :',
      'العنوان التفصيلي والمنطقة:':'Adresse détaillée et région :','الموقع الجغرافي (GPS):':'Emplacement GPS :',
      '📍 التقاط موقع المحل الحالي (GPS) فوراً':'📍 Capturer immédiatement l’emplacement du commerce (GPS)',
      'رصيد دين سابق عند إنشاء العميل (د.ج):':'Dette initiale du client (DZD) :',
      'حد الائتمان المسموح للعميل (د.ج، اتركه فارغاً دون حد):':'Limite de crédit du client (DZD ; laisser vide sans limite) :',
      'يُوقف البيع الآجل إذا تجاوز الدين المتوقع هذا السقف.':'La vente à crédit est bloquée si la dette prévue dépasse cette limite.',
      '💾 حفظ العميل':'💾 Enregistrer le client'
      ,'الكل':'Tout','المبلغ المدفوع الآن من الصندوق (د.ج) — المتبقي يُسجل ديناً على المورد':'Montant payé maintenant depuis la caisse (DZD) — le reste est enregistré comme dette fournisseur',
      'إذا لم تختر مورداً، يجب دفع كامل الفاتورة نقداً. لا يُسمح بتسجيل دين بلا مورد محدد.':'Sans fournisseur sélectionné, la facture doit être réglée intégralement en espèces. Une dette ne peut pas être enregistrée sans fournisseur.',
      'الحساب':'Compte','ادخل المبلغ':'Saisir le montant','بطاقة':'Carte','اضافة منتج جديد':'Ajouter un produit',
      'سند تحويل بين المخازن':'Bon de transfert entre magasins',
      'تُعرض أسعار المنتج المسجلة تلقائياً هنا، ويمكن تعديلها قبل اعتماد السند.':'Les prix enregistrés du produit s’affichent automatiquement ici et peuvent être modifiés avant validation du bon.',
      'أرصدة المخازن':'Soldes des magasins','🎨 مظهر التطبيق':'🎨 Apparence de l’application',
      'رقم المادة الضريبية (Art):':'Numéro d’article fiscal (Art) :','المستخدمين والصلاحيات':'Utilisateurs et autorisations',
      'احفظ نسخة من بياناتك لاسترجاعها بالكامل فوراً عند تغيير الهاتف أو فقدان جهاز العمل:':'Enregistrez une sauvegarde complète afin de restaurer vos données en cas de changement de téléphone ou de perte de l’appareil professionnel :',
      'استخدم قسم':'Utilisez la section','ربط Firebase — Anas ERP':'Connecter Firebase — Anas ERP',
      'ℹ️ حالة الاتصال: جارٍ التحقق من الإعدادات المحلية…':'ℹ️ État de connexion : vérification des paramètres locaux…',
      'اليوم':'Aujourd’hui','حركة الشاحنات والحمولات':'Activité des camions et des chargements',
      'اختر منتجاً من المخزون':'Choisissez un produit du stock','في الطريق':'En cours de livraison','تم التسليم':'Livré',
      'تصدير CSV':'Exporter CSV','لا يوجد تنبيهات حالياً':'Aucune alerte pour le moment',
      'رقم الهاتف *:':'Téléphone * :','➕ إضافة مورد جديد':'➕ Ajouter un fournisseur',
      'اسم المورد / الشركة *:':'Nom du fournisseur / société * :','السجل التجاري (RC):':'Registre du commerce (RC) :',
      'رقم المادة (Art):':'Numéro d’article (Art) :','العنوان والمدينة:':'Adresse et ville :',
      'مستحقات سابقة له (د.ج):':'Montant antérieur dû (DZD) :','💾 حفظ المورد':'💾 Enregistrer le fournisseur',
      '👤 إضافة مستخدم جديد':'👤 Ajouter un utilisateur','الاسم الكامل *:':'Nom complet * :',
      'الدور:':'Rôle :','بائع':'Vendeur','مدير':'Gestionnaire','مدير عام':'Directeur général',
      'صلاحيات مخصصة':'Autorisations personnalisées','المخزن أو الشاحنة المسندة:':'Magasin ou camion attribué :',
      'المخزن الثانوي الخاص بالمستخدم:':'Magasin secondaire de l’utilisateur :',
      'يُحفظ مع حساب المستخدم ويمكن تخصيص اسم مستقل له.':'Enregistré avec le compte utilisateur ; un nom distinct peut être défini.',
      'المهام المسموح بها:':'Tâches autorisées :','المبيعات والبيع السريع':'Ventes et vente rapide',
      'تعديل الفواتير والأسعار':'Modifier les factures et les prix','العملاء والديون':'Clients et dettes',
      'المنتجات والمخزون':'Produits et stock','المرتجعات':'Retours',
      'الصندوق والمصاريف':'Caisse et dépenses','الاستعلامات والإحصائيات':'Requêtes et statistiques',
      'إدارة المستخدمين':'Gestion des utilisateurs','النسخ الاحتياطي':'Sauvegarde',
      'تحديد المهام يحفظ إعدادات المستخدم. تطبيق المنع الفعلي على كل شاشة يحتاج ربط الصلاحيات بكل الأزرار والعمليات.':'La sélection des tâches enregistre les paramètres utilisateur. L’application effective des restrictions nécessite de relier les autorisations à tous les boutons et opérations.',
      '💾 حفظ المستخدم':'💾 Enregistrer l’utilisateur','جميع حسابات الزبائن خالصة بنجاح ✅':'Tous les comptes clients sont entièrement réglés ✅',
      'لا توجد منتجات مطابقة':'Aucun produit correspondant','＋ إضافة صنف جديد':'＋ Ajouter un article',
      'ابدأ عملية البيع':'Commencer une vente','ابحث عن المنتج أو امسح الباركود لإضافته إلى الفاتورة.':'Recherchez un produit ou scannez son code-barres pour l’ajouter à la facture.',
      'تفاصيل السلعة':'Détails de l’article','الدين السابق:':'Dette précédente :','قيمة الفاتورة:':'Montant de la facture :',
      'المقبوض الآن:':'Encaissé maintenant :','الرصيد الجديد:':'Nouveau solde :',
      'فاتورة بيع رسمية (FACTURE)':'Facture de vente officielle (FACTURE)',
      'رقم الفاتورة:':'N° de facture :','التاريخ:':'Date :','طريقة السداد:':'Mode de règlement :',
      'بيانات الزبون (Client)':'Informations client (Client)','السيد / المحل:':'M. / Commerce :',
      'الهاتف:':'Téléphone :','الرقم':'Numéro','تعيين البضاعة (Désignation)':'Désignation des marchandises',
      'السعر الفردي':'Prix unitaire','المجموع د.ج':'Total (DZD)','المبلغ الإجمالي بالحروف:':'Montant total en lettres :',
      'أوقفت هذه الفاتورة عند المبلغ الإجمالي الصافي:':'La présente facture est arrêtée à la somme nette de :',
      'لا غير.':'Seulement.','المجموع الإجمالي:':'Total général :','الصافي للدفع (TTC):':'Net à payer (TTC) :',
      'استلام وتوقيع الزبون':'Réception et signature du client','ختم وتوقيع المؤسسة':'Cachet et signature de l’entreprise',
      'تفاصيل المشتريات':'Détails des achats','الصنف':'Article','سعر الشراء':'Prix d’achat',
      'المدفوع الآن':'Payé maintenant','المتبقي للمورد':'Solde fournisseur restant',
      'توقيع وختم المؤسسة: ................................':'Cachet et signature de l’entreprise : ................................',
      'لا يوجد صنف مطابق للاسم أو الباركود':'Aucun article ne correspond au nom ou au code-barres',
      'لا يوجد عملاء مسجلون بعد. استخدم «إضافة عميل جديد» أولاً.':'Aucun client n’est encore enregistré. Utilisez d’abord « Ajouter un client ».',
      'لا توجد حسابات عملاء مطابقة. غيّر كلمات البحث أو امسحها.':'Aucun compte client correspondant. Modifiez ou effacez la recherche.',
      'عدد العملاء':'Nombre de clients','إجمالي الديون الظاهرة':'Total des dettes affichées',
      '📞 اتصال':'📞 Appeler','واتساب · كشف الرصيد':'WhatsApp · Relevé de solde',
      '✏️ تعديل البيانات':'✏️ Modifier les informations','عرض البيانات الإدارية':'Afficher les informations administratives',
      'مسح البحث':'Effacer la recherche','➕ إضافة أول عميل':'➕ Ajouter le premier client',
      'لا توجد فواتير مبيعات محفوظة حتى الآن':'Aucune facture de vente n’a encore été enregistrée',
      'بعد تسجيل فاتورة وحفظها، ستظهر هنا تلقائيًا.':'Après l’enregistrement d’une facture, elle apparaîtra ici automatiquement.',
      'لا توجد فواتير مطابقة':'Aucune facture correspondante','غيّر كلمات البحث أو امسحها لعرض جميع الفواتير.':'Modifiez ou effacez la recherche pour afficher toutes les factures.',
      'سعر الشراء المسجل:':'Prix d’achat enregistré :','· سعر البيع المسجل:':'· Prix de vente enregistré :',
      'الأسعار من بطاقة المنتج تلقائياً، ويمكن تعديلها لهذا السند فقط. اترك الحقل فارغاً إذا لم ترغب بتسجيل السعر.':'Les prix proviennent automatiquement de la fiche produit et peuvent être modifiés uniquement pour ce bon. Laissez le champ vide si vous ne souhaitez pas enregistrer de prix.',
      'لا توجد سندات تحويل بعد.':'Aucun bon de transfert pour le moment.','🖨️ طباعة السند':'🖨️ Imprimer le bon',
      'المخزن المصدر':'Magasin source','المخزن الوجهة':'Magasin de destination','سعر الشراء للوحدة':'Prix d’achat unitaire',
      'إجمالي الشراء':'Total des achats','سعر البيع للوحدة':'Prix de vente unitaire',
      'إجمالي البيع':'Total des ventes','المسؤول':'Responsable','ملاحظة':'Remarque',
      'توقيع المسلم: __________':'Signature de l’expéditeur : __________','توقيع المستلم: __________':'Signature du destinataire : __________',
      'لا توجد منتجات.':'Aucun produit.','✏️ تعديل':'✏️ Modifier','عدد الفواتير':'Nombre de factures',
      'الصلاحية':'Autorisation','هامش الربح':'Marge bénéficiaire','💰 إجمالي الأرباح المحسوبة':'💰 Bénéfice total calculé',
      '🛒 إجمالي المبيعات':'🛒 Ventes totales','📦 تكلفة الأصناف المباعة':'📦 Coût des articles vendus',
      '🚚 مصاريف الشاحنات والتوزيع':'🚚 Frais de transport et de distribution','🧾 عدد الفواتير':'🧾 Nombre de factures',
      '🔢 الكمية المباعة':'🔢 Quantité vendue','إجمالي الأرباح':'Bénéfice total','حسب الصنف':'Par article',
      'حسب العميل':'Par client','حسب المنتج':'Par produit','حسب المستخدم':'Par utilisateur',
      '💰 إجمالي الأرباح':'💰 Bénéfice total','إجمالي التكلفة':'Coût total',
      'ربح البنود مكتملة التكلفة فقط':'Bénéfice des articles dont le coût est complet uniquement',
      'بنود غير مكتملة التكلفة':'Articles avec coût incomplet',
      '📊 تقارير الأرباح حسب الصنف / التصنيف':'📊 Rapports de bénéfices par article / catégorie',
      '👥 تقارير الأرباح حسب العميل':'👥 Rapports de bénéfices par client',
      '🏷️ تقارير الأرباح حسب المنتج':'🏷️ Rapports de bénéfices par produit',
      '👤 تقارير المبيعات والأرباح حسب المستخدم':'👤 Rapports de ventes et bénéfices par utilisateur',
      '↻ تحديث التقرير':'↻ Actualiser le rapport',
      'تنبيه: هذا تقدير حسابي أولي ولا يثبت النصاب أو مرور الحول أو حكم الديون.':'Attention : il s’agit d’une estimation préliminaire qui ne détermine ni le nisab, ni l’écoulement de l’année lunaire, ni le statut des dettes.',
      'صافي الحركة:':'Mouvement net :','لا توجد فواتير آجل مسجلة.':'Aucune facture à crédit enregistrée.',
      'لا توجد خصومات مسجلة ضمن الفترة المحددة.':'Aucune remise enregistrée pendant la période sélectionnée.',
      'المخزون كافٍ لجميع المنتجات.':'Le stock est suffisant pour tous les produits.',
      'رقم':'Numéro','المبلغ':'Montant','لا توجد مبيعات مسجلة بعد.':'Aucune vente enregistrée pour le moment.',
      'عدد الأصناف':'Nombre d’articles','مجموع الكميات':'Quantité totale','قيمة المخزون بالتكلفة':'Valeur du stock au coût',
      'القيمة بسعر البيع':'Valeur au prix de vente','أصناف منخفضة/نافدة':'Articles en stock faible / épuisés',
      'أرصدة سالبة':'Soldes négatifs','الكود':'Code','الباركود':'Code-barres',
      'الرصيد الفعلي':'Solde réel','حد التنبيه':'Seuil d’alerte','سعر البيع':'Prix de vente',
      'قيمة التكلفة':'Valeur du coût','قيمة البيع':'Valeur des ventes','لا توجد منتجات مسجلة.':'Aucun produit enregistré.',
      'عدد فواتير الشراء:':'Nombre de factures d’achat :','لا توجد مشتريات ضمن الفترة المحددة.':'Aucun achat pendant la période sélectionnée.',
      'لا توجد فواتير ضمن الفترة المحددة.':'Aucune facture pendant la période sélectionnée.',
      'هذا التقرير غير مربوط حالياً بمصدر بيانات موثوق؛ لم يتم إنشاء نتائج تقديرية أو تسجيل أي عملية.':'Ce rapport n’est pas actuellement relié à une source de données fiable ; aucun résultat estimé ni aucune opération n’a été créé.',
      'الفترة:':'Période :','المصدر:':'Source :','المطابقة:':'Rapprochement :',
      'المستبعدة لغياب/فساد التاريخ:':'Exclues en raison d’une date manquante ou invalide :',
      'نقص مخزون:':'Rupture de stock :','دين متأخر:':'Dette en retard :',
      '✏️ تعديل البيانات والمهام':'✏️ Modifier les informations et tâches','تفعيل المستخدم':'Activer l’utilisateur','🗑️ حذف':'🗑️ Supprimer',
      'مساعد موحّد لفهم بيانات المؤسسة وتحليلها، مع بقاء القرار والتنفيذ تحت سيطرتك.':'Assistant unifié pour comprendre et analyser les données de l’entreprise, tout en vous laissant le contrôle des décisions et de l’exécution.',
      'نظرة عامة':'Vue d’ensemble','المساعد الذكي':'Assistant intelligent','الملفات والمستندات':'Fichiers et documents',
      'التحليلات والتنبيهات':'Analyses et alertes','ماذا تريد أن تنجز اليوم؟':'Que souhaitez-vous accomplir aujourd’hui ?',
      'تحليل محلي آمن':'Analyse locale sécurisée','تحليل مبيعات اليوم':'Analyser les ventes du jour',
      'الأداء والإيرادات والفترات':'Performance, revenus et périodes','تلخيص الديون':'Résumer les dettes',
      'الذمم والأولويات':'Créances et priorités','تنبيهات المخزون':'Alertes de stock',
      'النواقص والمواد الراكدة':'Ruptures et articles à faible rotation','تدقيق البيانات':'Audit des données',
      'التناقضات وجودة السجلات':'Incohérences et qualité des registres',
      'الفحص الذكي للمؤسسة':'Diagnostic intelligent de l’entreprise',
      'افحص المؤشرات المحلية واكتشف نقاط الانتباه دون إرسال بيانات إلى أي خدمة خارجية.':'Vérifiez les indicateurs locaux et repérez les points d’attention sans envoyer de données à un service externe.',
      'تشغيل الفحص الشامل':'Lancer le diagnostic complet','الخصوصية والتحكم':'Confidentialité et contrôle',
      'السؤال وحده يُرسل افتراضياً. مشاركة ملخص النشاط تتطلب موافقة صريحة قبل الإرسال.':'Seule la question est envoyée par défaut. Le partage d’un résumé d’activité nécessite un consentement explicite.',
      'عرض حالة حماية البيانات':'Afficher l’état de protection des données','Anas AI — المساعد التجاري':'Anas AI — Assistant commercial',
      'إعداد الاتصال':'Paramètres de connexion','المحرك المحلي يعمل دون تسجيل دخول. سجّل الدخول لتفعيل التحليل السحابي المتقدم.':'Le moteur local fonctionne sans connexion. Connectez-vous pour activer l’analyse cloud avancée.',
      'البريد الإلكتروني':'E-mail','تحميل المحادثات بعد تسجيل الدخول':'Charger les conversations après connexion',
      'جديدة':'Nouvelle','تسمية':'Nom','ابدأ بسؤال عن المبيعات أو المخزون أو المشتريات أو الحسابات.':'Posez une question sur les ventes, le stock, les achats ou les comptes.',
      'نمط الإجابة':'Style de réponse','مختصرة':'Concise','مفصلة':'Détaillée','نقاط واضحة':'Points clairs',
      'جدول عند ملاءمته':'Tableau si pertinent','صيغة النتيجة':'Format du résultat','إجابة نصية':'Réponse textuelle',
      'إنشاء ملف Excel قابل للتحميل':'Créer un fichier Excel téléchargeable',
      'البحث المباشر في الإنترنت':'Recherche web en direct',
      'بحث بمصادر عامة وروابط يمكن فتحها، مع بيان المصادر المستخدمة.':'Rechercher dans des sources publiques et des liens consultables, en indiquant les sources utilisées.',
      'أوافق على مشاركة ملخص بيانات النشاط':'J’accepte de partager un résumé des données d’activité',
      'أعداد ومجاميع تشغيلية فقط، دون أسماء العملاء أو المنتجات أو أرصدة الأفراد.':'Uniquement des nombres et totaux opérationnels, sans noms de clients ou produits ni soldes individuels.',
      'إرسال السؤال إلى Anas AI':'Envoyer la question à Anas AI',
      'الإجابات تحليلية. لا ينفّذ المساعد تعديلات مالية أو تشغيلية تلقائياً؛ راجع النتائج قبل اتخاذ القرار.':'Les réponses sont analytiques. L’assistant n’effectue aucune modification financière ou opérationnelle automatiquement ; vérifiez les résultats avant de décider.',
      'تحويل الأمر إلى مسودة':'Convertir la demande en brouillon',
      'استخرج تفاصيل الأمر التجاري إلى مسودة قابلة للمراجعة فقط. لن تُنشأ فاتورة ولن يتغير المخزون.':'Extraire les détails de la demande commerciale dans un brouillon à vérifier uniquement. Aucune facture ne sera créée et le stock ne changera pas.',
      'استخراج المسودة':'Extraire le brouillon','قراءة الملفات ومراجعتها':'Lire et vérifier les fichiers',
      'المعالجة محلياً أولاً':'Traitement local en priorité',
      'اختر ملفاً، افحص محتواه، راجع النتائج، ثم قرر بنفسك إن كنت تريد استيراده. لا يتم تعديل سجلات ERP تلقائياً.':'Choisissez un fichier, examinez son contenu et les résultats, puis décidez si vous souhaitez l’importer. Les registres ERP ne sont jamais modifiés automatiquement.',
      'قراءة ومعاينة وتدقيق الأعمدة':'Lire, prévisualiser et vérifier les colonnes',
      'استخراج النص ومراجعته':'Extraire et vérifier le texte','توليد قوالب':'Générer des modèles',
      'قوالب المنتجات والعملاء والموردين':'Modèles de produits, clients et fournisseurs',
      'استيراد آمن':'Importation sécurisée','معاينة ومطابقة قبل الاعتماد':'Prévisualiser et faire correspondre avant validation',
      '📷 مسح الفواتير وقراءة الصفحات المصوّرة':'📷 Scanner les factures et lire les pages numérisées',
      'حالة حماية البيانات على هذا الجهاز':'État de protection des données sur cet appareil',
      'إعادة فحص الحالة':'Revérifier l’état','تنزيل النص المستخرج':'Télécharger le texte extrait',
      'OCR للصفحات المصوّرة':'OCR des pages numérisées',
      'تحليل النص بالذكاء الاصطناعي':'Analyser le texte avec l’IA',
      'يُستخرج النص محلياً. لا يُرسل إلى الخادم إلا عند طلب التحليل.':'Le texte est extrait localement. Il n’est envoyé au serveur que si l’analyse est demandée.',
      'تنزيل ملف CSV للقسم الحالي':'Télécharger le CSV de la section actuelle',
      'لوحة التحليلات والتنبيهات':'Tableau de bord des analyses et alertes','تحديث الكل':'Tout actualiser',
      'المؤشرات التنفيذية':'Indicateurs de gestion',
      'المنتجات والمخزون والديون وفواتير آخر 30 يوماً.':'Produits, stock, dettes et factures des 30 derniers jours.',
      'جارٍ حساب المؤشرات…':'Calcul des indicateurs…','تحديث المؤشرات':'Actualiser les indicateurs',
      '🌅 الملخص الصباحي':'🌅 Résumé du matin','جارٍ تجهيز الملخص…':'Préparation du résumé…',
      '💡 التنبيهات الاستباقية':'💡 Alertes proactives','جارٍ فحص المؤشرات المحلية…':'Vérification des indicateurs locaux…',
      ,'النظام التجاري الذكي Anas ERP (يعمل دون إنترنت على هذا الجهاز)':'Système de gestion intelligent Anas ERP (fonctionne hors ligne sur cet appareil)',
      'أنشئ جلسة جرد، أدخل الكميات الفعلية، راجع الفروقات ثم اعتمدها. لا يتغير المخزون إلا بعد الاعتماد.':'Créez une session d’inventaire, saisissez les quantités réelles, vérifiez les écarts puis validez. Le stock ne change qu’après validation.',
      'الاعتماد ينشئ حركات تسوية موثقة ويمنع اعتماد الجلسة مرتين. خذ نسخة احتياطية قبل الاستخدام على بيانات فعلية.':'La validation crée des mouvements d’ajustement audités et empêche une double validation. Effectuez une sauvegarde avant toute utilisation sur des données réelles.',
      'مطابقة سندات التحويل مع حركتي الخروج والدخول، وكشف التكرار والحركات اليتيمة دون تعديل الأرصدة.':'Rapprocher les bons de transfert avec les mouvements de sortie et d’entrée, détecter les doublons et mouvements orphelins sans modifier les soldes.',
      'تُحفظ البيانات والإعدادات وفق آلية التخزين المفعّلة في التطبيق. احتفظ بنسخة احتياطية منتظمة من بياناتك.':'Les données et paramètres sont enregistrés selon le mode de stockage activé dans l’application. Effectuez régulièrement des sauvegardes.',
      'تسجيل Google والربط السحابي يحتاجان إلى فتح التطبيق عبر رابط HTTPS منشور، وليس من الملف المحلي في التنزيلات.':'La connexion Google et le cloud nécessitent d’ouvrir l’application via une URL HTTPS publiée, et non depuis un fichier local dans Téléchargements.',
      'أعلاه للرفع والاسترجاع. لا تُدخل رابط AI Worker أو رابط Google Sheets أو Supabase في إعدادات Firebase.':'Utilisez le champ ci-dessus pour l’envoi et la restauration. Ne saisissez pas d’URL AI Worker, Google Sheets ou Supabase dans les paramètres Firebase.',
      'Webhook العام متوقف. النسخ السحابي المعتمد يستخدم Firebase Authentication وFirebase Snapshot Worker.':'Le Webhook public est désactivé. Les sauvegardes cloud approuvées utilisent Firebase Authentication et Firebase Snapshot Worker.',
      'أضف المنتجات والكميات التي تحملها الشاحنة. لن يُخصم المخزون إلا عند تغيير حالة الرحلة إلى «تم التسليم».':'Ajoutez les produits et quantités transportés. Le stock n’est déduit que lorsque le trajet passe à l’état « Livré ».',
      'تنبيه: أصناف التسليم المضافة هنا تُخصم من المخزون عند اعتماد حالة «تم التسليم». تكلفة النقل لا تخصم من الصندوق تلقائياً.':'Attention : les articles ajoutés ici sont déduits du stock lorsque l’état « Livré » est validé. Les frais de transport ne sont pas automatiquement déduits de la caisse.',
      'رقم الهاتف:':'Téléphone :','العنوان:':'Adresse :','عميل نقدي عابر (Passager)':'Client de passage au comptant (Passager)',
      'المورد:':'Fournisseur :','فتح شاشه بيع رقم':'Ouvrir l’écran de vente numéro',
      'شاشه بيع رقم 1':'Écran de vente 1','شاشه بيع رقم 2':'Écran de vente 2',
      'شاشه بيع رقم 3':'Écran de vente 3','شاشه بيع رقم 4':'Écran de vente 4',
      'تعذر عرض العملاء. أعد فتح الشاشة، وإذا استمرت المشكلة احتفظ بنسخة احتياطية من بياناتك.':'Impossible d’afficher les clients. Rouvrez l’écran ; si le problème persiste, conservez une sauvegarde de vos données.',
      'إجمالي المبيعات':'Ventes totales','تُحتسب القيم من حقول الضريبة الصريحة في سطور الفواتير فقط؛ لا يتم استنتاج ضريبة من سعر أو نسبة غير مؤكدة.':'Les montants sont calculés uniquement à partir des champs de taxe explicites des lignes de facture ; aucune taxe n’est déduite d’un prix ou taux incertain.',
      'أعمار الديون:':'Ancienneté des dettes :','الأولوية':'Priorité','الفحص':'Vérification','العدد':'Nombre','أمثلة':'Exemples',
      'لم تُكتشف المشكلات المحددة في هذا الفحص المحلي. هذا لا يثبت خلو كل بيانات التطبيق من الأخطاء.':'Aucun problème couvert par cette vérification locale n’a été détecté. Cela ne garantit pas l’absence de toute erreur dans les données.',
      'نتائج فحص البيانات':'Résultats de l’audit des données','⬇ تصدير تقرير الفحص CSV':'⬇ Exporter le rapport d’audit CSV',
      '⬇ تصدير تقرير الفحص Excel (.xlsx)':'⬇ Exporter le rapport d’audit Excel (.xlsx)',
      'تلقائي':'Automatique','تجاهل الورقة':'Ignorer la feuille',
      '📑 مراجعة جميع أوراق Excel قبل الاعتماد':'📑 Vérifier toutes les feuilles Excel avant validation',
      'ورقة العمل':'Feuille de calcul','القسم المستهدف':'Section cible','تنبيه محاسبي:':'Alerte comptable :',
      '✓ تطبيق الكل — معاملة ذرية واحدة':'✓ Tout appliquer — une transaction atomique',
      'إلغاء دون تغيير':'Annuler sans modification','📑 فحص ملف Excel متعدد الأوراق':'📑 Vérifier un fichier Excel multi-feuilles',
      'متابعة إلى مراجعة الورقة المختارة':'Continuer vers la vérification de la feuille sélectionnée',
      '📊 معاينة الملف قبل الاستيراد':'📊 Prévisualiser le fichier avant importation',
      'تسجيل الدخول بالبريد':'Connexion par e-mail','المتابعة باستخدام Google':'Continuer avec Google',
      'مراجعة البيانات المستخرجة':'Vérifier les données extraites'
    })
  });

  let language = 'ar';
  const originalText = new WeakMap();
  const originalAttributes = new WeakMap();
  const originalDirections = new WeakMap();

  function safeStorageRead() {
    try {
      const value = root.localStorage && root.localStorage.getItem(STORAGE_KEY);
      return SUPPORTED.includes(value) ? value : null;
    } catch (_) { return null; }
  }
  function safeStorageWrite(value) {
    try { if (root.localStorage) root.localStorage.setItem(STORAGE_KEY, value); return true; }
    catch (_) { return false; }
  }
  function translate(key, targetLanguage) {
    const target = SUPPORTED.includes(targetLanguage) ? targetLanguage : language;
    if (target === 'ar') return String(key == null ? '' : key);
    return (CATALOG[target] && CATALOG[target][String(key)]) || String(key == null ? '' : key);
  }
  function isProtectedNode(node) {
    let element = node && (node.nodeType === 1 ? node : node.parentElement);
    while (element && element !== root.document?.body) {
      if (element.matches && element.matches('script,style,textarea,input,[contenteditable="true"],[data-user-content],.user-generated,.product-name,.customer-name,.supplier-name,.invoice-data')) return true;
      element = element.parentElement;
    }
    return false;
  }
  function translateTextNode(node) {
    if (!node || node.nodeType !== 3 || isProtectedNode(node)) return;
    const current = node.nodeValue || '';
    let state = originalText.get(node);
    if (!state || current !== state.applied) {
      state = { source: current, applied: current };
      originalText.set(node, state);
    }
    const trimmed = state.source.trim();
    if (!trimmed) return;
    const translated = translate(trimmed, language);
    const leading = state.source.match(/^\s*/)?.[0] || '';
    const trailing = state.source.match(/\s*$/)?.[0] || '';
    const next = leading + translated + trailing;
    if (current !== next) node.nodeValue = next;
    state.applied = next;
  }
  function translateAttributes(element) {
    if (!element || element.nodeType !== 1 || isProtectedNode(element)) return;
    const names = ['placeholder', 'title', 'aria-label'];
    let state = originalAttributes.get(element);
    if (!state) { state = Object.create(null); originalAttributes.set(element, state); }
    for (const name of names) {
      if (!element.hasAttribute(name)) continue;
      const current = element.getAttribute(name);
      if (!state[name] || current !== state[name].applied) state[name] = { source: current, applied: current };
      const next = translate(state[name].source, language);
      if (current !== next) element.setAttribute(name, next);
      state[name].applied = next;
    }
  }
  function applyElementDirection(element) {
    if (!element || element.nodeType !== 1 || !element.hasAttribute('dir') ||
        element.hasAttribute('data-anas-preserve-dir')) return;
    let state = originalDirections.get(element);
    const current = element.getAttribute('dir');
    if (!state || current !== state.applied) {
      state = { source: current, applied: current };
      originalDirections.set(element, state);
    }
    if (state.source !== 'rtl' && state.source !== 'ltr') return;
    let next = state.source;
    if (state.source === 'rtl' && language !== 'ar') {
      next = element.matches && element.matches('input,textarea,select') ? 'auto' : 'ltr';
    }
    if (current !== next) element.setAttribute('dir', next);
    state.applied = next;
  }
  function walk(rootNode) {
    const doc = root.document;
    if (!doc || !rootNode) return;
    if (rootNode.nodeType === 3) { translateTextNode(rootNode); return; }
    if (rootNode.nodeType === 1) { translateAttributes(rootNode); applyElementDirection(rootNode); }
    if (!doc.createTreeWalker) return;
    const walker = doc.createTreeWalker(rootNode, 4);
    let node;
    while ((node = walker.nextNode())) translateTextNode(node);
    if (rootNode.querySelectorAll) rootNode.querySelectorAll('*').forEach(element => { translateAttributes(element); applyElementDirection(element); });
  }
  function addLanguageControl() {
    const doc = root.document;
    if (!doc || doc.getElementById('anasLanguageCard')) return;
    const settings = doc.querySelector('#view-settings > .settings-card');
    if (!settings || !settings.parentNode) return;
    const card = doc.createElement('section');
    card.id = 'anasLanguageCard';
    card.className = 'settings-card';
    card.setAttribute('data-anas-i18n-control', 'true');
    card.style.cssText = 'margin:12px;padding:16px;border-radius:16px;border:1px solid var(--mp-border);background:var(--mp-card-bg,#fff);color:var(--mp-text-dark,#0f172a);';
    card.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><h3 style="margin:0 0 6px" data-i18n-key="لغة التطبيق">لغة التطبيق</h3><p style="margin:0;color:var(--mp-text-muted)" data-i18n-key="اختر لغة الواجهة">اختر لغة الواجهة</p></div><label for="anasLanguageSelect" style="font-weight:800" data-i18n-key="اللغة">اللغة</label><select id="anasLanguageSelect" class="field-input" style="min-width:150px;max-width:100%;width:auto"><option value="ar">العربية</option><option value="en">English</option><option value="fr">Français</option></select></div>';
    settings.parentNode.insertBefore(card, settings.nextSibling);
    const select = card.querySelector('#anasLanguageSelect');
    if (select) {
      select.value = language;
      select.addEventListener('change', () => setLanguage(select.value));
    }
  }
  function applyDocument() {
    const doc = root.document;
    if (!doc || !doc.documentElement) return;
    doc.documentElement.lang = language;
    doc.documentElement.dir = DIRECTIONS[language];
    doc.documentElement.setAttribute('lang', language);
    doc.documentElement.setAttribute('dir', DIRECTIONS[language]);
    const select = doc.getElementById('anasLanguageSelect');
    if (select) select.value = language;
    walk(doc.body || doc.documentElement);
    if (doc.title) {
      const titleSource = 'Anas ERP v42 - إصلاح الربط السحابي';
      doc.title = language === 'ar' ? titleSource : (language === 'fr' ? 'Anas ERP v42 - Réparation de la synchronisation cloud' : 'Anas ERP v42 - Cloud Sync Recovery');
    }
  }
  function setLanguage(nextLanguage, options) {
    const next = String(nextLanguage || '').toLowerCase().split('-')[0];
    if (!SUPPORTED.includes(next)) return false;
    language = next;
    if (!options || options.persist !== false) safeStorageWrite(language);
    applyDocument();
    if (root.dispatchEvent && typeof root.CustomEvent === 'function') {
      try { root.dispatchEvent(new root.CustomEvent('anas:language-changed', { detail: { language, direction: DIRECTIONS[language] } })); } catch (_) {}
    }
    return true;
  }
  function formatNumber(value, options) {
    return new Intl.NumberFormat(language === 'ar' ? 'ar-DZ' : language === 'fr' ? 'fr-DZ' : 'en-GB', options).format(value);
  }
  function formatDate(value, options) {
    return new Intl.DateTimeFormat(language === 'ar' ? 'ar-DZ' : language === 'fr' ? 'fr-DZ' : 'en-GB', options || { year:'numeric', month:'2-digit', day:'2-digit' }).format(value instanceof Date ? value : new Date(value));
  }
  function formatCurrency(value, currency, options) {
    const locale = language === 'ar' ? 'ar-DZ' : language === 'fr' ? 'fr-DZ' : 'en-GB';
    return new Intl.NumberFormat(locale, Object.assign({ style:'currency', currency: currency || 'DZD' }, options || {})).format(value);
  }
  function getCoverage() {
    const doc = root.document;
    if (!doc || !doc.body) return { language, direction: DIRECTIONS[language], translated: 0, untranslatedArabic: null, note: 'DOM unavailable' };
    let translated = 0, untranslatedArabic = 0;
    const walker = doc.createTreeWalker ? doc.createTreeWalker(doc.body, 4) : null;
    if (walker) {
      let node;
      while ((node = walker.nextNode())) {
        if (isProtectedNode(node)) continue;
        const text = (node.nodeValue || '').trim();
        if (!text) continue;
        if (language !== 'ar' && CATALOG[language] && CATALOG[language][text]) translated++;
        else if (language !== 'ar' && /[\u0600-\u06ff]/.test(text)) untranslatedArabic++;
      }
    }
    return { language, direction: DIRECTIONS[language], translated, untranslatedArabic };
  }

  language = safeStorageRead() || 'ar';
  const api = Object.freeze({
    supportedLanguages: SUPPORTED,
    getLanguage: () => language,
    getDirection: () => DIRECTIONS[language],
    translate,
    setLanguage,
    formatNumber,
    formatDate,
    formatCurrency,
    getCoverage,
    storageKey: STORAGE_KEY
  });
  root.ANASI18n = api;

  function boot() {
    addLanguageControl();
    applyDocument();
    if (root.MutationObserver && root.document && root.document.body) {
      const observer = new root.MutationObserver(records => {
        for (const record of records) {
          if (record.type === 'characterData') translateTextNode(record.target);
          for (const node of record.addedNodes || []) walk(node);
        }
      });
      observer.observe(root.document.body, { childList:true, subtree:true, characterData:true });
    }
  }
  if (root.document) {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', boot, { once:true });
    else boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
