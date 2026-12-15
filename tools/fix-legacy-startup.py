from pathlib import Path

# Safe, repeatable source-only hotfix. Does not access the live database.
changes = [
    ("public/js/app/03-ledger-vat-zatca.js",
     "function balOf(m,code){const a=acc(code),x=m[code]||{d:0,c:0};return r2(isDr(a)?x.d-x.c:x.c-x.d);}",
     """function balOf(m,code){
  const a=acc(code),x=m[code]||{d:0,c:0};
  if(!a){if(Number(x.d)||Number(x.c))throw Error('Posted movement references missing ledger account '+code);return 0;}
  return r2(isDr(a)?x.d-x.c:x.c-x.d);
}"""),
    ("public/js/app/11-finance-operations-bank.js",
     "bankAccounts=S.journals.filter(j=>['bank','cash'].includes(j.type)&&j.account),centres=",
     "bankAccounts=S.journals.filter(j=>['bank','cash'].includes(j.type)&&j.account&&acc(j.account)),centres="),
    ("public/js/app/21-apps-menus-router.js",
     "bank=S.journals.filter(j=>['bank','cash'].includes(j.type)&&j.account),m=sums(null,t)",
     "bank=S.journals.filter(j=>['bank','cash'].includes(j.type)&&j.account&&acc(j.account)),m=sums(null,t)"),
    ("public/js/app/25-sales-delivery-purchasing.js",
     "const bal=j.account?balOf(sums(null,t),j.account):null;",
     "const bal=j.account&&acc(j.account)?balOf(sums(null,t),j.account):null;"),
    ("public/js/app/26-reports.js",
     "const ro=cloud&&!ERPAccess.viewWritable(user,view);",
     """const missingMappings=(!cloud||ERPAccess.can(user,'accounting'))?(S.journals||[]).filter(j=>j.account&&!acc(j.account)):[];
  const mappingBanner=missingMappings.length?`<div class="banner"><b>Journal account configuration:</b> ${missingMappings.length} journal(s) refer to missing ledger accounts. Unlinked bank/cash journals are excluded from balance totals until corrected. Review ${esc(missingMappings.map(j=>j.code+' ('+j.account+')').join(', '))}. ${canView('jrn')?'<a href="#" onclick="go(&quot;jrn&quot;);return false">Open Journals</a>':''}</div>`:'';
  const ro=cloud&&!ERPAccess.viewWritable(user,view);"""),
    ("public/js/app/26-reports.js",
     "+scoped+banner+hrBanner+VIEWS[view]();",
     "+scoped+banner+hrBanner+mappingBanner+VIEWS[view]();"),
]
pending = {}
for name, old, new in changes:
    p = Path(name)
    text = pending.get(p, p.read_text(encoding="utf-8"))
    if new in text:
        continue
    if text.count(old) != 1:
        raise SystemExit("Unexpected source version: " + name + ". No files changed.")
    pending[p] = text.replace(old, new, 1)
for p, text in pending.items():
    p.write_text(text, encoding="utf-8")
    print("Updated", p)
print("Startup hotfix applied.")


