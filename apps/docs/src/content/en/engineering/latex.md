---
title: LaTeX compilation
description: How a LaTeX project is stored in a Y.Doc, how it is written to a temporary directory and handed to Tectonic, which paths are rejected, timeouts and concurrency limits, result caching, how the log becomes a list of problems with line numbers, and how agents check their work with the same compiler
group: Research Capabilities
order: 530
updated: 2026-11-25
---

LaTeX documents in Thinkloft are "really compiled": the server writes the project to a temporary directory and runs a TeX engine to produce the PDF, so the typeset result matches a local or Overleaf build. The preview in the editor, **Download PDF**, and the agent's `compile_latex` tool all use the same compiler and the same cache.

For how to use it, see [LaTeX papers](/guide/latex). This page covers the implementation; the code is in `apps/server/src/modules/documents/latex/`.

::diagram[latex-compile]

## Project structure in the Y.Doc

A LaTeX document is a single Yjs document, and collaborative editing by several people and agents goes through the same mechanism as [Collaborative documents (CRDT)](/engineering/collab). All project files live in this one Y.Doc (`LATEX_YDOC`, `packages/shared/src/entities-collab.ts`):

| Field | Type | Contents |
| --- | --- | --- |
| `source` | `Y.Text` | The main file `main.tex` |
| `files` | `Y.Map<path, Y.Text>` | Other text files: `references.bib`, `sections/intro.tex`, custom `.sty`… |
| `assets` | `Y.Map<path, { fileId, mime, size }>` | Images; the files themselves live in the project folder, and only references are stored here |

Putting the whole project in one Y.Doc, rather than one document per file, means one collaboration connection syncs the entire project, and compilation gets a consistent snapshot — you never get a new `main.tex` with an old `intro.tex`.

Project constraints (`LATEX_LIMITS`, `latexFileKind`, same file):

| Item | Limit |
| --- | --- |
| Number of files | 60 |
| Single text file | 500000 characters |
| Single image | 20 MB |
| Text extensions | `tex` `bib` `sty` `cls` `bst` `txt` `csv` `dat` |
| Image extensions | `png` `jpg` `jpeg` `pdf` |
| Paths | At most three directory levels; each segment starts with a letter, digit, `_` or `-`, contains only alphanumerics and `._-`, must not contain `..`; total length ≤120 |

## The compiler

The deployment image installs Tectonic 0.17.0 (static musl build) and sets `LATEX_COMPILER=tectonic` (`Dockerfile`). Tectonic has a XeTeX core, runs BibTeX and multiple passes automatically, downloads packages on demand from a TeX Live mirror and caches them, and `ctex` for Chinese works. The code also supports `latexmk` + XeLaTeX (which needs a full TeX Live); in `auto` mode it looks for Tectonic first, then latexmk (`resolveRunner`, `apps/server/src/modules/documents/latex/service.ts`).

The command lines for the two engines (`apps/server/src/modules/documents/latex/runner.ts`):

```bash
tectonic -X compile main.tex --keep-logs --untrusted -Z continue-on-errors [--only-cached]
latexmk -xelatex -bibtex -f -interaction=nonstopmode -file-line-error \
        -no-shell-escape -latexoption=-no-shell-escape main.tex
```

`continue-on-errors` / `-f` make it produce a PDF whenever possible even with errors, which matches Overleaf's behavior: one undefined command should not hide the whole paper.

Why this choice: Tectonic is a single executable, so the image does not need several GB of TeX Live; the package cache sits on a persistent volume (`LATEX_CACHE_DIR=/data/latex-cache`), so a package is downloaded the first time it is used and hits the cache afterwards. The cost is that a first compile may be slow because of downloads, which is why the timeout message specifically mentions that "Some packages need to be downloaded the first time they are used".

The capability probe result is cached for 60 seconds (`CAPABILITY_TTL`); the frontend uses it to decide whether to show **Compile** or fall back to browser printing ("The server can't compile: open the print page and choose "Save as PDF"").

### Configuration

Everything comes from environment variables (`apps/server/src/modules/documents/latex/config.ts`):

