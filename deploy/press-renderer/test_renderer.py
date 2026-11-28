"""Run with /usr/bin/python3 inside the isolated renderer image."""
import base64
import http.client
import io
import json
import socket
import unittest
import zipfile

import fitz


def zipped(members):
    dest = io.BytesIO()
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        for name, source in members.items():
            z.writestr(name, source)
    return dest.getvalue()


def word_document(tracked=False):
    w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    r = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    types = "application/vnd.openxmlformats-officedocument.wordprocessingml."
    def para(text):
        return "<w:p><w:r><w:t>" + text + "</w:t></w:r></w:p>"
    body = para("Survey results")
    if tracked:
        body += '<w:ins w:id="1" w:author="Morgan Quill">' + para("Corrected reading") + "</w:ins>"
    table = '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>' + para("Table 1 reading 43 dBA") + '</w:tc></w:tr></w:tbl>'
    note = '<w:p><w:r><w:t>Record A</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>'
    return zipped({
        "[Content_Types].xml": '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="' + types + 'document.main+xml"/><Override PartName="/word/footnotes.xml" ContentType="' + types + 'footnotes+xml"/></Types>',
        "_rels/.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + r + '/officeDocument" Target="word/document.xml"/></Relationships>',
        "word/_rels/document.xml.rels": '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + r + '/footnotes" Target="footnotes.xml"/></Relationships>',
        "word/document.xml": '<w:document xmlns:w="' + w + '"><w:body>' + body + table + note + '</w:body></w:document>',
        "word/footnotes.xml": '<w:footnotes xmlns:w="' + w + '"><w:footnote w:id="1">' + para("Register Q12 folio 8r") + '</w:footnote></w:footnotes>',
    })


def request_packet(route, payload):
    client = http.client.HTTPConnection("localhost", timeout=120)
    stream = socket.socket(socket.AF_UNIX)
    stream.connect("/run/press/render.sock")
    client.sock = stream
    client.request("POST", route, json.dumps(payload), {"Content-Type": "application/json"})
    response = client.getresponse()
    data = response.read()
    client.close()
    return response.status, data


def send(parts, anonymous=False):
    return request_packet("/packet", {"anonymous": anonymous, "identities": ["Morgan Quill"], "parts": parts})


def source(name, role, contents):
    return {"name": name, "role": role, "data": base64.b64encode(contents).decode()}


class RealPacketConversion(unittest.TestCase):
    def test_word_footnote_table_and_supplement_order(self):
        code, pdf = send([source("notes.docx", "main", word_document()),
                          source("measurements.csv", "measurement", b"location,dBA\nA,43"),
                          {"title": "Verification record", "sections": [["Evidence", "Approved appendix"]]}], True)
        self.assertEqual(code, 200, pdf[:200])
        with fitz.open(stream=pdf, filetype="pdf") as result:
            self.assertGreaterEqual(len(result), 3)
            first = " ".join(result[0].get_text().split())
            for expected in ["Survey results", "Table 1 reading 43 dBA", "Register Q12 folio 8r"]:
                self.assertIn(expected, first)
            self.assertIn("A,43", result[1].get_text())
            self.assertIn("Approved appendix", result[-1].get_text())

    def test_latex_and_zipped_supplement(self):
        manuscript = zipped({"main.tex": r"\documentclass{article}\begin{document}First observation.\newpage Second observation.\end{document}"})
        supplement = zipped({"README.md": "Sample 2 records an extended pause."})
        code, pdf = send([source("source.zip", "main", manuscript), source("records.zip", "supplement", supplement)], True)
        self.assertEqual(code, 200, pdf[:200])
        with fitz.open(stream=pdf, filetype="pdf") as result:
            self.assertEqual(len(result), 3)
            self.assertIn("Second observation", result[1].get_text())
            self.assertIn("extended pause", result[-1].get_text())

    def test_pdf_and_word_identification(self):
        with fitz.open() as doc:
            doc.new_page().insert_text((40, 60), "A passage in an anonymous paper.")
            doc.set_metadata({"author": "Morgan Quill"})
            pdf = doc.tobytes()
        for item in [source("version.pdf", "main", pdf), source("revised.docx", "main", word_document(True)),
                     source("Morgan Quill.docx", "main", word_document())]:
            code, reason = send([item], True)
            self.assertEqual(code, 422, reason[:150])
            self.assertTrue(reason.strip())
        self.assertEqual(send([source("signed.pdf", "main", pdf)])[0], 200)


class RealDocumentIntake(unittest.TestCase):
    def test_markdown_docx_and_pdf_preserve_table_footnote_and_inline_image(self):
        url = "/api/v1/projects/prj_1/files/fil_1"
        with fitz.open() as figure:
            page = figure.new_page(width=100, height=60)
            page.draw_rect(fitz.Rect(4, 4, 80, 45), fill=(0.0, 0.4, 0.8))
            image = base64.b64encode(page.get_pixmap().tobytes("png")).decode()
        markdown = (
            "# Thesis snapshot\n\n"
            "Measured sound A<sup>2</sup> from the register.[^1]\n\n"
            "| Site | dBA |\n|---|---|\n| West microphone | 43.2 |\n\n"
            "![Microphone layout](" + url + ")\n\n"
            "[^1]: Register Q12 folio 8r.\n"
        )
        images = [{"url": url, "extension": "png", "data": image}]
        code, docx = request_packet("/import", {"format": "docx", "markdown": markdown, "images": images})
        self.assertEqual(code, 200, docx[:200])
        with zipfile.ZipFile(io.BytesIO(docx)) as archive:
            body = archive.read("word/document.xml").decode()
            self.assertIn("<w:tbl>", body)
            self.assertIn("West microphone", body)
            self.assertIn('w:val="superscript"', body)
            self.assertIn(b"Register Q12 folio 8r", archive.read("word/footnotes.xml"))
            self.assertTrue(any(path.startswith("word/media/") for path in archive.namelist()))

        code, pdf = request_packet("/import", {"format": "pdf", "markdown": markdown, "images": images})
        self.assertEqual(code, 200, pdf[:200])
        with fitz.open(stream=pdf, filetype="pdf") as document:
            text = " ".join(" ".join(page.get_text().split()) for page in document)
            for expected in ["West microphone", "43.2", "Register Q12 folio 8r"]:
                self.assertIn(expected, text)
            self.assertTrue(any(page.get_images() for page in document))

    def test_missing_remote_image_and_embedded_resource_are_reported(self):
        for markdown in [
            "![External chart](https://example.invalid/chart.png)",
            "![Local image](file:///outside-source.png)",
            "[📎 Supplemental evidence](/api/v1/projects/prj_1/files/fil_1)",
            "<video src='https://example.invalid/source.mp4'></video>",
        ]:
            with self.subTest(markdown=markdown):
                code, error = request_packet("/import", {"format": "docx", "markdown": markdown, "images": []})
                self.assertEqual(code, 422, error[:200])
                self.assertTrue(error.strip())

    def test_pdf_import_of_native_latex_project_keeps_project_includes(self):
        archive = zipped({
            "main.tex": r"\documentclass{article}\begin{document}\input{section/method}\end{document}",
            "section/method.tex": "Observation from a native LaTeX project.",
        })
        code, pdf = request_packet("/import", {"format": "pdf", "latex": base64.b64encode(archive).decode()})
        self.assertEqual(code, 200, pdf[:200])
        with fitz.open(stream=pdf, filetype="pdf") as document:
            self.assertIn("Observation from a native LaTeX project.", document[0].get_text())


if __name__ == "__main__":
    unittest.main()
