"""Crawl public campus resources and incrementally ingest into Neon only."""
import argparse
import hashlib
import json
import io
import os
import re
from contextlib import closing
import sys
import time
from collections import deque
from urllib.parse import urljoin, urlsplit, urlunsplit
from urllib.robotparser import RobotFileParser
from pathlib import Path

import requests
from bs4 import BeautifulSoup
from pypdf import PdfReader
from dotenv import load_dotenv
from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
load_dotenv()
os.environ["VECTOR_BACKEND"] = "neon"

SEEDS = [
    "https://snu.edu.in/home/mandatory-disclosure/student-policies/",
    "https://snu.edu.in/student-life/",
    "https://snu.edu.in/site/assets/files/24802/shivnadaruniversity_delhincr_ugbrochure_26_27.pdf",
    "https://snu.edu.in/site/assets/files/6905/prospectus_electrical_and_computer_engineering_program_compressed.pdf",
    "https://snu.edu.in/site/assets/files/21692/prospectus_ece_ug_2025_2029.pdf",
    "https://rslookup.abs.moe/documents",
    "https://snu.edu.in/site/assets/files/16490/student_handbook_5_8_2025.pdf",
    "https://snulinks.snu.edu.in/snuPolicies/students/UG_Handbook_2024_final.pdf",
    "https://snu.edu.in/site/assets/files/11150/ug_handbook.pdf",
    "https://snu.edu.in/", "https://snu.edu.in/academics",
    "https://snu.edu.in/campus-life", "https://snu.edu.in/home/mandatory-disclosure",
    "https://snu.edu.in/schools", "https://snu.edu.in/research",
    "https://snuadmissions.com/", "https://rslookup.abs.moe/",
    "https://snulinks.snu.edu.in/application/student-policy",
    "https://wiki.snu.edu.in/index.php?title=Main_Page",
]
HOSTS = {"snu.edu.in", "www.snu.edu.in", "snuadmissions.com",
         "www.snuadmissions.com", "rslookup.abs.moe",
         "snulinks.snu.edu.in", "wiki.snu.edu.in"}
AGENT = "SNUGPT-PublicKnowledgeBot"
MAX_BYTES = 25 * 1024 * 1024

def normalize(url):
    try:
        p = urlsplit(url)
        port = p.port
    except ValueError:
        return None
    if p.scheme != "https" or p.hostname not in HOSTS or p.username or p.password or port:
        return None
    if "@" in p.path or p.path.lower().startswith(("/cdn-cgi/", "/processwire/")):
        return None
    if any(x in p.path.lower() for x in ("login", "logout", "signin", "register", "student-record", "calculator", "/archive", "/admin", "/events")):
        return None
    if p.path.lower().endswith((".png", ".jpg", ".jpeg", ".gif", ".svg", ".zip", ".mp4", ".css", ".js", ".woff2", ".xlsx")):
        return None
    query = p.query if p.hostname == "wiki.snu.edu.in" and p.query.startswith("title=") and "&" not in p.query else ""
    return urlunsplit((p.scheme, p.netloc, p.path or "/", query, ""))

def baseline():
    from app.rag.neon_store import connect, EMBEDDING_VERSION
    with closing(connect()) as db, db.cursor() as cur:
        cur.execute("SELECT count(*) FROM snugpt_chunks")
        before = cur.fetchone()[0]
        cur.execute("""SELECT encode(sha256(convert_to(
            btrim(regexp_replace(content, '[[:space:]]+', ' ', 'g')), 'UTF8')), 'hex')
            FROM snugpt_chunks WHERE metadata->>'embedding_version' = %s""", (EMBEDDING_VERSION,))
        return before, {row[0] for row in cur}


def record_count():
    from app.rag.neon_store import connect
    with closing(connect()) as db, db.cursor() as cur:
        cur.execute("SELECT count(*) FROM snugpt_chunks")
        return cur.fetchone()[0]


