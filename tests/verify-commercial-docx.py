
"""Validate generated purchase order and quotation DOCX packages without Word."""
import sys, zipfile, pathlib, xml.etree.ElementTree as ET, posixpath
out=pathlib.Path(sys.argv[1])
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
REL='{http://schemas.openxmlformats.org/package/2006/relationships}'
R='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
WP='{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}'
A='{http://schemas.openxmlformats.org/drawingml/2006/main}'
files=sorted(out.glob('*.docx'))
assert len(files)>=6, 'Expected six test documents'
for f in files:
    with zipfile.ZipFile(f) as z:
        assert z.testzip() is None
        names=set(z.namelist())
        for n in names:
            if n.endswith(('.xml','.rels')):
                ET.fromstring(z.read(n))
        for n in names:
            if n.endswith('.rels'):
                folder=posixpath.dirname(posixpath.dirname(n))
                for rel in ET.fromstring(z.read(n)):
                    if rel.get('TargetMode')=='External': continue
                    target=posixpath.normpath(posixpath.join(folder,rel.get('Target')))
                    assert target in names, (f,n,target)
        x=ET.fromstring(z.read('word/document.xml'))
        body=x.find(W+'body')
        assert len(list(body.iter(WP+'inline')))==1
        assert not list(body.iter(WP+'anchor'))
        img=list(body.iter(A+'blip'))[0]
        assert img.get(R+'embed')=='rIdImg1'
        assert z.read('word/media/letterhead.png').startswith(b'\x89PNG\r\n\x1a\n')
        assert body.find(W+'sectPr').find(W+'pgSz').get(W+'w')=='11906'
        assert body.find(W+'sectPr').find(W+'pgSz').get(W+'h')=='16838'
        txt=lambda el:' '.join(t.text or '' for t in el.iter(W+'t'))
        alltext=txt(body)
        breaks=[txt(p) for p in body.findall(W+'p') if p.find(W+'pPr/'+W+'pageBreakBefore') is not None]
        assert list(x.iter(W+'tblHeader')) and list(x.iter(W+'cantSplit'))
        if f.name.startswith('po-'):
            assert any('STANDARD TERMS AND CONDITIONS' in t for t in breaks)
            assert any('Annexure 1' in t for t in breaks)
            assert 'Governing Law and Dispute Resolution' in alltext
            assert 'Sample Signer' in alltext and 'Special condition sample retained.' in alltext
            assert ('TOTAL (excl. VAT)' if 'no-vat' in f.name else 'GRAND TOTAL (incl. VAT)') in alltext
            assert 'معدات ثقيلة للاختبار' in alltext
            assert list(x.iter(W+'rtl'))
        else:
            assert not breaks,breaks
            groups=[r for r in body.iter(W+'tr') if r.find(W+'trPr/'+W+'cantSplit') is not None and 'TERMS & CONDITIONS' in txt(r) and 'PREPARED BY' in txt(r) and 'APPROVED BY' in txt(r)]
            assert len(groups)==1,'Terms and signatures must be one non-splitting row'
            assert 'PRICE SCHEDULE / SCOPE OF SUPPLY' not in alltext
            assert 'TEST QUOTATION SUBJECT' not in alltext and 'SUBJECT:' not in alltext
            assert 'This is a system generated quotation' not in z.read('word/footer1.xml').decode()
            assert 'This is a system generated quotation' not in z.read('word/footer2.xml').decode()
            assert 'APPROVED BY' in alltext and 'PREPARED BY' in alltext
            assert 'GRAND TOTAL (incl. VAT)' in alltext or f.name=='equipment-ten.docx'
        print('PASS DOCX '+f.name+': XML, relationships, inline letterhead, A4, repeated headers, data, page breaks')
