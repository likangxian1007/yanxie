---
title: Sheets
description: "Spreadsheets that several people edit in real time: multiple sheets, Excel formulas, formatting, fill, filter and sort, charts, xlsx/csv import and export, and Sheet AI"
group: Materials & Writing
order: 220
updated: 2026-11-24
---

A sheet is one of the types under "Docs". It works the way Excel and Feishu Sheets do: select a cell, type, press Enter. People in your group and agents can edit the same sheet at the same time, and you can see where everyone's cursor is. Sheets suit data that needs formulas and sorting, such as experiment logs, paper tracking and hyperparameter comparisons.

## Create or import

:::steps
1. **Go to the document list**: in the "Resources" area of the left navigation, expand the "Materials" group and click **Docs**.
2. **Create**: click "Create" and choose a sheet, or start from a template:
   - **Blank sheet**: record any data you like, with formula support;
   - **Experiment log**: ID, model, dataset, hyperparameters and metrics, one row per experiment;
   - **Paper tracker**: a list of papers, reading status, relevance and owner.
3. **Or import a file**: import a `.xlsx` or `.csv` in the document list to create a new sheet document. Each file can be up to 50 MB. For where to import, see [Documents and live collaboration](/guide/docs).
:::

In a sheet that is already open, you can also use **Import & export** → **Import Excel** (xlsx / csv, added as new sheets) on the toolbar to append the file's sheets after the current ones. The message shown when the import finishes has an **Undo** button.

## Interface

From top to bottom:

![The spreadsheet editor](shots/sheet.webp)

- **Toolbar**: undo/redo, number format, decimals, font size, bold/italic/underline/strikethrough, text color, fill color, borders, alignment, wrap text, merge cells, freeze, sort and filter, find and replace, insert chart, import and export, and Sheet AI.
- **Name box + formula bar**: the name box shows the current address; type `B3`, `A1:C10` or `Sheet2!A1` and press Enter to jump there. The formula bar shows the raw content (a formula shows the formula itself).
- **Grid**: drag the edges of column and row headers to resize them; drag the fill handle at the bottom-right corner of a selection to fill.
- **Sheet tabs**: at the bottom. When someone is on a sheet, their avatar shows on its tab.

Right-click a cell (or a selection) to open the **Cell actions** menu: insert/delete rows and columns, hide/unhide rows and columns, reset row height, autofit column width, merge, sort, clear contents, clear formatting, add 100 rows / 10 columns at the end, and insert a chart from the selection.

## Input and shortcuts

| Key | Action |
| --- | --- |
| Just type | Overwrite the current cell |
| <kbd>F2</kbd> / double-click | Edit the current cell (keeps the existing content) |
| <kbd>Enter</kbd> / <kbd>Shift</kbd> + <kbd>Enter</kbd> | Confirm and move down / up |
| <kbd>Tab</kbd> / <kbd>Shift</kbd> + <kbd>Tab</kbd> | Confirm and move right / left |
| <kbd>Alt</kbd> + <kbd>Enter</kbd> | Line break inside a cell |
| <kbd>Esc</kbd> | Cancel editing |
| <kbd>Delete</kbd> / <kbd>Backspace</kbd> | Clear the selected cells (content only; formatting stays) |
| <kbd>Ctrl</kbd> + arrow keys | Jump to the end of the row / column |
| <kbd>Shift</kbd> + arrow keys | Extend the selection |
| <kbd>Home</kbd> / <kbd>Ctrl</kbd> + <kbd>Home</kbd> | Start of row / A1 |
| <kbd>Ctrl</kbd> + <kbd>End</kbd> | Bottom-right corner of the data area |
| <kbd>PageUp</kbd> / <kbd>PageDown</kbd> | Page up / down |
| <kbd>Ctrl</kbd> + <kbd>A</kbd> | Select all |
| <kbd>Ctrl</kbd> + <kbd>B</kbd> / <kbd>I</kbd> / <kbd>U</kbd> | Bold / italic / underline |
| <kbd>Ctrl</kbd> + <kbd>5</kbd> | Strikethrough |
| <kbd>Ctrl</kbd> + <kbd>D</kbd> / <kbd>Ctrl</kbd> + <kbd>R</kbd> | Fill down / right |
| <kbd>Ctrl</kbd> + <kbd>F</kbd> / <kbd>Ctrl</kbd> + <kbd>H</kbd> | Find / find and replace |
| <kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Ctrl</kbd> + <kbd>Y</kbd> | Undo / redo (or <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd>) |

On macOS, use <kbd>⌘</kbd> instead of <kbd>Ctrl</kbd>. Undo only undoes your own actions. While a Chinese input method is composing, Enter and the arrow keys are not taken over by the sheet.

## Formulas

Anything starting with `=` is a formula, for example `=SUM(A1:A5)` or `=AVERAGE(Sheet2!B2:B20)`.

