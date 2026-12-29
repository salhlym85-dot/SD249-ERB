import sys,hashlib
from provider import ProtectedKeys, Scope, read_pin_fd
module,serial,lockdir,request,fd,*environment=sys.argv[1:]
environment=environment[0] if environment else "sandbox"
pin=read_pin_fd(int(fd))
p=ProtectedKeys(module,bytes.fromhex(serial),environment,lockdir,lambda:pin)
res=p.generate(Scope(environment,'egs-test-01'),request)
print(res['handle'],hashlib.sha256(res['spki']).hexdigest())
