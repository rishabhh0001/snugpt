"""Replay a trusted GitHub crawl artifact into the existing Neon corpus."""
import argparse
import json
from collections import defaultdict
from pathlib import Path

from expand_neon_knowledge import baseline, fingerprint, normalize, record_count
from langchain_core.documents import Document
from app.rag.neon_store import ingest


def load_chunks(path):
    sources = defaultdict(list)
    with path.open(encoding="utf-8") as stream:
        for line_number, line in enumerate(stream, 1):
            row = json.loads(line)
            meta = row["metadata"]
            source = meta["source"]
            content = row["content"]
            if (source != normalize(source) or not source or not isinstance(content, str)
                    or not 50 <= len(content.strip()) <= 750 or "\x00" in content
                    or not isinstance(meta.get("title"), str)
                    or meta.get("source_type") not in {"community", "university"}):
                raise ValueError(f"Invalid crawl record at line {line_number}")
            sources[source].append(Document(page_content=content, metadata=meta))
    if not sources:
        raise ValueError("Empty crawl export")
    return sources


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path)
    sources = load_chunks(parser.parse_args().export)
    before, known = baseline()
    print(f"records_before={before}", flush=True)
    try:
        for url, docs in sources.items():
            unique = {fingerprint(doc.page_content): doc for doc in docs}
            pending = [doc for key, doc in unique.items() if key not in known]
            written = ingest(pending) if pending else 0
            known.update(unique)
            print(f"source={url} candidates={len(docs)} inserted={written}", flush=True)
    finally:
        print(f"records_after={record_count()}", flush=True)


if __name__ == "__main__":
    main()
