/* WebSocket connections for the Node server, without packages (RFC 6455, text frames only). */
'use strict';
const crypto=require('node:crypto');
const GUID='258EAFA5-E914-47DA-95CA-C5AB0DC85B11',MAX=4096;
function frame(op,payload=Buffer.alloc(0)){
 const n=payload.length,head=n<126?Buffer.from([128|op,n]):Buffer.from([128|op,126,n>>8,n&255]);
 return Buffer.concat([head,payload]);
}
/* authorize(req) returns the connection data {username,session}, or an HTTP status to refuse with. */
function attach(server,path,{authorize,opened,message,closed}){
 const live=new Set();
 server.on('upgrade',(req,socket)=>{
  socket.on('error',()=>{});
  const refuse=code=>{socket.end('HTTP/1.1 '+code+' Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');};
  if(String(req.url).split('?')[0]!==path)return refuse(404);
  const id=req.headers['sec-websocket-key'];
  if(String(req.headers.upgrade).toLowerCase()!=='websocket'||req.headers['sec-websocket-version']!=='13'||!id)return refuse(400);
  const data=authorize(req);if(typeof data==='number')return refuse(data);
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+crypto.createHash('sha1').update(id+GUID).digest('base64')+'\r\n\r\n');
  socket.setTimeout(0);socket.setNoDelay(true);
  let buffer=Buffer.alloc(0),done=false;
  const c={data,
   send(text){const p=Buffer.from(text);if(p.length>65535)throw Error('Live event is too large');if(!done)socket.write(frame(1,p));},
   close(code=1000,reason=''){if(done)return;const p=Buffer.alloc(2);p.writeUInt16BE(code);socket.end(frame(8,Buffer.concat([p,Buffer.from(reason)])));finish();}};
  const finish=()=>{if(done)return;done=true;live.delete(c);closed(c);};
  socket.on('close',finish);
  socket.on('data',chunk=>{
   buffer=Buffer.concat([buffer,chunk]);
   while(!done&&buffer.length>=2){
    const op=buffer[0]&15,fin=buffer[0]&128,masked=buffer[1]&128;let n=buffer[1]&127,at=2;
    if(n===126){if(buffer.length<4)return;n=buffer.readUInt16BE(2);at=4;}
    if(!fin||!masked||n>MAX)return c.close(1009,'Unsupported message');
    if(buffer.length<at+4+n)return;
    const mask=buffer.subarray(at,at+4),body=Buffer.from(buffer.subarray(at+4,at+4+n));
    for(let i=0;i<n;i++)body[i]^=mask[i&3];
    buffer=buffer.subarray(at+4+n);
    if(op===8)c.close();
    else if(op===9)socket.write(frame(10,body.subarray(0,125)));
    else if(op===1){const text=body.toString('utf8');if(text==='ping')c.send('pong');else message(c,text);}
   }
  });
  live.add(c);opened(c);
 });
 server.once('close',()=>{for(const c of live)c.close(1001,'Server stopped');});
 return ()=>[...live];
}
module.exports={attach};
