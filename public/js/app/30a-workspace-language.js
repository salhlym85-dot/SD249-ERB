/* Restore the active route after the language refresh, with normal permission checks. */
function restoreWorkspaceLanguageRoute() {
  let target;
  try {
    target = JSON.parse(sessionStorage.getItem('sumou-language-route') || 'null');
    sessionStorage.removeItem('sumou-language-route');
  } catch { return; }
  if (target && Object.hasOwn(VIEWS, target.view) && canView(target.view)) {
    view = target.view;
    ui.app = appOfView(view, target.workspace);
  }
}

function renderWorkspaceLanguageSwitch() {
  ERPText.localizeStatic();
  const button = document.getElementById('erpLanguage');
  ERPText.labelToggle(button);
  if (!button?.addEventListener) return;
  let edited = false;
  const app = document.getElementById('app');
  new MutationObserver(records => {
    if (records.some(record => record.target === app)) edited = false;
  }).observe(app, { childList: true });
  const track = event => {
    if (event.target.matches('input,select,textarea,[contenteditable="true"]') &&
      event.target.closest('form,[role="dialog"],.disc-composer')) edited = true;
  };
  document.addEventListener('input', track);
  document.addEventListener('change', track);
  button.addEventListener('click', () => {
    const cloud = window.ERPCloud?.state;
    if (cloud?.pending || cloud?.sending || cloud?.conflict) {
      toast('Finish saving or resolve the data conflict before changing language.', true);
      return;
    }
    if (edited && !confirm(ERPText.text('Change language and discard unsaved form edits?'))) return;
    try {
      sessionStorage.setItem('sumou-language-route', JSON.stringify({ view, workspace: ui.app }));
    } catch {}
    ERPText.set(ERPText.opposite());
    location.reload();
  });
}
renderWorkspaceLanguageSwitch();