- **Function library**: almost all common Excel functions work, including SUM, AVERAGE, IF, VLOOKUP, INDEX, MATCH, SUMIFS, COUNTIFS, MEDIAN, STDEV, TEXTJOIN, SWITCH, MAXIFS and XLOOKUP. The formula bar suggests function names as you type.
- **Point-and-click references**: while editing a formula, click a cell or drag a range after `=`, `(`, `,` or an operator, and the reference is written into the formula.
- **Cross-sheet references**: `Sheet2!A1`; if the sheet name has spaces, wrap it in single quotes, such as `'销售 明细'!B2:C9`. Sheet names are case-insensitive.
- **References update when you insert or delete rows and columns**: references follow their cells; if a referenced cell is deleted, the reference becomes `#REF!`.
- **Only what you can see is calculated**: when a large sheet opens, only the visible area and the cells it depends on are calculated, so it doesn't freeze.

### Error values

Hover over an error value to see an explanation:

| Error value | Meaning |
| --- | --- |
| `#CYCLE!` | Circular reference: the formula refers to itself directly or indirectly |
| `#REF!` | The referenced cell or sheet has been deleted |
| `#DIV/0!` | Division by 0 |
| `#NAME?` | Unknown function or name |
| `#VALUE!` | Wrong argument type (for example, text used in a calculation) |
| `#NUM!` | Invalid number |
| `#N/A` | No matching value found |
| `#ERROR!` | The formula has a syntax error |

## Formatting

- **Number format**: General, Number (`#,##0.00`), Integer, Percentage, CNY, USD, Date (`yyyy-mm-dd`), Date & time, Time, Scientific and Text. Custom formats from imported Excel files show as "Custom" and are kept as-is. Next to it are two buttons, **Decrease decimals** / **Increase decimals**.
- **Font and color**: font size, bold, italic, underline, strikethrough, text color and fill color.
- **Borders**: all borders, outside borders, inside borders, top/bottom/left/right border, and no border.
- **Alignment**: horizontal (General (by content), Align left, Center, Align right) and vertical (Align top, Align middle, Align bottom), plus **Wrap text**.
- **Merge cells**: merging keeps only the top-left content, with the message "Cells merged · Only the top-left content was kept.".
- **Freeze**: Freeze top row, Freeze first column, Freeze up to current cell (freezes the rows above and the columns to the left of the current cell), and Unfreeze.

## Fill

Drag the fill handle at the bottom-right corner of the selection. The rules match Excel:

- One number cell: copied; two or more number cells: continued as an arithmetic series;
- One date cell: increased by one day each step;
- Text ending in a number ("Group1", "Item 3"): the number increments;
- Formulas: relative references shift with position;
- Other text: copied in a repeating cycle.

Styles are copied along with the content. <kbd>Ctrl</kbd> + <kbd>D</kbd> / <kbd>Ctrl</kbd> + <kbd>R</kbd> fill down / right using the first row / first column of the selection.

## Copy and paste

- Copying writes both plain text (tab-separated) and a styled HTML table, so pasting into Excel, WPS, Feishu or Google Sheets keeps styles and merges.
- When pasting in from those apps, a styled table (including Excel number formats) is recognized first; otherwise the content is treated as tab-separated text.

## Sort, filter and find

- **Sort & filter** menu: **Sort ascending**, **Sort descending**, **Filter** / **Turn off filter**. If the sort range contains merged cells, you see "Can't sort · The sort range contains merged cells. Unmerge them first."
- **Filter**: first select a data range with a header (at least one header row and one data row). A filter button appears on each header column. You can tick values, search values, sort ascending or descending, and **Clear filters**.
- **Find and replace**: supports **Match case**, **Match entire cell** and **All sheets**; **Replace** one match or **Replace all**.

## Sheets in a workbook

The tab bar at the bottom:

- **New sheet** (+); the **All sheets** menu lists every sheet, and clicking a hidden one unhides it.
- Each sheet's **Sheet actions** menu: Rename, Duplicate, Move left, Move right, Hide, Delete. The message after deleting has an **Undo** button.
- At least one visible sheet, one row and one column must remain.

## Charts

Select a block of data (it can include a header row and a category column), then click **Insert chart** on the toolbar or right-click and choose **Insert chart from selection**:

- If the first row is text and the rows below are numbers, the first row gives the series names; if the first column is text, it gives the categories.
- Each column containing numbers is one series, up to 8 series and 60 data points.
- Switch between **Bar** and **Line**.

:::note Charts are a temporary view
The chart panel exists only on your own screen, for a quick look at the data. It isn't saved in the sheet and isn't exported with .xlsx. If you need it in a paper or slides, take a screenshot or redraw it in Excel.
:::

## Sheet AI

**Sheet AI** on the toolbar has two features:

- **Generate table**: describe the table you want, for example "Compare ResNet-50 / ViT-B/16 / ConvNeXt-T on ImageNet: Top-1, parameter count, FLOPs". While it generates you see "Preview · N rows × M columns". When you're happy, insert it at the current cell or **Insert at A1**. This feature always uses a cloud model. It requires edit permission.
- **Analyze selection**: sends the displayed values of the selected range to the AI, which finds key findings, trends and outliers. The result appears in the **Selection analysis** card to the right of the sheet and can be copied. If the deployment has configured a local model, this runs locally first.