def fingerprint(text):
    return hashlib.sha256(" ".join(text.split()).encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=1000)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--export", type=Path, help="Write extracted chunks to a new JSONL file")
    args = parser.parse_args()
    if not 1 <= args.limit <= 10000:
        parser.error("limit must be between 1 and 10000")
    hashes = set()
    if not args.dry_run:
        from app.rag.neon_store import initialize, ingest
        initialize()
        before, hashes = baseline()
        print(f"records_before={before}", flush=True)
    if args.export:
        args.export.touch(exist_ok=False)
    session = requests.Session()
    session.headers["User-Agent"] = AGENT
    robots = {}
    queue = deque(SEEDS)
    seen = set()
    queued = set(SEEDS)
    splitter = RecursiveCharacterTextSplitter(chunk_size=750, chunk_overlap=100)
    saved = failed = skipped = inserted = extracted = 0
    def allowed(url):
        p = urlsplit(url)
        root = f"{p.scheme}://{p.netloc}"
        if root not in robots:
            rp = RobotFileParser()
            try:
                response = session.get(root + "/robots.txt", timeout=15, allow_redirects=False)
                if response.status_code == 404:
                    rp.parse([])
                elif response.status_code == 200:
                    rp.parse(response.text.splitlines())
                else:
                    rp.parse(["User-agent: *", "Disallow: /"])
            except requests.RequestException:
                rp.parse(["User-agent: *", "Disallow: /"])
            robots[root] = rp
        return robots[root].can_fetch(AGENT, url)
    while queue and len(seen) < args.limit:
        url = normalize(queue.popleft())
        queued.discard(url)
        if not url or url in seen:
            continue
        seen.add(url)
        try:
            if not allowed(url):
                print(f"Skipped robots: {url}", flush=True)
                skipped += 1
                continue
            time.sleep(1)
            with session.get(url, timeout=(10, 40), stream=True, allow_redirects=False) as response:
                if response.is_redirect:
                    target = normalize(urljoin(url, response.headers.get("Location", "")))
                    if target and target not in seen and target not in queued:
                        queue.appendleft(target)
                        queued.add(target)
                    continue
                response.raise_for_status()
                mime = response.headers.get("Content-Type", "").lower()
                if "html" not in mime and "pdf" not in mime and not url.lower().endswith(".pdf"):
                    continue
                data = bytearray()
                for part in response.iter_content(65536):
                    data.extend(part)
                    if len(data) > MAX_BYTES:
                        raise ValueError("document exceeds size limit")
            source_type = "community" if urlsplit(url).hostname == "rslookup.abs.moe" else "university"
            docs = []
            meta = {"source": url, "source_type": source_type}
            if data[:5] == b"%PDF-":
                reader = PdfReader(io.BytesIO(data))
                title = str((reader.metadata or {}).get("/Title") or url.rsplit("/", 1)[-1])
                for i, page in enumerate(reader.pages):
                    body = (page.extract_text() or "").strip()
                    if body:
                        docs.append(Document(page_content=body, metadata={**meta, "title": title, "page": i+1}))
            else:
                soup = BeautifulSoup(bytes(data), "html.parser")
                if urlsplit(url).hostname == "rslookup.abs.moe" and not soup.find("main") and len(soup.get_text(" ", strip=True)) < 150:
                    from playwright.sync_api import sync_playwright
                    with sync_playwright() as pw:
                        browser = pw.chromium.launch(env={"PATH": os.environ.get("PATH", ""), "HOME": os.path.expanduser("~")})
                        page = browser.new_page(user_agent=AGENT, service_workers="block")
                        def route_request(route):
                            target = urlsplit(route.request.url)
                            if target.scheme == "https" and target.netloc == "rslookup.abs.moe" and route.request.method == "GET" and allowed(route.request.url):
                                route.continue_()
                            else:
                                route.abort()
                        page.route("**/*", route_request)
                        page.goto(url, wait_until="networkidle", timeout=25000)
                        soup = BeautifulSoup(page.content(), "html.parser")
                        browser.close()
                for link in soup.find_all("a", href=True):
                    target = normalize(urljoin(url, link["href"]))
                    if target and target not in seen and target not in queued:
                        queue.append(target)
                        queued.add(target)
                title = soup.title.get_text(" ", strip=True) if soup.title else url
                for tag in soup(["script", "style", "nav", "footer", "header", "form", "noscript", "aside"]):
                    tag.decompose()
                body = (soup.find("main") or soup.find("article") or soup.body or soup).get_text("\n", strip=True)
                if len(body) >= 100 and not re.search(r"sign in|log in|single sign.on|access denied", title, re.I):
                    docs.append(Document(page_content=body, metadata={**meta, "title": title}))
            extracted += len(docs)
            chunks = []
            page_hashes = set()
            for doc in splitter.split_documents(docs):
                doc.page_content = doc.page_content.replace("\x00", "").strip()
                key = fingerprint(doc.page_content)
                if key not in hashes and key not in page_hashes and len(doc.page_content.strip()) >= 50:
                    page_hashes.add(key)
                    subject = (title + " " + urlsplit(url).path).lower()
                    doc.metadata["category"] = next((label for label, pattern in (
                        ("handbook", "handbook"), ("academic policy", "polic|grading|attendance"),
                        ("courses", "course|curricul|catalog|prospectus"), ("admissions", "admission"),
                    ) if re.search(pattern, subject)), "campus resources")
                    chunks.append(doc)
            if chunks:
                if not args.dry_run:
                    written = ingest(chunks)
                    inserted += written
                    print(f"source={url} chunks={len(chunks)} inserted={written}", flush=True)
                hashes.update(page_hashes)
                if args.export:
                    with args.export.open("a", encoding="utf-8") as output:
                        for doc in chunks:
                            print(json.dumps({"content": doc.page_content, "metadata": doc.metadata}, ensure_ascii=False), file=output)
                saved += len(chunks)
                print(f"{len(seen)} visited; {saved} chunks processed; {url}", flush=True)
        except Exception as exc:
            failed += 1
            status = getattr(getattr(exc, "response", None), "status_code", None)
            reason = f"HTTP {status}" if status is not None else type(exc).__name__
            print(f"Failed: {url} ({reason})", flush=True)
    print(f"Visited={len(seen)} chunks_processed={saved} skipped={skipped} failed={failed} pending={len(queue)} dry_run={args.dry_run}")
    if not args.dry_run:
        print(f"records_after={record_count()} inserts_from_completed_sources={inserted}", flush=True)
        from app.rag.neon_store import search
        probes = [
            ("What is the course title for ECE103?", "digital electronics", "snu.edu.in"),
            ("Does SNU accept the College Board SAT for admission?", "sat", "snuadmissions.com"),
        ]
        for question, answer, domain in probes:
            hits = search(question, 5)
            matched = False
            for rank, hit in enumerate(hits, 1):
                source = str(hit.metadata.get("source", ""))
                host = urlsplit(source).hostname or ""
                if (host == domain or host.endswith("." + domain)) and answer in hit.page_content.casefold():
                    print(f"retrieval_hit rank={rank} source={source} page={hit.metadata.get('page')} question={question}")
                    matched = True
                    break
            if not matched:
                print(f"retrieval_miss question={question}")
                failed += 1
    if failed or not extracted:
        sys.exit(1)

if __name__ == "__main__":
    main()
