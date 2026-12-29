'use strict';
/* Browser caching of the app's own files (scripts, styles, fonts, images).
   The page (index.html) is never cached. When it is served, each local script, style sheet and image
   address gets ?v=<release token>, and the style sheets' url(...) references get the same token.
   A file asked for with the current token can be kept by the browser for a year: a new release gives
   new addresses, so a changed file is always fetched again. Anything else stays uncached, as before.
   Used by the Node server and the Cloudflare Worker. */
const LONG='private, max-age=31536000, immutable';
const local=url=>!!url&&!/^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\?)/i.test(url);
const addToken=(url,token)=>url.includes('?')?url:url.replace(/(#.*)?$/,m=>'?v='+token+(m||''));

function versionPage(html,token){
  if(!token)return html;
  return String(html).replace(/(<(?:script|link|img)\b[^>]*?\s(?:src|href)=)(["'])([^"']+)\2/gi,
    (all,head,quote,url)=>local(url)?head+quote+addToken(url,token)+quote:all);
}
function versionStyles(css,token){
  if(!token)return css;
  return String(css).replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g,(all,quote,url)=>local(url)&&!/^data:/i.test(url)?'url('+quote+addToken(url,token)+quote+')':all);
}
function cacheControl(search,token){
  const v=new URLSearchParams(search||'').get('v');
  return token&&v===token?LONG:'no-store';
}
const compressible=type=>/^(?:text\/|application\/(?:json|javascript|manifest\+json)|image\/svg)/.test(String(type||''));
module.exports={versionPage,versionStyles,cacheControl,compressible,LONG};
