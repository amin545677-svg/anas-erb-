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
