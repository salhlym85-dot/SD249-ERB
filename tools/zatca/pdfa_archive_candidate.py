#!/usr/bin/env python3
"""ISOLATED PROOF ONLY. Does not validate a ZATCA clearance response or PAdES.
A production wrapper must source the PDF from an authorized renderer and the
exact XML/QR hashes from authoritative immutable cleared response storage.
"""
from pathlib import Path
from datetime import datetime, timezone
import hashlib,hmac,json,os,re,subprocess,sys,tempfile
import pikepdf
from pikepdf import Pdf,AttachedFileSpec,Name,pdfa

def sha(b):
    return hashlib.sha256(b).hexdigest()

def require(condition,message):
    if not condition: raise ValueError(message)

def archive_candidate(*,source_pdf,source_xml,expected_xml_digest,expected_pages,verapdf,destination):
    src=Path(source_pdf).resolve(strict=True); xml=Path(source_xml).resolve(strict=True)
    out=Path(destination).absolute(); validator=Path(verapdf).resolve(strict=True)
    require(out.resolve() not in (src,xml),'Output path must not overwrite source files')
    require(re.fullmatch(r'[0-9a-f]{64}',expected_xml_digest) is not None,'Missing exact trusted XML digest')
    require(src.stat().st_size<=64*1024*1024 and 0<xml.stat().st_size<=16*1024*1024,'Oversized/empty input')
    require(isinstance(expected_pages,int) and 1<=expected_pages<=500,'Expected page count outside proof limits')
    data=xml.read_bytes()
    require(hmac.compare_digest(sha(data),expected_xml_digest),'Authoritative XML digest mismatch')
    # Do not edit or parse/reserialize the XML to embed it.
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.pdftest-',dir=out.parent) as d:
        tmp=Path(d)/'candidate.pdf'
        with Pdf.open(src) as pdf:
            require(not pdf.is_encrypted and not pdf.attachments,'Input must be a clean unencrypted renderer PDF')
            require(not pdf.Root.get('/AF'),'Input must not contain pre-existing associated files')
            require(len(pdf.pages)==expected_pages,'Input page count mismatch')
            filename='synthetic-invoice.xml'
            now=datetime.now(timezone.utc).strftime('D:%Y%m%d%H%M%SZ')
            pdf.attachments[filename]=AttachedFileSpec(pdf,data,filename=filename,description='Synthetic test only - not cleared',mime_type='application/xml',creation_date=now,mod_date=now,relationship=Name.Alternative)
            pdfa.prepare(pdf,'3b')
            preflight=pdfa.check(pdf,'3b')
            # pikepdf is a conservative allowlist, not independent certification. Unknown constructs
            # may be conformant, but any known violation fails, and veraPDF must approve final bytes.
            require(not preflight.violations,'Structural preflight found actual PDF/A violations: '+preflight.summary())
            pdf.save(tmp,**pdfa.resolve_save_kwargs('3b'))
        with Pdf.open(tmp) as pdf:
            require(len(pdf.pages)==expected_pages,'Archive changed page count')
            require(set(pdf.attachments.keys())=={filename},'Unexpected embedded file list')
            require(len(pdf.Root.AF)==1,'Missing/extra associated files')
            fs=pdf.Root.AF[0]
            require(fs.AFRelationship==Name.Alternative and fs.EF.F.Subtype==Name('/application/xml'),'Invalid attachment relationship or MIME')
            require(fs.EF.F.read_bytes()==data and pdf.attachments[filename].get_file().read_bytes()==data,'Embedded XML changed')
            md=pdf.open_metadata()
            require(md.get('pdfaid:part')=='3' and md.get('pdfaid:conformance')=='B','Expected PDF/A-3b XMP absent')
        # A metadata claim is NOT a conformance verdict; require independent validation of the exact bytes.
        cp=subprocess.run([str(validator),'--format','json','--flavour','3b',str(tmp)],capture_output=True,timeout=120,check=False)
        try:
            report=json.loads(cp.stdout)['report']
            jobs=report['jobs']; require(len(jobs)==1,'Expected one veraPDF job')
            v=jobs[0]['validationResult']; require(len(v)==1,'Expected one veraPDF validation')
            v=v[0]; detail=v['details']; summary=report['batchSummary']
            ok=(cp.returncode==0 and v['profileName']=='PDF/A-3b validation profile' and v['compliant'] is True and detail['failedRules']==detail['failedChecks']==0
                and summary['totalJobs']==1 and summary['failedParsingJobs']==summary['failedEncryptedJobs']==summary['outOfMemory']==summary['veraExceptions']==0
                and summary['validationSummary']['compliantPdfaCount']==1 and summary['validationSummary']['failedJobCount']==0)
        except (KeyError,IndexError,TypeError,json.JSONDecodeError,ValueError) as error:
            raise ValueError('Invalid/incomplete veraPDF evidence') from error
        require(ok,'Independent veraPDF rejected exact PDF bytes')
        digest=sha(tmp.read_bytes())
        # Publish candidate file atomically only after successful XML binding and conformance.
        os.replace(tmp,out)
        return {'status':'SYNTHETIC_RESEARCH_PDFA3B_VALIDATED_NOT_ZATCA_CLEARED','pdfSha256':digest,'xmlSha256':expected_xml_digest,'pages':expected_pages,'pikepdfVersion':pikepdf.__version__,'pikepdfPreflight':preflight.verdict,'veraPDFVersion':report['buildInformation']['releaseDetails'][0]['version'],'profile':v['profileName'],'passedChecks':detail['passedChecks'],'failedChecks':0,'report':report}

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--synthetic-only',action='store_true',required=True)
    parser.add_argument('--pdf',required=True);parser.add_argument('--xml',required=True)
    parser.add_argument('--sha256',required=True);parser.add_argument('--pages',required=True,type=int)
    parser.add_argument('--verapdf',required=True);parser.add_argument('--output',required=True)
    args=parser.parse_args()
    result=archive_candidate(source_pdf=args.pdf,source_xml=args.xml,expected_xml_digest=args.sha256,expected_pages=args.pages,verapdf=args.verapdf,destination=args.output)
    print(json.dumps(result))
