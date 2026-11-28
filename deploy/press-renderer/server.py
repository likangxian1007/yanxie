"""Convert one private manuscript at a time, over a local socket in a networkless container."""
import base64
import binascii
import html
import io
import json
import os
import re
import resource
import shutil
import signal
import socketserver
import subprocess
import tempfile
import zipfile
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import unquote
from xml.etree import ElementTree

import fitz

MIB = 1024 * 1024
MAX_PACKET = 12 * MIB
MAX_PAGES = 250
SOCKET = "/run/press/render.sock"


class Invalid(ValueError):
    pass


def limits():
    os.setsid()
    resource.setrlimit(resource.RLIMIT_FSIZE, (72 * MIB, 72 * MIB))
    resource.setrlimit(resource.RLIMIT_CPU, (36, 40))
    resource.setrlimit(resource.RLIMIT_NOFILE, (256, 256))


def run(argv, cwd):
    env = {"PATH": "/usr/bin:/bin", "HOME": str(cwd), "TMPDIR": str(cwd), "LANG": "C.UTF-8",
           "openin_any": "p", "openout_any": "p", "shell_escape": "f"}
    proc = subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=limits)
    try:
        if proc.wait(timeout=45) != 0:
            raise Invalid("The source could not be typeset. Check the file and its local dependencies.")
    except subprocess.TimeoutExpired:
        os.killpg(proc.pid, signal.SIGKILL)
        proc.wait()
        raise Invalid("Typesetting timed out. Simplify the source or replace the file.") from None


