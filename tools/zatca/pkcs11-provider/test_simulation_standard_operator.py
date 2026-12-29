"""Actual localhost TLS, no authority network or real credential."""
import datetime as dt
import http.client
import http.server
import json
import pathlib
import socket
import ssl
import tempfile
import threading
from cryptography import x509
from cryptography.hazmat.primitives import hashes,serialization
from cryptography.hazmat.primitives.asymmetric import ec
from simulation_standard_operator import _exchange,_activation_gate,_exact_receipt
from simulation_operator_cli import OperatorError
from simulation_standard_journal import PATH,Request
from simulation_compliance_probe import HOST,LIMIT,Observation

def refused(callback):
    try:callback()
    except OperatorError:return
    raise AssertionError('activation or scope must remain blocked')

def main():
    refused(_activation_gate)
    expected={k:'a'*64 for k in ('responseSha256','certificateSha256','requestIdSha256','spkiSha256','csrSha256','anchorSha256')}
    facts={**expected,'scopedSimulationOpaqueCredentialCandidate':True,'independentIssuerTrustVerified':False}
    _exact_receipt(facts,expected)
    refused(lambda:_exact_receipt({**facts,'spkiSha256':'b'*64},expected))
    refused(lambda:_exact_receipt({**facts,'scopedSimulationOpaqueCredentialCandidate':False},expected))
    now=dt.datetime.now(dt.timezone.utc)
    ca=ec.generate_private_key(ec.SECP256R1())
    cn=x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,'SYNTHETIC LOCAL TLS CA')])
    cert=x509.CertificateBuilder().subject_name(cn).issuer_name(cn).public_key(ca.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1)).add_extension(x509.BasicConstraints(ca=True,path_length=0),critical=True).sign(ca,hashes.SHA256())
    leaf=ec.generate_private_key(ec.SECP256R1())
    leafcert=x509.CertificateBuilder().subject_name(x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME,HOST)])).issuer_name(cn).public_key(leaf.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-dt.timedelta(days=1)).not_valid_after(now+dt.timedelta(days=1)).add_extension(x509.SubjectAlternativeName([x509.DNSName(HOST)]),critical=False).sign(ca,hashes.SHA256())
    wire=Request(PATH,{'Content-Type':'application/json','Accept':'application/json','Accept-Version':'V2','Accept-Language':'en',
                       'Authorization':'Basic U1lOVEhFVElDOnRlc3Q=','Connection':'close','Accept-Encoding':'identity'},
                 b'{"invoice":"dGVzdA==","invoiceHash":"TESTFIXTURE","uuid":"fixture"}')
    chosen={'status':200,'raw':b'{"fixture":true}'};seen=[]
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self,*_):pass
        def do_POST(self):
            seen.append((self.path,self.headers['Authorization'],self.headers['Accept-Version'],self.rfile.read(int(self.headers['Content-Length']))))
            self.send_response(chosen['status'])
            self.send_header('Content-Type','application/json')
            self.send_header('Content-Length',str(len(chosen['raw'])))
            self.end_headers()
            try:self.wfile.write(chosen['raw'])
            except OSError:pass
    with tempfile.TemporaryDirectory(prefix='sumou-standard-local-tls-') as tmp:
        tmp=pathlib.Path(tmp);key=tmp/'key';chain=tmp/'cert'
        key.write_bytes(leaf.private_bytes(serialization.Encoding.PEM,serialization.PrivateFormat.PKCS8,serialization.NoEncryption()));key.chmod(0o600)
        chain.write_bytes(leafcert.public_bytes(serialization.Encoding.PEM))
        server=http.server.HTTPServer(('127.0.0.1',0),Handler)
        tls=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);tls.minimum_version=ssl.TLSVersion.TLSv1_2;tls.load_cert_chain(chain,key)
        server.socket=tls.wrap_socket(server.socket,server_side=True)
        thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
        try:
            class LocalConnection(http.client.HTTPSConnection):
                def connect(self):
                    self.sock=self._context.wrap_socket(socket.create_connection(('127.0.0.1',server.server_port),self.timeout),server_hostname=self.host)
            def factory(host,port,timeout,context):
                assert host==HOST and port==443 and context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED
                context.load_verify_locations(cadata=cert.public_bytes(serialization.Encoding.PEM).decode())
                return LocalConnection(host,port,timeout=timeout,context=context)
            assert _exchange(wire,factory)==Observation(200,True,chosen['raw'])
            assert seen[-1]==(PATH,wire.headers['Authorization'],'V2',wire.body)
            chosen['status']=202;assert _exchange(wire,factory)==Observation(202,True,chosen['raw'])
            chosen['status']=400;assert _exchange(wire,factory)==Observation(400,True,chosen['raw'])
            chosen['status']=303;assert _exchange(wire,factory)==Observation(303,False,None)
            chosen.update(status=200,raw=b'x'*(LIMIT+1));assert _exchange(wire,factory)==Observation(200,False,None)
            def untrusted(host,port,timeout,context):return LocalConnection(host,port,timeout=timeout,context=context)
            assert _exchange(wire,untrusted)==Observation(None,False,None)
            refused(lambda:_exchange(Request('/e-invoicing/core/invoices/clearance/single',wire.headers,wire.body),factory))
            assert len(seen)==5
        finally:server.shutdown();server.server_close();thread.join(timeout=5)
    print('PASS hard-disabled native operator; exact reviewed receipt; real loopback hostname-verified TLS, exact fixed Basic-auth compliance wire, 200/202/400 parsing, 303/oversize/untrusted CA/production path denial; no authority traffic')
if __name__=='__main__':main()
