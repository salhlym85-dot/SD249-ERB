"""Test actual minimal offline runtime bundle with copied synthetic executable."""
import os
from pathlib import Path
from simulation_standard_runtime import Runtime,_json
from simulation_compliance_probe import SHA
from simulation_operator_cli import OperatorError

def refuse(fn):
    try:fn()
    except OperatorError:return
    raise AssertionError('expected denial')

def main():
    root=Path(os.environ['SUMOU_STANDARD_TEST_RUNTIME'])
    node=Path(os.environ['SUMOU_STANDARD_TEST_NODE'])
    manifest_sha=os.environ['SUMOU_STANDARD_TEST_MANIFEST_SHA']
    node_sha=os.environ['SUMOU_STANDARD_TEST_NODE_SHA']
    version=os.environ['SUMOU_STANDARD_TEST_NODE_VERSION']
    rt=Runtime(root,manifest_sha,node,node_sha,version,isolated_test=True)
    seller={'name':'Synthetic Company','vatNo':'300000000000003','idScheme':'700','idNumber':'7000000001','street':'Imaginary Street','building':'1234','additional':'1234','district':'Imaginary District','city':'Riyadh','postal':'12345','region':'Riyadh','country':'SA'}
    profile={'organizationName':seller['name'],'organizationIdentifier':seller['vatNo'],'country':'SA','functionality':'1000'}
    digest=SHA(_json(seller));candidate=rt.generate(seller,profile,digest)
    assert rt.verify(candidate,seller,profile,digest)
    refuse(lambda:rt.generate({**seller,'vatNo':'300000000000013'},profile,digest))
    refuse(lambda:rt.generate({**seller,'street':'Changed address'},profile,digest))
    refuse(lambda:Runtime(root,'f'*64,node,node_sha,version,isolated_test=True))
    refuse(lambda:Runtime(root,manifest_sha,node,'f'*64,version,isolated_test=True))
    refuse(lambda:Runtime(root,manifest_sha,node,node_sha,'v22.12.0',isolated_test=True))
    bad=root/'unexpected-fixture-file'
    assert not bad.exists();bad.write_text('unexpected')
    try:refuse(lambda:rt.verify(candidate,seller,profile,digest))
    finally:bad.unlink()
    print('PASS isolated hashed runtime bundle actual offline Node XML generation/reverification; wrong seller/VAT/address, manifest/binary digest mismatch, old Node and unexpected files denied')
if __name__=='__main__':main()
