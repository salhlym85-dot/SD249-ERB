/* A single browser preference shared by sign-in, workspace and access management. */
globalThis.ERPText = (() => {
  'use strict';
  const preference = 'sumou-erp-language';
  const normalize = value => String(value).trim().replace(/\s+/g, ' ').toLowerCase();
  const translations = new Map();
  for (const row of (globalThis.ERP_ARABIC || '').trim().split('\n')) {
    const boundary = row.lastIndexOf(' = ');
    if (boundary === -1) continue;
    translations.set(normalize(row.slice(0, boundary)), row.slice(boundary + 3).trim());
  }
  const root = document.documentElement;
  const defaultLanguage = /^ar\b/i.test(globalThis.navigator?.language || '') ? 'ar' : 'en';
  let language = defaultLanguage;
  try {
    const stored = localStorage.getItem(preference) || localStorage.getItem('sumou-login-language');
    if (stored === 'ar' || stored === 'en') language = stored;
  } catch {}
  function apply() {
    if (!root) return;
    root.lang = language;
    root.dir = language === 'ar' ? 'rtl' : 'ltr';
  }
  function set(value) {
    if (value !== 'ar' && value !== 'en') return;
    language = value;
    try { localStorage.setItem(preference, value); } catch {}
    apply();
  }
  const arabic = value => typeof value === "string" ? translations.get(normalize(value)) ?? value : value;
  function translate(value) {
    if (language !== 'ar' || typeof value !== 'string') return value;
    return arabic(value);
  }
  function markupLabel(source) {
    if (language !== 'ar') return source;
    const entities = {amp:'&', lt:'<', gt:'>', quot:'"', '#39':"'", nbsp:' '};
    const decoded = source.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, entity) => entities[entity]);
    const translated = arabic(decoded);
    if (translated === decoded) return source;
    return translated.replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  }
  function phrase(value, ...fields) {
    return translate(value).replace(/\{(\d+)\}/g, (token, index) => index < fields.length ? fields[index] : token);
  }
  const opposite = () => language === 'ar' ? 'en' : 'ar';
  function labelToggle(button) {
    if (!button?.setAttribute) return;
    const next = opposite();
    button.lang = next;
    button.dir = next === 'ar' ? 'rtl' : 'ltr';
    button.textContent = next === 'ar' ? 'العربية' : 'English';
    button.setAttribute('aria-label', next === 'ar' ? 'تغيير لغة النظام إلى العربية' : 'Change system language to English');
  }
  function localizeStatic() {
    document.title = translate(document.title);
    for (const el of document.querySelectorAll('[data-erp-label]')) {
      el.textContent = translate(el.textContent);
    }
    for (const el of document.querySelectorAll('[data-erp-attributes]')) {
      for (const attr of el.dataset.erpAttributes.split(' ')) {
        el.setAttribute(attr, translate(el.getAttribute(attr)));
      }
    }
  }
  apply();
  return {
    get language() { return language; },
    get direction() { return language === 'ar' ? 'rtl' : 'ltr'; },
    get locale() { return language === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB'; },
    text: translate, arabic, markupLabel, phrase, opposite, set, labelToggle, localizeStatic
  };
})();