:::warning Check the generated numbers
The numbers in "Generate table" come from the model's memory, not from a lookup in the Library. They may be inaccurate or out of date. Check each one against the original paper before using them for real.
:::

For routing, costs and local models, see [AI in documents and local models](/guide/doc-ai).

## Export and print

The **Import & export** menu on the toolbar:

| Option | Description |
| --- | --- |
| **Export Excel (.xlsx)** | All sheets, with formulas and styles |
| **Export CSV** | The displayed values of the current sheet (not formulas), with a BOM so Chinese text isn't garbled in Excel. With several sheets, the sheet name is appended to the file name |
| **Export PDF** | Opens a print view; choose "Save as PDF". Each sheet starts on a new page, wide sheets are switched to landscape and scaled to the page width, and rows are never split across two pages |

### What xlsx import and export keep

| Content | Import | Export |
| --- | --- | --- |
| All sheets (including hidden ones) | Kept | Kept |
| Values, formulas and formula results already calculated by Excel | Kept | Kept (formula + result) |
| Font, fill, borders, alignment, wrapping | Kept | Kept |
| Number formats | Kept | Kept |
| Merged cells, column widths and row heights, hidden rows and columns, frozen panes | Kept | Kept |
| AutoFilter range | Kept | Kept |
| Conditional formatting | Saved as-is; **the effect isn't shown** in the editor | Written back as-is |
| Data validation (dropdown lists, etc.) | Dropped | — |
| Charts | Dropped (data and formulas import normally) | — |
| Images, shapes and text boxes | Dropped | — |

After import you get a message for each thing that was dropped, for example "Charts not imported (2 charts; sheets don't support charts yet). Data and formulas were imported normally.", "Data validation (dropdown lists, etc.) wasn't imported", "Conditional formatting kept (not shown in the editor yet; written back as-is when exporting .xlsx)".

### CSV

- Comma, tab and semicolon separators are detected automatically; `.tsv` uses tabs.
- Encoding: UTF-8 is tried first (with or without a BOM); if the file isn't valid UTF-8 it is decoded as GBK, so CSVs saved from the Chinese edition of Excel aren't garbled.
- Empty rows are skipped.

## Editing with others

- Every cell edit syncs in real time. Inserting a row while someone edits a cell doesn't misalign anything: cells are stored by internal row and column ids, not by "row number". For how this works, see [Real-time collaboration](/engineering/collab).
- When an agent edits a sheet, its edits can appear as a **change proposal**, split into change blocks by **cell**, which you accept or reject one by one. When merging, cells that someone has changed in the meantime and no longer match count as conflicts and aren't overwritten. See [Change proposals, comments and version history](/guide/proposals).
- Read-only members can view, view with filters, analyze selections and export, but can't change content.

## Limits

| Item | Limit |
| --- | --- |
| Rows per sheet | 100,000 |
| Columns per sheet | 1,000 |
| Default size of a new sheet | 100 rows × 26 columns |
| Column width | 24–1200 px |
| Row height | 16–600 px |
| Import file size | 50 MB |

## Common problems

**On import: "Legacy .xls files aren't supported yet. Save as .xlsx in Excel, then import."**
The old binary .xls format can't be read. In Excel, use "Save as" .xlsx and import that. A file with an .xls extension whose content is actually .xlsx imports normally.

**"This is an Excel binary workbook (.xlsb), which isn't supported yet. In Excel, use "Save as" .xlsx, then import again."**
Same as above: switch to .xlsx.

**"This file is corrupted and couldn't be unzipped. Open it in Excel to confirm it displays correctly, save a copy as .xlsx, then import again."**
The archive structure is broken, most likely from an incomplete download. Download it again, or save a copy from Excel.

**"This Excel file contains unsupported content and couldn't be read. ..."**
The file unzips but contains structures that can't be read. In Excel, "Save as" a new .xlsx; if that still fails, copy the data into a new sheet.

**"This file isn't an Excel workbook (it may be a Word or other legacy Office file with a renamed extension)" / "This is a Word document, not an Excel workbook"**
The file type doesn't match its extension. Make sure you picked the right file.

**Conditional formatting (color scales, data bars) disappeared after import**
It was saved; the editor just doesn't display it yet. Export to .xlsx and you'll see it in Excel.

**A formula shows `#NAME?`**
The function name is misspelled, or the function isn't supported. Check the spelling; the sheet name in a cross-sheet reference may also be wrong.

**A formula shows `#CYCLE!`**
The formula refers, directly or indirectly, to its own cell. Follow the references to find the loop and break it.

**"Can't sort"**
The sort range contains merged cells. Unmerge them first.

**"Select a data range with headers first"**
Filtering needs at least one header row and one data row. Select a few more rows and click Filter again.

**"This sheet is empty · Add some data before exporting."**
The current sheet has no data when exporting CSV. Switch to the sheet that has data and export again.

**"Invalid address"**
The name box only accepts addresses like `B3`, `A1:C10` and `Sheet2!A1`.

**Nothing pops up when exporting PDF**
The browser blocked the new window. Allow pop-ups for this site and try again.