| Variable | Default | Range | Effect |
| --- | --- | --- | --- |
| `LATEX_COMPILER` | `auto` | auto / tectonic / latexmk / none | `none` disables compilation |
| `LATEX_TIMEOUT_MS` | 90000 | 5000–600000 | Timeout for a single compile |
| `LATEX_MAX_CONCURRENCY` | 2 | 1–16 | Number of compile processes running at once site-wide |
| `LATEX_RATE_PER_MIN` | 20 | 1–1000 | Maximum real compiles per project per minute (cache hits don't count) |
| `LATEX_OFFLINE` | off | — | Use only packages in the cache; no downloads |
| `LATEX_SANDBOX` | `none` | none / bwrap | Isolate the compile process with bubblewrap |
| `LATEX_CACHE_DIR` | `<STORAGE_DIR>/../latex-cache` | — | Tectonic package cache |

Fixed limits (same file): 4 MB of source in total, 60 MB of images in total, 50 MB for the generated PDF, 800000 characters of retained log, and 256 MB in total for PDFs cached in memory.

## The flow of one compile

The entry point is `POST P/docs/:docId/latex/compile` (`apps/server/src/modules/documents/latex/routes.ts`); the body may carry `force`. Compiling only reads the document and never changes its content, so **anyone who can see the document can compile it**, including guests and read-only shares.

```ts
compileLatex(docId, doc, { force }):
  runner  = the compiler currently available (none → error explaining why)
  project = read the Y.Doc: main.tex + files + assets
  hash    = sha256(engine + each text file's name and content + each image's fileId/size/mime)
  if !force && lastResult.hash == hash && last one was not a timeout:
      return the last result (cached = true)          // does not use a rate-limit slot
  if the project is invalid: return rejected (reason written into the log)
  if this document is already compiling:
      same input and not forced → wait for it to finish and share the result
      different input           → wait for it to finish, then run
  checkRate(projectId)                                // 20 per minute
  runCompile()
```

The document source is "the live Y.Doc": if someone is editing, the latest state in Hocuspocus memory is used directly; otherwise it is loaded from the database (`withDocumentSnapshot`, `apps/server/src/modules/documents/service.ts`). Before compiling, the frontend first waits for local unconfirmed changes to be acknowledged by the server, for at most 4 seconds (`waitSynced`, `apps/web/src/features/docs/editors/latex/compile/useLatexCompile.ts`), so what gets compiled is what you just typed.

The steps of `runCompile` (`apps/server/src/modules/documents/latex/service.ts`):

:::steps
1. **Queue**: take a global compile slot, queueing if all are busy; if 12 are already waiting, it returns "The compile service is busy. Please try again later." immediately (`MAX_WAITERS`).
2. **Create a temporary directory**: `mkdtemp` an `srh-latex-*` directory and write all text files into it; images are copied in from the project folder by `fileId`. If the project file behind an image has been deleted or lost, compilation is not interrupted; a note is appended to the end of the log.
3. **Check bibliography files**: when `\bibliography{…}` / `\addbibresource{…}` references a `.bib` that is not in the project, the log states on which line, what the consequence is and how to add it (`missingBibNotes`). See below.
4. **Run the compiler**: with a timeout, a minimal set of environment variables, and an optional sandbox.
5. **Collect results**: read `main.pdf` (discarded if over 50 MB, or if it does not start with `%PDF-`), `main.log` and `main.blg`, and append the compiler output and Thinkloft's notes.
6. **Determine the status**: timeout → `timeout`; error lines in the TeX log, no PDF produced, or a non-zero exit code → `error`; otherwise `success`.
7. **Clean up**: release the slot and delete the temporary directory.
:::

The `pdfId` in the result is the first 20 characters of the SHA-1 of the PDF content; the frontend uses it to fetch the PDF: `GET P/docs/:docId/latex/pdf/:pdfId`. When `pdfId` has not changed, the frontend does not download again.

## Isolation and security

TeX is a Turing-complete language that can read and write files and (with shell-escape on) run commands. Compiling user-submitted TeX source has to guard against two things: reading files on the server, and bringing the server down. Thinkloft sets up several layers:

| Layer | Approach | Source |
| --- | --- | --- |
| Source check | Before compiling, all `.tex`/`.sty` and similar files are scanned: commands that take path arguments (`\input`, `\include`, `\includegraphics`, `\usepackage`, `\openin`, `\XeTeXpicfile` and others, 30 in all) must not have absolute paths, `~/`, drive letters or `..` in their arguments; any line containing system directories such as `/proc/`, `/etc/` or `/home/` is rejected outright | `findUnsafePath`, `apps/server/src/modules/documents/latex/project.ts` |
| Shell-escape off | Tectonic uses `--untrusted`; latexmk uses `-no-shell-escape` and sets `shell_escape=f` | `runner.ts` |
| Restricted file access | Sets `openin_any=p` and `openout_any=p`, so TeX Live can only read and write files inside the working directory | `childEnv`, `runner.ts` |
| Minimal environment | Only a whitelist is passed (PATH, proxy, certificates, font configuration, etc.), so server secrets never enter the TeX process; `HOME` and `TMPDIR` point to the temporary directory | `ENV_PASSTHROUGH`, `runner.ts` |
| Process group and timeout | The compiler starts in its own process group; on timeout or cancellation it is `SIGKILL`ed together with its BibTeX and xdvipdfmx child processes | `execLimited`, `runner.ts` |
| Output caps | Only the first 256 KiB of the compiler's standard output is collected; PDF ≤50 MB; log ≤800000 characters | `MAX_OUTPUT_CHARS`, `config.ts` |
| Optional sandbox | With `LATEX_SANDBOX=bwrap`, bubblewrap is used: `--unshare-all` keeps only the network, system directories are mounted read-only, only the working directory and the package cache are writable, and the server's files and processes are invisible | `wrapSandbox`, `runner.ts` |

The comment on the source check states that it is "only the first line of defense". The deployment image does not enable `LATEX_SANDBOX` by default; the compile process runs in the same container as the server, as a non-root user (`node`), and the container itself is the second boundary (`Dockerfile`). For the overall security boundary, see [Security boundaries](/engineering/security).

A rejected project never runs the compiler; it returns `status: rejected`, and the log gives the reason in `file:line:` format, so the frontend can still locate the line:

```text
main.tex:12: Cannot reference files outside the project (absolute paths or ..): \input{../secret}
Add the needed files to the project and reference them with relative paths.
```

## Rate limiting, queueing and caching

| Mechanism | Number | Message when triggered |
| --- | --- | --- |
| Site-wide concurrency | 2 compile processes | — |
| Queue cap | 12 waiters | "The compile service is busy. Please try again later." (429) |
| Per-project rate | 20 real compiles per minute, sliding window | "Compiling too often. Please wait a minute and try again." (429, with `retryAfterMs`) |
| Same document | Only one runs at a time; identical inputs are merged into one | — |
| Result cache | The latest result is kept per document; 256 MB of PDFs in total, evicted LRU by document | Fetching an evicted PDF returns "The PDF has expired. Please recompile." |

The numbers come from `apps/server/src/modules/documents/latex/config.ts` and `service.ts`.

Cache hits do not count against the rate, so "auto-compile after you stop typing" is nearly free when you have not changed anything. Timed-out results are not cached, so the next attempt retries (the packages may have finished downloading by then). The PDF cache lives only in process memory, so after a service restart you need to recompile — this is deliberate: compile results can always be rebuilt from the source and are not worth database or disk space.

The PDF response headers use different cache policies depending on the document's space: personal-space documents get `private, no-store` (a share may be revoked at any time), and team documents get `private, max-age=3600, immutable` (`pdfId` is the content hash, so the URL changes when the content does) (`routes.ts`).

### When the frontend compiles

`useLatexCompile` (`apps/web/src/features/docs/editors/latex/compile/useLatexCompile.ts`):

- Click **Compile** or press <kbd>Ctrl</kbd>+<kbd>S</kbd>.
- With auto-compile on and the PDF view visible, it compiles automatically 2.5 seconds after you stop typing (`AUTO_COMPILE_IDLE_MS = 2500`); the toggle is stored in the browser.
- If more changes arrive while a compile is running, it compiles again automatically once the current one finishes, so changes made in the meantime are not lost.
- **Force recompile** sends `force` and ignores the cache.

## Logs and locating problems

The server assembles these into one log: TeX's `main.log`, BibTeX's `main.blg` (the `---- BibTeX（main.blg）----` section), the compiler output (with ANSI colors and harmless Fontconfig errors stripped), and notes beginning with "Thinkloft:" (timeouts, missing images, oversized PDFs, missing bibliography files). Beyond 800000 characters it keeps the first 30% and the last 70%, stating in the middle how many characters were omitted (`truncateLog`) — errors are usually at the beginning, and summaries and warnings at the end.

The frontend's `parseTexLog` (`apps/web/src/features/docs/editors/latex/compile/texLog.ts`) turns the log into a list of problems:

| Step | Approach |
| --- | --- |
| Rejoin wrapped lines | TeX wraps lines at 79 characters; a line of exactly 79 characters is joined with the next |
| Infer the file | A file stack is maintained from `(filename` and `)` in the log, giving the project file each error belongs to |
| Recognize errors | The classic format `! message` followed by `l.<line number>`; the `-file-line-error` format `./main.tex:12: message` |
| Recognize warnings | `LaTeX Warning:`, `Package … Warning:`, undefined references and citations, Overfull / Underfull |
| Translate | Common errors get an explanation, e.g. "Undefined command \foo (a typo, or a package wasn't loaded)" |
| Mark as fixable | Real errors in the source are marked as fixable by AI; missing bibliographies, missing files and typesetting hints are not |

Clicking a problem jumps to the corresponding line of the corresponding file. AI fix (`latex_fix`) hands the failing snippet to the model along with its line numbers and the structure of the main file's preamble, asking it to output only the replacement for those lines and leave the preamble untouched (`latexFixUserPrompt`, `apps/server/src/modules/documents/ai.ts`); after the fix it recompiles automatically and reports a result such as "Recompiled, N errors remaining".

### Why missing bibliography files are checked separately

When the `refs.bib` that `\bibliography{refs}` points to is not in the project, Tectonic says only "errors were ignored" and still produces the PDF, just with every `\cite` shown as `[?]`, which is easy to mistake for a successful compile. So a separate scan runs before compiling (`findMissingBibs`, `apps/server/src/modules/documents/latex/project.ts`) and writes a note to the log beginning with "Thinkloft: bibliography file missing": which file and line, what the consequence is, and how to add it; if the project folder happens to contain a file with the same name, it also points out that "it is not part of this LaTeX project and is not visible during compilation".

## Agent self-check: compile_latex

After editing a paper, an agent compiles it with the `compile_latex` tool (`apps/server/src/agents/tools/latex.ts`), which goes through the very same `compileLatex` described above, with the same caching and rate limits. The tool returns:

- `status` (success / error / timeout / rejected);
- a list of errors: each `! …` line paired with the following `l.<line number>`, at most 12;
- warnings: undefined references and citations, missing files, at most 12;
- the PDF page count (counting `/Type /Page`) and the last 25 lines of the log.

The tool description requires the agent to compile with it once before telling anyone "it compiles" or "the PDF has been verified", and its result is authoritative. When the compiler is unavailable, the tool reports an error and requires the agent to tell the user truthfully that it could not verify on the platform.

## FAQ

**The first compile times out.** Newly used packages have to be downloaded from the internet, and anything over 90 seconds is terminated. Compiling again usually works, since the packages already downloaded stay in the cache.

**The PDF comes out but every citation is [?].** Look for the "Thinkloft: bibliography file missing" line in the log: the `.bib` file must be created in the project from the editor's file sidebar; a file in the project folder is not visible to the compile.

**It says "Cannot reference files outside the project".** The source uses an absolute path or `..`. Add the file to the project and reference it with a relative path.

**It says "Compiling too often" or "The compile service is busy".** Each project can really compile at most 20 times per minute, and only 2 compiles run at once site-wide. Wait a moment and try again; when the content hasn't changed, clicking **Compile** returns the cached result directly and is not limited.

**Opening a document shows "The PDF has expired. Please recompile."** The service has restarted, or the in-memory cache evicted this document's PDF. Just recompile.
