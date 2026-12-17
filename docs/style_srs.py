#!/usr/bin/env python3
"""Apply the MedAssist SRS print design to a generated DOCX."""

from __future__ import annotations

import argparse
from pathlib import Path

from docx import Document
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


NAVY = "173646"
TEAL = "0D6674"
INK = "24373E"
MUTED = "577079"
PALE = "F1F7F6"
ALT = "F7FAFA"
LINE = "C8D8D6"
WHITE = "FFFFFF"


def set_repeat_table_header(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    if tr_pr.find(qn("w:tblHeader")) is not None:
        return
    header = OxmlElement("w:tblHeader")
    header.set(qn("w:val"), "true")
    tr_pr.append(header)


def prevent_row_split(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    if tr_pr.find(qn("w:cantSplit")) is not None:
        return
    cant_split = OxmlElement("w:cantSplit")
    tr_pr.append(cant_split)


def shade_cell(cell, color: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    for child in list(tc_pr):
        if child.tag == qn("w:shd"):
            tc_pr.remove(child)
    shading = OxmlElement("w:shd")
    shading.set(qn("w:fill"), color)
    tc_pr.append(shading)


def set_cell_margins(cell, *, top=65, start=80, bottom=65, end=80) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    margins = tc_pr.first_child_found_in("w:tcMar")
    if margins is None:
        margins = OxmlElement("w:tcMar")
        tc_pr.append(margins)
    for side, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = margins.find(qn(f"w:{side}"))
        if node is None:
            node = OxmlElement(f"w:{side}")
            margins.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_cell_borders(cell, color: str = LINE) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = tc_pr.first_child_found_in("w:tcBorders")
    if borders is None:
        borders = OxmlElement("w:tcBorders")
        tc_pr.append(borders)
    for edge in ("top", "start", "bottom", "end", "insideH", "insideV"):
        element = borders.find(qn(f"w:{edge}"))
        if element is None:
            element = OxmlElement(f"w:{edge}")
            borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), "4")
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)


def set_cell_width(cell, width_inches: float) -> None:
    width_twips = int(width_inches * 1440)
    cell.width = Inches(width_inches)
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_w = tc_pr.first_child_found_in("w:tcW")
    if tc_w is None:
        tc_w = OxmlElement("w:tcW")
        tc_pr.append(tc_w)
    tc_w.set(qn("w:w"), str(width_twips))
    tc_w.set(qn("w:type"), "dxa")


def set_table_grid_widths(table, widths: list[float]) -> None:
    """Set both the table grid and fixed layout for reliable PDF column widths."""
    tbl_pr = table._tbl.tblPr
    layout = tbl_pr.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout")
        tbl_pr.append(layout)
    layout.set(qn("w:type"), "fixed")

    for grid_column, width in zip(table._tbl.tblGrid.gridCol_lst, widths):
        grid_column.set(qn("w:w"), str(int(width * 1440)))


def set_paragraph_bottom_border(paragraph, color: str = TEAL) -> None:
    p_pr = paragraph._p.get_or_add_pPr()
    borders = p_pr.find(qn("w:pBdr"))
    if borders is None:
        borders = OxmlElement("w:pBdr")
        p_pr.append(borders)
    bottom = borders.find(qn("w:bottom"))
    if bottom is None:
        bottom = OxmlElement("w:bottom")
        borders.append(bottom)
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "8")
    bottom.set(qn("w:space"), "5")
    bottom.set(qn("w:color"), color)


def set_font(run, size: float, color: str, *, bold=None, italic=None) -> None:
    run.font.name = "Arial"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    run.font.size = Pt(size)
    run.font.color.rgb = RGBColor.from_string(color)
    if bold is not None:
        run.bold = bold
    if italic is not None:
        run.italic = italic


def table_widths(headers: list[str]) -> list[float]:
    labels = [label.strip().lower() for label in headers]
    columns = len(labels)

    if columns == 4 and labels[0] == "id" and "functional user" in labels[1]:
        return [0.62, 3.10, 1.35, 1.65]
    if columns == 4 and labels[0] == "id" and "quality attribute" in labels[1]:
        return [0.62, 3.00, 1.45, 1.65]
    if columns == 4 and labels[0] == "id" and labels[1] == "derived from":
        return [0.62, 1.00, 3.40, 1.70]
    if columns == 5 and labels[0] == "id" and labels[1] == "actors":
        return [0.55, 1.00, 1.75, 2.45, 0.97]
    if labels and labels[0] == "source":
        return [0.95, 0.92, 1.12, 3.63]
    if labels and labels[0] == "field":
        return [1.25, 5.50]
    if labels and labels[0] in {"condition", "profile source"} and columns == 4:
        return [1.35, 1.45, 1.30, 2.62]
    if labels and labels[0] in {"condition", "role"} and columns == 2:
        return [2.25, 4.47]
    if columns == 3 and labels[0] == "user requirement":
        return [0.85, 1.55, 4.32]
    if columns == 3 and labels[0] == "quality requirement":
        return [0.85, 1.55, 4.32]
    if columns == 2:
        return [1.62, 5.10]
    if columns == 3:
        return [1.55, 2.38, 2.79]
    if columns == 4:
        return [1.30, 1.52, 1.42, 2.48]
    if columns == 5:
        return [0.70, 1.10, 1.40, 2.40, 1.10]
    return [6.72 / columns] * columns


