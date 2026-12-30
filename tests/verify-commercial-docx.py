
"""Validate generated purchase order and quotation DOCX packages without Word."""
import sys, zipfile, pathlib, xml.etree.ElementTree as ET, posixpath, subprocess, re
out=pathlib.Path(sys.argv[1])
rendered=pathlib.Path(sys.argv[2]) if len(sys.argv)>2 else None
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
        assert body.find(W+'sectPr').find(W+'pgSz').get(W+'w')=='11906'
        assert body.find(W+'sectPr').find(W+'pgSz').get(W+'h')=='16838'
        txt=lambda el:' '.join(t.text or '' for t in el.iter(W+'t'))
        alltext=txt(body)
        assert not list(body.iter(W+'pageBreakBefore')), (f, 'Forced page break')
        assert list(x.iter(W+'tblHeader')) and list(x.iter(W+'cantSplit'))
        if f.name.startswith('po-'):
            assert not list(body.iter(WP+'anchor'))
            assert any(img.get(R+'embed')=='rIdImg1' for img in body.iter(A+'blip'))
            assert z.read('word/media/letterhead.png').startswith(b'\x89PNG\r\n\x1a\n')
            if f.name=='po-short-rich.docx':
                assert any(img.get(R+'embed')=='rIdApproval0' for img in body.iter(A+'blip'))
                assert 'word/media/purchase-signature.png' in names
            assert 'STANDARD TERMS AND CONDITIONS' in alltext and 'Annexure 1' in alltext
            assert 'Sample Signer' in alltext and 'Special condition sample retained.' in alltext
            assert ('TOTAL (excl. VAT)' if 'no-vat' in f.name else 'GRAND TOTAL (incl. VAT)') in alltext
            assert ('Inspect at site.' if 'short' in f.name else 'Governing Law and Dispute Resolution') in alltext
            assert 'معدات ثقيلة للاختبار' in alltext and list(x.iter(W+'rtl'))
            count={'po-short-annex':1,'po-short-rich':3,'po-standard':3,'po-many-items':80,'po-custom-no-vat':4}[f.stem]
            for i in range(1,count+1):
                assert alltext.count(f'PO test item {i:03}')==1
        else:
            head=ET.fromstring(z.read('word/header1.xml'))
            foot=ET.fromstring(z.read('word/footer1.xml'))
            assert list(head.iter(WP+'anchor')) and list(foot.iter(WP+'anchor'))
            assert {'word/media/head.jpg','word/media/mark.jpg','word/media/foot.jpg'} <= names
            assert list(body.iter(WP+'inline')) # SAR glyphs, distinct from header/footer
            assert 'Terms and conditions' in alltext
            assert 'PRICE SCHEDULE / SCOPE OF SUPPLY' not in alltext
            assert 'TEST QUOTATION SUBJECT' not in alltext and 'SUBJECT:' not in alltext
            assert 'This is a system generated quotation' not in txt(foot)
            assert 'Approved by' in alltext and 'Prepared by' in alltext
            assert 'Grand total (incl. VAT)' in alltext or f.name=='equipment-ten.docx'
        print('PASS DOCX '+f.name+': XML, relationships, letterhead, A4, repeated headers, data, no forced breaks')
    if rendered:
        pdf=rendered/(f.stem+'.pdf')
        info=subprocess.check_output(['pdfinfo',str(pdf)],text=True)
        pages=int(re.search(r'^Pages:\s+(\d+)',info,re.M)[1])
        assert re.search(r'Page size:\s+595(?:\.\d+)? x 841(?:\.\d+)? pts \(A4\)',info),info
        contents=subprocess.check_output(['pdftotext','-layout',str(pdf),'-'],text=True).split('\f')[:pages]
        norm=lambda x:re.sub(r'\s+','',x).lower()
        allpdf=norm(' '.join(contents))
        if f.stem in {'po-short-annex','po-short-rich','equipment-single','equipment-short','equipment-five'}:
            assert pages==1,(f,pages)
        if f.stem in {'po-many-items','equipment-many-items','po-custom-no-vat'}:
            assert pages>1,(f,pages)
        if f.name.startswith('po-'):
            for i in range(1,count+1):
                assert allpdf.count(norm(f'PO test item {i:03}'))==1,(f,i)
            assert norm('Sample Signer') in allpdf
            assert norm('Annexure 1') in allpdf
        else:
            last=norm(contents[-1])
            assert norm('Terms and conditions') in last and norm('Prepared by') in last and norm('Approved by') in last,(f,'orphaned approval')
        print('PASS rendered '+f.name+': '+str(pages)+' A4 pages, complete content and sign-off')
