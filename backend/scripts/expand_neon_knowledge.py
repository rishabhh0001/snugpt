"""Crawl public campus resources and incrementally ingest into Neon only."""
import argparse
import hashlib
import io
import os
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
    p = urlsplit(url)
    if p.scheme != "https" or p.hostname not in HOSTS or p.username or p.password or p.port:
        return None
    if any(x in p.path.lower() for x in ("login", "logout", "signin", "register", "student-record", "calculator", "/archive", "/admin", "/events")):
        return None
    if p.path.lower().endswith((".png", ".jpg", ".jpeg", ".gif", ".svg", ".zip", ".mp4", ".css", ".js", ".woff2", ".xlsx")):
        return None
    query = p.query if p.hostname == "wiki.snu.edu.in" and p.query.startswith("title=") and "&" not in p.query else ""
    return urlunsplit((p.scheme, p.netloc, p.path or "/", query, ""))

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=1000)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.limit <= 10000:
        parser.error("limit must be between 1 and 10000")
    if not args.dry_run:
        from app.rag.neon_store import initialize, ingest
        initialize()
    session = requests.Session()
    session.headers["User-Agent"] = AGENT
    robots = {}
    queue = deque(SEEDS)
    seen, hashes = set(), set()
    splitter = RecursiveCharacterTextSplitter(chunk_size=750, chunk_overlap=100)
    saved = failed = skipped = 0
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
        if not url or url in seen:
            continue
        seen.add(url)
        try:
            if not allowed(url):
                skipped += 1
                continue
            time.sleep(1)
            with session.get(url, timeout=(10, 40), stream=True, allow_redirects=False) as response:
                if response.is_redirect:
                    queue.appendleft(urljoin(url, response.headers.get("Location", "")))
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
                for link in soup.find_all("a", href=True):
                    target = normalize(urljoin(url, link["href"]))
                    if target and target not in seen:
                        queue.append(target)
                title = soup.title.get_text(" ", strip=True) if soup.title else url
                for tag in soup(["script", "style", "nav", "footer", "header", "form", "noscript", "aside"]):
                    tag.decompose()
                body = (soup.find("main") or soup.find("article") or soup.body or soup).get_text("\n", strip=True)
                if len(body) >= 100:
                    docs.append(Document(page_content=body, metadata={**meta, "title": title}))
            chunks = []
            for doc in splitter.split_documents(docs):
                key = hashlib.sha256(" ".join(doc.page_content.split()).encode()).hexdigest()
                if key not in hashes and len(doc.page_content.strip()) >= 50:
                    hashes.add(key)
                    chunks.append(doc)
            if chunks:
                if not args.dry_run:
                    ingest(chunks)
                saved += len(chunks)
                print(f"{len(seen)} visited; {saved} chunks processed; {url}", flush=True)
        except Exception as exc:
            failed += 1
            print(f"Failed: {url} ({type(exc).__name__})", flush=True)
    print(f"Visited={len(seen)} chunks_processed={saved} skipped={skipped} failed={failed} pending={len(queue)} dry_run={args.dry_run}")
    if failed or not saved:
        sys.exit(1)

if __name__ == "__main__":
    main()