def style_document(source: Path, destination: Path) -> None:
    document = Document(source)

    cover_authors = [
        "Mostafa Wael — Team Leader — 24/01487",
        "Ziyad Mohamed — 24/00031",
        "Adham Ahmed — 24/06567",
        "Omar Yassen — 24/04555",
        "Noureldin Ahmed — 24/06154",
    ]
    author_paragraphs = [
        paragraph for paragraph in document.paragraphs[:10] if paragraph.style.name == "Author"
    ]
    for paragraph, author_text in zip(author_paragraphs, cover_authors):
        paragraph.text = author_text

    # A calm, readable page with enough room for dense requirements tables.
    for section in document.sections:
        section.top_margin = Inches(0.62)
        section.bottom_margin = Inches(0.58)
        section.left_margin = Inches(0.64)
        section.right_margin = Inches(0.64)
        section.header_distance = Inches(0.25)
        section.footer_distance = Inches(0.25)

    normal = document.styles["Normal"]
    normal.font.name = "Arial"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    normal.font.size = Pt(9.15)
    normal.font.color.rgb = RGBColor.from_string(INK)
    normal.paragraph_format.line_spacing = 1.10
    normal.paragraph_format.space_after = Pt(4.6)

    compact = document.styles["Compact"]
    compact.font.name = "Arial"
    compact._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    compact.font.size = Pt(9.0)
    compact.font.color.rgb = RGBColor.from_string(INK)
    compact.paragraph_format.line_spacing = 1.05
    compact.paragraph_format.space_after = Pt(2.3)

    heading_specs = {
        "Heading 1": (17.0, NAVY, 12.0, 6.0),
        "Heading 2": (12.5, TEAL, 8.5, 4.0),
        "Heading 3": (10.4, NAVY, 6.5, 3.0),
    }
    for style_name, (size, color, before, after) in heading_specs.items():
        style = document.styles[style_name]
        style.font.name = "Arial"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = RGBColor.from_string(color)
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True
        style.paragraph_format.keep_together = True

    # The reference document stores this built-in name with non-standard casing,
    # so resolve it by ID without relying on python-docx's deprecated fallback.
    caption = next(style for style in document.styles if style.style_id == "Caption")
    caption.font.name = "Arial"
    caption._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    caption.font.size = Pt(8.1)
    caption.font.italic = True
    caption.font.color.rgb = RGBColor.from_string(MUTED)
    caption.paragraph_format.space_before = Pt(2.0)
    caption.paragraph_format.space_after = Pt(5.0)

    # Balance the title page instead of mixing an oversized title with tiny metadata.
    title = document.styles["Title"]
    title.font.name = "Arial"
    title._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    title.font.size = Pt(29)
    title.font.bold = True
    title.font.color.rgb = RGBColor.from_string(NAVY)
    title.paragraph_format.space_before = Pt(86)
    title.paragraph_format.space_after = Pt(10)

    subtitle = document.styles["Subtitle"]
    subtitle.font.name = "Arial"
    subtitle._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    subtitle.font.size = Pt(15.5)
    subtitle.font.color.rgb = RGBColor.from_string(TEAL)
    subtitle.paragraph_format.space_after = Pt(30)

    author = document.styles["Author"]
    author.font.name = "Arial"
    author._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    author.font.size = Pt(9.2)
    author.font.color.rgb = RGBColor.from_string(INK)
    author.paragraph_format.space_after = Pt(3.0)

    date = document.styles["Date"]
    date.font.name = "Arial"
    date._element.rPr.rFonts.set(qn("w:eastAsia"), "Arial")
    date.font.size = Pt(9.2)
    date.font.bold = True
    date.font.color.rgb = RGBColor.from_string(TEAL)
    date.paragraph_format.space_before = Pt(12)

    # Let the product-perspective explanation fill the preceding page, then use
    # the context diagram as a visual summary. This avoids a large dead zone.
    context_figure = next(
        (paragraph for paragraph in document.paragraphs if paragraph._p.xpath(".//w:drawing")),
        None,
    )
    technology_heading = next(
        (
            paragraph
            for paragraph in document.paragraphs
            if paragraph.text.strip() == "3.2 Technology and architecture"
        ),
        None,
    )
    if context_figure is not None and technology_heading is not None:
        technology_heading._p.addprevious(context_figure._p)

    # Make the cover and contents deliberately distinct and easy to scan.
    for paragraph in document.paragraphs:
        text = paragraph.text.strip()
        if text == "Contents":
            paragraph.paragraph_format.page_break_before = True
        elif text in {
            "Document control and revision history",
            "Front matter: Document control and revision history",
        }:
            paragraph.text = "Front matter: Document control and revision history"
            paragraph.style = document.styles["Normal"]
            p_pr = paragraph._p.get_or_add_pPr()
            numbering = p_pr.find(qn("w:numPr"))
            if numbering is not None:
                p_pr.remove(numbering)
            paragraph.paragraph_format.left_indent = Inches(0.25)
            paragraph.paragraph_format.space_after = Pt(6)
            for run in paragraph.runs:
                set_font(run, 9.15, TEAL, bold=True)
        elif text == "Document control":
            paragraph.paragraph_format.page_break_before = True

        if paragraph.style.name == "Heading 1":
            set_paragraph_bottom_border(paragraph)
        if paragraph.style.name.startswith("Heading"):
            paragraph.paragraph_format.keep_with_next = True

        # Center all figures; captions are handled by their style.
        if paragraph._p.xpath(".//w:drawing"):
            paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
            paragraph.paragraph_format.space_before = Pt(3)
            paragraph.paragraph_format.space_after = Pt(3)
        if paragraph.style.name == "Caption":
            paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER

    # Keep the first-page metadata centered and visually consistent.
    for paragraph in document.paragraphs[:8]:
        paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER

    # Scale conceptual diagrams for actual reading; prototype sheets already fill the page.
    shapes = document.inline_shapes
    if len(shapes) >= 1:
        shapes[0].width = Inches(6.10)
        shapes[0].height = int(shapes[0].width * (390 / 1000))
    if len(shapes) >= 8:
        shapes[7].width = Inches(6.15)
        shapes[7].height = int(shapes[7].width * (900 / 1600))

    for table in document.tables:
        table.alignment = WD_TABLE_ALIGNMENT.CENTER
        table.autofit = False
        headers = [cell.text for cell in table.rows[0].cells]
        widths = table_widths(headers)
        set_table_grid_widths(table, widths)
        set_repeat_table_header(table.rows[0])
        prevent_row_split(table.rows[0])

        for row_index, row in enumerate(table.rows):
            # Requirement and use-case records must remain intact across pages;
            # a repeated header is useful only when the row beneath it is whole.
            prevent_row_split(row)
            for column_index, cell in enumerate(row.cells):
                cell.vertical_alignment = WD_ALIGN_VERTICAL.TOP
                compact_decision_table = headers and headers[0] in {
                    "Condition",
                    "Demo flag",
                    "Selection/details condition",
                }
                set_cell_margins(
                    cell,
                    top=48 if compact_decision_table else 65,
                    bottom=48 if compact_decision_table else 65,
                )
                set_cell_borders(cell)
                if column_index < len(widths):
                    set_cell_width(cell, widths[column_index])

                if row_index == 0:
                    shade_cell(cell, TEAL)
                elif row_index % 2 == 0:
                    shade_cell(cell, ALT)
                else:
                    shade_cell(cell, WHITE)

                for paragraph in cell.paragraphs:
                    paragraph.paragraph_format.space_before = Pt(0)
                    paragraph.paragraph_format.space_after = Pt(0.8)
                    paragraph.paragraph_format.line_spacing = 1.02
                    for run in paragraph.runs:
                        if row_index == 0:
                            set_font(run, 8.0, WHITE, bold=True)
                        else:
                            set_font(run, 8.0 if compact_decision_table else 8.15, INK)

                # IDs and field labels are anchors when scanning dense tables.
                if row_index > 0 and column_index == 0:
                    for paragraph in cell.paragraphs:
                        for run in paragraph.runs:
                            set_font(run, 8.15, TEAL, bold=True)

        table.rows[0]._tr.get_or_add_trPr()

    # De-emphasize running furniture so it never competes with the content.
    for section in document.sections:
        for area in (section.header, section.footer):
            for paragraph in area.paragraphs:
                for run in paragraph.runs:
                    set_font(run, 7.2, MUTED, bold=run.bold)

    destination.parent.mkdir(parents=True, exist_ok=True)
    document.save(destination)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    arguments = parser.parse_args()
    style_document(arguments.source, arguments.destination)


if __name__ == "__main__":
    main()