def archive(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        entries = z.infolist()
        if len(entries) > 800 or sum(f.file_size for f in entries) > 55 * MIB:
            raise Invalid("The uncompressed source is too large.")
        names = set()
        result = {}
        for f in entries:
            name = f.filename
            path = Path(name)
            if (path.is_absolute() or ".." in path.parts or "\\" in name or
                    name in names or f.flag_bits & 1 or f.file_size > 28 * MIB):
                raise Invalid("The archive contains an invalid path, duplicate or protected file.")
            names.add(name)
            if not f.is_dir():
                result[name] = z.read(f)
        return result


def identity(value, authors):
    text = unquote(value).casefold()
    return any(len(a.strip()) >= 2 and a.strip().casefold() in text for a in authors)


def check_docx(files, anonymous, authors):
    if "word/document.xml" not in files or "[Content_Types].xml" not in files:
        raise Invalid("Please upload a valid Word DOCX manuscript.")
    if any("vbaproject" in key.lower() or key.startswith("word/embeddings/") for key in files):
        raise Invalid("Remove macros and embedded applications before uploading the manuscript.")
    for key, raw in files.items():
        if not (key.endswith(".xml") or key.endswith(".rels")):
            continue
        if b"<!DOCTYPE" in raw or b"<!ENTITY" in raw:
            raise Invalid("The document XML cannot be read.")
        if not anonymous:
            continue
        if (key.startswith("word/comments") or key.startswith("word/people") or
                re.search(rb"<w:(ins|del|moveFrom|moveTo)(\s|>)", raw)):
            raise Invalid("Remove tracked changes and comments from the anonymous review file.")
        if key == "docProps/core.xml" and identity(" ".join(ElementTree.fromstring(raw).itertext()), authors):
            raise Invalid("An author is named in the document properties. Remove identifying metadata.")


def office(path):
    dest = path.parent / "pdf"
    dest.mkdir()
    profile = (path.parent / "lo-profile").as_uri()
    run(["soffice", "-env:UserInstallation=" + profile, "--headless", "--norestore",
         "--convert-to", "pdf:calc_pdf_Export" if path.suffix == ".xlsx" else "pdf:writer_pdf_Export", "--outdir", str(dest), str(path)], path.parent)
    output = dest / (path.stem + ".pdf")
    if not output.is_file() or output.stat().st_size > 24 * MIB:
        raise Invalid("The document did not produce a readable PDF.")
    return output.read_bytes()


def typeset_form(directory, title, sections):
    doc = directory / "form.docx"
    def paragraph(value, size, bold=False):
        lines = html.escape(str(value)).splitlines() or [""]
        text = "<w:br/>".join('<w:t xml:space="preserve">' + line + '</w:t>' for line in lines)
        return ('<w:p><w:pPr><w:spacing w:after="100"/></w:pPr><w:r><w:rPr>'
                '<w:rFonts w:ascii="Liberation Serif" w:eastAsia="Noto Serif CJK SC"/>'
                + ('<w:b/>' if bold else '') + '<w:sz w:val="' + str(size)
                + '"/></w:rPr>' + text + '</w:r></w:p>')
    body = [paragraph(title, 34, True)]
    for label, value in sections:
        if value:
            if label:
                body.append(paragraph(label, 24, True))
            # Separate paragraphs allow long data records to flow across pages.
            body.extend(paragraph(line, 21) for line in str(value).splitlines())
    content_ns = 'http://schemas.openxmlformats.org/package/2006/content-types'
    with zipfile.ZipFile(doc, "w", zipfile.ZIP_DEFLATED) as bundle:
        bundle.writestr('[Content_Types].xml', '<Types xmlns="' + content_ns +
            '"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        bundle.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        bundle.writestr('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
            ''.join(body) + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1240" w:bottom="1240" w:left="1240" w:right="1240"/></w:sectPr></w:body></w:document>')
    return office(doc)


def latex(raw, ext, directory):
    files = archive(raw) if ext == ".zip" else {"main.tex": raw}
    permitted = {".tex", ".bib", ".bbl", ".sty", ".cls", ".bst", ".png", ".jpg", ".jpeg", ".pdf", ".txt", ".csv", ".dat"}
    candidates = []
    for name, data in files.items():
        path = directory / name
        if path.suffix.lower() not in permitted:
            raise Invalid("The LaTeX bundle must contain only manuscript sources and figures.")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        if path.suffix.lower() == ".tex" and b"\\documentclass" in data:
            candidates.append(path)
    main = directory / "main.tex"
    if not main.is_file():
        if len(candidates) != 1:
            raise Invalid("Specify one main.tex file in the source bundle.")
        main = candidates[0]
    cwd = main.parent
    cmd = ["pdflatex", "-no-shell-escape", "-interaction=batchmode", "-halt-on-error", "./" + main.name]
    run(cmd, cwd)
    aux = main.with_suffix(".aux")
    if aux.exists() and b"\\bibdata" in aux.read_bytes() and not main.with_suffix(".bbl").exists():
        run(["bibtex", "./" + main.stem], cwd)
    run(cmd, cwd)
    run(cmd, cwd)
    pdf = main.with_suffix(".pdf")
    if not pdf.exists() or pdf.stat().st_size > 24 * MIB:
        raise Invalid("The source did not produce a usable PDF.")
    return pdf.read_bytes()


def read_source(item, directory, anonymous, authors):
    name = item["name"]
    ext = Path(name).suffix.lower()
    if anonymous and identity(name, authors):
        raise Invalid("The name of a review file identifies an author. Rename it before submitting.")
    raw = base64.b64decode(item["data"], validate=True)
    if len(raw) > MAX_PACKET:
        raise Invalid("The source exceeds the file size limit.")
    if ext == ".pdf":
        return raw
    if ext == ".docx":
        check_docx(archive(raw), anonymous, authors)
        path = directory / "manuscript.docx"
        path.write_bytes(raw)
        return office(path)
    if ext == ".tex" or (ext == ".zip" and item["role"] == "main"):
        return latex(raw, ext, directory)
    if ext == ".xlsx":
        files = archive(raw)
        if "xl/workbook.xml" not in files or any("vbaProject" in n or "externalLinks/" in n for n in files):
            raise Invalid("Use an ordinary spreadsheet with embedded values.")
        if anonymous and "docProps/core.xml" in files and identity(
                " ".join(ElementTree.fromstring(files["docProps/core.xml"]).itertext()), authors):
            raise Invalid("Remove identifying spreadsheet properties.")
        path = directory / "records.xlsx"
        path.write_bytes(raw)
        return office(path)
    if ext == ".zip":
        members = archive(raw)
        if anonymous and any(identity(n, authors) for n in members):
            raise Invalid("A file name in the supplement identifies an author.")
        sections = []
        remaining = 48000
        for member, contents in members.items():
            if len(sections) >= 160:
                raise Invalid("Choose up to 160 supplement files or submit a smaller review sample.")
            suffix = Path(member).suffix.lower()
            detail = str(len(contents)) + " bytes"
            if suffix in {".txt", ".md", ".csv", ".tsv", ".py", ".r", ".json"}:
                text = contents[:12000].decode("utf-8", errors="replace")
                take = min(len(text), remaining)
                detail += "\n" + text[:take]
                remaining -= take
                if take < len(text) or len(contents) > 12000:
                    detail += "\n[Excerpt]"
            sections.append((member, detail))
        return typeset_form(directory, name, sections)
    if ext in {".png", ".jpg", ".jpeg"}:
        with fitz.open(stream=raw, filetype=ext[1:]) as image:
            if image[0].rect.get_area() > 50000000:
                raise Invalid("Reduce the dimensions of the image.")
            return image.convert_to_pdf()
    if ext in {".csv", ".tsv", ".txt", ".md"}:
        return typeset_form(directory, name, [("", raw.decode("utf-8-sig"))])
    raise Invalid("Use a PDF, Word document, LaTeX manuscript, image or UTF-8 text table.")


def append_pdf(document, raw, anonymous, authors, manuscript=False):
    with fitz.open(stream=raw, filetype="pdf") as src:
        if src.needs_pass or not src.is_pdf or not src.page_count or src.page_count + len(document) > MAX_PAGES:
            raise Invalid("The submitted PDF is password protected, empty or exceeds the page limit.")
        if anonymous and identity((src.metadata or {}).get("author") or "", authors):
            raise Invalid("An author is named in the PDF properties. Remove identifying metadata.")
        if manuscript and not any(page.get_text().strip() for page in src):
            raise Invalid("The manuscript needs a searchable text layer for page-level review.")
        for page in src:
            if anonymous and any(identity(" ".join(str(v) for v in annot.info.values()), authors)
                                 for annot in (page.annots() or [])):
                raise Invalid("Remove identifying comments from the anonymous review file.")
        document.insert_pdf(src, links=False, annots=False)


def render(payload, tmp):
    result = fitz.open()
    anonymous, authors = payload["anonymous"], payload["identities"]
    ranges = []
    for index, item in enumerate(payload["parts"]):
        directory = tmp / str(index)
        directory.mkdir()
        if "sections" in item:
            raw = typeset_form(directory, item["title"], item["sections"])
        else:
            raw = read_source(item, directory, anonymous, authors)
        first = len(result)
        append_pdf(result, raw, anonymous, authors, item.get("role") == "main")
        ranges.append([first, len(result)])
    if not len(result):
        raise Invalid("Add a manuscript or a complete proposal before building the PDF.")
    pdf = result.tobytes(garbage=4, deflate=True)
    result.close()
    if len(pdf) > MAX_PACKET:
        raise Invalid("The combined PDF exceeds 12 MiB. Compress figures and rebuild.")
    return pdf, ranges


def script_tag(node):
    if isinstance(node, dict) and node.get("t") == "RawInline" and node["c"][0] == "html":
        tag = node["c"][1].strip()
        if tag in ("<sup>", "</sup>", "<sub>", "</sub>"):
            return tag
    return None


def docx_input(node, images):
    """Bind authorized image URLs to temp files before handing any content to the DOCX writer."""
    if isinstance(node, list):
        result = []
        index = 0
        while index < len(node):
            child = node[index]
            script = script_tag(child)
            if script in ("<sup>", "<sub>"):
                close = "</" + script[1:]
                end = next((n for n in range(index + 1, len(node)) if script_tag(node[n]) == close), None)
                if end is None:
                    raise Invalid("有上下标无法完整导入。请检查来源文档中的格式。")
                result.append({
                    "t": "Superscript" if script == "<sup>" else "Subscript",
                    "c": docx_input(node[index + 1:end], images),
                })
                index = end + 1
            else:
                result.append(docx_input(child, images))
                index += 1
        return result
    if not isinstance(node, dict):
        return node
    kind = node.get("t")
    if kind == "Image":
        target = node["c"][-1]
        if target[0] not in images:
            raise Invalid("有图片无法随稿导入。请将 PNG 或 JPEG 上传到来源课题，再从文档中插入。")
        target[0] = images[target[0]]
    elif kind == "Link":
        label = json.dumps(node["c"][-2], ensure_ascii=False)
        target = node["c"][-1][0]
        if "📎" in label or target.startswith("doc:"):
            raise Invalid("无法内嵌课题附件或关联文档。请将所需内容置入正文，或另交补充材料。")
        if re.match(r"(?i)^(?:file|data|javascript):", target):
            raise Invalid("文档包含无法导入的文件或媒体链接。请用静态图片或网页链接替换。")
    elif kind in ("RawBlock", "RawInline"):
        fmt, raw = node["c"]
        if fmt == "html" and raw.strip() == "<!-- pagebreak -->":
            return {"t": "RawBlock", "c": ["openxml", '<w:p><w:r><w:br w:type="page"/></w:r></w:p>']}
        if fmt == "html" and raw.strip().startswith("<!--") and raw.strip().endswith("-->"):
            return {"t": "Null"} if kind == "RawBlock" else {"t": "Str", "c": ""}
        raise Invalid("文档内有未支持的富媒体或 HTML。请换成静态图片、普通文本或另交材料。")
    return {key: docx_input(value, images) for key, value in node.items()}


def import_document(payload, directory):
    fmt = payload["format"]
    if "latex" in payload:
        if fmt != "pdf":
            raise Invalid("请为 LaTeX 工程选择 PDF。")
        raw = base64.b64decode(payload["latex"], validate=True)
        if not 0 < len(raw) <= MAX_PACKET:
            raise Invalid("LaTeX 工程大小超限。")
        result = latex(raw, ".zip", directory)
    else:
        if fmt not in ("docx", "pdf") or not 1 <= len(payload["markdown"]) <= 90000:
            raise Invalid("请选择可读的来源文档和本刊接收的格式。")
        media = payload["images"]
        if len(media) > 24:
            raise Invalid("最多可导入 24 张图片。")
        image_paths = {}
        size = 0
        for index, image in enumerate(media):
            ext, url = image["extension"], image["url"]
            if ext not in ("png", "jpg") or url in image_paths or len(url) > 90000:
                raise Invalid("图片清单无效。请重新选择来源文档。")
            data = base64.b64decode(image["data"], validate=True)
            size += len(data)
            if size > MAX_PACKET:
                raise Invalid("内嵌图片超过 12 MiB。请压缩后重试。")
            with fitz.open(stream=data, filetype=ext) as parsed:
                if not len(parsed) or parsed[0].rect.get_area() > 50000000:
                    raise Invalid("文档中的一张图片无法完整导入。请使用较小的 PNG 或 JPEG。")
            path = directory / ("figure-" + str(index + 1) + "." + ext)
            path.write_bytes(data)
            image_paths[url] = path.name
        source = directory / "manuscript.md"
        source.write_text(payload["markdown"], encoding="utf-8")
        ast = directory / "manuscript.json"
        run(["pandoc", "--sandbox", "--from=markdown-yaml_metadata_block-raw_tex-raw_attribute",
             "--to=json", "--output", ast.name, source.name], directory)
        manuscript = json.loads(ast.read_text(encoding="utf-8"))
        if not manuscript.get("blocks"):
            raise Invalid("来源文档没有可投稿的正文。")
        sanitized = docx_input(manuscript, image_paths)
        ast.write_text(json.dumps(sanitized, ensure_ascii=False), encoding="utf-8")
        word = directory / "manuscript.docx"
        run(["pandoc", "--fail-if-warnings", "--from=json", "--to=docx",
             "--resource-path=.", "--output", word.name, ast.name], directory)
        result = word.read_bytes() if fmt == "docx" else office(word)
    if not 0 < len(result) <= MAX_PACKET:
        raise Invalid("导入的稿件超过 12 MiB。请压缩后重试。")
    mime = "application/pdf" if fmt == "pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    return mime, result


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, code, mime, content, ranges=None):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        if ranges is not None:
            self.send_header("X-Press-Page-Ranges", json.dumps(ranges, separators=(",", ":")))
        self.end_headers()
        self.wfile.write(content)

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if self.path not in ("/packet", "/import") or not 0 < size <= 56 * MIB:
                raise Invalid("The packet exceeds the source size limit.")
            self.connection.settimeout(60)
            payload = json.loads(self.rfile.read(size))
            with tempfile.TemporaryDirectory(prefix="press-") as tmp:
                if self.path == "/import":
                    mime, content = import_document(payload, Path(tmp))
                    self.respond(200, mime, content)
                else:
                    if not 1 <= len(payload["parts"]) <= 26:
                        raise Invalid("Choose between 1 and 26 packet components.")
                    pdf, ranges = render(payload, Path(tmp))
                    self.respond(200, "application/pdf", pdf, ranges)
        except Invalid as exc:
            self.respond(422, "text/plain", str(exc).encode("utf-8"))
        except (ValueError, OSError, RuntimeError, KeyError, TypeError, zipfile.BadZipFile,
                ElementTree.ParseError, binascii.Error):
            self.respond(422, "text/plain", b"The source file could not be read. Replace it and rebuild.")


if __name__ == "__main__":
    Path(SOCKET).unlink(missing_ok=True)
    with socketserver.UnixStreamServer(SOCKET, Handler) as server:
        os.chmod(SOCKET, 0o660)
        server.serve_forever()
