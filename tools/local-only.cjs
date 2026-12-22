// Preload for isolated, loopback-only integration tests.
const net=require('node:net');
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
 const p=Array.isArray(args[0])?args[0][0]:args[0];
 const h=typeof p==='object'?p?.host:args[1];
 if(typeof h==='string'&&!['localhost','127.0.0.1','::1'].includes(h))throw Error('Offline test: external connection denied');
 return connect.apply(this,args);
};
const {chromium}=require('playwright');
const launch=chromium.launch.bind(chromium);
chromium.launch=async (o={})=>{
 const browser=await launch({...o,args:[...(o.args||[]),'--disable-background-networking','--disable-sync','--no-first-run','--disable-breakpad','--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']});
 const context=browser.newContext.bind(browser);
 browser.newContext=async opts=>{
 const c=await context({...opts,serviceWorkers:'block'});
 await c.route('**/*',r=>{const u=new URL(r.request().url());return ['data:','blob:'].includes(u.protocol)||['localhost','127.0.0.1','[::1]'].includes(u.hostname)?r.continue():r.abort()});
 return c;
 };
 return browser;
};
