"""Read-only official download identity check. No authentication, redirects,
credentials or SDK execution. Only the exact observed official linked
SharePoint archive may be downloaded into a temporary file."""
import datetime
import hashlib
import json
import tempfile
import urllib.error
import urllib.request
from urllib.parse import urljoin
import zipfile

# The authority's public SDK page links to this sharing link, which was
# independently observed redirecting to ARCHIVE_URL on 29 December 2026.
LINK = "https://sadzit.sharepoint.com/%3Au%3A/g/EfjCGimzSjNPpVrWgn4f-mgBZ55D3EtCizFD7E8caZ4Kcg?download=1&e=gfOEcw"
ARCHIVE_URL = "https://sadzit.sharepoint.com/ZATCA%20Library/zatca-envoice-sdk-203.zip?ga=1"
KNOWN_SHA = "1a7df6d91fd34968ad59a97087f637f56504fdf92c42050916b838be20fc5ae3"
MAX_BYTES = 100 * 1024 * 1024

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None

def request(opener, url, method):
    if url not in (LINK, ARCHIVE_URL) or method not in ("HEAD", "GET"):
        raise ValueError("Unapproved fixed public SDK target")
    return opener.open(urllib.request.Request(url, method=method,
        headers={"User-Agent": "Sumou-ERP-public-SDK-identity-check/1.0",
                 "Accept": "application/zip, application/octet-stream, */*"}), timeout=15)

def main():
    opener = urllib.request.build_opener(NoRedirect)
    result = {"purpose": "PUBLIC_SDK_ARCHIVE_IDENTITY_ONLY",
              "checkedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
              "executedSdk": False, "officialComplianceVerified": False}
    try:
        with request(opener, LINK, "HEAD") as res:
            result["sharingLinkStatus"] = res.status
    except urllib.error.HTTPError as err:
        result["sharingLinkStatus"] = err.code
        result["expectedRedirect"] = urljoin(LINK, err.headers.get("Location", "")) == ARCHIVE_URL
        err.close()
    except Exception:
        result["sharingLinkStatus"] = None
    if not result.get("expectedRedirect"):
        result["archiveIdentity"] = "UNVERIFIED_PUBLISHED_LINK_CHANGED_OR_UNAVAILABLE"
        return result
    try:
        with request(opener, ARCHIVE_URL, "HEAD") as res:
            result["archiveHeadStatus"] = res.status
            length = res.headers.get("Content-Length")
            if res.status != 200 or not length or not length.isdigit() or not (0 < int(length) <= MAX_BYTES):
                result["archiveIdentity"] = "UNVERIFIED_BOUNDED_DOWNLOAD_UNAVAILABLE"
                return result
        with request(opener, ARCHIVE_URL, "GET") as res, tempfile.TemporaryFile() as archive:
            if res.status != 200:
                result["archiveIdentity"] = "UNVERIFIED_DOWNLOAD_UNAVAILABLE"
                return result
            sha = hashlib.sha256()
            total = 0
            while True:
                data = res.read(65536)
                if not data:
                    break
                total += len(data)
                if total > MAX_BYTES:
                    result["archiveIdentity"] = "UNVERIFIED_SIZE_LIMIT"
                    return result
                sha.update(data)
                archive.write(data)
            if total != int(length):
                result["archiveIdentity"] = "UNVERIFIED_LENGTH_MISMATCH"
                return result
            result.update(archiveBytes=total, archiveSha256=sha.hexdigest())
            archive.seek(0)
            if not zipfile.is_zipfile(archive):
                result["archiveIdentity"] = "UNVERIFIED_NOT_A_ZIP"
                return result
            with zipfile.ZipFile(archive) as z:
                # Read catalog only; no extraction/execution of untrusted files.
                entries = z.infolist()
                result["archiveEntries"] = len(entries)
            result["archiveIdentity"] = ("MATCH_PREVIOUSLY_SUPPLIED_SDK_3_0_8"
                if sha.hexdigest() == KNOWN_SHA else "DIFFERENT_ARCHIVE_REQUIRES_INDEPENDENT_VERSION_REVIEW")
    except urllib.error.HTTPError as err:
        result["archiveHttpStatus"] = err.code
        result["archiveIdentity"] = "UNVERIFIED_HTTP_ACCESS_BLOCKED"
        err.close()
    except Exception:
        result["archiveIdentity"] = "UNVERIFIED_TRANSPORT_OR_FORMAT_ERROR"
    return result

if __name__ == "__main__":
    print(json.dumps(main(), indent=2))
